import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
const url='http://127.0.0.1:3064/dashboard'
let server
async function restart(missing=false){
 if(server){const done=once(server,'exit');server.kill('SIGTERM');await done}
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3064'],{env:{...process.env,TF_NO_MODEL:missing?'1':'0',NEXT_TELEMETRY_DISABLED:'1'},stdio:'ignore'})
 for(let i=0;i<60;i++){await sleep(250);if(server.exitCode!==null)throw Error('port busy');if(await fetch(url).then(r=>r.ok).catch(()=>false))return}
 throw Error('not listening')
}
const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true})
try{
 await restart(true)
 const page=await browser.newPage({viewport:{width:1320,height:1100}})
 const ids=new Set()
 let last=''
 page.on('response',async r=>{if(r.url().endsWith('/api/session')&&r.ok())try{const v=await r.json();if(v.id)ids.add(v.id);if(last!==v.status){last=v.status;console.log(v.id,last,v.generated,v.n,v.units,v.ack)}}catch{}})
 const shot=name=>page.screenshot({path:'../evidence/'+name+'.png',fullPage:true})
 const wait=text=>page.getByText(text,{exact:true}).first().waitFor({timeout:240000})
 const btn=page.locator('button')
 await page.goto(url);await wait('Ready')
 await page.locator('input').fill('2');await btn.click();await page.getByText(/Use a short prompt/).waitFor();await shot('invalid')
 await page.locator('input').fill('1.000');await btn.click();await page.getByText(/Local model unavailable/).waitFor();await shot('missing')
 await restart();await page.reload();await wait('Ready')
 await btn.click();await wait('Funding');await sleep(3000);await restart();await page.reload();await wait('Funding')
 await page.waitForFunction(()=>Number(document.querySelectorAll('.tabular-nums')[1]?.textContent)>25,null,{timeout:240000})
 await btn.click();await shot('cancel');await wait('Confirmed')
 await page.reload();await wait('Confirmed');await shot('confirmed')
 await page.setViewportSize({width:390,height:840});await shot('mobile')
 assert.equal(ids.size,1)
 assert.equal(await page.locator('.receipt a').count(),3)
 console.log('restart, refresh, cancellation, validation, provider fault and verified receipt passed')
}finally{await browser.close();server?.kill('SIGTERM')}
