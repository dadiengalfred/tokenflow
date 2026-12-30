import {verify} from './meter.ts'
import {existsSync} from 'node:fs'
process.on('message',(m:any)=>{
 try{
 if(m.op!=='verify')throw Error()
 verify(m.terms,m.batch,m.ack)
 process.send!({valid:true})
 }catch{process.send!({valid:false})}
})
process.send!({restricted:!process.permission.has('fs.read','.private/buyer.wrap')&&!process.permission.has('fs.read','.private')})
