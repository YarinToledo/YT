import { SaxesParser } from 'saxes'

const base = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/'
const limit = 2_000_000
type Attr = Record<string, string>
type Read = (url: URL, init?: RequestInit) => Promise<Response>
export type FlexSnapshot = ReturnType<typeof parseStatement>

function scan(xml: string, open: (name: string, a: Attr, parent: string, path: string) => void, value?: (name: string, value: string) => void) {
  if (xml.length > limit || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('invalid_xml')
  const stack: string[] = []
  const parser = new SaxesParser({ xmlns: false })
  parser.on('opentag', (t: { name: string; attributes: Attr }) => {
      if (stack.length >= 16) throw new Error('invalid_xml')
      open(t.name, t.attributes, stack.at(-1) ?? '', stack.join('/'))
      stack.push(t.name)
  })
  parser.on('text', (t: string) => value?.(stack.at(-1) ?? '', t.trim()))
  parser.on('closetag', () => { stack.pop() })
  parser.write(xml).close()
}

const field = (v: string | undefined, max = 48) => {
  if (!v || v.length > max || /[\u0000-\u001f]/.test(v)) throw new Error('missing_field')
  return v
}
const num = (v?: string) => {
  if (!v || !/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v) || !Number.isFinite(Number(v))) throw new Error('invalid_number')
  return Number(v)
}
const maybe = (v?: string) => (v && v !== 'N/A' && v !== '--') ? num(v) : null
const day = (v?: string) => {
  const m = v?.match(/^(\d{4})-?(\d{2})-?(\d{2})$/)
  if (!m) throw new Error('invalid_date')
  const d = m.slice(1).join('-')
  if (new Date(d + 'T00:00:00Z').toISOString().slice(0,10) !== d) throw new Error('invalid_date')
  return d
}
const currency = (v?: string) => {
  if (!v || !/^(?:[A-Z]{3}|BASE_SUMMARY)$/.test(v)) throw new Error('invalid_currency')
  return v
}

