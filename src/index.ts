import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { safeEqual } from './crypto';
import admin from './admin';
import images from './images';

export type App = { Bindings: Env };

const app = new Hono<App>();

app.onError((err, c) => {
	if (err instanceof HTTPException) {
		return c.json({ error: err.message || 'Error' }, err.status);
	}
	console.error(err);
	return c.json({ error: 'Internal server error' }, 500);
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));

app.use('/admin/api/*', async (c, next) => {
	const token = c.req.header('Authorization')?.replace(/^Bearer /, '') ?? '';
	if (!c.env.ADMIN_TOKEN || !(await safeEqual(token, c.env.ADMIN_TOKEN))) {
		throw new HTTPException(401, { message: 'Unauthorized' });
	}
	await next();
});

app.route('/admin/api', admin);
app.route('/v1', images);

export default app;
