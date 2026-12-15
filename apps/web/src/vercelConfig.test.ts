import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';

// Vercel runs `ignoreCommand` before each build: exit 0 skips the build,
// exit 1 builds. Only main (the live site) should build, so a push to a PR
// branch doesn't use up the daily deployment quota. A deploy without a git
// ref (CLI) still builds.
const config = JSON.parse(
  readFileSync(fileURLToPath(new URL('../vercel.json', import.meta.url)), 'utf8'),
) as { ignoreCommand?: string; git?: { deploymentEnabled?: boolean | Record<string, boolean> } };

function builds(ref: string | undefined): boolean {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH };
  if (ref !== undefined) env.VERCEL_GIT_COMMIT_REF = ref;
  try {
    execFileSync('sh', ['-c', config.ignoreCommand ?? 'exit 1'], { env, stdio: 'ignore' });
    return false; // exit 0: Vercel skips the build
  } catch {
    return true; // exit 1: Vercel builds
  }
}

describe('vercel.json ignoreCommand', () => {
  it('is set', () => {
    expect(typeof config.ignoreCommand).toBe('string');
  });
  it('builds main', () => {
    expect(builds('main')).toBe(true);
  });
  it('skips PR branches', () => {
    for (const ref of ['fix/term-labels-lock', 'feature/x', 'main-copy', 'dependabot/npm/vite-6']) {
      expect(builds(ref)).toBe(false);
    }
  });
  it('builds when there is no git ref (deploy from the CLI)', () => {
    expect(builds(undefined)).toBe(true);
    expect(builds('')).toBe(true);
  });
});

// `git.deploymentEnabled` stops Vercel from creating a deployment at all for a branch other than main: the deployment
// quota is counted before ignoreCommand runs, so a skipped build still used it up. Vercel's rule (docs: Git
// configuration): keys are minimatch patterns; a branch no key matches deploys (default true); a branch that matches
// several keys deploys when at least one of them is true. In minimatch "*" does not match "/", so `feature/x` needs "**".
function deploys(branch: string): boolean {
  const rules = config.git?.deploymentEnabled;
  if (typeof rules === 'boolean') return rules;
  const hits = Object.entries(rules ?? {}).filter(([pattern]) => matchesGlob(branch, pattern));
  return hits.length === 0 || hits.some(([, on]) => on);
}

describe('vercel.json git.deploymentEnabled', () => {
  it('main deploys: its own key wins over the catch-all', () => {
    expect(config.git?.deploymentEnabled).toMatchObject({ main: true });
    expect(deploys('main')).toBe(true);
  });
  it('no other branch gets a deployment, with or without "/" in its name', () => {
    for (const ref of ['main-copy', 'branding-toledo', 'feature/forward-test-lib', 'fix/today-risk-cap', 'dependabot/npm_and_yarn/vite-6']) {
      expect(deploys(ref), ref).toBe(false);
    }
  });
  it('ignoreCommand stays as a second guard', () => {
    expect(builds('feature/x')).toBe(false);
  });
});
