import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeEntities, parseForms, findForm, formEntries, dataAttribute } from '../src/html.js';
import { editPage, LOGIN_PAGE } from './mock-site.js';

test('decodes named and numeric entities', () => {
  assert.equal(decodeEntities('a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &#x2F; &nbsp;&unknown;'), 'a & b <c> "d" \'e\' / \u00a0&unknown;');
});

test('finds both forms of the edit page', () => {
  assert.deepEqual(parseForms(editPage()).map((f) => f.attrs.id), ['search-form', 'add-product-form']);
});

test('a <form> inside an open form is ignored, like the HTML parser does', () => {
  const forms = parseForms('<form id="a"><input name="x" value="1"><form id="b"><input name="y" value="2"></form><input name="z">');
  assert.equal(forms.length, 1);
  assert.deepEqual(formEntries(forms[0]).map((e) => e.name), ['x', 'y']);
});

test('finds the product form and serializes it like a browser', () => {
  const form = findForm(editPage(), { id: 'add-product-form' });
  const entries = formEntries(form);
  const plain = entries.filter((e) => !e.file).map((e) => [e.name, e.value]);
  assert.deepEqual(plain, [
    ['project_id', '4242'],
    ['title', 'Demo "App"'],
    ['project_category_id', '576'],
    ['description', 'Line one\n<b>& two</b>'],
    ['version', '1.0.0'],
    ['source_url', 'https://github.com/example/demo'],
    ['is_original_or_modification', '1'],
    ['license_tag_id', '7'],
    ['cc_by_info', ''],
    ['tagsuser[]', 'kde'],
    ['tagsuser[]', 'wayland'],
    ['image_small', 'abc/logo.png'],
    ['online_picture[1]', 'abc/one.png'],
    ['online_picture[2]', 'abc/two.png'],
    ['MAX_FILE_SIZE', '20971520'],
    ['link_1', ''],
    ['archive_files_download_lock', '0'],
  ]);
  assert.deepEqual(entries.filter((e) => e.file).map((e) => e.name), ['image_small_upload', 'upload_picture[]']);
});

test('markup inside scripts and comments is not parsed', () => {
  const form = findForm(editPage(), { hasField: 'version' });
  assert.equal(formEntries(form).filter((e) => e.name === 'version').length, 1);
});

test('a single select without a selected option submits its first option', () => {
  const [f] = parseForms('<form><select name="s"><option>One &amp; only</option><option value="2">Two</option></select></form>');
  assert.deepEqual(formEntries(f), [{ name: 's', value: 'One & only' }]);
});

test('reads the login form hidden fields', () => {
  const form = findForm(LOGIN_PAGE, { hasField: 'password' });
  const hidden = formEntries(form).filter((e) => !['email', 'password'].includes(e.name));
  assert.deepEqual(hidden.map((e) => e.name), ['redirect_url', 'csrf', 'twit']);
});

test('reads data attributes', () => {
  assert.equal(dataAttribute(editPage(), 'data-addpploadfile-uri'), '/p/@@project_id@@/addpploadfile/');
  assert.equal(dataAttribute(editPage(), 'data-ppload-collection-id'), '9001');
  assert.equal(dataAttribute('<div>', 'data-x'), null);
});
