// A fake opendesktop.org for tests: serves a login page and an edit page
// shaped like the real ones (December 2026) and records every request.
// The markup is synthetic; only its structure follows the live site.

export const BASE = 'https://www.opendesktop.org';
export const FILE_SERVER = 'https://files06.example.test/api/files/upload';

export function editPage({ productId = 4242, version = '1.0.0', collectionId = '9001', description = 'Line one\n<b>&amp; two</b>' } = {}) {
  return `<!doctype html><html><head><title>Edit</title>
<script>if (navigator.cookieEnabled) { document.cookie = "verified=1; path=/"; }</script></head><body>
<form id="search-form" method="get"><input type="text" placeholder="search"></form>
<!-- <form id="commented-out"><input name="version" value="nope"></form> -->
<form id="add-product-form" action="" method="post" enctype="multipart/form-data">
  <input type="hidden" name="project_id" value="${productId}">
  <input type="text" name="title" value="Demo &quot;App&quot;">
  <input type="hidden" name="project_category_id" value="576">
  <button type="button">Change</button><input type="text" placeholder="category search">
  <textarea name="description" id="description">
${description}</textarea>
  <input type="text" name="version" value="${version}">
  <input type="url" name="source_url" value="https://github.com/example/demo">
  <select name="is_original_or_modification"><option value="0">-</option><option value="1" selected="selected">Original</option><option value="2">Mod</option></select>
  <select name="license_tag_id"><option value="">-</option><option value="3">GPL</option><option value="7" selected>MIT</option></select>
  <input type="text" name="cc_by_info" value="">
  <select name="tagsuser[]" multiple="multiple"><option value="kde" selected>kde</option><option value="wayland" selected="selected">wayland</option><option value="other">other</option></select>
  <input type="hidden" name="image_small" value="abc/logo.png">
  <input type="file" name="image_small_upload">
  <input type="hidden" name="online_picture[1]" value="abc/one.png">
  <input type="hidden" name="online_picture[2]" value="abc/two.png">
  <input type="hidden" name="MAX_FILE_SIZE" value="20971520">
  <input type="file" name="upload_picture[]">
  <input type="url" name="link_1" value="">
  <input type="hidden" name="archive_files_download_lock" value="0">
  <input type="checkbox" name="archive_files_download_lock" value="1">
  <input type="checkbox" name="disabled_one" value="1" checked disabled>
  <div id="modal-ppload" data-product-id="" data-ppload-collection-id="${collectionId}"
    data-addpploadfile-uri="/p/@@project_id@@/addpploadfile/"
    data-updatepploadfile-uri="/p/@@project_id@@/updatepploadfile/"
    data-deletepploadfile-uri="/p/@@project_id@@/deletepploadfile/"
    data-deletepploadfiles-uri="/p/@@project_id@@/deletepploadfiles/"
    data-uploadticket-uri="/p/@@project_id@@/uploadticket/"
    data-updatefiletag-uri="/p/@@project_id@@/updatefiletag/"
    data-ppload-api-uri="https://files06.example.test/api/"></div>
  <button type="button">Save</button>
</form>
<script>
  function up(ticket, file){ const form = new FormData(); form.append('owner_id', ticket.owner_id); form.append('file', file); }
  // <form id="fake-in-script"><input name="version" value="nope"></form>
</script>
</body></html>`;
}

export const LOGIN_PAGE = `<!doctype html><html><body>
<form class="form-signin" method="post" id="form-signin">
<input type="text" name="email" value=""><input type="password" name="password" value="">
<input type="hidden" name="redirect_url" value=""><input type="hidden" name="csrf" value="csrf-123">
<input type="hidden" name="twit" value=""><button type="submit">Login</button></form></body></html>`;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const html = (body, status = 200, headers = {}) => new Response(body, { status, headers: { 'content-type': 'text/html', ...headers } });

