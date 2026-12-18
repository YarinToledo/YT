import { useEffect, useMemo, useState } from 'react'

// A typed symbol reaches the server only after the typing stops: N, NV, NVD, NVDA sends one request, for NVDA.
export const SYMBOL_DEBOUNCE_MS = 500

export function debouncer<T>(fn: (v: T) => void, ms: number) {
  let id: ReturnType<typeof setTimeout> | null = null
  return {
    push(v: T) { if (id) clearTimeout(id); id = setTimeout(() => { id = null; fn(v) }, ms) },
    cancel() { if (id) clearTimeout(id); id = null },
  }
}

export function useDebounced<T>(value: T, ms = SYMBOL_DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value)
  const d = useMemo(() => debouncer<T>(setSettled, ms), [ms])
  useEffect(() => { d.push(value) }, [d, value])
  useEffect(() => () => d.cancel(), [d])
  return settled
}
