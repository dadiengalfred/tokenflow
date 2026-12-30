import type { NextApiRequest, NextApiResponse } from 'next'
import {
  deposit,
  unitPrice,
  maxBatch,
  firstBatch,
  promptBytes,
  money,
} from '../../lib/protocol'
import { provider } from '../../lib/provider'

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader('Cache-Control', 'no-store')
  if (
    req.method !== 'GET' ||
    req.headers.host !== '127.0.0.1:3064' ||
    req.headers['x-tokenflow'] !== 'local'
  )
    return res.status(403).end()
  const model = await provider()
  res.json({
    network: 'Stellar Testnet',
    currency: 'test XLM',
    model: model.model,
    fallbacks: model.fallbacks,
    models: model.models,
    ready: model.ready,
    build: model.build,
    deposit: money(deposit),
    price: money(unitPrice),
    maxBatch,
    firstBatch,
    promptBytes,
  })
}
