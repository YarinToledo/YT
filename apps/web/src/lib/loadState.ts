/**
 * Load status of the account data (settings, trades, watchlist, cash flows).
 *
 * The store starts from placeholder values (DEFAULT_SETTINGS, empty lists). Those placeholders are
 * not the account: money screens may show numbers only once a load has succeeded (`hasData`).
 * A failed reload after a successful one keeps the last loaded data, so the screens keep it and say
 * the refresh failed instead of hiding real numbers.
 */
export type LoadStatus = 'loading' | 'ready' | 'error'

export interface LoadState {
  status: LoadStatus
  /** Raw technical message of the last failure, for the "details" toggle only. */
  error: string | null
  /** True once any load succeeded: the data in memory belongs to the account. */
  hasData: boolean
  /** Epoch ms of the last successful load. */
  loadedAt: number | null
}

export type LoadEvent =
  | { type: 'start' }
  | { type: 'success'; at: number }
  | { type: 'failure'; error: string }

export const INITIAL_LOAD_STATE: LoadState = { status: 'loading', error: null, hasData: false, loadedAt: null }

export function loadReducer(state: LoadState, event: LoadEvent): LoadState {
  switch (event.type) {
    case 'start':
      return { ...state, status: 'loading' }
    case 'success':
      return { status: 'ready', error: null, hasData: true, loadedAt: event.at }
    case 'failure':
      return { ...state, status: 'error', error: event.error || 'Unknown error' }
  }
}

/** The account numbers in memory are real and may be shown. */
export function canShowAccountData(s: LoadState): boolean {
  return s.hasData
}

/** The first load has not finished yet (no data and no failure to report). */
export function isFirstLoad(s: LoadState): boolean {
  return s.status === 'loading' && !s.hasData
}

/**
 * A short plain-language reason for a load failure. Returns an English i18n key; the raw message
 * stays behind the "details" toggle.
 */
export function loadErrorReason(message: string | null | undefined): string {
  const m = (message ?? '').toLowerCase()
  if (/failed to fetch|networkerror|network request failed|load failed|err_internet|offline/.test(m)) return 'No connection to the data server. Check the internet connection.'
  if (/timeout|timed out|aborted/.test(m)) return 'The data server did not respond in time.'
  if (/jwt|token|not authenticated|unauthori[sz]ed|\b401\b|session/.test(m)) return 'The sign-in session has expired. Sign in again.'
  if (/permission denied|row-level security|forbidden|\b403\b/.test(m)) return 'The account has no permission to read the data.'
  if (/does not exist|schema cache|relation|column/.test(m)) return 'The database structure is not up to date.'
  return 'The data server returned an error while loading.'
}

/**
 * Orders overlapping reloads: each reload takes a ticket from begin(), and only the newest ticket may apply its result
 * (data or failure). A slow older request that ends last is ignored.
 */
export function reloadGate() {
  let seq = 0
  return { begin: () => ++seq, isLatest: (id: number) => id === seq }
}
