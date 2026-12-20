import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('admin auth', () => {
	it('rejects requests without a token', async () => {
		const response = await SELF.fetch('https://oggy.test/admin/api/projects');
		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ error: 'Unauthorized' });
	});

	it('rejects requests with the wrong token', async () => {
		const response = await SELF.fetch('https://oggy.test/admin/api/projects', { headers: { Authorization: 'Bearer nope' } });
		expect(response.status).toBe(401);
	});

	it('accepts the admin token', async () => {
		const response = await SELF.fetch('https://oggy.test/admin/api/projects', {
			headers: { Authorization: 'Bearer test-admin-token' },
		});
		expect(response.status).toBe(200);
	});
});

describe('errors', () => {
	it('returns JSON for unknown routes, including the old public GET /', async () => {
		expect((await SELF.fetch('https://oggy.test/?title=Hello')).status).toBe(404);
		const response = await SELF.fetch('https://oggy.test/nope');
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: 'Not found' });
	});
});
