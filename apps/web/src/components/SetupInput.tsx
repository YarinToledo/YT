import { useT } from '../lib/i18n'
import { STRATEGIES } from '../lib/strategies'

/** Setup field with the course strategies as suggestions. Free text is still allowed; the caller stores
 * canonicalSetup(value, t) so a picked label is saved under its strategy key. */
export default function SetupInput({ id, value, onChange, placeholder }: { id: string; value: string; onChange(v: string): void; placeholder?: string }) {
  const t = useT()
  return (
    <>
      <input id={id} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} list="strategy-tags" maxLength={60} autoComplete="off" />
      <datalist id="strategy-tags">{STRATEGIES.map(k => <option key={k} value={t(k)} />)}</datalist>
    </>
  )
}
