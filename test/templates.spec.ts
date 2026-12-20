import { fetchMock } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { htmlToElement } from '../src/templates/html';
import { adminFetch, createKey, createProject, render, useManagedBucket } from './helpers';

const html = `<div style="display:flex;flex-direction:column;width:1200px;height:630px;background:#123;color:white">
	<div style="font-size:64px">{{ title }}</div>
	<div style="width:20%;height:12px;background:orange"></div>
	<div>Tom &amp; Jerry</div>
</div>`;
const r2 = () => fetchMock.get('https://acc123.r2.cloudflarestorage.com');

beforeAll(() => fetchMock.activate());
beforeEach(() => fetchMock.disableNetConnect());
afterEach(() => fetchMock.assertNoPendingInterceptors());

describe('custom templates', () => {
	it('creates, lists, updates (bumping the version) and deletes a template', async () => {
		const created = await adminFetch('POST', '/templates', { name: 'Dark', html });
		expect(created.status).toBe(201);
		expect(created.body.template).toMatchObject({ name: 'Dark', html, version: 1, project_id: null, params: ['title'] });
		const id = created.body.template.id;

		const list = await adminFetch('GET', '/templates');
		expect(list.body.builtin).toEqual([expect.objectContaining({ id: 'builtin:classic', params: ['title', 'subtitle'] })]);
		expect(list.body.custom).toHaveLength(1);

		const updated = await adminFetch('PATCH', `/templates/${id}`, { html: html.replace('#123', '#456') });
		expect(updated.body.template.version).toBe(2);

		expect((await adminFetch('DELETE', `/templates/${id}`)).status).toBe(204);
		expect((await adminFetch('GET', `/templates/${id}`)).status).toBe(404);
	});

	it('validates input', async () => {
		expect((await adminFetch('POST', '/templates', { name: 'x' })).status).toBe(422);
		expect((await adminFetch('POST', '/templates', { name: 'x', html, project_id: 'nope' })).status).toBe(422);
	});

	it('does not delete a template a project uses', async () => {
		const project = await createProject();
		const { body } = await adminFetch('POST', '/templates', { name: 'Dark', html });
		await adminFetch('PATCH', `/projects/${project.id}`, { template_id: body.template.id });
		expect((await adminFetch('DELETE', `/templates/${body.template.id}`)).status).toBe(409);
	});

	it('only lets a project use shared templates and its own', async () => {
		const a = await createProject('a-project');
		const b = await createProject('b-project');
		const { body } = await adminFetch('POST', '/templates', { name: 'A only', html, project_id: a.id });

		expect((await adminFetch('PATCH', `/projects/${a.id}`, { template_id: body.template.id })).status).toBe(200);
		expect((await adminFetch('PATCH', `/projects/${b.id}`, { template_id: body.template.id })).status).toBe(422);
	});

	it('changes the object key when the template is edited', async () => {
		const project = await createProject('blog');
		await useManagedBucket(project.id, 'oggy-blog');
		const { key } = await createKey(project.id);
		const { body } = await adminFetch('POST', '/templates', { name: 'Dark', html });
		await adminFetch('PATCH', `/projects/${project.id}`, { template_id: body.template.id });

		const paths: string[] = [];
		r2()
			.intercept({ method: 'HEAD', path: (p) => (paths.push(p), true) })
			.reply(200, '')
			.times(2);

		await render(key, { title: 'Hello' });
		await adminFetch('PATCH', `/templates/${body.template.id}`, { name: 'Renamed' });
		await render(key, { title: 'Hello' });

		expect(paths[1]).not.toBe(paths[0]);
	});

	it('renders and stores a custom template', async () => {
		fetchMock.enableNetConnect(/fonts\.(googleapis|gstatic)\.com/);
		const project = await createProject('blog');
		await useManagedBucket(project.id, 'oggy-blog');
		const { key } = await createKey(project.id);
		const { body } = await adminFetch('POST', '/templates', { name: 'Dark', html });
		await adminFetch('PATCH', `/projects/${project.id}`, { template_id: body.template.id });

		r2().intercept({ method: 'HEAD', path: /\.png$/ }).reply(404, '');
		r2()
			.intercept({ method: 'PUT', path: /\.png$/, body: (b) => b.length > 1000 })
			.reply(200, '');

		const result = await render(key, { title: 'Hello <World>' });
		expect(result.status).toBe(200);
		expect(result.body.created).toBe(true);
		expect((await render(key, { subtitle: 'x' })).status).toBe(422);
	});
});

describe('htmlToElement', () => {
	it('substitutes values as text, so they can never become markup', async () => {
		const element = await htmlToElement('<p title="{{ a }}">Hi &amp; {{ a }}!</p>', { a: `<b>"x" & 'y'</b>` });
		expect(element).toEqual({
			type: 'div',
			props: {
				style: { display: 'flex', flexDirection: 'column' },
				children: [{ type: 'p', props: { title: `<b>"x" & 'y'</b>`, children: `Hi & <b>"x" & 'y'</b>!` } }],
			},
		});
	});

	it('turns style attributes into objects, handles void elements and drops whitespace between tags', async () => {
		const element = await htmlToElement(
			`<div style="display: flex; background-image: url(data:image/png;base64,AA==); font-size:{{ size }}">
				<img src="https://example.com/a.png" width="10">
				<span>{{ size }}</span>
			</div>`,
			{ size: '12px' },
		);
		expect((element as any).props.children[0]).toEqual({
			type: 'div',
			props: {
				style: { display: 'flex', backgroundImage: 'url(data:image/png;base64,AA==)', fontSize: '12px' },
				children: [
					{ type: 'img', props: { src: 'https://example.com/a.png', width: '10' } },
					{ type: 'span', props: { children: '12px' } },
				],
			},
		});
	});
});

describe('POST /admin/api/preview', () => {
	beforeEach(() => fetchMock.enableNetConnect(/fonts\.(googleapis|gstatic)\.com/));

	it('renders unsaved HTML to a PNG', async () => {
		const { status, response } = await adminFetch('POST', '/preview', { html, params: { title: 'Preview' } });
		expect(status).toBe(200);
		expect(response.headers.get('Content-Type')).toBe('image/png');
	});

	it('renders a built-in template with config', async () => {
		const { status } = await adminFetch('POST', '/preview', { template_id: 'builtin:classic', config: { accent: 'red' }, params: { title: 'x' } });
		expect(status).toBe(200);
	});

	it('rejects an unknown template', async () => {
		expect((await adminFetch('POST', '/preview', { template_id: 'nope' })).status).toBe(404);
	});
});
