import Icon from '../Icon'

/** One responsive route heading; the route titles, tools and active cues stay in the application shell. */
export default function WorkspaceHeading({ title, icon }: { title: string; icon: string }) {
  return (
    <div className="topbar-left ttt-workspace-title">
      <span className="ttt-heading-icon"><Icon name={icon} size={22} /></span>
      <div className="ttt-heading-copy">
        <span className="ttt-heading-kicker" dir="ltr" lang="en">TTT <span aria-hidden="true">/</span> TRADING WORKSPACE</span>
        <h1 className="page-title">{title}</h1>
      </div>
    </div>
  )
}
