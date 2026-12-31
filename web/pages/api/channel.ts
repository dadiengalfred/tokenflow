import type { NextApiRequest, NextApiResponse } from 'next'
import {
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  hash,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk'
import { deposit, unitPrice, maxBatch, money } from '../../lib/protocol'

export const config = {
  api: { bodyParser: { sizeLimit: '16kb' } },
  maxDuration: 60,
}

const RPC_URL = 'https://soroban-testnet.stellar.org'
const EXPLORER = 'https://stellar.expert/explorer/testnet/'
const PASSPHRASE = Networks.TESTNET
const NATIVE_TOKEN = Asset.native().contractId(PASSPHRASE)
const WAIT_LEDGERS = 6
const PINNED_WASMS = [
  '9d8afc5e2764848498f7d0b4c944ff208f79561e7a37aa0adcaa25365791c4a9',
  '378bd865ccc9c413bb3402c8ad2452220eb1afd7d723834a63da6f9f209da594',
]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function amountVal(n: bigint) {
  return nativeToScVal(n, { type: 'i128' })
}

function commitment(channel: string, amount: bigint) {
  const fields = {
    amount: amountVal(amount),
    channel: new Address(channel).toScVal(),
    domain: xdr.ScVal.scvSymbol('chancmmt'),
    network: xdr.ScVal.scvBytes(hash(Buffer.from(PASSPHRASE))),
  }
  return Buffer.from(
    xdr.ScVal.scvMap(
      Object.entries(fields).map(
        ([k, v]) =>
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v }),
      ),
    ).toXdr(),
  )
}

function checkOrigin(req: NextApiRequest): boolean {
  const host = String(req.headers.host || '')
  if (host === '127.0.0.1:3064') return false
  const validVercelHost =
    Boolean(process.env.VERCEL) &&
    /^tokenflow(?:-[a-z0-9-]+)?\.vercel\.app$/.test(host)
  const expectedOrigin = process.env.VERCEL
    ? validVercelHost
      ? 'https://' + host
      : 'https://tokenflow-delta.vercel.app'
    : 'http://127.0.0.1:' + req.socket.localPort
  if (!process.env.VERCEL && !host.startsWith('127.0.0.1:')) return false
  return (
    req.headers.origin === expectedOrigin &&
    req.headers['x-tokenflow'] === 'channel' &&
    req.headers['content-type']?.split(';')[0] === 'application/json'
  )
}

function parseKeypair(secret: unknown): Keypair | null {
  if (typeof secret !== 'string' || !/^S[A-Z2-7]{55}$/.test(secret)) return null
  try {
    return Keypair.fromSecret(secret)
  } catch {
    return null
  }
}

async function ensureFunded(server: rpc.Server, kp: Keypair) {
  try {
    const acc = await server.getAccount(kp.publicKey())
    const entry = await server.getLedgerEntries(
      xdr.LedgerKey.account(
        new xdr.LedgerKeyAccount({ accountId: kp.xdrPublicKey() }),
      ),
    )
    if (entry.entries.length > 0 && acc) {
      const acct = xdr.expectUnionVariant(entry.entries[0].val, 'account').account
      const bal = BigInt(acct.balance.toString())
      if (bal >= 30_000_000n) return // >= 3 XLM available
    }
  } catch {}

  const r = await fetch(
    'https://friendbot.stellar.org/?addr=' + encodeURIComponent(kp.publicKey()),
    { signal: AbortSignal.timeout(25000) },
  )
  if (!r.ok && r.status !== 400) throw new Error('Friendbot funding failed (' + r.status + ')')

  for (let i = 0; i < 8; i++) {
    try {
      await server.getAccount(kp.publicKey())
      return
    } catch {
      await sleep(900)
    }
  }
  throw new Error('Funded account not visible on Testnet RPC yet')
}

