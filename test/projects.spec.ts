import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { authenticate } from '../src/keys';
import { adminFetch, createKey, createProject } from './helpers';

describe('projects', () => {
	it('creates, lists, reads, updates and deletes a project', async () => {
		const created = await adminFetch('POST', '/projects', { slug: 'blog', name: 'Blog' });
		expect(created.status).toBe(201);
		expect(created.body.project).toMatchObject({ slug: 'blog', name: 'Blog', template_id: 'builtin:classic', storage_mode: null });
		const id = created.body.project.id;

		expect((await adminFetch('GET', '/projects')).body.projects).toHaveLength(1);
		expect((await adminFetch('GET', `/projects/${id}`)).body.project.id).toBe(id);

		const updated = await adminFetch('PATCH', `/projects/${id}`, { name: 'My blog', template_config: { accent: 'red' } });
		expect(updated.status).toBe(200);
		expect(updated.body.project).toMatchObject({ name: 'My blog', template_config: { accent: 'red' } });

		expect((await adminFetch('DELETE', `/projects/${id}`)).status).toBe(204);
		expect((await adminFetch('GET', `/projects/${id}`)).status).toBe(404);
	});

	it('never exposes the encrypted bucket secret', async () => {
		const project = await createProject();
		await env.DB.prepare("UPDATE projects SET secret_access_key_enc = 'x' WHERE id = ?").bind(project.id).run();
		const { body } = await adminFetch('GET', `/projects/${project.id}`);
		expect(body.project).not.toHaveProperty('secret_access_key_enc');
	});

	it('validates the slug and name', async () => {
		expect((await adminFetch('POST', '/projects', { slug: 'Not OK!', name: 'x' })).status).toBe(422);
		expect((await adminFetch('POST', '/projects', { slug: 'ok' })).status).toBe(422);
	});

	it('rejects a duplicate slug', async () => {
		await createProject('blog');
		const { status } = await adminFetch('POST', '/projects', { slug: 'blog', name: 'Again' });
		expect(status).toBe(409);
	});

	it('rejects an unknown template', async () => {
		const project = await createProject();
		const { status } = await adminFetch('PATCH', `/projects/${project.id}`, { template_id: 'builtin:nope' });
		expect(status).toBe(422);
	});

	it('deleting a project deletes its keys', async () => {
		const project = await createProject();
		await createKey(project.id);
		await adminFetch('DELETE', `/projects/${project.id}`);
		const { count } = (await env.DB.prepare('SELECT COUNT(*) AS count FROM api_keys').first<{ count: number }>())!;
		expect(count).toBe(0);
	});
});

describe('api keys', () => {
	it('returns the full key once and only stores its hash', async () => {
		const project = await createProject();
		const { key, apiKey } = await createKey(project.id);
		expect(key).toMatch(/^oggy_[0-9a-f]{8}_[0-9a-f]{40}$/);
		expect(key.split('_')[1]).toBe(apiKey.prefix);

		const row = await env.DB.prepare('SELECT * FROM api_keys WHERE id = ?').bind(apiKey.id).first<Record<string, string>>();
		expect(JSON.stringify(row)).not.toContain(key.split('_')[2]);

		const { body } = await adminFetch('GET', `/projects/${project.id}/keys`);
		expect(body.keys).toEqual([expect.objectContaining({ id: apiKey.id, name: 'production', prefix: apiKey.prefix, revoked_at: null })]);
		expect(body.keys[0]).not.toHaveProperty('hash');
	});

	it('returns 404 for keys of an unknown project', async () => {
		expect((await adminFetch('POST', '/projects/nope/keys', { name: 'x' })).status).toBe(404);
	});

	it('revokes a key', async () => {
		const project = await createProject();
		const { apiKey } = await createKey(project.id);
		expect((await adminFetch('DELETE', `/projects/${project.id}/keys/${apiKey.id}`)).status).toBe(204);
		const { body } = await adminFetch('GET', `/projects/${project.id}/keys`);
		expect(body.keys[0].revoked_at).not.toBeNull();
	});

	it('does not revoke a key through another project', async () => {
		const a = await createProject('a-project');
		const b = await createProject('b-project');
		const { apiKey } = await createKey(a.id);
		expect((await adminFetch('DELETE', `/projects/${b.id}/keys/${apiKey.id}`)).status).toBe(404);
	});
});

describe('authenticate', () => {
	it('accepts a valid key and returns its project', async () => {
		const project = await createProject();
		const { key, apiKey } = await createKey(project.id);
		const result = await authenticate(env.DB, `Bearer ${key}`);
		expect(result).toMatchObject({ keyId: apiKey.id, project: { id: project.id } });
	});

	it('resolves each key to its own project', async () => {
		const a = await createProject('a-project');
		const b = await createProject('b-project');
		const { key } = await createKey(b.id);
		expect((await authenticate(env.DB, `Bearer ${key}`))?.project.id).not.toBe(a.id);
	});

	it('rejects a revoked key', async () => {
		const project = await createProject();
		const { key, apiKey } = await createKey(project.id);
		await adminFetch('DELETE', `/projects/${project.id}/keys/${apiKey.id}`);
		expect(await authenticate(env.DB, `Bearer ${key}`)).toBeNull();
	});

	it('rejects a key with a known prefix but the wrong secret', async () => {
		const project = await createProject();
		const { apiKey } = await createKey(project.id);
		expect(await authenticate(env.DB, `Bearer oggy_${apiKey.prefix}_${'0'.repeat(40)}`)).toBeNull();
	});

	it('rejects missing and malformed keys', async () => {
		expect(await authenticate(env.DB, undefined)).toBeNull();
		expect(await authenticate(env.DB, 'Bearer nope')).toBeNull();
	});
});
