import { Landmark } from 'lucide-react'

export default function Brand({ compact = false }) {
  return <div className={`brand ${compact ? 'brand-compact' : ''}`}>
    <span className="brand-mark"><Landmark size={20} strokeWidth={2.2} /></span>
    {!compact && <span className="brand-name">Ledger<span>Bridge</span></span>}
  </div>
}
