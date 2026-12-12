import { ArrowRight, Construction } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function ModulePlaceholder({ title, description, nextPhase }) {
  return <section className="module-placeholder"><span className="placeholder-icon"><Construction size={23}/></span><p className="eyebrow">LEDGERBRIDGE WORKSPACE</p><h1>{title}</h1><p>{description}</p><div className="placeholder-note"><strong>Scheduled for Frontend Phase {nextPhase}</strong><span>This section will be connected to its existing backend APIs in its planned implementation phase.</span></div><Link to="/dashboard" className="text-link">Back to dashboard <ArrowRight size={15}/></Link></section>
}
