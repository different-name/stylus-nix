import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {crc32} from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'src', 'cli.js');
const fixture = name => path.join(here, 'fixtures', name);
const extension = process.env.STYLUS_BUILD_EXTENSION;
const skip = !extension && 'set STYLUS_BUILD_EXTENSION to a Stylus .xpi';

function run(args, env = {}) {
  const {status, stdout, stderr} = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: {...process.env, ...env},
  });
  return {status, stdout, stderr};
}

function build(args) {
  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function failure(args) {
  const result = run(args);
  assert.equal(result.status, 1, result.stdout);
  return result.stderr;
}

function writeConfig(config) {
  const dir = mkdtempSync(path.join(tmpdir(), 'stylus-build-'));
  const file = path.join(dir, 'config.json');
  writeFileSync(file, JSON.stringify(config).replace('"INFINITY"', '1e999'));
  return file;
}

test('storage from a config file', {skip}, () => {
  const s = build([fixture('config.json')]);
  assert.deepEqual(Object.keys(s), ['dbInChromeStorage', 'style-1', 'style-2', 'style-3', 'style-4']);
  assert.equal(s.dbInChromeStorage, true);

  const plain = s['style-1'];
  assert.equal(plain.name, 'Plain Fixture');
  assert.equal(plain.enabled, true);
  assert.equal(plain.url, 'https://example.org/plain');
  assert.deepEqual(plain.exclusions, ['*://example.org/private/*']);
  assert.equal(plain.usercssData.vars.accent.value, '#00ff00');
  assert.equal(plain.usercssData.vars.rounded.value, '0');
  assert.ok(plain.sections.some(s => s.domains?.[0] === 'example.org' && s.code.includes('--accent: #00ff00')));

  const less = s['style-2'];
  assert.equal(less.enabled, false);
  assert.equal(less.overridden, true);
  assert.deepEqual(less.inclusions, ['https://mirror.example.com/*']);
  assert.equal(less.usercssData.vars.flavor.value, 'dark');
  assert.ok(less.sections.some(s =>
    s.domains?.[0] === 'example.com'
    && s.urlPrefixes?.[0] === 'https://example.net/docs/'
    && s.code.includes('#eeeeee')
    && s.code.includes('bold')));

  assert.ok(s['style-3'].sections.some(s => s.domains?.[0] === 'example.com' && s.code.includes('color: #00ff00;')));
  assert.equal(s['style-4'].usercssData.vars.gap.value, 8);
  assert.ok(s['style-4'].sections.some(s => s.code.includes('color: #00f;') && s.code.includes('margin: 8px;')));

  assert.equal(new Set(Object.values(s).map(style => style._id).filter(Boolean)).size, 4);
});

test('the same style gets the same _id on every build', {skip}, () => {
  const a = build([fixture('config.json')]);
  const b = build([fixture('config.json')]);
  assert.equal(a['style-1']._id, b['style-1']._id);
});

test('--output writes the file', {skip}, () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'stylus-build-')), 'storage.js');
  const result = run(['-o', out, fixture('config.json')]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(JSON.parse(readFileSync(out, 'utf8'))['style-1'].name, 'Plain Fixture');
});

