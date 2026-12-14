import { useCallback, useEffect, useState } from 'react'
import { ClipboardList, RefreshCw, Search } from 'lucide-react'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import Modal from '../../components/Modal'
import OrganizationFilter from '../../components/OrganizationFilter'
import { EmptyState, ErrorState, formatCurrency, formatDate, PageHeading, StatusPill } from '../../components/DataState'

function getPlatformOrdersError(requestError) {
  if (requestError?.response?.status === 404) {
    return 'Platform orders endpoint (/api/platform/orders) is missing on the connected backend. Deploy the latest server/ changes to Render (and run prisma migrate deploy) or restart your local API server.'
  }
  return getApiError(requestError)
}

export default function PlatformOrdersPage() {
  const { user } = useAuth()
  const [orders, setOrders] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: 20 })
  const [organizationId, setOrganizationId] = useState('')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState(null)

  const fetchOrders = useCallback(() => {
    return api.get('/platform/orders', {
      params: {
        ...(organizationId ? { organizationId } : {}),
        ...(status ? { status } : {}),
        ...(query.trim() ? { q: query.trim() } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        page,
        limit: 20,
      },
    })
  }, [organizationId, status, query, from, to, page])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetchOrders()
      setOrders(response.data?.data?.orders || [])
      setPagination(response.data?.data?.pagination || { page, pages: 1, total: 0, limit: 20 })
    } catch (requestError) {
      setError(getPlatformOrdersError(requestError))
    } finally {
      setLoading(false)
    }
  }, [fetchOrders, page])

  useEffect(() => {
    let active = true
    fetchOrders()
      .then((response) => {
        if (!active) return
        setOrders(response.data?.data?.orders || [])
        setPagination(response.data?.data?.pagination || { page, pages: 1, total: 0, limit: 20 })
      })
      .catch((requestError) => {
        if (active) setError(getPlatformOrdersError(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [fetchOrders, page])

  return (
    <div>
      <PageHeading
        eyebrow="PLATFORM ADMIN · OPERATIONS"
        title="All orders"
        description="Review customer orders across every workspace organization."
        actions={
          <button className="button button-secondary" onClick={load} disabled={loading}>
            <RefreshCw size={15} /> Refresh
          </button>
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
              placeholder="Search order number, organization, or creator"
              aria-label="Search platform orders"
            />
          </div>
          <OrganizationFilter
            user={user}
            value={organizationId}
            onChange={(value) => { setOrganizationId(value); setPage(1) }}
            allowAll={true}
          />
          <label className="filter-control">
            <span>Status</span>
            <select
              className="field-select"
              value={status}
              onChange={(event) => { setStatus(event.target.value); setPage(1) }}
            >
              <option value="">All statuses</option>
              {['PENDING', 'APPROVED', 'REJECTED', 'INVOICED', 'CANCELLED'].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="filter-control">
            <span>From</span>
            <input className="field-select" type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1) }} />
          </label>
          <label className="filter-control">
            <span>To</span>
            <input className="field-select" type="date" min={from || undefined} value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }} />
          </label>
        </div>

        <div className="notification-list-caption">
          <span><ClipboardList size={15} /> {pagination.total.toLocaleString('en-IN')} orders</span>
          <span>{organizationId ? 'Filtered by organization' : 'All organizations'}</span>
        </div>

        {loading ? (
          <div className="table-loading">Loading orders…</div>
        ) : orders.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Organization</th>
                  <th>Created by</th>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <button className="table-link" onClick={() => setDetail(order)}>
                        {order.orderNumber}
                      </button>
                    </td>
                    <td>{order.organization?.name || order.organizationName || '—'}</td>
                    <td>{order.createdBy?.name || order.createdBy?.email || '—'}</td>
                    <td>{formatDate(order.createdAt)}</td>
                    <td>{order.items?.length ?? '—'}</td>
                    <td className="amount-cell">{formatCurrency(order.totalAmount, order.currency || 'INR')}</td>
                    <td><StatusPill status={order.status} /></td>
                    <td>
                      <button className="table-action" onClick={() => setDetail(order)}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No orders found" description="Try adjusting your organization, date, or status filters." />
        )}

        <div className="table-footer org-table-footer">
          <span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span>
          <div className="table-actions">
            <button className="table-action" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button>
            <button className="table-action" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)}>Next</button>
          </div>
        </div>
      </section>

      {detail && (
        <Modal title={`${detail.orderNumber} · ${detail.organization?.name || ''}`} onClose={() => setDetail(null)} wide>
          <div className="detail-meta">
            <StatusPill status={detail.status} />
            <span>Organization: {detail.organization?.name || '—'}</span>
            <span>Created {formatDate(detail.createdAt)}</span>
            <span>By {detail.createdBy?.name || detail.createdBy?.email || '—'}</span>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Quantity</th>
                  <th>Unit price</th>
                  <th>Line total</th>
                </tr>
              </thead>
              <tbody>
                {detail.items?.map((item) => (
                  <tr key={item.id}>
                    <td>{item.description}</td>
                    <td>{item.quantity}</td>
                    <td>{formatCurrency(item.unitPrice, detail.currency)}</td>
                    <td>{formatCurrency(item.lineTotal, detail.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="totals-box">
            <span>Subtotal <strong>{formatCurrency(detail.subtotal, detail.currency)}</strong></span>
            <span>Tax <strong>{formatCurrency(detail.taxAmount, detail.currency)}</strong></span>
            <span>Total <strong>{formatCurrency(detail.totalAmount, detail.currency)}</strong></span>
          </div>
          {detail.notes && <p className="detail-notes">{detail.notes}</p>}
        </Modal>
      )}
    </div>
  )
}
