import { randomHex, safeEqual, sha256Hex, ulid } from './crypto';
import type { Project } from './projects';

/** Creates a key of the form `oggy_<prefix>_<secret>`. The full key is only returned here; D1 keeps its hash. */
export async function createApiKey(db: D1Database, projectId: string, name: string) {
	const prefix = randomHex(4);
	const key = `oggy_${prefix}_${randomHex(20)}`;
	const apiKey = { id: ulid(), project_id: projectId, name, prefix, created_at: new Date().toISOString(), last_used_at: null, revoked_at: null };

	await db
		.prepare('INSERT INTO api_keys (id, project_id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
		.bind(apiKey.id, projectId, name, prefix, await sha256Hex(key), apiKey.created_at)
		.run();

	return { key, apiKey };
}

/** Resolves an `Authorization: Bearer oggy_…` header to its key and project, or null if it isn't a valid, unrevoked key. */
export async function authenticate(db: D1Database, header: string | undefined) {
	const match = header?.match(/^Bearer (oggy_([0-9a-f]{8})_[0-9a-f]{40})$/);
	if (!match) return null;
	const [, key, prefix] = match;

	const row = await db
		.prepare(
			`SELECT api_keys.id AS key_id, api_keys.hash AS key_hash, projects.*
			FROM api_keys JOIN projects ON projects.id = api_keys.project_id
			WHERE api_keys.prefix = ? AND api_keys.revoked_at IS NULL`,
		)
		.bind(prefix)
		.first<Project & { key_id: string; key_hash: string }>();
	if (!row || !(await safeEqual(await sha256Hex(key), row.key_hash))) return null;

	const { key_id, key_hash, ...project } = row;
	return { keyId: key_id, project };
}

export function touchApiKey(db: D1Database, keyId: string) {
	return db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').bind(new Date().toISOString(), keyId).run();
}
