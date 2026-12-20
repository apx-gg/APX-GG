type ResponseState={error:unknown;status?:number}
export function issues(results:Record<string,ResponseState>){
 return Object.entries(results).flatMap(([name,r])=>{
  if(!r.error)return []
  const code=String((r.error as {code?:string}).code??'')
  return [name+' '+(r.status??0)+(/^(PGRST\d{3}|[0-9A-Z]{5})$/.test(code)?' '+code:'')]
 })
}
export function blocked(tab:string,errors:string[]){
 const missing=(...names:string[])=>errors.some(e=>names.includes(e.split(' ')[0]))
 if(tab==='Administration'||tab==='Operations')return missing('staff','audit')
 if(missing('intel_games'))return true
 if(['Meta Watch','Competitive','Ask Intel'].includes(tab))return missing('intel_profiles','intel_preferences','apx_onboarding_state','profile_games')
 if(tab==='Settings')return false
 return missing('intel_sources')||(tab==='For You'&&missing('intel_profiles','intel_preferences','profile_games','apx_onboarding_state','intel_categories'))
}
export function reusable(status:number,age:number,tab:string){
 return (status===0||status>=500)&&age>=0&&age<300000&&['Patch Notes','Game News','All Intel'].includes(tab)
}
