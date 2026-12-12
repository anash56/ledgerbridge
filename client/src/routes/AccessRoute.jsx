import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { canAccess, getRole } from '../utils/access'

export default function AccessRoute({ roles, permissions }) {
  const { user } = useAuth()
  const role = getRole(user)
  const allowedByRole = !roles || roles.includes(role)
  const allowedByPermission = !permissions || canAccess(user, permissions)
  return allowedByRole && allowedByPermission ? <Outlet/> : <Navigate to="/dashboard" replace/>
}
