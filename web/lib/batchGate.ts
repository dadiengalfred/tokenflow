import { firstBatch, maxBatch } from './protocol.ts'

export type GateCounts = { received: number; acknowledged: number }

/**
 * Meters a live stream in signed batches. The caller awaits receive() before
 * it reads any further, so the unsigned tokens never exceed one batch.
 *
 * sign() signs a voucher for one batch. It returns false when the user stopped
 * the turn while the voucher was being signed, and that batch stays unpaid.
 */
export class BatchGate {
  received = 0
  acknowledged = 0
  private queued = 0
  private stopped = false
  private signing: Promise<void> = Promise.resolve()
  private limit: number
  private sign: (units: number) => Promise<boolean>
  private onChange: (counts: GateCounts) => void

  constructor(
    limit: number,
    sign: (units: number) => Promise<boolean>,
    onChange: (counts: GateCounts) => void = () => {},
  ) {
    this.limit = limit
    this.sign = sign
    this.onChange = onChange
  }

  stop() {
    this.stopped = true
  }

  /** Accepts tokens up to a running total, waiting for vouchers when a batch is still unsigned. */
  async receive(total: number) {
    const target = Math.min(total, this.limit)
    while (!this.stopped && this.received < target) {
      const batch = this.queued === 0 ? firstBatch : maxBatch
      const step = Math.min(target - this.received, batch - (this.received - this.queued))
      if (this.received + step - this.acknowledged > maxBatch) {
        await this.signing
        if (this.stopped) return
      }
      this.received += step
      this.changed()
      if (this.received - this.queued === batch) this.queue(batch)
    }
  }

  /** Signs the last, possibly smaller, batch of a reply that completed. */
  async finish(total: number) {
    await this.receive(total)
    if (!this.stopped && this.received > this.queued) this.queue(this.received - this.queued)
    await this.settled()
  }

  /** Resolves when no voucher is being signed. */
  settled() {
    return this.signing
  }

  private changed() {
    this.onChange({ received: this.received, acknowledged: this.acknowledged })
  }

  private queue(units: number) {
    this.queued += units
    this.signing = this.signing.then(async () => {
      if (this.stopped) return
      const signed = await this.sign(units)
      if (!signed || this.stopped) return
      this.acknowledged += units
      this.changed()
    })
    // The error still reaches whoever awaits receive(), finish() or settled().
    this.signing.catch(() => {})
  }
}
