import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {knobs,type Change,type NativeInfo,type Policy,type Display} from '../../src/rig/center.ts'

const native=String.raw`
using System;
using System.Linq;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class RigProbe {
 [DllImport("PowrProf.dll")] static extern uint PowerEnumerate(IntPtr r,ref Guid scheme,byte[] sub,int access,uint n,out Guid id,ref uint size);
 [DllImport("PowrProf.dll")] static extern uint PowerReadACValueIndex(IntPtr r,ref Guid scheme,ref Guid sub,ref Guid key,out uint value);
 [DllImport("PowrProf.dll")] static extern uint PowerReadDCValueIndex(IntPtr r,ref Guid scheme,ref Guid sub,ref Guid key,out uint value);
 public static Dictionary<string,uint> Read(Guid scheme){
   var result=new Dictionary<string,uint>();
   for(uint i=0;i<128;i++){
     Guid s;uint len=16;
     if(PowerEnumerate(IntPtr.Zero,ref scheme,null,17,i,out s,ref len)!=0)break;
     for(uint j=0;j<512;j++){
       Guid k;len=16;uint value;
       if(PowerEnumerate(IntPtr.Zero,ref scheme,s.ToByteArray(),18,j,out k,ref len)!=0)break;
       if(PowerReadACValueIndex(IntPtr.Zero,ref scheme,ref s,ref k,out value)==0)result["ac:"+k]=value;
       if(PowerReadDCValueIndex(IntPtr.Zero,ref scheme,ref s,ref k,out value)==0)result["battery:"+k]=value;
     }
   }
   return result;
 }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool EnumDisplaySettingsW(string name,int index,[In,Out] byte[] mode);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int ChangeDisplaySettingsExW(string name,byte[] mode,IntPtr hwnd,uint flags,IntPtr param);
 [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags,out uint paths,out uint modes);
 [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags,ref uint n,[Out] byte[] paths,ref uint m,[Out] byte[] modes,IntPtr id);
 [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo([In,Out] byte[] packet);
 [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
 public static bool Idle(){int state;return SHQueryUserNotificationState(out state)==0&&state==5;}
 static int Int(byte[] m,int i){return BitConverter.ToInt32(m,i);}
 static void Set(byte[] m,int i,int v){BitConverter.GetBytes(v).CopyTo(m,i);}
 public static bool? Hdr(string name){
   uint n,m;
   if(GetDisplayConfigBufferSizes(2,out n,out m)!=0||n>128||m>512)return null;
   var p=new byte[n*72];var modes=new byte[m*64];
   if(QueryDisplayConfig(2,ref n,p,ref m,modes,IntPtr.Zero)!=0)return null;
   for(int i=0;i<n;i++){
     var s=new byte[84];Set(s,0,1);Set(s,4,84);Array.Copy(p,i*72,s,8,12);
     if(DisplayConfigGetDeviceInfo(s)!=0||System.Text.Encoding.Unicode.GetString(s,20,64).TrimEnd((char)0)!=name)continue;
     var a=new byte[36];Set(a,0,15);Set(a,4,36);Array.Copy(p,i*72+20,a,8,12);
     if(DisplayConfigGetDeviceInfo(a)==0)return (Int(a,20)&16)!=0;
   }
   return null;
 }
 static byte[] Mode(string name,int i){
   var m=new byte[220];m[68]=220;
   return EnumDisplaySettingsW(name,i,m)?m:null;
 }
 static string Key(byte[] m){return String.Join("-",new[]{76,80,84,88,168,172,176,180}.Select(i=>Int(m,i).ToString()).ToArray());}
 public static object Screen(string name){
   var m=Mode(name,-1);if(m==null)return null;
   var rates=new SortedSet<int>();
   for(int i=0;i<4096;i++){
     var v=Mode(name,i);if(v==null)break;
     if(Int(v,168)==Int(m,168)&&Int(v,172)==Int(m,172)&&Int(v,176)==Int(m,176)&&Int(v,180)==Int(m,180)&&Int(v,84)==Int(m,84)&&Int(v,184)>1)rates.Add(Int(v,184));
   }
   return new {device=name,width=Int(m,172),height=Int(m,176),hz=Int(m,184),rates=rates.ToArray(),hdr=Hdr(name),signature=Key(m)};
 }
 public static bool Matches(string name,string sig,int hz){
   var m=Mode(name,-1);return m!=null&&Key(m)==sig&&Int(m,184)==hz;
 }
 public static bool Switch(string name,string sig,int from,int hz,bool test){
   var m=Mode(name,-1);
   if(m==null||Key(m)!=sig||Int(m,184)!=from)return false;
   Set(m,72,0x400000);Set(m,184,hz);
   return ChangeDisplaySettingsExW(name,m,IntPtr.Zero,test?2u:4u,IntPtr.Zero)==0;
 }
 [DllImport("dxcore.dll")] static extern int DXCoreCreateAdapterFactory(ref Guid iid,out IntPtr factory);
 delegate int Create(IntPtr f,uint count,ref Guid attr,ref Guid iid,out IntPtr list);
 delegate uint Count(IntPtr list);
 delegate int Get(IntPtr list,uint i,ref Guid iid,out IntPtr a);
 delegate int Size(IntPtr a,int prop,out UIntPtr size);
 delegate int ReadProp(IntPtr a,int prop,UIntPtr size,[Out] byte[] bytes);
 static T Fn<T>(IntPtr instance,int slot) where T:class{
   var ptr=Marshal.ReadIntPtr(Marshal.ReadIntPtr(instance),slot*IntPtr.Size);
   return Marshal.GetDelegateForFunctionPointer(ptr,typeof(T)) as T;
 }
 public static object[] Graphics(){
   var rows=new List<object>();
   Guid iid=new Guid("78ee5945-c36e-4b13-a669-005dd11c0f06"),aid=new Guid("f0db4c7f-fe5a-42a2-bd62-f2a6cf6fc83e"),lid=new Guid("526c7776-40e9-459b-b711-f32ad76dfc28"),attr=new Guid("8c47866b-7583-450d-f0f0-6bada895af4b");
   IntPtr f,l;
   if(DXCoreCreateAdapterFactory(ref iid,out f)!=0)return rows.ToArray();
   try{
    if(Fn<Create>(f,3)(f,1,ref attr,ref lid,out l)!=0)return rows.ToArray();
    try{
     for(uint i=0;i<Fn<Count>(l,4)(l)&&i<16;i++){
       IntPtr a;if(Fn<Get>(l,3)(l,i,ref aid,out a)!=0)continue;
       try{
         UIntPtr n;if(Fn<Size>(a,7)(a,2,out n)!=0||n.ToUInt64()>2048)continue;
         var read=Fn<ReadProp>(a,6);var name=new byte[n.ToUInt32()];var hw=new byte[1];var ig=new byte[1];
         if(read(a,2,n,name)!=0||read(a,11,(UIntPtr)1,hw)!=0||read(a,12,(UIntPtr)1,ig)!=0)continue;
         rows.Add(new{name=System.Text.Encoding.UTF8.GetString(name).TrimEnd((char)0),kind=hw[0]==0?"Software":ig[0]==1?"Integrated":"Discrete"});
       }finally{Marshal.Release(a);}
     }
    }finally{Marshal.Release(l);}
   }finally{Marshal.Release(f);}
   return rows.ToArray();
 }
}
`
const prelude=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$arg=$env:APX_CENTER_DATA|ConvertFrom-Json
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
${native}
"@
`
export async function shellProbe<T>(script:string,data:unknown,timeout=20000,withNative=true):Promise<T>{
 if(process.platform!=='win32'||!process.env.SystemRoot)throw Error('Requires Windows desktop.')
 const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
 ['-NoProfile','-NonInteractive','-Command',(withNative?prelude:prelude.split('Add-Type')[0])+script],{
   windowsHide:true,timeout,maxBuffer:4*1024*1024,env:{...process.env,APX_CENTER_DATA:JSON.stringify(data)}})
 return JSON.parse(stdout.replace(/^\uFEFF/,''))
}
const read=String.raw`
$policies=@(foreach($id in $arg.ids){@{guid=$id;raw=[RigProbe]::Read([guid]$id)}})
$graphics=@();$screens=@();$volumes=@()
if($arg.full){
 try{$graphics=@([RigProbe]::Graphics())}catch{}
 $screens=@(foreach($s in [Windows.Forms.Screen]::AllScreens){[RigProbe]::Screen($s.DeviceName)})
 $volumes=@(foreach($v in Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3'){
   $letter=$v.DeviceID.Substring(0,1);$media=$null;$health=$null
   try{
    $disk=Get-Partition -DriveLetter $letter|Get-Disk
    $pd=@(Get-PhysicalDisk|Where-Object {$_.UniqueId -and $_.UniqueId -eq $disk.UniqueId})
    if($pd.Count -eq 1){$media=[string]$pd[0].MediaType;$health=[string]$pd[0].HealthStatus}
   }catch{}
   @{letter=$letter;media=$media;health=$health;free=$v.FreeSpace;size=$v.Size}
 })
}
$cpu=Get-CimInstance Win32_Processor|Select-Object -First 1
@{policies=$policies;screens=$screens;graphics=$graphics;volumes=$volumes;vendor=$cpu.Manufacturer;architecture=$cpu.Architecture}|ConvertTo-Json -Depth 7 -Compress
`
type Raw=Record<string,number>
export function fingerprint(raw:Raw){return createHash('sha256').update(JSON.stringify(Object.entries(raw).sort())).digest('hex')}
export async function inspectNative(ids:string[],full=true){
 const result=await shellProbe<Omit<NativeInfo,'policies'|'architecture'>&{architecture:number;policies:{guid:string;raw:Raw}[]}>(read,{ids,full})
 const policies=result.policies.map(({guid,raw})=>{
   const p:Policy={guid,digest:fingerprint(raw),ac:{},battery:{}}
   for(const key of Object.keys(knobs) as (keyof typeof knobs)[])for(const source of ['ac','battery'] as const){
     const value=raw[source+':'+knobs[key].guid]
     if(value!=null)p[source][key]=value
   }
   return p
 })
 const info:NativeInfo={...result,policies,vendor:result.vendor==='GenuineIntel'?'Intel':result.vendor==='AuthenticAMD'?'AMD':'Unknown',architecture:result.architecture===9?'x64':'Unsupported'}
 return {info,raw:result.policies}
}
export function expected(raw:Raw,c:Change){return fingerprint({...raw,[c.source+':'+knobs[c.setting].guid]:c.value})}
export async function power(...args:string[]){
 await promisify(execFile)(join(process.env.SystemRoot!,'System32','powercfg.exe'),args,{timeout:5000,windowsHide:true})
}
export async function preview(screen:Display,hz:number,token:string){
 return shellProbe<string>(String.raw`
