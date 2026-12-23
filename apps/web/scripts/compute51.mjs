// Run from apps/web before packaging the function. No client sessions or environment variables.
import {build} from 'esbuild'
await build({entryPoints:['src/lib/compute51.ts'],outfile:'../../supabase/functions/compute51/rules.js',bundle:true,format:'esm',platform:'neutral',target:'es2022',banner:{js:'// Generated from src/lib/compute51.ts by scripts/compute51.mjs.'}})
