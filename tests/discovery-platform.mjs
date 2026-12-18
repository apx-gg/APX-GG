// Exercise the Windows-only scanner on POSIX with real files under the test temp root.
import * as fs from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
export const windows=p=>process.platform==='win32'?p:'T:'+p.replaceAll('/','\\')
function native(p){
 const local=path.resolve(p.slice(2).replaceAll('\\','/'))
 if(!p.startsWith('T:\\')||!local.startsWith(path.resolve(tmpdir())+'/apx-'))throw Error('Outside discovery fixture')
 return local
}
const wrap=fn=>(p,...args)=>fn(native(p),...args)
export const access=wrap(fs.access),lstat=wrap(fs.lstat),readdir=wrap(fs.readdir),readFile=wrap(fs.readFile),stat=wrap(fs.stat)
export default path.win32
