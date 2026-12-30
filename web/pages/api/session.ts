import { provider } from '../../lib/provider'
import { money, unitPrice, deposit, promptBytes } from '../../lib/protocol'
import type { NextApiRequest, NextApiResponse } from 'next'
import { spawn } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  readdirSync,
  statSync,
} from 'node:fs'
import path from 'node:path'
export const config = { api: { bodyParser: { sizeLimit: '2kb' } } }
const root = path.resolve(process.cwd(), '..'),
  base = root + '/.private/'
const routes = base + 'routes/'
let routesReady = false
function ensureRoutes() {
  if (!routesReady) {
    mkdirSync(routes, { recursive: true, mode: 0o700 })
    routesReady = true
  }
}
function write(p: string, data = '') {
  writeFileSync(p, data, { mode: 0o600, flush: true })
}
function read(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error()
  const s = JSON.parse(readFileSync(base + id + '/view', 'utf8'))
  if (s.running && Date.now() - s.updated > 30000) {
    s.running = false
    s.status = 'Unknown'
  }
  return s
}
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader('Cache-Control', 'no-store')
  const host = '127.0.0.1:3064'
  if (
    req.headers.host !== host ||
    req.headers['x-tokenflow'] !== 'local' ||
    !['GET', 'POST'].includes(req.method!) ||
    (req.method === 'POST' && req.headers.origin !== 'http://' + host)
  )
    return res.status(403).end()
  ensureRoutes()
  let key = req.cookies.tf4
  if (!key) {
    if (req.method !== 'GET') return res.status(403).end()
    key = randomUUID()
    res.setHeader(
      'Set-Cookie',
      'tf4=' + key + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400',
    )
  }
  const file = routes + createHash('sha256').update(key).digest('hex')
  const current = () =>
    existsSync(file) ? read(readFileSync(file, 'utf8')) : { status: 'Ready' }
  let s = current()
  if (req.method === 'POST') {
    const { action, prompt, mode, budget } = req.body
    if (action === 'stop' && s.running) {
      write(base + s.id + '/cancel')
      s.cancel = true
    } else {
      if (action === 'start' && (!s.id || s.receipt)) {
        if (
          mode !== 'qwen' ||
          typeof prompt !== 'string' ||
          !prompt.trim() ||
          prompt.includes('<|') ||
          Buffer.byteLength(prompt) > promptBytes ||
          typeof budget !== 'string' ||
          !/^(1(\.0{1,3})?|0\.\d{1,3})$/.test(budget) ||
          Number(budget) <= 0
        )
          return res.status(400).end()
        if (!(await provider(true)).ready) return res.status(503).end()
        if (current().id !== s.id) return res.status(409).end()
        s = {
          id: randomUUID(),
          mode,
          budget,
          prompt,
          limit: Math.round(Number(budget) * Number(deposit / unitPrice)),
          generated: 0,
          n: 0,
          units: 0,
          text: '',
          ack: money(0n),
          signed: money(0n),
        }
      } else if (action !== 'resume' || s.running || s.receipt || !s.id)
        return res.status(409).end()
      const files = readdirSync(routes)
      if (
        files.length >= 100 ||
        files.some((f) => read(readFileSync(routes + f, 'utf8')).running) ||
        (existsSync(base + 'last') &&
          Date.now() - statSync(base + 'last').mtimeMs < 5000)
      )
        return res.status(409).end()
      write(base + 'last')
      mkdirSync(base + s.id, { recursive: true, mode: 0o700 })
      s.status = action === 'resume' ? 'Settling' : 'Funding'
      s.running = true
      s.updated = Date.now()
      write(base + s.id + '/view', JSON.stringify(s))
      write(base + s.id + '/heartbeat')
      write(file + '.tmp', s.id)
      renameSync(file + '.tmp', file)
      spawn(process.execPath, ['supervisor.ts', s.id], {
        cwd: root,
        detached: true,
        stdio: 'ignore',
      }).unref()
    }
  }
  if (s.running) write(base + s.id + '/heartbeat')
  const explorer = 'https://stellar.expert/explorer/testnet/'
  res.json({
    ...s,
    unacknowledged: s.id ? s.n - s.units : null,
    channelUrl: s.channel ? explorer + 'contract/' + s.channel : null,
    receipt: s.receipt
      ? {
          ...s.receipt,
          tx: s.receipt.tx.map((t: any) => ({
            ...t,
            url: explorer + 'tx/' + t.id,
          })),
        }
      : null,
  })
}
