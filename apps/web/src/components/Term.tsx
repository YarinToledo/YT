import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { GLOSSARY, type TermId } from '../lib/glossary'
import { useT } from '../lib/i18n'

/** A term with a small "?" button that opens its definition under it (aria-expanded; Escape or a click outside closes). The label stays
 * the visible text; the button's name is "What is {label}?". */
export default function Term({ id, children }: { id: TermId; children?: ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const defId = useId()
  const box = useRef<HTMLSpanElement>(null)
  // Escape or a click outside the term closes it: the definition covers what is under it while open.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown) }
  }, [open])
  const label = typeof children === 'string' ? children : t(GLOSSARY[id].title)
  return (
    <span className="term" ref={box}>
      {children}
      <button type="button" className="term-q" aria-expanded={open} aria-controls={defId} aria-label={t('What is {x}?', { x: label })} onClick={() => setOpen(o => !o)}>?</button>
      {open && (
        <span id={defId} role="note" className="term-def">
          {t(GLOSSARY[id].def)}
          {GLOSSARY[id].formula && <span className="term-f" dir="ltr">{GLOSSARY[id].formula}</span>}
        </span>
      )}
    </span>
  )
}
