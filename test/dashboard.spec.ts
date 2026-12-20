import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('dashboard', () => {
	it('is served from static assets at /admin/', async () => {
		const response = await SELF.fetch('https://oggy.test/admin/');
		expect(response.status).toBe(200);
		expect(await response.text()).toContain('<title>Oggy</title>');
	});

	it('leaves /admin/api to the Worker', async () => {
		expect((await SELF.fetch('https://oggy.test/admin/api/projects')).status).toBe(401);
	});
});
