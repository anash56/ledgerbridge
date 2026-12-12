import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, ClipboardList, CreditCard, FileText, Plus, RefreshCw, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import OrganizationFilter from '../../components/OrganizationFilter'
import { getRole, canAccess } from '../../utils/access'

const currency = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0))
const number = (value) => new Intl.NumberFormat('en-IN').format(Number(value || 0))

function MetricCard({ label, value, note, icon: Icon, tone = 'teal' }) {
  return <article className="metric-card"><div className="metric-top"><span>{label}</span><span className={`metric-icon metric-${tone}`}><Icon size={18}/></span></div><strong className="metric-value">{value}</strong><p className="metric-note">{note}</p></article>
}

function StatusPill({ status }) {
  return <span className={`status-pill status-${String(status || 'pending').toLowerCase().replaceAll('_', '-')}`}>{String(status || 'Pending').replaceAll('_', ' ')}</span>
}

export default function DashboardPage() {
  const { user } = useAuth()
  const isPlatformAdmin = getRole(user) === 'PLATFORM_ADMIN'
  const [organizationId, setOrganizationId] = useState('')
  const hasScope = !isPlatformAdmin || Boolean(organizationId)
  const [dashboard, setDashboard] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)

  const loadDashboard = useCallback(async () => {
    setError('')
    if (!hasScope) {
      setDashboard(null)
      setLastUpdated(null)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const response = await api.get('/reports/dashboard', { params: isPlatformAdmin ? { organizationId } : {} })
      setDashboard(response.data?.data || response.data)
      setLastUpdated(new Date())
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setLoading(false) }
  }, [hasScope, isPlatformAdmin, organizationId])

  useEffect(() => { loadDashboard() }, [loadDashboard])

  const summary = dashboard?.summary || dashboard || {}
  const orders = summary.orders || {}
  const invoices = summary.invoices || {}
  const payments = summary.payments || {}
  const recentOrders = dashboard?.recentOrders || []
  const recentPayments = dashboard?.recentPayments || []
  const firstName = (user?.name || user?.fullName || user?.email || 'there').split(/[\s@]/)[0]

  return <div className="dashboard-page">
    <div className="page-heading"><div><p className="eyebrow">YOUR BUSINESS AT A GLANCE</p><h1>Good morning, {firstName}</h1><p className="page-subtitle">Here’s what’s happening across your workspace today.</p></div><div className="heading-actions">{isPlatformAdmin && <OrganizationFilter user={user} value={organizationId} onChange={setOrganizationId} allowAll={false}/>}<button className="button button-secondary" onClick={loadDashboard} disabled={loading || !hasScope}><RefreshCw size={16} className={loading ? 'spin' : ''}/> Refresh</button>{canAccess(user, ['ORDER_CREATE']) && !isPlatformAdmin && <Link className="button button-primary" to="/orders"><Plus size={17}/> New order</Link>}</div></div>
    {error && <div className="alert alert-error" role="alert"><span>{error}</span><button onClick={loadDashboard}>Try again</button></div>}
    {!hasScope ? <section className="panel dashboard-scope-prompt"><strong>Select an organization</strong><span>Platform Admin dashboard metrics are scoped to one organization. Choose a workspace above to load its data.</span></section> : <>
    <div className="section-heading"><div><h2>Overview</h2><p>Performance summary for {dashboard?.organization?.name || user?.organization?.name || 'your organization'}</p></div>{lastUpdated && <span className="updated-label">Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}</div>
    <div className="metrics-grid">
      <MetricCard label="Total orders" value={loading ? '—' : number(orders.total)} note={`${number(orders.pending)} awaiting action`} icon={ClipboardList} tone="teal"/>
      <MetricCard label="Invoices" value={loading ? '—' : number(invoices.total)} note={`${number(invoices.approved)} approved`} icon={FileText} tone="blue"/>
      <MetricCard label="Payments received" value={loading ? '—' : currency(payments.total)} note={`${number(payments.count)} recorded transactions`} icon={CreditCard} tone="green"/>
      <MetricCard label="Team members" value={loading ? '—' : number(dashboard?.activeTeamMembers)} note="Active in your workspace" icon={Wallet} tone="violet"/>
    </div>
    <div className="dashboard-grid">
      <section className="panel recent-panel"><div className="panel-heading"><div><h2>Recent orders</h2><p>Latest activity from your order pipeline</p></div><Link to={isPlatformAdmin ? "/reports" : "/orders"}>View all <ArrowRight size={15}/></Link></div>{loading ? <div className="table-loading">Loading orders…</div> : recentOrders.length ? <div className="table-scroll"><table><thead><tr><th>Order</th><th>Created</th><th>Amount</th><th>Status</th></tr></thead><tbody>{recentOrders.slice(0, 5).map((order) => <tr key={order.id}><td><strong>{order.orderNumber}</strong><small>{order.createdBy?.name || order.createdBy?.email || 'Workspace member'}</small></td><td>{order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</td><td className="amount-cell">{currency(order.totalAmount)}</td><td><StatusPill status={order.status}/></td></tr>)}</tbody></table></div> : <div className="empty-state"><ClipboardList size={24}/><strong>No orders yet</strong><span>New orders will appear here.</span></div>}</section>
      <section className="panel pipeline-panel"><div className="panel-heading"><div><h2>Order pipeline</h2><p>Current order distribution</p></div></div><div className="pipeline-total"><strong>{loading ? '—' : number(orders.total)}</strong><span>Total orders</span></div><div className="pipeline-list"><div><span className="pipeline-dot dot-pending"/><span>Pending</span><strong>{number(orders.pending)}</strong></div><div><span className="pipeline-dot dot-approved"/><span>Approved</span><strong>{number(orders.approved)}</strong></div><div><span className="pipeline-dot dot-invoiced"/><span>Invoiced</span><strong>{number(orders.invoiced)}</strong></div><div><span className="pipeline-dot dot-rejected"/><span>Rejected</span><strong>{number(orders.rejected)}</strong></div></div><Link className="text-link" to={isPlatformAdmin ? "/reports" : "/orders"}>Explore orders <ArrowRight size={15}/></Link></section>
      <section className="panel payments-panel"><div className="panel-heading"><div><h2>Recent payments</h2><p>Latest incoming transactions</p></div><Link to={isPlatformAdmin ? "/reports" : "/payments"}>View all <ArrowRight size={15}/></Link></div>{loading ? <div className="table-loading">Loading payments…</div> : recentPayments.length ? <div className="payment-list">{recentPayments.slice(0, 4).map((payment) => <div className="payment-row" key={payment.id}><span className="payment-icon"><CreditCard size={17}/></span><span className="payment-main"><strong>{payment.invoice?.invoiceNumber || payment.reference || 'Payment received'}</strong><small>{payment.mode || 'Payment'} · {payment.paidAt ? new Date(payment.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</small></span><strong className="payment-amount">{currency(payment.amount)}</strong></div>)}</div> : <div className="empty-state compact-empty"><CreditCard size={22}/><strong>No payments recorded</strong></div>}</section>
      {!isPlatformAdmin && <section className="panel quick-panel"><div className="panel-heading"><div><h2>Quick actions</h2><p>Common tasks, one click away</p></div></div><div className="quick-actions"><Link to="/orders"><span className="quick-icon quick-teal"><ClipboardList size={18}/></span><span><strong>Create an order</strong><small>Start a new order request</small></span><ArrowRight size={16}/></Link><Link to="/payments"><span className="quick-icon quick-blue"><CreditCard size={18}/></span><span><strong>Record a payment</strong><small>Log an incoming payment</small></span><ArrowRight size={16}/></Link><Link to="/reconciliation"><span className="quick-icon quick-green"><Wallet size={18}/></span><span><strong>Review balances</strong><small>See outstanding invoices</small></span><ArrowRight size={16}/></Link></div></section>}
    </div>
    <p className="dashboard-footnote">Figures reflect the data returned by your organization’s reporting API.</p>
    </>}
  </div>
}
