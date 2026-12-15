import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { GLOSSARY, termForLabel, type TermId } from '../lib/glossary'
import { useT } from '../lib/i18n'

export type TermEvent = { type: 'toggle' } | { type: 'key'; key: string } | { type: 'pointer'; inside: boolean }

/** Open or closed after an event: the button toggles; Escape or a press outside the term closes. */
export function nextOpen(open: boolean, e: TermEvent): boolean {
  if (e.type === 'toggle') return !open
  if (e.type === 'key') return e.key === 'Escape' ? false : open
  return e.inside ? open : false
}

/** A term with a small "?" button that opens its definition under it (aria-expanded; Escape or a press outside
 * closes). The label stays the visible text; the button's name is "What is {label}?". The definition is always in the
 * page, hidden while closed, so aria-controls points at a real element. defaultOpen is for a static render. */
export default function Term({ id, children, defaultOpen = false }: { id: TermId; children?: ReactNode; defaultOpen?: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(defaultOpen)
  const defId = useId()
  const box = useRef<HTMLSpanElement>(null)
  // The definition covers what is under it while open, so Escape or a press outside closes it.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => setOpen(o => nextOpen(o, { type: 'key', key: e.key }))
    const onDown = (e: PointerEvent) => setOpen(o => nextOpen(o, { type: 'pointer', inside: !!box.current?.contains(e.target as Node) }))
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown) }
  }, [open])
  const label = typeof children === 'string' ? children : t(GLOSSARY[id].title)
  const g = GLOSSARY[id]
  return (
    <span className="term" ref={box}>
      {children}
      <button type="button" className="term-q" aria-expanded={open} aria-controls={defId} aria-label={t('What is {x}?', { x: label })} onClick={() => setOpen(o => nextOpen(o, { type: 'toggle' }))}>?</button>
      <span id={defId} role="note" className="term-def" hidden={!open}>
        {t(g.def)}
        {g.formula && <span className="term-f" dir="ltr">{g.formula}</span>}
      </span>
    </span>
  )
}

/** A label as written in the code (before t()), with the "?" when the glossary has its term; otherwise the plain text. */
export function LabelTerm({ label, vars, defaultOpen = false }: { label: string; vars?: Record<string, string | number>; defaultOpen?: boolean }) {
  const t = useT()
  const id = termForLabel(label)
  const text = t(label, vars)
  return id ? <Term id={id} defaultOpen={defaultOpen}>{text}</Term> : <>{text}</>
}
