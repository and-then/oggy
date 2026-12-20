import { createExecutionContext, env, fetchMock } from 'cloudflare:test';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { decrypt } from '../src/crypto';
import app from '../src/index';
import { adminFetch, createProject } from './helpers';

beforeAll(() => {
	fetchMock.activate();
	fetchMock.disableNetConnect();
});

afterEach(() => fetchMock.assertNoPendingInterceptors());

const linked = {
	account_id: 'other-account',
	bucket: 'my-images',
	access_key_id: 'linked-key',
	secret_access_key: 'linked-secret',
	public_base_url: 'https://images.example.com/',
};

const r2 = () => fetchMock.get('https://other-account.r2.cloudflarestorage.com');
const cf = () => fetchMock.get('https://api.cloudflare.com');
const cfResult = (result: unknown) => JSON.stringify({ success: true, errors: [], messages: [], result });

describe('linked storage', () => {
	it('probes the bucket, then stores its credentials encrypted', async () => {
		const project = await createProject();
		r2().intercept({ method: 'PUT', path: /^\/my-images\/\.oggy-probe-/ }).reply(200, '');
		r2().intercept({ method: 'GET', path: /^\/my-images\/\.oggy-probe-/ }).reply(200, 'oggy probe');
		r2().intercept({ method: 'DELETE', path: /^\/my-images\/\.oggy-probe-/ }).reply(204, '');

		const { status, body } = await adminFetch('POST', `/projects/${project.id}/storage/linked`, linked);
		expect(status).toBe(200);
		expect(body.project).toMatchObject({
			storage_mode: 'linked',
			account_id: 'other-account',
			bucket: 'my-images',
			access_key_id: 'linked-key',
			public_base_url: 'https://images.example.com',
		});

		const row = await env.DB.prepare('SELECT secret_access_key_enc FROM projects WHERE id = ?').bind(project.id).first<{ secret_access_key_enc: string }>();
		expect(row!.secret_access_key_enc).not.toContain('linked-secret');
		expect(await decrypt(row!.secret_access_key_enc, env.ENCRYPTION_KEY)).toBe('linked-secret');
	});

	it('fails cleanly with bad credentials and stores nothing', async () => {
		const project = await createProject();
		r2().intercept({ method: 'PUT', path: /^\/my-images\/\.oggy-probe-/ }).reply(403, '<Error><Code>AccessDenied</Code></Error>');

		const { status, body } = await adminFetch('POST', `/projects/${project.id}/storage/linked`, linked);
		expect(status).toBe(422);
		expect(body.error).toMatch(/403/);
		expect((await adminFetch('GET', `/projects/${project.id}`)).body.project.storage_mode).toBeNull();
	});

	it('validates the input', async () => {
		const project = await createProject();
		const { status } = await adminFetch('POST', `/projects/${project.id}/storage/linked`, { ...linked, public_base_url: 'ftp://x' });
		expect(status).toBe(422);
	});
});

