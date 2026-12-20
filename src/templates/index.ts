import { HTTPException } from 'hono/http-exception';
import { ImageResponse } from 'workers-og';
import { classic } from './classic';
import { htmlToElement, PLACEHOLDER } from './html';

export const builtins = { [classic.id]: classic };

export type TemplateRow = { id: string; project_id: string | null; name: string; html: string; version: number; updated_at: string };
export type Template = { kind: 'builtin'; template: typeof classic } | { kind: 'custom'; template: TemplateRow };

const MAX_PARAM_LENGTH = 1000;

/** The params a template takes: declared by built-ins, the `{{ name }}` placeholders in custom HTML. */
export const paramsOf = ({ kind, template }: Template) =>
	kind === 'builtin' ? template.params : [...new Set([...template.html.matchAll(PLACEHOLDER)].map((m) => m[1]))];

/** Finds a template a project may use: a built-in, a shared custom template, or one of its own. */
export async function findTemplate(db: D1Database, templateId: string, projectId: string): Promise<Template | null> {
	if (templateId in builtins) return { kind: 'builtin', template: builtins[templateId] };
	const row = await db
		.prepare('SELECT * FROM templates WHERE id = ? AND (project_id IS NULL OR project_id = ?)')
		.bind(templateId, projectId)
		.first<TemplateRow>();
	return row ? { kind: 'custom', template: row } : null;
}

/**
 * Checks request params against the template's declared params and returns all of them, with omitted ones as ''.
 * Filling in the omitted ones means `{ title }` and `{ title, subtitle: '' }` hash to the same object key.
 */
export function validateParams(template: Template, input: unknown): Record<string, string> {
	if (input !== undefined && (typeof input !== 'object' || input === null || Array.isArray(input))) {
		throw new HTTPException(422, { message: 'params must be an object' });
	}
	const declared = paramsOf(template);
	const params = Object.fromEntries(declared.map((name) => [name, '']));

	for (const [name, value] of Object.entries(input ?? {})) {
		if (!declared.includes(name)) throw new HTTPException(422, { message: `Unknown param "${name}". Allowed: ${declared.join(', ')}` });
		if (typeof value !== 'string') throw new HTTPException(422, { message: `Param "${name}" must be a string` });
		if (value.length > MAX_PARAM_LENGTH) throw new HTTPException(422, { message: `Param "${name}" is longer than ${MAX_PARAM_LENGTH} characters` });
		params[name] = value;
	}
	return params;
}

export async function renderPng({ kind, template }: Template, params: Record<string, string>, config: Record<string, string>) {
	const element = kind === 'builtin' ? template.render(params, config) : await htmlToElement(template.html, params);
	return new ImageResponse(element, { width: 1200, height: 630, format: 'png' }).arrayBuffer();
}
