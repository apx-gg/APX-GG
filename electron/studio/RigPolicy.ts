import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {processorPolicy} from '../../src/rig/planPolicy.js'
import type {SystemAuditPowerPlan} from '../../src/rig/systemAudit.js'

export async function planPolicies(plans:SystemAuditPowerPlan[],source:string){
  if(process.platform!=='win32'||!process.env.SystemRoot)return []
  const binary=join(process.env.SystemRoot,'System32','powercfg.exe')
  const results=[]
  for(const p of [...plans].sort((a,b)=>a.guid.localeCompare(b.guid)).slice(0,12)){
    if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p.guid))continue
    try{
      const {stdout}=await promisify(execFile)(binary,['/query',p.guid],{timeout:3000,windowsHide:true})
      if(!stdout.toLowerCase().includes(p.guid.toLowerCase()))continue
      results.push({guid:p.guid,name:p.name,cpu:processorPolicy(stdout,source),digest:createHash('sha256').update(stdout).digest('hex')})
    }catch{continue}
  }
  return results
}

// Only query the selected game's file metadata. Do not persist its filesystem path.
export async function gameBuild(pid:number) {
  const root=process.env.SystemRoot
  if(process.platform!=='win32'||!root||!Number.isSafeInteger(pid)||pid<1)return null
  const query=[
    "$ErrorActionPreference='Stop'",
    "$env:PSModulePath=$PSHOME+'\\Modules'",
    "$path=(Get-CimInstance Win32_Process -Filter 'ProcessId="+pid+"').ExecutablePath",
    "$file=[IO.FileInfo]::new($path)",
    "$info=[Diagnostics.FileVersionInfo]::GetVersionInfo($path)",
    "[Console]::WriteLine($file.Name+'|'+$info.FileVersion+'|'+$file.Length+'|'+$file.LastWriteTimeUtc.Ticks)"
  ].join(';')
  try {
    const {stdout}=await promisify(execFile)(join(root,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',query],{timeout:5000,windowsHide:true})
    return stdout.trim().slice(0,300)||null
  }catch{return null}
}
