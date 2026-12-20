import type { ImageResponse } from 'workers-og';

/** What workers-og renders: an HTML string or a React-like element tree. */
export type Element = ConstructorParameters<typeof ImageResponse>[0];

const truncate = (str: string, max: number) => (str.length > max ? str.slice(0, max - 1) + '…' : str).trimEnd();

export const classic = {
	id: 'builtin:classic',
	name: 'Classic',
	// Bump when the output changes, so existing images get new object keys.
	version: 1,
	params: ['title', 'subtitle'],
	config: { accent: '#eca013', background: '#faf1dd', color: 'black' } as Record<string, string>,

	render(params: Record<string, string>, config: Record<string, string>) {
		const { accent, background, color } = { ...classic.config, ...config };

		return {
			type: 'div',
			props: {
				style: {
					width: '1200px',
					height: '630px',
					borderTop: `12px solid ${accent}`,
					display: 'flex',
					flexDirection: 'column',
					justifyContent: 'flex-end',
					padding: '64px',
					background,
					color,
					fontFamily: 'sans-serif',
				},
				children: [
					{
						type: 'div',
						props: {
							style: { fontSize: '72px', fontWeight: '700', marginBottom: '24px' },
							children: truncate(params.title ?? '', 100),
						},
					},
					{
						type: 'div',
						props: {
							style: { width: '20%', height: '12px', display: 'block', backgroundColor: accent, marginBottom: '24px' },
						},
					},
					{
						type: 'div',
						props: {
							style: { fontSize: '36px', opacity: '0.7', fontWeight: '400' },
							children: truncate(params.subtitle ?? '', 60),
						},
					},
				],
			},
		} as unknown as Element;
	},
};
