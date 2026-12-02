import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  test: { include: ['src/**/*.test.ts', '../../supabase/functions/market-data/*.test.ts', '../../supabase/functions/day-plan/*.test.ts', '../../supabase/functions/long-term/*.test.ts', '../../supabase/functions/watchdog/*.test.ts'] },
  plugins: [react()],
  server: { port: 5173 },
})
