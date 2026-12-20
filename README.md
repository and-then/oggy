# Oggy

Oggy renders Open Graph images and stores them in Cloudflare R2. You run it on your own Cloudflare account.

Your backend sends Oggy a title (or whatever your template takes), and Oggy returns a public URL to a PNG. Each image is rendered once. After that, Oggy returns the URL of the stored image, and crawlers fetch it straight from R2 without touching the Worker.

```
your backend ──POST /v1/images──► Oggy Worker ──► D1 (projects, keys, templates)
                                      │
                                      ├─ image already in the bucket? ──► return its URL
                                      └─ otherwise render it, store it, return its URL

crawler ──► https://<bucket's public domain>/<hash>.png   (served by R2)
```

- **Projects.** One Oggy can serve several sites. Each project has its own bucket, API keys and template.
- **Storage.** Oggy can create a bucket for a project (a *managed* bucket), or use one you already have (a *linked* bucket, which may live in another Cloudflare account).
- **Templates.** Use the built-in `classic` layout with your own colours, or write your own in HTML and CSS.
- **Dashboard.** Manage everything at `/admin/`, or use the admin API directly.

## Setting it up

Oggy is the npm package `@and-then/oggy`. Your deployment is a small repository of your own that installs it and holds your settings, so updating Oggy never conflicts with your configuration.

You need a Cloudflare account with R2 enabled, and Node.js 22.19 or later.

### 1. Create your deployment

```sh
npm create @and-then/oggy@latest my-oggy
```

This creates the `my-oggy` repository and installs Oggy. It doesn't touch your Cloudflare account.

It also writes `.dev.vars` with two generated secrets. You sign in to the dashboard with `ADMIN_TOKEN`. `ENCRYPTION_KEY` encrypts the credentials of linked buckets, and they can't be decrypted without it, so keep it safe. `.dev.vars` is gitignored.

### 2. Create the database

```sh
cd my-oggy
npx cf auth login
npx cf d1 create --name oggy
```

The last command prints the new database's ID. Replace the placeholder `00000000-0000-4000-8000-000000000000` with it in `cloudflare.config.ts`. That's the only place it goes: `npm run deploy` and `npm run dev` read it from there.

### 3. Deploy

The secrets declared in `cloudflare.config.ts` must be set before a deploy succeeds, so the first deploy uploads them from `.dev.vars`:

```sh
npm run deploy -- --secrets-file .dev.vars
```

This creates the database tables the first time, then deploys. `cf` asks you to confirm the migration. Later deploys are just `npm run deploy`.

Open `https://<your worker>/admin/` and sign in with your `ADMIN_TOKEN`. To serve Oggy from your own domain, uncomment `domains` in `cloudflare.config.ts`.

At this point you can use linked buckets. To let Oggy create buckets itself, read on.

### 4. Optional: managed buckets

A managed bucket is one Oggy creates for a project, named `oggy-<project slug>`. To enable them:

1. In `cloudflare.config.ts`, set `CF_ACCOUNT_ID` to your account ID.
2. Create an API token (**My Profile → API Tokens → Create Token → Custom token**) with the permission **Account → Workers R2 Storage → Edit**, and save it:
   ```sh
   npx cf workers secrets update CF_API_TOKEN --worker oggy --type secret_text
   ```
3. Create an R2 API token (**R2 → Manage API tokens → Create API token**) with **Object Read & Write** on all buckets. Save its S3 credentials:
   ```sh
   npx cf workers secrets update R2_ACCESS_KEY_ID --worker oggy --type secret_text
   npx cf workers secrets update R2_SECRET_ACCESS_KEY --worker oggy --type secret_text
   ```
4. Choose how managed buckets are served:
   - **Your own domain (recommended).** Set `MANAGED_DOMAIN` to a domain on a zone in your account, such as `images.example.com`, and set `CF_ZONE_ID` to that zone's ID. A project with the slug `blog` is then served from `blog.images.example.com`.
   - **r2.dev.** Leave `MANAGED_DOMAIN` empty and Oggy uses each bucket's `r2.dev` URL. Cloudflare rate-limits these URLs, so use them for testing only.
5. Uncomment the three secrets under `// Only needed for managed buckets` in `cloudflare.config.ts`, so a deploy fails if one goes missing, and deploy again.

## Updating

New versions of Oggy are published to npm and listed in the [changelog](CHANGELOG.md).

- **With Dependabot.** Your deployment includes a Dependabot configuration, so if your repository is on GitHub you get a pull request for each new version, with its changelog. Merge it and run `npm run deploy`.
- **By hand.** Run `npm install @and-then/oggy@latest`, then `npm run deploy`.

`npm run deploy` always applies new database migrations before deploying, so updates need no other steps unless the changelog says so under **Upgrading**. Before 1.0, `^0.1.0` in `package.json` only allows patch releases (0.1.x); a new minor version needs an explicit update, because it may change things.

## Cloudflare plan and costs

Oggy runs on the Workers Free plan, with one caveat: rendering an image takes more CPU time than the Free plan's 10 ms per request. Cloudflare tolerates occasional overruns, and Oggy only renders when an image doesn't exist yet, so this works for a low-traffic site. But it isn't guaranteed: a render that's cut off fails with error 1102, and the next request for the same image tries again. The Workers Paid plan removes the problem. Your Worker's metrics in the Cloudflare dashboard show how much CPU time renders take.