async function bodyOf(init) {
  const b = init?.body;
  if (!b) return null;
  if (b instanceof URLSearchParams) return { type: 'form', entries: [...b.entries()] };
  if (b instanceof FormData) {
    const entries = [];
    for (const [k, v] of b.entries()) entries.push([k, typeof v === 'string' ? v : { filename: v.name, size: v.size, text: await v.text() }]);
    return { type: 'multipart', entries };
  }
  return { type: 'raw', entries: String(b) };
}

/**
 * Creates the fake site. `state` can be changed by tests; `requests` lists
 * what the client sent.
 */
export function createSite(opts = {}) {
  const state = {
    productId: 4242,
    version: '1.0.0',
    password: 'secret',
    files: [
      { id: '11', name: 'demo-0.9.AppImage', size: '10', active: '1', ocs_compatible: '1' },
      { id: '12', name: 'demo-1.0.AppImage', size: '10', active: '1', ocs_compatible: '1' },
      { id: '13', name: 'notes.txt', size: '3', active: '1', ocs_compatible: '1' },
    ],
    updates: [{ project_update_id: '77', raw_title: '1.0.0', text: 'old' }],
    nextId: 100,
    loggedIn: false,
    nextTicket: 1,
    tickets: new Set(),
    ticket: {},
    saveChangesOtherField: false,
    rejectProductSave: false,
    ...opts,
  };
  const requests = [];

  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    const body = await bodyOf(init);
    const req = { method, url: u.toString(), path: u.pathname, query: Object.fromEntries(u.searchParams), headers: init.headers ?? {}, body };
    requests.push(req);
    const field = (k) => body?.entries?.find?.(([n]) => n === k)?.[1];
    const fields = (k) => (body?.entries ?? []).filter(([n]) => n === k).map(([, v]) => v);
    const authed = state.loggedIn && /session=ok/.test(req.headers.Cookie ?? '');

    if (/curl\//.test(req.headers['User-Agent'])) return html('Forbidden', 403);

    if (u.origin === new URL(FILE_SERVER).origin) {
      if (field('client_id') !== 'public-client' || field('owner_id') !== '827549') return json({ status: 'error' }, 400);
      // Every upload needs a fresh ticket; its signature works once.
      if (!state.tickets.delete(u.searchParams.get('signature'))) return json({ status: 'error' }, 403);
      const f = field('file');
      return json({ status: 'success', file: { id: String(state.nextId++), name: f.filename, size: String(f.size), collection_id: field('collection_id') ?? '9001', owner_id: '827549', tags: null } });
    }

    if (u.pathname === '/login/' && method === 'GET') return html(LOGIN_PAGE, 200, { 'set-cookie': '__ocs_id=anon; path=/; HttpOnly' });
    if (u.pathname === '/login/' && method === 'POST') {
      if (field('csrf') !== 'csrf-123' || field('twit') !== '') return html(LOGIN_PAGE);
      if (field('password') !== state.password) return html(`<p>Incorrect login</p>${LOGIN_PAGE}`);
      state.loggedIn = true;
      return new Response(null, { status: 302, headers: { location: '/member/827549/', 'set-cookie': 'session=ok; path=/; HttpOnly' } });
    }
    if (u.pathname === '/member/827549/' || u.pathname === '/member/827549/products/') return html('<p>Hi</p>');

    const p = u.pathname.match(/^\/p\/(\d+)\/([a-z]+)\/?$/);
    if (u.pathname === '/file/link/' || p) {
      if (!authed) return new Response(null, { status: 302, headers: { location: '/login/' } });
    }
    if (u.pathname === '/file/link/') {
      if (!/^https?:\/\//.test(field('u'))) return json(false);
      const f = { id: String(state.nextId++), name: field('fn') || field('u').split('/').pop(), collection_id: '9001' };
      state.files.push({ ...f, active: '1', size: '1', tags: `link##${encodeURIComponent(field('u'))}` });
      return json({ status: 'ok', file: f });
    }
    if (!p) return html('not found', 404);
    if (Number(p[1]) !== state.productId) return html('not found', 404);
    const action = p[2];
    switch (action) {
      case 'edit':
        if (method === 'POST') {
          if (state.rejectProductSave) return html(editPage({ version: state.version }));
          state.version = field('version');
          if (state.saveChangesOtherField) state.mutatedTitle = true;
          return new Response(null, { status: 302, headers: { location: '/member/827549/products/' } });
        }
        return html(state.mutatedTitle ? editPage({ version: state.version }).replace('Demo &quot;App&quot;', 'Changed') : editPage({ version: state.version }));
      case 'getfilesajax': {
        const files = req.query.status === 'active' ? state.files.filter((f) => f.active === '1') : state.files;
        return json({ status: 'success', ResultSize: files.length, files });
      }
      case 'uploadticket': {
        const signature = `sig-${state.nextTicket++}`;
        state.tickets.add(signature);
        return json({ url: `${FILE_SERVER}?signature=${signature}`, client_id: 'public-client', owner_id: '827549', collection_id: '9001', method: 'post', ...state.ticket });
      }
      case 'addpploadfile': {
        const id = field('id');
        state.files.push({ id, name: field('name'), size: field('size'), active: '1' });
        return json({ status: 'ok', file: { id, name: field('name'), collection_id: field('collection_id') } });
      }
      case 'updatepploadfile': {
        const f = state.files.find((x) => x.id === field('file_id'));
        if (!f) return json({ status: 'error', error_text: 'no file' });
        if (field('file_version') !== undefined) f.version = field('file_version');
        if (field('file_description') !== undefined) f.description = field('file_description');
        if (field('ocs_compatible') !== undefined) f.ocs_compatible = field('ocs_compatible');
        return json({ status: 'ok', file: f });
      }
      case 'deletepploadfile': {
        const f = state.files.find((x) => x.id === field('file_id'));
        if (!f) return json({ status: 'error' });
        f.active = '0';
        return json({ status: 'ok' });
      }
      case 'gettaggroupsforcatajax':
        if (state.noTagGroups) return json({ status: 'ok', ResultSize: 0, tag_groups: [] });
        return json({
          status: 'ok', ResultSize: 4,
          tag_groups: [
            { tag_group_id: '5', group_legacy_name: 'packagetypes', group_display_name: 'Packagetype', is_multi_select: '0', tag_list: { 381: 'AppImage', 614: 'Debian', 617: 'Arch', 618: 'Flatpak' }, selected_tags: null },
            { tag_group_id: '6', group_legacy_name: 'architecture', group_display_name: 'Architecture', is_multi_select: '1', tag_list: { 691: 'x86_64', 693: 'arm64' }, selected_tags: null },
            { tag_group_id: '31', group_legacy_name: 'release-channel', group_display_name: 'Release Channel', is_multi_select: '0', tag_list: { 4562: 'stable', 4563: 'git', 14305: 'beta' }, selected_tags: null },
            { tag_group_id: '40', group_legacy_name: 'device', group_display_name: 'Devices', is_multi_select: '1', tag_list: { 508: 'Desktop', 509: 'Phone' }, selected_tags: null },
          ],
        });
      case 'updatefiletag': {
        const f = state.files.find((x) => x.id === field('file_id'));
        if (!f) return json({ status: 'error' });
        f.fileTags = { ...(f.fileTags ?? {}), [field('tag_group_id')]: fields('tag_id[]').length ? fields('tag_id[]') : [field('tag_id')] };
        return json({ status: 'ok' });
      }
      case 'getupdatesajax':
        return json({ status: 'success', updates: state.updates });
      case 'saveupdateajax': {
        const id = field('update_id');
        if (id) state.updates.find((x) => x.project_update_id === id).text = field('text');
        else state.updates.push({ project_update_id: String(state.nextId++), raw_title: field('title'), text: field('text') });
        return json({ status: 'success' });
      }
      default:
        return html('not found', 404);
    }
  }

  return { state, requests, fetchImpl, writes: () => requests.filter((r) => r.method === 'POST' && r.path !== '/login/') };
}
