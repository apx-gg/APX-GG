import {lstat,realpath,open} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {adapter,steamUri} from '../src/library/launch.ts'
import {validExe} from '../src/library/registry.ts'
import type {RigGameProfile} from '../src/rig/gameProfiles.ts'
import type {InstalledRigGame} from '../src/rig/installedGames.ts'

export class LaunchError extends Error {}
export const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase()
const deny=/^(?:steam|steamservice|epicgameslauncher|riotclientservices|ubisoftconnect|upc|eadesktop|battle\.net|galaxyclient|cmd|powershell|pwsh|wscript|cscript|mshta|regsvr32|rundll32|msiexec|explorer|conhost|python\d*|node|electron|javaw?|control|taskmgr|regedit|apx)(?:\.exe)?$|launcher|unins|setup|anticheat|battleye|crashreport|bootstrap|updater/i
export function gamePath(file:string,folder:string){
 const w=path.win32
 return validExe(file)&&/^[a-z]:\\/i.test(folder)&&!folder.slice(2).includes(':')&&
  same(w.normalize(file),file)&&same(w.normalize(folder),folder)&&folder.length>3&&
  !folder.split('\\').some(s=>!s||/[. ]$/.test(s))&&
  file.toLowerCase().startsWith(folder.toLowerCase()+'\\')&&
  !/\\(?:windows|windowsapps|system32|syswow64|programdata|temp|downloads|microsoft shared|powershell|nodejs)\\/i.test(file)&&!deny.test(w.basename(file))
}
export function steamMatch(p:RigGameProfile,games:InstalledRigGame[]){
 const id=p.launcherAssociations?.[0]?.id??''
 if(adapter(p)!=='steam'||!steamUri(id))throw new LaunchError('Invalid Steam association. Register the game again.')
 const matches=games.filter(g=>g.id==='steam-'+id&&g.installVerified&&g.source==='launcher-manifest')
 if(matches.length!==1||!same(matches[0].installPath,p.installationDirectory!))throw new LaunchError('No unique matching Steam folder. Check Steam Storage and run Quick Scan.')
 return steamUri(id)!
}
export async function fingerprint(file:string,folder:string){
 if(!gamePath(file,folder))throw new LaunchError('Unsupported game path. Choose the actual game executable in My Rig.')
 const info=await lstat(file)
 if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size<1024||info.size>1024**3||
  !same(await realpath(file),file)||!same(await realpath(folder),folder)||!(await lstat(folder)).isDirectory())
  throw new LaunchError('Invalid executable or redirected installation. Register a local game again.')
 const h=await open(file,'r')
 try{
  const header=Buffer.alloc(64)
  await h.read(header,0,64,0)
  const off=header.readUInt32LE(60)
  if(header.readUInt16LE()!==0x5a4d||off<64||off>info.size-96)throw new LaunchError('A Windows executable is required.')
  await h.read(header,0,64,off)
  if(header.readUInt32LE()!==0x4550||![0x14c,0x8664,0xaa64].includes(header.readUInt16LE(4))||
   (header.readUInt16LE(22)&0x2002)!==2||![267,523].includes(header.readUInt16LE(24)))throw new LaunchError('Not a supported Windows application.')
  const sha=createHash('sha256')
  for await(const chunk of h.createReadStream({start:0,autoClose:false}))sha.update(chunk)
  return sha.digest('hex')
 }finally{await h.close()}
}
export async function steamClient(client:string){
 if(!path.isAbsolute(client)||!same(path.basename(client),'steam.exe')||!same(await realpath(client),client))throw new LaunchError('Install or repair Steam and its protocol association.')
 // Constant verifier. No user input in PowerShell code.
 const registered=String.raw`$cmd=[Microsoft.Win32.Registry]::GetValue('HKEY_CLASSES_ROOT\steam\shell\open\command','','');if($cmd -ne ('"'+$env:APX_CLIENT+'" -- "%1"')){exit 1};`
 const script=registered+"$ErrorActionPreference='Stop';$env:PSModulePath=$PSHOME+'\\Modules';$s=Get-AuthenticodeSignature -LiteralPath $env:APX_CLIENT;if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch '(^|, )CN=Valve (Corp\\.?|Corporation)(,|$)'){exit 1}"
 try{
  await promisify(execFile)(path.join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:8000,env:{...process.env,APX_CLIENT:client}})
 }catch{throw new LaunchError('Steam signature or protocol binding could not be verified. Repair Steam before retrying.')}
}
export async function validateGame(p:RigGameProfile,steam:()=>Promise<InstalledRigGame[]>,client:()=>Promise<string>){
 if(process.platform!=='win32'||adapter(p)==='unavailable')throw new LaunchError('Unsupported launcher or missing registration. Use the official launcher.')
 const file=p.primaryExecutablePath!,folder=p.installationDirectory!
 if(!gamePath(file,folder)||!p.executableNames.some(n=>same(n.replace(/\.exe$/i,''),path.basename(file,'.exe'))))throw new LaunchError('Review the registered executable and installation folder in My Rig.')
 if(adapter(p)==='steam'){
  const uri=steamMatch(p,await steam())
  const exe=await client()
  await steamClient(exe)
  const info=await lstat(file,{bigint:true})
  if(!info.isFile()||!same(await realpath(file),file))throw new LaunchError('Game executable missing. Verify files in Steam.')
  return {file:exe,uri,hash:'',installationStamp:[info.dev,info.ino,info.size,info.mtimeNs].join('-')}
 }
 if(/\\(?:steamapps|epic games|riot games|ubisoft game launcher|xboxgames|ea games|battle\.net)\\/i.test(file))throw new LaunchError('Use this game’s official launcher. Direct execution is disabled here.')
 return {file,uri:null,hash:await fingerprint(file,folder)}
}
export function invokeGame(plan:Awaited<ReturnType<typeof validateGame>>){
 // Fixed Steam URI as one argument to the verified client, never an OS shell.
 return new Promise<void>((resolve,reject)=>{
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|localappdata|appdata|programdata|programfiles(\(x86\))?|programw6432|temp|tmp|systemdrive|userprofile|username|userdomain|homepath|homedrive|allusersprofile|public|processor_architecture|number_of_processors|path|pathext|commonprogramfiles(\(x86\))?|os|comspec)$/i.test(k)))
  const child=spawn(plan.file,plan.uri?['--',plan.uri]:[],{env,shell:false,cwd:path.dirname(plan.file),stdio:'ignore',detached:true})
  child.once('error',reject)
  child.once('spawn',()=>{child.unref();resolve()})
 })
}
