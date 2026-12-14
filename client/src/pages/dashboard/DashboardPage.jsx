
import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  ClipboardList,
  CreditCard,
  FileText,
  Plus,
  RefreshCw,
  Wallet,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import OrganizationFilter from '../../components/OrganizationFilter'
import { getRole, canAccess } from '../../utils/access'

const currency = (value, code = 'INR') =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: code,
    maximumFractionDigits: 2,
  }).format(Number(value || 0))

const currencyTotals = (items) =>
  items?.length
    ? items.map((item) => currency(item.total, item.currency)).join(' · ')
    : currency(0)

const number = (value) =>
  new Intl.NumberFormat('en-IN').format(Number(value || 0))

function MetricCard({ label, value, note, icon: Icon, tone = 'teal' }) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span className={`metric-icon metric-${tone}`}>
          <Icon size={18} />
        </span>
      </div>
      <strong className="metric-value">{value}</strong>
      <p className="metric-note">{note}</p>
    </article>
  )
}

function StatusPill({ status }) {
  return (
    <span
      className={`status-pill status-${String(status || 'pending')
        .toLowerCase()
        .replaceAll('_', '-')}`}
    >
      {String(status || 'Pending').replaceAll('_', ' ')}
    </span>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()

  const isPlatformAdmin = getRole(user) === 'PLATFORM_ADMIN'

  const [organizationId, setOrganizationId] = useState('')
  const [dashboard, setDashboard] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)

  // Build the dashboard request using the current reporting scope.
  const fetchDashboard = useCallback(() => {
    const params =
      isPlatformAdmin && organizationId
        ? { organizationId }
        : {}

    return api.get('/reports/dashboard', { params })
  }, [isPlatformAdmin, organizationId])

  // Manual refresh handler.
  const loadDashboard = useCallback(async () => {
    setError('')
    setLoading(true)

    try {
      const response = await fetchDashboard()

      setDashboard(response.data?.data || response.data)
      setLastUpdated(new Date())
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [fetchDashboard])

  // Automatically fetch data when the reporting scope changes.
  useEffect(() => {
    let active = true

    fetchDashboard()
      .then((response) => {
        if (!active) return

        setDashboard(response.data?.data || response.data)
        setLastUpdated(new Date())
      })
      .catch((requestError) => {
        if (active) {
          setError(getApiError(requestError))
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [fetchDashboard])

  const summary = dashboard?.summary || dashboard || {}
  const orders = summary.orders || {}
  const invoices = summary.invoices || {}
  const payments = summary.payments || {}

  const recentOrders = dashboard?.recentOrders || []
  const recentPayments = dashboard?.recentPayments || []

  const isGlobal =
    isPlatformAdmin &&
    !organizationId &&
    dashboard?.scope === 'PLATFORM'

  const firstName = (
    user?.name ||
    user?.fullName ||
    user?.email ||
    'there'
  ).split(/[\s@]/)[0]

  const scopeName = isGlobal
    ? 'all organizations'
    : dashboard?.organization?.name ||
      user?.organization?.name ||
      'your organization'

  return (
    <div className="dashboard-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR BUSINESS AT A GLANCE</p>
          <h1>Good morning, {firstName}</h1>
          <p className="page-subtitle">
            Here’s what’s happening across your workspace today.
          </p>
        </div>

        <div className="heading-actions">
          {isPlatformAdmin && (
            <OrganizationFilter
              user={user}
              value={organizationId}
              onChange={(value) => {
                setLoading(true)
                setError('')
                setOrganizationId(value)
              }}
              allowAll={true}
              label="Reporting scope"
            />
          )}

          <button
            className="button button-secondary"
            onClick={loadDashboard}
            disabled={loading}
          >
            <RefreshCw
              size={16}
              className={loading ? 'spin' : ''}
            />
            Refresh
          </button>

          {canAccess(user, ['ORDER_CREATE']) && !isPlatformAdmin && (
            <Link className="button button-primary" to="/orders">
              <Plus size={17} />
              New order
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button onClick={loadDashboard}>Try again</button>
        </div>
      )}

      <div className="section-heading">
        <div>
          <h2>Overview</h2>
          <p>Performance summary for {scopeName}</p>
        </div>

        {lastUpdated && (
          <span className="updated-label">
            Updated{' '}
            {lastUpdated.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        )}
      </div>

      <div className="metrics-grid">
        <MetricCard
          label="Total orders"
          value={loading ? '—' : number(orders.total)}
          note={`${number(orders.pending)} awaiting action`}
          icon={ClipboardList}
          tone="teal"
        />

        <MetricCard
          label="Invoices"
          value={loading ? '—' : number(invoices.total)}
          note={`${number(invoices.approved)} approved`}
          icon={FileText}
          tone="blue"
        />

        <MetricCard
          label="Payments received"
          value={
            loading
              ? '—'
              : currencyTotals(payments.totalByCurrency)
          }
          note={`${number(payments.count)} recorded transactions · currency totals kept separate`}
          icon={CreditCard}
          tone="green"
        />

        {isGlobal ? (
          <MetricCard
            label="Organizations"
            value={
              loading
                ? '—'
                : number(summary.organizations?.total)
            }
            note={`${number(summary.organizations?.active)} active · ${number(summary.activeTeamMembers)} active team members`}
            icon={Wallet}
            tone="violet"
          />
        ) : (
          <MetricCard
            label="Team members"
            value={
              loading
                ? '—'
                : number(dashboard?.activeTeamMembers)
            }
            note="Active in your workspace"
            icon={Wallet}
            tone="violet"
          />
        )}
      </div>

      <div className="dashboard-grid">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent orders</h2>
              <p>
                Latest activity from{' '}
                {isGlobal
                  ? 'all organizations'
                  : 'your order pipeline'}
              </p>
            </div>

            <Link to={isPlatformAdmin ? '/platform/orders' : '/orders'}>
              View all <ArrowRight size={15} />
            </Link>
          </div>

          {loading ? (
            <div className="table-loading">
              Loading orders…
            </div>
          ) : recentOrders.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Created</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {recentOrders.slice(0, 5).map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>{order.orderNumber}</strong>
                        <small>
                          {order.organization?.name ||
                            order.createdBy?.name ||
                            order.createdBy?.email ||
                            'Workspace member'}
                        </small>
                      </td>

                      <td>
                        {order.createdAt
                          ? new Date(order.createdAt).toLocaleDateString(
                              'en-IN',
                              {
                                day: 'numeric',
                                month: 'short',
                              }
                            )
                          : '—'}
                      </td>

                      <td className="amount-cell">
                        {currency(
                          order.totalAmount,
                          order.currency || 'INR'
                        )}
                      </td>

                      <td>
                        <StatusPill status={order.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <ClipboardList size={24} />
              <strong>No orders yet</strong>
              <span>New orders will appear here.</span>
            </div>
          )}
        </section>

        <section className="panel pipeline-panel">
          <div className="panel-heading">
            <div>
              <h2>Order pipeline</h2>
              <p>Current order distribution</p>
            </div>
          </div>

          <div className="pipeline-total">
            <strong>
              {loading ? '—' : number(orders.total)}
            </strong>
            <span>Total orders</span>
          </div>

          <div className="pipeline-list">
            <div>
              <span className="pipeline-dot dot-pending" />
              <span>Pending</span>
              <strong>{number(orders.pending)}</strong>
            </div>

            <div>
              <span className="pipeline-dot dot-approved" />
              <span>Approved</span>
              <strong>{number(orders.approved)}</strong>
            </div>

            <div>
              <span className="pipeline-dot dot-invoiced" />
              <span>Invoiced</span>
              <strong>{number(orders.invoiced)}</strong>
            </div>

            <div>
              <span className="pipeline-dot dot-rejected" />
              <span>Rejected</span>
              <strong>{number(orders.rejected)}</strong>
            </div>
          </div>

          <Link
            className="text-link"
            to={isPlatformAdmin ? '/platform/orders' : '/orders'}
          >
            Explore orders <ArrowRight size={15} />
          </Link>
        </section>

        <section className="panel payments-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent payments</h2>
              <p>Latest incoming transactions</p>
            </div>

            <Link to={isPlatformAdmin ? '/reports' : '/payments'}>
              View all <ArrowRight size={15} />
            </Link>
          </div>

          {loading ? (
            <div className="table-loading">
              Loading payments…
            </div>
          ) : recentPayments.length ? (
            <div className="payment-list">
              {recentPayments.slice(0, 4).map((payment) => (
                <div className="payment-row" key={payment.id}>
                  <span className="payment-icon">
                    <CreditCard size={17} />
                  </span>

                  <span className="payment-main">
                    <strong>
                      {payment.invoice?.invoiceNumber ||
                        payment.reference ||
                        'Payment received'}
                    </strong>

                    <small>
                      {payment.organization?.name
                        ? `${payment.organization.name} · `
                        : ''}
                      {payment.mode || 'Payment'} ·{' '}
                      {payment.paidAt
                        ? new Date(payment.paidAt).toLocaleDateString(
                            'en-IN',
                            {
                              day: 'numeric',
                              month: 'short',
                            }
                          )
                        : '—'}
                    </small>
                  </span>

                  <strong className="payment-amount">
                    {currency(
                      payment.amount,
                      payment.invoice?.currency || 'INR'
                    )}
                  </strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state compact-empty">
              <CreditCard size={22} />
              <strong>No payments recorded</strong>
            </div>
          )}
        </section>

        {!isPlatformAdmin && (
          <section className="panel quick-panel">
            <div className="panel-heading">
              <div>
                <h2>Quick actions</h2>
                <p>Common tasks, one click away</p>
              </div>
            </div>

            <div className="quick-actions">
              <Link to="/orders">
                <span className="quick-icon quick-teal">
                  <ClipboardList size={18} />
                </span>
                <span>
                  <strong>Create an order</strong>
                  <small>Start a new order request</small>
                </span>
                <ArrowRight size={16} />
              </Link>

              <Link to="/payments">
                <span className="quick-icon quick-blue">
                  <CreditCard size={18} />
                </span>
                <span>
                  <strong>Record a payment</strong>
                  <small>Log an incoming payment</small>
                </span>
                <ArrowRight size={16} />
              </Link>

              <Link to="/reconciliation">
                <span className="quick-icon quick-green">
                  <Wallet size={18} />
                </span>
                <span>
                  <strong>Review balances</strong>
                  <small>See outstanding invoices</small>
                </span>
                <ArrowRight size={16} />
              </Link>
            </div>
          </section>
        )}
      </div>

      <p className="dashboard-footnote">
        Figures reflect the data returned by your reporting API.
        Monetary totals are never combined across currencies.
      </p>
    </div>
  )
}
