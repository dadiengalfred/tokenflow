import {meter} from './meter.ts'
import {
  preflight,
  model,
  tokenizer,
  defaultPrompt,
  sha,
  getCloudProviders,
  connectCloudStream,
  type CloudStreamSession,
} from './model.ts'
import {
  Keypair,
  Address,
  Networks,
  Operation,
  TransactionBuilder,
  Contract,
  rpc,
  hash,
  nativeToScVal as val,
  scValToNative,
  StrKey,
  Asset,
  xdr,
} from '@stellar/stellar-sdk'
import { vault } from './vault.ts'
import { inspect, server } from './check.ts'
import { getInstanceStorageValue } from './vendor/dist/shared/getInstanceStorageValue.js'
import { buildClose } from './vendor/dist/channel/server/Channel.js'
import {verifier} from './boundary.ts'
import { deliver } from './api.ts'
import { submit } from './journal.ts'
import { transfers } from './verify.ts'
import { writeFileSync, existsSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { deposit, commitment, amountVal } from './rail.ts'

const networkPassphrase = Networks.TESTNET
const mode = process.argv[2] ?? 'interrupt'
assert(
  [
    'qwen',
    'story','cut',
    'interrupt',
    'normal',
    'zero',
    'watch','unilateral',
    'unknown',
  ].includes(mode),
)
const v = vault(process.argv[3])
const { buyer, merchant, key, get, put } = v
if (!get('mode')) { if(process.env.TF_LOCAL==='1'&&mode==='qwen')put('quick','1'); put('mode', mode) }
assert.equal(get('mode'), mode)
const offline=mode==='watch',unilateral = offline||mode === 'unilateral',
  wait =
    offline?16:unilateral || mode === 'zero' || process.env.TF_LOCAL === '1' ? 6 : 17280
const json = (o: unknown) =>
  JSON.stringify(o, (_, x) => (typeof x === 'bigint' ? String(x) : x), 2)
async function prepare(op: xdr.Operation, signer = buyer) {
  const account = await server.getAccount(signer.publicKey())
  const tx = await server.prepareTransaction(
    new TransactionBuilder(account, { fee: '1000', networkPassphrase })
      .addOperation(op)
      .setTimeout(180)
      .build(),
  )
  assert(BigInt(tx.fee) < 50000000n)
  tx.sign(signer)
  return tx
}
const from = buyer.publicKey(),
  to = merchant.publicKey(),
  token = Asset.native().contractId(networkPassphrase)
const wasm = readFileSync('channel.wasm'),
  wasmHash = Buffer.from(hash(wasm))
const address = (s: string) => new Address(s).toScVal()
const build = async (op: xdr.Operation) =>
  new TransactionBuilder(await server.getAccount(from), {
    fee: '1000',
    networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(120)
    .build()
async function balances() {
  const r = await server.getLedgerEntries(
    ...[from, to].map((s) =>
      xdr.LedgerKey.account(
        new xdr.LedgerKeyAccount({
          accountId: Keypair.fromPublicKey(s).xdrPublicKey(),
        }),
      ),
    ),
  )
  const values = new Map(
    r.entries.map((e) => {
      const a = xdr.expectUnionVariant(e.val, 'account').account
      return [
        StrKey.encodeEd25519PublicKey(
          xdr
            .expectUnionVariant(a.accountId, 'publicKeyTypeEd25519')
            .ed25519.toBytes(),
        ),
        BigInt(a.balance.toString()),
      ]
    }),
  )
  const b = {
    ledger: r.latestLedger,
    buyer: values.get(from)!,
    merchant: values.get(to)!,
  }
  console.log(b)
  return b
}
let prepared:ReturnType<typeof verifier>|undefined
async function run() {
  assert.equal(
    wasmHash.toString('hex'),
    readFileSync('channel.sha256', 'utf8').split(' ')[0],
  )
  const real = ['qwen','story', 'cut'].includes(mode)
  const preferredProvider = process.env.TF_PROVIDER || 'auto'
  const useCloud =
    real &&
    process.env.TF_LOCAL === '1' &&
    preferredProvider !== 'qwen' &&
    getCloudProviders(preferredProvider).length > 0
  if (real && !useCloud && !get('funded')) await preflight()
  const prompt = get('prompt') ?? process.env.TF_PROMPT ?? defaultPrompt
  if (!get('prompt')) put('prompt', prompt)
  const limit = Number(get('limit') ?? process.env.TF_LIMIT ?? 1000)
  assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 1000)
  if (!get('limit')) put('limit', String(limit))
  if(real && process.env.TF_LOCAL==='1' && !get('funded')){
    // Start only the isolated verifier during setup. No generation or signing here.
    prepared=verifier()
    void prepared.catch(()=>{})
  }
  const network = await server.getNetwork()
  assert.equal(network.passphrase, networkPassphrase)
  console.log(new Date().toISOString(), network, {
    from,
    to,
    token,
    key: key.publicKey(),
    wasm: wasmHash.toString('hex'),
  })
  if(process.env.TF_RECEIPT_ONLY==='1')assert(get(from)&&get(to)&&get('close-success')&&get('funded'))
  await Promise.all(
    [from, to].map(async (id) => {
      if (get(id)) return
      const r = await fetch('https://friendbot.stellar.org/?addr=' + id, {
        signal: AbortSignal.timeout(60000),
      })
      if (!r.ok && r.status !== 400) throw Error('funding ' + r.status)
      for (let attempt = 0; ; attempt++) {
        try {
          await server.getAccount(id)
          break
        } catch (error) {
          if (attempt >= 4) throw error
          await sleep(1000)
        }
      }
      put(id, 'funded')
    }),
  )
  async function snapshot(name: string) {
    if (!get(name)) put(name, json(await balances()))
    const b = JSON.parse(get(name)!)
    return {
      buyer: BigInt(b.buyer),
      merchant: BigInt(b.merchant),
      ledger: Number(b.ledger),
    }
  }
  const before = await snapshot('before')
  const upload = await submit(v, 'upload', () =>
    prepare(Operation.uploadContractWasm({ wasm })),
  )
  assert.deepEqual(Buffer.from(scValToNative(upload.value!)), wasmHash)
  const open = await submit(v, 'open', () =>
    prepare(
      Operation.createCustomContract({
        address: new Address(from),
        wasmHash,
        constructorArgs: [
          address(token),
          address(from),
          val(key.rawPublicKey()),
          address(to),
          amountVal(deposit),
          val(wait, { type: 'u32' }),
        ],
      }),
    ),
  )
  const channel = Address.fromScVal(open.value!).toString()
  console.log('channel', channel)
  assert.deepEqual(
    Buffer.from(hash(await server.getContractWasmByContractId(channel))),
    wasmHash,
  )
  const stored = await getInstanceStorageValue(
    server,
    channel,
    30000,
    'CommitmentKey',
  )
  assert.deepEqual(
    Buffer.from(scValToNative(stored!)),
    Buffer.from(key.rawPublicKey()),
  )
  const initial = await inspect(channel)
  assert(
    initial.from === from &&
      initial.to === to &&
      initial.token === token &&
      initial.refundWaitingPeriod === wait,
  )
  if (!get('funded'))
    assert(
      initial.balance === deposit &&
        initial.withdrawn === 0n &&
        initial.closeEffectiveAtLedger === null,
    )
  const funded = await snapshot('funded')
  assert.equal(before.buyer - funded.buyer, deposit + upload.fee + open.fee)
  assert.equal(before.merchant, funded.merchant)
  let cloudStream: CloudStreamSession | null = null
  let activeModelHash = model
  let activeTokenizer = tokenizer
  const pinned = get('meter-source')
  if (pinned) {
    activeTokenizer=pinned
    activeModelHash=pinned===tokenizer ? model : sha(pinned)
  } else if (useCloud && !get('close') && !get('close_start') && !existsSync(v.dir+'/gateway.sqlite') && !existsSync(v.dir+'/cancel')) {
    const ctl=new AbortController()
    const timer=setInterval(()=>{if(existsSync(v.dir+'/cancel'))ctl.abort()},50)
    try{
      cloudStream = await connectCloudStream(prompt, limit, ctl.signal, preferredProvider)
    } catch(error) {
      if(!ctl.signal.aborted) throw error
    } finally {clearInterval(timer)}
    if (cloudStream) {
      activeModelHash = cloudStream.provider.modelHash
      activeTokenizer = cloudStream.provider.descriptor
      console.log('MODEL ' + cloudStream.provider.label)
    } else {
      console.log('cloud providers unavailable, falling back to local Qwen2.5')
      if(!existsSync(v.dir+'/cancel')){
        try{ await preflight() }
        catch {writeFileSync(v.dir+'/cancel','');console.log('PROVIDER_ERROR')}
      }
      console.log('MODEL ' + tokenizer.split('@')[0])
    }
  } else if (real) {
    console.log('MODEL ' + tokenizer.split('@')[0])
  }
  if(real&&!pinned)put('meter-source',activeTokenizer)
  const terms = {
    session: v.id,
    request: v.id + (real ? '-qwen' : '-fixture'),
    ...(real
      ? {
          inference: {
            model: activeModelHash,
            tokenizer: activeTokenizer,
            promptHash: sha(prompt),
            price: '10000',
          },
        }
      : {}),
    channel,
    recipient: to,
    token,
    signer: key.publicKey(),
    limit,
    count: real ? (get('quick') ? 41 : 40) : mode === 'interrupt' ? 16 : 3,
  }
  const contract = new Contract(channel)
  async function guard() {
    const entry = await getInstanceStorageValue(
      server,
      channel,
      30000,
      'CloseEffectiveAtLedger',
    )
    return !entry
  }
  let highest
  try {
    highest = offline&&get('offline')?(()=>{const m=meter(v.dir+'/gateway.sqlite',terms);const last=m.latest();m.close();return last})():await deliver(
      v.dir,
      terms,
      key,
      mode==='story'?3:mode === 'cut' ? 2 : mode === 'zero' ? 1 : mode === 'interrupt' ? 13 : 0,
      guard,
      prompt,
      prepared,
      cloudStream,
    )
  } finally {
    cloudStream?.close()
  }
  if(offline&&!get('offline')){assert(highest);put('offline',JSON.stringify(terms));console.log('GATEWAY OFFLINE',v.id);return}
  const amount = highest?.amount ?? 0n

  const sim = await server.simulateTransaction(
    await build(contract.call('prepare_commitment', amountVal(amount))),
  )
  assert(rpc.Api.isSimulationSuccess(sim))
  assert.deepEqual(
    Buffer.from(scValToNative(sim.result!.retval)),
    commitment(channel, amount),
  )
  console.log('highest accepted', amount, 'prepare_commitment parity')
  let buyerFees = 0n,
    merchantFees = 0n
  const txs = [upload, open]
  if (unilateral || !highest) {
    const start = await submit(v, 'close_start', () =>
      prepare(contract.call('close_start')),
    )
    txs.push(start)
    const due = start.ledger + wait
    const observed = await inspect(channel)
    assert.equal(observed.closeEffectiveAtLedger, due)
    if (!get('cursor')) put('cursor', String(observed.closeStatusLedger))
    assert(!(await guard()))
    if (highest) {
      if(offline){
        for(let i=0;i<100&&!get('settle-success');i++)await sleep(2000)
        assert(get('settle-success'),'watcher outcome unknown')
      }
      const settled = await submit(v, 'settle', () =>
        prepare(
          contract.call('settle', amountVal(amount), val(highest.signature)),
          merchant,
        ),
      )
      txs.push(settled)
      merchantFees = settled.fee
    }
    if (!get('refund')) {
      const pending = await inspect(channel)
      assert.equal(pending.withdrawn, amount)
      assert.equal(pending.balance, deposit - amount)
      console.log('REFUND_PENDING until', due)
      if (due - pending.currentLedger > 20)
        throw Error('REFUND_PENDING resume at ledger ' + due)
      while ((await server.getLatestLedger()).sequence < due) await sleep(3000)
    }
    const refund = await submit(v, 'refund', () =>
      prepare(contract.call('refund')),
    )
    txs.push(refund)
    assert(refund.ledger >= due)
    buyerFees = start.fee + refund.fee
  } else {
    const closed = await submit(
      v,
      'close',
      async () =>
        (
          await buildClose({
            channel,
            ...highest!,
            feePayer: { envelopeSigner: merchant },
            network: 'stellar:testnet',
          })
        ).tx,
      mode === 'unknown' || process.env.TF_DROP === '1',
    )
    txs.push(closed)
    merchantFees = closed.fee
  }
  let final = await inspect(channel)
  if (highest && !unilateral && (get('residual') || final.balance > 0n)) {
    console.log('REFUND_PENDING checking explicit refund')
    assert(
      final.withdrawn === amount &&
        final.closeEffectiveAtLedger !== null &&
        final.closeEffectiveAtLedger <= final.currentLedger,
    )
    const residual = await submit(v, 'residual', () =>
      prepare(contract.call('refund')),
    )
    txs.push(residual)
    buyerFees += residual.fee
    final = await inspect(channel)
  }
  const after = await balances()
  const payout = after.merchant - funded.merchant + merchantFees,
    refund = after.buyer - funded.buyer + buyerFees
  console.log({ payout, refund })
  if (final.balance > 0n) throw Error('REFUND_PENDING')
  assert(
    final.closeEffectiveAtLedger !== null &&
      final.closeEffectiveAtLedger <= final.currentLedger,
  )
  assert.equal(final.balance, 0n)
  assert.equal(final.withdrawn, amount)
  assert.equal(payout, amount)
  assert.equal(refund, deposit - amount)
  const events = []
  for (const tx of txs.slice(1)) events.push(...(await transfers(tx.id)))
  assert.deepEqual(events, [
    [from, channel, deposit],
    ...(amount ? [[channel, to, amount]] : []),
    ...(refund > 0n ? [[channel, from, refund]] : []),
  ])
  const receipt = {
    mode,
    network,
    terms,
    from,
    wasm: wasmHash.toString('hex'),
    before,
    funded,
    after,
    amount,
    payout,
    refund,
    merchantFees,
    buyerFees,
    final,
    transactions: txs.map(({ id, fee, ledger }) => ({ id, fee, ledger })),
    events,
    signature: highest?.signature.toString('hex'),
  }
  const record = json(receipt)
  if (!get('receipt')) put('receipt', record)
  writeFileSync(
    process.env.TF_LOCAL === '1'
      ? v.dir + '/receipt.json'
      : 'evidence/' + v.id + '.json',
    get('receipt')! + '\n',
  )
  console.log('VERIFIED', mode, v.id)
}
run().finally(async()=>{if(prepared)(await prepared.catch(()=>null))?.close()}).catch((e) => {
  console.error(
    'UNVERIFIED',
    e.name,
    String(e.message).slice(0, 140),
    e.stack?.split('\n').filter((s: string) => s.includes('live.ts')),
  )
  process.exitCode = 1
})
