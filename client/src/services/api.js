import axios from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'

export const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
})

export function isColdStartError(error) {
  if (!error) return false
  if (error.code === 'ECONNABORTED' || error.code === 'ERR_NETWORK') return true
  if (typeof error.message === 'string' && error.message.toLowerCase().includes('timeout')) return true
  if (!error.response) return true
  return [502, 503, 504].includes(error.response.status)
}

function isRetryableWakeupRequest(request) {
  if (!request || request._retryOnColdStart !== true || request._coldStartRetried) return false
  const method = String(request.method || 'get').toLowerCase()
  const url = String(request.url || '')
  return (method === 'get' && url.includes('/health')) || (method === 'post' && url.includes('/auth/login'))
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config
    if (isRetryableWakeupRequest(request) && isColdStartError(error)) {
      request._coldStartRetried = true
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return api(request)
    }
    return Promise.reject(error)
  },
)

let refreshPromise = null
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config
    const isAuthEndpoint = request?.url?.includes('/auth/login')
      || request?.url?.includes('/auth/refresh')
      || request?.url?.includes('/auth/logout')
    if (error.response?.status !== 401 || !request || request._retried || isAuthEndpoint) {
      return Promise.reject(error)
    }
    request._retried = true
    try {
      refreshPromise ||= api.post('/auth/refresh').finally(() => { refreshPromise = null })
      await refreshPromise
      return api(request)
    } catch (refreshError) {
      return Promise.reject(refreshError)
    }
  },
)

export function getApiError(error) {
  return error.response?.data?.error?.message
    || error.response?.data?.message
    || (isColdStartError(error) ? 'The server is waking up or timed out. Please wait a moment and try again.' : null)
    || 'Unable to reach LedgerBridge. Check your connection and try again.'
}
