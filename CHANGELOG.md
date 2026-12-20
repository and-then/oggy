# Changelog

Oggy follows [semantic versioning](https://semver.org). Before 1.0, a minor version (0.x.0) may contain breaking changes; they're listed under **Upgrading** with what to do.

## 0.3.1

No changes to Oggy itself. `@and-then/create-oggy` is now published from GitHub Actions through trusted publishing, like `@and-then/oggy`, so it comes with provenance too.

## 0.3.0

Set up a new deployment with `npm create @and-then/oggy@latest my-oggy`. It creates the repository, installs Oggy and generates the secrets. The starter folder moved to [`create-oggy/template`](create-oggy/template).

A new `oggy-migrate` command applies Oggy's migrations to the database in `cloudflare.config.ts`, so its ID no longer has to be repeated in `package.json`'s scripts.

The starter deploys with Cloudflare's `cf` CLI instead of Wrangler. Settings move from `wrangler.jsonc` to `cloudflare.config.ts`. Nothing changes in Oggy itself, and existing deployments keep working with Wrangler.

### Upgrading

Moving your deployment to `cf` is optional. It needs Node.js 22.19 or later. To move:

1. Copy `cloudflare.config.ts`, `wrangler.config.ts` and `package.json` from [`create-oggy/template`](create-oggy/template) into your repository (`create-oggy/template/package.json` leaves out `@and-then/oggy`, so keep yours). Wrangler still builds the Worker and serves the dashboard's files from `wrangler.config.ts`.
2. Move your settings from `wrangler.jsonc` into `cloudflare.config.ts`: your database ID, `CF_ACCOUNT_ID`, `MANAGED_DOMAIN`, `CF_ZONE_ID` and any `routes` (now `domains`). If you use managed buckets, uncomment their three secrets. Then delete `wrangler.jsonc`.
3. Add `.cloudflare/` to `.gitignore`, run `npm install` and `npm run deploy`. Your secrets and your database's applied migrations carry over, because `cf` uses the same migrations table as Wrangler. Local development state moves from `.wrangler/` to `.cloudflare/`, so your local database starts empty.

## 0.2.0

A redesigned admin dashboard at `/admin/`. It's still one static file with no build step, and nothing changes on the backend.

- Setting up a managed bucket shows a progress panel with each step and a running timer, and a message when it's done. Every other action shows a spinner while it runs and a message when it finishes or fails.
- A sign-in page replaces the `prompt()` box, and in-page dialogs replace `confirm()`.
- A setup checklist for new projects, template thumbnails, a better template editor, dark mode and a mobile layout.
- Built-in template settings are named fields instead of raw JSON.

### Upgrading

Saving a built-in template's settings from the dashboard now keeps only the keys the template knows (`accent`, `background`, `color`) and drops any others saved before.

## 0.1.1

No changes to Oggy itself. This is the first release published from GitHub Actions through trusted publishing, so it comes with provenance: a signed record of the commit and workflow that built it.

## 0.1.0

The first release.

- Projects, each with its own R2 bucket (managed by Oggy or linked), API keys and template.
- `POST /v1/images` renders an image once and returns its public R2 URL.
- The built-in `classic` template, and custom HTML templates.
- Admin API and dashboard at `/admin/`.
