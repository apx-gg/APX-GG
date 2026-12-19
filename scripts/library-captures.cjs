// Isolated Library fixture only. No installed profile, account, network or game process.
const fs=require('node:fs/promises'),path=require('node:path')
module.exports=async function capture(w){
 const dir=path.resolve('build/rig-validation/library-ui-001')
 await fs.mkdir(dir,{recursive:true})
 const js=code=>w.webContents.executeJavaScript(code).catch(async err=>{
  console.error(code,await w.webContents.executeJavaScript('document.body.innerText.slice(0,400)'));throw err
 })
 const wait=()=>new Promise(resolve=>setTimeout(resolve,260))
 const click=name=>js('window.hit('+JSON.stringify(name)+')')
 const save=async(name,selector)=>{
  await wait()
  const img=await w.webContents.capturePage()
  const size=img.getSize()
  const box=selector?await js('JSON.parse(JSON.stringify(document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect()))'):null
  const shot=box?img.crop({x:Math.round(box.x),y:Math.round(box.y),width:Math.round(box.width),height:Math.min(Math.round(box.height),size.height-Math.round(box.y))}):img
  if(shot.isEmpty())throw Error('Empty '+name)
  console.log(name,shot.getSize())
  await fs.writeFile(path.join(dir,name+'.png'),shot.toPNG())
 }
 const debug=w.webContents.debugger
 debug.attach('1.3')
 await debug.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true})
 await js("window.fixture('library')")
 w.setContentSize(1280,720)
 w.webContents.setZoomFactor(1.25)
 await debug.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
 await wait()
 const scaled=await js("[innerWidth,document.documentElement.scrollWidth,matchMedia('(prefers-reduced-motion: reduce)').matches,getComputedStyle(document.querySelector('.gl-tile')).transitionDuration]")
 console.log(scaled)
 if(scaled[0]!==1024||scaled[1]>1024||!scaled[2]||parseFloat(scaled[3])>0.001)throw Error('Zoom or motion')
 w.webContents.setZoomFactor(1)
 await debug.sendCommand('Emulation.setEmulatedMedia',{features:[]})
 for(const [width,height] of [[800,600],[1280,720],[2560,1440],[1920,1080]]){
  w.setContentSize(width,height)
  await wait()
  const layout=await js(`(()=>{
   const tile=document.querySelector('.gl-tile'),hero=document.querySelector('.gl-banner')
   return [innerWidth,innerHeight,document.documentElement.scrollWidth,hero.offsetHeight,tile.getBoundingClientRect().top,getComputedStyle(document.querySelector('.gl-grid')).gridTemplateColumns.split(' ').length,document.body.innerText.includes('game.exe')]
  })()`)
  console.log(layout)
  if(layout[0]!==width||layout[1]!==height||layout[2]>width||layout[3]<220||layout[3]>280||layout[4]>=height||layout[6])throw Error('Layout check failed')
  await save('library-'+width+'x'+height)
 }
 await js("document.querySelector('.gl-select').focus()")
 await wait()
 if(!await js("document.activeElement.matches('.gl-select')&&!!document.activeElement.getAttribute('aria-label')&&getComputedStyle(document.activeElement).outlineStyle!=='none'"))throw Error('Missing accessible card focus')
 await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}))")
 await wait()
 if(!await js("document.activeElement.closest('dialog')?.classList.contains('gl-menu')"))throw Error('Keyboard menu focus')
 await js("document.querySelector('dialog').dispatchEvent(new Event('cancel'))")
 await wait()
 await js("document.activeElement.blur()")
 await save('featured','.gl-banner')
 await save('installed','.gl-shelf')
 await js("document.querySelector('.gl-tile').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:240,clientY:460}))")
 await save('game-menu')
 await click('Manage installations')
 await save('installations')
 await click('Close')
 for(const size of ['Compact','Expanded']){
  await click('Customize')
  await js("var el=document.querySelector('dialog label select option[value=Compact]')?.parentElement||[...document.querySelectorAll('dialog select')].find(s=>s.options[0].text==='Compact');el.value='"+size+"';el.dispatchEvent(new Event('change',{bubbles:true}));void 0")
  await wait()
  await click('Close')
  if(await js("document.querySelector('.gl').dataset.size")!==size)throw Error('Card size')
  await save(size==='Compact'?'compact':'large')
 }
 await js("window.fixture('fallback')")
 await save('fallback')
 await js("window.fixture('empty')")
 if(!await js("document.body.innerText.includes('No installed games detected yet')"))throw Error('Empty state')
 await save('empty')
 await js("window.fixture('loading')")
 if(!await js("!!document.querySelector('.gl-loading')"))throw Error('Loading state')
 await save('loading')
}
