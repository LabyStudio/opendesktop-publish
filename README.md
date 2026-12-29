# opendesktop-publish

[![CI](https://github.com/LabyStudio/opendesktop-publish/actions/workflows/ci.yml/badge.svg)](https://github.com/LabyStudio/opendesktop-publish/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/LabyStudio/opendesktop-publish)](https://github.com/LabyStudio/opendesktop-publish/releases)
[![Marketplace](https://img.shields.io/badge/marketplace-opendesktop--publish-blue?logo=github)](https://github.com/marketplace/actions/publish-to-kde-store-pling-and-appimagehub)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Publish your GitHub releases to the **[KDE Store](https://store.kde.org)**, **[Pling](https://www.pling.com)**,
**[AppImageHub](https://www.appimagehub.com)** and the other opendesktop.org stores.

- Uploads the release's Linux files, tagged with package type and architecture
- Sets the product version and adds the release notes as a changelog entry
- Archives the files the new version replaces
- Safe to rerun, with a dry-run mode

> [!IMPORTANT]
> This is an unofficial tool, not affiliated with opendesktop.org, KDE or Pling. The stores have
> no write API yet, so it uses the same web pages as the product editor; see
> [How it works](#how-it-works).

## Quick start

Add the account that owns the product as the repository secrets `OPENDESKTOP_USERNAME` and
`OPENDESKTOP_PASSWORD`, then add this workflow:

```yaml
name: Store
on:
  release:
    types: [published]

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: LabyStudio/opendesktop-publish@v1
        with:
          product-id: 1234567   # or the product URL
          username: ${{ secrets.OPENDESKTOP_USERNAME }}
          password: ${{ secrets.OPENDESKTOP_PASSWORD }}
          release: auto
          archive-previous: replaced
```

For a release `v2.5.6`, that does this:

| Release asset | On the store |
|---|---|
| `app-2.5.6-linux-x86_64.AppImage` | AppImage, x86_64 |
| `app-2.5.6-linux-amd64.deb` | Debian, x86_64 |
| `app-2.5.6-linux-x86_64.flatpak` | Flatpak, x86_64 |
| `app-2.5.6.tar.gz` | Source code |
| `.dmg`, `.exe`, `.blockmap`, `latest-*.yml`, checksums | left out |

The product version becomes `2.5.6`, the release notes become the changelog entry, and the
2.5.5 files are archived. Add `dry-run: true` to see what would change first.

> [!NOTE]
> Releases created by another workflow with `GITHUB_TOKEN` don't trigger `on: release`.
> In that case, call this step from the workflow that creates the release.

## Examples

**Pick assets and describe them.** Detected tags fill in whatever a line leaves out.

```yaml
release: auto
release-channel: stable
release-assets: |
  *.AppImage  description="Runs on most distributions"
  *.deb       description="Debian and Ubuntu"
  !*arm64*
```

**Upload files built in the workflow** instead of release assets:

```yaml
version: ${{ github.ref_name }}
files: |
  dist/*.AppImage  package-type=appimage architecture=x86_64
  dist/*.deb       package-type=debian   architecture=x86_64
  !dist/*.blockmap
changelog-file: release-notes.md
```

**KDE Store Plasma widget:** only the newest file is offered in "Get New Widgets", while
older ones stay downloadable on the page.

```yaml
version: ${{ env.VERSION }}
files: my-widget-*.plasmoid
archive-previous: all
archive-method: ocs-incompatible
```

**Download links** instead of uploads:

```yaml
urls: |
  https://github.com/me/app/releases/latest  name=latest description="All downloads on GitHub"
```

## Inputs

| Input | Default | Description |
|---|---|---|
| `product-id` | **required** | Product id or URL from any of the stores. |
| `username`, `password` | | The account that owns the product. Pass them from secrets. |
| `release` | | `auto` (the triggering release or tag, else the latest), `latest`, or a tag. |
| `release-assets` | all Linux downloads | Assets to publish: one glob per line, with [line options](#line-options). `!` excludes. |
| `release-notes` | `true` | Use the release notes as the changelog. |
| `repository` | this repository | Repository of `release`. |
| `github-token` | `github.token` | Token that reads the release. |
| `files` | | Files to upload: one glob per line, with line options. `!` excludes. |
| `urls` | | Links to add: one per line, with line options. |
| `version` | the release tag | The product's Version field. A leading `v` is dropped. |
| `changelog` / `changelog-file` | | Changelog text (Markdown). An entry with the same title is updated. |
| `changelog-title` | `version` | Title of the changelog entry. |
| `archive-previous` | `none` | Old files to archive: `none`, `replaced` (same name apart from the version), `same-name`, `matching`, `all`. |
| `archive-pattern` | | Regular expression, for `matching`. |
| `archive-method` | `delete` | `delete` hides the file and keeps it archived. `ocs-incompatible` keeps it on the page but out of apps. |
| `skip-existing` | `true` | Don't upload a file again if one with the same name and size is already there. |
| `dry-run` | `false` | Show what would change without changing anything. |
| `summary` | `true` | Write a job summary. |

These apply to every file, and each line can override them:

| Input | Values |
|---|---|
| `package-type` | `appimage`, `debian`, `redhat`, `opensuse`, `arch`, `flatpak`, `snap`, `source` |
| `architecture` | `x86_64`, `arm64`, … |
| `release-channel` | `stable`, `beta`, `git` |
| `devices` | `desktop`, … |
| `file-version` | defaults to `version` |
| `file-description` | at most 140 characters |
| `ocs-compatible` | whether apps (Get New Stuff, Discover) offer the file |

<details>
<summary>Rarely needed inputs</summary>

| Input | Default | Description |
|---|---|---|
| `link-name` | end of the URL | Name of the link when `urls` has a single line. |
| `base-url` | `https://www.opendesktop.org` | The site; all stores share it. |
| `user-agent` | `opendesktop-publish-action/1 (+…)` | Must name the tool: the site blocks browser and curl user agents. |

</details>

### Line options

```
<glob or URL>  version=… description=… name=… ocs-compatible=… package-type=… architecture=… release-channel=… devices=…
```

Quote values with spaces (`description="Debian and Ubuntu"`). Separate several values with
commas (`architecture=x86_64,arm64`). A tag the product's category doesn't offer fails the run
before anything is uploaded; detected tags are just skipped.

## Outputs

| Output | Description |
|---|---|
| `product-url` | URL of the product. |
| `files` | JSON array of `{id, name, action}`, where `action` is `uploaded`, `linked` or `kept`. |
| `file-ids`, `archived-file-ids` | JSON arrays of file ids. |
| `previous-version` | The Version field before the run. |

## How it works

The stores share one backend and have no write API, so the action signs in like a browser and
uses the same requests as the product edit page. New files go up before old ones are archived,
so the product always has a download. The product version is saved last and read back to check
that nothing else changed. If the store changes its pages, the run stops and says what it
couldn't find.

<details>
<summary>Requests used</summary>

| Step | Request |
|---|---|
| Sign in | `GET` / `POST /login/` |
| Read the product | `GET /p/<id>/edit` |
| List files | `GET /p/<id>/getfilesajax` |
| Upload | `POST /p/<id>/uploadticket/`, file server upload, then `POST /p/<id>/addpploadfile/` |
| Add a link | `POST /file/link/` |
| File details | `POST /p/<id>/updatepploadfile/` |
| File tags | `GET /p/<id>/gettaggroupsforcatajax`, `POST /p/<id>/updatefiletag/` |
| Archive | `POST /p/<id>/deletepploadfile/` |
| Changelog | `GET /p/<id>/getupdatesajax`, `POST /p/<id>/saveupdateajax` |
| Product version | the product form, with only `version` changed |

</details>

## Security and privacy

- The store has no access tokens, so the action needs the account password. Keep it in secrets.
  It is masked in the log and sent only to the opendesktop.org sign-in form.
- The action collects nothing. It runs in your workflow and talks only to opendesktop.org and,
  for `release`, the GitHub API. No data goes to the author or anyone else.
- Run the action only on trusted events (releases, tags, pushes, `workflow_dispatch`), never on
  `pull_request_target`.
- A run makes a handful of requests per file, once per release. Don't run it on a schedule.

Questions and problems: [GitHub Issues](https://github.com/LabyStudio/opendesktop-publish/issues).

## Development

```bash
npm ci && npm run lint && npm test
```

No runtime dependencies and no build step. The tests run against a fake store
(`test/mock-site.js`).

## License

[MIT](LICENSE)
