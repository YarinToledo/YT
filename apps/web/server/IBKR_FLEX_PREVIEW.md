# IBKR short-term read-only preview

Open Trade Journal → Short term → Refresh IBKR statement. This panel shows the Flex Activity statement's period, net/ending cash by currency (base summary is not additive with currency rows), positions and individual executions. It does not store or reconcile journal records; repeated refreshes replace the snapshot. It does not show current orders, send orders, or fetch live prices.

In the existing Vercel project, keep these variables server-side (no `VITE_` prefix) and scope them to **Preview** for **feature/ttt-ibkr-flex** only. Redeploy this exact branch after adding them.

- `IBKR_FLEX_TOKEN`: token from IBKR Client Portal's Flex Web Service settings.
- `IBKR_FLEX_QUERY_ID`: ID of the XML Activity Flex Query.
- `IBKR_FLEX_ACCOUNT_ID`: IBKR account selected in that query. Account IDs must match exactly.
- `IBKR_FLEX_OWNER_ID`: UUID of the one authorized TTT user in the existing Supabase Authentication users list, not the broker ID.

Preview also uses the project's existing Supabase URL and anon key; no new database or migration. Use Vercel's system environment variables; the server fails closed outside the exact preview branch or for any other TTT user. Use deployment protection. Never commit any real XML, authorization header, or Flex credential.

For acceptance, sign in as the authorized user, fetch the same query twice and compare the count, signed commissions and closing cash with the original report. Verify any non-empty positions against a dated broker report before relying on them. No configuration means no live request.
