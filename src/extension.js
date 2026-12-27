import {readFileSync} from 'node:fs';
import {crc32, inflateRawSync} from 'node:zlib';
import {BuildError} from './errors.js';

function readEntries(file, buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new BuildError(`${file} is not a zip archive`);

  const entries = new Map();
  let at = buf.readUInt32LE(eocd + 16);
  for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new BuildError(`${file} has a corrupt central directory`);
    const nameLength = buf.readUInt16LE(at + 28);
    entries.set(buf.toString('utf8', at + 46, at + 46 + nameLength), {
      method: buf.readUInt16LE(at + 10),
      crc: buf.readUInt32LE(at + 16),
      size: buf.readUInt32LE(at + 20),
      local: buf.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return entries;
}

function readEntry(file, buf, name, entry) {
  const start = entry.local + 30 + buf.readUInt16LE(entry.local + 26) + buf.readUInt16LE(entry.local + 28);
  const data = buf.subarray(start, start + entry.size);
  if (entry.method !== 0 && entry.method !== 8) {
    throw new BuildError(`${file}: ${name} uses unsupported compression method ${entry.method}`);
  }
  const content = entry.method === 8 ? inflateRawSync(data) : data;
  if (crc32(content) !== entry.crc) throw new Error(`${name} is damaged`);
  return content.toString('utf8');
}

export function openExtension(file) {
  function attempt(fn) {
    try {
      return fn();
    } catch (e) {
      if (e instanceof BuildError) throw e;
      throw new BuildError(`cannot read the Stylus extension ${file}: ${e.code ?? e.message}`);
    }
  }

  const buf = attempt(() => readFileSync(file));
  const entries = attempt(() => readEntries(file, buf));
  if (!entries.has('js/worker.js')) throw new BuildError(`${file} is not a Stylus extension (no js/worker.js)`);

  return {
    file,
    read(name) {
      const entry = entries.get(name);
      if (!entry) throw new BuildError(`the Stylus extension has no ${name}`);
      return attempt(() => readEntry(file, buf, name, entry));
    },
  };
}
