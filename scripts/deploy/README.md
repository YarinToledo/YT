# Deploying the Edge Functions

After each merge to `main` that changes `supabase/functions/`, the **Deploy functions** workflow
(`.github/workflows/deploy-functions.yml`) does the following:

1. **Works out which functions changed** (`changed-functions.mjs`). A function counts as changed when any file it is
   built from changed: its own folder, or a `_shared` file it imports, directly or through another shared file.
   Changes to tests and snapshots are ignored.
2. **Waits for Yarin.** The deploy job runs in the GitHub environment `production`, and Yarin is its required
   reviewer. GitHub sends him a notification, and nothing deploys until he presses **Approve** (on the site or in the
   GitHub app).
3. **Deploys the functions one at a time** (`deploy.sh`) and runs a smoke check after each one (`smoke.mjs`):
   - an `OPTIONS` request, and a `POST` without sign-in;
   - the expected answers are in `smoke.json`, measured against production;
   - neither request runs any work: no Telegram, no AI, no writes.
4. **Rolls back when a smoke check fails.** It deploys that function again from the commit `main` was on before the
   merge, checks it, and stops. Later functions are not deployed, and the run fails with a clear summary.

**Migrations are never run here.** If a merge carries a file in `supabase/migrations/`, the workflow deploys nothing
and fails with a message. Run the migration by hand, with Yarin's approval, and then run the workflow by hand.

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

Go to **Actions → Deploy functions → Run workflow**, and enter the functions separated by spaces, for example
`day-plan watchdog`. The run still waits for Yarin's approval.

**A manual run has no automatic rollback**, because there is no "before" commit to go back to. If a smoke check
fails, the run stops and says so. Roll back as described below.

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
