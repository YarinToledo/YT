import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useT } from '../../lib/i18n'

export default function ScrollableTable({ label, children, style, className = '' }: {
  label: string
  children: ReactNode
  style?: CSSProperties
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const t = useT()

  useEffect(() => {
    const region = ref.current
    if (!region) return
    const check = () => setOverflow(region.scrollWidth > region.clientWidth + 1)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(region)
    if (region.firstElementChild) observer.observe(region.firstElementChild)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      {overflow && <p className="workspace-table-hint">{t('Scroll horizontally for more columns')}</p>}
      <div className={`table-scroll workspace-table ${className}`} ref={ref} style={style}
        role={overflow ? 'region' : undefined} aria-label={overflow ? label : undefined}
        tabIndex={overflow ? 0 : undefined}>
        {children}
      </div>
    </>
  )
}
