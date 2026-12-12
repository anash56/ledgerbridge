import { useEffect, useState } from 'react'
import { api, getApiError } from '../services/api'
import { getRole } from '../utils/access'

export default function OrganizationFilter({ user, value, onChange, allowAll = true, label = 'Organization' }) {
  const isPlatformAdmin = getRole(user) === 'PLATFORM_ADMIN'
  const [organizations, setOrganizations] = useState([])
  const [loading, setLoading] = useState(isPlatformAdmin)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isPlatformAdmin) return undefined
    let active = true
    api.get('/organizations', { params: { page: 1, limit: 100 } })
      .then((response) => {
        if (active) setOrganizations(response.data?.data?.organizations || [])
      })
      .catch((requestError) => {
        if (active) setError(getApiError(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [isPlatformAdmin])

  if (!isPlatformAdmin) return null

  return <label className="filter-control">
    <span>{label}</span>
    <select className="field-select" value={value} onChange={(event) => onChange(event.target.value)} disabled={loading}>
      <option value="">{allowAll ? 'All organizations' : 'Select organization'}</option>
      {organizations.map((organization) => (
        <option value={organization.id} key={organization.id}>{organization.name} · {organization.status}</option>
      ))}
    </select>
    {error && <small className="field-error">{error}</small>}
  </label>
}
