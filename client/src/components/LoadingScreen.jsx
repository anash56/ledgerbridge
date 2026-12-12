export default function LoadingScreen({ label = 'Loading LedgerBridge' }) {
  return <main className="loading-screen"><span className="spinner" aria-hidden="true" /><p>{label}</p></main>
}