/** Calls the admin API with some settings changed. */
async function adminWithEnv(overrides: Partial<Env>, method: string, path: string, body?: unknown) {
	const request = new Request(`https://oggy.test/admin/api${path}`, {
		method,
		headers: { Authorization: 'Bearer test-admin-token', 'Content-Type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const response = await app.fetch(request, { ...env, ...overrides }, createExecutionContext());
	return { status: response.status, body: (await response.json()) as any };
}

describe('settings', () => {
	it('reports which storage modes are available', async () => {
		expect((await adminWithEnv({}, 'GET', '/config')).body).toEqual({ managed: true, managedDomain: 'images.example.com', linked: true });
		expect((await adminWithEnv({ CF_API_TOKEN: '', MANAGED_DOMAIN: '', ENCRYPTION_KEY: '' }, 'GET', '/config')).body).toEqual({
			managed: false,
			managedDomain: null,
			linked: false,
		});
	});

	it('explains which settings managed buckets are missing', async () => {
		const project = await createProject();
		const { status, body } = await adminWithEnv({ CF_API_TOKEN: '', R2_SECRET_ACCESS_KEY: '' }, 'POST', `/projects/${project.id}/storage/managed`, {});
		expect(status).toBe(409);
		expect(body.error).toBe('Managed buckets need these settings: CF_API_TOKEN, R2_SECRET_ACCESS_KEY');
	});

	it('explains that linked buckets need ENCRYPTION_KEY', async () => {
		const project = await createProject();
		const { status, body } = await adminWithEnv({ ENCRYPTION_KEY: '' }, 'POST', `/projects/${project.id}/storage/linked`, linked);
		expect(status).toBe(409);
		expect(body.error).toBe('Linked buckets need these settings: ENCRYPTION_KEY');
	});

	it('uses the r2.dev domain when MANAGED_DOMAIN is not set', async () => {
		const project = await createProject('blog');
		cf().intercept({ method: 'GET', path: '/client/v4/accounts/acc123/r2/buckets/oggy-blog' }).reply(200, cfResult({ name: 'oggy-blog' }));
		cf()
			.intercept({ method: 'PUT', path: '/client/v4/accounts/acc123/r2/buckets/oggy-blog/domains/managed' })
			.reply(200, cfResult({ domain: 'pub-abc.r2.dev', enabled: true }));

		const { body } = await adminWithEnv({ MANAGED_DOMAIN: '', CF_ZONE_ID: '' }, 'POST', `/projects/${project.id}/storage/managed`, {});
		expect(body.project.public_base_url).toBe('https://pub-abc.r2.dev');
	});
});

describe('managed storage', () => {
	it('creates oggy-<slug>, attaches <slug>.<MANAGED_DOMAIN> and stores the URL', async () => {
		const project = await createProject('blog');
		cf().intercept({ method: 'GET', path: '/client/v4/accounts/acc123/r2/buckets/oggy-blog' }).reply(404, JSON.stringify({ success: false, errors: [{ code: 10006, message: 'not found' }] }));
		cf()
			.intercept({
				method: 'POST',
				path: '/client/v4/accounts/acc123/r2/buckets',
				body: JSON.stringify({ name: 'oggy-blog' }),
				headers: { Authorization: 'Bearer cf-api-token' },
			})
			.reply(200, cfResult({ name: 'oggy-blog' }));
		cf()
			.intercept({
				method: 'POST',
				path: '/client/v4/accounts/acc123/r2/buckets/oggy-blog/domains/custom',
				body: JSON.stringify({ domain: 'blog.images.example.com', enabled: true, zoneId: 'zone123' }),
			})
			.reply(200, cfResult({ domain: 'blog.images.example.com', enabled: true }));

		const { status, body } = await adminFetch('POST', `/projects/${project.id}/storage/managed`, {});
		expect(status).toBe(200);
		expect(body.project).toMatchObject({
			storage_mode: 'managed',
			account_id: 'acc123',
			bucket: 'oggy-blog',
			public_base_url: 'https://blog.images.example.com',
			access_key_id: null,
		});
	});

	it('reuses an existing bucket and can use the r2.dev domain', async () => {
		const project = await createProject('blog');
		cf().intercept({ method: 'GET', path: '/client/v4/accounts/acc123/r2/buckets/oggy-blog' }).reply(200, cfResult({ name: 'oggy-blog' }));
		cf()
			.intercept({ method: 'PUT', path: '/client/v4/accounts/acc123/r2/buckets/oggy-blog/domains/managed', body: JSON.stringify({ enabled: true }) })
			.reply(200, cfResult({ domain: 'pub-abc.r2.dev', enabled: true }));

		const { body } = await adminFetch('POST', `/projects/${project.id}/storage/managed`, { domain: 'r2.dev' });
		expect(body.project.public_base_url).toBe('https://pub-abc.r2.dev');
	});

	it('reports Cloudflare API errors', async () => {
		const project = await createProject('blog');
		cf().intercept({ method: 'GET', path: '/client/v4/accounts/acc123/r2/buckets/oggy-blog' }).reply(404, '{}');
		cf()
			.intercept({ method: 'POST', path: '/client/v4/accounts/acc123/r2/buckets' })
			.reply(403, JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }));

		const { status, body } = await adminFetch('POST', `/projects/${project.id}/storage/managed`, {});
		expect(status).toBe(502);
		expect(body.error).toContain('Authentication error');
	});
});
