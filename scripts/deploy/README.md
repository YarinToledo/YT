# Deploying the Edge Functions

After each merge to `main` that changes `supabase/functions/`, the **Deploy functions** workflow
(`.github/workflows/deploy-functions.yml`) does the following:

1. **Works out which functions changed since the last full deploy** (`plan.mjs`, `changed-functions.mjs`).
   - **The comparison point** is the commit of the last run of this workflow that succeeded and deployed everything
     that had changed: a push run, or a manual run with `changed` or `all`. It is not the commit `main` was on before
     this push.
   - **Why:** a run that GitHub cancels in the queue (because a newer merge arrived), or one Yarin rejects, leaves its
     changes undeployed. The next run then picks them up.
   - **What counts as changed:** a function counts as changed when any file it is built from changed: its own folder,
     or a `_shared` file it imports, directly or through another shared file. Changes to tests and snapshots are
     ignored.
2. **Waits for Yarin.** The deploy job runs in the GitHub environment `production`, and Yarin is its required
   reviewer. GitHub sends him a notification, and nothing deploys until he presses **Approve** (on the site or in the
   GitHub app).
3. **Deploys the functions one at a time** (`deploy.sh`) and runs a smoke check after each one (`smoke.mjs`):
   - an `OPTIONS` request, and a `POST` without sign-in;
   - the expected answers are in `smoke.json`, measured against production;
   - neither request runs any work: no Telegram, no AI, no writes.
4. **Rolls back when a smoke check fails.** It deploys that function again from the commit of the last full deploy,
   whose functions were all live, checks it, and stops. Later functions are not deployed, and the run fails with a clear summary.

**Migrations are never run here.** While there is a file in `supabase/migrations/` that changed since the last full
deploy, every push run deploys nothing and fails with a message. To clear it:
1. Run the migration by hand, with Yarin's approval.
2. Run the workflow by hand with `changed`.

That run deploys everything that changed and becomes the new comparison point.

## One-time setup (Yarin)

### 1. A dedicated token

1. Go to supabase.com → **Account → Access Tokens → Generate new token**.
2. Name it `github-deploy-functions`, so that it can be revoked on its own.
3. Copy it once. Don't paste it anywhere else, and don't commit it.

### 2. The `production` environment, holding the token only there

1. Go to the GitHub repo → **Settings → Environments → New environment** → `production`.
2. Under **Deployment protection rules**:
   - tick **Required reviewers** and add yourself;
   - optionally, tick **Prevent self-review** off, so you can approve your own merges.
3. Under **Deployment branches and tags**, choose **Selected branches** → `main`.
4. Under **Environment secrets → Add secret**: name `SUPABASE_ACCESS_TOKEN`, value the token.
5. Under **Environment variables → Add variable**: name `SUPABASE_PROJECT_REF`, value the project ref (from
   Supabase → Project Settings → General).

Don't add the token under **Settings → Secrets and variables → Actions** (the repo-wide secrets). Kept in the
environment, only the approved deploy job can read it.

To revoke access, delete the token in Supabase. The workflow then fails at the deploy step with a clear error.

## Running by hand

Go to **Actions → Deploy functions → Run workflow**. Every manual run still waits for Yarin's approval. The
`functions` field takes one of three values:

- **`changed`** (the default) deploys everything that changed since the last full deploy, even when that includes a
  migration (you've run it). It rolls back to the last full deploy.
  - If there is a migration since the last full deploy but no function to deploy, the run fails on purpose. Otherwise
    it would succeed without deploying anything, and the next push would no longer see the migration. Run `changed`
    again once a function changes.
- **`all`** deploys every function. Use it for the very first run, when there is no full deploy on record yet, so a
  push run cannot tell what changed. It becomes the comparison point for later runs.
- **Names separated by spaces**, for example `day-plan watchdog`, deploy only those functions. **These runs have no
  automatic rollback** and don't count as a full deploy. If a smoke check fails, the run stops and says so. Roll back
  as described below.

## Rolling back

To put back the version of a function from a given commit, from a clean checkout:

```bash
git worktree add /tmp/rollback <good-commit>
```

```bash
cd /tmp/rollback && supabase functions deploy <function> --project-ref <ref> --use-api
```

```bash
node scripts/deploy/smoke.mjs <function>
```

Run the last command with `SUPABASE_PROJECT_REF` set.

The Supabase dashboard also keeps earlier versions of each function (Edge Functions → the function → Versions).

## Adding a function

Add a line to `smoke.json` with what the new function answers to `OPTIONS` and to a `POST` without sign-in. Measure
both against production, read only, after the first manual deploy. Until the line exists, `deployFunctions.test.ts`
fails.