export function parseStatement(xml: string, account: string) {
  const fills = new Map<string, { id: string; symbol: string; date: string; dateTime: string | null; side: 'BUY'|'SELL'; qty: number; price: number; currency: string; fee: number | null; feeCurrency: string | null; realized: number | null }>()
  const cash = new Map<string, { currency: string; opening: number | null; ending: number; depositsWithdrawals: number | null }>()
  const positions = new Map<string, { id: string; symbol: string; date: string | null; currency: string; qty: number; value: number; cost: number | null; costPrice: number | null; unrealized: number | null }>()
  let meta: { from: string; to: string } | undefined
  const seen = new Set<string>()
  const prefix = 'FlexQueryResponse/FlexStatements'
  scan(xml, (name, a, parent, path) => {
    if (!parent && name !== 'FlexQueryResponse') throw new Error('invalid_root')
    if (name === 'FlexStatement' && path === prefix) {
      if (meta || a.accountId !== account) throw new Error('unexpected_account')
      meta = { from: day(a.fromDate), to: day(a.toDate) }
      if (meta.from > meta.to) throw new Error('invalid_period')
    }
    if (path === prefix + '/FlexStatement' && ['Trades', 'OpenPositions', 'CashReport'].includes(name)) {
      if (seen.has(name)) throw new Error('duplicate_section')
      seen.add(name)
    }
    if (!path.startsWith(prefix + '/FlexStatement/')) return
    if (name === 'Trade' && parent === 'Trades') {
      if (a.levelOfDetail && !['EXECUTION','EXECUTIONS'].includes(a.levelOfDetail.toUpperCase())) throw new Error('unexpected_trade_level')
      const id = a.ibExecID ? 'exec:' + field(a.ibExecID) : 'trade:' + field(a.tradeID)
      const side = a.buySell?.toUpperCase()
      if (side !== 'BUY' && side !== 'SELL') throw new Error('invalid_trade_side')
      const row = { id, side: side as 'BUY'|'SELL', symbol: field(a.symbol), date: day(a.tradeDate), dateTime: a.dateTime ? field(a.dateTime) : null,
        qty: Math.abs(num(a.quantity)), price: num(a.tradePrice), currency: currency(a.currency),
        fee: maybe(a.ibCommission), feeCurrency: a.ibCommissionCurrency ? currency(a.ibCommissionCurrency) : null, realized: maybe(a.fifoPnlRealized) }
      const earlier = fills.get(id)
      if (earlier && JSON.stringify(earlier) !== JSON.stringify(row)) throw new Error('conflicting_execution')
      fills.set(id, row)
    }
    if (name === 'CashReportCurrency' && parent === 'CashReport') {
      const c = currency(a.currency)
      if (cash.has(c)) throw new Error('duplicate_cash_currency')
      cash.set(c, { currency: c, opening: maybe(a.startingCash), ending: num(a.endingCash), depositsWithdrawals: maybe(a.depositWithdrawals) })
    }
    if (name === 'OpenPosition' && parent === 'OpenPositions') {
      if (a.levelOfDetail && a.levelOfDetail.toUpperCase() !== 'SUMMARY') throw new Error('unexpected_position_level')
      const c = currency(a.currency)
      const symbol = field(a.symbol)
      const id = JSON.stringify([a.conid ? field(a.conid) : symbol, c, a.side ?? ''])
      if (positions.has(id)) throw new Error('ambiguous_position')
      positions.set(id, { id, symbol, currency: c, qty: num(a.position ?? a.quantity), value: num(a.positionValue),
        date: a.reportDate ? day(a.reportDate) : null, cost: maybe(a.costBasisMoney), costPrice: maybe(a.costBasisPrice), unrealized: maybe(a.fifoPnlUnrealized) })
    }
  })
  if (!meta || seen.size !== 3 || !cash.size) throw new Error('incomplete_report')
  return { ...meta, fills: [...fills.values()].sort((a,b) => (b.dateTime ?? b.date).localeCompare(a.dateTime ?? a.date) || a.id.localeCompare(b.id)),
    cash: [...cash.values()], positions: [...positions.values()] }
}

async function body(res: Response) {
  if (!res.ok || !res.body) throw new Error('broker_http_error')
  const reader = res.body.getReader()
  const decode = new TextDecoder('utf-8', { fatal: true })
  let size = 0, text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) throw new Error('report_too_large')
      text += decode.decode(value, { stream: true })
    }
    return text + decode.decode()
  } finally { await reader.cancel().catch(() => {}) }
}

function status(xml: string) {
  let code = '', state = '', reference = ''
  scan(xml, () => {}, (name,v) => {
    if (name === 'Status') state += v
    if (name === 'ErrorCode') code += v
    if (name === 'ReferenceCode') reference += v
  })
  return { state, code, reference }
}

export async function retrieve(config: { token: string; query: string; account: string }, read: Read = fetch, delay = (ms: number) => new Promise<void>(r => setTimeout(r, ms))) {
  if (!/^[\d]{1,64}$/.test(config.token) || !/^[\d]{1,32}$/.test(config.query) || !/^[A-Z0-9]{2,32}$/.test(config.account)) throw new Error('invalid_config')
  async function request(path: 'SendRequest'|'GetStatement', q: string) {
    const url = new URL(path, base)
    url.search = new URLSearchParams({ t: config.token, q, v: '3' }).toString()
    return body(await read(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(7000), headers: { 'User-Agent': 'TTT/1.0 (IBKR Flex)' } }))
  }
  const start = status(await request('SendRequest', config.query))
  if (start.state !== 'Success' || !/^\d{1,40}$/.test(start.reference)) throw new Error('broker_rejected')
  for (let i = 0; i < 4; i++) {
    await delay(1000 * (i + 1))
    const xml = await request('GetStatement', start.reference)
    const result = status(xml)
    if (!result.state) return parseStatement(xml, config.account)
    if (!['1018', '1019'].includes(result.code)) throw new Error('broker_rejected')
  }
  throw new Error('report_pending')
}
