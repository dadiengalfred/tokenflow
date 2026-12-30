// Stopping a replay keeps the counters reached so far. The recorded receipt
// belongs to the complete run, so a partial replay must not show it.
export function stoppedReplay<T extends object>(session: T) {
  return {
    ...session,
    running: false,
    cancel: true,
    settling: false,
    status: 'Stopped',
    receipt: null,
  }
}
