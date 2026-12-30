// Authorization for a single already-validated offer, scoped to this session.
// The browser never supplies a price or a voucher.
import {existsSync, readFileSync, writeFileSync, renameSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

export type Offer = {ticket:string; units:number}
const valid = /^[0-9a-f-]{36}$/
export function acknowledged(dir:string,offer:Offer) {
  const file=dir+'/approval'
  if(!existsSync(file))return false
  const saved=JSON.parse(readFileSync(file,'utf8'))
  return saved.ticket===offer.ticket && saved.units===offer.units
}
export function approve(dir:string,offer:Offer|undefined,ticket:unknown,units:unknown){
  if(!offer || !valid.test(offer.ticket) || ticket!==offer.ticket || units!==offer.units ||
    !Number.isSafeInteger(units) || offer.units<=0 || existsSync(dir+'/cancel'))return false
  if(acknowledged(dir,offer))return true
  const tmp=dir+'/'+randomUUID()+'.tmp'
  writeFileSync(tmp,JSON.stringify(offer),{mode:0o600,flush:true})
  renameSync(tmp,dir+'/approval')
  return true
}
export async function awaitDisplay(dir:string,units:number,announce:(offer:Offer)=>void,timeout=20000){
  if(existsSync(dir+'/cancel'))return false
  const offer={ticket:randomUUID(),units}
  announce(offer)
  const until=Date.now()+timeout
  while(Date.now()<until){
    if(acknowledged(dir,offer))return true
    if(existsSync(dir+'/cancel'))return false
    await sleep(20)
  }
  return false
}
