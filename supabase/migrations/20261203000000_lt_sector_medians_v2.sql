-- Long-term rule set V2 (invest3-merged §7 item 14): lt_sector_medians also accepts the Seeking Alpha sector medians of
-- PEG (Non-GAAP FWD) and EPS long-term growth (3-5Y CAGR), so one sector's medians can be shared across its stocks.
-- Per-stock copies (lt_inputs.data.sectorMed) need no migration: data is jsonb.
-- Idempotent: safe to run more than once. Needs 20261202000000_long_term.sql.
-- Every check these medians feed is a rule check from the course lessons, not a recommendation.

do $$
begin
  if to_regclass('public.lt_sector_medians') is null then
    raise notice 'lt_sector_medians is missing: run 20261202000000_long_term.sql first';
    return;
  end if;
  alter table public.lt_sector_medians drop constraint if exists lt_sector_medians_metric_check;
  alter table public.lt_sector_medians add constraint lt_sector_medians_metric_check
    check (metric in ('gm', 'om', 'nm', 'revY', 'pe', 'fwdPe', 'peg', 'ltg'));
end $$;
