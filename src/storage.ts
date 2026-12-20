import { AwsClient } from 'aws4fetch';
import { HTTPException } from 'hono/http-exception';
import { decrypt, ulid } from './crypto';
import type { Project } from './projects';

export type Storage = { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string; publicBaseUrl: string };

const REQUIRED_SETTINGS = {
	managed: ['CF_ACCOUNT_ID', 'CF_API_TOKEN', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
	linked: ['ENCRYPTION_KEY'],
} as const;

/** The settings a storage mode needs that aren't set. A custom domain for managed buckets also needs its zone. */
export function missingSettings(env: Env, mode: 'managed' | 'linked'): string[] {
	const required: string[] = [...REQUIRED_SETTINGS[mode]];
	if (mode === 'managed' && env.MANAGED_DOMAIN) required.push('CF_ZONE_ID');
	return required.filter((name) => !env[name as keyof Env]);
}

export function requireSettings(env: Env, mode: 'managed' | 'linked') {
	const missing = missingSettings(env, mode);
	if (missing.length) {
		const label = mode === 'managed' ? 'Managed' : 'Linked';
		throw new HTTPException(409, { message: `${label} buckets need these settings: ${missing.join(', ')}` });
	}
}

/** The storage a project renders into: managed buckets use Oggy's own R2 token, linked ones their own. */
export async function storageFor(project: Project, env: Env): Promise<Storage | null> {
	if (!project.storage_mode || !project.account_id || !project.bucket || !project.public_base_url) return null;
	const linked = project.storage_mode === 'linked';
	requireSettings(env, project.storage_mode);
	return {
		accountId: project.account_id,
		bucket: project.bucket,
		accessKeyId: linked ? project.access_key_id! : env.R2_ACCESS_KEY_ID,
		secretAccessKey: linked ? await decrypt(project.secret_access_key_enc!, env.ENCRYPTION_KEY) : env.R2_SECRET_ACCESS_KEY,
		publicBaseUrl: project.public_base_url,
	};
}

/** Sends a request for one object to the bucket's R2 S3 API endpoint. */
export function s3(storage: Storage, key: string, init: RequestInit = {}) {
	const client = new AwsClient({ accessKeyId: storage.accessKeyId, secretAccessKey: storage.secretAccessKey, service: 's3', region: 'auto', retries: 1 });
	return client.fetch(`https://${storage.accountId}.r2.cloudflarestorage.com/${storage.bucket}/${key}`, init);
}

export const publicUrl = (storage: Storage, key: string) => `${storage.publicBaseUrl}/${key}`;

/** Writes, reads back and deletes a probe object. Throws a 422 describing the first step that failed. */
export async function probe(storage: Storage) {
	const key = `.oggy-probe-${ulid()}`;
	const steps: [string, RequestInit, (r: Response) => Promise<boolean>][] = [
		['write', { method: 'PUT', body: 'oggy probe' }, async () => true],
		['read', { method: 'GET' }, async (r) => (await r.text()) === 'oggy probe'],
		['delete', { method: 'DELETE' }, async () => true],
	];

	for (const [step, init, check] of steps) {
		const response = await s3(storage, key, init).catch((err) => new Response(String(err), { status: 599 }));
		if (!response.ok || !(await check(response))) {
			throw new HTTPException(422, { message: `Bucket probe failed to ${step} an object (HTTP ${response.status})` });
		}
	}
}

/** Calls the Cloudflare REST API and returns its `result`. Failures become a 502 with Cloudflare's error messages. */
async function cloudflare<T>(env: Env, method: string, path: string, body?: unknown): Promise<T> {
	const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
		method,
		headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const json = (await response.json().catch(() => ({}))) as { result?: T; errors?: { message: string }[] };
	if (!response.ok) {
		const messages = json.errors?.map((e) => e.message).join('; ') || `HTTP ${response.status}`;
		throw new HTTPException(502, { message: `Cloudflare API: ${messages}` });
	}
	return json.result as T;
}

/**
 * Creates the bucket `oggy-<slug>` (or reuses it) and makes it public, on `<slug>.<MANAGED_DOMAIN>`, or on its
 * r2.dev domain when `useR2Dev` is set or there is no MANAGED_DOMAIN. Cloudflare rate-limits r2.dev, so it's for testing.
 */
export async function createManagedBucket(env: Env, slug: string, useR2Dev: boolean) {
	const bucket = `oggy-${slug}`;
	const base = `/accounts/${env.CF_ACCOUNT_ID}/r2/buckets`;

	const exists = await cloudflare(env, 'GET', `${base}/${bucket}`).then(
		() => true,
		() => false,
	);
	if (!exists) await cloudflare(env, 'POST', base, { name: bucket });

	if (useR2Dev || !env.MANAGED_DOMAIN) {
		const { domain } = await cloudflare<{ domain: string }>(env, 'PUT', `${base}/${bucket}/domains/managed`, { enabled: true });
		return { bucket, publicBaseUrl: `https://${domain}` };
	}

	const domain = `${slug}.${env.MANAGED_DOMAIN}`;
	await cloudflare(env, 'POST', `${base}/${bucket}/domains/custom`, { domain, enabled: true, zoneId: env.CF_ZONE_ID });
	return { bucket, publicBaseUrl: `https://${domain}` };
}
