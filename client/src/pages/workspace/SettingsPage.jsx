import { useEffect, useState } from 'react'
import { KeyRound, Save, ShieldCheck, UserRound, Building2, MessageSquare } from 'lucide-react'
import { api, getApiError } from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { getRole } from '../../utils/access'
import { ErrorState, PageHeading } from '../../components/DataState'

export default function SettingsPage() {
  const { user, restoreSession } = useAuth()
  const role = getRole(user)
  const isCustomerAdmin = role === 'CUSTOMER_ADMIN'
  const [name, setName] = useState(user?.name || '')
  const [profileSaving, setProfileSaving] = useState(false)
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [recipientSaving, setRecipientSaving] = useState(false)
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' })
  const [phoneNumber, setPhoneNumber] = useState('')
  const [recipientLoading, setRecipientLoading] = useState(isCustomerAdmin)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isCustomerAdmin) return undefined
    let active = true
    api.get('/notifications/recipient')
      .then((response) => { if (active) setPhoneNumber(response.data?.data?.organization?.whatsappPhoneNumber || '') })
      .catch((requestError) => { if (active) setError(getApiError(requestError)) })
      .finally(() => { if (active) setRecipientLoading(false) })
    return () => { active = false }
  }, [isCustomerAdmin])

  async function saveProfile(event) {
    event.preventDefault()
    setProfileSaving(true); setError(''); setMessage('')
    try {
      await api.patch('/auth/profile', { name })
      await restoreSession()
      setMessage('Profile updated successfully.')
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setProfileSaving(false) }
  }

  async function changePassword(event) {
    event.preventDefault()
    setPasswordSaving(true); setError(''); setMessage('')
    try {
      const response = await api.post('/auth/password', passwords)
      setPasswords({ currentPassword: '', newPassword: '' })
      setMessage(response.data?.message || 'Password updated. Other sessions were revoked.')
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setPasswordSaving(false) }
  }

  async function saveRecipient(event) {
    event.preventDefault()
    setRecipientSaving(true); setError(''); setMessage('')
    try {
      await api.put('/notifications/recipient', { phoneNumber })
      setMessage('WhatsApp notification recipient updated.')
    } catch (requestError) { setError(getApiError(requestError)) }
    finally { setRecipientSaving(false) }
  }

  return <div>
    <PageHeading eyebrow="WORKSPACE · PREFERENCES" title="Settings" description="Manage your account profile, password security and supported workspace delivery configuration."/>
    {error && <ErrorState message={error}/>}
    {message && <div className="alert alert-success" role="status">{message}</div>}
    <div className="settings-grid">
      <section className="panel settings-panel">
        <div className="settings-panel-heading"><span className="settings-icon"><UserRound size={18}/></span><div><h2>Account profile</h2><p>Update the name shown across LedgerBridge.</p></div></div>
        <form className="stack-form" onSubmit={saveProfile}>
          <label>Full name<input required minLength="2" maxLength="120" value={name} onChange={(event) => setName(event.target.value)}/></label>
          <label>Email address<input value={user?.email || ''} readOnly disabled/><span className="field-help">Email changes are not enabled for this account.</span></label>
          <label>Role<input value={role.replaceAll('_', ' ')} readOnly disabled/></label>
          <div className="settings-form-actions"><button className="button button-primary" disabled={profileSaving || name.trim() === (user?.name || '')}><Save size={15}/>{profileSaving ? 'Saving…' : 'Save profile'}</button></div>
        </form>
      </section>

      <section className="panel settings-panel">
        <div className="settings-panel-heading"><span className="settings-icon"><KeyRound size={18}/></span><div><h2>Password & security</h2><p>Change your password and revoke other active sessions.</p></div></div>
        <form className="stack-form" onSubmit={changePassword}>
          <label>Current password<input required type="password" maxLength="128" autoComplete="current-password" value={passwords.currentPassword} onChange={(event) => setPasswords((old) => ({ ...old, currentPassword: event.target.value }))}/></label>
          <label>New password<input required type="password" minLength="12" maxLength="128" autoComplete="new-password" value={passwords.newPassword} onChange={(event) => setPasswords((old) => ({ ...old, newPassword: event.target.value }))}/><span className="field-help">Use at least 12 characters. Your other active sessions will be revoked.</span></label>
          <div className="settings-form-actions"><button className="button button-primary" disabled={passwordSaving}><ShieldCheck size={15}/>{passwordSaving ? 'Updating…' : 'Change password'}</button></div>
        </form>
      </section>

      <section className="panel settings-panel workspace-settings-panel">
        <div className="settings-panel-heading"><span className="settings-icon"><Building2 size={18}/></span><div><h2>Workspace details</h2><p>Organization information currently stored for your account.</p></div></div>
        <div className="settings-readonly-grid"><div><span>Workspace</span><strong>{user?.organization?.name || (role === 'PLATFORM_ADMIN' ? 'Platform administration' : 'Not assigned')}</strong></div><div><span>Organization slug</span><strong>{user?.organization?.slug || '—'}</strong></div><div><span>Workspace status</span><strong>{user?.organization?.status || '—'}</strong></div><div><span>Account status</span><strong>{user?.status || '—'}</strong></div></div>
        <p className="field-help">Workspace identity and lifecycle are managed by the Platform Admin; these fields are read-only here.</p>
      </section>

      {isCustomerAdmin && <section className="panel settings-panel workspace-settings-panel">
        <div className="settings-panel-heading"><span className="settings-icon"><MessageSquare size={18}/></span><div><h2>WhatsApp notifications</h2><p>Set the recipient number used for this organization's automated messages.</p></div></div>
        {recipientLoading ? <div className="table-loading">Loading WhatsApp configuration…</div> : <form className="stack-form" onSubmit={saveRecipient}>
          <label>WhatsApp recipient number<input type="tel" required pattern="\+[1-9][0-9]{7,14}" maxLength="16" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="+919876543210"/><span className="field-help">Use international E.164 format, including the country code.</span></label>
          <div className="settings-form-actions"><button className="button button-primary" disabled={recipientSaving || !phoneNumber}><Save size={15}/>{recipientSaving ? 'Saving…' : 'Save recipient'}</button></div>
        </form>}
      </section>}
    </div>
  </div>
}
