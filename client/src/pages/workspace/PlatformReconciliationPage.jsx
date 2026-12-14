import { useCallback, useEffect, useState } from 'react'
import { Download, RefreshCw, Search, Wallet } from 'lucide-react'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import OrganizationFilter from '../../components/OrganizationFilter'
import { EmptyState, ErrorState, formatCurrency, formatDate, PageHeading, StatusPill } from '../../components/DataState'

function getPlatformReconciliationError(requestError) {
  if (requestError?.response?.status === 404) {
    return 'Platform reconciliation endpoint (/api/platform/reconciliation) is missing on the connected backend. Deploy the latest server/ changes to Render (and run prisma migrate deploy) or restart your local API server.'
  }
  return getApiError(requestError)
}

export default function PlatformReconciliationPage() {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [organizationId, setOrganizationId] = useState('')
  const [paymentStatus, setPaymentStatus] = useState('')
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')

  const fetchReconciliation = useCallback(() => {
    return api.get('/platform/reconciliation', {
      params: {
        ...(organizationId ? { organizationId } : {}),
        ...(paymentStatus ? { paymentStatus } : {}),
        ...(query.trim() ? { q: query.trim() } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        page,
        limit: 20,
      },
    })
  }, [organizationId, paymentStatus, query, from, to, page])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetchReconciliation()
      setData(response.data?.data || null)
    } catch (requestError) {
      setError(getPlatformReconciliationError(requestError))
    } finally {
      setLoading(false)
    }
  }, [fetchReconciliation])

  useEffect(() => {
    let active = true
    fetchReconciliation()
      .then((response) => {
        if (active) setData(response.data?.data || null)
      })
      .catch((requestError) => {
        if (active) setError(getPlatformReconciliationError(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [fetchReconciliation])

  async function exportCsv() {
    setExporting(true)
    setError('')
    try {
      const response = await api.get('/platform/reconciliation/export.csv', {
        params: {
          ...(organizationId ? { organizationId } : {}),
          ...(paymentStatus ? { paymentStatus } : {}),
          ...(query.trim() ? { q: query.trim() } : {}),
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
        },
        responseType: 'blob',
      })
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8' })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'ledgerbridge-platform-reconciliation.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(getPlatformReconciliationError(requestError))
    } finally {
      setExporting(false)
    }
  }

  const invoices = data?.invoices || []
  const organizationTotals = data?.organizationTotals || []
  const pagination = data?.pagination || { page: 1, pages: 1, total: 0, limit: 20 }

  return (
    <div>
      <PageHeading
        eyebrow="PLATFORM ADMIN · CASHFLOW"
        title="Platform reconciliation"
        description="Track ordered, invoiced, paid, and balance due totals across all organizations."
        actions={
          <>
            <button className="button button-secondary" onClick={load} disabled={loading}>
              <RefreshCw size={15} /> Refresh
            </button>
            <button className="button button-primary" onClick={exportCsv} disabled={exporting || loading}>
              <Download size={15} /> {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={load} />}

      <section className="panel data-panel">
        <div className="data-toolbar notification-filters">
          <div className="search-field">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => { setQuery(event.target.value); setPage(1) }}
              placeholder="Search invoice, order, or organization"
              aria-label="Search platform reconciliation"
            />
          </div>
          <OrganizationFilter
            user={user}
            value={organizationId}
            onChange={(value) => { setOrganizationId(value); setPage(1) }}
            allowAll={true}
          />
          <label className="filter-control">
            <span>Payment status</span>
            <select
              className="field-select"
              value={paymentStatus}
              onChange={(event) => { setPaymentStatus(event.target.value); setPage(1) }}
            >
              <option value="">All payment statuses</option>
              {['UNPAID', 'PARTIALLY_PAID', 'PAID'].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="filter-control">
            <span>Due from</span>
            <input className="field-select" type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1) }} />
          </label>
          <label className="filter-control">
            <span>Due to</span>
            <input className="field-select" type="date" min={from || undefined} value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }} />
          </label>
        </div>

        <div className="notification-list-caption">
          <span><Wallet size={15} /> {pagination.total.toLocaleString('en-IN')} approved invoices</span>
          <span>{organizationTotals.length} organization total group(s)</span>
        </div>

        {loading ? (
          <div className="table-loading">Loading organization totals…</div>
        ) : organizationTotals.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Organization</th>
                  <th>Invoices</th>
                  <th>Ordered</th>
                  <th>Invoiced</th>
                  <th>Paid</th>
                  <th>Balance Due</th>
                </tr>
              </thead>
              <tbody>
                {organizationTotals.map((group) => (
                  <tr key={`${group.organizationId}-${group.currency}`}>
                    <td><strong>{group.organizationName || group.organizationId}</strong></td>
                    <td>{group.invoiceCount}</td>
                    <td>{formatCurrency(group.ordered, group.currency)}</td>
                    <td>{formatCurrency(group.invoiced, group.currency)}</td>
                    <td>{formatCurrency(group.paid, group.currency)}</td>
                    <td className="amount-cell">{formatCurrency(group.balanceDue, group.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No organization totals found" description="Approved invoices matching your filters will appear here." />
        )}
      </section>

      <section className="panel data-panel">
        <div className="panel-heading">
          <div>
            <h2>Invoice breakdown</h2>
            <p>Paginated invoice-level reconciliation across selected organizations</p>
          </div>
        </div>

        {loading ? (
          <div className="table-loading">Loading balances…</div>
        ) : invoices.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Organization</th>
                  <th>Invoice</th>
                  <th>Order</th>
                  <th>Due date</th>
                  <th>Ordered</th>
                  <th>Invoiced</th>
                  <th>Paid</th>
                  <th>Balance Due</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((row) => (
                  <tr key={row.invoiceId}>
                    <td>{row.organizationName || row.organization?.name || '—'}</td>
                    <td><strong>{row.invoiceNumber}</strong></td>
                    <td>{row.orderNumber}</td>
                    <td>{formatDate(row.dueDate)}</td>
                    <td>{formatCurrency(row.orderedAmount, row.currency)}</td>
                    <td>{formatCurrency(row.invoicedAmount, row.currency)}</td>
                    <td>{formatCurrency(row.paidAmount, row.currency)}</td>
                    <td className="amount-cell">{formatCurrency(row.balanceDue, row.currency)}</td>
                    <td><StatusPill status={row.paymentStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No invoice balances found" description="Approved invoices with payment information will appear here." />
        )}

        <div className="table-footer org-table-footer">
          <span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span>
          <div className="table-actions">
            <button className="table-action" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button>
            <button className="table-action" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)}>Next</button>
          </div>
        </div>
      </section>
    </div>
  )
}
