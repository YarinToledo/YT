import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { env } from 'node:process'

export default defineConfig({
  define: {
    'import.meta.env.VITE_IBKR_FLEX_PREVIEW': JSON.stringify(
      env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'feature/ttt-ibkr-flex'
      || !env.VERCEL_ENV && env.VITE_IBKR_FLEX_PREVIEW === '1' ? '1' : '0',
    ),
  },
  test: { include: ['src/**/*.test.ts', 'server/*.test.ts', '../../supabase/functions/market-data/*.test.ts', '../../supabase/functions/day-plan/*.test.ts', '../../supabase/functions/long-term/*.test.ts', '../../supabase/functions/watchdog/*.test.ts', '../../supabase/functions/research-thesis/*.test.js'] },
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Long-lived pieces in their own files: a code change re-downloads only the app chunk, and the browser fetches
        // these in parallel. The pages other than My portfolio are lazy (App.tsx).
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'vendor-react'
          if (id.includes('node_modules/@supabase/')) return 'vendor-supabase'
          if (/src\/lib\/([a-z0-9]+-he|research\/he)\.ts$/.test(id)) return 'i18n-he'
        },
      },
    },
  },
  server: { port: 5173 },
})
