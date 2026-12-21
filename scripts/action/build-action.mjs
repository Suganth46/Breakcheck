import ncc from '@vercel/ncc';
import { writeFile } from 'node:fs/promises';

const {code, assets} = await ncc(import.meta.dirname + '/action.mjs', {
  minify:true, cache:false, license:'THIRD-PARTY-NOTICES.txt',
});
await writeFile('dist/breakcheck.mjs', code);
for (const [file, asset] of Object.entries(assets)) await writeFile('dist/' + file, asset.source);
