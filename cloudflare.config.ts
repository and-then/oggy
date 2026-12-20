/**
 * For more details on how to configure the Cloudflare CLI, refer to:
 * https://developers.cloudflare.com/workers/configuration/
 */
import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'oggy',
		compatibilityDate: '2025-12-02',
		entrypoint: './src/index.ts',
		observability: {
			enabled: true,
		},
		// To serve Oggy from your own domain instead of workers.dev, uncomment this and use a domain on a zone in your account.
		// domains: ['oggy.example.com'],
		env: {
			DB: bindings.d1({
				name: 'oggy',
				// Replace with the id that `npx cf d1 create --name oggy` prints.
				id: '00000000-0000-4000-8000-000000000000',
			}),
			// Only needed for managed buckets (buckets Oggy creates for you). See the README.
			// Your Cloudflare account ID: managed buckets are created in this account.
			CF_ACCOUNT_ID: bindings.text<string>(''),
			// Managed buckets are served from <project slug>.<MANAGED_DOMAIN>, e.g. "images.example.com".
			// Leave empty to use their r2.dev URL instead (rate-limited by Cloudflare, so for testing only).
			MANAGED_DOMAIN: bindings.text<string>(''),
			// The ID of the zone MANAGED_DOMAIN belongs to. Needed when MANAGED_DOMAIN is set.
			CF_ZONE_ID: bindings.text<string>(''),
			// Secrets: set them with `npx cf workers secrets update <NAME> --worker oggy --type secret_text`,
			// and locally in .dev.vars. See .dev.vars.example and the README.
			ADMIN_TOKEN: bindings.secret(),
			ENCRYPTION_KEY: bindings.secret(),
			CF_API_TOKEN: bindings.secret(),
			R2_ACCESS_KEY_ID: bindings.secret(),
			R2_SECRET_ACCESS_KEY: bindings.secret(),
		},
	},
});
