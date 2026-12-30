import {generate,defaultPrompt,reconstruct,preflight} from './model.ts'
import assert from 'node:assert/strict'
await preflight()
const ctl=new AbortController()
const short=await generate(defaultPrompt,[],7,ctl.signal)
assert.equal(short.ids.length,7)
await assert.rejects(reconstruct([1,...short.ids.slice(1)],short.text))
await assert.rejects(reconstruct(short.ids,short.text+'!'))
const eof=await generate('Reply with just the word Blue.',[],25,ctl.signal)
assert(eof.eof&&eof.ids.length<25)
console.log({short,eof})
console.log('cap, raw ID forgery, altered text and short EOS passed')
