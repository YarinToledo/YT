import type { ComponentPropsWithoutRef } from 'react'

/** A visual panel only; native HTML landmarks, labels and form contents stay owned by the caller. */
export default function GlassSurface({ className, ...props }: ComponentPropsWithoutRef<'section'>) {
  return <section className={['ttt-glass', className].filter(Boolean).join(' ')} {...props} />
}
