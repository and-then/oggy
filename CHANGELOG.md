# Changelog

Oggy follows [semantic versioning](https://semver.org). Before 1.0, a minor version (0.x.0) may contain breaking changes; they're listed under **Upgrading** with what to do.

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
