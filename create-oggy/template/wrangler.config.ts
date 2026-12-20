import { defineWranglerConfig } from 'wrangler/experimental-config';

// The dashboard. cloudflare.config.ts can't name the assets folder: the build tool (Wrangler) sets it.
export default defineWranglerConfig({
	assetsDirectory: 'node_modules/@and-then/oggy/public',
});
