import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { App } from './index';
import { encrypt, ulid } from './crypto';
import { createApiKey } from './keys';
import { getProject, toJson } from './projects';
import { createManagedBucket, missingSettings, probe, requireSettings } from './storage';
import { builtins, findTemplate, paramsOf, renderPng, validateParams, type Template, type TemplateRow } from './templates';

const admin = new Hono<App>();

const invalid = (message: string) => new HTTPException(422, { message });

async function body(c: Context): Promise<Record<string, unknown>> {
	const json = await c.req.json().catch(() => null);
	if (typeof json !== 'object' || json === null || Array.isArray(json)) throw invalid('Expected a JSON object');
	return json as Record<string, unknown>;
}

async function projectOr404(c: Context<App>) {
	const project = await getProject(c.env.DB, c.req.param('id')!);
	if (!project) throw new HTTPException(404, { message: 'Project not found' });
	return project;
}

// Projects

admin.get('/projects', async (c) => {
	const { results } = await c.env.DB.prepare('SELECT * FROM projects ORDER BY created_at').all<Parameters<typeof toJson>[0]>();
	return c.json({ projects: results.map(toJson) });
});

admin.post('/projects', async (c) => {
	const { slug, name } = await body(c);
	// Managed buckets are named oggy-<slug>, and bucket names are at most 64 characters.
	if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}[a-z0-9]$/.test(slug)) {
		throw invalid('slug must be 2–42 lowercase letters, digits or dashes');
	}
	if (typeof name !== 'string' || !name.trim()) throw invalid('name is required');

	const id = ulid();
	try {
		await c.env.DB.prepare('INSERT INTO projects (id, slug, name, created_at) VALUES (?, ?, ?, ?)')
			.bind(id, slug, name.trim(), new Date().toISOString())
			.run();
	} catch (err) {
		if (String(err).includes('UNIQUE constraint failed')) throw new HTTPException(409, { message: 'slug is taken' });
		throw err;
	}

	return c.json({ project: toJson((await getProject(c.env.DB, id))!) }, 201);
});

admin.get('/projects/:id', async (c) => c.json({ project: toJson(await projectOr404(c)) }));

admin.patch('/projects/:id', async (c) => {
	const project = await projectOr404(c);
	const { name, template_id, template_config } = await body(c);

	if (name !== undefined && (typeof name !== 'string' || !name.trim())) throw invalid('name must be a non-empty string');
	if (template_id !== undefined && (typeof template_id !== 'string' || !(await findTemplate(c.env.DB, template_id, project.id)))) {
		throw invalid('template_id does not name a template this project can use');
	}
	if (
		template_config !== undefined &&
		(typeof template_config !== 'object' || template_config === null || Object.values(template_config).some((v) => typeof v !== 'string'))
	) {
		throw invalid('template_config must be an object of strings');
	}

	await c.env.DB.prepare('UPDATE projects SET name = ?, template_id = ?, template_config = ? WHERE id = ?')
		.bind(
			typeof name === 'string' ? name.trim() : project.name,
			template_id ?? project.template_id,
			template_config === undefined ? project.template_config : JSON.stringify(template_config),
			project.id,
		)
		.run();

	return c.json({ project: toJson((await getProject(c.env.DB, project.id))!) });
});

// Never deletes the bucket: that stays a manual step.
admin.delete('/projects/:id', async (c) => {
	const project = await projectOr404(c);
	await c.env.DB.batch([
		c.env.DB.prepare('DELETE FROM api_keys WHERE project_id = ?').bind(project.id),
		c.env.DB.prepare('DELETE FROM templates WHERE project_id = ?').bind(project.id),
		c.env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(project.id),
	]);
	return c.body(null, 204);
});

// Storage

// Tells the dashboard which storage modes this deployment is set up for.
admin.get('/config', (c) =>
	c.json({
		managed: missingSettings(c.env, 'managed').length === 0,
		managedDomain: c.env.MANAGED_DOMAIN || null,
		linked: missingSettings(c.env, 'linked').length === 0,
	}),
);

admin.post('/projects/:id/storage/managed', async (c) => {
	const project = await projectOr404(c);
	requireSettings(c.env, 'managed');
	const { domain } = await body(c);
	const { bucket, publicBaseUrl } = await createManagedBucket(c.env, project.slug, domain === 'r2.dev');

	await c.env.DB.prepare(
		`UPDATE projects SET storage_mode = 'managed', account_id = ?, bucket = ?, public_base_url = ?,
		access_key_id = NULL, secret_access_key_enc = NULL WHERE id = ?`,
	)
		.bind(c.env.CF_ACCOUNT_ID, bucket, publicBaseUrl, project.id)
		.run();

	return c.json({ project: toJson((await getProject(c.env.DB, project.id))!) });
});

admin.post('/projects/:id/storage/linked', async (c) => {
	const project = await projectOr404(c);
	requireSettings(c.env, 'linked');
	const input = await body(c);
	for (const field of ['account_id', 'bucket', 'access_key_id', 'secret_access_key', 'public_base_url']) {
		if (typeof input[field] !== 'string' || !input[field]) throw invalid(`${field} is required`);
	}
	const { account_id, bucket, access_key_id, secret_access_key, public_base_url } = input as Record<string, string>;
	if (!/^https:\/\/[^/]+/.test(public_base_url)) throw invalid('public_base_url must be an https URL');
	const publicBaseUrl = public_base_url.replace(/\/+$/, '');

	await probe({ accountId: account_id, bucket, accessKeyId: access_key_id, secretAccessKey: secret_access_key, publicBaseUrl });

	await c.env.DB.prepare(
		`UPDATE projects SET storage_mode = 'linked', account_id = ?, bucket = ?, public_base_url = ?,
		access_key_id = ?, secret_access_key_enc = ? WHERE id = ?`,
	)
		.bind(account_id, bucket, publicBaseUrl, access_key_id, await encrypt(secret_access_key, c.env.ENCRYPTION_KEY), project.id)
		.run();

	return c.json({ project: toJson((await getProject(c.env.DB, project.id))!) });
});

