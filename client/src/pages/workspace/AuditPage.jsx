import { useCallback, useEffect, useState } from 'react'
import { Activity, RefreshCw, Search } from 'lucide-react'
import Modal from '../../components/Modal'
import OrganizationFilter from '../../components/OrganizationFilter'
import { EmptyState, ErrorState, PageHeading } from '../../components/DataState'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { getRole } from '../../utils/access'

function formatMetadataBlock(value) {
  if (value === undefined) return '—'
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2)
}

function summarizeChange(metadata) {
  if (!metadata || typeof metadata !== 'object') return '—'
  const hasBefore = Object.prototype.hasOwnProperty.call(metadata, 'before')
  const hasAfter = Object.prototype.hasOwnProperty.call(metadata, 'after')
  if (hasBefore && hasAfter) return 'Before / After'
  if (hasAfter) return 'Created (After)'
  return 'Metadata'
}

export default function AuditPage() {
  const { user } = useAuth()
  const isPlatformAdmin = getRole(user) === 'PLATFORM_ADMIN'
  const [logs, setLogs] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: 20 })
  const [organizationId, setOrganizationId] = useState('')
  const [query, setQuery] = useState('')
  const [action, setAction] = useState('')
  const [entityType, setEntityType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/audit-logs', { params: {
        ...(isPlatformAdmin && organizationId ? { organizationId } : {}),
        ...(query.trim() ? { q: query.trim() } : {}),
        ...(action ? { action } : {}), ...(entityType ? { entityType } : {}),
        ...(from ? { from } : {}), ...(to ? { to } : {}), page, limit: 20,
      } })
      setLogs(response.data?.data?.auditLogs || [])
      setPagination(response.data?.data?.pagination || { page, pages: 1, total: 0, limit: 20 })
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setLoading(false) }
  }, [isPlatformAdmin, organizationId, query, action, entityType, from, to, page])

  useEffect(() => { load() }, [load])

  return <div>
    <PageHeading eyebrow="GOVERNANCE · TRACEABILITY" title="Audit logs" description="Trace administrative changes and business activity with actor, organization, entity and timestamp context." actions={<button className="button button-secondary" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button>}/>
    {error && <ErrorState message={error} onRetry={load}/>}
    <section className="panel data-panel">
      <div className="data-toolbar audit-filters">
        <div className="search-field"><Search size={15}/><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Search action, actor, organization or entity" aria-label="Search audit logs"/></div>
        {isPlatformAdmin && <OrganizationFilter user={user} value={organizationId} onChange={(value) => { setOrganizationId(value); setPage(1) }} allowAll/>}
        <label className="filter-control"><span>Action</span><input className="field-select" value={action} onChange={(event) => { setAction(event.target.value); setPage(1) }} placeholder="Exact action" maxLength="100"/></label>
        <label className="filter-control"><span>Entity type</span><input className="field-select" value={entityType} onChange={(event) => { setEntityType(event.target.value); setPage(1) }} placeholder="e.g. USER" maxLength="80"/></label>
        <label className="filter-control"><span>From</span><input className="field-select" type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1) }}/></label>
        <label className="filter-control"><span>To</span><input className="field-select" type="date" min={from || undefined} value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }}/></label>
      </div>
      <div className="notification-list-caption"><span><Activity size={15}/> {pagination.total.toLocaleString('en-IN')} audit entries</span><span>{isPlatformAdmin ? 'Platform-wide access' : user?.organization?.name || 'Organization-scoped'}</span></div>
      {loading ? <div className="table-loading">Loading audit history…</div> : logs.length ? <div className="table-scroll"><table><thead><tr><th>Timestamp</th><th>Actor</th><th>Organization</th><th>Action</th><th>Entity</th><th>IP address</th><th>Change</th><th>Details</th></tr></thead><tbody>{logs.map((log) => <tr key={log.id}>
        <td>{new Date(log.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
        <td>{log.actor?.name || 'System'}<small>{log.actor?.email || ''}</small></td>
        <td>{log.organization?.name || 'Platform'}</td><td><strong>{log.action}</strong></td>
        <td>{log.entityType}<small>{log.entityId || '—'}</small></td><td>{log.ipAddress || '—'}</td>
        <td>{summarizeChange(log.metadata)}</td>
        <td><button className="table-action" onClick={() => setSelected(log)}>View before / after</button></td>
      </tr>)}</tbody></table></div> : <EmptyState title="No audit events found" description="Try broadening the filters. Changes recorded by the application will appear here."/>}
      <div className="table-footer org-table-footer"><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><div className="table-actions"><button className="table-action" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button><button className="table-action" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>
    </section>
    {selected && <Modal title={`${selected.action} · ${selected.entityType}`} onClose={() => setSelected(null)} wide>
      <div className="detail-meta"><span>{new Date(selected.createdAt).toLocaleString('en-IN')}</span><span>Actor: {selected.actor?.name || 'System'}</span><span>Organization: {selected.organization?.name || 'Platform'}</span></div>
      <div className="notification-detail-grid"><div><span>Entity ID</span><strong>{selected.entityId || '—'}</strong></div><div><span>Actor email</span><strong>{selected.actor?.email || '—'}</strong></div><div><span>IP address</span><strong>{selected.ipAddress || '—'}</strong></div><div><span>Audit ID</span><strong>{selected.id}</strong></div></div>
      {(selected.metadata?.before !== undefined || selected.metadata?.after !== undefined) ? (
        <div className="notification-detail-grid">
          <div className="notification-message"><span>Before</span><pre>{formatMetadataBlock(selected.metadata?.before)}</pre></div>
          <div className="notification-message"><span>After</span><pre>{formatMetadataBlock(selected.metadata?.after)}</pre></div>
        </div>
      ) : (
        <div className="notification-message"><span>Metadata</span><pre>{JSON.stringify(selected.metadata || {}, null, 2)}</pre></div>
      )}
      <div className="modal-actions"><button className="button button-secondary" onClick={() => setSelected(null)}>Close</button></div>
    </Modal>}
  </div>
}
