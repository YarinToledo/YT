import type { Ref } from 'react'
import Icon from '../Icon'

/** One responsive route heading; the route titles, tools and active cues stay in the application shell. */
export default function WorkspaceHeading({ title, icon, headingRef }: { title: string; icon: string; headingRef: Ref<HTMLHeadingElement> }) {
  return (
    <div className="topbar-left ttt-workspace-title">
      <span className="ttt-heading-icon"><Icon name={icon} size={22} /></span>
      <div className="ttt-heading-copy">
        <h1 className="page-title" ref={headingRef} tabIndex={-1}>{title}</h1>
      </div>
    </div>
  )
}
