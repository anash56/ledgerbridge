import { useCallback, useEffect, useState } from 'react'
import { Building2, Plus, RefreshCw, Search, ShieldCheck } from 'lucide-react'
import Modal from '../../components/Modal'
import { EmptyState, ErrorState, PageHeading, StatusPill, formatDate } from '../../components/DataState'
import { api, getApiError } from '../../services/api'

const blankAdmin = { name: '', email: '', password: '' }
const blankCreate = { name: '', slug: '', admin: blankAdmin }

function Count({ label, value }) {
  return <div className="org-count"><strong>{Number(value || 0).toLocaleString('en-IN')}</strong><span>{label}</span></div>
}

export default function OrganizationsPage() {
  const [organizations, setOrganizations] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: 20 })
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState('')
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState(blankCreate)
  const [adminForm, setAdminForm] = useState(blankAdmin)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/organizations', { params: { q: query || undefined, status: status || undefined, page, limit: 20 } })
      setOrganizations(response.data?.data?.organizations || [])
      setPagination(response.data?.data?.pagination || { page, pages: 1, total: 0, limit: 20 })
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setLoading(false) }
  }, [query, status, page])

  useEffect(() => { load() }, [load])

  async function openDetails(organization) {
    setError('')
    try {
      const response = await api.get(`/organizations/${organization.id}`)
      setSelected(response.data?.data?.organization || organization)
      setModal('details')
    } catch (requestError) { setError(getApiError(requestError)) }
  }

  async function createOrganization(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await api.post('/organizations', {
        name: form.name,
        ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
        admin: form.admin,
      })
      setModal('')
      setForm(blankCreate)
      setPage(1)
      await load()
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setSaving(false) }
  }

  async function assignAdmin(event) {
    event.preventDefault()
    if (!selected) return
    setSaving(true)
    setError('')
    try {
      await api.put(`/organizations/${selected.id}/customer-admin`, adminForm)
      setModal('')
      setAdminForm(blankAdmin)
      await load()
      await openDetails(selected)
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setSaving(false) }
  }

  async function changeStatus(organization, nextStatus) {
    const action = nextStatus === 'ARCHIVED' ? 'archive' : nextStatus === 'SUSPENDED' ? 'suspend' : 'reactivate'
    if (!window.confirm(`Are you sure you want to ${action} ${organization.name}?`)) return
    setError('')
    try {
      await api.patch(`/organizations/${organization.id}/status`, { status: nextStatus })
      await load()
      if (selected?.id === organization.id) await openDetails(organization)
    } catch (requestError) { setError(getApiError(requestError)) }
  }

  function openCreate() {
    setForm(blankCreate)
    setModal('create')
  }

  function openAssign(organization) {
    setSelected(organization)
    setAdminForm({ ...blankAdmin, name: organization.customerAdmin?.name || '', email: organization.customerAdmin?.email || '' })
    setModal('assign')
  }

  return <div>
    <PageHeading
      eyebrow="PLATFORM ADMIN · TENANTS"
      title="Organizations"
      description="Create customer workspaces, manage lifecycle status, and assign each workspace administrator."
      actions={<><button className="button button-secondary" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button><button className="button button-primary" onClick={openCreate}><Plus size={16}/> New organization</button></>}
    />
    {error && <ErrorState message={error} onRetry={load}/>}
    <section className="panel data-panel">
      <div className="data-toolbar">
        <div className="search-field"><Search size={16}/><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Search organization, slug, or admin email" aria-label="Search organizations"/></div>
        <select className="field-select" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }} aria-label="Filter by organization status">
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="ARCHIVED">Archived</option>
        </select>
        <span className="toolbar-caption"><Building2 size={16}/> {pagination.total.toLocaleString('en-IN')} organizations</span>
      </div>
      {loading ? <div className="table-loading">Loading organizations…</div> : organizations.length ? <div className="table-scroll">
        <table><thead><tr><th>Organization</th><th>Customer Admin</th><th>Users</th><th>Orders</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
          <tbody>{organizations.map((organization) => <tr key={organization.id}>
            <td><strong>{organization.name}</strong><small>{organization.slug}</small></td>
            <td>{organization.customerAdmin?.name || 'Not assigned'}<small>{organization.customerAdmin?.email || '—'}</small></td>
            <td>{organization._count?.users ?? '—'}</td><td>{organization._count?.orders ?? '—'}</td>
            <td><StatusPill status={organization.status}/></td><td>{formatDate(organization.createdAt)}</td>
            <td><div className="table-actions"><button className="table-action" onClick={() => openDetails(organization)}>Details</button>{organization.status !== 'ARCHIVED' && <button className={`table-action ${organization.status === 'ACTIVE' ? 'danger' : 'success'}`} onClick={() => changeStatus(organization, organization.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE')}>{organization.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}</button>}</div></td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title="No organizations found" description={query || status ? 'Change the search or status filter.' : 'Create the first organization to start onboarding a customer.'}/>}
      <div className="table-footer org-table-footer"><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><div className="table-actions"><button className="table-action" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button><button className="table-action" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>
    </section>

    {modal === 'create' && <Modal title="Create organization" onClose={() => setModal('')} wide>
      <form className="stack-form" onSubmit={createOrganization}>
        <div className="form-section-title">Workspace details</div>
        <div className="form-grid"><label>Organization name<input required minLength="2" maxLength="160" value={form.name} onChange={(event) => setForm((old) => ({ ...old, name: event.target.value }))}/></label><label>Slug (optional)<input maxLength="80" pattern="[A-Za-z0-9-]+" value={form.slug} onChange={(event) => setForm((old) => ({ ...old, slug: event.target.value }))} placeholder="Generated from name if blank"/></label></div>
        <div className="form-section-title">Initial Customer Admin</div>
        <div className="form-grid"><label>Full name<input required minLength="2" maxLength="120" value={form.admin.name} onChange={(event) => setForm((old) => ({ ...old, admin: { ...old.admin, name: event.target.value } }))}/></label><label>Email<input required type="email" maxLength="254" value={form.admin.email} onChange={(event) => setForm((old) => ({ ...old, admin: { ...old.admin, email: event.target.value } }))}/></label></div>
        <label>Temporary password<input required type="password" minLength="12" maxLength="128" autoComplete="new-password" value={form.admin.password} onChange={(event) => setForm((old) => ({ ...old, admin: { ...old.admin, password: event.target.value } }))}/><span className="field-help">At least 12 characters. Share it through a secure channel.</span></label>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setModal('')}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Creating…' : 'Create workspace'}</button></div>
      </form>
    </Modal>}

    {modal === 'assign' && <Modal title={`Assign Customer Admin · ${selected?.name || ''}`} onClose={() => setModal('')}>
      <form className="stack-form" onSubmit={assignAdmin}>
        <p className="field-help">The previous Customer Admin will be disabled and their active sessions revoked. An existing account can only be promoted within this same organization.</p>
        <label>Full name<input required minLength="2" maxLength="120" value={adminForm.name} onChange={(event) => setAdminForm((old) => ({ ...old, name: event.target.value }))}/></label>
        <label>Email<input required type="email" maxLength="254" value={adminForm.email} onChange={(event) => setAdminForm((old) => ({ ...old, email: event.target.value }))}/></label>
        <label>Set password<input required type="password" minLength="12" maxLength="128" autoComplete="new-password" value={adminForm.password} onChange={(event) => setAdminForm((old) => ({ ...old, password: event.target.value }))}/></label>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setModal('details')}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Assign administrator'}</button></div>
      </form>
    </Modal>}

    {modal === 'details' && selected && <Modal title={selected.name} onClose={() => setModal('')} wide>
      <div className="detail-meta"><StatusPill status={selected.status}/><span>{selected.slug}</span><span>Created {formatDate(selected.createdAt)}</span></div>
      <div className="org-count-grid">
        <Count label="Users" value={selected._count?.users}/><Count label="Orders" value={selected._count?.orders}/><Count label="Invoices" value={selected._count?.invoices}/><Count label="Payments" value={selected._count?.payments}/>
      </div>
      <div className="org-admin-card"><div><span className="org-admin-icon"><ShieldCheck size={18}/></span><div><strong>Customer Admin</strong><small>{selected.customerAdmin?.name || 'Not assigned'} · {selected.customerAdmin?.email || 'No administrator account'}</small></div></div><button className="button button-secondary" onClick={() => openAssign(selected)}>Assign / replace</button></div>
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setModal('')}>Close</button>{selected.status === 'SUSPENDED' && <button className="button button-primary" onClick={() => changeStatus(selected, 'ACTIVE')}>Reactivate</button>}{selected.status !== 'ARCHIVED' && <button className="button button-danger" onClick={() => changeStatus(selected, 'ARCHIVED')}>Archive</button>}</div>
    </Modal>}
  </div>
}
