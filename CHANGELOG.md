# Changelog

Oggy follows [semantic versioning](https://semver.org). Before 1.0, a minor version (0.x.0) may contain breaking changes; they're listed under **Upgrading** with what to do.

## 0.1.1

No changes to Oggy itself. This is the first release published from GitHub Actions through trusted publishing, so it comes with provenance: a signed record of the commit and workflow that built it.

## 0.1.0

The first release.

- Projects, each with its own R2 bucket (managed by Oggy or linked), API keys and template.
- `POST /v1/images` renders an image once and returns its public R2 URL.
- The built-in `classic` template, and custom HTML templates.
- Admin API and dashboard at `/admin/`.
