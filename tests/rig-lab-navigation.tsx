import {createRoot} from 'react-dom/client'
import {MemoryRouter} from 'react-router-dom'
import {RigPage} from '../src/pages/RigPage.tsx'

const pause=()=>new Promise(resolve=>setTimeout(resolve,120))
async function findButton(name:string){
  for(let i=0;i<65;i++){
    const button=Array.from(document.querySelectorAll('button')).find(b=>b.textContent?.trim().toLowerCase()===name.toLowerCase())
    if(button)return button
    await pause()
  }
  throw Error('Missing button '+name+' '+document.body.innerText.slice(0,800))
}
async function auditRoutes(mode:string){
 const nav=[...document.querySelectorAll<HTMLButtonElement>('.apx-rig-nav button')]
 if(nav.length!==(mode==='Simple'?13:23))throw Error('Unexpected route count '+mode+' '+nav.length)
 for(const button of nav){
  button.click()
  await pause()
  for(let i=0;i<70&&document.querySelector('.apx-rig-panel-shell .rig-skeleton');i++)await pause()
  await pause()
  if(mode==='Advanced'&&button.textContent==='Hardware'){
    ;(await findButton('Refresh hardware')).click()
    await pause()
    await findButton('Refresh hardware')
  }
  if(mode==='Advanced'&&button.textContent==='Performance'){
    for(const action of ['Pause graphs','Resume graphs','Expand graphs','Collapse graphs','Reset displayed history']){
      ;(await findButton(action)).click()
      await pause()
    }
  }
  const panel=document.querySelector<HTMLElement>('.apx-rig-panel-shell')
  if(!panel?.innerText.trim()||button.getAttribute('aria-pressed')!=='true'||panel.querySelector('.rig-skeleton'))throw Error('Render failed '+button.textContent)
  console.log('RIG_AUDIT '+JSON.stringify({mode,route:button.textContent,
   controls:panel.querySelectorAll('button,input,select,textarea,summary').length,
   alerts:[...panel.querySelectorAll('[role=alert]')].map(v=>v.textContent?.slice(0,120)),
   unnamed:[...panel.querySelectorAll('button,input,select,textarea')].filter(el=>!(el.textContent?.trim()||el.closest('label')||el.getAttribute('aria-label')||el.getAttribute('title')||el.getAttribute('aria-labelledby'))).length,
   overflow:panel.scrollWidth>panel.clientWidth+2,
   vram:panel.textContent?.match(/([0-9.]+ GiB dedicated VRAM|Dedicated VRAM unavailable)/)?.[0]}))
 }
 ;(await findButton('Overview')).click()
 await findButton('Refresh hardware')
}
async function verify(){
  const root=createRoot(document.getElementById('root')!)
  root.render(<MemoryRouter><RigPage/></MemoryRouter>)
  if(Reflect.get(globalThis,'rigRestart')){
    await findButton('Revisit walkthrough')
    const advanced=await findButton('Advanced')
    for(let i=0;i<60&&advanced.getAttribute('aria-pressed')!=='true';i++)await pause()
    if(advanced.getAttribute('aria-pressed')!=='true')throw Error('Mode did not persist across restart')
    await findButton('Refresh hardware')
    if(!document.querySelector('.apx-rig-dashboard-card.is-wide'))throw Error('Card size did not persist')
    console.log('LAB_TEST_PASS restart')
    return
  }
  for(const mode of ['Simple','Advanced']){
    const control=await findButton(mode)
    if(control.getAttribute('aria-pressed')!=='true')control.click()
    await pause()
    await findButton('Refresh hardware')
    await new Promise(resolve=>setTimeout(resolve,550))
    if(mode==='Simple'){
      ;(await findButton('Next tip')).click()
      await pause()
      ;(await findButton('Skip walkthrough')).click()
      ;(await findButton('Revisit walkthrough')).click()
      ;(await findButton('Skip walkthrough')).click()
    }
    ;(await findButton('Settings')).click()
    await pause()
    const modal=document.querySelector('[role=dialog]')
    if(!modal?.contains(document.activeElement))throw Error('Settings did not receive focus')
    modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    await pause()
    if(document.querySelector('[role=dialog]'))throw Error('Settings did not close')
    console.log('RIG_VIEW_'+mode)
    await new Promise(resolve=>setTimeout(resolve,650))
    if(Reflect.get(globalThis,'rigAudit')){
      if(mode==='Advanced'){
        ;(await findButton('Edit dashboard')).click()
        ;(await findButton('Wide')).click()
        for(let i=0;i<25&&!document.querySelector('.apx-rig-dashboard-card.is-wide');i++)await pause()
        if(!document.querySelector('.apx-rig-dashboard-card.is-wide'))throw Error('Card size not applied')
        ;(await findButton('Done editing')).click()
      }
      await auditRoutes(mode)
    }
    const lab=await findButton('Optimization Lab')
    lab.click()
    await pause()
    if(control.getAttribute("aria-pressed")!=="true")throw Error("Mode not selected "+mode)
    await findButton('Record baseline')
    const competition=Array.from(document.querySelectorAll('summary')).find(x=>x.textContent==='Competitive benchmarking')
    if(!competition||competition.parentElement?.querySelectorAll('select option').length!==11)throw Error('Missing benchmark configurations')
    if(!document.querySelector('h1')?.textContent?.includes('My Rig')) throw Error('Missing My Rig heading')
    const duration=Array.from(document.querySelectorAll('select')).find(s=>s.parentElement?.textContent?.includes('Benchmark duration'))
    if(!duration || Array.from(duration.options).map(o=>o.value).join()!=='30,60,120,custom')throw Error('Incorrect durations')
    duration.value='custom'
    duration.dispatchEvent(new Event('change',{bubbles:true}))
    await pause()
    if(!document.body.innerText.includes('Custom seconds'))throw Error('Missing custom duration')
    // The isolated smoke window is hidden. Expose only this view to exercise its real subscription.
    Object.defineProperty(document,'hidden',{configurable:true,value:false})
    ;(await findButton('Resource Monitor')).click()
    await findButton('Restore resource defaults')
    if(!document.body.innerText.includes('APX tree CPU'))throw Error('Monitor readings missing')
    Reflect.deleteProperty(document,'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    ;(await findButton('Driver Intelligence')).click()
    await findButton('Refresh drivers')
    await findButton('Delete driver history')
    if(!document.body.innerText.includes('Installed drivers'))throw Error('Missing Driver Intelligence workspace')
    if(mode==='Advanced'&&!document.body.innerText.includes('Controlled comparisons'))throw Error('Missing driver history')
    ;(await findButton('Stability Lab')).click()
    await findButton('Check conditions')
    ;(await findButton('Select short check')).click()
    await pause()
    if(!document.body.innerText.includes('1 MiB in one isolated worker'))throw Error('Short check preset missing')
    ;(await findButton('Select baseline')).click()
    await pause()
    if(mode==='Advanced'){
      ;(await findButton('Check conditions')).click()
      for(let i=0;i<160&&!document.body.innerText.includes('Sensor compatibility');i++)await pause()
      const report=Array.from(document.querySelectorAll('summary')).find(el=>el.textContent?.includes('Sensor compatibility'))
      if(!report)throw Error('Missing sensor compatibility report')
      report.click()
      await pause()
      if(!report.parentElement?.hasAttribute('open')||!report.parentElement.textContent?.includes('Package temperature')||!report.parentElement.textContent.includes('Physical execution locked'))throw Error('Missing safety disclosures '+report.parentElement?.textContent?.slice(0,800))
      console.log('Sensor report',Array.from(report.parentElement!.querySelectorAll('tbody tr')).map(row=>[row.cells[0].firstChild?.textContent,row.cells[4].firstChild?.textContent].join(' ')).join(', '))
      ;(await findButton('Select baseline')).click()
      await pause()
    }
    if(!(await findButton('Start test')).disabled)throw Error('Missing preflight gate')
    ;(await findButton('Hardware Tuning')).click()
    const locked=await findButton('Apply unavailable')
    if(!locked.disabled)throw Error('Physical adjustment must be unavailable')
    ;(await findButton('Graphics')).click()
    await pause()
    if(!document.body.innerText.includes('Graphics clock'))throw Error('Missing hardware capabilities')
    ;(await findButton('Optimization Center')).click()
    await findButton('Open Optimization Lab')
    await findButton('Refresh capabilities')
    if(document.body.innerText.includes('Error invoking remote method'))throw Error('Center inspection failed')
    ;(await findButton('Game configuration')).click()
    await pause()
    if(!document.body.innerText.includes('Keep resolution'))throw Error('Center did not render')
    ;(await findButton('Adaptive Performance')).click()
    const observe=await findButton('Observe')
    if(observe.getAttribute('aria-pressed')!=='true')throw Error('Engine default is not Observe')
    ;(await findButton('Recommend')).click()
    for(let i=0;i<30&&(await findButton('Recommend')).getAttribute('aria-pressed')!=='true';i++)await pause()
    if((await findButton('Recommend')).getAttribute('aria-pressed')!=='true')throw Error('Mode update failed')
    ;(await findButton('Emergency disable')).click()
    ;(await findButton('Re-enable engine')).click()
    await findButton('Emergency disable')
    ;(await findButton('Observe')).click()
    await pause()
    ;(await findButton('Performance Receipts')).click()
    await findButton('Refresh history')
    await findButton('Delete receipt')
    await findButton('Readable report')
    if(!document.body.innerText.includes('Partial report'))throw Error('Missing partial receipt')
    if(mode==='Advanced'){
      for(const name of ['JSON','CSV','Readable report']){
        ;(await findButton(name)).click()
        await pause()
      }
      const confirm=window.confirm
      try{
        window.confirm=()=>true
        ;(await findButton('Delete receipt')).click()
        for(let i=0;i<40&&!document.body.innerText.includes('No matching receipts');i++)await pause()
        if(!document.body.innerText.includes('No matching receipts'))throw Error('Receipt removal failed')
      }finally{window.confirm=confirm}
      ;(await findButton('Frame Guard')).click()
      for(let i=0;i<40&&!document.body.innerText.includes('Silent monitoring');i++)await pause()
      if(!document.body.innerText.includes('Minimum severity'))throw Error('Guard preferences unavailable')
    }
    ;(await findButton('Overview')).click()
    await pause()
  }
  if(Reflect.get(globalThis,'rigAudit')){
    root.unmount()
    await new Promise(resolve=>setTimeout(resolve,1800))
    console.log('RIG_UNMOUNTED')
  }
  console.log('LAB_TEST_PASS simple advanced')
}
void verify().catch(e=>{console.log('LAB_TEST_FAIL '+String(e))})
