import {readFile} from 'node:fs/promises'
const load=async phase=>JSON.parse(await readFile('docs/rig-resource-'+phase+'.json','utf8'))
const mean=a=>a.reduce((t,x)=>t+x,0)/a.length
const display=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—'
const stats=a=>[display(mean(a)),display(Math.max(...a))].join(' / ')
const table=(...a)=>console.log('| '+a.join(' | ')+' |')
table('Bundle','Profile','Show ms','First Rig ms','Repeat Rig mean ms','Visible','Minimized','Rig cycles','Settling')
table(...Array(9).fill('---'))
for(const phase of ['before','after']){
 const runs=await load(phase)
 if(runs.length!==2)throw Error('Both runs required')
 for(const [i,r] of runs.entries()){
  const phases=['visible','minimized','rig','settle'].map(prefix=>{
   const rows=Object.entries(r.phases).filter(([key])=>key.startsWith(prefix)).flatMap(([,v])=>v)
   if(rows.length!==({visible:10,minimized:10,rig:20,settle:12})[prefix])throw Error('Missing rows')
   return stats(rows.map(a=>a[0]))+'% · '+stats(rows.map(a=>a[1]))
  })
  table(phase,i?'warm':'fresh',r.startup,r.navigation[0],display(mean(r.navigation.slice(1))),...phases)
 }
}
console.log('')
table('Bundle','Tree CPU mean / peak %','Valid deltas','Private mean / peak MiB','Process counts','Collector references cleared')
table(...Array(6).fill('---'))
for(const [i,r] of (await load('tree')).entries()){
 if(r.secondary!==null)throw Error('Exclude duplicate launch from paired measurements')
 const valid=r.rows.flatMap(s=>s.cpu==null?[]:[s.cpu])
 table(i?'after':'before',stats(valid),valid.length,stats(r.rows.flatMap(s=>s.bytes==null?[]:[s.bytes/1048576])),[...new Set(r.rows.map(s=>s.count))].join(', '),r.collectorReleased)
}
const soak=await load('soak')
const trees=[...new Map(soak.filter(x=>x.tree).map(x=>[x.tree.at,x.tree])).values()]
console.log('')
console.log('Observer exercised for '+display(soak.at(-1).seconds)+' seconds across '+soak.length+' cycles. '+trees.length+' distinct tree observations. CPU mean / peak '+stats(trees.flatMap(t=>t.cpu==null?[]:[t.cpu]))+'%. Private MiB mean / peak '+stats(trees.filter(t=>t.bytes!=null).map(t=>t.bytes/1048576))+'. First / last five private MiB means '+[trees.slice(0,5),trees.slice(-5)].map(group=>display(mean(group.filter(t=>t.bytes!=null).map(t=>t.bytes/1048576)))).join(' / ')+'.')

