import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { App } from './index';
import { sha256Hex } from './crypto';
import { authenticate, touchApiKey } from './keys';
import { publicUrl, s3, storageFor } from './storage';
import { findTemplate, renderPng, validateParams } from './templates';

const images = new Hono<App>();

const canonical = (obj: Record<string, string>) => JSON.stringify(Object.fromEntries(Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : 1))));

images.post('/images', async (c) => {
	const auth = await authenticate(c.env.DB, c.req.header('Authorization'));
	if (!auth) throw new HTTPException(401, { message: 'Invalid API key' });
	c.executionCtx.waitUntil(touchApiKey(c.env.DB, auth.keyId));
	const { project } = auth;

	const storage = await storageFor(project, c.env);
	if (!storage) throw new HTTPException(409, { message: 'Project has no storage set up' });
	const template = await findTemplate(c.env.DB, project.template_id, project.id);
	if (!template) throw new HTTPException(409, { message: `Project template ${project.template_id} does not exist` });

	const input = (await c.req.json().catch(() => null)) as { params?: unknown } | null;
	if (!input) throw new HTTPException(422, { message: 'Expected a JSON object' });
	const params = validateParams(template, input.params);
	const config = JSON.parse(project.template_config);

	const key =
		(await sha256Hex([project.template_id, template.template.version, canonical(config), canonical(params)].join('\n'))) + '.png';
	const url = publicUrl(storage, key);

	const head = await s3(storage, key, { method: 'HEAD' });
	if (head.ok) return c.json({ url, created: false });
	if (head.status !== 404) throw new HTTPException(502, { message: `Storage returned HTTP ${head.status}` });

	const put = await s3(storage, key, {
		method: 'PUT',
		body: await renderPng(template, params, config),
		headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' },
	});
	if (!put.ok) throw new HTTPException(502, { message: `Storage returned HTTP ${put.status}` });

	return c.json({ url, created: true });
});

export default images;
