/** How long a screen waits for the server before it shows "no data" instead of loading forever. */
export const SERVER_WAIT_MS = 15_000

export function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('Timeout')), ms)
    Promise.resolve(p).then(v => { clearTimeout(id); resolve(v) }, e => { clearTimeout(id); reject(e) })
  })
}
