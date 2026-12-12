import { AlertCircle, RefreshCw } from 'lucide-react'

export function PageHeading({ eyebrow, title, description, actions }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-subtitle">{description}</p></div>{actions && <div className="heading-actions">{actions}</div>}</div>
}
export function ErrorState({ message, onRetry }) {
  return <div className="alert alert-error" role="alert"><span><AlertCircle size={16}/> {message}</span>{onRetry && <button onClick={onRetry}><RefreshCw size={14}/> Retry</button>}</div>
}
export function EmptyState({ title = 'Nothing here yet', description = 'Records will appear here when they are available.' }) {
  return <div className="empty-state"><strong>{title}</strong><span>{description}</span></div>
}
export function StatusPill({ status }) {
  return <span className={`status-pill status-${String(status || 'pending').toLowerCase().replaceAll('_', '-')}`}>{String(status || '—').replaceAll('_', ' ')}</span>
}
export const formatCurrency = (value, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value || 0))
export const formatDate = (value) => value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