// API keys

admin.get('/projects/:id/keys', async (c) => {
	const project = await projectOr404(c);
	const { results } = await c.env.DB.prepare(
		'SELECT id, project_id, name, prefix, created_at, last_used_at, revoked_at FROM api_keys WHERE project_id = ? ORDER BY created_at',
	)
		.bind(project.id)
		.all();
	return c.json({ keys: results });
});

admin.post('/projects/:id/keys', async (c) => {
	const project = await projectOr404(c);
	const { name } = await body(c);
	if (typeof name !== 'string' || !name.trim()) throw invalid('name is required');
	return c.json(await createApiKey(c.env.DB, project.id, name.trim()), 201);
});

admin.delete('/projects/:id/keys/:keyId', async (c) => {
	const project = await projectOr404(c);
	const { meta } = await c.env.DB.prepare('UPDATE api_keys SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND project_id = ?')
		.bind(new Date().toISOString(), c.req.param('keyId'), project.id)
		.run();
	if (!meta.changes) throw new HTTPException(404, { message: 'Key not found' });
	return c.body(null, 204);
});

// Templates

const MAX_HTML_LENGTH = 100_000;

const templateJson = (row: TemplateRow) => ({ ...row, params: paramsOf({ kind: 'custom', template: row }) });

async function templateOr404(c: Context<App>) {
	const row = await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?').bind(c.req.param('id')).first<TemplateRow>();
	if (!row) throw new HTTPException(404, { message: 'Template not found' });
	return row;
}

function validateTemplate({ name, html }: Record<string, unknown>) {
	if (name !== undefined && (typeof name !== 'string' || !name.trim())) throw invalid('name must be a non-empty string');
	if (html !== undefined && (typeof html !== 'string' || !html.trim() || html.length > MAX_HTML_LENGTH)) {
		throw invalid(`html must be a non-empty string of at most ${MAX_HTML_LENGTH} characters`);
	}
}

admin.get('/templates', async (c) => {
	const { results } = await c.env.DB.prepare('SELECT * FROM templates ORDER BY updated_at DESC').all<TemplateRow>();
	return c.json({
		builtin: Object.values(builtins).map(({ id, name, version, params, config }) => ({ id, name, version, params, config })),
		custom: results.map(templateJson),
	});
});

admin.post('/templates', async (c) => {
	const input = await body(c);
	if (input.name === undefined || input.html === undefined) throw invalid('name and html are required');
	validateTemplate(input);
	const { name, html, project_id = null } = input as { name: string; html: string; project_id?: string | null };
	if (project_id !== null && !(typeof project_id === 'string' && (await getProject(c.env.DB, project_id)))) {
		throw invalid('project_id does not name a project');
	}

	const id = ulid();
	await c.env.DB.prepare('INSERT INTO templates (id, project_id, name, html, updated_at) VALUES (?, ?, ?, ?, ?)')
		.bind(id, project_id, name.trim(), html, new Date().toISOString())
		.run();

	return c.json({ template: templateJson((await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?').bind(id).first<TemplateRow>())!) }, 201);
});

admin.get('/templates/:id', async (c) => c.json({ template: templateJson(await templateOr404(c)) }));

// Every edit bumps the version, so new requests get new object keys.
admin.patch('/templates/:id', async (c) => {
	const row = await templateOr404(c);
	const input = await body(c);
	validateTemplate(input);

	const updated = {
		...row,
		name: typeof input.name === 'string' ? input.name.trim() : row.name,
		html: typeof input.html === 'string' ? input.html : row.html,
		version: row.version + 1,
		updated_at: new Date().toISOString(),
	};
	await c.env.DB.prepare('UPDATE templates SET name = ?, html = ?, version = ?, updated_at = ? WHERE id = ?')
		.bind(updated.name, updated.html, updated.version, updated.updated_at, row.id)
		.run();

	return c.json({ template: templateJson(updated) });
});

admin.delete('/templates/:id', async (c) => {
	const row = await templateOr404(c);
	const user = await c.env.DB.prepare('SELECT slug FROM projects WHERE template_id = ?').bind(row.id).first<{ slug: string }>();
	if (user) throw new HTTPException(409, { message: `Template is used by project ${user.slug}` });
	await c.env.DB.prepare('DELETE FROM templates WHERE id = ?').bind(row.id).run();
	return c.body(null, 204);
});

// Renders a saved template, or unsaved HTML from the editor, straight to PNG without storing it.
admin.post('/preview', async (c) => {
	const { template_id, html, config = {}, params } = await body(c);
	let template: Template;
	if (typeof html === 'string') {
		validateTemplate({ html });
		template = { kind: 'custom', template: { id: 'preview', project_id: null, name: 'Preview', html, version: 0, updated_at: '' } };
	} else if (typeof template_id === 'string' && template_id in builtins) {
		template = { kind: 'builtin', template: builtins[template_id] };
	} else {
		const row = await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?').bind(String(template_id)).first<TemplateRow>();
		if (!row) throw new HTTPException(404, { message: 'Template not found' });
		template = { kind: 'custom', template: row };
	}

	const png = await renderPng(template, validateParams(template, params), config as Record<string, string>);
	return c.body(png, 200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
});

export default admin;
