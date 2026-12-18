// Bits select exemptions within the additional session policy. Base policy still applies.
export const categories=['message','friend','community','team','sync','performance','export','highlight'] as const
export type Quiet=boolean|string
export function validQuiet(value:unknown){
 return typeof value==='boolean'||typeof value==='string'&&/^(social|dnd):[0-9a-f]{2}:[01]$/.test(value)
}
export function decode(value:Quiet){
 const [mode,bits,summary]=String(value).split(':')
 return {mode:mode==='dnd'?'dnd':'social',mask:parseInt(bits||'00',16),summary:summary==='1'}
}
export function policy(value:ReturnType<typeof decode>){
 return [value.mode,value.mask.toString(16).padStart(2,'0'),Number(value.summary)].join(':')
}
export function describe(value:Quiet){
 const {mode,mask,summary}=decode(value)
 const allowed=categories.filter((_,i)=>mask&(1<<i))
 return (mode==='dnd'?'Overlay Do Not Disturb':'Defer social overlays')+
  (allowed.length?' except '+allowed.join(', '):'')+(summary?' with count summary':'')
}
export function deferred(value:string,category:string,severity?:string){
 if(value==='false'||severity==='important'||severity==='critical')return false
 const index=categories.findIndex(x=>x===category)
 if(index<0)return false
 const {mode,mask}=decode(value)
 return (mode==='dnd'||index<4)&&!(mask&(1<<index))
}
