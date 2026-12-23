// Generated from src/lib/compute51.ts by scripts/compute51.mjs.

// src/lib/shareClass.ts
var SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/;
var isSymbol = (s) => typeof s === "string" && SYMBOL_RE.test(s);
function toAppSymbol(s) {
  return s.replace(/\[[^\]]*\]/g, "").trim().toUpperCase().replace(/\s+/g, " ").replace(/[\s/-]/g, ".");
}
var SAME_COMPANY = Object.freeze({
  GOOG: "GOOGL",
  "BRK.A": "BRK.B",
  FOX: "FOXA",
  NWS: "NWSA",
  UA: "UAA",
  "BF.A": "BF.B",
  "HEI.A": "HEI",
  "LEN.B": "LEN",
  "MOG.B": "MOG.A",
  LBRDA: "LBRDK",
  FWONA: "FWONK",
  ZG: "Z",
  "BIO.B": "BIO",
  "UHAL.B": "UHAL",
  "GEF.B": "GEF",
  "CWEN.A": "CWEN"
});
function companyKey(s) {
  const k = toAppSymbol(s);
  return SAME_COMPANY[k] ?? k;
}

// src/lib/allocation.ts
function buildPlan(p) {
  const { model } = p;
  const tol = p.tolerance ?? 0.01;
  const base = Math.max(0, p.equity) * model.basePct / 100;
  const coreKeys = new Set(model.core.map((c) => companyKey(c.symbol)));
  const prof = (s) => p.profiles?.[s] ?? p.profiles?.[companyKey(s)];
  const isSmall = (s) => {
    const mc = prof(s)?.marketCap;
    return mc != null && mc > 0 && mc < model.smallCapUnder;
  };
  const used = /* @__PURE__ */ new Set();
  const row = (symbol, kind, targetPct) => {
    const k = companyKey(symbol);
    used.add(k);
    const h = p.holdings.get(k);
    const held = h?.value ?? 0;
    const heldPct = base > 0 ? held / base : 0;
    const target = targetPct == null ? null : base * targetPct / 100;
    const diff = target == null ? null : held - target;
    const price = h?.price ?? p.prices[symbol] ?? null;
    let shares = null;
    if (diff != null && diff < 0 && price && price > 0) {
      const raw = -diff / price;
      shares = p.fractional ? Math.round(raw * 100) / 100 : Math.floor(raw);
    }
    const small = kind !== "core" && isSmall(symbol);
    const cap = kind === "core" ? null : small ? model.smallCapPct : model.maxStockPct;
    const overCap = cap != null && heldPct > cap / 100 + 1e-9 ? cap : null;
    let status;
    if (kind === "other") status = overCap != null ? "over" : "outside";
    else if (held <= 0) status = "missing";
    else if (overCap != null || target != null && base > 0 && diff / base > tol) status = "over";
    else if (target != null && base > 0 && diff / base < -tol) status = "under";
    else status = "ok";
    return { symbol: h?.symbol ?? symbol, kind, targetPct, target, held, heldPct, diff, shares, status, overCap, sector: prof(symbol)?.sector ?? null, smallCap: small };
  };
  const rows = model.core.map((c) => row(c.symbol, "core", c.pct));
  if (p.stockTargets) {
    for (const [s, pct2] of Object.entries(p.stockTargets)) {
      if (used.has(companyKey(s)) || coreKeys.has(companyKey(s)) || !Number.isFinite(pct2)) continue;
      rows.push(row(s, "stock", pct2));
    }
  } else {
    for (const s of p.top10) {
      if (used.has(companyKey(s)) || coreKeys.has(companyKey(s))) continue;
      rows.push(row(s, "stock", isSmall(s) ? Math.min(model.stockPct, model.smallCapPct) : model.stockPct));
    }
  }
  for (const [k, h] of [...p.holdings.entries()].sort((a, b) => b[1].value - a[1].value)) if (!used.has(k)) rows.push(row(h.symbol, "other", null));
  const plannedPct = rows.reduce((s, r) => s + (r.targetPct ?? 0), 0);
  const optionsPct = p.stockTargets ? model.optionsPct ?? 0 : 0;
  const stocks = rows.filter((r) => r.kind !== "core" && r.held > 0);
  const bySector = /* @__PURE__ */ new Map();
  for (const r of stocks) if (r.sector) bySector.set(r.sector, (bySector.get(r.sector) ?? 0) + r.heldPct);
  return {
    base,
    rows,
    plannedPct,
    optionsPct,
    heldTotal: rows.reduce((s, r) => s + r.held, 0),
    unplannedPct: 100 - plannedPct - optionsPct,
    sectors: [...bySector.entries()].sort((a, b) => b[1] - a[1]).map(([sector, pct2]) => ({ sector, pct: pct2, over: pct2 > model.maxSectorPct / 100 + 1e-9 })),
    unknownProfiles: stocks.filter((r) => !prof(r.symbol)).length
  };
}

// src/lib/ltTypes.ts
var inputEstimates = (i) => i.estimates?.length ? i.estimates : [i.fy1, i.fy2].filter((e) => !!e);
var GRADES = Object.freeze(["F", "D-", "D", "D+", "C-", "C", "C+", "B-", "B", "B+", "A-", "A", "A+"]);
var gradeRank = (g) => g == null ? -1 : GRADES.indexOf(g);
var MARKET_DROP_WINDOW_DAYS = 5 * 366;
var emptyPins = () => ({ include: [], exclude: [], conviction: [] });

