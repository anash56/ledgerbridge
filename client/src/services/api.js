import axios from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'

export const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
})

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
    || (error.code === 'ECONNABORTED' ? 'The request timed out. Please try again.' : null)
    || 'Unable to reach LedgerBridge. Check your connection and try again.'
}
