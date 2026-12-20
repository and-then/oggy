export type Project = {
	id: string;
	slug: string;
	name: string;
	template_id: string;
	template_config: string;
	storage_mode: 'managed' | 'linked' | null;
	account_id: string | null;
	bucket: string | null;
	public_base_url: string | null;
	access_key_id: string | null;
	secret_access_key_enc: string | null;
	created_at: string;
};

export function getProject(db: D1Database, id: string) {
	return db.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first<Project>();
}

/** The project as the admin API returns it: config parsed, encrypted secret left out. */
export function toJson({ secret_access_key_enc, template_config, ...project }: Project) {
	return { ...project, template_config: JSON.parse(template_config) };
}
