import { test, expect } from 'vitest'
import { Keypair, StrKey } from '@stellar/stellar-sdk'
import { quote, commitment, deposit } from './rail.ts'
const channel = (i: number) => StrKey.encodeContract(Buffer.alloc(32, i))
const key = Keypair.random()
const sig = key.sign(commitment(channel(1), 3000000n))
test('integer accumulation and cap', () => {
  expect(quote(250000n, 275n)).toBe(3000000n)
  expect(quote(0n, 1000n)).toBe(deposit)
  for (const n of [-1n, 0n, 1001n, 2n ** 64n])
    expect(() => quote(0n, n)).toThrow()
})
test('cross-network rejection', () =>
  expect(
    key.verify(commitment(channel(1), 3000000n, 'fixture network'), sig),
  ).toBe(false))
test('cross-channel rejection', () =>
  expect(key.verify(commitment(channel(2), 3000000n), sig)).toBe(false))
