import { SELF, env } from 'cloudflare:test';

export async function adminFetch(method: string, path: string, body?: unknown) {
	const response = await SELF.fetch(`https://oggy.test/admin/api${path}`, {
		method,
		headers: { Authorization: 'Bearer test-admin-token', 'Content-Type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const isJson = response.headers.get('Content-Type')?.includes('json');
	return { status: response.status, body: (isJson ? await response.json() : null) as any, response };
}

export async function createProject(slug = 'blog') {
	const { body } = await adminFetch('POST', '/projects', { slug, name: `Project ${slug}` });
	return body.project as { id: string; slug: string };
}

export async function createKey(projectId: string, name = 'production') {
	const { body } = await adminFetch('POST', `/projects/${projectId}/keys`, { name });
	return body as { key: string; apiKey: { id: string; prefix: string } };
}

/** Points a project at a managed bucket without going through the Cloudflare API. */
export async function useManagedBucket(projectId: string, bucket: string) {
	await env.DB.prepare("UPDATE projects SET storage_mode = 'managed', account_id = 'acc123', bucket = ?, public_base_url = ? WHERE id = ?")
		.bind(bucket, `https://${bucket}.example.com`, projectId)
		.run();
}

export async function render(key: string, params: unknown) {
	const response = await SELF.fetch('https://oggy.test/v1/images', {
		method: 'POST',
		headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ params }),
	});
	return { status: response.status, body: (await response.json()) as any };
}
