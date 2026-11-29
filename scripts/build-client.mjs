#!/usr/bin/env node
/**
 * Bundle the browser half and wrap it in the DSH client-module envelope.
 *
 * The shell serves every `dsh.client` bundle as one lazy registration:
 *
 *     window.__ModuleLoader__.load({ id, factory: (require) => module.exports })
 *
 * The envelope's `require` only resolves the browser module table, so a
 * relative `require('./api.js')` would not resolve at runtime. esbuild
 * therefore bundles `src/client/index.tsx` and its relative imports into one
 * CommonJS body, keeping exactly the baseline `react` module external.
 */

import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(root, 'src', 'client', 'index.tsx')
const output = join(root, 'lib', 'client.js')

const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))

const result = await build({
  entryPoints: [entry],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  // React comes from the browser module table; nothing else may be external,
  // because the envelope cannot resolve a second module.
  external: ['react'],
  write: false,
  logLevel: 'warning',
  legalComments: 'none',
  jsx: 'transform',
})

const bundle = result.outputFiles?.[0]?.text
if (typeof bundle !== 'string' || bundle === '') throw new Error('esbuild produced no client bundle')

/**
 * The bundle is embedded VERBATIM, and that is a correctness rule, not laziness.
 *
 * This used to indent every body line by two tabs so the envelope read nicely.
 * esbuild prints a `\n` inside a template literal as a REAL newline, so an
 * indented body line was a line inside a template literal, and prefixing it
 * injected whitespace into the string the code builds at runtime. It shipped: a
 * template literal that started with a newline (`const insert = `\n${marker}``)
 * came out as `\n\t\t${marker}`, so every Enter inserted a newline followed by
 * TWO TABS — the "after Enter the indent is two levels deeper than the line
 * above" report. Unit tests could not see it because they exercise the SOURCE,
 * not the packaged bundle.
 */

const envelope = `window.__ModuleLoader__.load({
\tid: ${JSON.stringify(pkg.name)},
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;
${bundle}
\t\treturn module.exports;
\t}
});
`

await mkdir(dirname(output), { recursive: true })
await writeFile(output, envelope, 'utf8')

// Fail the build if the body was rewritten on its way into the envelope. This is
// the guard for the class of bug described above: any line-prefix indenting (or
// any other cosmetic post-processing) changes the bundle's bytes, and a changed
// byte inside a template literal changes what the code produces at runtime.
if (!envelope.includes(bundle)) {
  throw new Error('build-client: the bundle was modified while wrapping it; embed it verbatim')
}

process.stdout.write(`built ${output} (${String(envelope.length)} bytes)\n`)
