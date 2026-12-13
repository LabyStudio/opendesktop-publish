# opendesktop-publish

[![CI](https://github.com/LabyStudio/opendesktop-publish/actions/workflows/ci.yml/badge.svg)](https://github.com/LabyStudio/opendesktop-publish/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/LabyStudio/opendesktop-publish)](https://github.com/LabyStudio/opendesktop-publish/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Publish your releases to the **[KDE Store](https://store.kde.org)**, **[Pling](https://www.pling.com)**,
**[AppImageHub](https://www.appimagehub.com)** and the other opendesktop.org stores, straight from GitHub Actions.

- **One line per project:** `release: auto` publishes your GitHub release: its Linux assets, its tag as the version and its notes as the changelog.
- **Files:** uploads release files or adds download links. Package type and architecture are detected from the file names, or set per line.
- **Tags:** sets each file's version, description, package type, architecture, release channel and devices.
- **Archiving:** archives the files the new release replaces.
- **Changelog:** adds a changelog entry, for example from your GitHub release notes.
- **Version:** updates the product's Version field.
- **Reruns:** files that are already on the product are not uploaded again.

## Usage

1. Add the opendesktop.org account that owns the product as two repository secrets
   (**Settings → Secrets and variables → Actions**):
   `OPENDESKTOP_USERNAME` (e-mail or username) and `OPENDESKTOP_PASSWORD`.
2. Add a workflow that runs when you publish a release:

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
          product-id: https://www.appimagehub.com/p/1234567/
          username: ${{ secrets.OPENDESKTOP_USERNAME }}
          password: ${{ secrets.OPENDESKTOP_PASSWORD }}
          release: auto
          archive-previous: replaced
```

That is all. For a release `v2.5.6` with these assets:

| Asset | On the store |
|---|---|
| `app-2.5.6-linux-x86_64.AppImage` | uploaded; AppImage, x86_64, version 2.5.6 |
| `app-2.5.6-linux-amd64.deb` | uploaded; Debian, x86_64, version 2.5.6 |
| `app-2.5.6-linux-x86_64.flatpak` | uploaded; Flatpak, x86_64, version 2.5.6 |
| `app-2.5.6.tar.gz` | uploaded; Source code |
| `app-2.5.6-mac.dmg`, `*.exe`, `*.blockmap`, `latest-*.yml`, checksums | left out |

The product's version becomes `2.5.6`, the release notes become the changelog entry "2.5.6",
and `archive-previous: replaced` archives the 2.5.5 files. The repository's own token reads the
release, so private repositories work too.

`release: auto` takes the release that triggered the workflow. On a tag push it takes that tag's
release, and otherwise the latest release; you can also name a tag. Run it with `dry-run: true`
to see what it would change without changing anything.

## Examples

### Choosing release assets and their tags

`release-assets` picks assets by name and sets options per line; anything detected from the
name fills in what a line leaves out. `!` lines leave assets out.

```yaml
    release: auto
    release-channel: stable
    release-assets: |
      *.AppImage  description="Runs on any distribution"
      *.deb       description="Debian and Ubuntu"
      !*arm64*
```

### Files built in the workflow

`files` uploads files from the runner instead, for example right after the build. Each line has
its own tags, and options given outside `files` (here the release channel) apply to every line.

```yaml
- uses: LabyStudio/opendesktop-publish@v1
  with:
    product-id: 1234567
    username: ${{ secrets.OPENDESKTOP_USERNAME }}
    password: ${{ secrets.OPENDESKTOP_PASSWORD }}
    version: ${{ github.ref_name }}
    release-channel: stable
    files: |
      dist/*-linux-x86_64.AppImage  package-type=appimage architecture=x86_64
      dist/*-linux-arm64.AppImage   package-type=appimage architecture=arm64
      dist/*-linux-amd64.deb        package-type=debian   architecture=x86_64 description="Debian and Ubuntu"
      dist/*-linux-x86_64.flatpak   package-type=flatpak  architecture=x86_64
      !dist/*.blockmap
    archive-previous: replaced
    changelog-file: release-notes.md
```

### KDE Store: Plasma widget

```yaml
name: Release
on:
  push:
    tags: ['v*']

jobs:
  kde-store:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - name: Package
        run: |
          VERSION=$(jq -r .KPlugin.Version package/metadata.json)
          echo "VERSION=$VERSION" >> "$GITHUB_ENV"
          (cd package && zip -r "../my-widget-$VERSION.plasmoid" .)
      - uses: LabyStudio/opendesktop-publish@v1
        with:
          product-id: https://store.kde.org/p/1234567/
          username: ${{ secrets.OPENDESKTOP_USERNAME }}
          password: ${{ secrets.OPENDESKTOP_PASSWORD }}
          version: ${{ env.VERSION }}
          files: my-widget-*.plasmoid
          # "Get New Widgets" offers every compatible file: keep only the new one
          # there, while older versions stay downloadable on the product page.
          archive-previous: all
          archive-method: ocs-incompatible
          changelog-file: CHANGELOG-latest.md
```

### Pling: Arch Linux package

```yaml
- uses: LabyStudio/opendesktop-publish@v1
  with:
    product-id: https://www.pling.com/p/1234568/
    username: ${{ secrets.OPENDESKTOP_USERNAME }}
    password: ${{ secrets.OPENDESKTOP_PASSWORD }}
    version: ${{ steps.version.outputs.version }}
    files: build/*-x86_64.pkg.tar.zst
    file-description: Arch Linux package (also on the AUR)
    package-type: arch
    architecture: x86_64
    release-channel: stable
    devices: desktop
    archive-previous: replaced
```

### Download links instead of uploads

```yaml
    urls: |
      https://github.com/me/app/releases/latest  name=latest description="All downloads on GitHub"
      https://github.com/me/app/releases/download/${{ github.ref_name }}/app.tar.gz  package-type=source
    archive-previous: replaced
```

Uploading AppImages to the store instead of linking them is what AppImageUpdate's
`pling-v1-zsync` update information needs.

## Inputs

| Input | Default | Description |
|---|---|---|
| `product-id` | **required** | The product id (`/p/<id>/`) or the product URL on any of the stores. |
| `username` | | E-mail or username of the account that owns the product. Pass it from a secret. |
| `password` | | Its password. Pass it from a secret. |
| `release` | | Publish a GitHub release: `auto` (the release or tag that triggered the run, else the latest), `latest`, or a tag. Its Linux assets are uploaded, its tag becomes the version and its notes the changelog. |
| `release-assets` | every Linux download | Which assets of `release` to publish: one glob per line with optional line options; `!` lines exclude. By default every AppImage, .deb, .rpm, Flatpak, Snap, Arch package, .plasmoid and archive; macOS and Windows builds, checksums, signatures and update metadata are left out. |
| `release-notes` | `true` | Use the release notes as the changelog entry when `changelog` isn't set. |
| `repository` | this repository | Repository of `release` (`owner/name`). |
| `github-token` | `github.token` | Token that reads the release and downloads its assets. |
| `version` | the release's tag | Sets the product's Version field. A leading `v` is dropped, so `github.ref_name` works. |
| `files` | | Files to upload: one path or glob (`*`, `**`, `?`, `[…]`) per line, followed by optional [line options](#line-options). Lines starting with `!` exclude files. A line that matches nothing fails the run before anything is sent. |
| `urls` | | Download links to add, one per line, followed by optional line options. |
| `link-name` | last part of the URL | Name of the link when `urls` has a single line (same as `name=`). |
| `file-version` | `version` | Version of the new files. |
| `file-description` | | Description of the new files, at most 140 characters. |
| `package-type` | | `appimage`, `debian`, `opensuse`, `redhat`, `arch`, `flatpak`, `snap`, `source`, any other name the category offers, or a tag id. |
| `architecture` | | `x86_64`, `arm64`, …; several separated by commas. |
| `release-channel` | | `stable`, `beta` or `git`. |
| `devices` | | `desktop`, …; several separated by commas. |
| `ocs-compatible` | site default | Whether apps (Get New Stuff, Discover) offer the new files. |
| `archive-previous` | `none` | Which of the files already on the product to archive: `none`; `replaced`, files with the same name as a new file apart from version numbers (`app-1.2-x86_64.AppImage` is replaced by `app-1.3-x86_64.AppImage`); `same-name`; `matching`, names matching `archive-pattern`; or `all`. |
| `archive-pattern` | | Regular expression for file names, for `matching`. |
| `archive-method` | `delete` | `delete` removes the file from the product page; the store keeps it archived with its download count. `ocs-incompatible` keeps it on the page but apps stop offering it. |
| `skip-existing` | `true` | Keep a file that is already on the product (same name and size, or the same link) instead of uploading it again. |
| `changelog` | | Text of a changelog entry (Markdown). An entry with the same title is updated, not duplicated. |
| `changelog-file` | | Read the changelog text from this file. |
| `changelog-title` | `version` | Title of the changelog entry. |
| `dry-run` | `false` | Sign in and read the product, then print what would change without changing anything. Without credentials it only checks the inputs. |
| `summary` | `true` | Write what was published to the job summary. |
| `base-url` | `https://www.opendesktop.org` | The site. All stores share it. |
| `user-agent` | `opendesktop-publish-action/1 (+…)` | Must name the tool: the site challenges browser user agents and blocks curl's. |

### Line options

A line of `release-assets`, `files` or `urls` can override the inputs above for its own files:

```
<path, glob or URL>  [version=…] [description=…] [name=…] [ocs-compatible=true|false]
                     [package-type=…] [architecture=…] [release-channel=…] [devices=…]
```

Quote values that contain spaces: `description="Debian and Ubuntu"`. Separate several values
with commas: `architecture=x86_64,arm64`. `name=` sets the file name shown on the store; on a
`files` line it is only allowed when the line matches a single file.

Tag names are checked against the product's category before anything is uploaded. A name the
category doesn't offer fails the run, and the error lists what the category does offer.
Tags detected from release asset names are set only when the category offers them. Some
categories have no file tags at all, for example Plasma widgets on the KDE Store; there tags
are skipped.

The store rewrites some characters in file names (`x86_64` becomes `x86-64`); names are compared
without that difference, for reruns and for `replaced`.

## Outputs

| Output | Description |
|---|---|
| `product-url` | URL of the product. |
| `file-ids` | JSON array of the ids of the published files. |
| `files` | JSON array of `{"id", "name", "action"}`, where `action` is `uploaded`, `linked` or `kept`. |
| `archived-file-ids` | JSON array of the ids of the archived files. |
| `previous-version` | The product's Version field before the run. |

## What a run does

1. With `release`, reads the GitHub release and picks its assets (they are downloaded only when uploaded).
2. Signs in and opens the product's edit page. If the product isn't the account's, the run fails here.
3. Lists the product's files and checks the tags.
4. Uploads the files and adds the links, then sets their version, description and tags.
5. Archives the previous files. This happens after the upload, so the product always has a download.
6. Saves the changelog entry.
7. Sets the product version, then reads the edit page back to confirm that only the version changed.

Every step logs what it does. A failed step stops the run, and running it again is safe:
files already uploaded are kept, the changelog entry is updated rather than duplicated, and a
version that is already set is left alone.

## How it works

The opendesktop.org stores share one backend
([ocs-webserver](https://invent.kde.org/webapps/ocs-webserver) with
[ocs-fileserver](https://invent.kde.org/webapps/ocs-fileserver)) and one account. The
public OCS API is read only, so the action signs in like a browser and calls the same
endpoints as the product edit page. It reads those endpoints from the page itself:

| Step | Request |
|---|---|
| Sign in | `GET /login/`, then `POST /login/` with `email`, `password` and the form's hidden fields |
| Read the product | `GET /p/<id>/edit`: product form, `data-*-uri` attributes, file server address |
| List files | `GET /p/<id>/getfilesajax?collection_id=…&status=active` |
| Upload | multipart `POST` to the file server, then `POST /p/<id>/addpploadfile/` |
| Add a link | `POST /file/link/` with `project_id`, `u`, `fn`, `fd` |
| File version, description | `POST /p/<id>/updatepploadfile/` with `file_id`, `file_version`, `file_description`, `ocs_compatible` |
| File tags | `GET /p/<id>/gettaggroupsforcatajax`, then `POST /p/<id>/updatefiletag/` |
| Archive | `POST /p/<id>/deletepploadfile/`, or `ocs_compatible=0` |
| Changelog | `GET /p/<id>/getupdatesajax`, `POST /p/<id>/saveupdateajax` |
| Product version | the product form, sent as a browser sends it, with only `version` changed |

If the store changes its pages, the run stops with a message naming what it couldn't find.

## Security

- The store has no access tokens, so the action needs the account password. Keep it in
  repository secrets; the action masks it in the log and sends it only to the sign-in form.
  A dedicated account that owns only the products you publish from CI limits the exposure.
- Run the action on trusted events only (tags, releases, pushes to your default branch,
  `workflow_dispatch`), never on `pull_request_target` from forks.
- Log lines and errors never contain cookies or the password.

## Development

```bash
npm ci
npm run lint
npm test
```

The action has no runtime dependencies, so there is no build step. The tests run the whole
publishing flow against a local fake of the store (`test/mock-site.js`).

## Acknowledgements

Thanks to [keeplet](https://github.com/navrocky/keeplet) (`kde-store-upload.sh`) and
[NowPlaying](https://github.com/ruinivist/NowPlaying) (`pling_upload.py`), whose scripts
mapped out the store's upload flow.

## License

[MIT](LICENSE)
