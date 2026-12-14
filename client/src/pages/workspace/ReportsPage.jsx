import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Download, FileText, RefreshCw, Search, Wallet, X } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { EmptyState, ErrorState, PageHeading, StatusPill, formatCurrency, formatDate } from '../../components/DataState'
import OrganizationFilter from '../../components/OrganizationFilter'
import { canAccess, getRole } from '../../utils/access'

function dateInput(daysAgo = 0) {
  const date = new Date()
  date.setDate(date.getDate() - daysAgo)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function Metric({ label, value, detail, icon: Icon }) {
  return <article className="metric-card report-metric"><div className="metric-top"><span>{label}</span><span className="metric-icon metric-teal"><Icon size={17}/></span></div><strong className="metric-value">{value}</strong><p className="metric-note">{detail}</p></article>
}

function ChartPanel({ title, subtitle, children }) {
  return <section className="panel report-chart-panel"><div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div></div><div className="report-chart">{children}</div></section>
}

export default function ReportsPage() {
  const { user } = useAuth()
  const role = getRole(user)
  const isPlatformAdmin = role === 'PLATFORM_ADMIN'
  const canViewOrders = canAccess(user, ['ORDER_VIEW'])
  const canViewInvoices = canAccess(user, ['INVOICE_VIEW'])
  const canViewPayments = canAccess(user, ['PAYMENT_VIEW'])
  const [organizationId, setOrganizationId] = useState('')
  const [from, setFrom] = useState(dateInput(29))
  const [to, setTo] = useState(dateInput(0))
  const [query, setQuery] = useState('')
  const [orderStatus, setOrderStatus] = useState('')
  const [invoiceStatus, setInvoiceStatus] = useState('')
  const [paymentMode, setPaymentMode] = useState('')
  const [userId, setUserId] = useState('')
  const [users, setUsers] = useState([])
  const [analytics, setAnalytics] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [returned, setReturned] = useState(0)
  const [loading, setLoading] = useState(true)
  const [transactionsLoading, setTransactionsLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const analyticsRequestRef = useRef(0)
  const transactionsRequestRef = useRef(0)

  const hasScope = !isPlatformAdmin || Boolean(organizationId)
  const params = useMemo(() => ({
    ...(isPlatformAdmin && organizationId ? { organizationId } : {}),
    ...(from ? { from } : {}), ...(to ? { to } : {}),
  }), [isPlatformAdmin, organizationId, from, to])
  const transactionParams = useMemo(() => ({
    ...params,
    ...(userId ? { userId } : {}),
    ...(query.trim() ? { q: query.trim() } : {}),
    ...(orderStatus ? { status: orderStatus } : {}),
    ...(invoiceStatus ? { invoiceStatus } : {}),
    ...(paymentMode ? { mode: paymentMode } : {}),
    limit: 100,
  }), [params, userId, query, orderStatus, invoiceStatus, paymentMode])

  useEffect(() => {
    if (!hasScope) {
      return undefined
    }
    let active = true
    api.get('/reports/users', { params: isPlatformAdmin && organizationId ? { organizationId } : {} })
      .then((response) => {
        if (active) setUsers(response.data?.data?.users || [])
      })
      .catch(() => {
        if (active) setUsers([])
      })
    return () => { active = false }
  }, [hasScope, isPlatformAdmin, organizationId])

  const loadAnalytics = useCallback(async () => {
    const requestId = ++analyticsRequestRef.current
    if (!hasScope) {
      setAnalytics(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const analyticsResponse = await api.get('/reports/analytics', { params })
      if (requestId !== analyticsRequestRef.current) return
      setAnalytics(analyticsResponse.data?.data || null)
    } catch (requestError) {
      if (requestId !== analyticsRequestRef.current) return
      setError(getApiError(requestError))
    } finally {
      if (requestId === analyticsRequestRef.current) setLoading(false)
    }
  }, [hasScope, params])

  const loadTransactions = useCallback(async () => {
    const requestId = ++transactionsRequestRef.current
    if (!hasScope) {
      setTransactions([])
      setReturned(0)
      setTransactionsLoading(false)
      return
    }
    setTransactionsLoading(true)
    setError('')
    try {
      const transactionResponse = await api.get('/reports/transactions', { params: transactionParams })
      if (requestId !== transactionsRequestRef.current) return
      setTransactions(transactionResponse.data?.data?.results || [])
      setReturned(transactionResponse.data?.data?.returned || 0)
    } catch (requestError) {
      if (requestId !== transactionsRequestRef.current) return
      setError(getApiError(requestError))
    } finally {
      if (requestId === transactionsRequestRef.current) setTransactionsLoading(false)
    }
  }, [hasScope, transactionParams])

  const load = useCallback(() => {
    loadAnalytics()
    loadTransactions()
  }, [loadAnalytics, loadTransactions])

  useEffect(() => {
    if (!hasScope) return undefined
    const controller = new AbortController()
    const requestId = ++analyticsRequestRef.current
    api.get('/reports/analytics', { params, signal: controller.signal })
      .then((analyticsResponse) => {
        if (requestId !== analyticsRequestRef.current) return
        setAnalytics(analyticsResponse.data?.data || null)
        setError('')
      })
      .catch((requestError) => {
        if (requestError?.code === 'ERR_CANCELED' || requestId !== analyticsRequestRef.current) return
        setError(getApiError(requestError))
      })
      .finally(() => {
        if (requestId === analyticsRequestRef.current) setLoading(false)
      })
    return () => controller.abort()
  }, [hasScope, params])

  useEffect(() => {
    if (!hasScope) return undefined
    const controller = new AbortController()
    const requestId = ++transactionsRequestRef.current
    api.get('/reports/transactions', { params: transactionParams, signal: controller.signal })
      .then((transactionResponse) => {
        if (requestId !== transactionsRequestRef.current) return
        setTransactions(transactionResponse.data?.data?.results || [])
        setReturned(transactionResponse.data?.data?.returned || 0)
        setError('')
      })
      .catch((requestError) => {
        if (requestError?.code === 'ERR_CANCELED' || requestId !== transactionsRequestRef.current) return
        setError(getApiError(requestError))
      })
      .finally(() => {
        if (requestId === transactionsRequestRef.current) setTransactionsLoading(false)
      })
    return () => controller.abort()
  }, [hasScope, transactionParams])

  const activeFilters = useMemo(() => {
    const items = []
    if (from) items.push({ key: 'from', label: `From: ${from}`, clear: () => setFrom('') })
    if (to) items.push({ key: 'to', label: `To: ${to}`, clear: () => setTo('') })
    if (query.trim()) items.push({ key: 'q', label: `Search: "${query.trim()}"`, clear: () => setQuery('') })
    if (userId) {
      const selectedUser = users.find((entry) => entry.id === userId)
      items.push({ key: 'userId', label: `User: ${selectedUser ? selectedUser.name : userId.slice(0, 8)}`, clear: () => setUserId('') })
    }
    if (orderStatus) items.push({ key: 'status', label: `Order status: ${orderStatus}`, clear: () => setOrderStatus('') })
    if (invoiceStatus) items.push({ key: 'invoiceStatus', label: `Invoice status: ${invoiceStatus}`, clear: () => setInvoiceStatus('') })
    if (paymentMode) items.push({ key: 'mode', label: `Payment mode: ${paymentMode}`, clear: () => setPaymentMode('') })
    return items
  }, [from, to, query, userId, users, orderStatus, invoiceStatus, paymentMode])

  function clearFilters() {
    setFrom('')
    setTo('')
    setQuery('')
    setUserId('')
    setOrderStatus('')
    setInvoiceStatus('')
    setPaymentMode('')
  }

  const dailyActivity = useMemo(() => {
    if (!analytics) return []
    const rows = new Map()
    const add = (items, key) => items.forEach((item) => {
      const day = new Date(item.date).toISOString().slice(0, 10)
      const current = rows.get(day) || { day, orders: 0, invoices: 0, collections: 0 }
      current[key] = key === 'collections' ? Number(item.value || 0) : Number(item.count || 0)
      rows.set(day, current)
    })
    add(analytics.trends?.orders || [], 'orders')
    add(analytics.trends?.invoices || [], 'invoices')
    add(analytics.trends?.collections || [], 'collections')
    return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day)).map((row) => ({
      ...row,
      label: new Date(`${row.day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
    }))
  }, [analytics])

  const orderCounts = analytics?.distributions?.orders || []
  const invoiceCounts = analytics?.distributions?.invoices || []
  const paymentModes = (analytics?.distributions?.paymentModes || []).map((item) => ({ ...item, value: Number(item.value || 0) }))
  const totalOrders = orderCounts.reduce((sum, item) => sum + item.count, 0)
  const totalInvoices = invoiceCounts.reduce((sum, item) => sum + item.count, 0)
  const totalCollections = paymentModes.reduce((sum, item) => sum + Number(item.value || 0), 0)
  const totalPayments = paymentModes.reduce((sum, item) => sum + item.count, 0)

  async function exportCsv() {
    if (!hasScope) return
    setExporting(true)
    setError('')
    try {
      const response = await api.get('/reports/transactions/export.csv', { params: { ...transactionParams, limit: 5000 }, responseType: 'blob' })
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8' })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `ledgerbridge-transactions-${from || 'all'}-${to || 'all'}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setExporting(false) }
  }

  return <div>
    <PageHeading eyebrow="INSIGHTS · PERFORMANCE" title="Reports & analytics" description="Explore orders, invoices, payment collections and underlying transactions for a selected period." actions={<><button className="button button-secondary" onClick={load} disabled={loading || transactionsLoading}><RefreshCw size={15}/> Refresh</button><button className="button button-primary" onClick={exportCsv} disabled={!hasScope || exporting || transactionsLoading}><Download size={15}/>{exporting ? 'Exporting…' : 'Export CSV'}</button></>}/>
    {error && <ErrorState message={error} onRetry={load}/>}
    <section className="panel report-filter-panel">
      <div className="report-filters">
        {isPlatformAdmin && <OrganizationFilter user={user} value={organizationId} onChange={(value) => { setOrganizationId(value); setUserId(''); if (!value) { setUsers([]); setAnalytics(null); setTransactions([]); setReturned(0); setLoading(false); setTransactionsLoading(false) } }} allowAll={false}/>}
        <label className="filter-control"><span>From</span><input className="field-select" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)}/></label>
        <label className="filter-control"><span>To</span><input className="field-select" type="date" min={from || undefined} value={to} onChange={(event) => setTo(event.target.value)}/></label>
        <div className="report-scope-note">{isPlatformAdmin ? 'Choose one organization to load its reports.' : `Organization: ${user?.organization?.name || 'Your organization'}`}</div>
      </div>
    </section>

    {!hasScope ? <section className="panel"><EmptyState title="Select an organization" description="Platform-level reports are always scoped to one organization. Choose a workspace above."/></section> : <>
      <div className="section-heading report-section-heading"><div><h2>Performance overview</h2><p>{analytics?.organization?.name || user?.organization?.name || 'Organization'} · {from || 'Start'} to {to || 'Today'}</p></div></div>
      <div className="metrics-grid report-metrics-grid">
        {canViewOrders && <Metric label="Orders" value={loading ? '—' : totalOrders.toLocaleString('en-IN')} detail="Created in selected period" icon={Activity}/>}
        {canViewInvoices && <Metric label="Invoices" value={loading ? '—' : totalInvoices.toLocaleString('en-IN')} detail="Created in selected period" icon={FileText}/>}
        {canViewPayments && <Metric label="Collections" value={loading ? '—' : formatCurrency(totalCollections)} detail={`${totalPayments.toLocaleString('en-IN')} recorded payments`} icon={Wallet}/>}
      </div>
      <div className="report-chart-grid">
        {(canViewOrders || canViewInvoices) && <ChartPanel title="Daily activity" subtitle="Orders and invoices created per day">
          {loading ? <div className="table-loading">Loading analytics…</div> : dailyActivity.length ? <ResponsiveContainer width="100%" height={250}><LineChart data={dailyActivity} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{ fontSize: 10 }}/><YAxis allowDecimals={false} tick={{ fontSize: 10 }}/><Tooltip/><Legend/>{canViewOrders && <Line type="monotone" dataKey="orders" name="Orders" stroke="#16776e" strokeWidth={2} dot={false}/>}{canViewInvoices && <Line type="monotone" dataKey="invoices" name="Invoices" stroke="#688dc5" strokeWidth={2} dot={false}/>}</LineChart></ResponsiveContainer> : <EmptyState title="No activity in this period" description="Orders and invoices will appear here when records exist."/>}
        </ChartPanel>}
        {canViewPayments && <ChartPanel title="Daily collections" subtitle="Payment amounts by paid date">
          {loading ? <div className="table-loading">Loading collections…</div> : dailyActivity.some((row) => row.collections > 0) ? <ResponsiveContainer width="100%" height={250}><BarChart data={dailyActivity} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{ fontSize: 10 }}/><YAxis tick={{ fontSize: 10 }} tickFormatter={(value) => new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(value)}/><Tooltip formatter={(value) => formatCurrency(value)}/><Bar dataKey="collections" name="Collections" fill="#42a58c" radius={[5, 5, 0, 0]}/></BarChart></ResponsiveContainer> : <EmptyState title="No payments in this period" description="Collections will appear after payments have been recorded."/>}
        </ChartPanel>}
        {canViewOrders && <ChartPanel title="Order status" subtitle="Distribution by current order status">
          {loading ? <div className="table-loading">Loading orders…</div> : orderCounts.length ? <div className="chart-with-legend"><ResponsiveContainer width="58%" height={220}><PieChart><Pie data={orderCounts} dataKey="count" nameKey="status" innerRadius={52} outerRadius={82} paddingAngle={2}>{orderCounts.map((entry, index) => <Cell key={entry.status} fill={['#16776e','#688dc5','#d89b4d','#be7772','#8b7eb7'][index % 5]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><div className="chart-legend-list">{orderCounts.map((item) => <div key={item.status}><span>{item.status.replaceAll('_', ' ')}</span><strong>{item.count}</strong></div>)}</div></div> : <EmptyState title="No order records" description="Order status distribution will appear here."/>}
        </ChartPanel>}
        {canViewInvoices && <ChartPanel title="Invoice status" subtitle="Distribution by current invoice status">
          {loading ? <div className="table-loading">Loading invoices…</div> : invoiceCounts.length ? <div className="chart-with-legend"><ResponsiveContainer width="58%" height={220}><PieChart><Pie data={invoiceCounts} dataKey="count" nameKey="status" innerRadius={52} outerRadius={82} paddingAngle={2}>{invoiceCounts.map((entry, index) => <Cell key={entry.status} fill={['#688dc5','#d89b4d','#be7772'][index % 3]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><div className="chart-legend-list">{invoiceCounts.map((item) => <div key={item.status}><span>{item.status.replaceAll('_', ' ')}</span><strong>{item.count}</strong></div>)}</div></div> : <EmptyState title="No invoice records" description="Invoice status distribution will appear here."/>}
        </ChartPanel>}
        {canViewPayments && <ChartPanel title="Payment methods" subtitle="Recorded collections grouped by payment mode">
          {loading ? <div className="table-loading">Loading payment methods…</div> : paymentModes.length ? <div className="chart-with-legend"><ResponsiveContainer width="58%" height={220}><PieChart><Pie data={paymentModes} dataKey="value" nameKey="mode" innerRadius={52} outerRadius={82} paddingAngle={2}>{paymentModes.map((entry, index) => <Cell key={entry.mode} fill={['#16776e','#688dc5','#d89b4d','#8b7eb7'][index % 4]}/>)}</Pie><Tooltip formatter={(value) => formatCurrency(value)}/></PieChart></ResponsiveContainer><div className="chart-legend-list">{paymentModes.map((item) => <div key={item.mode}><span>{item.mode}</span><strong>{formatCurrency(item.value)}</strong></div>)}</div></div> : <EmptyState title="No payment records" description="Payment methods will appear after payments have been recorded."/>}
        </ChartPanel>}
      </div>

      <section className="panel data-panel report-transactions-panel">
        <div className="panel-heading report-transaction-heading"><div><h2>Transactions</h2><p>Searchable orders, invoices and recorded payments · up to 100 rows per query</p></div><span className="toolbar-caption">{returned} returned</span></div>
        <div className="data-toolbar report-transaction-filters">
          <div className="search-field"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search reference, number, person…" aria-label="Search transactions"/></div>
          <select className="field-select" value={userId} onChange={(event) => setUserId(event.target.value)} aria-label="Filter by user">
            <option value="">All users</option>
            {users.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({entry.role.replaceAll('_', ' ')})</option>)}
          </select>
          {canViewOrders && <select className="field-select" value={orderStatus} onChange={(event) => setOrderStatus(event.target.value)} aria-label="Order status"><option value="">All order statuses</option>{['PENDING','APPROVED','REJECTED','INVOICED','CANCELLED'].map((value) => <option key={value}>{value}</option>)}</select>}
          {canViewInvoices && <select className="field-select" value={invoiceStatus} onChange={(event) => setInvoiceStatus(event.target.value)} aria-label="Invoice status"><option value="">All invoice statuses</option>{['DRAFT','APPROVED','VOID'].map((value) => <option key={value}>{value}</option>)}</select>}
          {canViewPayments && <select className="field-select" value={paymentMode} onChange={(event) => setPaymentMode(event.target.value)} aria-label="Payment mode"><option value="">All payment modes</option>{['UPI','NEFT','CHEQUE','CASH'].map((value) => <option key={value}>{value}</option>)}</select>}
          <button type="button" className="button button-secondary" onClick={clearFilters} disabled={!activeFilters.length}>Clear filters</button>
        </div>
        {activeFilters.length > 0 && (
          <div className="active-filters-bar" aria-label="Active filters">
            <span>Active filters:</span>
            {activeFilters.map((filter) => (
              <button type="button" key={filter.key} className="filter-chip" onClick={filter.clear}>
                {filter.label} <X size={12} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        {transactionsLoading ? <div className="table-loading">Loading transactions…</div> : transactions.length ? <div className="table-scroll"><table><thead><tr><th>Type</th><th>Reference</th><th>Date</th><th>Party / Related record</th><th>Amount</th><th>Status</th><th>Mode</th></tr></thead><tbody>{transactions.map((transaction) => <tr key={`${transaction.type}-${transaction.id}`}>
          <td><span className={`type-tag type-${transaction.type.toLowerCase()}`}>{transaction.type}</span></td><td><strong>{transaction.number}</strong><small>{transaction.type === 'PAYMENT' ? transaction.invoiceNumber : transaction.relatedOrder || transaction.email || ''}</small></td><td>{formatDate(transaction.date)}</td><td>{transaction.party || transaction.relatedOrder || '—'}<small>{transaction.email || ''}</small></td><td className="amount-cell">{formatCurrency(transaction.amount, transaction.currency || 'INR')}</td><td><StatusPill status={transaction.status}/></td><td>{transaction.mode || '—'}</td>
        </tr>)}</tbody></table></div> : <EmptyState title="No transactions found" description="Adjust the dates or filters to see more records."/>}
      </section>
    </>}
  </div>
}
