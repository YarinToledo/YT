import { useEffect, useRef, type KeyboardEvent } from 'react'

interface Tab<T extends string> { id: T; label: string }

export default function WorkspaceTabs<T extends string>({ id, label, tabs, selected, onSelect, className = 'tabs' }: {
  id: string
  label: string
  tabs: readonly Tab<T>[]
  selected: T
  onSelect: (tab: T) => void
  className?: string
}) {
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const bar = list.current
    if (!bar || bar.scrollWidth <= bar.clientWidth) return
    bar.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected])

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    switch (event.key) {
      case 'ArrowRight': next = index + (rtl ? -1 : 1); break
      case 'ArrowLeft': next = index + (rtl ? 1 : -1); break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    next = (next + tabs.length) % tabs.length
    list.current?.querySelectorAll('button')[next]?.focus()
    onSelect(tabs[next].id)
  }

  return (
    <div className={`${className} workspace-tabs`} role="tablist" aria-label={label} ref={list}>
      {tabs.map((tab, index) => (
        <button key={tab.id} id={`${id}-${tab.id}`} aria-controls={`${id}-panel`} type="button" role="tab"
          aria-selected={tab.id === selected} className={tab.id === selected ? 'active' : undefined}
          tabIndex={tab.id === selected ? 0 : -1} onClick={() => onSelect(tab.id)} onKeyDown={event => move(event, index)}>
          {tab.label}
        </button>
      ))}
    </div>
  )
}
