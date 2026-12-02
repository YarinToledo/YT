import { useState, type KeyboardEvent } from 'react'
import Modal from '../Modal'
import type { T } from '../../lib/i18n'
import type { WatchRow } from '../../lib/watchView'

/** Confirmation before a symbol leaves the watchlist (review §3: "Remove" used to delete without asking). */
export default function WatchRemoveDialog({ row, t, onRemove, onClose }: { row: WatchRow; t: T; onRemove(symbol: string): Promise<void>; onClose(): void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function confirm() {
    setBusy(true); setFailed(false)
    try {
      await onRemove(row.symbol)
      onClose()
    } catch {
      setFailed(true); setBusy(false)
    }
  }
  // Modal does not trap Tab: keep it on this dialog's own buttons (the only focusable elements in it).
  function trapTab(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])')]
    if (items.length === 0) { e.preventDefault(); return }
    const first = items[0], last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  return (
    <Modal title={t('Remove {s} from the watchlist?', { s: row.symbol })} subtitle={t('Recorded trades are not affected.')} onClose={busy ? () => {} : onClose}>
      {row.note && <p className="wl-confirm-note">{t('The saved note is removed with it: {note}', { note: row.note })}</p>}
      {failed && <div className="form-result error" role="alert">{t('The symbol was not removed. Try again.')}</div>}
      <div className="wl-confirm-actions" onKeyDown={trapTab}>
        <button type="button" className="btn secondary" onClick={onClose} disabled={busy} autoFocus>{t('Cancel')}</button>
        <button type="button" className="btn danger" onClick={confirm} disabled={busy}>{busy ? t('Removing…') : t('Remove from watchlist')}</button>
      </div>
    </Modal>
  )
}
