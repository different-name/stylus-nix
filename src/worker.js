import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {BuildError} from './errors.js';

export const workerDir = 'moz-extension://stylus/js/';

export function startWorker(extension, imports) {
  const ctx = vm.createContext({
    console,
    // the worker arms a 5 minute auto-close timer that would keep node alive
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimeout,
    queueMicrotask,
    performance,
    TextEncoder,
    TextDecoder,
    URL,
    crypto,
    location: new URL('worker.js', workerDir),
    navigator: {},
    close() {},
  });
  ctx.self = ctx.global = ctx.globalThis = ctx;
  ctx.importScripts = (...files) => {
    for (const file of files) {
      vm.runInContext(extension.read(`js/${file}`), ctx, {filename: file});
    }
  };
  ctx.XMLHttpRequest = class {
    open(method, url) {
      this.url = url;
    }
    overrideMimeType() {}
    setRequestHeader() {}
    getResponseHeader() {
      return null;
    }
    send() {
      const file = imports[this.url];
      this.status = file ? 200 : 404;
      this.responseText = file ? readFileSync(file, 'utf8') : '';
      this.readyState = 4;
      queueMicrotask(() => this.onreadystatechange?.());
    }
  };
  try {
    ctx.importScripts('worker.js');
  } catch (e) {
    if (e instanceof BuildError) throw e;
    throw new BuildError(`cannot run the Stylus extension ${extension.file}: ${e.message}`);
  }

  let lastId = 0;
  const pending = new Map();
  const port = {
    postMessage({id, res, err}) {
      const [resolve, reject] = pending.get(id);
      pending.delete(id);
      if (err) reject(Object.assign(...err));
      else resolve(structuredClone(res));
    },
  };
  ctx.onmessage({data: {}, ports: [port]});

  // stylus mutates what it is sent, relying on the copy a real worker port makes
  return (...args) => new Promise((resolve, reject) => {
    const id = ++lastId;
    pending.set(id, [resolve, reject]);
    port.onmessage({data: structuredClone({args, id})});
  });
}