// src/lib/ltCriteria.ts
var PROF_KEYS = ["gm", "om", "nm", "ocfm", "roe", "roa"];
var GROWTH_KEYS = ["revY", "revQ", "epsY", "fcfY"];
var VAL_KEYS = ["pe", "ps"];
var CRITERIA_SOURCES = Object.freeze({
  v: "A: config format version (spec \xA72.3)",
  "cap.mode": "find-stocks-1@01:17; find-stocks-1@10:12; find-stocks-2@01:27\u201301:49; opra-2@02:49",
  "cap.min": "find-stocks-1@01:17; find-stocks-1@10:12; opra-2@02:49",
  "cap.preferredMin": "find-stocks-1@02:12\u201302:30; find-stocks-2@01:27\u201301:49",
  "cap.preferredMode": "find-stocks-2@01:27\u201301:49",
  "cap.smallUnder": "risk-diversification@02:54\u201303:11",
  "profit.mode": "find-stocks-2@01:50\u201303:45",
  "profit.maxUnprofitableWeightPct": "find-stocks-2@01:50\u201303:45",
  "prof.mode": "find-stocks-1@02:40\u201304:04; invest-summary frames 08-30, 13-15 (NVDA analysed with Valuation F)",
  "prof.minGrade": "find-stocks-1@02:40\u201304:04",
  "prof.keys": "A: ocfm stands in for levered FCF margin; profitability@10:14\u201310:39; profitability@12:15; invest-edu@21:47; opra-1@05:58\u201306:24",
  "growth.mode": "find-stocks-1@02:40\u201304:04; invest-summary frames 08-30, 13-15",
  "growth.minGrade": "find-stocks-1@02:40\u201304:04",
  "growth.keys": "A: forward revenue growth has no data source yet; growth@02:18\u201302:40; opra-1@05:41",
  "val.mode": "find-stocks-1@02:40\u201304:04; invest-summary frames 08-30, 13-15",
  "val.minGrade": "find-stocks-1@03:08\u201303:34",
  "val.keys": "find-stocks-1@03:08\u201303:34; find-stocks-2@10:29\u201310:48",
  "val.weights": "A",
  "quant.mode": "find-stocks-1@02:40\u201304:04; opra-2@09:32",
  "quant.min": "find-stocks-1@02:40\u201304:04",
  "signals.momentum": "find-stocks-1@04:04\u201304:23; opra-1@06:37; growth@05:23\u201305:47",
  "signals.epsRevisions": "find-stocks-1@04:04\u201304:23",
  "sector.mode": "profitability@10:14\u201310:39; growth@02:18\u201302:40; opra-1@05:41",
  "sector.benchmark": "profitability@10:14\u201310:39; growth@02:18\u201302:40",
  "sector.minShareAboveMedian": "A",
  "sector.maxPeerSizeRatio": "financial-reports@25:51\u201326:12",
  "fwd.mode": "future-earnings@02:12\u201302:45; invest-edu@30:41\u201332:17; opra-1@03:08\u201303:20",
  "fwd.consensusOnly": "A; future-earnings@01:24\u201301:55",
  "peVsSector.mode": "invest-summary@08:35\u201309:57; opra-1@04:56\u201305:03",
  "peVsSector.preferNonGaap": "invest-summary@08:35\u201309:31",
  "peVsSector.allowPremiumIfGrowthAbove": "invest-summary@08:35\u201309:57",
  "debt.mode": "invest-summary@10:04\u201310:29; opra-2@02:37\u201302:49",
  "debt.maxDebtToCap": "growth@03:50\u201304:32",
  "debt.flagNetDebtAboveCap": "invest-summary@15:30\u201316:31",
  "ocfNi.mode": "opra-2@05:53\u201307:02; invest-summary@06:19\u201308:13; financial-reports@19:00\u201320:25",
  "ocfNi.min": "A; invest-summary@06:55\u201307:10 (NVDA 0.94 accepted)",
  "current.mode": "financial-reports@27:47\u201328:01",
  "current.min": "financial-reports@27:47\u201328:01",
  "current.flagAbove": "financial-reports@15:02\u201315:21 (too much cash is a flag, no number given)",
  "quick.mode": "financial-reports@28:28\u201328:52",
  "quick.min": "financial-reports@28:28\u201328:52",
  "trend.mode": "invest-summary@03:42\u201304:55; profitability@11:34\u201312:06",
  "trend.period": "invest-summary@03:42\u201304:55",
  "trend.minYears": "A; invest-summary@03:42\u201304:55",
  "trend.maxRevenueDownYears": "invest-summary@03:42\u201304:55",
  "trend.flagMarginDropPts": "A; invest-edu@06:45\u201308:07; profitability@04:05\u201304:35",
  "trend.flagYoYJumpPct": "A; invest-edu@08:12\u201309:37; financial-reports@20:42\u201320:59",
  "trend.positiveNetCashChange": "invest-summary@06:19\u201308:13",
  "trend.buybacksArePlus": "opra-2@07:45\u201308:14",
  "value.mode": "invest-summary@02:27\u201302:31; invest-summary@03:01",
  "value.years": "invest-summary@00:19\u201303:07",
  "value.minMarginPct": "invest-summary@02:27\u201302:36",
  "value.preferredMarginPct": "invest-summary@02:27\u201302:31",
  "value.checkAt": "invest-summary@01:31\u201301:52",
  "value.exitPe": "invest-summary@01:31\u201301:52; invest-summary@01:36\u201302:25",
  "value.conservativeDeltas": "invest-summary@01:36\u201302:25",
  "value.epsBasis": "A: inferred from EPS 11.93 (NVDA FY2024 GAAP diluted); invest-summary@08:35\u201309:31 prefers non-GAAP for P/E",
  "value.growthBasis": "invest-summary@00:48\u201301:01",
  "value.discountBasis": "invest-summary@01:09\u201301:26",
  "value.marginDefinition": "invest-summary@02:27\u201302:36",
  "value.fallbackWaccPct": "A; invest-summary@01:09\u201301:26 (10.17% on screen)",
  "analysts.mode": "future-earnings@01:24\u201301:55; invest-summary@17:25\u201317:34",
  "analysts.warnUnder": "future-earnings@01:24\u201301:55; invest-summary@17:25\u201317:34",
  "analysts.cautionUnder": "future-earnings@01:24\u201301:55; invest-summary@17:25\u201317:34",
  "analysts.cautionMode": "future-earnings@01:24\u201301:55",
  "analysts.ignoreSingle": "future-earnings@01:24\u201301:55",
  "articles.mode": "invest-summary@13:37\u201313:44",
  "articles.minTotal": "invest-summary@13:37\u201313:44 (invest-edu@19:41 said 5)",
  "articles.minBullish": "invest-summary@13:37\u201313:44",
  "articles.minBearish": "invest-summary@13:37\u201313:44",
  "thesis.mode": "invest-edu@00:00\u201301:57",
  "guidance.mode": "financial-reports@01:45\u201302:37",
  "ratingSites.mode": "invest-edu@26:57\u201327:17",
  "dividend.mode": "opra-2@03:02; growth@03:28\u201305:10",
  "stats.minSectorN": "A",
  "stats.peMax": "A",
  "stats.maxPriceAgeSessions": "A",
  "stats.scale": "A",
  "stats.saMedianMaxDays": "A",
  "portfolio.etfs": "risk-diversification@01:03\u201302:29",
  "portfolio.slots": "risk-diversification@01:03\u201302:29",
  "portfolio.stockPct": "risk-diversification@01:03\u201302:29",
  "portfolio.convictionPctMin": "risk-diversification@02:41\u201302:52",
  "portfolio.convictionPctMax": "risk-diversification@02:41\u201302:52",
  "portfolio.smallCapPctMin": "risk-diversification@02:54\u201303:11",
  "portfolio.smallCapPctMax": "risk-diversification@02:54\u201303:11",
  "portfolio.maxSectorPct": "risk-diversification@04:11\u201304:32 (spread required, no cap given)",
  "portfolio.requireSectorSpread": "risk-diversification@04:11\u201304:32",
  "portfolio.optionsPctMin": "risk-diversification@04:34\u201305:21",
  "portfolio.optionsPctMax": "risk-diversification@04:34\u201305:21",
  "portfolio.stockSleevePctOfTotal": "risk-diversification@00:07\u201300:55 (personal, no number)",
  "portfolio.cashPct": "A: no cash rule in the lessons",
  "options.type": "risk-diversification@04:34\u201305:21",
  "options.moneyness": "risk-diversification@04:34\u201305:21",
  "options.preferFartherExpiry": "opra-2@00:51\u201301:10",
  "options.minConvictionMovePct": "options-example@03:24\u201303:30",
  "review.topTen.enabled": "top10@04:06\u201304:37",
  "review.topTen.monthDay": "top10@04:06\u201304:37; top10@06:01\u201306:11",
  "review.topTen.sourceEtf": "top10@04:06\u201304:37",
  "review.topTen.count": "top10@04:06\u201304:37",
  "review.topTen.weighting": "lesson3-strategies@1:13:54\u20131:14:47",
  "review.topTen.mergeShareClasses": "top10@09:13\u201309:17; lesson3-strategies@1:13:54\u20131:14:47",
  "review.minHoldingYears": "invest-edu@34:46",
  "review.recheckEstimates": "future-earnings@01:11",
  "review.cadenceDays": "A: no review cadence in the lessons",
  "review.stopLossPct": "A: no stop-loss rule in the lessons",
  "review.sellAtFairValue": "A: never stated in the lessons"
});
var LT_CRITERIA_V2 = {
  v: 2,
  cap: { mode: "gate", min: 3e8, preferredMin: 2e9, preferredMode: "score", smallUnder: 1e9 },
  profit: { mode: "score", maxUnprofitableWeightPct: 10 },
  prof: { mode: "info", minGrade: "B+", keys: ["gm", "om", "nm", "roe", "roa", "ocfm"] },
  growth: { mode: "info", minGrade: "B+", keys: ["revY", "epsY"] },
  val: { mode: "info", minGrade: "A-", keys: ["pe", "ps"], weights: [2, 1] },
  quant: { mode: "info", min: 4.5 },
  signals: { momentum: false, epsRevisions: true, chart: true },
  sector: { mode: "score", benchmark: "sector_median", minShareAboveMedian: 0.5, maxPeerSizeRatio: null },
  netMargin: { mode: "score" },
  ltg: { mode: "score" },
  peg: { mode: "score", basis: "non_gaap_fwd" },
  fwd: { mode: "score", consensusOnly: true },
  fwdPath: { mode: "info", focusYears: 2, ignoreYearUnder: 5 },
  peVsSector: { mode: "info", preferNonGaap: true, allowPremiumIfGrowthAbove: true, goodAbsolutePe: 10 },
  gaapGap: { mode: "score", flagPct: 20 },
  debt: { mode: "score", basis: "net", maxDebtToCap: 0.1, flagNetDebtAboveCap: true, flagDebtAboveCash: true },
  ocfNi: { mode: "score", min: 0.9 },
  current: { mode: "score", min: 1, flagAbove: null },
  quick: { mode: "score", min: 1 },
  trend: { mode: "score", period: "annual_plus_ttm", minYears: 5, maxRevenueDownYears: 1, flagMarginDropPts: 1, flagYoYJumpPct: 50, positiveNetCashChange: true, buybacksArePlus: true },
  value: {
    mode: "gate",
    method: "eps5y_pe_wacc",
    years: 5,
    minMarginPct: 40,
    preferredMarginPct: 50,
    checkAt: "mid",
    exitPe: "midpoint_trailing_forward",
    conservativeDeltas: [5, 10],
    epsBasis: "gaap_ttm",
    growthBasis: "sa_eps_fwd_long_term_3_5y_cagr",
    discountBasis: "wacc",
    marginDefinition: "fair_over_price_minus_one",
    fallbackWaccPct: 10,
    secondWay: { mode: "info", epsYear: "latest_covered", roundYears: 0.1 }
  },
  analysts: { mode: "gate", warnUnder: 5, cautionUnder: 10, cautionMode: "score", ignoreSingle: true },
  articles: { mode: "gate", minTotal: 4, minBullish: 2, minBearish: 2 },
  thesis: { mode: "score", requireRisks: true },
  riskFlags: { mode: "info", country: true, cyclical: true },
  guidance: { mode: "info" },
  ratingSites: { mode: "info" },
  dividend: { mode: "info" },
  stats: { minSectorN: 8, peMax: 500, maxPriceAgeSessions: 10, scale: "even13", saMedianMaxDays: 120 },
  portfolio: {
    etfs: [{ symbol: "QQQ", pct: 15 }, { symbol: "SPY", pct: 15 }, { symbol: "IWM", pct: 10 }, { symbol: "SMH", pct: 10 }],
    slots: 10,
    stockPct: 5,
    convictionPctMin: 6,
    convictionPctMax: 7,
    smallCapPctMin: 2.5,
    smallCapPctMax: 3,
    maxSectorPct: null,
    requireSectorSpread: true,
    requireNonTech: true,
    optionsPctMin: 15,
    optionsPctMax: 20,
    stockSleevePctOfTotal: null,
    riskBands: [30, 50],
    maxDrawdownPct: null,
    cashPct: null
  },
  options: {
    type: "call",
    moneyness: "slightly_otm",
    preferFartherExpiry: true,
    minConvictionMovePct: 100,
    longDated: {
      mode: "score",
      buyOnly: true,
      requireLongTermPass: true,
      minDaysToExpiry: 365,
      expiry: "farthest_available",
      minStrikeAbovePct: 0,
      maxStrikeAbovePct: 15,
      minPotentialPct: 100
    },
    exit: { mode: "info", lossAlertPct: 50, sellOnlyOnFundamentalChange: true, expiryReminderDays: 30, profitTargetPct: null },
    sizing: { contractsDefault: 1, maxPremiumPctOfPortfolio: null }
  },
  review: {
    topTen: { enabled: true, monthDay: "01-01", sourceEtf: "QQQ", count: 10, weighting: "equal", mergeShareClasses: true, maxPe: 30, reequalize: "optional" },
    minHoldingYears: 1,
    recheckEstimates: true,
    cadenceDays: null,
    stopLossPct: null,
    sellAtFairValue: false,
    trim: { mode: "info", peAbove: 30, minGainPct: null },
    addOnDrop: { mode: "info", index: "QQQ", stepPctMin: 10, stepPctMax: 15 },
    evaluationPeriod: "year"
  }
};
var SOURCES_V2_NEW = {
  v: "A: config format version (invest3-merged \xA72.1)",
  "signals.epsRevisions": 'invest-workshop-1@1:18:54\u20131:19:27 (INFO display only: "give it weight, not too big")',
  "signals.chart": 'invest-workshop-1@1:27:58\u20131:28:07 (no direction rule; momentum "is the past", invest-workshop-1@1:00:21\u20131:00:24)',
  "netMargin.mode": "invest-workshop-1@0:58:45\u20130:59:16; invest-workshop-1@1:25:03\u20131:25:17; invest-workshop-1@1:34:02\u20131:34:12; invest-workshop-2@0:10:54\u20130:11:17; invest-workshop-2@1:32:38\u20131:33:01",
  "ltg.mode": "invest-workshop-1@0:56:50\u20130:57:33; invest-workshop-1@1:14:53\u20131:15:11; invest-workshop-1@1:33:42\u20131:33:53; invest-workshop-2@0:09:16\u20130:10:18",
  "peg.mode": "invest-workshop-1@0:52:44\u20130:55:05; invest-workshop-1@1:14:00\u20131:14:27; invest-workshop-1@1:33:21\u20131:33:31; invest-workshop-2@1:33:59\u20131:34:17 (score, not gate: MHO had no PEG, invest-workshop-2@0:08:55\u20130:09:15)",
  "peg.basis": 'invest-workshop-2@1:33:59\u20131:34:17 (fr 1-34-00 "PEG Non-GAAP (FWD)"); invest-workshop-1@0:52:44\u20130:55:05',
  "fwdPath.mode": "invest-workshop-1@1:00:28\u20131:01:47; invest-workshop-1@1:09:55\u20131:10:43; invest-workshop-1@1:32:30\u20131:32:52 (info: applied inconsistently)",
  "fwdPath.focusYears": "invest-workshop-1@1:00:28\u20131:01:47; invest-workshop-1@1:07:59\u20131:08:30",
  "fwdPath.ignoreYearUnder": "invest-workshop-2@1:37:38\u20131:38:45; invest-workshop-1@1:26:13\u20131:26:21; lesson5-options@1:25:04\u20131:25:17",
  "peVsSector.goodAbsolutePe": "invest-workshop-2@0:04:35\u20130:04:47 (INFO anchor)",
  "gaapGap.mode": "invest-workshop-2@0:07:58\u20130:08:18; invest-workshop-2@0:25:41\u20130:26:31; invest-workshop-1@1:33:00\u20131:33:19",
  "gaapGap.flagPct": "A; invest-workshop-2@0:25:41\u20130:26:31 (AAL 51.9% flagged, MHO 3.0% not); invest-workshop-1@1:33:00\u20131:33:19 (BABA 26.9%)",
  "debt.basis": "invest-workshop-2@0:04:52\u20130:05:23 (MHO judged net of cash)",
  "debt.maxDebtToCap": 'A; growth@04:17\u201304:32 (4% "good"); invest-workshop-1@0:42:06\u20130:43:25 (AAPL 4.08%, AMZN net 6.7% acceptable); invest-workshop-2@0:21:38\u20130:22:19 (AAL net 323%)',
  "debt.flagDebtAboveCash": "invest-workshop-1@0:42:21\u20130:42:50",
  "value.method": "invest-summary@00:19\u201303:07 (unchanged primary method)",
  "value.secondWay.mode": "lesson5-options@1:18:18\u20131:21:31; lesson5-options@1:22:28\u20131:25:04 (sheet fr 1-19-30, 1-23-30)",
  "value.secondWay.epsYear": "A: the latest estimate year with \u2265 analysts.warnUnder analysts; lesson5-options@1:24:34\u20131:25:17",
  "value.secondWay.roundYears": "A: reproduces the typed 2.2 and 2.3 (fr 1-19-30, 1-23-30); lesson5-options@1:18:18\u20131:21:31",
  "thesis.requireRisks": "invest-workshop-1@1:27:47\u20131:27:57; invest-workshop-1@1:43:33\u20131:43:48; invest-workshop-2@0:14:52\u20130:15:12",
  "riskFlags.mode": 'invest-workshop-2@1:34:46\u20131:36:17 (manual flags, "a personal decision")',
  "riskFlags.country": "invest-workshop-1@1:26:43\u20131:27:08; invest-workshop-2@1:34:46\u20131:36:17",
  "riskFlags.cyclical": "lesson5-options@1:46:56\u20131:49:30",
  "portfolio.requireNonTech": "invest-workshop-2@1:46:32\u20131:47:07; invest-workshop-2@1:48:39\u20131:48:43",
  "portfolio.riskBands": "invest-workshop-2@0:57:52\u20130:58:09",
  "portfolio.maxDrawdownPct": "invest-workshop-2@1:53:10\u20131:53:41; invest-workshop-2@0:58:39\u20130:59:09 (user input)",
  "options.longDated.mode": "lesson5-options@1:16:42\u20131:26:06",
  "options.longDated.buyOnly": "lesson5-options@0:11:42\u20130:11:49; lesson5-options@0:57:19\u20130:57:46; lesson5-options@0:40:18\u20130:40:24",
  "options.longDated.requireLongTermPass": "lesson5-options@1:37:08\u20131:37:26 (slide fr 1-16-45)",
  "options.longDated.minDaysToExpiry": `lesson5-options@1:16:42\u20131:16:47 (the slide's "half a year", fr 1-16-45, is the looser variant)`,
  "options.longDated.expiry": "lesson5-options@1:19:45; lesson5-options@1:22:49\u20131:22:55; lesson5-options@1:35:33\u20131:35:37",
  "options.longDated.minStrikeAbovePct": "lesson5-options@1:19:57\u20131:20:04; lesson5-options@1:34:19",
  "options.longDated.maxStrikeAbovePct": "A: the observed 0\u201314% (MU +14.04%, AAPL +9.20%); lesson5-options@1:19:45\u20131:20:12; lesson5-options@1:22:49\u20131:23:13",
  "options.longDated.minPotentialPct": "options-example@03:24\u201303:30; lesson5-options@1:24:11\u20131:24:16",
  "options.exit.mode": "lesson5-options@1:51:54\u20131:52:37",
  "options.exit.lossAlertPct": "lesson5-options@1:51:54\u20131:52:30",
  "options.exit.sellOnlyOnFundamentalChange": "lesson5-options@1:52:16\u20131:52:18",
  "options.exit.expiryReminderDays": "A; lesson5-options@0:21:38\u20130:21:49; lesson5-options@1:36:39\u20131:36:46",
  "options.exit.profitTargetPct": "A: not taught, he holds winners; lesson5-options@1:38:57\u20131:39:14",
  "options.sizing.contractsDefault": "A: observed one contract per name; lesson5-options@1:49:30\u20131:50:03",
  "options.sizing.maxPremiumPctOfPortfolio": "A: not taught; lesson5-options@1:49:30\u20131:50:03",
  "review.topTen.maxPe": "invest-workshop-2@0:50:41\u20130:51:05; invest-workshop-2@0:51:59\u20130:52:15",
  "review.topTen.reequalize": "invest-workshop-2@0:54:20\u20130:54:33; invest-workshop-2@0:54:48\u20130:54:54",
  "review.trim.mode": "invest-workshop-2@1:48:52\u20131:50:12",
  "review.trim.peAbove": 'A: the only P/E ceiling taught (invest-workshop-2@0:50:41\u20130:51:05); his "astronomical" examples were 56 and 70+ (invest-workshop-2@0:48:25\u20130:49:22)',
  "review.trim.minGainPct": 'invest-workshop-2@1:48:52\u20131:50:12 ("large gains", no number)',
  "review.addOnDrop.mode": "invest-workshop-2@1:54:15\u20131:54:34",
  "review.addOnDrop.index": 'A: the Top-10 source ETF; invest-workshop-2@1:54:15\u20131:54:34 says only "the market"',
  "review.addOnDrop.stepPctMin": "invest-workshop-2@1:54:15\u20131:54:34",
  "review.addOnDrop.stepPctMax": "invest-workshop-2@1:54:15\u20131:54:34",
  "review.evaluationPeriod": "invest-workshop-2@1:23:16\u20131:23:24"
};
var SOURCES_V2_ADDED = {
  "cap.preferredMin": "invest-workshop-1@1:36:24\u20131:36:29 ($2B in both screeners; W2's $2.5B is a screen example, invest-workshop-2@1:30:17\u20131:30:26)",
  "prof.mode": "invest-workshop-1@1:36:45\u20131:36:57; invest-workshop-2@0:05:35\u20130:05:46 (not gates)",
  "growth.mode": "invest-workshop-1@1:36:45\u20131:36:57; invest-workshop-2@0:05:35\u20130:05:46 (not gates)",
  "val.mode": "invest-workshop-1@1:36:45\u20131:36:57; invest-workshop-2@0:05:35\u20130:05:46 (not gates)",
  "quant.mode": "invest-workshop-1@1:36:45\u20131:36:57; invest-workshop-2@0:05:35\u20130:05:46 (not gates)",
  "signals.momentum": 'invest-workshop-1@0:59:57\u20131:00:24 ("this is the past")',
  "profit.maxUnprofitableWeightPct": "invest-workshop-2@1:46:14\u20131:46:32 (no number; 10 stays)",
  "debt.mode": "invest-workshop-1@0:42:06\u20130:43:25; invest-workshop-2@0:21:38\u20130:22:19 (flag, never a veto)",
  "current.mode": "invest-workshop-1@0:34:06\u20130:34:48 (0.985 accepted, so a warning only)",
  "current.min": "invest-workshop-1@0:34:06\u20130:34:48",
  "value.minMarginPct": "lesson5-options@1:18:18\u20131:21:31 (sheet E9 40%, fr 1-19-30)",
  "value.marginDefinition": "lesson5-options@1:18:18\u20131:21:31 (fr 1-19-30)",
  "value.growthBasis": "invest-workshop-1@0:56:50\u20130:57:33; invest-workshop-1@1:14:53\u20131:15:11 (annual rate)",
  "analysts.warnUnder": "invest-workshop-2@1:38:01\u20131:38:24; lesson5-options@1:25:04\u20131:25:17",
  "analysts.ignoreSingle": "invest-workshop-1@1:26:13\u20131:26:21",
  "articles.minTotal": "invest-workshop-1@1:28:15\u20131:28:33; invest-workshop-2@1:29:04\u20131:29:06",
  "articles.minBullish": "invest-workshop-1@1:28:15\u20131:28:33; invest-workshop-2@1:29:04\u20131:29:06",
  "articles.minBearish": "invest-workshop-1@1:28:15\u20131:28:33; invest-workshop-2@1:29:04\u20131:29:06",
  "thesis.mode": "invest-workshop-1@1:27:47\u20131:27:57; invest-workshop-2@0:01:57\u20130:03:12",
  "guidance.mode": "invest-workshop-1@0:08:50\u20130:10:37 (enters through forward estimates); invest-workshop-2@1:32:41\u20131:32:51",
  "portfolio.requireSectorSpread": "invest-workshop-2@1:46:32\u20131:47:07",
  "options.moneyness": "lesson5-options@1:19:57\u20131:20:04; lesson5-options@1:34:19",
  "options.preferFartherExpiry": "lesson5-options@1:35:33\u20131:35:37",
  "options.minConvictionMovePct": "lesson5-options@1:24:11\u20131:24:16",
  "review.minHoldingYears": "invest-workshop-1@1:19:31\u20131:19:37",
  "review.topTen.weighting": "invest-workshop-2@0:33:28\u20130:33:50 (10% each)",
  "review.topTen.mergeShareClasses": "the Dec 2023 sheet counted GOOG and GOOGL separately (fr 45-30, 38-15); lesson3 (later) merges them, so it stays true",
  "review.stopLossPct": `invest-workshop-2@1:51:57\u20131:52:34 (no stop for investments; "just don't touch")`
};
var CRITERIA_SOURCES_V2 = Object.freeze((() => {
  const out = { ...CRITERIA_SOURCES, ...SOURCES_V2_NEW };
  for (const [p, add] of Object.entries(SOURCES_V2_ADDED)) out[p] = out[p] ? `${out[p]}; ${add}` : add;
  return out;
})());
var isPlainObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
var MODES = ["gate", "score", "info", "off"];
var mode = (x) => typeof x === "string" && MODES.includes(x);
var num = (lo, hi) => (x) => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
var int = (lo, hi) => (x) => num(lo, hi)(x) && Number.isInteger(x);
var bool = (x) => typeof x === "boolean";
var nullOr = (c) => (x) => x === null || c(x);
var oneOf = (...vals) => (x) => vals.includes(x);
var grade = (x) => typeof x === "string" && GRADES.includes(x);
var keyList = (allowed) => (x) => Array.isArray(x) && x.length > 0 && new Set(x).size === x.length && x.every((k) => typeof k === "string" && allowed.includes(k));
var pct = num(0, 100);
var MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
var monthDay = (x) => {
  if (typeof x !== "string" || !/^\d{2}-\d{2}$/.test(x)) return false;
  const m = Number(x.slice(0, 2)), d = Number(x.slice(3));
  return m >= 1 && m <= 12 && d >= 1 && d <= MONTH_DAYS[m - 1];
};
var etfList = (x) => Array.isArray(x) && x.length <= 12 && x.every((e) => isPlainObject(e) && Object.keys(e).length === 2 && isSymbol(e.symbol) && pct(e.pct)) && new Set(x.map((e) => e.symbol)).size === x.length;
var CHECKS_V1 = {
  v: oneOf(1),
  "cap.mode": mode,
  "cap.min": num(0, 1e13),
  "cap.preferredMin": num(0, 1e13),
  "cap.preferredMode": mode,
  "cap.smallUnder": num(0, 1e13),
  "profit.mode": mode,
  "profit.maxUnprofitableWeightPct": pct,
  "prof.mode": mode,
  "prof.minGrade": grade,
  "prof.keys": keyList(PROF_KEYS),
  "growth.mode": mode,
  "growth.minGrade": grade,
  "growth.keys": keyList(GROWTH_KEYS),
  "val.mode": mode,
  "val.minGrade": grade,
  "val.keys": keyList(VAL_KEYS),
  "val.weights": (x) => Array.isArray(x) && x.length > 0 && x.every((w) => num(0.01, 10)(w)),
  "quant.mode": mode,
  "quant.min": num(1, 5),
  "signals.momentum": bool,
  "signals.epsRevisions": bool,
  "sector.mode": mode,
  "sector.benchmark": oneOf("sector_median"),
  "sector.minShareAboveMedian": num(0, 1),
  "sector.maxPeerSizeRatio": nullOr(num(1, 1e3)),
  "fwd.mode": mode,
  "fwd.consensusOnly": bool,
  "peVsSector.mode": mode,
  "peVsSector.preferNonGaap": bool,
  "peVsSector.allowPremiumIfGrowthAbove": bool,
  "debt.mode": mode,
  "debt.maxDebtToCap": num(0, 10),
  "debt.flagNetDebtAboveCap": bool,
  "ocfNi.mode": mode,
  "ocfNi.min": num(0, 10),
  "current.mode": mode,
  "current.min": num(0, 20),
  "current.flagAbove": nullOr(num(0, 100)),
  "quick.mode": mode,
  "quick.min": num(0, 20),
  "trend.mode": mode,
  "trend.period": oneOf("annual_plus_ttm"),
  "trend.minYears": int(1, 10),
  "trend.maxRevenueDownYears": int(0, 10),
  "trend.flagMarginDropPts": num(0, 100),
  "trend.flagYoYJumpPct": num(0, 1e3),
  "trend.positiveNetCashChange": bool,
  "trend.buybacksArePlus": bool,
  "value.mode": mode,
  "value.years": int(1, 30),
  "value.minMarginPct": num(0, 1e3),
  "value.preferredMarginPct": num(0, 1e3),
  "value.checkAt": oneOf("low", "mid", "high"),
  "value.exitPe": oneOf("midpoint_trailing_forward"),
  "value.conservativeDeltas": (x) => Array.isArray(x) && x.length <= 5 && x.every((d) => num(0, 100)(d)),
  "value.epsBasis": oneOf("gaap_ttm", "adjusted_if_given"),
  "value.growthBasis": oneOf("sa_eps_fwd_long_term_3_5y_cagr"),
  "value.discountBasis": oneOf("wacc"),
  "value.marginDefinition": oneOf("fair_over_price_minus_one"),
  "value.fallbackWaccPct": nullOr(num(1, 50)),
  "analysts.mode": mode,
  "analysts.warnUnder": int(0, 100),
  "analysts.cautionUnder": int(0, 100),
  "analysts.cautionMode": mode,
  "analysts.ignoreSingle": bool,
  "articles.mode": mode,
  "articles.minTotal": int(0, 50),
  "articles.minBullish": int(0, 50),
  "articles.minBearish": int(0, 50),
  "thesis.mode": mode,
  "guidance.mode": mode,
  "ratingSites.mode": mode,
  "dividend.mode": mode,
  "stats.minSectorN": int(1, 500),
  "stats.peMax": num(1, 1e4),
  "stats.maxPriceAgeSessions": int(1, 250),
  "stats.scale": oneOf("even13"),
  "stats.saMedianMaxDays": int(1, 3650),
  "portfolio.etfs": etfList,
  "portfolio.slots": int(0, 50),
  "portfolio.stockPct": pct,
  "portfolio.convictionPctMin": pct,
  "portfolio.convictionPctMax": pct,
  "portfolio.smallCapPctMin": pct,
  "portfolio.smallCapPctMax": pct,
  "portfolio.maxSectorPct": nullOr(num(1, 100)),
  "portfolio.requireSectorSpread": bool,
  "portfolio.optionsPctMin": pct,
  "portfolio.optionsPctMax": pct,
  "portfolio.stockSleevePctOfTotal": nullOr(pct),
  "portfolio.cashPct": nullOr(pct),
  "options.type": oneOf("call", "put"),
  "options.moneyness": oneOf("slightly_otm", "atm", "itm"),
  "options.preferFartherExpiry": bool,
  "options.minConvictionMovePct": num(0, 1e3),
  "review.topTen.enabled": bool,
  "review.topTen.monthDay": monthDay,
  "review.topTen.sourceEtf": isSymbol,
  "review.topTen.count": int(1, 100),
  "review.topTen.weighting": oneOf("equal", "cap"),
  "review.topTen.mergeShareClasses": bool,
  "review.minHoldingYears": num(0, 50),
  "review.recheckEstimates": bool,
  "review.cadenceDays": nullOr(int(1, 3650)),
  "review.stopLossPct": nullOr(num(0.1, 100)),
  "review.sellAtFairValue": bool
};
var twoPcts = (x) => Array.isArray(x) && x.length === 2 && x.every((p) => pct(p));
var CHECKS_V2 = {
  ...CHECKS_V1,
  v: oneOf(2),
  "signals.chart": bool,
  "netMargin.mode": mode,
  "ltg.mode": mode,
  "peg.mode": mode,
  "peg.basis": oneOf("non_gaap_fwd"),
  "fwdPath.mode": mode,
  "fwdPath.focusYears": int(1, 5),
  "fwdPath.ignoreYearUnder": int(0, 100),
  "peVsSector.goodAbsolutePe": nullOr(num(1, 100)),
  "gaapGap.mode": mode,
  "gaapGap.flagPct": num(1, 1e3),
  "debt.basis": oneOf("gross", "net"),
  "debt.flagDebtAboveCash": bool,
  "value.method": oneOf("eps5y_pe_wacc", "fy_eps_pe_disc"),
  "value.secondWay.mode": mode,
  "value.secondWay.epsYear": oneOf("latest_covered", "fy1", "fy2", "fy3"),
  "value.secondWay.roundYears": nullOr(num(0.01, 1)),
  "thesis.requireRisks": bool,
  "riskFlags.mode": mode,
  "riskFlags.country": bool,
  "riskFlags.cyclical": bool,
  "portfolio.requireNonTech": bool,
  "portfolio.riskBands": nullOr(twoPcts),
  "portfolio.maxDrawdownPct": nullOr(num(1, 100)),
  "options.longDated.mode": mode,
  "options.longDated.buyOnly": bool,
  "options.longDated.requireLongTermPass": bool,
  "options.longDated.minDaysToExpiry": int(0, 1500),
  "options.longDated.expiry": oneOf("farthest_available", "any"),
  "options.longDated.minStrikeAbovePct": num(-50, 50),
  "options.longDated.maxStrikeAbovePct": nullOr(num(0, 100)),
  "options.longDated.minPotentialPct": num(0, 1e3),
  "options.exit.mode": mode,
  "options.exit.lossAlertPct": num(1, 100),
  "options.exit.sellOnlyOnFundamentalChange": bool,
  "options.exit.expiryReminderDays": nullOr(int(1, 365)),
  "options.exit.profitTargetPct": nullOr(num(1, 1e4)),
  "options.sizing.contractsDefault": int(1, 100),
  "options.sizing.maxPremiumPctOfPortfolio": nullOr(pct),
  "review.topTen.maxPe": nullOr(num(1, 1e3)),
  "review.topTen.reequalize": oneOf("optional", "yearly", "never"),
  "review.trim.mode": mode,
  "review.trim.peAbove": nullOr(num(1, 1e3)),
  "review.trim.minGainPct": nullOr(num(0, 1e4)),
  "review.addOnDrop.mode": mode,
  "review.addOnDrop.index": isSymbol,
  "review.addOnDrop.stepPctMin": num(1, 50),
  "review.addOnDrop.stepPctMax": num(1, 50),
  "review.evaluationPeriod": oneOf("year", "month", "day")
};
var CROSS_V1 = [
  ["cap.preferredMin", (c) => c.cap.preferredMin >= c.cap.min],
  ["val.weights", (c) => c.val.weights.length === c.val.keys.length],
  ["value.preferredMarginPct", (c) => c.value.preferredMarginPct >= c.value.minMarginPct],
  ["analysts.cautionUnder", (c) => c.analysts.cautionUnder >= c.analysts.warnUnder],
  ["articles.minTotal", (c) => c.articles.minBullish + c.articles.minBearish <= c.articles.minTotal],
  ["current.flagAbove", (c) => c.current.flagAbove == null || c.current.flagAbove > c.current.min],
  ["portfolio.convictionPctMax", (c) => c.portfolio.convictionPctMin <= c.portfolio.convictionPctMax],
  ["portfolio.smallCapPctMax", (c) => c.portfolio.smallCapPctMin <= c.portfolio.smallCapPctMax],
  ["portfolio.optionsPctMax", (c) => c.portfolio.optionsPctMin <= c.portfolio.optionsPctMax],
  ["portfolio.stockPct", (c) => c.portfolio.etfs.reduce((s, e) => s + e.pct, 0) + c.portfolio.slots * c.portfolio.stockPct <= 100 + 1e-9]
];
var CROSS_V2 = [
  ...CROSS_V1,
  ["options.longDated.maxStrikeAbovePct", (c) => c.options.longDated.maxStrikeAbovePct == null || c.options.longDated.maxStrikeAbovePct >= c.options.longDated.minStrikeAbovePct],
  ["review.addOnDrop.stepPctMin", (c) => c.review.addOnDrop.stepPctMin <= c.review.addOnDrop.stepPctMax],
  ["portfolio.riskBands", (c) => c.portfolio.riskBands == null || c.portfolio.riskBands[0] < c.portfolio.riskBands[1]]
];
function upgradeV1(c) {
  const v2 = LT_CRITERIA_V2, o = JSON.parse(JSON.stringify(c));
  return {
    ...o,
    v: 2,
    signals: { ...o.signals, chart: false },
    netMargin: { mode: "off" },
    ltg: { mode: "off" },
    peg: { ...v2.peg, mode: "off" },
    fwdPath: { ...v2.fwdPath, mode: "off" },
    peVsSector: { ...o.peVsSector, goodAbsolutePe: null },
    gaapGap: { ...v2.gaapGap, mode: "off" },
    debt: { ...o.debt, basis: "gross", flagDebtAboveCash: false },
    value: { ...o.value, method: "eps5y_pe_wacc", secondWay: { ...v2.value.secondWay, mode: "off" } },
    thesis: { ...o.thesis, requireRisks: false },
    riskFlags: { ...v2.riskFlags, mode: "off" },
    portfolio: { ...o.portfolio, requireNonTech: false, riskBands: null, maxDrawdownPct: null },
    options: {
      ...o.options,
      longDated: { ...v2.options.longDated, mode: "off" },
      exit: { ...v2.options.exit, mode: "off" },
      sizing: { ...v2.options.sizing }
    },
    review: {
      ...o.review,
      topTen: { ...o.review.topTen, maxPe: null, reequalize: "optional" },
      trim: { ...v2.review.trim, mode: "off" },
      addOnDrop: { ...v2.review.addOnDrop, mode: "off" },
      evaluationPeriod: "day"
    }
  };
}

