import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { canAccess } from '../utils/access'
import LoadingScreen from '../components/LoadingScreen'

export default function ProtectedRoute({ permissions = [] }) {
  const { status, user } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <LoadingScreen label="Restoring your session" />
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location }} />
  if (!canAccess(user, permissions)) return <Navigate to="/dashboard" replace />
  return <Outlet />
}