$d=$arg.screen;$name=$d.device;$sig=$d.signature;$old=$d.hz;$rate=$arg.hz
if(![RigProbe]::Idle() -or [Windows.Forms.Screen]::AllScreens.Count -ne 1 -or ![RigProbe]::Switch($name,$sig,$old,$rate,$true)){throw 'Display test refused'}
[IO.File]::WriteAllText($arg.token+'.test','ready')
$arm=[Diagnostics.Stopwatch]::StartNew()
while(![IO.File]::Exists($arg.token+'.arm') -and $arm.ElapsedMilliseconds -lt 3000){Start-Sleep -Milliseconds 50}
if(![IO.File]::Exists($arg.token+'.arm') -or [IO.File]::ReadAllText($arg.token+'.arm') -ne 'preview' -or ![RigProbe]::Idle() -or [Windows.Forms.Screen]::AllScreens.Count -ne 1){throw 'Preview blocked'}
$keep=$false
try{
 if(![RigProbe]::Switch($name,$sig,$old,$rate,$false)){throw 'Display unavailable'}
 if(![RigProbe]::Matches($name,$sig,$rate)){throw 'Readback failed'}
 [IO.File]::WriteAllText($arg.token+'.ready','ready')
 $watch=[Diagnostics.Stopwatch]::StartNew()
 while($watch.ElapsedMilliseconds -lt 15000){
  if([IO.File]::Exists($arg.token)){
    $keep=[IO.File]::ReadAllText($arg.token) -eq 'keep' -and [RigProbe]::Matches($name,$sig,$rate)
    break
  }
  Start-Sleep -Milliseconds 200
 }
}finally{
 if(!$keep -and [RigProbe]::Matches($name,$sig,$rate)){[void][RigProbe]::Switch($name,$sig,$rate,$old,$false)}
}
if($keep){'"Confirmed for current desktop session"'}elseif([RigProbe]::Matches($name,$sig,$old)){'"Restoration verified"'}else{'"External change or unresolved restoration"'}
`,{screen,hz,token},40000)
}
