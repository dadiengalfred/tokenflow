import { getChannelState } from '@stellar/mpp/channel/server'
import {
  rpc,
  Networks,
  xdr,
  Contract,
  TransactionBuilder,
  scValToNative,
  StrKey,
  Keypair,
} from '@stellar/stellar-sdk'
import { getInstanceStorageEntry } from './vendor/dist/shared/getInstanceStorageValue.js'
import assert from 'node:assert/strict'
export const server = new rpc.Server('https://soroban-testnet.stellar.org')
export async function inspect(channel: string) {
  const s = await getChannelState({
    channel,
    network: 'stellar:testnet',
    simulationTimeoutMs: 40000,
  })
  const entry = await getInstanceStorageEntry(
    server,
    channel,
    30000,
    'CloseEffectiveAtLedger',
  )
  assert(entry.instanceFound)
  assert.equal(
    entry.value ? scValToNative(entry.value) : null,
    s.closeEffectiveAtLedger,
  )
  const tx = new TransactionBuilder(await server.getAccount(s.from), {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(new Contract(channel).call('balance'))
    .setTimeout(120)
    .build()
  const r = await server.simulateTransaction(tx)
  assert(rpc.Api.isSimulationSuccess(r))
  assert.equal(scValToNative(r.result!.retval), s.balance)
  console.log('decoder parity', s)
  return s
}
if (import.meta.main) {
  const n = await server.getNetwork()
  assert.equal(n.passphrase, Networks.TESTNET)
  console.log(n, (await server.getLatestLedger()).sequence)
  await inspect('CCQGRNVXQLL52USZTE4DHKCWACJ22ICCRD3USJOHRP7QBXJJHX3JAWNM')
  await inspect('CDYTI7AO7MNGMLMAMU4FBC7JVNHDHRN3QGIWJ57RKJ7G6PXNOIZV6SO5')
}
