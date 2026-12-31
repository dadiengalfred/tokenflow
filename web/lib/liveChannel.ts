const WALLET_KEY = 'tokenflow.testnetWallet.v1'

export type EphemeralWallet = {
  buyerSecret: string
  buyerPublic: string
  merchantSecret: string
  merchantPublic: string
}

export type OpenChannelResult = {
  channel: string
  channelUrl: string
  commitSecret: string
  commitPublic: string
  deposit: string
  budget: string
  limit: number
  openTx: { id: string; ledger: number; fee: string; url: string }
}

export type AckVoucherResult = {
  amount: string
  amountXlm: string
  signature: string
}

export type CloseChannelResult = {
  channel: string
  channelUrl: string
  receipt: {
    payout: string
    refund: string
    fees: string
    tx: Array<{ id: string; ledger: number; url: string }>
  }
}

async function postChannel<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/channel', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-tokenflow': 'channel',
    },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Channel RPC error (${res.status})`)
  }
  return data as T
}

export function loadEphemeralWallet(): EphemeralWallet | null {
  try {
    const raw = sessionStorage.getItem(WALLET_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (
      typeof parsed?.buyerSecret === 'string' &&
      typeof parsed?.merchantSecret === 'string' &&
      typeof parsed?.buyerPublic === 'string' &&
      typeof parsed?.merchantPublic === 'string'
    ) {
      return parsed
    }
  } catch {}
  return null
}

export async function ensureTestnetWallet(signal?: AbortSignal): Promise<EphemeralWallet> {
  const existing = loadEphemeralWallet()
  const funded = await postChannel<EphemeralWallet>(
    {
      action: 'fund',
      buyerSecret: existing?.buyerSecret,
      merchantSecret: existing?.merchantSecret,
    },
    signal,
  )
  try {
    sessionStorage.setItem(WALLET_KEY, JSON.stringify(funded))
  } catch {}
  return funded
}

// Takes no abort signal on purpose. Once sent, the deposit can land on Stellar
// even if the browser stops listening, and only the reply holds the key needed
// to settle it. Stop is handled after the channel is open.
export async function openTestnetChannel(
  wallet: EphemeralWallet,
  budget: string,
): Promise<OpenChannelResult> {
  return postChannel<OpenChannelResult>(
    {
      action: 'open',
      buyerSecret: wallet.buyerSecret,
      merchantSecret: wallet.merchantSecret,
      budget,
    },
  )
}

export async function signBatchVoucher(params: {
  channel: string
  commitSecret: string
  previousStroops: string
  units: number
  limit: number
}): Promise<AckVoucherResult> {
  return postChannel<AckVoucherResult>({
    action: 'ack',
    ...params,
  })
}

export async function closeTestnetChannel(params: {
  channel: string
  buyerSecret: string
  merchantSecret: string
  openTx: OpenChannelResult['openTx']
  amountStroops: string
  signatureHex: string
}): Promise<CloseChannelResult> {
  return postChannel<CloseChannelResult>({
    action: 'close',
    ...params,
  })
}
