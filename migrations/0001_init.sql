CREATE TABLE projects (
	id TEXT PRIMARY KEY,
	slug TEXT UNIQUE NOT NULL,
	name TEXT NOT NULL,
	template_id TEXT NOT NULL DEFAULT 'builtin:classic',
	template_config TEXT NOT NULL DEFAULT '{}',
	-- Storage is set up after the project is created, so these stay null until then.
	storage_mode TEXT, -- 'managed' | 'linked'
	account_id TEXT,
	bucket TEXT,
	public_base_url TEXT,
	access_key_id TEXT, -- null for managed (uses Oggy's own token)
	secret_access_key_enc TEXT, -- null for managed
	created_at TEXT NOT NULL
);

CREATE TABLE api_keys (
	id TEXT PRIMARY KEY,
	project_id TEXT NOT NULL REFERENCES projects (id),
	name TEXT NOT NULL,
	prefix TEXT UNIQUE NOT NULL,
	hash TEXT NOT NULL,
	created_at TEXT NOT NULL,
	last_used_at TEXT,
	revoked_at TEXT
);

CREATE INDEX api_keys_project_id ON api_keys (project_id);

CREATE TABLE templates (
	id TEXT PRIMARY KEY,
	project_id TEXT REFERENCES projects (id), -- null = shared across projects
	name TEXT NOT NULL,
	html TEXT NOT NULL,
	version INTEGER NOT NULL DEFAULT 1,
	updated_at TEXT NOT NULL
);
