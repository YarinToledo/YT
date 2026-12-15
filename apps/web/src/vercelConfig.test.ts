import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Vercel runs `ignoreCommand` before each build: exit 0 skips the build,
// exit 1 builds. Only main (the live site) should build, so a push to a PR
// branch doesn't use up the daily deployment quota. A deploy without a git
// ref (CLI) still builds.
const config = JSON.parse(
  readFileSync(fileURLToPath(new URL('../vercel.json', import.meta.url)), 'utf8'),
) as { ignoreCommand?: string };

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