Everything else fits comfortably in the free allowances:

| Service | Free allowance | What Oggy uses |
|---|---|---|
| Worker requests | 100,000 a day | One per `POST /v1/images` and per admin API call. Crawlers fetch images from R2, not from the Worker |
| Dashboard | Unlimited | It's static assets, which are free |
| D1 | 5 million rows read and 100,000 written a day | A few rows read and one written per API call |
| R2 storage | 10 GB a month | An image is roughly 20–100 KB |
| R2 operations | 1 million Class A and 10 million Class B a month | Each API call checks the bucket (Class B). A new image adds one upload (Class A). Crawler downloads are Class B |
| R2 egress | Free | |

R2 needs an R2 subscription on your account, even if you stay within the free tier.

## Using it

1. In the dashboard, create a project and set up its storage.
2. Create an API key for it. The key is shown once, so copy it into your backend's secrets.
3. From your backend:

```sh
curl -X POST https://<your oggy>/v1/images \
  -H "Authorization: Bearer oggy_…" \
  -H "Content-Type: application/json" \
  -d '{"params": {"title": "Hello", "subtitle": "World"}}'
```

```json
{ "url": "https://blog.images.example.com/3f9c….png", "created": true }
```

`created` is `false` when the image already existed. The same params, template and template settings always give the same URL, so you can store the URL and reuse it.

Params must be strings of at most 1,000 characters, and only the params the template uses are allowed. Images are stored with `Cache-Control: public, max-age=31536000, immutable`.

## Templates

**Built in.** `builtin:classic` takes `title` and `subtitle`. Change its colours with the project's template config, for example `{"accent": "#eca013", "background": "#faf1dd", "color": "black"}`.

**Custom.** Write HTML with `{{ name }}` placeholders. Each placeholder becomes a param. Values are always inserted as text, so they can't add markup. Editing a template gives its images new URLs. The old images stay in the bucket.

Oggy renders with [Satori](https://github.com/vercel/satori), through [workers-og](https://github.com/kvnang/workers-og), which supports a subset of HTML and CSS:

- Use inline `style` attributes. `<style>` tags and classes are ignored.
- Layout is flexbox only. An element with more than one child needs `display: flex`.
- Images need an absolute URL.
- The font is Bitter, loaded from Google Fonts. `font-family` has no effect.

The template editor in the dashboard has a live preview.

## Admin API

Every admin request needs `Authorization: Bearer <ADMIN_TOKEN>`.

| Method and path | What it does |
|---|---|
| `GET /admin/api/config` | Which storage modes this deployment is set up for |
| `GET`, `POST /admin/api/projects` | List or create projects (`{ "slug", "name" }`) |
| `GET`, `PATCH`, `DELETE /admin/api/projects/:id` | Read, update (`name`, `template_id`, `template_config`) or delete a project |
| `POST /admin/api/projects/:id/storage/managed` | Create and attach a managed bucket. Send `{ "domain": "r2.dev" }` to use r2.dev |
| `POST /admin/api/projects/:id/storage/linked` | Link a bucket: `{ "account_id", "bucket", "access_key_id", "secret_access_key", "public_base_url" }`. Oggy tests it first |
| `GET`, `POST /admin/api/projects/:id/keys` | List keys, or create one (`{ "name" }`). The full key is only in the create response |
| `DELETE /admin/api/projects/:id/keys/:keyId` | Revoke a key |
| `GET`, `POST /admin/api/templates` | List templates, or create one (`{ "name", "html", "project_id"? }`). Without `project_id`, every project can use it |
| `GET`, `PATCH`, `DELETE /admin/api/templates/:id` | Read, edit or delete a custom template |
| `POST /admin/api/preview` | Render `{ "html" }` or `{ "template_id", "config" }` with `{ "params" }` to a PNG without storing it |

Deleting a project revokes its keys. Oggy never deletes a bucket: delete those yourself.

## Developing Oggy

This repository is the package. To work on it:

```sh
npm install
cp .dev.vars.example .dev.vars   # then fill in at least ADMIN_TOKEN
npm run dev                      # applies migrations locally, then serves http://localhost:8787/admin/
npm test
npm run typecheck
```

Rendering needs internet access, because the font comes from Google Fonts. The tests mock all other outgoing requests. CI also packs the package, installs it into a copy of the deployment template in [`create-oggy`](create-oggy), and builds that for deploy.

### Releasing

1. Update `version` in both `package.json` and `create-oggy/package.json` (they're released together, and `npm create` installs the Oggy of its own version), and add the release to `CHANGELOG.md`, with an **Upgrading** section if users need to do anything.
2. Commit, then tag and push: `git tag v0.2.0 && git push origin main v0.2.0`.
3. The release workflow runs the tests and stages both packages on npm through [trusted publishing](https://docs.npmjs.com/trusted-publishers), without a token. Approve them with 2FA under **Staged Packages** on npmjs.com, or with `npm stage approve <id>`.

## License

[MIT](LICENSE)
