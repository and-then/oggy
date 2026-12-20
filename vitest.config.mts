import { defineWorkersConfig, readD1Migrations } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig(async () => ({
	test: {
		setupFiles: ['./test/apply-migrations.ts'],
		poolOptions: {
			workers: {
				singleWorker: true,
				wrangler: { configPath: './wrangler.jsonc' },
				miniflare: {
					bindings: {
						TEST_MIGRATIONS: await readD1Migrations('./migrations'),
						ADMIN_TOKEN: 'test-admin-token',
						CF_ACCOUNT_ID: 'acc123',
						CF_ZONE_ID: 'zone123',
						MANAGED_DOMAIN: 'images.example.com',
						CF_API_TOKEN: 'cf-api-token',
						R2_ACCESS_KEY_ID: 'managed-key-id',
						R2_SECRET_ACCESS_KEY: 'managed-secret',
						ENCRYPTION_KEY: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
					},
				},
			},
		},
	},
}));
