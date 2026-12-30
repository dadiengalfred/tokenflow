import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  statSync,
} from 'node:fs'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
process.umask(0o077)
const id = process.argv[2]
assert(/^[0-9a-f-]{36}$/.test(id))
const dir = '.private/' + id
const owner = new DatabaseSync(dir + '/supervisor.sqlite')
owner.exec('BEGIN EXCLUSIVE')
const file = dir + '/view'
const s = JSON.parse(readFileSync(file, 'utf8'))
let flushTimer: ReturnType<typeof setTimeout> | undefined
let lastFlush = 0
function save(immediate = true) {
  const now = Date.now()
  if (!immediate && now - lastFlush < 50) {
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        flushTimer = undefined
        save(true)
      }, 50 - (now - lastFlush))
    }
    return
  }
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = undefined
  }
  lastFlush = now
  s.updated = now
  writeFileSync(file + '.tmp', JSON.stringify(s), { flush: true })
  renameSync(file + '.tmp', file)
}
import { money } from './web/lib/protocol.ts'
delete s.offer
s.running = true
save()
const worker = spawn(process.execPath, ['live.ts', s.mode, id], {
  env: {
    ...process.env,
    TF_LOCAL: '1',
    TF_BROWSER_ACK: '1',
    TF_LIMIT: String(s.limit),
    TF_PROMPT: s.prompt,
    TF_PROVIDER: String(s.provider || 'auto'),
  },
  stdio: ['ignore', 'pipe', 'ignore'],
})
const timer = setInterval(() => {
  if (Date.now() - statSync(dir + '/heartbeat').mtimeMs > 20000)
    writeFileSync(dir + '/cancel', '')
  if (existsSync(dir + '/cancel') && !s.settling) {
    s.cancel = true
    s.status = 'Stopped'
  }
  save()
}, 500)
createInterface({ input: worker.stdout! }).on('line', (line) => {
  let frameOnly = false
  if (line.startsWith('upload ')) s.status = 'Uploading contract'
  if (line.startsWith('open ')) s.status = 'Opening channel'
  if (line.startsWith('channel ')) {
    s.status = 'Generating'
    s.channel = line.slice(8)
  }
  if (line.startsWith('MODEL ')) s.model = line.slice(6)
  if (line.startsWith('generation stopped')) s.failed = true
  if (line.startsWith('GENERATED ')) s.generated = Number(line.slice(10))
  if (line.startsWith('FRAME ')) {
    const f = JSON.parse(line.slice(6))
    if (f.n > s.n) {
      s.text += f.text
      s.n = f.n
    }
    s.generated = Math.max(s.generated, s.n)
    if (s.status === 'Receiving') frameOnly = true
    s.status = 'Receiving'
  }
  if (line === 'AWAITING') s.status = 'Awaiting ACK'
  if (line.startsWith('OFFER ')) s.offer=JSON.parse(line.slice(6))
  if (line.startsWith('SIGNED ')) s.signed = money(line.slice(7))
  if (line.startsWith('ACK ')) {
    delete s.offer
    s.ack = money(line.slice(4))
    s.units = Number(line.slice(4)) / 10000
    s.status = 'Generating'
  }
  if (line.includes('PROVIDER_ERROR')) s.failed = true
  if (
    line.startsWith('highest accepted') ||
    /^(close|refund|settle|close_start) /.test(line)
  ) {
    delete s.offer
    s.settling = true
    s.status = 'Settling'
  }
  if (line.includes('REFUND_PENDING')) s.status = 'Refund pending'
  save(!frameOnly)
})
worker.on('close', (code) => {
  clearInterval(timer)
  delete s.offer
  s.running = false
  if (code === 0 && existsSync(dir + '/receipt.json')) {
    const r = JSON.parse(readFileSync(dir + '/receipt.json', 'utf8'))
    s.receipt = {
      payout: money(r.payout),
      refund: money(r.refund),
      fees: money(
        r.transactions.reduce((a: bigint, t: any) => a + BigInt(t.fee), 0n),
      ),
      tx: r.transactions,
    }
    s.status = s.failed ? 'Provider stopped · confirmed' : 'Confirmed'
  } else if (s.status !== 'Refund pending') s.status = 'Unknown'
  save()
})
