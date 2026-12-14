import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')

  const restoreSession = useCallback(async () => {
    setStatus('loading')
    try {
      const response = await api.get('/auth/me')
      setUser(response.data?.data?.user ?? null)
      setStatus('authenticated')
    } catch {
      setUser(null)
      setStatus('anonymous')
    }
  }, [])

  useEffect(() => { restoreSession() }, [restoreSession])

  const login = useCallback(async (credentials) => {
    const response = await api.post('/auth/login', credentials, { timeout: 60000, _retryOnColdStart: true })
    const nextUser = response.data?.data?.user
    if (!nextUser) throw new Error('The server returned an invalid login response.')
    setUser(nextUser)
    setStatus('authenticated')
    return nextUser
  }, [])

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout') } finally {
      setUser(null)
      setStatus('anonymous')
    }
  }, [])

  const value = useMemo(() => ({ user, status, login, logout, restoreSession }), [user, status, login, logout, restoreSession])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
