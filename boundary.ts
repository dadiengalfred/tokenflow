import {fork} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
export async function verifier(){
 const child=fork('./verifier.ts',[],{env:{},execArgv:['--permission',...['verifier.ts','model.ts','web/lib/protocol.ts','web/lib/package.json','meter.ts','rail.ts','vendor','node_modules','package.json'].map(x=>'--allow-fs-read='+resolve(x))]})
 async function read(){
 const [msg]=await once(child,'message',{signal:AbortSignal.timeout(90000)})
 return msg
 }
 assert((await read()).restricted)
 let chain=Promise.resolve()
 const ask=(payload:object)=>{
 const result=chain.then(async()=>{const answer=read();child.send(payload);return await answer})
 chain=result.then(()=>{},()=>{})
 return result
 }
 assert.deepEqual(await ask({op:'read',path:'.private/buyer.wrap'}),{valid:false})
 console.log('Verifier restricted, secret API probe rejected',child.pid)
 return {ask,close:()=>{if(child.connected)child.disconnect()}}
}
