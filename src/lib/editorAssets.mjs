import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
// Astro bundles this helper into dist/.prerender/chunks; resolve against the
// project working directory rather than the generated module's location.
export async function editorAssetManifest(){return JSON.parse(await readFile(resolve('public/_editor/.vite/manifest.json'),'utf8'));}
export async function editorAssetVersion(file){
 const content=await readFile(resolve('public/_editor',file));
 return createHash('sha256').update(content).digest('hex').slice(0,12);
}
