# Scanner observer — cloud worker

No client needs to be running for queue processing. The IBKR publisher must still send daily_scan and opening_bars to market_signals. The FMP hook captures authenticated scan requests only. No new provider polling, orders, portfolio writes or automatic rule tuning. The scheduled reconciliation also captures up to 15 days of retained IBKR data.

Activation order after private review:
1. Verify pg_cron, pg_net, Vault and the existing lt_project_url and lt_anon_key. Each dispatch creates a one-use ticket valid for two minutes. Only the worker service role can claim it.
2. Apply the capture migration, deploy observer, separately approve and deploy the market-data hook for FMP and apply the schedule migration. Verify the scheduled HTTP status, job backlog and report timestamps with clients closed. Jobs are revision-checked and retry on subsequent ticks. Monitor failed requests and missing feed days. A silent upstream feed cannot advance outcomes.
3. Verify account isolation, then enable VITE_OBSERVER_CLOUD=1 for the web build. The UI reads up to 30 reported dates per feed. Disable the UI flag, revert the FMP hook if enabled and unschedule ttt-scan-observer to pause processing. Pause IBKR capture separately via the capture_observer trigger if needed. Keep archives private and review retention before general rollout.

A signal is one symbol, strategy, session and feed. Store raw observations separately. Prefer the first timely confirmed scan to a provisional match. Same-day or late setups stay retrospective. Returns measure close-to-close moves, not fills. SPY comparisons use paired observations. Opening touches use contiguous five-minute bars in the first half hour. Missing symbols, benchmarks and incomplete windows may bias the measured subset. The target convention is 3R. No performance inference from the short private replay.
