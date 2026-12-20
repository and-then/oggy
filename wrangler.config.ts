import { defineWranglerConfig } from 'wrangler/experimental-config';

// cloudflare.config.ts can't name the assets folder: the build tool (Wrangler) sets it.
// The dashboard. Requests that don't match a file (like /admin/api/*) fall through to the Worker.
export default defineWranglerConfig({
	assetsDirectory: './public',
});
