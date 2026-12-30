import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {mkdirSync,existsSync,writeFileSync,readFileSync,lstatSync} from 'node:fs'
import assert from 'node:assert/strict'
import {Keypair} from '@stellar/stellar-sdk'
export function keyPath(dir:string,role:string){
 const store=dir+(role==='merchant'?'/merchant':'/buyer')
 mkdirSync(store,{recursive:true,mode:0o700})
 assert(lstatSync(store).isDirectory())
 return store+'/'+role+'.key'
}
function wrapping(role:string,create=false){
 const file='.private/'+(role==='merchant'?'merchant':'buyer')+'.wrap'
 if(create&&!existsSync(file))writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600,flush:true})
 const s=lstatSync(file);assert(s.isFile()&&!(s.mode&0o077)&&s.uid===process.getuid!())
 return readFileSync(file)
}
export function seal(role:string,pair:Keypair){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',wrapping(role,true),iv)
 cipher.setAAD(Buffer.from(role))
 return Buffer.concat([iv,cipher.update(pair.secret()),cipher.final(),cipher.getAuthTag()])
}
export function unlock(role:string,path:string){
 const b=readFileSync(path),cipher=createDecipheriv('aes-256-gcm',wrapping(role),b.subarray(0,12))
 cipher.setAAD(Buffer.from(role));cipher.setAuthTag(b.subarray(-16))
 return Keypair.fromSecret(Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]).toString())
}
