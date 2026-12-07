import { useState } from 'react'

/** The company name and ticker are supplied by the adjacent row. */
export default function CompanyMark({ symbol }: { symbol: string }) {
  const ticker = symbol.trim().toUpperCase()
  const [failedTicker, setFailedTicker] = useState<string | null>(null)
  const logoAvailable = /^[A-Z0-9][A-Z0-9.-]{0,14}$/.test(ticker) && failedTicker !== ticker

  return (
    <span className="ttt-company-mark" data-symbol={ticker} aria-hidden="true">
      {logoAvailable ? (
        <img src={`https://images.financialmodelingprep.com/symbol/${encodeURIComponent(ticker)}.png`}
          alt="" width={32} height={32} loading="lazy" decoding="async" referrerPolicy="no-referrer"
          onError={() => setFailedTicker(ticker)} />
      ) : <b dir="ltr">{ticker.slice(0, 2)}</b>}
    </span>
  )
}
