import {approve,acknowledged} from '../../lib/delivery'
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
  unlinkSync,
} from 'node:fs'
import path from 'node:path'

export const config = { api: { bodyParser: { sizeLimit: '2kb' } } }

const root = path.resolve(process.cwd(), '..')
const base = root + '/.private/'
const routes = base + 'routes/'
const UUID_RE = /^[a-f0-9-]{36}$/
const EXPLORER = 'https://stellar.expert/explorer/testnet/'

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
  if (!UUID_RE.test(id)) throw Error('invalid session id')
  const s = JSON.parse(readFileSync(base + id + '/view', 'utf8'))
  if (s.running && Date.now() - s.updated > 30000) {
    s.running = false
    s.status = 'Unknown'
  }
  return s
}

function tryRead(id: string) {
  try {
    return read(id)
  } catch {
    return null
  }
}

function readHistoryIds(histFile: string, currentId?: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (id: unknown) => {
    if (typeof id === 'string' && UUID_RE.test(id) && !seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  if (currentId) add(currentId)
  if (existsSync(histFile)) {
    try {
      const parsed = JSON.parse(readFileSync(histFile, 'utf8'))
      if (Array.isArray(parsed)) parsed.forEach(add)
    } catch {}
  }
  return out.slice(0, 30)
}

function saveHistoryIds(histFile: string, ids: string[]) {
  write(histFile + '.tmp', JSON.stringify(ids.slice(0, 30)))
  renameSync(histFile + '.tmp', histFile)
}

function summarize(s: any) {
  return {
    id: s.id,
    prompt: typeof s.prompt === 'string' ? s.prompt : '',
    budget: s.budget,
    status: s.status || 'Unknown',
    running: Boolean(s.running),
    units: s.units ?? 0,
    generated: s.generated ?? 0,
    ack: s.ack ?? money(0n),
    payout: s.receipt?.payout ?? null,
    refund: s.receipt?.refund ?? null,
    updated: s.updated ?? 0,
    hasReceipt: Boolean(s.receipt),
  }
}

function listActiveRouteFiles() {
  return readdirSync(routes).filter((f) => /^[a-f0-9]{64}$/.test(f))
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

  const hash = createHash('sha256').update(key).digest('hex')
  const file = routes + hash
  const histFile = routes + hash + '.history'

  const current = () => {
    if (!existsSync(file)) return { status: 'Ready' }
    const id = readFileSync(file, 'utf8').trim()
    return id ? (tryRead(id) ?? { status: 'Ready' }) : { status: 'Ready' }
  }

  let s = current()
  let historyIds = readHistoryIds(histFile, s.id)
  if (s.id && (!existsSync(histFile) || !readHistoryIds(histFile).includes(s.id))) {
    saveHistoryIds(histFile, historyIds)
  }

  if (req.method === 'POST') {
    const { action, prompt, mode, budget, sessionId, preferredProvider } = req.body ?? {}

    if(action==='ack'){
      if(!s.running || s.settling || sessionId!==s.id || s.n!==s.offer?.units ||
         !approve(base+s.id,s.offer,req.body.ticket,req.body.units))return res.status(409).end()
      return res.status(204).end()
    }
    if (action === 'stop' && s.running) {
      if(sessionId!==s.id)return res.status(409).end()
      // If the rendered ACK is still in flight, carry that same ticket
      // through cancellation. Never approve an unseen or later offer.
      const delivery=req.body.delivery
      if(delivery && s.offer && s.n===s.offer.units && !s.settling)
        approve(base+s.id,s.offer,delivery.ticket,delivery.units)
      write(base + s.id + '/cancel')
      s.cancel = true
    } else if (action === 'new') {
      if (s.running || (s.id && !s.receipt)) return res.status(409).end()
      if (existsSync(file)) {
        try {
          unlinkSync(file)
        } catch {}
      }
      s = { status: 'Ready' }
    } else if (action === 'select') {
      if (s.running || (s.id && !s.receipt)) return res.status(409).end()
      if (typeof sessionId !== 'string' || !historyIds.includes(sessionId))
        return res.status(404).end()
      const target = tryRead(sessionId)
      if (!target) return res.status(404).end()
      write(file + '.tmp', sessionId)
      renameSync(file + '.tmp', file)
      s = target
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
        const chosen = preferredProvider ?? 'auto'
        if (!['auto', 'nvidia', 'qwen'].includes(chosen))
          return res.status(400).end()
        const pInfo = await provider(true)
        if (!pInfo.ready) return res.status(503).end()
        if (
          chosen !== 'auto' &&
          !pInfo.models.some((m) => m.id === chosen && m.available)
        )
          return res.status(503).end()
        if (current().id !== s.id) return res.status(409).end()
        s = {
          id: randomUUID(),
          mode,
          provider: chosen,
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

      const files = listActiveRouteFiles()
      if (
        files.length >= 100 ||
        files.some((f) => {
          const id = readFileSync(routes + f, 'utf8').trim()
          return id ? Boolean(tryRead(id)?.running) : false
        }) ||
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

      historyIds = [s.id, ...historyIds.filter((x) => x !== s.id)].slice(0, 30)
      saveHistoryIds(histFile, historyIds)

      spawn(process.execPath, ['supervisor.ts', s.id], {
        cwd: root,
        detached: true,
        stdio: 'ignore',
      }).unref()
    }
  }

  if (s.running) write(base + s.id + '/heartbeat')

  if(s.id && existsSync(base+s.id+'/cancel'))s.cancel=true
  if(s.offer && acknowledged(base+s.id,s.offer))s.displayedAck=s.offer.units
  const history = historyIds
    .map((id) => (id === s.id ? s : tryRead(id)))
    .filter((item): item is any => Boolean(item && item.id))
    .map(summarize)

  res.json({
    ...s,
    unacknowledged: s.id ? s.n - s.units : null,
    channelUrl: s.channel ? EXPLORER + 'contract/' + s.channel : null,
    receipt: s.receipt
      ? {
          ...s.receipt,
          tx: s.receipt.tx.map((t: any) => ({
            ...t,
            url: EXPLORER + 'tx/' + t.id,
          })),
        }
      : null,
    history,
  })
}