const failures = {
  'unknown variable': [{source: 'plain.user.css', variables: {missing: 'x'}}, 'unknown variable "missing"'],
  'invalid select': [{source: 'fixture.user.less', variables: {flavor: 'purple'}},
    'variable "flavor" must be one of "light", "dark", got "purple"'],
  'invalid color': [{source: 'uso.user.css', variables: {link: 'notacolor'}},
    'variable "link" must be a color, got "notacolor"'],
  'invalid step': [{source: 'fixture.user.styl', variables: {gap: 7}}, 'variable "gap" must be a multiple of 2, got 7'],
  'missing import': [{source: 'fixture.user.less'}, '@import of https://lib.example.org/lib.less has no file in imports'],
  'missing metadata': [{source: 'no-version.user.css'}, 'style "no-version": Missing mandatory metadata: version'],
  'less syntax error': [{source: 'broken.user.less'}, 'style "broken": Unrecognised input. Possibly missing something (line'],
  'import from a parent directory': [{source: 'parent-import.user.less'}, '@import of lib.less must be a full URL\n'],
  'relative import': [{source: 'relative-import.user.less'}, '@import of lib.less must be a full URL\n'],
  'inherited variable name': [{source: 'plain.user.css', variables: {toString: 'x'}}, 'unknown variable "toString"'],
  'value below the minimum': [{source: 'fixture.user.styl', variables: {gap: -2}}, 'variable "gap" must be between 0 and 16'],
  'value above the maximum': [{source: 'fixture.user.styl', variables: {gap: 18}}, 'variable "gap" must be between 0 and 16'],
  'checkbox given a string': [{source: 'plain.user.css', variables: {rounded: 'yes'}},
    'variable "rounded" must be a boolean, got "yes"'],
  'range given a string': [{source: 'fixture.user.styl', variables: {gap: '8'}}, 'variable "gap" must be a number, got "8"'],
  'infinite number': [{source: 'number.user.css', variables: {size: 'INFINITY'}}, 'variable "size" must be a number'],
  'empty pattern': [{source: 'plain.user.css', exclusions: ['']}, 'styles[0].exclusions[0] must be a URL pattern'],
  'pattern without a scheme': [{source: 'plain.user.css', exclusions: ['example.org/*']},
    'styles[0].exclusions[0] must be a URL pattern such as "*://example.org/*", got "example.org/*"'],
  'pattern without a path': [{source: 'plain.user.css', exclusions: ['*://example.org']},
    'styles[0].exclusions[0] must be a URL pattern such as "*://example.org/*", got "*://example.org"'],
  'subdomain pattern without a path': [{source: 'plain.user.css', exclusions: ['*://*.example.org']},
    'styles[0].exclusions[0] must be a URL pattern such as'],
  'pattern with a port and no scheme': [{source: 'plain.user.css', exclusions: ['localhost:3000/*']},
    'styles[0].exclusions[0] must be a URL pattern such as'],
  'pattern with a capital in the host': [{source: 'plain.user.css', exclusions: ['*://Example.org/*']},
    'styles[0].exclusions[0] must be a URL pattern with a lowercase host, got "*://Example.org/*"'],
  'pattern with a query': [{source: 'plain.user.css', exclusions: ['*://example.org/search?q=*']},
    'styles[0].exclusions[0] must be a URL pattern without a query or fragment, got'],
  'pattern with a double wildcard': [{source: 'plain.user.css', exclusions: ['*://example.org/**']},
    'styles[0].exclusions[0] must be a URL pattern without "**" or spaces, got'],
  'invalid regexp pattern': [{source: 'plain.user.css', inclusions: ['*://example.org/*', '/(/']},
    'styles[0].inclusions[1] must be a valid regular expression, got "/(/"'],
  'overrideSites without inclusions': [{source: 'plain.user.css', overrideSites: true},
    'styles[0].overrideSites must be used with inclusions'],
  'missing source': [{source: 'nope.user.css'}, 'style "nope": cannot read'],
  'unknown config key': [{source: 'plain.user.css', variable: {}}, 'styles[0].variable is not a known key, use one of: name, source,'],
  'a mistake in a named style': [{name: 'mine', source: 'plain.user.css', exclusions: ['example.org/*']},
    'stylus-build: style "mine": exclusions[0] must be a URL pattern'],
};

for (const [name, [style, expected]] of Object.entries(failures)) {
  test(`fails on ${name}`, {skip}, () => {
    const config = writeConfig({styles: [{...style, source: fixture(style.source)}]});
    assert.ok(failure([config]).includes(expected));
  });
}

test('builds css that stylus installs despite a syntax error', {skip}, () => {
  const s = build([writeConfig({styles: [{source: fixture('recoverable.user.css')}]})]);
  const code = s['style-1'].sections.map(section => section.code).join('');
  assert.match(code, /color: red/);
  assert.match(code, /color: blue/);
});

test('a missing import does not affect the styles after it', {skip}, () => {
  const source = fixture('fixture.user.less');
  const config = writeConfig({styles: [{name: 'one', source}, {name: 'two', source}]});
  const message = '@import of https://lib.example.org/lib.less has no file in imports';
  assert.equal(failure([config]), `stylus-build: style "one": ${message}\nstylus-build: style "two": ${message}\n`);
});

