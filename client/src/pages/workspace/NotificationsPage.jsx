import { useCallback, useEffect, useState } from 'react'
import { Bell, RefreshCw, RotateCcw, Send, Eye } from 'lucide-react'
import Modal from '../../components/Modal'
import OrganizationFilter from '../../components/OrganizationFilter'
import { EmptyState, ErrorState, PageHeading, StatusPill, formatDate } from '../../components/DataState'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { getRole } from '../../utils/access'

const EVENT_TYPES = ['ORDER_PLACED', 'ORDER_APPROVED', 'PAYMENT_RECORDED', 'SIMULATOR_TEST']

export default function NotificationsPage() {
  const { user } = useAuth()
  const role = getRole(user)
  const isPlatformAdmin = role === 'PLATFORM_ADMIN'
  const isCustomerAdmin = role === 'CUSTOMER_ADMIN'
  const [notifications, setNotifications] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: 20 })
  const [capabilities, setCapabilities] = useState(null)
  const [organizationId, setOrganizationId] = useState('')
  const [status, setStatus] = useState('')
  const [eventType, setEventType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState(null)
  const [testMessage, setTestMessage] = useState('LedgerBridge simulator test notification.')
  const [sendingTest, setSendingTest] = useState(false)

  useEffect(() => {
    let active = true
    api.get('/notifications/capabilities')
      .then((response) => { if (active) setCapabilities(response.data?.data || null) })
      .catch((requestError) => { if (active) setError(getApiError(requestError)) })
    return () => { active = false }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/notifications', { params: {
        ...(isPlatformAdmin && organizationId ? { organizationId } : {}),
        ...(status ? { status } : {}), ...(eventType ? { eventType } : {}),
        ...(from ? { from } : {}), ...(to ? { to } : {}), page, limit: 20,
      } })
      setNotifications(response.data?.data?.notifications || [])
      setPagination(response.data?.data?.pagination || { page, pages: 1, total: 0, limit: 20 })
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setLoading(false) }
  }, [isPlatformAdmin, organizationId, status, eventType, from, to, page])

  useEffect(() => { load() }, [load])

  async function openDetail(notification) {
    setError('')
    try {
      const response = await api.get(`/notifications/${notification.id}`)
      setDetail(response.data?.data?.notification || null)
    } catch (requestError) { setError(getApiError(requestError)) }
  }

  async function retry(notification) {
    if (!window.confirm(`Retry delivery for notification ${notification.id}?`)) return
    setError('')
    try { await api.post(`/notifications/${notification.id}/retry`); await load(); if (detail?.id === notification.id) await openDetail(notification) }
    catch (requestError) { setError(getApiError(requestError)) }
  }

  async function updateSimulatorStatus(notification, nextStatus) {
    setError('')
    try {
      await api.post(`/notifications/${notification.id}/simulator-status`, { status: nextStatus })
      await load()
      await openDetail(notification)
    } catch (requestError) { setError(getApiError(requestError)) }
  }

  async function sendSimulatorTest(event) {
    event.preventDefault()
    setSendingTest(true)
    setError('')
    try {
      await api.post('/notifications/simulator/test', { message: testMessage })
      await load()
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setSendingTest(false) }
  }

  return <div>
    <PageHeading eyebrow="INSIGHTS · DELIVERY" title="Notifications" description="Review WhatsApp notification attempts, provider delivery states, and failed messages." actions={<button className="button button-secondary" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button>}/>
    {error && <ErrorState message={error} onRetry={load}/>}
    {isCustomerAdmin && capabilities?.simulatorEnabled && <section className="panel simulator-test-panel">
      <div><span className="panel-icon"><Send size={17}/></span><div><h2>Simulator test</h2><p>Send a test event through the configured simulator provider. This does not send a real WhatsApp message.</p></div></div>
      <form onSubmit={sendSimulatorTest}><input required maxLength="1000" value={testMessage} onChange={(event) => setTestMessage(event.target.value)} aria-label="Simulator test message"/><button className="button button-primary" disabled={sendingTest}><Send size={15}/>{sendingTest ? 'Sending…' : 'Send test'}</button></form>
    </section>}
    <section className="panel data-panel">
      <div className="data-toolbar notification-filters">
        {isPlatformAdmin && <OrganizationFilter user={user} value={organizationId} onChange={(value) => { setOrganizationId(value); setPage(1) }} allowAll/>}
        <label className="filter-control"><span>Status</span><select className="field-select" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}><option value="">All statuses</option>{['PENDING','SIMULATED','SENT','DELIVERED','READ','FAILED'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="filter-control"><span>Event type</span><select className="field-select" value={eventType} onChange={(event) => { setEventType(event.target.value); setPage(1) }}><option value="">All events</option>{EVENT_TYPES.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="filter-control"><span>From</span><input className="field-select" type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1) }}/></label>
        <label className="filter-control"><span>To</span><input className="field-select" type="date" min={from || undefined} value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }}/></label>
      </div>
      <div className="notification-list-caption"><span><Bell size={15}/> {pagination.total.toLocaleString('en-IN')} notifications</span><span>Provider: {capabilities?.provider || '—'}</span></div>
      {loading ? <div className="table-loading">Loading notifications…</div> : notifications.length ? <div className="table-scroll"><table><thead><tr><th>Event</th><th>Organization</th><th>Recipient</th><th>Provider</th><th>Status</th><th>Created</th><th>Attempts</th><th>Actions</th></tr></thead><tbody>{notifications.map((notification) => <tr key={notification.id}>
        <td><strong>{notification.eventType.replaceAll('_', ' ')}</strong><small>{notification.id.slice(0, 8)}</small></td><td>{notification.organization?.name || notification.organizationId.slice(0, 8)}</td><td>{notification.recipient}</td><td>{notification.provider}</td><td><StatusPill status={notification.status}/></td><td>{formatDate(notification.createdAt)}</td><td>{notification.attemptCount ?? '—'}</td><td><div className="table-actions"><button className="table-action" onClick={() => openDetail(notification)}>View</button>{notification.status === 'FAILED' && <button className="table-action" onClick={() => retry(notification)}><RotateCcw size={12}/> Retry</button>}</div></td>
      </tr>)}</tbody></table></div> : <EmptyState title="No notifications found" description="Notification records will appear here when order and payment events generate them."/>}
      <div className="table-footer org-table-footer"><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><div className="table-actions"><button className="table-action" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button><button className="table-action" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>
    </section>

    {detail && <Modal title={`Notification · ${detail.eventType}`} onClose={() => setDetail(null)} wide>
      <div className="detail-meta"><StatusPill status={detail.status}/><span>{detail.provider}</span><span>Created {formatDate(detail.createdAt)}</span><span>{detail.attemptCount} attempts</span></div>
      <div className="notification-detail-grid"><div><span>Recipient</span><strong>{detail.recipient}</strong></div><div><span>Provider message ID</span><strong>{detail.providerMessageId || '—'}</strong></div><div><span>Sent</span><strong>{formatDate(detail.sentAt)}</strong></div><div><span>Delivered</span><strong>{formatDate(detail.deliveredAt)}</strong></div></div>
      <div className="notification-message"><span>Message</span><p>{detail.message}</p></div>
      {detail.errorMessage && <div className="alert alert-error notification-error"><span>{detail.errorMessage}</span></div>}
      {detail.payload && <details className="payload-details"><summary>Provider payload</summary><pre>{JSON.stringify(detail.payload, null, 2)}</pre></details>}
      <div className="modal-actions">
        <button className="button button-secondary" onClick={() => setDetail(null)}>Close</button>
        {detail.status === 'FAILED' && <button className="button button-primary" onClick={() => retry(detail)}><RotateCcw size={15}/> Retry delivery</button>}
        {isCustomerAdmin && detail.provider === 'SIMULATOR' && detail.status === 'SIMULATED' && <><button className="button button-secondary" onClick={() => updateSimulatorStatus(detail, 'FAILED')}>Simulate failure</button><button className="button button-primary" onClick={() => updateSimulatorStatus(detail, 'DELIVERED')}>Mark delivered</button></>}
        {isCustomerAdmin && detail.provider === 'SIMULATOR' && detail.status === 'DELIVERED' && <button className="button button-primary" onClick={() => updateSimulatorStatus(detail, 'READ')}><Eye size={15}/> Mark read</button>}
      </div>
    </Modal>}
  </div>
}
