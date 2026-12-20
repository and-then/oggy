import { defineWorkersConfig, readD1Migrations } from '@cloudflare/vitest-pool-workers/config';
import cloudflare from './cloudflare.config.ts';
import wrangler from './wrangler.config.ts';

export default defineWorkersConfig(async () => ({
	test: {
		setupFiles: ['./test/apply-migrations.ts'],
		poolOptions: {
			workers: {
				singleWorker: true,
				// The pool can't read cloudflare.config.ts, so the Worker's settings are passed on here.
				main: cloudflare.worker.entrypoint,
				miniflare: {
					compatibilityDate: cloudflare.worker.compatibilityDate,
					d1Databases: ['DB'],
					assets: { directory: wrangler.assetsDirectory },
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
