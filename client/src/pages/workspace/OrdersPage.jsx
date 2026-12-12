import { useCallback, useEffect, useState } from 'react'
import { Plus, RefreshCw, Search } from 'lucide-react'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { canAccess } from '../../utils/access'
import Modal from '../../components/Modal'
import { EmptyState, ErrorState, formatCurrency, formatDate, PageHeading, StatusPill } from '../../components/DataState'

const blankItem = () => ({ description: '', quantity: '1', unitPrice: '' })
export default function OrdersPage() {
  const { user } = useAuth()
  const [orders, setOrders] = useState([])
  const [pagination, setPagination] = useState(null)
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [modal, setModal] = useState(false)
  const [detail, setDetail] = useState(null)
  const [form, setForm] = useState({ items: [blankItem()], taxRate: '0', notes: '' })
  const canCreate = canAccess(user, ['ORDER_CREATE'])
  const canApprove = canAccess(user, ['ORDER_APPROVE'])
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { const response = await api.get('/orders', { params: { ...(status ? { status } : {}), page: 1, limit: 50 } }); setOrders(response.data?.data?.orders || []); setPagination(response.data?.data?.pagination || null) }
    catch (e) { setError(getApiError(e)) } finally { setLoading(false) }
  }, [status])
  useEffect(() => { load() }, [load])
  function updateItem(index, key, value) { setForm((old) => ({ ...old, items: old.items.map((item, i) => i === index ? { ...item, [key]: value } : item) })) }
  async function createOrder(event) {
    event.preventDefault(); setSaving(true); setError('')
    try { await api.post('/orders', { items: form.items.map((item) => ({ ...item, quantity: Number(item.quantity), unitPrice: Number(item.unitPrice) })), taxRate: Number(form.taxRate), notes: form.notes || undefined }); setModal(false); setForm({ items: [blankItem()], taxRate: '0', notes: '' }); await load() }
    catch (e) { setError(getApiError(e)) } finally { setSaving(false) }
  }
  async function decide(order, decision) {
    const reason = decision === 'reject' ? window.prompt('Reason for rejecting this order (at least 2 characters):') : undefined
    if (decision === 'reject' && (!reason || reason.trim().length < 2)) return
    if (!window.confirm(`${decision === 'approve' ? 'Approve' : 'Reject'} ${order.orderNumber}?`)) return
    try { await api.post(`/orders/${order.id}/${decision}`, reason ? { reason } : {}); await load(); if (detail?.id === order.id) setDetail(null) } catch (e) { setError(getApiError(e)) }
  }
  const visible = orders.filter((order) => `${order.orderNumber} ${order.createdBy?.name || ''} ${order.createdBy?.email || ''}`.toLowerCase().includes(query.toLowerCase()))
  const fetchDetail = async (id) => { try { const r = await api.get(`/orders/${id}`); setDetail(r.data?.data?.order) } catch (e) { setError(getApiError(e)) } }
  return <div>
    <PageHeading eyebrow="WORKSPACE · OPERATIONS" title="Orders" description="Create, review and move customer orders through the approval workflow." actions={<><button className="button button-secondary" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button>{canCreate && <button className="button button-primary" onClick={() => setModal(true)}><Plus size={16}/> New order</button>}</>}/>
    {error && <ErrorState message={error} onRetry={load}/>}
    <section className="panel data-panel"><div className="data-toolbar"><div className="search-field"><Search size={16}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search order number or creator" aria-label="Search orders"/></div><select className="field-select" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['PENDING','APPROVED','REJECTED','INVOICED','CANCELLED'].map((x) => <option key={x}>{x}</option>)}</select></div>
      {loading ? <div className="table-loading">Loading orders…</div> : visible.length ? <div className="table-scroll"><table><thead><tr><th>Order</th><th>Created by</th><th>Date</th><th>Items</th><th>Total</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visible.map((order) => <tr key={order.id}><td><button className="table-link" onClick={() => fetchDetail(order.id)}>{order.orderNumber}</button></td><td>{order.createdBy?.name || order.createdBy?.email || '—'}</td><td>{formatDate(order.createdAt)}</td><td>{order.items?.length ?? '—'}</td><td className="amount-cell">{formatCurrency(order.totalAmount, order.currency || 'INR')}</td><td><StatusPill status={order.status}/></td><td><div className="table-actions"><button className="table-action" onClick={() => fetchDetail(order.id)}>View</button>{canApprove && order.status === 'PENDING' && <><button className="table-action success" onClick={() => decide(order, 'approve')}>Approve</button><button className="table-action danger" onClick={() => decide(order, 'reject')}>Reject</button></>}</div></td></tr>)}</tbody></table></div> : <EmptyState title="No orders found" description={query || status ? 'Try changing your search or filters.' : 'Create the first order to start the approval workflow.'}/>}
      {pagination && <div className="table-footer">Showing {visible.length} of {pagination.total} orders</div>}
    </section>
    {modal && <Modal title="Create order" onClose={() => setModal(false)} wide><form className="stack-form" onSubmit={createOrder}><div className="form-section-title">Line items</div>{form.items.map((item, index) => <div className="line-item-form" key={index}><label>Description<input required minLength="2" maxLength="240" value={item.description} onChange={(e) => updateItem(index, 'description', e.target.value)} placeholder="Product or service"/></label><label>Quantity<input required type="number" min="0.001" step="0.001" value={item.quantity} onChange={(e) => updateItem(index, 'quantity', e.target.value)}/></label><label>Unit price (₹)<input required type="number" min="0" step="0.01" value={item.unitPrice} onChange={(e) => updateItem(index, 'unitPrice', e.target.value)} placeholder="0.00"/></label><button type="button" className="table-action danger" onClick={() => setForm((old) => ({ ...old, items: old.items.length > 1 ? old.items.filter((_, i) => i !== index) : old.items }))}>Remove</button></div>)}<button type="button" className="button button-secondary align-start" onClick={() => setForm((old) => ({ ...old, items: [...old.items, blankItem()] }))}><Plus size={15}/> Add line item</button><div className="form-grid"><label>Tax rate (%)<input type="number" min="0" max="100" step="0.01" value={form.taxRate} onChange={(e) => setForm((old) => ({ ...old, taxRate: e.target.value }))}/></label><label>Notes (optional)<input maxLength="1000" value={form.notes} onChange={(e) => setForm((old) => ({ ...old, notes: e.target.value }))}/></label></div><div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setModal(false)}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Creating…' : 'Create order'}</button></div></form></Modal>}
    {detail && <Modal title={detail.orderNumber} onClose={() => setDetail(null)} wide><div className="detail-meta"><StatusPill status={detail.status}/><span>Created {formatDate(detail.createdAt)}</span><span>By {detail.createdBy?.name || detail.createdBy?.email || '—'}</span></div><div className="table-scroll"><table><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Line total</th></tr></thead><tbody>{detail.items?.map((item) => <tr key={item.id}><td>{item.description}</td><td>{item.quantity}</td><td>{formatCurrency(item.unitPrice, detail.currency)}</td><td>{formatCurrency(item.lineTotal, detail.currency)}</td></tr>)}</tbody></table></div><div className="totals-box"><span>Subtotal <strong>{formatCurrency(detail.subtotal, detail.currency)}</strong></span><span>Tax <strong>{formatCurrency(detail.taxAmount, detail.currency)}</strong></span><span>Total <strong>{formatCurrency(detail.totalAmount, detail.currency)}</strong></span></div>{detail.notes && <p className="detail-notes">{detail.notes}</p>}</Modal>}
  </div>
}
