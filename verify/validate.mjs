import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {Keypair,Networks,TransactionBuilder,StrKey,xdr,Asset,scValToNative,Address,nativeToScVal} from '@stellar/stellar-sdk'
const read=n=>JSON.parse(readFileSync('evidence/'+n))
const hash=x=>createHash('sha256').update(x).digest()
const hex=x=>hash(x).toString('hex')
const J=JSON.stringify
const raw=x=>Buffer.from(x,'base64')
const {runs,excludedUploads,originalWasmSHA256}=read('manifest.json')
assert.equal(runs.length,3);assert.deepEqual(excludedUploads,['4062e035731f63b2e1420898b4c97462fe124fceb1b01ac9d7a78e1e43456862', '90487e1c9127ef073bfdc4b44e91df763867e9210c6869eb038a9e47482a181a', '4efdb0180260a98b8c75c754cd6aa69b825afd485338cb2fa26ad8c2fc073878']);assert.equal(originalWasmSHA256,'378bd865ccc9c413bb3402c8ad2452220eb1afd7d723834a63da6f9f209da594')
for(const run of runs){
 const r=read(run.file), t=r.terms,rows=read(run.file.replace('.json','.proof.json'))
 assert.equal(r.network.passphrase,Networks.TESTNET)
 assert.equal(t.token,Asset.native().contractId(Networks.TESTNET))
 assert.equal(t.channel,run.channel)
 assert.deepEqual(run.transactions,r.transactions)
 assert.equal(r.wasm,originalWasmSHA256)
 assert.equal(r.transactions[0].id,excludedUploads[runs.indexOf(run)])
 assert.equal(rows.length,run.generated)
 assert.equal(run.payout,r.payout);assert.equal(run.refund,r.refund)
 let transfers=[],opened=false,fees=0n
 for(const {id,ledger,fee} of r.transactions.slice(1)){
  assert(/^[0-9a-f]{64}$/.test(id))
  const a=read('rpc/'+id+'.json')
  assert.equal(a.status,'SUCCESS');assert.equal(a.ledger,ledger)
  const tx=TransactionBuilder.fromXDR(a.envelopeXdr,Networks.TESTNET)
  if(id===r.transactions[1].id)assert(raw(a.envelopeXdr).includes(Buffer.from(originalWasmSHA256,'hex')))
  assert.equal(Buffer.from(tx.hash()).toString('hex'),id)
  assert([r.from,t.recipient].includes(tx.source))
  assert(Keypair.fromPublicKey(tx.source).verify(tx.hash(),tx.signatures[0].signature.toBytes()))
  const result=xdr.TransactionResult.fromXdr(raw(a.resultXdr))
  assert.equal(result.result.type,'txSuccess')
  assert.equal(String(result.feeCharged),fee);fees+=BigInt(fee)
  for(const encoded of a.events.contractEventsXdr.flat()){
   const e=xdr.ContractEvent.fromXdr(raw(encoded))
   if(!e.contractId)continue
   const emitter=StrKey.encodeContract(e.contractId.toBytes()),body=e.body.v0
   const [name,from,to]=body.topics.map(v=>scValToNative(v)),data=scValToNative(body.data)
   if(emitter===t.channel&&name==='open'){
    assert.equal(data.from,r.from);assert.equal(data.to,t.recipient);assert.equal(data.token,t.token)
    assert.equal(data.amount,10000000n);assert.equal(StrKey.encodeEd25519PublicKey(data.commitment_key),t.signer);opened=true
   }
   if(emitter===t.token&&name==='transfer')transfers.push([from,to,String(data)])
  }
 }
 assert(opened)
 const key=Keypair.fromPublicKey(t.signer)
 let total=0n,count=0
 for(const [i,{batch:b,binding,payload}] of rows.entries()){
  assert.deepEqual(b.terms,t);assert.equal(b.index,i+1);assert.equal(b.digest,hex(b.text))
  assert.equal(String(total),b.previous)
  assert(b.units>0&&b.units<=25)
  if(b.output){assert.equal(b.output.ids.length,b.units);assert.equal(b.output.text,b.text)}
  else assert.equal(Array.from(b.text).length,b.units)
  if(!binding){assert.equal(i,rows.length-1);break}
  total+=BigInt(b.units)*10000n;count++
  assert(total<=BigInt(t.limit)*10000n&&total<=10000000n)
  assert.equal(b.amount,String(total));assert.equal(payload.amount,b.amount)
  const msg=['TokenFlow/3:stellar:testnet:25:10000',t,i+1,b.digest,b.output?[hex(J(b.output.ids)),b.output.eof]:'fixture-unicode-v1',b.units,b.previous,b.amount,b.challenge]
  assert(key.verify(Buffer.from(J(msg)),Buffer.from(binding,'hex')))
  const fields={amount:nativeToScVal(total,{type:'i128'}),channel:new Address(t.channel).toScVal(),domain:xdr.ScVal.scvSymbol('chancmmt'),network:xdr.ScVal.scvBytes(hash(Networks.TESTNET))}
  const bytes=xdr.ScVal.scvMap(Object.entries(fields).map(([k,val])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val}))).toXdr()
  assert(key.verify(bytes,Buffer.from(payload.signature,'hex')))
 }
 const refund=10000000n-total
 assert.equal(count,run.accepted);assert.equal(String(total),r.payout);assert.equal(String(refund),r.refund)
 assert.equal(r.final.balance,'0')
 assert.equal(BigInt(r.after.buyer)-BigInt(r.funded.buyer)+BigInt(r.buyerFees),refund)
 assert.equal(BigInt(r.after.merchant)-BigInt(r.funded.merchant)+BigInt(r.merchantFees),total)
 assert.deepEqual(transfers,[[r.from,t.channel,'10000000'],[t.channel,t.recipient,String(total)],[t.channel,r.from,String(refund)]])
 assert.equal(fees-BigInt(r.transactions[1].fee),BigInt(r.buyerFees)+BigInt(r.merchantFees))
 console.log('PASS',r.mode,count,'ACKs; stroops paid/refunded',total,refund,'verified receipt fees',fees,'reported upload fee excluded',r.transactions[0].fee)
}
