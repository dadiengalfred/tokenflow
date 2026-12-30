// Local read-only status example. Never print the session capability.
const origin='http://127.0.0.1:3064'
const headers={'x-tokenflow':'local'}
const init=await fetch(origin+'/api/session',{headers})
const cookie=init.headers.get('set-cookie')?.split(';')[0]
if(!cookie)throw Error('Local session unavailable')
export async function session(body){
 const r=await fetch(origin+'/api/session',{method:body?'POST':'GET',headers:{...headers,cookie,origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined})
 if(!r.ok)throw Error('HTTP '+r.status)
 return r.json()
}
console.log((await session()).status)
// Only after explicit local test funding authorization:
// await session({action:'start',mode:'qwen',prompt:'Write a lighthouse poem.',budget:'1.000'})
// await session({action:'stop'})
