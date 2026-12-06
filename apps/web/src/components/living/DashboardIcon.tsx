// Icon paths provided in the V03.2 reference.
const glyphs = {
  home: <><path d="M3 11 12 3l9 8v10h-6v-7H9v7H3z"/></>,
  wallet: <><rect x="3" y="6" width="18" height="15" rx="2"/><path d="M8 6V3h8v3M3 12h18M10 12v3h4v-3"/></>,
  chart: <><path d="M3 3v18h18M7 16v-5m5 5V6m5 10V9"/></>,
  ai: <><path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5zM19 2v5m-2-2h5"/></>,
  target: <><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 10h18m-13 4h2m4 0h2m-8 3h2"/></>,
  learn: <><path d="m2 8 10-5 10 5-10 5zM6 10v7l6 4 6-4v-7m4-2v9"/></>,
}

export default function DashboardIcon({ name, size = 18 }: { name: keyof typeof glyphs; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{glyphs[name]}</svg>
}
