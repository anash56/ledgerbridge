import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from 'lucide-react'
import Brand from '../../components/Brand'
import { useAuth } from '../../context/AuthContext'
import { api, getApiError } from '../../services/api'

export default function LoginPage() {
  const { login, status } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [wakingUp, setWakingUp] = useState(false)
  const [error, setError] = useState('')
  const wakeupTimerRef = useRef(null)

  useEffect(() => {
    api.get('/health', { timeout: 60000, _retryOnColdStart: true }).catch(() => {})
    return () => {
      if (wakeupTimerRef.current) window.clearTimeout(wakeupTimerRef.current)
    }
  }, [])

  if (status === 'authenticated') return <Navigate to="/dashboard" replace />

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    setWakingUp(false)
    if (wakeupTimerRef.current) window.clearTimeout(wakeupTimerRef.current)
    wakeupTimerRef.current = window.setTimeout(() => setWakingUp(true), 5000)
    try {
      await login({ email, password })
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true })
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      window.clearTimeout(wakeupTimerRef.current)
      wakeupTimerRef.current = null
      setWakingUp(false)
      setSubmitting(false)
    }
  }

  return <main className="login-page">
    <section className="login-panel">
      <div className="login-brand"><Brand /></div>
      <div className="login-heading">
        <p className="eyebrow">BUSINESS WORKSPACE</p>
        <h1>Welcome back</h1>
        <p>Sign in to manage your operations, invoices and payments.</p>
      </div>
      <form className="login-form" onSubmit={handleSubmit}>
        <label htmlFor="email">Email address</label>
        <div className="input-wrap"><Mail size={18} /><input id="email" type="email" autoComplete="username" placeholder="you@company.com" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></div>
        <div className="password-label"><label htmlFor="password">Password</label></div>
        <div className="input-wrap"><LockKeyhole size={18} /><input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={128} /><button className="icon-button password-toggle" type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="button button-primary login-submit" type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'} <ArrowRight size={18} /></button>
        {wakingUp && <p className="field-help" role="status">Waking up the server, this can take up to a minute on first load...</p>}
      </form>
      <p className="login-footer">Secure access to your organization workspace.</p>
    </section>
    <aside className="login-aside">
      <div className="aside-pattern" />
      <div className="aside-content">
        <span className="aside-kicker">ONE WORKSPACE. CLEAR CONTROL.</span>
        <h2>Bring your business operations together.</h2>
        <p>Track orders, manage invoices and reconcile payments with a single, connected view of your business.</p>
        <div className="aside-stats"><div><strong>Orders</strong><span>From request to approval</span></div><div><strong>Payments</strong><span>Clear balances, fewer gaps</span></div><div><strong>Visibility</strong><span>Activity across your team</span></div></div>
      </div>
      <span className="aside-copyright">LEDGERBRIDGE · BUSINESS OPERATIONS</span>
    </aside>
  </main>
}
