import { pct } from '../../lib/format'
import { useT } from '../../lib/i18n'
import Term from '../Term'
import { gAboveSustainable, gSustBound } from '../../lib/ltSustainable'
import { sustainNotes } from '../../lib/ltSustainView'
import type { LtSustain } from '../../lib/ltTypes'

/** Growth the company can fund from its earnings, gSust = (1 − payout) × ROE, under the course calculator, with the
 * warning when the g entered is above it by more than 2 points (damodaran-additions-spec §א). Information only. */
export default function SustainNote({ gs, g, fyYear }: { gs: LtSustain | null | undefined; g: number | null; fyYear: string | null }) {
  const t = useT()
  if (!gs) return null
  const p1 = (x: number | null) => pct(x, 1)
  const above = gAboveSustainable(g ?? undefined, gs) === true
  const bound = gSustBound(gs)
  const notes = sustainNotes(gs, fyYear)
  return (
    <div className="lt-sust">
      <p>
        <span className="subtle">{t('Growth the company can fund')} (<Term id="roe">ROE</Term>):</span>{' '}
        {gs.gSust != null && gs.payout != null && gs.roe != null && <b dir="ltr">{`${p1(gs.gSust)} = (1 − ${p1(gs.payout)}) × ${p1(gs.roe)}`}</b>}
        {bound?.kind === 'max' && <b>{t('at most {r} (upper bound: ROE)', { r: p1(bound.v) })}</b>}
      </p>
      {notes.length > 0 && <p className="lt-sust-notes">{notes.map(n => t(n.key, n.vars)).join(' ')}</p>}
      {above && bound && g != null && (
        <p className="warning lt-sust-warn">{bound.kind === 'max'
          ? t('The g entered ({g}) is above the upper bound of the growth the company can fund, its ROE ({s}), even with no dividend. Damodaran, V-s8.', { g: p1(g), s: p1(bound.v) })
          : t('The g entered ({g}) is above the growth the company can fund from its earnings at a steady ROE ({s}). It can fit if ROE rises or buybacks shrink the share count (Damodaran, V-s8).', { g: p1(g), s: p1(bound.v) })}</p>
      )}
      {gs.gSustBB != null && <p className="hint">{t('With buybacks counted as payout too: {b}', { b: p1(gs.gSustBB) })} · {t('Information only: no rule reads it.')}</p>}
    </div>
  )
}
