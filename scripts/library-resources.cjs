// Synthetic, network-blocked desktop fixture. No measurement code runs in production.
module.exports=async function probe(w,app,start){
 const ui=code=>w.webContents.executeJavaScript(code)
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 let last=start
 async function finish(phase,delay=400){
  await wait(delay)
  const m=app.getAppMetrics(),now=performance.now()
  console.log(JSON.stringify({phase,elapsedMs:Math.round(now-last),processes:m.length,
   workingSetMiB:m.reduce((n,x)=>n+x.memory.workingSetSize/1024,0),
   cpuPercent:m.reduce((n,x)=>n+x.cpu.percentCPUUsage,0),minimized:w.isMinimized()}))
  last=now
 }
 w.setContentSize(1280,720)
 await finish('startup')
 await ui("window.fixture('library')")
 await finish('initial discovery and artwork')
 await ui("window.recheck()")
 await finish('incremental refresh')
 await finish('idle browsing',2500)
 await ui("window.hit('Customize')")
 await ui("document.querySelectorAll('dialog label input[type=checkbox]')[2].click()")
 await ui("window.hit('Close')")
 await ui("window.hit('Customize')")
 await ui("document.querySelectorAll('dialog label input[type=checkbox]')[2].click()")
 await ui("window.hit('Close')")
 await finish('artwork redisplay and dialog')
 await ui("window.hit('Open Game Hub')")
 await finish('hub')
 await ui("window.hit('Sessions')")
 await finish('history')
 w.minimize()
 await finish('minimize request',2000)
}