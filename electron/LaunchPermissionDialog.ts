import {app,dialog,safeStorage,type BrowserWindow} from 'electron'
import {readFileSync,lstatSync,writeFileSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {hostname} from 'node:os'
import {LaunchPermissions} from './LaunchPermissions.ts'

export function devicePermissions(){
 const file=join(app.getPath('userData'),'launch-permissions-v1.bin')
 return new LaunchPermissions({
  load(){
   const info=lstatSync(file,{throwIfNoEntry:false})
   if(!info)return null
   if(!info.isFile()||info.size>262144||process.platform!=='win32'||!safeStorage.isEncryptionAvailable())throw Error()
   return safeStorage.decryptString(readFileSync(file))
  },
  save(text){
   if(process.platform!=='win32'||!safeStorage.isEncryptionAvailable())throw Error()
   const tmp=file+'.'+crypto.randomUUID()
   writeFileSync(tmp,safeStorage.encryptString(text),{flush:true,flag:'wx',mode:0o600})
   renameSync(tmp,file)
  }
 },hostname())
}

export async function manage(win:BrowserWindow,permissions:LaunchPermissions,stop:()=>void){
 const entries=permissions.entries()
 const disabled=permissions.disabled
 const choice=await dialog.showMessageBox(win,{type:'question',defaultId:0,cancelId:0,
  message:disabled?'Launch automation disabled':'Launch automation · this Windows user and device',
  detail:[permissions.unavailable?'Secure storage unavailable. Check permissions before restarting.':'Only named profiles can remember eligible actions. Recording always requires approval.',
   ...entries.slice(0,6).map(e=>e.label+' · expires '+new Date(e.expires).toLocaleDateString()+' · '+e.scope.slice(0,10)),
   entries.length>6?'Use Review grants for all '+entries.length+' entries.':entries.length?'':'No recurring permissions.'].join('\n'),
  buttons:disabled?['Close','Enable without grants']:['Close','Disable and restore','Revoke all','Review grants']})
 try{
  if(choice.response===1){
   if(disabled)permissions.enable()
   else try{permissions.disable()}finally{stop()}
  }else if(choice.response===2)permissions.revoke()
  else if(choice.response===3){
   for(const entry of entries){
    const result=await dialog.showMessageBox(win,{message:entry.label,detail:'Scope '+entry.scope+'\nExpires '+new Date(entry.expires).toLocaleString(),
     buttons:['Close','Next','Revoke'],defaultId:0,cancelId:0})
    if(!result.response)break
    if(result.response===2)permissions.revoke(entry.scope)
   }
  }
 }catch{dialog.showErrorBox('Permission storage unavailable','Changes could not be saved. Verify permissions again before the next launch.')}
}
