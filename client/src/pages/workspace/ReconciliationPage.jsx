import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Wallet } from 'lucide-react'
import { api, getApiError } from '../../services/api'
import { ErrorState, formatCurrency, formatDate, PageHeading, StatusPill, EmptyState } from '../../components/DataState'

export default function ReconciliationPage() {
  const [data, setData] = useState(null); const [status, setStatus] = useState(''); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  const load = useCallback(async () => { setLoading(true); setError(''); try { const r = await api.get('/payments/reconciliation', { params: { ...(status ? { paymentStatus: status } : {}), page: 1, limit: 100 } }); setData(r.data?.data || null) } catch (e) { setError(getApiError(e)) } finally { setLoading(false) } }, [status])
  useEffect(() => { load() }, [load])
  const summary = data?.summary || {}
  return <div><PageHeading eyebrow="WORKSPACE · CASHFLOW" title="Reconciliation" description="Track approved invoices, received payments and outstanding balances." actions={<button className="button button-secondary" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button>}/>
    {error && <ErrorState message={error} onRetry={load}/>}
    <div className="metrics-grid three-metrics"><article className="metric-card"><div className="metric-top">Invoices in view <span className="metric-icon metric-teal"><Wallet size={18}/></span></div><strong className="metric-value">{loading ? '—' : summary.invoiceCount ?? 0}</strong><p className="metric-note">Approved invoices</p></article><article className="metric-card"><div className="metric-top">Payments received <span className="metric-icon metric-green"><Wallet size={18}/></span></div><strong className="metric-value">{loading ? '—' : formatCurrency(summary.totalPaid, summary.currency)}</strong><p className="metric-note">Total applied payments</p></article><article className="metric-card"><div className="metric-top">Outstanding balance <span className="metric-icon metric-violet"><Wallet size={18}/></span></div><strong className="metric-value">{loading ? '—' : formatCurrency(summary.totalOutstanding, summary.currency)}</strong><p className="metric-note">Amount still due</p></article></div>
    <section className="panel data-panel"><div className="data-toolbar"><span className="toolbar-caption">Invoice balances</span><select className="field-select" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All payment statuses</option>{['UNPAID','PARTIALLY_PAID','PAID'].map((x) => <option key={x}>{x}</option>)}</select></div>
      {loading ? <div className="table-loading">Loading balances…</div> : data?.invoices?.length ? <div className="table-scroll"><table><thead><tr><th>Invoice</th><th>Order</th><th>Due date</th><th>Invoice amount</th><th>Paid</th><th>Outstanding</th><th>Status</th></tr></thead><tbody>{data.invoices.map((row) => <tr key={row.invoiceId}><td><strong>{row.invoiceNumber}</strong></td><td>{row.orderNumber}</td><td>{formatDate(row.dueDate)}</td><td>{formatCurrency(row.invoiceAmount, row.currency)}</td><td>{formatCurrency(row.paidAmount, row.currency)}</td><td className="amount-cell">{formatCurrency(row.outstandingAmount, row.currency)}</td><td><StatusPill status={row.paymentStatus}/></td></tr>)}</tbody></table></div> : <EmptyState title="No invoice balances found" description="Approved invoices with payment information will appear here."/>}
    </section>
  </div>
}