async function submitSoroban(
  server: rpc.Server,
  signer: Keypair,
  op: xdr.Operation,
): Promise<{
  id: string
  ledger: number
  fee: string
  retval: xdr.ScVal | undefined
}> {
  const account = await server.getAccount(signer.publicKey())
  const built = new TransactionBuilder(account, {
    fee: '1000',
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(60)
    .build()

  const prepared = await server.prepareTransaction(built)
  if (BigInt(prepared.fee) > 50_000_000n) {
    throw new Error('Soroban fee exceeded safety ceiling')
  }
  prepared.sign(signer)

  const sent = await server.sendTransaction(prepared)
  if (sent.status === 'ERROR') {
    throw new Error('Stellar RPC rejected transaction')
  }

  for (let i = 0; i < 25; i++) {
    const res = await server.getTransaction(sent.hash)
    if (res.status === 'SUCCESS') {
      const feeCharged = res.resultXdr.feeCharged.toString()
      return {
        id: sent.hash,
        ledger: res.ledger,
        fee: feeCharged,
        retval: res.returnValue,
      }
    }
    if (res.status === 'FAILED') {
      throw new Error('Soroban transaction failed on-chain')
    }
    await sleep(1200)
  }
  throw new Error('Timed out waiting for Stellar Testnet confirmation')
}

async function resolveWasmHash(server: rpc.Server): Promise<Buffer> {
  for (const hex of PINNED_WASMS) {
    const buf = Buffer.from(hex, 'hex')
    const key = xdr.LedgerKey.contractCode(
      new xdr.LedgerKeyContractCode({ hash: buf }),
    )
    const res = await server.getLedgerEntries(key)
    if (res.entries.length > 0) return buf
  }
  throw new Error('Pinned one-way-channel WASM not found on Stellar Testnet')
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'POST') return void res.status(405).end()
  if (!checkOrigin(req)) return void res.status(403).end()

  const body = req.body ?? {}
  const action = body.action

  try {
    // Action: ack (pure Ed25519 Soroban ScVal::Map voucher — zero RPC latency!)
    if (action === 'ack') {
      const channel = String(body.channel || '')
      const commitKey = parseKeypair(body.commitSecret)
      const prev = BigInt(String(body.previousStroops ?? '0'))
      const units = Number(body.units)
      const limit = Number(body.limit ?? 1000)

      if (
        !/^C[A-Z2-7]{55}$/.test(channel) ||
        !commitKey ||
        !Number.isSafeInteger(units) ||
        units < 1 ||
        units > maxBatch ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 1000 ||
        prev < 0n
      ) {
        return void res.status(400).json({ error: 'Invalid voucher parameters' })
      }

      const maxStroops = BigInt(limit) * unitPrice
      const next = prev + BigInt(units) * unitPrice
      if (next > maxStroops || next > deposit) {
        return void res.status(400).json({ error: 'Voucher exceeds channel cap' })
      }

      const msg = commitment(channel, next)
      const sig = Buffer.from(commitKey.sign(msg))
      if (!commitKey.verify(msg, sig)) {
        return void res.status(500).json({ error: 'Ed25519 verification failed' })
      }

      return void res.json({
        amount: String(next),
        amountXlm: money(next),
        signature: sig.toString('hex'),
      })
    }

    const server = new rpc.Server(RPC_URL)

    // Action: fund (create/verify ephemeral Testnet buyer + merchant accounts via Friendbot)
    if (action === 'fund') {
      const buyer = parseKeypair(body.buyerSecret) ?? Keypair.random()
      const merchant = parseKeypair(body.merchantSecret) ?? Keypair.random()
      await Promise.all([
        ensureFunded(server, buyer),
        ensureFunded(server, merchant),
      ])
      return void res.json({
        buyerSecret: buyer.secret(),
        buyerPublic: buyer.publicKey(),
        merchantSecret: merchant.secret(),
        merchantPublic: merchant.publicKey(),
      })
    }

    // Action: open (deploy fresh Soroban one-way-channel on Stellar Testnet)
    if (action === 'open') {
      const buyer = parseKeypair(body.buyerSecret)
      const merchant = parseKeypair(body.merchantSecret)
      const budget = String(body.budget || '1.000')
      if (
        !buyer ||
        !merchant ||
        !/^(1(\.0{1,3})?|0\.\d{1,3})$/.test(budget) ||
        Number(budget) <= 0
      ) {
        return void res.status(400).json({ error: 'Invalid channel open request' })
      }

      const limit = Math.round(Number(budget) * Number(deposit / unitPrice))
      const commitKey = Keypair.random()
      const wasmHash = await resolveWasmHash(server)

      const op = Operation.createCustomContract({
        address: new Address(buyer.publicKey()),
        wasmHash,
        constructorArgs: [
          new Address(NATIVE_TOKEN).toScVal(),
          new Address(buyer.publicKey()).toScVal(),
          nativeToScVal(commitKey.rawPublicKey()),
          new Address(merchant.publicKey()).toScVal(),
          amountVal(deposit),
          nativeToScVal(WAIT_LEDGERS, { type: 'u32' }),
        ],
      })

      const openTx = await submitSoroban(server, buyer, op)
      if (!openTx.retval) throw new Error('Channel open did not return contract address')
      const channel = Address.fromScVal(openTx.retval).toString()

      return void res.json({
        channel,
        channelUrl: EXPLORER + 'contract/' + channel,
        commitSecret: commitKey.secret(),
        commitPublic: commitKey.publicKey(),
        deposit: money(deposit),
        budget,
        limit,
        openTx: {
          id: openTx.id,
          ledger: openTx.ledger,
          fee: openTx.fee,
          url: EXPLORER + 'tx/' + openTx.id,
        },
      })
    }

    // Action: close (settle highest signed Ed25519 voucher on Stellar Testnet & refund unused XLM)
    if (action === 'close') {
      const channel = String(body.channel || '')
      const buyer = parseKeypair(body.buyerSecret)
      const merchant = parseKeypair(body.merchantSecret)
      const amount = BigInt(String(body.amountStroops ?? '0'))
      const signatureHex = String(body.signatureHex || '')
      const openTx = body.openTx

      if (
        !/^C[A-Z2-7]{55}$/.test(channel) ||
        !buyer ||
        !merchant ||
        amount < 0n ||
        amount > deposit ||
        (amount > 0n && !/^[0-9a-f]{128}$/.test(signatureHex))
      ) {
        return void res.status(400).json({ error: 'Invalid channel close request' })
      }

      const contract = new Contract(channel)
      const txs: Array<{ id: string; ledger: number; url: string }> = []
      let totalFees = 0n

      if (
        openTx &&
        typeof openTx.id === 'string' &&
        typeof openTx.ledger === 'number'
      ) {
        txs.push({
          id: openTx.id,
          ledger: openTx.ledger,
          url: EXPLORER + 'tx/' + openTx.id,
        })
        if (openTx.fee) totalFees += BigInt(String(openTx.fee))
      }

      if (amount > 0n) {
        const closeOp = contract.call(
          'close',
          amountVal(amount),
          nativeToScVal(Buffer.from(signatureHex, 'hex'), { type: 'bytes' }),
        )
        const closeTx = await submitSoroban(server, merchant, closeOp)
        totalFees += BigInt(closeTx.fee)
        txs.push({
          id: closeTx.id,
          ledger: closeTx.ledger,
          url: EXPLORER + 'tx/' + closeTx.id,
        })
      } else {
        // 0 tokens acknowledged: buyer initiates unilateral close & reclaims full deposit
        const startTx = await submitSoroban(
          server,
          buyer,
          contract.call('close_start'),
        )
        totalFees += BigInt(startTx.fee)
        txs.push({
          id: startTx.id,
          ledger: startTx.ledger,
          url: EXPLORER + 'tx/' + startTx.id,
        })
        const due = startTx.ledger + WAIT_LEDGERS
        for (let i = 0; i < 20; i++) {
          const latest = await server.getLatestLedger()
          if (latest.sequence >= due) break
          await sleep(2500)
        }
        const refundTx = await submitSoroban(
          server,
          buyer,
          contract.call('refund'),
        )
        totalFees += BigInt(refundTx.fee)
        txs.push({
          id: refundTx.id,
          ledger: refundTx.ledger,
          url: EXPLORER + 'tx/' + refundTx.id,
        })
      }

      return void res.json({
        channel,
        channelUrl: EXPLORER + 'contract/' + channel,
        receipt: {
          payout: money(amount),
          refund: money(deposit - amount),
          fees: money(totalFees),
          tx: txs,
        },
      })
    }

    return void res.status(400).json({ error: 'Unknown action' })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Stellar Testnet request failed'
    return void res.status(502).json({ error: msg })
  }
}
