export function processorPolicy(output:string,source:string) {
  if(source!=='ac'&&source!=='battery')return null
  const read=(guid:string)=>{
    const body=output.toLowerCase().split(guid)[1]?.split(/[0-9a-f]{8}-[0-9a-f]{4}-/)[0]
    const values=body?.match(/0x[0-9a-f]{8}/g)
    if(!values || values.length!==5)return null
    const n=Number(values[source==='ac'?3:4])
    return n>=0&&n<=100?n:null
  }
  const min=read('893dee8e-2bef-41e0-89c6-b55d0929964c')
  const max=read('bc5038f7-23e0-4960-96da-33abaf5935ec')
  return min!=null&&max!=null&&min<=max?{min,max}:null
}
export function canTest(source:string,name:string,trial?:import('./center.ts').Trial){
  if(trial)return trial.source===source&&trial.name===name
  return source==='ac'?/^(high performance|ultimate performance)$/i.test(name):source==='battery' && /^balanced$/i.test(name)
}
