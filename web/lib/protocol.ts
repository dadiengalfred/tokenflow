export const deposit = 10_000_000n
export const unitPrice = 10_000n
export const maxBatch = 25
export const firstBatch = 6
export const promptBytes = 512
export const tokenizer =
  'Qwen2.5-0.5B-Instruct-GGUF/Q4_K_M@342d6125bcda31f8bbda5df4a74afcf4b2d8c681'

export function money(x: string | bigint) {
  const amount = BigInt(x)
  return (
    amount / 10000000n +
    '.' +
    String(amount % 10000000n)
      .padStart(7, '0')
      .replace(/0{1,4}$/, '')
  )
}
