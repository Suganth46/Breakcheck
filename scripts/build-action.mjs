import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

// Callers have their own workspace. Ship the CLI and its dependencies together.
const { metafile } = await build({
  entryPoints: ['packages/cli/bin/breakcheck.js'],
  outfile: 'dist/breakcheck.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // CommonJS dependencies still use require for Node built-ins.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  minify: true,
  lineLimit: 120,
  legalComments: 'eof',
  metafile: true,
});

// Include the license for each bundled package, including transitive dependencies.
const packages = new Set();
for (const file of Object.keys(metafile.inputs)) {
  const match = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}
const notices = [];
for (const directory of [...packages].sort()) {
  const { name, version } = JSON.parse(await readFile(directory + '/package.json', 'utf8'));
  const license = await readFile(directory + '/LICENSE', 'utf8');
  notices.push(`${name} ${version}\n\n${license.trim()}\n`);
}
await writeFile('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n'));
