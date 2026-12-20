#!/usr/bin/env node
// Sets up a deployment of Oggy: `npm create @and-then/oggy@latest [directory]`.
// Copies the template, generates the secrets, installs, creates the D1 database and offers the first deploy.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER_ID = '00000000-0000-4000-8000-000000000000';
const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));

// Opened per question, so it doesn't hold stdin while cf asks its own questions.
async function ask(question) {
	const prompt = createInterface({ input: process.stdin, output: process.stdout });
	const answer = await prompt.question(question);
	prompt.close();
	return answer.trim();
}

const dir = resolve(process.argv[2] || (await ask('Directory for your deployment (my-oggy): ')) || 'my-oggy');
const shownDir = relative(process.cwd(), dir) || '.';
if (existsSync(dir) && readdirSync(dir).length > 0) {
	console.error(`${shownDir} already exists and isn't empty.`);
	process.exit(1);
}

// On Windows, npm and cf are .cmd files, which only run through a shell.
const run = (command, args, options) => execFileSync(command, args, { cwd: dir, shell: process.platform === 'win32', ...options });
// The deployment's own cf, not npx: under `npm create`, npx would run this package again.
const cfBin = join(dir, 'node_modules', '.bin', 'cf');
// cf prints its result as JSON on stdout when that isn't a terminal.
const cf = (...args) => JSON.parse(run(cfBin, [...args, '--quiet'], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' }));
const edit = (file, change) => writeFileSync(join(dir, file), change(readFileSync(join(dir, file), 'utf8')));

try {
	console.log(`\nCreating your Oggy deployment in ${shownDir}\n`);
	cpSync(fileURLToPath(new URL('template', import.meta.url)), dir, { recursive: true });
	// npm leaves .gitignore files out of packages, so the template's is named gitignore.
	renameSync(join(dir, 'gitignore'), join(dir, '.gitignore'));

	edit('package.json', (text) => {
		const pkg = JSON.parse(text);
		pkg.name = basename(dir);
		pkg.dependencies = { '@and-then/oggy': `^${version}` };
		return JSON.stringify(pkg, null, '\t') + '\n';
	});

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

	let signedIn = false;
	try {
		signedIn = cf('auth', 'whoami').authenticated === true;
	} catch {
		// Treated as signed out.
	}
	if (!signedIn) {
		console.log('\nSign in to Cloudflare in the browser window that opens.');
		run(cfBin, ['auth', 'login'], { stdio: 'inherit' });
	}

	let id = cf('d1', 'list').find((database) => database.name === 'oggy')?.uuid;
	if (id) {
		console.log(`\nUsing the D1 database "oggy" that's already in your account.`);
	} else {
		id = cf('d1', 'create', '--name', 'oggy').uuid;
		console.log(`\nCreated the D1 database "oggy".`);
	}
	edit('cloudflare.config.ts', (text) => text.replaceAll(PLACEHOLDER_ID, id));
	edit('package.json', (text) => text.replaceAll(PLACEHOLDER_ID, id));
} catch (error) {
	console.error(`\nSetup stopped: ${error.message}\nDelete ${shownDir} and run this again once the problem is fixed.`);
	process.exit(1);
}

console.log(`
Your deployment is set up in ${shownDir}. .dev.vars holds its secrets:
sign in to the dashboard with ADMIN_TOKEN, and keep ENCRYPTION_KEY safe, because linked buckets' credentials can't be decrypted without it.`);

const firstDeploy = `cd ${shownDir} && npm run deploy -- --secrets-file .dev.vars`;
if (/^n/i.test(await ask('\nDeploy it now? (Y/n) '))) {
	console.log(`\nTo deploy it for the first time: ${firstDeploy}`);
} else {
	try {
		run('npm', ['run', 'deploy', '--', '--secrets-file', '.dev.vars'], { stdio: 'inherit' });
		console.log('\nDeployed. Open https://<your worker>/admin/ to sign in.');
	} catch {
		console.error(`\nThe deploy failed. Once the problem is fixed, run: ${firstDeploy}`);
		process.exitCode = 1;
	}
}
