import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { EXAMPLE_N, LESSON_WIN, LESSON_WIN_KEYS } from '../lib/wilson'
import LessonWinRange from './LessonWinRange'

const strip = (h: string) => h.replace(/[⁦-⁩]/g, '')
const html = (p: number, n: number | null) => strip(renderToStaticMarkup(createElement(LangProvider, null, createElement(LessonWinRange, { p, n }))))

describe('the lessons’ win rates in the scanner get n and a Wilson range (in-product.md gap 6; spec §ד)', () => {
  it('the figures are the lessons’: SC Swing 56% over 53 trades; Day After 61% with no n', () => {
    expect(LESSON_WIN).toEqual({ scSwing: { p: 0.56, n: 53 }, dayAfter: { p: 0.61, n: null } })
    expect(EXAMPLE_N).toEqual([20, 50, 100])
  })
  it('with n: the range and n, as in the analytics (WinRange)', () => {
    expect(html(0.56, 53)).toContain('range 43%–69% · n=53')
    expect(html(0.56, 53)).not.toContain('small sample')
  })
  it('without n: "n not known", with the range at n = 20, 50 and 100 (the spec’s fixed wording)', () => {
    const h = html(0.56, null)
    expect(h).toContain('n not known. For example, at n=20 the range is 35%–75%, at n=50 42%–69%, at n=100 46%–65%.')
    expect(html(0.61, null)).toContain('at n=20 the range is 40%–79%, at n=50 47%–73%, at n=100 51%–70%.')
  })
  it('the scanner’s strategy rules show it under the strategies that have a lesson win rate', () => {
    const src = readFileSync(new URL('./StrategyScanCard.tsx', import.meta.url), 'utf8')
    expect(src).toContain('{LESSON_WIN[s] && <LessonWinRange p={LESSON_WIN[s]!.p} n={LESSON_WIN[s]!.n} />}')
  })
  it('every text has Hebrew', () => {
    for (const k of LESSON_WIN_KEYS) expect(translate('he', k), k).not.toBe(translate('en', k))
  })
})
