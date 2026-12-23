# TTT Research 1.0

The signed-in web app reads the owner's saved reports through `ttt_r1_reports()`. It has no access to the scheduler secret or the write functions. The research service does not submit orders or write portfolio positions or quotes.

The files under setup document a **fresh installation only**. They are deliberately outside the migration runner. Do not reapply them to the running project. Neither private history nor a list of holdings is stored in Git.

1. After the main schema is available, create the private store with 01-store.sql. It requires Vault and pgcrypto. Provision the watch rows privately with per-issuer evidence, the cutoff day and a nonempty array of dated observations. Verify the enrolled symbols and the single intended owner before running 02-owner.sql. That script fails closed for ambiguous owners. Review owner access again before changing the enrollment.
2. Bundle edge.mjs as ESM for the private Supabase function ttt-r1-private. Configure SEC_CONTACT and TTT_R1_CRON_SHA256 in the server environment. The latter is the lowercase SHA-256 hex digest of the Vault-generated cron secret. The deployed build uses the equivalent build-time digest. Never commit either value. This endpoint authenticates the private scheduler header. Browsers call only the signed-in report RPC.
3. Review 03-schedule.sql.example and replace the project placeholder with the intended project's hostname identifier. Verify the Vault URL matches. Cron and pg_net must be available. Validate the completed job rows against HTTP status, SEC check time, answer coverage and market date independently.

The four scheduled checks run in UTC. A check can succeed while the latest price day is older. Newer analyst surveys are kept separate from the original research cutoff. Historical reconstruction is labelled in the app.

Run `node --test research-cloud/*.test.mjs` from the repository root. The browser bundle never imports the private service.
