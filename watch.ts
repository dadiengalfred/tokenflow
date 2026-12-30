import {DatabaseSync} from 'node:sqlite'
import {Contract,TransactionBuilder,Networks,nativeToScVal} from '@stellar/stellar-sdk'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {meter} from './meter.ts'
import {server,inspect} from './check.ts'
import {submit} from './journal.ts'
import {unlock,keyPath} from './keys.ts'
import {amountVal} from './rail.ts'
import {getInstanceStorageEntry} from './vendor/dist/shared/getInstanceStorageValue.js'
process.umask(0o077)
const id=process.argv[2]
assert(/^[0-9a-f-]{36}$/.test(id))
const dir='.private/'+id
const owner=new DatabaseSync(dir+'/watch-owner.sqlite')
owner.exec('BEGIN EXCLUSIVE')
const db=new DatabaseSync(dir+'/run.sqlite')
db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000')
const get=(k:string)=>db.prepare('SELECT v FROM journal WHERE k=?').get(k)?.v as string|undefined
const put=(k:string,v:string)=>db.prepare('INSERT INTO journal VALUES(?,?)').run(k,v)
assert.equal(get('mode'),'watch')
const t=JSON.parse(get('offline')!)
const m=meter(dir+'/gateway.sqlite',t),best=m.latest()!
const signer=unlock('merchant',keyPath(dir,'merchant'))
assert.equal(t.recipient,signer.publicKey())
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET)
const state=await inspect(t.channel)
assert(state.to===t.recipient&&state.token===t.token&&state.refundWaitingPeriod===16)
console.log('WATCH READY',id,best.amount)
let cursor=Number(get('watch-cursor')??0)
for(;;){
 const entry=await getInstanceStorageEntry(server,t.channel,15000,'CloseEffectiveAtLedger')
 assert(entry.instanceFound&&entry.latestLedger>=cursor)
 cursor=entry.latestLedger
 db.prepare("INSERT OR REPLACE INTO journal VALUES('watch-cursor',?)").run(String(cursor))
 if(!entry.value){await sleep(1500);continue}
 const due=Number((await inspect(t.channel)).closeEffectiveAtLedger)
 console.log('observed',cursor,'deadline',due)
 assert(get('intent')==='close_start'&&!get('close'))
 const result=await submit({get,put},'settle',async()=>{
  assert((await server.getLatestLedger()).sequence<due)
  const op=new Contract(t.channel).call('settle',amountVal(best.amount),nativeToScVal(best.signature))
  const tx=await server.prepareTransaction(new TransactionBuilder(await server.getAccount(t.recipient),{fee:'1000',networkPassphrase:Networks.TESTNET}).addOperation(op).setTimeout(45).build())
  assert(BigInt(tx.fee)<10000000n)
  tx.sign(signer);return tx
 })
 assert(result.ledger<due)
 console.log('SETTLED BEFORE DEADLINE',result.ledger,due)
 break
}
