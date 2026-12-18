import { useEffect, useMemo, useState } from 'react'
import { useT } from '../../lib/i18n'
import { isDemo } from '../../lib/data'
import { etDay } from '../../lib/marketClock'
import { activeCriteria } from '../../lib/ltCriteria'
import { latestInputs, loadLt, screenUniverse, type LtData } from '../../lib/ltApi'
import { demoScreen } from '../../lib/ltDemo'
import { companyKey } from '../../lib/shareClass'
import { withTimeout, SERVER_WAIT_MS } from '../../lib/withTimeout'
import { rulesVerdict, NOT_COLLECTED, VERDICT_NOTE, VERDICT_TEXT } from '../../lib/rulesVerdict'
import { RULE_TEXT } from '../longterm/StockTab'

/** One line on the research page: the lesson rules for entry, checked on the collected long-term data. Not advice. */
export default function RulesVerdictLine({ symbol }: { symbol: string }) {
  const t = useT()
  const [data, setData] = useState<LtData | null | 'failed'>(null)
  const today = etDay(Date.now())
  useEffect(() => {
    let active = true
    withTimeout(loadLt(today), SERVER_WAIT_MS).then(d => { if (active) setData(d.error ? 'failed' : d) }).catch(() => { if (active) setData('failed') })
    return () => { active = false }
  }, [today])
  const row = useMemo(() => {
    if (!data || data === 'failed') return undefined
    const criteria = activeCriteria(data.criteriaRows).criteria
    const rows = Object.keys(data.metrics).length ? screenUniverse(data.metrics, criteria, latestInputs(data.inputs), today).rows
      : isDemo ? demoScreen(today) : []
    return rows.find(r => companyKey(r.s) === companyKey(symbol)) ?? null
  }, [data, symbol, today])

  const ruleNames = (ids: string[]) => ids.map(id => t(RULE_TEXT[id] ?? id)).join(', ')
  let line: { text: string; cls: string }
  if (data === null) line = { text: t('Checking the rules…'), cls: 'subtle' }
  else if (data === 'failed') line = { text: t('No data'), cls: 'subtle' }
  else {
    const v = rulesVerdict(row ?? null)
    line = v.kind === 'pass' ? { text: t(VERDICT_TEXT.pass), cls: 'positive' }
      : v.kind === 'fail' ? { text: t(VERDICT_TEXT.fail, { reasons: ruleNames(v.ids) }), cls: 'negative' }
      : { text: t(VERDICT_TEXT.missing, { items: v.ids.length ? ruleNames(v.ids) : t(NOT_COLLECTED) }), cls: 'warn' }
  }
  return (
    <div className="rules-verdict">
      <p role="status"><strong className={line.cls}>{line.text}</strong></p>
      <p className="hint">{t(VERDICT_NOTE)}</p>
    </div>
  )
}
