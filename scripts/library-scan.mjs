import {build} from 'esbuild'
const bundle=await build({entryPoints:['electron/studio/RigGameDiscovery.ts'],platform:'node',format:'esm',bundle:true,write:false})
export const {RigGameDiscovery}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
if(process.argv[1]?.endsWith('library-scan.mjs')&&process.argv.includes('--physical')){
 const start=performance.now(),cpu=process.cpuUsage(),rss=process.memoryUsage().rss
 const r=await new RigGameDiscovery().quickScan()
 const interval=process.cpuUsage(cpu)
 console.log(JSON.stringify({elapsedMs:Math.round(performance.now()-start),cpuMs:(interval.user+interval.system)/1000,rssDeltaBytes:process.memoryUsage().rss-rss,providers:r.adapters.filter(a=>a.support!=='unavailable').map(a=>({provider:a.launcher,available:a.available,found:r.games.filter(g=>g.launcher===a.launcher).length,folders:r.games.filter(g=>g.launcher===a.launcher&&g.installVerified).length}))}))
}
