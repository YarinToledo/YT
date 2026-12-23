import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  test: { include: ['src/**/*.test.ts', '../../supabase/functions/*/*.test.ts', '../../supabase/functions/*/*.test.js'] },
  plugins: [react(), { name: 'deployed-account-api', apply: 'build', config: () => ({
    define: { 'import.meta.env.VITE_TTT_ACCOUNT_API': JSON.stringify('account_v51') }
  }) }],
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
