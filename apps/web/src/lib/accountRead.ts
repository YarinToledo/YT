/** Bound the read side of a refresh so a stalled request cannot block the next sync.
 * Do not replay mutations. Late results cannot be applied after the deadline. */
export async function accountRead<T>(read: (signal: AbortSignal) => Promise<T>, ms = 15000): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Account read timed out'))
      controller.abort()
    }, ms)
  })
  try {
    return await Promise.race([read(controller.signal), deadline])
  } finally {
    clearTimeout(timer)
  }
}
