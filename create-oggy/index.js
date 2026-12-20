#!/usr/bin/env node
// Sets up a deployment of Oggy: `npm create @and-then/oggy@latest [directory]`.
// Copies the template, generates the secrets and installs. Everything that touches Cloudflare is left to you.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

let dir = process.argv[2];
if (!dir) {
	const prompt = createInterface({ input: process.stdin, output: process.stdout });
	dir = (await prompt.question('Directory for your deployment (my-oggy): ')).trim() || 'my-oggy';
	prompt.close();
}
dir = resolve(dir);
const shownDir = relative(process.cwd(), dir) || '.';
if (existsSync(dir) && readdirSync(dir).length > 0) {
	console.error(`${shownDir} already exists and isn't empty.`);
	process.exit(1);
}

// On Windows, npm is a .cmd file, which only runs through a shell.
const run = (command, args, options) => execFileSync(command, args, { cwd: dir, shell: process.platform === 'win32', ...options });

try {
	console.log(`\nCreating your Oggy deployment in ${shownDir}\n`);
	cpSync(fileURLToPath(new URL('template', import.meta.url)), dir, { recursive: true });
	// npm leaves .gitignore files out of packages, so the template's is named gitignore.
	renameSync(join(dir, 'gitignore'), join(dir, '.gitignore'));

	const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
	const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
	pkg.name = basename(dir);
	pkg.dependencies = { '@and-then/oggy': `^${version}` };
	writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, '\t') + '\n');

	writeFileSync(
		join(dir, '.dev.vars'),
		readFileSync(join(dir, '.dev.vars.example'), 'utf8')
			.replace(/^ADMIN_TOKEN=.*$/m, `ADMIN_TOKEN=${randomBytes(24).toString('base64url')}`)
			.replace(/^ENCRYPTION_KEY=.*$/m, `ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`),
	);

	run('npm', ['install'], { stdio: 'inherit' });
	try {
		run('git', ['init', '--quiet'], { stdio: 'ignore' });
	} catch {
		// No git: the deployment works without it.
	}
} catch (error) {
	console.error(`\nSetup stopped: ${error.message}\nDelete ${shownDir} and run this again once the problem is fixed.`);
	process.exit(1);
}

console.log(`
Your deployment is set up in ${shownDir}. .dev.vars holds its generated secrets:
sign in to the dashboard with ADMIN_TOKEN, and keep ENCRYPTION_KEY safe, because linked buckets' credentials can't be decrypted without it.

Next:
  cd ${shownDir}
  npx cf auth login
  npx cf d1 create --name oggy

Replace 00000000-0000-4000-8000-000000000000 with the database ID it prints, in cloudflare.config.ts and in both scripts in package.json.
Then deploy for the first time, which also uploads the secrets:
  npm run deploy -- --secrets-file .dev.vars`);