// src/lib/marketClock.ts
var ET_ZONE = "America/New_York";
var REGULAR_OPEN_ET = "09:30";
var REGULAR_CLOSE_ET = "16:00";
var EARLY_CLOSE_ET = "13:00";
var CALENDAR_YEARS = Object.freeze([2026, 2027]);
var NYSE_CLOSED = Object.freeze({
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Presidents' Day",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day",
  // Sat 07-04 → Fri
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving",
  "2026-12-25": "Christmas",
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Presidents' Day",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth",
  // Sat 06-19 → Fri
  "2027-07-05": "Independence Day",
  // Sun 07-04 → Mon
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving",
  "2027-12-24": "Christmas"
  // Sat 12-25 → Fri
});
var NYSE_EARLY = Object.freeze({
  "2026-11-27": "Day after Thanksgiving",
  "2026-12-24": "Christmas Eve",
  "2027-11-26": "Day after Thanksgiving"
});
var NYSE_CALENDAR = Object.freeze({
  v: 1,
  tz: ET_ZONE,
  years: CALENDAR_YEARS,
  open: REGULAR_OPEN_ET,
  close: REGULAR_CLOSE_ET,
  earlyClose: EARLY_CLOSE_ET,
  closed: NYSE_CLOSED,
  early: NYSE_EARLY
});
var DAY_MS = 864e5;
var pad = (n, w = 2) => String(n).padStart(w, "0");
var isoOf = (ms) => {
  const t = new Date(ms);
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
function dayMs(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (m) {
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    if (isoOf(ms) === day) return ms;
  }
  throw new RangeError(`Not a YYYY-MM-DD day: ${day}`);
}
var weekdayAt = (ms) => new Date(ms).getUTCDay();
var sessionAt = (ms) => {
  const wd = weekdayAt(ms);
  return wd !== 0 && wd !== 6 && NYSE_CLOSED[isoOf(ms)] === void 0;
};
function sessionsBetween(from, to) {
  const a = dayMs(from);
  const b = dayMs(to);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  let n = 0;
  for (let ms = lo + DAY_MS; ms <= hi; ms += DAY_MS) if (sessionAt(ms)) n++;
  return a <= b ? n : -n;
}

// src/lib/ltPlan.ts
var EPS = 1e-9;
function slotOptions(model, c = LT_CRITERIA_V2) {
  const p = c.portfolio;
  return {
    core: model.core,
    slots: model.slots ?? p.slots,
    // A: 6.5 = the middle of the lesson's 6–7%.
    convictionPct: model.convictionPct ?? (p.convictionPctMin + p.convictionPctMax) / 2,
    optionsPct: model.optionsPct ?? 0,
    maxStockPct: model.maxStockPct,
    smallCapPct: model.smallCapPct,
    smallCapUnder: model.smallCapUnder,
    // A: the lesson gives no number for the sector spread; the model's 30% is the planner default.
    maxSectorPct: Number.isFinite(model.maxSectorPct) && model.maxSectorPct > 0 ? model.maxSectorPct : null,
    hardMinCap: c.cap.mode === "off" ? 0 : c.cap.min,
    preferredMinCap: c.cap.preferredMode === "off" ? 0 : c.cap.preferredMin,
    maxUnprofitablePct: c.profit.maxUnprofitableWeightPct,
    requireNonTech: c.portfolio.requireNonTech,
    top10MaxPe: c.review.topTen.maxPe,
    lesson: { convictionPctMin: p.convictionPctMin, convictionPctMax: p.convictionPctMax, smallCapPctMin: p.smallCapPctMin, smallCapPctMax: p.smallCapPctMax, optionsPctMin: p.optionsPctMin, optionsPctMax: p.optionsPctMax }
  };
}
var STATUS_RANK = { pass: 0, near: 1, data: 2, fail: 3 };
var statusRank = (s) => s == null ? 4 : STATUS_RANK[s];
var GROUP_RANK = { pin: 0, A: 1, B: 2, C: 3, D: 4 };
function mergeCandidate(a, b) {
  const better = statusRank(b.status) < statusRank(a.status) ? b : a;
  return {
    ...a,
    status: better.status,
    valFactor: better.valFactor ?? a.valFactor ?? b.valFactor,
    score: better.score ?? a.score ?? b.score,
    sector: a.sector ?? b.sector,
    cap: a.cap ?? b.cap,
    held: !!(a.held || b.held),
    top10: !!(a.top10 || b.top10),
    profitable: a.profitable ?? b.profitable,
    pe: a.pe ?? b.pe
  };
}
var TECH_SECTORS = /* @__PURE__ */ new Set(["Information Technology", "Technology", "Communication Services"]);
function groupOf(c, pinned) {
  const pass = c.status === "pass";
  if (pinned) return "pin";
  if (c.held && (c.top10 || pass)) return "A";
  if (c.top10 && pass) return "B";
  if (c.top10) return "C";
  if (pass) return "D";
  return null;
}
function waterFill(sectors, target, maxStock, maxSector, used) {
  const out = sectors.map(() => 0);
  let active = sectors.map((_, i) => i), remaining = target;
  const left = new Map(used);
  while (active.length && remaining > EPS) {
    const x = remaining / active.length;
    let worst = null;
    if (maxSector != null) {
      const count = /* @__PURE__ */ new Map();
      for (const i of active) {
        const s = sectors[i];
        if (s) count.set(s, (count.get(s) ?? 0) + 1);
      }
      for (const [s, n] of count) {
        const limit = Math.max(0, (maxSector - (left.get(s) ?? 0)) / n);
        if (limit < x - EPS && limit < maxStock - EPS && (!worst || limit < worst.limit)) worst = { sector: s, limit, n };
      }
    }
    if (worst) {
      const w = worst;
      for (const i of active) if (sectors[i] === w.sector) out[i] = w.limit;
      remaining -= w.limit * w.n;
      left.set(w.sector, (left.get(w.sector) ?? 0) + w.limit * w.n);
      active = active.filter((i) => sectors[i] !== w.sector);
      continue;
    }
    const y = Math.min(x, maxStock);
    for (const i of active) out[i] = y;
    remaining -= y * active.length;
    active = [];
  }
  return out;
}
function proposeSlots(cands, o, pins = emptyPins()) {
  const warnings = [];
  const coreKeys = new Set(o.core.map((c) => companyKey(c.symbol)));
  const include = pins.include.map(companyKey), exclude = new Set(pins.exclude.map(companyKey)), conviction = new Set(pins.conviction.map(companyKey));
  const byKey = /* @__PURE__ */ new Map();
  for (const c of cands) {
    const k = companyKey(c.s), prev = byKey.get(k);
    byKey.set(k, prev ? mergeCandidate(prev, c) : { ...c });
  }
  for (const s of pins.include) {
    const k = companyKey(s);
    if (!byKey.has(k)) byKey.set(k, { s, sector: null, cap: null, status: null });
  }
  const skipped = [];
  const queue = [];
  for (const [k, c] of byKey) {
    const group = groupOf(c, include.includes(k));
    if (!group) continue;
    if (exclude.has(k)) {
      skipped.push({ s: c.s, reason: "excluded", group, sector: c.sector });
      continue;
    }
    if (coreKeys.has(k)) {
      skipped.push({ s: c.s, reason: "core_etf", group, sector: c.sector });
      continue;
    }
    queue.push({ k, c, group });
  }
  const vf = (x) => x == null || !Number.isFinite(x) ? -Infinity : x;
  queue.sort((a, b) => GROUP_RANK[a.group] - GROUP_RANK[b.group] || (a.group === "pin" ? include.indexOf(a.k) - include.indexOf(b.k) : 0) || statusRank(a.c.status) - statusRank(b.c.status) || vf(b.c.valFactor) - vf(a.c.valFactor) || vf(b.c.score) - vf(a.c.score) || a.c.s.localeCompare(b.c.s));
  const corePct = o.core.reduce((s, c) => s + c.pct, 0);
  const optionsPct = Math.max(0, o.optionsPct);
  const rawSleeve = 100 - corePct - optionsPct;
  if (rawSleeve < -EPS) warnings.push("core_over_100");
  const sleevePct = Math.max(0, rawSleeve);
  const nSlots = Math.max(0, Math.floor(o.slots));
  const basePct = nSlots > 0 ? sleevePct / nSlots : 0;
  const slots = [];
  const sectorSum = /* @__PURE__ */ new Map();
  for (const { k, c, group } of queue) {
    if (slots.length >= nSlots) {
      skipped.push({ s: c.s, reason: "slots_full", group, sector: c.sector });
      continue;
    }
    if (c.cap != null && c.cap < o.hardMinCap) {
      skipped.push({ s: c.s, reason: "below_floor", group, sector: c.sector });
      continue;
    }
    const conv = conviction.has(k);
    const small = c.cap != null && c.cap < o.smallCapUnder;
    let w = conv ? o.convictionPct : basePct;
    if (small) w = Math.min(w, o.smallCapPct);
    w = Math.min(w, o.maxStockPct);
    if (c.sector && o.maxSectorPct != null && (sectorSum.get(c.sector) ?? 0) + w > o.maxSectorPct + EPS) {
      skipped.push({ s: c.s, reason: "sector_cap", group, sector: c.sector });
      continue;
    }
    if (c.sector) sectorSum.set(c.sector, (sectorSum.get(c.sector) ?? 0) + w);
    const pass = c.status === "pass";
    const tags = [];
    if (group === "pin") tags.push("pinned");
    if (c.held) tags.push("held");
    if (c.top10) tags.push("top10");
    if (pass) tags.push("pass");
    if (conv) tags.push("conviction");
    if (small) tags.push("small");
    if (c.status == null) tags.push("not_screened");
    else if (c.status === "data") tags.push("needs_data");
    else if (c.top10 && !pass) tags.push("valuation_warning");
    if (c.cap == null) tags.push("cap_unknown");
    else if (c.cap < o.preferredMinCap) tags.push("below_preferred_cap");
    if (!c.sector) tags.push("sector_unknown");
    if (c.profitable === false) tags.push("unprofitable");
    if (c.top10 && o.top10MaxPe != null && c.pe != null && Number.isFinite(c.pe) && c.pe > o.top10MaxPe) tags.push("pe_above_top10_max");
    slots.push({ s: c.s, group, pct: w, plannedPct: w, conviction: conv, small, sector: c.sector, cap: c.cap, status: c.status, tags });
  }
  const full = nSlots > 0 && slots.length === nSlots;
  const total = slots.reduce((s, x) => s + x.plannedPct, 0);
  if (slots.length && (full || total > sleevePct + EPS)) {
    const fixed = slots.filter((x) => x.conviction || x.small), plain = slots.filter((x) => !x.conviction && !x.small);
    const fixedSum = fixed.reduce((s, x) => s + x.plannedPct, 0);
    const target = sleevePct - fixedSum;
    if (target < -EPS || !plain.length && total > sleevePct + EPS) {
      const f = total > 0 ? sleevePct / total : 0;
      for (const x of slots) x.pct = x.plannedPct * f;
      warnings.push("fixed_over_sleeve");
    } else if (plain.length) {
      const used = /* @__PURE__ */ new Map();
      for (const x of fixed) if (x.sector) used.set(x.sector, (used.get(x.sector) ?? 0) + x.pct);
      const w = waterFill(plain.map((x) => x.sector), Math.max(0, target), o.maxStockPct, o.maxSectorPct, used);
      plain.forEach((x, i) => {
        x.pct = w[i];
      });
      if (w.reduce((s, x) => s + x, 0) < target - 1e-6) warnings.push("cash_from_caps");
    }
  }
  const sum = slots.reduce((s, x) => s + x.pct, 0);
  const bySector = /* @__PURE__ */ new Map();
  for (const x of slots) if (x.sector) bySector.set(x.sector, (bySector.get(x.sector) ?? 0) + x.pct);
  const unprofitablePct = slots.filter((x) => x.tags.includes("unprofitable")).reduce((s, x) => s + x.pct, 0);
  if (unprofitablePct > o.maxUnprofitablePct + EPS) warnings.push("unprofitable_over");
  const L = o.lesson;
  if (slots.some((x) => x.conviction) && (o.convictionPct < L.convictionPctMin - EPS || o.convictionPct > L.convictionPctMax + EPS)) warnings.push("conviction_outside_lesson");
  if (slots.some((x) => x.small) && (o.smallCapPct < L.smallCapPctMin - EPS || o.smallCapPct > L.smallCapPctMax + EPS)) warnings.push("small_cap_outside_lesson");
  if (o.requireNonTech && slots.length && slots.every((x) => x.sector != null && TECH_SECTORS.has(x.sector))) warnings.push("all_tech");
  if (optionsPct > 0 && (optionsPct < L.optionsPctMin - EPS || optionsPct > L.optionsPctMax + EPS)) warnings.push("options_outside_lesson");
  const stockTargets = {};
  for (const x of slots) stockTargets[x.s] = x.pct;
  return {
    corePct,
    optionsPct,
    sleevePct,
    basePct,
    slots,
    skipped,
    cashPct: Math.max(0, sleevePct - sum),
    full,
    sectors: [...bySector.entries()].sort((a, b) => b[1] - a[1]).map(([sector, pct2]) => ({ sector, pct: pct2, over: o.maxSectorPct != null && pct2 > o.maxSectorPct + EPS })),
    unprofitablePct,
    warnings,
    stockTargets
  };
}
function buildLtPlan(p) {
  const opts = slotOptions(p.model, p.criteria);
  const proposal = proposeSlots(p.candidates, opts, p.pins);
  const profiles = { ...p.profiles };
  for (const c of p.candidates) if (!profiles[c.s] && (c.sector != null || c.cap != null)) profiles[c.s] = { sector: c.sector, marketCap: c.cap };
  const plan = buildPlan({
    model: { ...p.model, optionsPct: proposal.optionsPct },
    equity: p.equity,
    top10: [],
    stockTargets: proposal.stockTargets,
    holdings: p.holdings,
    prices: p.prices,
    profiles,
    fractional: p.fractional,
    tolerance: p.tolerance
  });
  return { proposal, plan };
}

// src/lib/planTypes.ts
var PLAN_STRATEGIES = Object.freeze({
  scSwing: { tag: "SC Swing", horizon: "multi", bars: "daily", sides: ["long"] },
  dayAfter: { tag: "Day after", horizon: "day", bars: "30m", sides: ["long"] },
  // Option 1: entry the session that opens outside the band (lesson3@0:07:41-0:08:14), then held ≤ 10 sessions (bollinger@12:28-12:32)
  boll1: { tag: "Bollinger", horizon: "multi", bars: "30m", sides: ["long", "short"] },
  boll2: { tag: "Bollinger", horizon: "multi", bars: "daily", sides: ["long", "short"] },
  gap: { tag: "Gap", horizon: "day", bars: "5m", sides: ["long", "short"] },
  scm: { tag: "SCM", horizon: "day", bars: "1m", sides: ["long"] },
  scr: { tag: "SCR", horizon: "day", bars: "5m", sides: ["long"] },
  reversal: { tag: "Reversal", horizon: "day", bars: "30m", sides: ["long", "short"] },
  spring: { tag: "Spring", horizon: "day", bars: "5m", sides: ["long", "short"] },
  // lesson3@0:43:31-0:44:20
  ipoDay2: { tag: "IPO day 2", horizon: "day", bars: "15m", sides: ["long"] },
  // lesson3@0:10:53-0:17:47
  ipoSwing: { tag: "IPO swing", horizon: "multi", bars: "daily", sides: ["long"] }
  // lesson3@0:18:07-0:29:12
});
var PLAN_STRATEGY_IDS = Object.keys(PLAN_STRATEGIES);

// src/lib/wilson.ts
var SMALL_SAMPLE = 20;
var Z = 1.96;
function wilson(p, n) {
  if (p == null || !Number.isFinite(p) || !(n > 0) || p < 0 || p > 1) return null;
  const z2 = Z * Z;
  const d = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / d;
  const half = Z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / d;
  return { lo: Math.max(0, center - half), hi: Math.min(1, center + half) };
}
var WILSON_KEYS = [
  "range {range} \xB7 n={n}",
  "small sample",
  "no sample",
  "95% range of the win rate (Wilson). Past trades; it does not predict the next ones."
];
var LESSON_NO_N = "n not known. For example, at n=20 the range is {a}, at n=50 {b}, at n=100 {c}.";
var LESSON_WIN_KEYS = [LESSON_NO_N, "Lesson: {p}", ...WILSON_KEYS];

// src/lib/forwardTest.ts
function breakevenWinRate(targetR, costR) {
  if (targetR == null || !(targetR > 0) || costR == null || !Number.isFinite(costR)) return null;
  return (1 + costR) / (targetR + 1);
}
function actualBreakeven(netRs) {
  if (!netRs) return null;
  const wins = netRs.filter((r) => r > 0);
  const losses = netRs.filter((r) => r <= 0).map((r) => -r);
  if (!wins.length || !losses.length) return null;
  const w = wins.reduce((x, y) => x + y, 0) / wins.length;
  const l = losses.reduce((x, y) => x + y, 0) / losses.length;
  return w + l > 0 ? l / (w + l) : null;
}
var NOT_TRIGGERED = ["expired", "blocked", "near"];
var MAX_TRUSTED_R = 20;
var closedWithR = (p) => p.fill != null && p.exit != null && Number.isFinite(p.exit.r);
var hasR = (p) => closedWithR(p) && Math.abs(p.exit.r) <= MAX_TRUSTED_R;
function summarize(trades, costR) {
  const n = trades.length;
  const known = costR != null && Number.isFinite(costR);
  const gross = trades.map((p) => p.exit.r);
  const net = known ? gross.map((r) => r - costR) : null;
  const wins = net ? net.filter((r) => r > 0).length : null;
  const winRate = wins != null && n > 0 ? wins / n : null;
  const targets = new Set(trades.map((p) => p.targetR == null ? null : Math.round(p.targetR * 100) / 100));
  const target = targets.size === 1 ? [...targets][0] : null;
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  return {
    n,
    wins,
    winRate,
    range: winRate != null ? wilson(winRate, n) : null,
    small: n < SMALL_SAMPLE,
    grossAvg: n > 0 ? sum(gross) / n : null,
    netAvg: net && n > 0 ? sum(net) / n : null,
    netTotal: net ? sum(net) : null,
    breakeven: n > 0 ? breakevenWinRate(target ?? null, known ? costR : null) : null,
    breakevenActual: actualBreakeven(net)
  };
}
function forwardTest(plans, costR) {
  const strategies = PLAN_STRATEGY_IDS.map((strategy) => {
    const mine = plans.filter((p) => p.strategy === strategy);
    const trades = mine.filter(hasR);
    return {
      strategy,
      ...summarize(trades, costR),
      notTriggered: mine.filter((p) => p.fill == null && NOT_TRIGGERED.includes(p.status)).length,
      open: mine.filter((p) => p.fill != null && p.exit == null).length,
      noR: mine.filter((p) => p.fill != null && p.exit != null && !Number.isFinite(p.exit.r)).length,
      untrusted: mine.filter((p) => closedWithR(p) && !hasR(p)).length,
      byQuality: {
        A: summarize(trades.filter((p) => p.quality === "A"), costR),
        B: summarize(trades.filter((p) => p.quality === "B"), costR),
        none: summarize(trades.filter((p) => p.quality !== "A" && p.quality !== "B"), costR)
      }
    };
  });
  const order = (s) => PLAN_STRATEGY_IDS.indexOf(s);
  strategies.sort((a, b) => b.n - a.n || order(a.strategy) - order(b.strategy));
  const dayList = plans.map((p) => p.entryDay).sort();
  return { strategies, days: dayList.length ? { first: dayList[0], last: dayList[dayList.length - 1] } : null };
}

// src/lib/ltValue.ts
var VALUE_METHOD_2 = "fy_eps_pe_disc";
function valueOpts(c) {
  return {
    years: c.value.years,
    minMarginPct: c.value.minMarginPct,
    preferredMarginPct: c.value.preferredMarginPct,
    checkAt: c.value.checkAt,
    warnUnder: c.analysts.warnUnder,
    cautionUnder: c.analysts.cautionUnder,
    ignoreSingle: c.analysts.ignoreSingle,
    fallbackWaccPct: c.value.fallbackWaccPct,
    conservativeDeltas: [...c.value.conservativeDeltas],
    epsBasis: c.value.epsBasis,
    method: c.value.method,
    secondWay: { ...c.value.secondWay }
  };
}
var VALUE_DEFAULTS = valueOpts(LT_CRITERIA_V2);
var finite = (x) => typeof x === "number" && Number.isFinite(x);
function fairValue(eps, g, wacc, multiple, years = 5) {
  return eps * Math.pow(1 + g, years) * multiple / Math.pow(1 + wacc, years);
}
var marginPctOf = (fair, price) => (fair / price - 1) * 100;
function annualPctOf(eps, g, multiple, price, years = 5) {
  const end = eps * Math.pow(1 + g, years) * multiple;
  return end > 0 && price > 0 ? (Math.pow(end / price, 1 / years) - 1) * 100 : -100;
}
function courseValue(a, opts = {}) {
  const o = { ...VALUE_DEFAULTS, ...opts };
  const inp = a.inputs ?? null;
  const missing = [];
  const warnings = [];
  const price = finite(a.price) && a.price > 0 ? a.price : null;
  if (price == null) missing.push("price");
  const adj = finite(inp?.ttmEpsAdj) ? inp.ttmEpsAdj : null;
  const gaap = finite(a.eps) ? a.eps : null;
  let eps0 = null, epsBasis = "gaap_ttm";
  if (o.epsBasis === "adjusted_if_given" && adj != null) {
    eps0 = adj;
    epsBasis = "adjusted";
  } else if (gaap != null) {
    eps0 = gaap;
    if (adj != null) warnings.push("adjusted_ignored");
  } else if (adj != null) {
    eps0 = adj;
    epsBasis = "adjusted";
    warnings.push("eps_adjusted");
  }
  if (eps0 == null || eps0 <= 0) {
    missing.push("eps");
    eps0 = null;
  }
  const g = finite(inp?.ltgPct) && inp.ltgPct > -100 ? inp.ltgPct / 100 : null;
  if (g == null) missing.push("growth");
  let wacc = finite(inp?.waccPct) && inp.waccPct > 0 ? inp.waccPct / 100 : null;
  if (wacc == null && o.fallbackWaccPct != null) {
    wacc = o.fallbackWaccPct / 100;
    warnings.push("wacc_fallback");
  }
  if (wacc == null) missing.push("wacc");
  let fy1 = inp?.fy1 && finite(inp.fy1.avg) && inp.fy1.avg > 0 ? inp.fy1 : null;
  if (fy1 && o.ignoreSingle && fy1.analysts === 1) {
    fy1 = null;
    warnings.push("single_analyst");
  }
  const trailing = price != null && eps0 != null ? price / eps0 : null;
  const forward = price != null && fy1 ? price / fy1.avg : null;
  const typed = finite(inp?.multiple) && inp.multiple > 0 ? inp.multiple : null;
  const mid = typed ?? (trailing != null && forward != null ? (trailing + forward) / 2 : null);
  if (mid == null && !missing.includes("eps") && !missing.includes("price")) missing.push("multiple");
  if (missing.length || price == null || eps0 == null || g == null || wacc == null || mid == null || trailing == null) return { ok: false, missing };
  const E = eps0, G = g, R = wacc, P = price, M = mid;
  let low = M, high = M;
  if (forward != null) {
    const lo = Math.min(trailing, forward), hi = Math.max(trailing, forward);
    if (typed != null && (typed < lo || typed > hi)) warnings.push("multiple_outside");
    low = Math.min(lo, M);
    high = Math.max(hi, M);
  } else if (typed != null) warnings.push("no_forward");
  if (fy1) {
    if (fy1.analysts < o.warnUnder) warnings.push("few_analysts");
    else if (fy1.analysts < o.cautionUnder) warnings.push("low_coverage");
    if (epsBasis === "gaap_ttm" && fy1.basis === "adjusted" || epsBasis === "adjusted" && fy1.basis === "gaap") warnings.push("basis_mix");
    const fy2 = inp?.fy2 && finite(inp.fy2.avg) && inp.fy2.avg > 0 ? inp.fy2 : null;
    if (fy1.avg < E || fy2 && fy2.avg < fy1.avg) warnings.push("earnings_down");
  }
  const Y = o.years;
  const tri = (f) => ({ low: f(low), mid: f(M), high: f(high) });
  const fair = tri((x) => fairValue(E, G, R, x, Y));
  const marginPct = { low: marginPctOf(fair.low, P), mid: marginPctOf(fair.mid, P), high: marginPctOf(fair.high, P) };
  const annualPct = tri((x) => annualPctOf(E, G, x, P, Y));
  const at = marginPct[o.checkAt];
  const conservative = o.conservativeDeltas.filter((d) => M - d > 0).map((d) => {
    const fv = fairValue(E, G, R, M - d, Y), m = marginPctOf(fv, P);
    return { multiple: M - d, fair: fv, marginPct: m, pass: m >= o.minMarginPct - 1e-9 };
  });
  return {
    ok: true,
    value: {
      eps: E,
      epsBasis,
      g: G,
      wacc: R,
      years: Y,
      multiple: { low, mid: M, high, trailing, forward },
      fair,
      marginPct,
      annualPct,
      pass: at >= o.minMarginPct - 1e-9,
      warnings,
      preferred: at >= o.preferredMarginPct - 1e-9,
      priceAtMinMargin: fair[o.checkAt] / (1 + o.minMarginPct / 100),
      conservative
    }
  };
}
function secondWayCalc(epsFY, exitPe, r, years, price, minMarginPct = 40) {
  const futureValue = epsFY * exitPe;
  const valueToday = futureValue / Math.pow(1 + r, years);
  const marginPct = marginPctOf(valueToday, price);
  return { futureValue, valueToday, marginPct, buyBelow: valueToday / (1 + minMarginPct / 100), pass: marginPct >= minMarginPct - 1e-9 };
}
var YM = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;
var dayNumber = (y, m, d) => Date.UTC(y, m - 1, d) / 864e5;
function yearsToPeriodEnd(asOf, periodEnd, round = 0.1) {
  const a = YM.exec(asOf), p = YM.exec(periodEnd);
  if (!a || a[3] == null || !p || +p[2] < 1 || +p[2] > 12) return null;
  const from = dayNumber(+a[1], +a[2], +a[3]);
  const to = dayNumber(+p[1], +p[2] + 1, 0);
  if (!Number.isFinite(from)) return null;
  const y = (to - from) / 365.25;
  return round != null && round > 0 ? Number((Math.round(y / round) * round).toFixed(10)) : y;
}
function pickEstimateYear(estimates, minAnalysts) {
  for (let i = estimates.length - 1; i >= 0; i--) if (estimates[i].analysts >= minAnalysts && estimates[i].avg > 0) return estimates[i];
  return null;
}
function chooseYear(ests, pick, o) {
  const usable = ests.filter((e) => finite(e.avg) && e.avg > 0);
  if (pick !== "latest_covered") {
    const e = ests[{ fy1: 0, fy2: 1, fy3: 2 }[pick]];
    return e && finite(e.avg) && e.avg > 0 ? e : null;
  }
  return pickEstimateYear(usable, o.warnUnder) ?? usable.find((e) => !(o.ignoreSingle && e.analysts <= 1)) ?? null;
}
function secondWayValue(a, opts = {}) {
  const o = { ...VALUE_DEFAULTS, ...opts };
  const inp = a.inputs ?? null;
  const missing = [];
  const warnings = [];
  const price = finite(a.price) && a.price > 0 ? a.price : null;
  if (price == null) missing.push("price");
  const ests = inp ? inputEstimates(inp) : [];
  const year = chooseYear(ests, o.secondWay.epsYear, o);
  if (year == null) missing.push("eps");
  else if (year.analysts < o.warnUnder) warnings.push("few_analysts");
  let years = finite(a.years) ? a.years : null;
  const asOf = a.asOf ?? inp?.asOf;
  if (years == null && year && asOf) years = yearsToPeriodEnd(asOf, year.periodEnd, o.secondWay.roundYears);
  if (years == null || years <= 0 || years > 10) {
    missing.push("years");
    years = null;
  } else if (years < 0.5) warnings.push("year_too_near");
  let exitPe = finite(inp?.multiple) && inp.multiple > 0 && inp.multiple <= 1e3 ? inp.multiple : null;
  if (exitPe == null && price != null) {
    const adj = finite(inp?.ttmEpsAdj) && inp.ttmEpsAdj > 0 ? inp.ttmEpsAdj : null;
    const gaap = finite(a.eps) && a.eps > 0 ? a.eps : null;
    const eps0 = o.epsBasis === "adjusted_if_given" ? adj ?? gaap : gaap ?? adj;
    const fy1 = ests.find((e) => finite(e.avg) && e.avg > 0 && !(o.ignoreSingle && e.analysts === 1)) ?? null;
    if (eps0 != null && fy1) {
      exitPe = (price / eps0 + price / fy1.avg) / 2;
      warnings.push("multiple_default");
    }
  }
  if (exitPe == null) missing.push("multiple");
  let r = finite(inp?.waccPct) && inp.waccPct > 0 && inp.waccPct <= 50 ? inp.waccPct / 100 : null;
  if (r == null && o.fallbackWaccPct != null) {
    r = o.fallbackWaccPct / 100;
    warnings.push("wacc_fallback");
  }
  if (r == null) missing.push("wacc");
  if (missing.length || price == null || year == null || years == null || exitPe == null || r == null) return { ok: false, missing };
  const c = secondWayCalc(year.avg, exitPe, r, years, price, o.minMarginPct);
  return {
    ok: true,
    value: {
      method: VALUE_METHOD_2,
      label: year.label,
      epsFY: year.avg,
      periodEnd: year.periodEnd,
      analysts: year.analysts,
      years,
      exitPe,
      r,
      ...c,
      warnings
    }
  };
}
function valueByMethod(c, a) {
  const o = valueOpts(c);
  const course = courseValue(a, o);
  const second = o.method === VALUE_METHOD_2 || o.secondWay.mode !== "off" ? secondWayValue(a, o) : null;
  let gate;
  if (o.method === VALUE_METHOD_2) gate = second.ok ? { ok: true, pass: second.value.pass, marginPct: second.value.marginPct } : { ok: false, missing: second.missing };
  else gate = course.ok ? { ok: true, pass: course.value.pass, marginPct: course.value.marginPct[o.checkAt] } : { ok: false, missing: course.missing };
  return { method: o.method, course, secondWay: second, gate };
}

// src/lib/ltRules.ts
var STAT_KEYS = ["gm", "om", "nm", "ocfm", "roe", "roa", "revY", "revQ", "epsY", "fcfY", "pe", "ps", "cashDebt"];
var LOWER_BETTER = /* @__PURE__ */ new Set(["pe", "ps"]);
var PRICE_KEYS = /* @__PURE__ */ new Set(["pe", "ps"]);
var FIN_SKIP = /* @__PURE__ */ new Set(["gm", "cashDebt"]);
var asV2 = (c) => c.v === 1 ? upgradeV1(c) : c;
var finite2 = (x) => typeof x === "number" && Number.isFinite(x);
var num2 = (x) => finite2(x) ? x : null;
var on = (mode2) => mode2 !== "off";
var yes = (b) => b ? 1 : 0;
function sessionAgeFrom(today) {
  return (day) => {
    if (!day) return null;
    try {
      return sessionsBetween(day, today);
    } catch {
      return null;
    }
  };
}
function quantile(sorted, p) {
  if (!sorted.length) return NaN;
  const i = (sorted.length - 1) * Math.min(1, Math.max(0, p)), lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
var quantiles21 = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return Array.from({ length: 21 }, (_, k) => quantile(s, k / 20));
};
function pctOf(x, q) {
  const last = q.length - 1;
  if (x < q[0]) return 0;
  if (x > q[last]) return 1;
  const lo = q.findIndex((v) => v >= x);
  if (q[lo] === x) return (lo + q.lastIndexOf(x)) / 2 / 20;
  return (lo - 1 + (x - q[lo - 1]) / (q[lo] - q[lo - 1])) / 20;
}
var gradeOf = (p) => GRADES[Math.min(12, Math.max(0, Math.floor(13 * p)))];
function statValue(m, k, c, stale) {
  const v = num2(m[k]);
  if (v == null) return null;
  if (PRICE_KEYS.has(k) && stale) return null;
  if (k === "pe" && (v <= 0 || v > c.stats.peMax)) return null;
  if (m.fin && FIN_SKIP.has(k)) return null;
  return v;
}
var isStale = (m, c, ctx) => {
  if (m.price == null) return false;
  const age = (ctx.sessionAge ?? sessionAgeFrom(ctx.today))(m.day);
  return age == null || age > c.stats.maxPriceAgeSessions;
};
function sectorStats(metrics, crit, ctx) {
  const c = asV2(crit);
  const seen = /* @__PURE__ */ new Set();
  const uni = {};
  const bySector = {};
  for (const m of metrics) {
    const key = companyKey(m.s);
    if (seen.has(key)) continue;
    seen.add(key);
    const stale = isStale(m, c, ctx);
    for (const k of STAT_KEYS) {
      const v = statValue(m, k, c, stale);
      if (v == null) continue;
      (uni[k] ??= []).push(v);
      if (m.sector) ((bySector[m.sector] ??= {})[k] ??= []).push(v);
    }
  }
  const toStats = (o) => {
    const out = {};
    for (const k of STAT_KEYS) {
      const vs = o[k];
      if (vs?.length) out[k] = { n: vs.length, q: quantiles21(vs) };
    }
    return out;
  };
  const sectors = {};
  for (const [s, o] of Object.entries(bySector)) sectors[s] = toStats(o);
  return { minN: c.stats.minSectorN, universe: toStats(uni), sectors };
}
function statFor(stats, sector, k) {
  const s = sector ? stats.sectors[sector]?.[k] : void 0;
  if (s && s.n >= stats.minN) return { st: s, src: "sector" };
  const u = stats.universe[k];
  return u ? { st: u, src: "universe" } : null;
}
function freshSectorMed(med, c, today) {
  if (!med) return null;
  const age = (Date.parse(today + "T00:00:00Z") - Date.parse(med.asOf + "T00:00:00Z")) / 864e5;
  return Number.isFinite(age) && age >= 0 && age <= c.stats.saMedianMaxDays ? med : null;
}
function item(m, k, stats, saMed, stale) {
  const val = m.fin && FIN_SKIP.has(k) ? null : PRICE_KEYS.has(k) && stale ? null : num2(m[k]);
  const ref = statFor(stats, m.sector, k);
  const raw = val != null && ref ? pctOf(val, ref.st.q) : null;
  const pct2 = raw == null ? null : LOWER_BETTER.has(k) ? 1 - raw : raw;
  const med = saMed ?? (ref ? ref.st.q[10] : null);
  const medSrc = saMed != null ? "sa" : ref?.src ?? "sector";
  const better = val == null || med == null ? null : LOWER_BETTER.has(k) ? val < med : val > med;
  return { k, val, med, medSrc, pct: pct2, n: ref?.st.n ?? 0, better };
}
function factorOf(items, weights) {
  let sw = 0, s = 0;
  items.forEach((it, i) => {
    const w = weights?.[i] ?? 1;
    if (it.pct != null && w > 0) {
      sw += w;
      s += w * it.pct;
    }
  });
  return sw > 0 ? s / sw : null;
}
var pegOf = (fwdPe, ltgPct) => fwdPe > 0 && ltgPct > 0 ? fwdPe / ltgPct : null;
var gaapGapOf = (gaapEps, adjEps) => gaapEps > 0 ? Math.abs(adjEps / gaapEps - 1) * 100 : null;
function firstYear(ests, ignoreSingle) {
  const e = ests[0];
  return e && finite2(e.avg) && e.avg > 0 && !(ignoreSingle && e.analysts === 1) ? e : null;
}
var rule = (id, mode2, st, v = {}, items) => items ? { id, mode: mode2, st, v, items } : { id, mode: mode2, st, v };
var cmp = (ok) => ok ? "pass" : "fail";
function screenOne(m, stats, crit, inputs, ctx) {
  const c = asV2(crit);
  const inp = inputs ?? null;
  const rules = [];
  const flags = [];
  const short = /* @__PURE__ */ new Set();
  const add = (r) => {
    if (on(r.mode)) rules.push(r);
  };
  const stale = isStale(m, c, ctx);
  if (stale) flags.push("stale_price");
  const sa = freshSectorMed(inp?.sectorMed ?? ctx.sectorMed, c, ctx.today);
  if (!sa && (inp?.sectorMed ?? ctx.sectorMed)) flags.push("sa_median_stale");
  const price = finite2(m.price) && m.price > 0 ? m.price : null;
  const ests = inp ? inputEstimates(inp) : [];
  const fy1 = firstYear(ests, c.analysts.ignoreSingle);
  const adj = finite2(inp?.ttmEpsAdj) ? inp.ttmEpsAdj : null;
  const cap = num2(m.cap);
  add(rule("cap", c.cap.mode, cap == null ? "unknown" : cmp(cap >= c.cap.min), { cap, min: c.cap.min }));
  if (cap != null && cap < c.cap.min && cap >= 0.9 * c.cap.min) short.add("cap");
  add(rule("capPreferred", c.cap.preferredMode, cap == null ? "unknown" : cmp(cap >= c.cap.preferredMin), { cap, min: c.cap.preferredMin }));
  if (cap != null && cap < c.cap.smallUnder) flags.push("small_cap");
  const ni = num2(m.ni), eps = num2(m.eps);
  const loss = ni != null && ni <= 0 || eps != null && eps <= 0;
  add(rule("profit", c.profit.mode, loss ? "fail" : ni == null || eps == null ? "unknown" : "pass", { ni, eps }));
  const saFor = (k) => k === "pe" ? num2(sa?.peTtm) : k === "nm" && finite2(sa?.nmPct) ? sa.nmPct / 100 : null;
  const groups = { prof: c.prof, growth: c.growth, val: c.val };
  const factors = { prof: null, growth: null, val: null };
  const grades = { prof: null, growth: null, val: null };
  const allItems = [];
  for (const g of ["prof", "growth", "val"]) {
    const gc = groups[g];
    const items = gc.keys.map((k) => item(m, k, stats, saFor(k), stale));
    if (g !== "val") allItems.push(...items);
    const f = factorOf(items, g === "val" ? c.val.weights : void 0);
    factors[g] = f;
    const grade2 = f == null ? null : gradeOf(f);
    grades[g] = grade2;
    const st = grade2 == null ? "unknown" : cmp(gradeRank(grade2) >= gradeRank(gc.minGrade));
    if (grade2 != null && gradeRank(grade2) === gradeRank(gc.minGrade) - 1) short.add(g);
    add(rule(g, gc.mode, st, { grade: grade2, min: gc.minGrade, factor: f }, items));
  }
  const known = allItems.filter((i) => i.better != null);
  const share = known.length ? known.filter((i) => i.better).length / known.length : null;
  add(rule("sector", c.sector.mode, share == null ? "unknown" : cmp(share >= c.sector.minShareAboveMedian), { share, min: c.sector.minShareAboveMedian, n: known.length }));
  const nmItem = item(m, "nm", stats, saFor("nm"), stale);
  add(rule("netMargin", c.netMargin.mode, nmItem.better == null ? "na" : cmp(nmItem.val >= nmItem.med), { nm: nmItem.val, med: nmItem.med, medSrc: nmItem.medSrc }));
  const ltg = num2(inp?.ltgPct), ltgMed = num2(sa?.ltgPct);
  add(rule("ltg", c.ltg.mode, ltg == null || ltgMed == null ? "unknown" : cmp(ltg >= ltgMed), { ltgPct: ltg, med: ltgMed }));
  const fwdPe = price != null && fy1 ? price / fy1.avg : null;
  const pegMed = num2(sa?.pegFwd);
  const peg = fwdPe != null && ltg != null ? pegOf(fwdPe, ltg) : null;
  const pegSt = fwdPe == null || ltg == null || pegMed == null ? "unknown" : ltg <= 0 ? "na" : cmp(peg <= pegMed + 1e-9);
  add(rule("peg", c.peg.mode, pegSt, { peg, med: pegMed, fwdPe, ltgPct: ltg }));
  const base = fy1?.basis === "adjusted" && adj != null ? adj : eps;
  const fy2 = ests[1] && finite2(ests[1].avg) ? ests[1] : null;
  const fwdSt = fy1 == null || base == null ? "unknown" : base <= 0 ? "na" : cmp(fy1.avg > base && (fy2 == null || fy2.avg > fy1.avg));
  add(rule("fwd", c.fwd.mode, fwdSt, { eps: base, fy1: fy1?.avg ?? null, fy2: fy2?.avg ?? null }));
  const secFwd = num2(sa?.peFwd);
  if (on(c.fwdPath.mode)) {
    const pts = price == null ? [] : ests.filter((e) => finite2(e.avg) && e.avg > 0).map((e) => ({ label: e.label, pe: price / e.avg, analysts: e.analysts }));
    if (!pts.length || secFwd == null) add(rule("fwdPath", c.fwdPath.mode, "unknown", { sectorFwdPe: secFwd }));
    else {
      const kept = pts.filter((p) => p.analysts >= c.fwdPath.ignoreYearUnder);
      const firstIdx = kept.findIndex((p) => p.pe <= secFwd);
      const within = kept.slice(0, c.fwdPath.focusYears).some((p) => p.pe <= secFwd);
      const falling = kept.length > 1 && kept.every((p, i) => i === 0 || p.pe < kept[i - 1].pe);
      const secTtm = num2(sa?.peTtm);
      add(rule("fwdPath", c.fwdPath.mode, kept.length ? cmp(within) : "unknown", {
        sectorFwdPe: secFwd,
        kept: kept.length,
        dropped: pts.length - kept.length,
        withinFocus: yes(within),
        firstAtOrBelow: firstIdx < 0 ? null : kept[firstIdx].label,
        yearsToSector: firstIdx < 0 ? null : firstIdx + 1,
        falling: yes(falling),
        path: kept.map((p) => p.pe.toFixed(2)).join(" \u2192 "),
        sectorOutlook: secTtm == null ? null : secFwd > secTtm ? "worse" : "not_worse"
      }));
    }
  }
  const peNon = price != null && adj != null && adj > 0 ? price / adj : null;
  const pe = c.peVsSector.preferNonGaap && peNon != null ? peNon : num2(m.pe);
  const peRef = statFor(stats, m.sector, "pe");
  const peMed = num2(sa?.peTtm) ?? (peRef ? peRef.st.q[10] : null);
  const good = c.peVsSector.goodAbsolutePe;
  const under = pe != null && good != null && pe > 0 && pe < good;
  if (under) flags.push("pe_under_good_absolute");
  const growthAbove = ltg != null && ltgMed != null ? ltg > ltgMed : null;
  const peSt = pe == null || peMed == null ? "unknown" : cmp(pe <= peMed || c.peVsSector.allowPremiumIfGrowthAbove && growthAbove === true);
  add(rule("peVsSector", c.peVsSector.mode, peSt, {
    pe,
    basis: pe != null && pe === peNon ? "non_gaap" : "gaap",
    med: peMed,
    medSrc: sa?.peTtm != null ? "sa" : peRef?.src ?? null,
    growthAbove: growthAbove == null ? null : yes(growthAbove),
    under: under ? good : null
  }));
  if (on(c.gaapGap.mode)) {
    let st = "unknown", gap = null;
    if (eps != null && adj != null) {
      if (eps <= 0) {
        st = adj > 0 ? "fail" : "na";
        if (adj > 0) flags.push("gaap_loss");
      } else {
        gap = gaapGapOf(eps, adj);
        st = cmp(gap < c.gaapGap.flagPct);
      }
    }
    if (st === "fail" && gap != null) flags.push("gaap_gap");
    add(rule("gaapGap", c.gaapGap.mode, st, { gapPct: gap, flagPct: c.gaapGap.flagPct, gaapEps: eps, adjEps: adj }));
  }
  {
    const dc = num2(m.debtCap), cd = num2(m.cashDebt);
    let st = "unknown", ratio = null;
    const f = [];
    if (m.fin) st = "na";
    else {
      const covered = dc === 0 || cd != null && cd >= 1;
      if (dc != null) {
        const netCap = cd != null ? dc * (1 - cd) : null;
        ratio = c.debt.basis === "net" ? netCap : dc;
        if (c.debt.flagDebtAboveCash && dc > 0 && cd != null && cd < 1) f.push("debt_above_cash");
        if (c.debt.flagNetDebtAboveCap && (netCap ?? 0) > 1) f.push("net_debt_above_cap");
      } else if (c.debt.flagDebtAboveCash && cd != null && cd < 1) f.push("debt_above_cash");
      st = covered ? "pass" : ratio == null ? "unknown" : cmp(ratio <= c.debt.maxDebtToCap + 1e-12);
    }
    flags.push(...f);
    add(rule("debt", c.debt.mode, st, { debtCap: dc, cashDebt: cd, ratio, basis: c.debt.basis, max: c.debt.maxDebtToCap, ...f.length ? { flags: f.join(",") } : {} }));
  }
  const ocfNi = num2(m.ocfNi);
  add(rule("ocfNi", c.ocfNi.mode, ocfNi != null ? cmp(ocfNi >= c.ocfNi.min - 1e-12) : ni != null && ni <= 0 ? "na" : "unknown", { ocfNi, min: c.ocfNi.min }));
  const cur = num2(m.curRatio);
  add(rule("current", c.current.mode, cur == null ? "unknown" : cmp(cur >= c.current.min), { curRatio: cur, min: c.current.min }));
  if (cur != null && c.current.flagAbove != null && cur > c.current.flagAbove) flags.push("current_above");
  const quick = num2(m.quick);
  add(rule("quick", c.quick.mode, quick == null ? "unknown" : cmp(quick >= c.quick.min), { quick, min: c.quick.min }));
  {
    const gmT = num2(m.gmTrend);
    const drop = gmT != null && gmT * 100 < -c.trend.flagMarginDropPts;
    if (drop) flags.push("margin_drop");
    add(rule("trend", c.trend.mode, drop ? "fail" : "unknown", { gmTrend: gmT, liabChg: num2(m.liabChg), buyback: num2(m.buyback), profYears: num2(m.profYears) }));
  }
  if (on(c.value.mode)) {
    let st = "unknown";
    const v = { method: c.value.method, min: c.value.minMarginPct };
    if (ctx.value !== void 0) {
      if (ctx.value) {
        st = cmp(ctx.value.pass);
        v.marginPct = ctx.value.marginPct;
      }
    } else if (c.value.method === "eps5y_pe_wacc" && inp) {
      const r = courseValue({ price, eps, inputs: inp }, valueOpts(c));
      if (r.ok) {
        st = cmp(r.value.pass);
        v.marginPct = r.value.marginPct[c.value.checkAt];
        if (r.value.warnings.length) v.warnings = r.value.warnings.join(",");
      } else v.missing = r.missing.join(",");
    }
    add(rule("value", c.value.mode, st, v));
  }
  if (on(c.value.secondWay.mode)) {
    const w = ctx.secondWay;
    add(rule("secondWay", c.value.secondWay.mode, w ? cmp(w.pass) : "unknown", w ? { marginPct: w.marginPct, buyBelow: w.buyBelow, label: w.label } : {}));
  }
  const n = ests[0] && finite2(ests[0].analysts) ? ests[0].analysts : null;
  add(rule("analysts", c.analysts.mode, n == null ? "unknown" : cmp(n >= c.analysts.warnUnder), { analysts: n, min: c.analysts.warnUnder }));
  add(rule("coverage", c.analysts.cautionMode, n == null ? "unknown" : cmp(n >= c.analysts.cautionUnder), { analysts: n, min: c.analysts.cautionUnder }));
  const cl = inp?.checklist;
  const bull = num2(cl?.articlesBull), bear = num2(cl?.articlesBear);
  add(rule("articles", c.articles.mode, bull == null || bear == null ? "unknown" : cmp(bull >= c.articles.minBullish && bear >= c.articles.minBearish && bull + bear >= c.articles.minTotal), { bull, bear, minTotal: c.articles.minTotal }));
  const filled = (s) => !!s && s.trim().length > 0;
  const thesisDone = filled(cl?.thesis) && (!c.thesis.requireRisks || filled(cl?.risks));
  add(rule("thesis", c.thesis.mode, thesisDone ? "pass" : "unknown", { thesis: yes(filled(cl?.thesis)), risks: yes(filled(cl?.risks)), requireRisks: yes(c.thesis.requireRisks) }));
  if (on(c.riskFlags.mode)) {
    const country = c.riskFlags.country && cl?.countryRisk != null ? cl.countryRisk : null;
    const cyclical = c.riskFlags.cyclical && cl?.cyclical != null ? cl.cyclical : null;
    if (country) flags.push("country_risk");
    if (cyclical) flags.push("cyclical");
    const st = country == null && cyclical == null ? "unknown" : country || cyclical ? "fail" : "pass";
    add(rule("riskFlags", c.riskFlags.mode, st, { country: country == null ? null : yes(country), cyclical: cyclical == null ? null : yes(cyclical) }));
  }
  if (c.signals.chart) add(rule("chart", "info", cl?.chartViewed ? "pass" : "unknown", { viewed: cl?.chartViewed == null ? null : yes(cl.chartViewed) }));
  const gates = rules.filter((r) => r.mode === "gate");
  const failing = gates.filter((r) => r.st === "fail");
  let status;
  if (failing.length === 0) status = gates.some((r) => r.st === "unknown" || r.st === "na") ? "data" : "pass";
  else if (failing.length === 1 && short.has(failing[0].id)) {
    status = "near";
    flags.push("one_step_short:" + failing[0].id);
  } else status = "fail";
  const passedScore = rules.filter((r) => r.mode === "score" && r.st === "pass").length;
  const fs = [factors.prof, factors.growth, factors.val].filter(finite2);
  const score = passedScore + (fs.length ? fs.reduce((a, b) => a + b, 0) / fs.length : 0);
  return { s: m.s, status, score, valFactor: factors.val, grades, rules, flags: [...new Set(flags)] };
}
var STATUS_RANK2 = { pass: 0, near: 1, data: 2, fail: 3 };
function compareRows(a, b) {
  return STATUS_RANK2[a.status] - STATUS_RANK2[b.status] || (b.valFactor ?? -1) - (a.valFactor ?? -1) || b.score - a.score || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0);
}
var orderRows = (rows) => [...rows].sort(compareRows);
function valueCtx(m, c, inputs, today) {
  if (!inputs) return {};
  const v = valueByMethod(c, { price: m.price, eps: m.eps, inputs, asOf: today });
  const value = c.value.method === "eps5y_pe_wacc" ? void 0 : v.gate.ok ? { pass: v.gate.pass, marginPct: v.gate.marginPct } : null;
  const w = v.secondWay;
  const secondWay = w?.ok ? { pass: w.value.pass, marginPct: w.value.marginPct, buyBelow: w.value.buyBelow, label: w.value.label } : null;
  return { value, secondWay };
}
function screenAll(metrics, crit, inputs, ctx) {
  const c = asV2(crit);
  const stats = sectorStats(metrics, c, ctx);
  const base = { today: ctx.today, sessionAge: ctx.sessionAge, sectorMed: ctx.sectorMed };
  const byCo = /* @__PURE__ */ new Map();
  for (const [k, v] of Object.entries(inputs)) if (v && (k === companyKey(k) || !byCo.has(companyKey(k)))) byCo.set(companyKey(k), v);
  return orderRows(metrics.map((m) => {
    const inp = byCo.get(companyKey(m.s)) ?? null;
    return screenOne(m, stats, c, inp, { ...base, ...valueCtx(m, c, inp, ctx.today) });
  }));
}

// src/lib/compute51.ts
function compute51(p) {
  if (p.mode === "screen" && Array.isArray(p.metrics) && p.metrics.length <= 3e3 && /^\d{4}-\d{2}-\d{2}$/.test(p.today)) {
    const ctx = { today: p.today };
    return { ctx, rows: screenAll(p.metrics, p.criteria, p.inputs, ctx), stats: sectorStats(p.metrics, p.criteria, ctx) };
  }
  if (p.mode === "forward" && Array.isArray(p.plans) && p.plans.length <= 5e3 && (p.cost === null || Number.isFinite(p.cost))) return forwardTest(p.plans, p.cost);
  if (p.mode === "balance" && p.plan.candidates.length <= 3e3 && p.plan.holdings.length <= 500 && p.plan.model.core.length <= 12 && Number.isFinite(p.plan.equity) && (p.plan.model.slots ?? 10) <= 50)
    return buildLtPlan({ ...p.plan, holdings: new Map(p.plan.holdings) });
  throw Error("Invalid calculation");
}
export {
  compute51
};
