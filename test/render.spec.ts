import { fetchMock } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { adminFetch, createKey, createProject, render, useManagedBucket } from './helpers';

const r2 = () => fetchMock.get('https://acc123.r2.cloudflarestorage.com');
const pngKey = /^\/oggy-blog\/[0-9a-f]{64}\.png$/;

let key: string;
let projectId: string;

beforeAll(() => fetchMock.activate());

beforeEach(async () => {
	fetchMock.disableNetConnect();
	const project = await createProject('blog');
	projectId = project.id;
	await useManagedBucket(project.id, 'oggy-blog');
	key = (await createKey(project.id)).key;
});

afterEach(() => fetchMock.assertNoPendingInterceptors());

describe('POST /v1/images', () => {
	it('rejects missing, unknown and revoked keys', async () => {
		expect((await render('nope', { title: 'x' })).status).toBe(401);
		expect((await render(`oggy_00000000_${'0'.repeat(40)}`, { title: 'x' })).status).toBe(401);

		const { key: revoked, apiKey } = await createKey(projectId, 'old');
		await adminFetch('DELETE', `/projects/${projectId}/keys/${apiKey.id}`);
		expect((await render(revoked, { title: 'x' })).status).toBe(401);
	});

	it('returns the URL without rendering when the image exists', async () => {
		// Rendering would fetch the font from Google Fonts, which is blocked here.
		r2().intercept({ method: 'HEAD', path: pngKey }).reply(200, '');

		const { status, body } = await render(key, { title: 'Hello' });
		expect(status).toBe(200);
		expect(body).toEqual({ url: expect.stringMatching(/^https:\/\/oggy-blog\.example\.com\/[0-9a-f]{64}\.png$/), created: false });
	});

	it('renders and stores the image when it does not exist', async () => {
		fetchMock.enableNetConnect(/fonts\.(googleapis|gstatic)\.com/);
		r2().intercept({ method: 'HEAD', path: pngKey }).reply(404, '');
		r2()
			.intercept({
				method: 'PUT',
				path: pngKey,
				headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' },
				body: (body) => body.length > 1000,
			})
			.reply(200, '');

		const { status, body } = await render(key, { title: 'Hello', subtitle: 'World' });
		expect(status).toBe(200);
		expect(body.created).toBe(true);
	});

	it('stores images in the bucket of the key’s own project', async () => {
		const other = await createProject('other');
		await useManagedBucket(other.id, 'oggy-other');
		const { key: otherKey } = await createKey(other.id);
		r2().intercept({ method: 'HEAD', path: /^\/oggy-other\// }).reply(200, '');

		expect((await render(otherKey, { title: 'Hello' })).body.url).toMatch(/^https:\/\/oggy-other\.example\.com\//);
	});

	it('gives the same key for omitted and empty params, and a new one when the config changes', async () => {
		const paths: string[] = [];
		r2()
			.intercept({ method: 'HEAD', path: (p) => (paths.push(p), true) })
			.reply(200, '')
			.times(3);

		await render(key, { title: 'Hello' });
		await render(key, { title: 'Hello', subtitle: '' });
		await adminFetch('PATCH', `/projects/${projectId}`, { template_config: { accent: 'red' } });
		await render(key, { title: 'Hello' });

		expect(paths[0]).toBe(paths[1]);
		expect(paths[2]).not.toBe(paths[0]);
	});

	it('rejects unknown params, non-strings and long strings', async () => {
		expect((await render(key, { nope: 'x' })).status).toBe(422);
		expect((await render(key, { title: 5 })).status).toBe(422);
		expect((await render(key, { title: 'x'.repeat(1001) })).status).toBe(422);
	});

	it('returns 409 when the project has no storage', async () => {
		const bare = await createProject('bare');
		const { key: bareKey } = await createKey(bare.id);
		expect((await render(bareKey, { title: 'x' })).status).toBe(409);
	});
});
