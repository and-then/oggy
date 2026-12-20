import type { Element } from './classic';

type Node = { type: string; props: Record<string, unknown> & { children?: (Node | string)[] | string } };

export const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

const decodeEntities = (str: string) =>
	str.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, code: string) =>
		code[0] !== '#' ? (ENTITIES[code.toLowerCase()] ?? match) : String.fromCodePoint(parseInt(code.slice(code[1] === 'x' ? 2 : 1), code[1] === 'x' ? 16 : 10)),
	);

// Splits on semicolons outside parentheses, so `url(data:image/png;base64,…)` stays whole.
const parseStyle = (style: string) =>
	Object.fromEntries(
		style
			.split(/;(?![^(]*\))/)
			.map((decl) => [decl.slice(0, decl.indexOf(':')).trim(), decl.slice(decl.indexOf(':') + 1).trim()])
			.filter(([prop, value]) => prop && value)
			.map(([prop, value]) => [prop.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()), value]),
	);

/**
 * Parses template HTML into the element tree workers-og renders, then fills in `{{ name }}` placeholders.
 * Values go into parsed text and attributes, never through the parser, so they can't become markup and need no escaping.
 * (workers-og's own HTML input doesn't decode entities, so escaped values would show up as `&lt;`.)
 */
export async function htmlToElement(html: string, params: Record<string, string>): Promise<Element> {
	const fill = (str: string) => decodeEntities(str).replace(PLACEHOLDER, (_, name) => params[name] ?? '');
	const root: Node = { type: 'div', props: { style: { display: 'flex', flexDirection: 'column' }, children: [] } };
	const stack = [root];
	const childrenOf = (node: Node) => node.props.children as (Node | string)[];

	await new HTMLRewriter()
		.on('*', {
			element(el) {
				const props: Node['props'] = { children: [] };
				for (const [name, value] of el.attributes) props[name] = name === 'style' ? parseStyle(fill(value)) : fill(value);
				const node = { type: el.tagName, props };
				childrenOf(stack[stack.length - 1]).push(node);
				if (VOID_TAGS.has(el.tagName)) return;
				stack.push(node);
				el.onEndTag(() => void stack.pop());
			},
			text({ text }) {
				// Text can arrive in several chunks: join them.
				const children = childrenOf(stack[stack.length - 1]);
				if (typeof children[children.length - 1] === 'string') children[children.length - 1] += text;
				else if (text) children.push(text);
			},
		})
		.transform(new Response(html))
		.text();

	// Fill in placeholders and drop whitespace between tags, which would otherwise become empty flex items.
	// Satori wants a lone text child as a plain string, and no children array on empty elements.
	const finish = (node: Node) => {
		const children = childrenOf(node)
			.map((child) => (typeof child === 'string' ? fill(child) : (finish(child), child)))
			.filter((child) => typeof child !== 'string' || child.trim());
		if (children.length === 0) delete node.props.children;
		else node.props.children = children.length === 1 && typeof children[0] === 'string' ? children[0] : children;
	};
	finish(root);

	return root as unknown as Element;
}
