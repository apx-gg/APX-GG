import path from 'node:path'
import { build } from 'esbuild'

export {windows} from './discovery-platform.mjs'
const simulation=process.platform==='win32'?{}:{
 define:{'process.platform':'fixturePlatform'},banner:{js:'const fixturePlatform="win32";'},
 plugins:[{name:'fixture-drive',setup(b){
  b.onResolve({filter:/^node:(path|fs\/promises)$/},a=>a.importer.endsWith('RigGameDiscovery.ts')?{path:path.resolve('tests/discovery-platform.mjs')}:undefined)
 }}]
}
const bundle=await build({...simulation,entryPoints:['electron/studio/RigGameDiscovery.ts'],platform:'node',bundle:true,format:'esm',write:false})
export const {RigGameDiscovery}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
