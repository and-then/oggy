#!/usr/bin/env node
// Applies Oggy's database migrations to the D1 database bound as DB in ./cloudflare.config.ts,
// so its ID only has to be written there. Other arguments, such as --local, are passed on to cf.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLACEHOLDER_ID = '00000000-0000-4000-8000-000000000000';
const args = process.argv.slice(2);

const { default: config } = await import(pathToFileURL(resolve('cloudflare.config.ts')).href);
const id = config.worker?.env?.DB?.id;
if (!id) {
	console.error('oggy-migrate: cloudflare.config.ts has no D1 binding named DB with an id.');
	process.exit(1);
}
// A local database works with any ID, but a real one needs yours.
if (id === PLACEHOLDER_ID && !args.includes('--local')) {
	console.error(
		`oggy-migrate: replace ${PLACEHOLDER_ID} in cloudflare.config.ts with the id that \`npx cf d1 create --name oggy\` printed.`,
	);
	process.exit(1);
}

try {
	execFileSync('cf', ['d1', 'migrations', 'apply', id, '--dir', fileURLToPath(new URL('../migrations', import.meta.url)), ...args], {
		stdio: 'inherit',
		// On Windows, cf is a .cmd file, which only runs through a shell.
		shell: process.platform === 'win32',
	});
} catch (error) {
	// cf has already printed what went wrong.
	process.exit(error.status ?? 1);
}
