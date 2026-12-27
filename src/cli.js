#!/usr/bin/env node
import {readFileSync, writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {build} from './build.js';
import {readConfig} from './config.js';
import {BuildError} from './errors.js';
import {openExtension} from './extension.js';

const usage = `Usage: stylus-build [options] <config.json>

Compile the usercss styles listed in config.json into a Firefox storage.js for
Stylus, using the compiler shipped in the Stylus extension.

Options:
  -e, --extension <xpi>  Stylus .xpi (default: $STYLUS_BUILD_EXTENSION)
  -o, --output <file>    write to file instead of stdout
  -h, --help             show this help
  -v, --version          show the version
`;

function writeOutput(file, json) {
  try {
    writeFileSync(file, json);
  } catch (e) {
    throw new BuildError(`cannot write ${file}: ${e.code ?? e.message}`);
  }
}

async function main(argv) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        extension: {type: 'string', short: 'e'},
        output: {type: 'string', short: 'o'},
        help: {type: 'boolean', short: 'h'},
        version: {type: 'boolean', short: 'v'},
      },
    });
  } catch (e) {
    console.error(`stylus-build: ${e.message}\n\n${usage}`);
    return 2;
  }
  const {values, positionals} = args;
  if (values.help) {
    process.stdout.write(usage);
    return 0;
  }
  if (values.version) {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    console.log(pkg.version);
    return 0;
  }
  if (positionals.length !== 1) {
    console.error(`stylus-build: expected one config file\n\n${usage}`);
    return 2;
  }
  const extension = values.extension ?? process.env.STYLUS_BUILD_EXTENSION;
  if (!extension) {
    console.error('stylus-build: no Stylus extension given, use --extension or STYLUS_BUILD_EXTENSION');
    return 2;
  }

  try {
    const storage = await build({extension: openExtension(extension), ...readConfig(positionals[0])});
    const json = JSON.stringify(storage);
    if (values.output) writeOutput(values.output, json);
    else process.stdout.write(json);
    return 0;
  } catch (e) {
    const errors = e instanceof AggregateError ? e.errors : [e];
    if (!errors.every(err => err instanceof BuildError)) throw e;
    for (const err of errors) console.error(`stylus-build: ${err.message}`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
