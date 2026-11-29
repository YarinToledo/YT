import { usePref } from './prefs'

/** The fixed target (in R) used for the theoretical "target R" column and monthly summary. Saved with the account. */
export function useTargetR(): [number, (v: number) => void] {
  const [v, set] = usePref<number>('targetR', 2, (x): x is number => typeof x === 'number' && x > 0 && x <= 20)
  return [v, set]
}
