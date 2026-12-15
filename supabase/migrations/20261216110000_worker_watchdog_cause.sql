-- worker_watchdog.cause: why the watchdog's open 'disconnected' state is bad, so that a change of cause while still down
-- (say tws_down, then other_ip) can send one new message with the new thing to do (watchdog/logic.ts, item 8 of the
-- 2026-12-15 automation plan; until this column exists such a change sends nothing).
-- Values: the worker's conn states that are a cause (worker.py conn_state; watchdog CONN_STATES minus ok and no_slot);
-- null when the state is ok or silent, and on every row before this migration. Table access is unchanged (the
-- watchdog writes with the service role; "signed-in users read watchdog state" reads). Idempotent: safe to run more
-- than once (the check is part of the column, so it is added with it and only then).

alter table public.worker_watchdog
  add column if not exists cause text
  constraint worker_watchdog_cause_check check (cause is null or cause in ('tws_down', 'live_account', 'ibkr_link', 'other_ip'));
