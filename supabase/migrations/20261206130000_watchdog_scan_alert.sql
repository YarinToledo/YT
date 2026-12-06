-- Watchdog: alert once per session day when the after-close scan is late (audit DI-7). The watchdog function stores the
-- day it already alerted about here, so the 5-minute check sends one message, not one per run. Idempotent.
-- Apply BEFORE deploying the watchdog function that selects this column.
alter table public.worker_watchdog add column if not exists scan_alerted_day date;
