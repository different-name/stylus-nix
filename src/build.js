import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {BuildError} from './errors.js';
import {startWorker, workerDir} from './worker.js';

function fail(name, message) {
  throw new BuildError(`style "${name}": ${message}`);
}

function metaComment(code) {
  return code.match(/\/\*!?\s*==userstyle==[\s\S]*?==\/userstyle==\s*\*\//i)?.[0];
}

function uuidFrom(text) {
  const h = createHash('sha256').update(text).digest('hex');
  const variant = (parseInt(h[16], 16) & 0x3 | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function createBuilder(extension, imports) {
  let call = startWorker(extension, imports);
  const messages = JSON.parse(extension.read('_locales/en/messages.json'));

  function metaErrorMessage(e) {
    const entry = e.code && messages[`meta_${e.code}`];
    if (!entry) return e.message || e.code || String(e);
    let args = [].concat(e.args ?? []);
    if (e.code === 'missingMandatory' || e.code === 'missingChar') {
      args = [args.map(a => a.length === 1 ? JSON.stringify(a) : a).join(', ')];
    }
    return entry.message.replace(/\$(\w+)\$/g, (s, key) => {
      const n = /^\$(\d+)$/.exec(entry.placeholders?.[key.toLowerCase()]?.content ?? '')?.[1];
      return n ? String(args[n - 1] ?? '') : s;
    });
  }

  function compileErrorMessage(e) {
    const missing = /'(.+)' wasn't found/.exec(e.message)?.[1];
    if (missing?.startsWith(workerDir)) return `@import of ${missing.slice(workerDir.length)} must be a full URL`;
    if (missing) return `@import of ${missing} has no file in imports`;
    if (e.code) return metaErrorMessage(e);
    return e.line != null && e.column != null && e.type ? `${e.message} (line ${e.line}, column ${e.column + 1})` : e.message;
  }

  async function parseDefault(type, text) {
    const meta = `/* ==UserStyle==\n@name v\n@namespace v\n@version 1.0.0\n@var ${type} v "v" ${text}\n==/UserStyle== */`;
    try {
      const {metadata} = await call('metaParse', meta);
      return metadata.vars.v.default;
    } catch {
      return undefined;
    }
  }

  async function isStylusColor(value) {
    return !/[\n*]/.test(value) && await parseDefault('color', value) === value.trim();
  }

  async function isMultipleOf(value, step) {
    return await parseDefault('range', JSON.stringify([value, null, null, step])) === value;
  }

  async function stylusValue(name, key, va, value) {
    const bad = expected => fail(name, `variable "${key}" must be ${expected}, got ${JSON.stringify(value)}`);
    switch (va.type) {
      case 'checkbox':
        if (value === true || value === 1 || value === '1') return '1';
        if (value === false || value === 0 || value === '0') return '0';
        return bad('a boolean');
      case 'select':
      case 'dropdown':
      case 'image': {
        const names = va.options.map(o => o.name);
        return names.includes(value) ? value : bad(`one of ${names.map(n => JSON.stringify(n)).join(', ')}`);
      }
      case 'number':
      case 'range':
        if (!Number.isFinite(value)) return bad('a number');
        if (va.min != null && value < va.min || va.max != null && value > va.max) {
          return bad(`between ${va.min ?? '-inf'} and ${va.max ?? 'inf'}`);
        }
        if (va.step != null && !await isMultipleOf(value, va.step)) return bad(`a multiple of ${va.step}`);
        return value;
      case 'color':
        return typeof value === 'string' && await isStylusColor(value) ? value.trim() : bad('a color');
      default:
        return typeof value === 'string' ? value : bad('a string');
    }
  }

  async function applyVariables(name, vars, values) {
    for (const [key, value] of Object.entries(values)) {
      if (!Object.hasOwn(vars ?? {}, key)) {
        const known = Object.keys(vars ?? {});
        fail(name, `unknown variable "${key}"${known.length ? `, known: ${known.join(', ')}` : ''}`);
      }
      vars[key].value = await stylusValue(name, key, vars[key], value);
    }
  }

  return async function buildStyle(id, style) {
    const {name} = style;
    let sourceCode;
    try {
      sourceCode = readFileSync(style.source, 'utf8').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    } catch (e) {
      fail(name, `cannot read ${style.source}: ${e.code ?? e.message}`);
    }
    const meta = metaComment(sourceCode);
    if (!meta) fail(name, `no ==UserStyle== block in ${style.source}`);

    let metadata;
    try {
      ({metadata} = await call('metaParse', meta));
    } catch (e) {
      fail(name, metaErrorMessage(e));
    }
    await applyVariables(name, metadata.vars, style.variables ?? {});

    let sections;
    try {
      [sections] = await call('compileUsercss', sourceCode, metadata.preprocessor, metadata.vars, id);
    } catch (e) {
      // a failed less build leaves stylus's compile queue rejected for the next style
      call = startWorker(extension, imports);
      fail(name, compileErrorMessage(e));
    }
    if (!sections.length) fail(name, 'compiled to no sections');

    const result = {
      id,
      enabled: style.enabled ?? true,
      name: metadata.name,
      _id: uuidFrom(`${metadata.namespace ?? ''}\n${metadata.name}`),
      sourceCode,
      usercssData: metadata,
      sections,
      originalDigest: createHash('sha1').update(sourceCode).digest('hex'),
    };
    for (const [key, from] of [['author', 'author'], ['description', 'description'], ['url', 'homepageURL']]) {
      if (metadata[from] !== undefined) result[key] = metadata[from];
    }
    if (style.inclusions?.length) result.inclusions = style.inclusions;
    if (style.exclusions?.length) result.exclusions = style.exclusions;
    if (style.overrideSites) result.overridden = true;
    return result;
  };
}

export async function build({extension, styles, imports = {}}) {
  const buildStyle = createBuilder(extension, imports);
  const storage = {dbInChromeStorage: true};
  const seen = new Map();
  const errors = [];
  for (const [i, style] of styles.entries()) {
    try {
      const result = await buildStyle(i + 1, style);
      const other = seen.get(result._id);
      if (other) fail(style.name, `has the same @name and @namespace as "${other}"`);
      seen.set(result._id, style.name);
      storage[`style-${result.id}`] = result;
    } catch (e) {
      if (!(e instanceof BuildError)) throw e;
      errors.push(e);
    }
  }
  if (errors.length) throw new AggregateError(errors);
  return storage;
}
