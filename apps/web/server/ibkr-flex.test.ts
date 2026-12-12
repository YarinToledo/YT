import { test } from 'vitest'
import { parseStatement, retrieve } from './ibkr-flex'

const row = '<Trade ibExecID="E1" symbol="TEST" tradeDate="20261130" dateTime="20261130;102050" buySell="SELL" quantity="-2.5" tradePrice="12.3" currency="USD" ibCommission="-1" ibCommissionCurrency="USD" fifoPnlRealized="0"/>'
const cash = '<CashReport><CashReportCurrency currency="BASE_SUMMARY" endingCash="900.10" startingCash="1000" depositWithdrawals="0"/></CashReport>'
const xml = (trades = row, positions = '<OpenPositions/>', account = 'UTEST') => (
  `<?xml version="1.0"?><FlexQueryResponse><FlexStatements count="1"><FlexStatement accountId="${account}" fromDate="20261101" toDate="20261130">${cash}${positions}<Trades>${trades}</Trades></FlexStatement></FlexStatements></FlexQueryResponse>`
)
function check(condition: unknown): asserts condition { if (!condition) throw new Error('assertion failed') }
function rejects(run: () => unknown) {
  try { run() } catch { return }
  throw new Error('expected rejection')
}

test('statement keeps report dates, signed commission, zero P&L, and base currency distinct', () => {
  const s = parseStatement(xml(), 'UTEST')
  check(s.to === '2026-11-30' && s.from === '2026-11-01')
  check(s.positions.length === 0 && s.cash[0].currency === 'BASE_SUMMARY' && s.cash[0].ending === 900.10)
  check(s.fills[0].qty === 2.5 && s.fills[0].side === 'SELL' && s.fills[0].fee === -1 && s.fills[0].realized === 0)
})
test('re-reading a report neither accumulates nor duplicates an execution', () => {
  const report = xml(row + row + row.replace('E1','E2'))
  const a = parseStatement(report, 'UTEST'), b = parseStatement(report, 'UTEST')
  check(a.fills.length === 2 && JSON.stringify(a) === JSON.stringify(b))
  rejects(() => parseStatement(xml(row + row.replace('12.3','12.5')), 'UTEST'))
})
test('reject other accounts, incomplete or malformed reports and DTDs', () => {
  rejects(() => parseStatement(xml(row, '<OpenPositions/>', 'UOTHER'), 'UTEST'))
  rejects(() => parseStatement(xml().replace(cash, ''), 'UTEST'))
  rejects(() => parseStatement(xml().replace('</Trades>', ''), 'UTEST'))
  rejects(() => parseStatement('<!DOCTYPE test>' + xml(), 'UTEST'))
  rejects(() => parseStatement(xml(row.replace('ibExecID="E1"','')), 'UTEST'))
})
test('position summary with fractional quantity and no invented P&L', () => {
  const s = parseStatement(xml('', '<OpenPositions><OpenPosition symbol="TEST" currency="USD" position="1.25" positionValue="100" costBasisPrice="77" costBasisMoney="96.25" reportDate="20261130" levelOfDetail="SUMMARY"/></OpenPositions>'), 'UTEST')
  check(s.positions[0].qty === 1.25 && s.positions[0].cost === 96.25 && s.positions[0].unrealized === null)
})
test('read-only transport uses published fixed endpoints, ignores returned URL, and retries pending report', async () => {
  const calls: URL[] = []
  const response = [
    '<FlexStatementResponse><Status>Success</Status><ReferenceCode>123</ReferenceCode><url>https://invalid.example/</url></FlexStatementResponse>',
    '<FlexStatementResponse><Status>Warn</Status><ErrorCode>1019</ErrorCode></FlexStatementResponse>',
    xml(),
  ]
  const s = await retrieve({ token: '111', query: '222', account: 'UTEST' }, async (url, init) => {
    check(url.hostname === 'ndcdyn.interactivebrokers.com' && init?.redirect === 'error' && !init.method)
    calls.push(url)
    return new Response(response.shift())
  }, async () => {})
  check(calls.length === 3 && s.fills.length === 1 && calls[0].pathname.endsWith('/SendRequest') &&
    calls[1].pathname.endsWith('/GetStatement') && calls[1].searchParams.get('q') === '123')
})
