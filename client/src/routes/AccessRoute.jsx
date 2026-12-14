import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { canAccess, canAccessAny, getRole } from '../utils/access'

export default function AccessRoute({ roles, permissions, anyPermissions }) {
  const { user } = useAuth()
  const role = getRole(user)
  const allowedByRole = !roles || roles.includes(role)
  const allowedByPermission = !permissions || canAccess(user, permissions)
  const allowedByAnyPermission = !anyPermissions || canAccessAny(user, anyPermissions)
  return allowedByRole && allowedByPermission && allowedByAnyPermission ? <Outlet/> : <Navigate to="/dashboard" replace/>
}