test('a byte order mark and CRLF line endings do not change a style', {skip}, () => {
  const source = fixture('plain.user.css');
  const windows = path.join(mkdtempSync(path.join(tmpdir(), 'stylus-build-')), 'plain.user.css');
  writeFileSync(windows, `\ufeff${readFileSync(source, 'utf8').replaceAll('\n', '\r\n')}`);
  assert.deepEqual(
    build([writeConfig({styles: [{source: windows}]})]),
    build([writeConfig({styles: [{source}]})]),
  );
});

test('fails on two styles with the same name and namespace', {skip}, () => {
  const source = fixture('plain.user.css');
  const config = writeConfig({styles: [{name: 'one', source}, {name: 'two', source}]});
  assert.equal(failure([config]), 'stylus-build: style "two": has the same @name and @namespace as "one"\n');
});

test('reports every style that fails', {skip}, () => {
  const config = writeConfig({
    styles: ['broken.user.less', 'plain.user.css', 'no-version.user.css'].map(f => ({source: fixture(f)})),
  });
  const lines = failure([config]).trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^stylus-build: style "broken": /);
  assert.match(lines[1], /^stylus-build: style "no-version": /);
});

test('fails on an unknown top-level key', {skip}, () => {
  assert.equal(failure([writeConfig({style: []})]), 'stylus-build: style is not a known key, use one of: styles, imports\n');
});

test('fails on an output it cannot write', {skip}, () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'stylus-build-')), 'missing', 'storage.js');
  assert.equal(failure(['-o', out, fixture('config.json')]), `stylus-build: cannot write ${out}: ENOENT\n`);
});

test('fails without an extension', () => {
  const result = run([fixture('config.json')], {STYLUS_BUILD_EXTENSION: ''});
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no Stylus extension given/);
});

test('fails on a file that is not an extension', () => {
  const result = run(['-e', fixture('lib.less'), fixture('config.json')]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /is not a zip archive/);
});

test('accepts patterns that can match', {skip}, () => {
  const exclusions = [
    '*', '*example.org*', '*://*/*', '*://*.example.org/Path/*', '*://example.org*', 'http*://example.org/',
    'http://localhost:3000/*', 'https://example.*/a', 'https:*example.org/', '*://example.*org*x', 'file:///home/*', 'about:blank', '/example\\.(org|com)/i',
  ];
  const s = build([writeConfig({styles: [{source: fixture('plain.user.css'), exclusions}]})]);
  assert.deepEqual(s['style-1'].exclusions, exclusions);
});

test('accepts a large multiple of the step', {skip}, () => {
  const s = build([writeConfig({styles: [{source: fixture('number.user.css'), variables: {count: 1e21}}]})]);
  assert.equal(s['style-1'].usercssData.vars.count.value, 1e21);
});

test('fails on a damaged extension', {skip}, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'stylus-build-'));
  const xpi = readFileSync(extension);
  const directory = Buffer.from(xpi);
  directory.writeUInt32LE(0xfffffff0, directory.lastIndexOf(Buffer.from('PK\x05\x06')) + 16);
  const messages = Buffer.from(xpi);
  messages[messages.indexOf('_locales/en/messages.json') + 200] ^= 1;
  const worker = Buffer.from(xpi);
  worker.fill(0xff, worker.indexOf('js/worker.js') + 200, worker.indexOf('js/worker.js') + 400);
  for (const [name, data] of Object.entries({directory, messages, worker})) {
    const file = path.join(dir, `${name}.xpi`);
    writeFileSync(file, data);
    const stderr = failure(['-e', file, fixture('config.json')]);
    assert.ok(stderr.includes(` the Stylus extension ${file}: `), stderr);
    assert.equal(stderr.trim().split('\n').length, 1, stderr);
  }
});

test('fails on an extension with a worker that is not from stylus', () => {
  const name = Buffer.from('js/worker.js');
  const data = Buffer.from('self.x = 1;');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt32LE(crc32(data), 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'stylus-build-')), 'other.xpi');
  writeFileSync(file, Buffer.concat([local, name, data, central, name, end]));
  const stderr = failure(['-e', file, fixture('config.json')]);
  assert.ok(stderr.startsWith(`stylus-build: cannot run the Stylus extension ${file}: `), stderr);
  assert.equal(stderr.trim().split('\n').length, 1, stderr);
});
