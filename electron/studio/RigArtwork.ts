import {lstat,open} from 'node:fs/promises'
import {extname,isAbsolute} from 'node:path'

// Read only user-selected regular files. Bound the allocation even if the file grows.
export async function readRigArtwork(file:string){
 const max=2*1024*1024
 const ext=extname(file).toLowerCase()
 if(!isAbsolute(file)||!['.png','.jpg','.jpeg','.webp'].includes(ext))return null
 try{
  const info=await lstat(file)
  if(!info.isFile()||info.isSymbolicLink()||info.size>max||info.size<12)return null
  const fd=await open(file,'r')
  try{
   const current=await fd.stat()
   if(!current.isFile()||current.ino!==info.ino||current.dev!==info.dev||current.size!==info.size)return null
   const bytes=Buffer.alloc(info.size+1)
   let used=0
   while(used<bytes.length){
    const {bytesRead}=await fd.read(bytes,used,bytes.length-used,null)
    if(!bytesRead)break
    used+=bytesRead
   }
   if(used!==info.size)return null
   const mime=ext==='.png'?bytes.toString('hex',0,8)==='89504e470d0a1a0a'&&'png':
    ext==='.webp'?bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&'webp':
    bytes.toString('hex',0,3)==='ffd8ff'&&'jpeg'
   return mime?'data:image/'+mime+';base64,'+bytes.subarray(0,used).toString('base64'):null
  }finally{await fd.close()}
 }catch{return null}
}
