import {readFileSync} from 'node:fs';
import path from 'node:path';
import {BuildError} from './errors.js';

const configKeys = new Set(['styles', 'imports']);
const styleKeys = new Set(['name', 'source', 'enabled', 'variables', 'inclusions', 'exclusions', 'overrideSites']);

function styleName(source) {
  return path.basename(source).replace(/(\.user)?\.(css|less|styl)$/, '');
}

function check(where, ok, expected) {
  if (!ok) throw new BuildError(`${where} must be ${expected}`);
}

function checkKeys(where, object, known) {
  for (const key of Object.keys(object)) {
    if (!known.has(key)) throw new BuildError(`${where}${key} is not a known key, use one of: ${[...known].join(', ')}`);
  }
}

function checkPattern(where, pattern) {
  const got = `, got ${JSON.stringify(pattern)}`;
  const checkGlob = (ok, expected) => check(where, ok, `a URL pattern ${expected}${got}`);
  const regexp = /^\/(.+?)\/([simguy]*)\s*$/.exec(pattern);
  if (!regexp) {
    const [, host, slash] = /:\/\/([^/]*)(\/?)/.exec(pattern) ?? [];
    checkGlob(
      /^([\w-]*\*|[\w-]+:\/{0,2}\*|[\w-]+:\/\/|(about|blob|data):)/.test(pattern) && (slash || !/^(\*\.)?[^*]+$/.test(host ?? '')),
      'such as "*://example.org/*"',
    );
    checkGlob(!/[?#]/.test(pattern), 'without a query or fragment');
    checkGlob(!/\*\*|\s/.test(pattern), 'without "**" or spaces');
    checkGlob(!/^[^*]*[A-Z]/.test(host), 'with a lowercase host');
    return;
  }
  try {
    new RegExp(regexp[1], regexp[2]);
  } catch {
    check(where, false, `a valid regular expression${got}`);
  }
}

function checkStyle(style, i) {
  check(`styles[${i}]`, style && typeof style === 'object' && !Array.isArray(style), 'an object');
  const where = typeof style.name === 'string' ? `style "${style.name}": ` : `styles[${i}].`;
  checkKeys(where, style, styleKeys);
  check(`${where}source`, typeof style.source === 'string', 'a path');
  if (style.name !== undefined) check(`${where}name`, typeof style.name === 'string', 'a string');
  if (style.enabled !== undefined) check(`${where}enabled`, typeof style.enabled === 'boolean', 'a boolean');
  if (style.overrideSites !== undefined) {
    check(`${where}overrideSites`, typeof style.overrideSites === 'boolean', 'a boolean');
  }
  if (style.variables !== undefined) {
    const v = style.variables;
    check(`${where}variables`, v && typeof v === 'object' && !Array.isArray(v), 'an object');
  }
  check(`${where}overrideSites`, !style.overrideSites || style.inclusions?.length > 0, 'used with inclusions');
  for (const key of ['inclusions', 'exclusions']) {
    const list = style[key];
    if (list !== undefined) {
      check(`${where}${key}`, Array.isArray(list) && list.every(p => typeof p === 'string'), 'a list of strings');
      list.forEach((pattern, n) => checkPattern(`${where}${key}[${n}]`, pattern));
    }
  }
}

export function readConfig(file) {
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new BuildError(`cannot read config ${file}: ${e.code ?? e.message}`);
  }
  const dir = path.dirname(file);
  const resolve = p => path.resolve(dir, p);

  check('config', config && typeof config === 'object' && !Array.isArray(config), 'an object');
  checkKeys('', config, configKeys);
  const {styles = [], imports = {}} = config;
  check('styles', Array.isArray(styles), 'a list');
  styles.forEach(checkStyle);
  check('imports', imports && typeof imports === 'object' && !Array.isArray(imports), 'an object');
  for (const [url, p] of Object.entries(imports)) check(`imports["${url}"]`, typeof p === 'string', 'a path');

  return {
    styles: styles.map(style => ({
      ...style,
      name: style.name ?? styleName(style.source),
      source: resolve(style.source),
    })),
    imports: Object.fromEntries(Object.entries(imports).map(([url, p]) => [url, resolve(p)])),
  };
}
