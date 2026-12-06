/** The original V03.2 metallic lockup, not a regenerated logo. */
export default function TradingWordmark({ alt = 'TTT — The Trading Team', eager = false }: { alt?: string; eager?: boolean }) {
  return <img className="ttt-wordmark" src="/ttt-v032-metallic.webp" alt={alt} width="1050" height="525" loading={eager ? 'eager' : 'lazy'} decoding="async" />
}
