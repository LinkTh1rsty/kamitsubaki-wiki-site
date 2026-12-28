import {defineConfig,mergeConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import base from './vite.config';
export default mergeConfig(base,defineConfig({
 base:'/_editor/',publicDir:false,
 // Bundle shared fonts because this build does not copy the site's publicDir.
 resolve:{alias:{'/fonts':fileURLToPath(new URL('../../public/fonts',import.meta.url))}},
 build:{outDir:'dist-website',emptyOutDir:true,manifest:true,rollupOptions:{input:'src/main.tsx',output:{entryFileNames:'assets/workbench-[hash].js'}}},
}));
