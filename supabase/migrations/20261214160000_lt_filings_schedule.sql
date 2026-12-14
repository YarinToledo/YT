-- Moves the lt-filings schedule (20261214150000_lt_filings.sql) off the minutes that lt-facts runs (*/2, the even
-- minutes): filings at :07 and :37, Monday to Friday (UTC). Both jobs call SEC; at :00 and :30 together they could reach
-- about 13 requests a second, above SEC's 10. Idempotent; needs 20261214150000_lt_filings.sql (lt_invoke with 'filings').

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron is not installed: lt-filings not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lt-filings';
  perform cron.schedule('lt-filings', '7,37 * * * 1-5', 'select public.lt_invoke(''filings'')');
end $$;
