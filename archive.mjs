import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=name=>JSON.parse(readFileSync('evidence/'+name))
mkdirSync('evidence/rpc',{recursive:true})
for(const run of read('manifest.json').runs)for(const {id} of run.transactions){
 const r=await fetch('https://soroban-testnet.stellar.org',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:{hash:id}})})
 const {result}=await r.json()
 assert.equal(result.status,'SUCCESS');assert.equal(result.txHash,id)
 writeFileSync('evidence/rpc/'+id+'.json',JSON.stringify(result,null,2)+'\n')
 console.log(result.ledger,id)
}
