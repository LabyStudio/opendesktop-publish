# opendesktop-publish

A GitHub Action that publishes a new version of your product on the opendesktop.org stores:
**[KDE Store](https://store.kde.org)**, **[Pling](https://www.pling.com)**, **[AppImageHub](https://www.appimagehub.com)**,
gnome-look.org and the others. They all run on the same backend and share one account.

From your release workflow it can:

- upload release files (`.plasmoid`, AppImage, `.pkg.tar.zst`, tarballs, …) or add download links
- set the version, description, package type, architecture, release channel and devices of the new files
- archive the files of the previous release
- add or update a changelog entry
- set the product's Version field

> **Early (v0).** Sign-in and reading a product are verified on the live site; uploads, tags and
> archiving are so far tested only against a fake site.
> Pin `@v0` and try `dry-run: true` first.
>
> **Unofficial.** opendesktop has no publishing API yet: the OCS API is read only
> ([KDE Discuss: "CI publishing to the KDE Store"](https://discuss.kde.org/t/50377)).
> This action signs in with your account, like the web form does, and calls the same endpoints
> as the product edit page. If the site changes, the action fails with a clear message and
> you publish by hand until it is updated. It never guesses: every endpoint is read from the edit page.

## Quick start

1. Add two repository secrets (**Settings → Secrets and variables → Actions**):
   - `OPENDESKTOP_USERNAME`: the e-mail or username of the account that owns the product
   - `OPENDESKTOP_PASSWORD`: its password
2. Add a step to your release workflow:

```yaml
- uses: LabyStudio/opendesktop-publish@v0
  with:
    product-id: 1234567            # or the product URL
    username: ${{ secrets.OPENDESKTOP_USERNAME }}
    password: ${{ secrets.OPENDESKTOP_PASSWORD }}
    version: ${{ github.ref_name }}
    files: dist/*.AppImage
    archive-previous: matching
    archive-pattern: '\.AppImage$'
```

Try it first with `dry-run: true`: it signs in, reads the product, and prints every change it
would make without making any.

## Examples

### KDE Store: Plasma widget (`.plasmoid`)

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
      - uses: LabyStudio/opendesktop-publish@v0
        with:
          product-id: https://store.kde.org/p/1234567/
          username: ${{ secrets.OPENDESKTOP_USERNAME }}
          password: ${{ secrets.OPENDESKTOP_PASSWORD }}
          version: ${{ env.VERSION }}
          files: my-widget-*.plasmoid
          # "Get New Widgets" lists every compatible file: hide the old ones there,
          # but keep them downloadable on the product page.
          archive-previous: all
          archive-method: ocs-incompatible
          changelog-file: CHANGELOG-latest.md
```

### Pling: Arch Linux package of an app

```yaml
      - uses: LabyStudio/opendesktop-publish@v0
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
          archive-previous: matching
          archive-pattern: '\.pkg\.tar\.zst$'
```

### AppImageHub: AppImage

```yaml
      - uses: LabyStudio/opendesktop-publish@v0
        with:
          product-id: https://www.appimagehub.com/p/1234569/
          username: ${{ secrets.OPENDESKTOP_USERNAME }}
          password: ${{ secrets.OPENDESKTOP_PASSWORD }}
          version: ${{ github.ref_name }}
          files: |
            dist/*-x86_64.AppImage
            dist/*-arm64.AppImage
          package-type: appimage
          release-channel: stable
          archive-previous: matching
          archive-pattern: '\.AppImage$'
```

Each file gets the same tags. To tag the x86_64 and arm64 builds with their own architecture,
use two steps, one per file, and archive only in the first.
Uploading the AppImage itself (rather than linking to GitHub) is what AppImageUpdate's
`pling-v1-zsync` update information needs.

### Only a link to GitHub Releases, and the version

```yaml
      - uses: LabyStudio/opendesktop-publish@v0
        with:
          product-id: 1234567
          username: ${{ secrets.OPENDESKTOP_USERNAME }}
          password: ${{ secrets.OPENDESKTOP_PASSWORD }}
          version: ${{ github.ref_name }}
          urls: https://github.com/me/app/releases/download/${{ github.ref_name }}/app-${{ github.ref_name }}.tar.gz
          archive-previous: all
```

## Inputs

| Input | Default | Description |
|---|---|---|
| `product-id` | **required** | The product id (`/p/<id>/`) or the product URL on any of the stores. |
| `username` | | E-mail or username of the owning account. From a secret. |
| `password` | | Its password. From a secret. |
| `version` | | Sets the product's Version field. Empty: left alone. |
| `files` | | Files to upload, one path or glob per line (`*`, `**`, `?`, `[..]`). A pattern that matches nothing fails the run before anything is sent. |
| `urls` | | Download links to add, one per line (the edit page's "add an URL here"). |
| `link-name` | last part of the URL | File name shown for the link, when `urls` has one entry. |
| `file-version` | `version` | Version of the new files. |
| `file-description` | | Description of the new files, at most 140 characters. |
| `package-type` | | `appimage`, `debian`, `opensuse`, `redhat`, `arch`, `flatpak`, `snap`, `source`, any name the category offers, or a tag id. |
| `architecture` | | `x86_64`, `arm64`, … comma separated, or tag ids. |
| `release-channel` | | `stable`, `beta`, `git`, or a tag id. |
| `devices` | | `desktop`, … comma separated, or tag ids. |
| `ocs-compatible` | site default | Sets "OCS compatible" on the new files: whether apps (Get New Stuff, Discover) offer them. |
| `archive-previous` | `none` | Files that were on the product before this run to archive: `none`, `all`, `same-name` (same name as a new file) or `matching` (`archive-pattern`). New files never count. |
| `archive-pattern` | | Regular expression for file names, for `matching`. |
| `archive-method` | `delete` | `delete`: the edit page's delete button; the file leaves the product page and the site keeps it archived with its download count. `ocs-incompatible`: the file stays on the page, apps stop offering it. |
| `changelog` | | Text of a changelog entry. An entry with the same title is updated instead. |
| `changelog-file` | | Read the changelog text from a file. |
| `changelog-title` | `version` | Title of the entry. |
| `dry-run` | `false` | Sign in and read, change nothing, print the plan. Without credentials it only checks the inputs and contacts nobody. |
| `base-url` | `https://www.opendesktop.org` | The site. All stores share it. |
| `user-agent` | `opendesktop-publish-action/1 (+…)` | Must name the tool: the site challenges browser agents and blocks curl's. |

Tags are checked against what the product's category offers before anything is uploaded; a
typo fails the run with the list of offered values.

## Outputs

| Output | Description |
|---|---|
| `product-url` | URL of the product. |
| `file-ids` | JSON array of the added files' ids. |
| `archived-file-ids` | JSON array of the archived files' ids. |
| `previous-version` | The product's Version field before this run. |

## Order of operations

1. Sign in, open the product's edit page (fails if it isn't yours).
2. List the active files; resolve the tags.
3. Upload the files / add the links, then set their version, description and tags.
4. Archive the previous files. This happens after the upload, so the product always has a download.
5. Save the changelog entry.
6. Set the product version, then read the edit page back and check that only the version changed.

A failure stops the run where it is; nothing is rolled back. Rerunning is safe for the
changelog and the version; it would upload the files again.

## How it works

The stores run [ocs-webserver](https://invent.kde.org/webapps/ocs-webserver) with files on
[ocs-fileserver](https://invent.kde.org/webapps/ocs-fileserver). Product pages of every store
redirect to `www.opendesktop.org`, and one session works for all of them.

| Step | Request |
|---|---|
| Sign in | `GET /login/`, then `POST /login/` with `email`, `password` and the form's hidden `csrf`, `redirect_url`, `twit` |
| Read the product | `GET /p/<id>/edit`: product form, `data-*-uri` attributes, file server URL and ids |
| List files | `GET /p/<id>/getfilesajax?collection_id=…&status=active` |
| Upload | multipart `POST` to the file server URL from the edit page (`client_id`, `owner_id`, `collection_id`, `file`), then `POST /p/<id>/addpploadfile/` with the returned file |
| Add a link | `POST /file/link/` with `project_id`, `u` (URL), `fn` (name), `fd` (description) |
| File version, description | `POST /p/<id>/updatepploadfile/` with `file_id`, `file_version`, `file_description`, `ocs_compatible` |
| File tags | `GET /p/<id>/gettaggroupsforcatajax?project_cat_id=…`, then `POST /p/<id>/updatefiletag/` with `file_id`, `tag_group_id`, `tag_id` (or `tag_id[]`) |
| Archive | `POST /p/<id>/deletepploadfile/` with `file_id`, or `ocs_compatible=0` |
| Changelog | `GET /p/<id>/getupdatesajax`, `POST /p/<id>/saveupdateajax` with `title`, `text`, `update_id` |
| Product version | the edit page's product form, re-posted as a browser would send it with only `version` changed |

## Security

- The account password is needed because the site has no tokens. Keep it in a secret; it is
  masked in the log and sent only to the sign-in form. Consider a separate account that owns
  only the products you publish from CI.
- Run the action only on trusted events (tags, releases, `workflow_dispatch`), never on
  `pull_request_target` from forks.
- Error messages never contain cookies, the password, or response bodies.

## Development

```bash
npm ci
npm run lint
npm test
```

The tests run the whole publishing flow against a fake site (`test/mock-site.js`) shaped like
the real edit page; nothing contacts opendesktop.org. The action has no runtime dependencies
(Node's `fetch` only), so there is no build step.

## Credits

The upload flow follows what [keeplet](https://github.com/navrocky/keeplet)'s
`kde-store-upload.sh` and [NowPlaying](https://github.com/ruinivist/NowPlaying)'s
`pling_upload.py` found out, checked against the ocs-webserver source and the live edit page.

## License

MIT
