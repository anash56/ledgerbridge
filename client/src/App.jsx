import { Navigate, Route, Routes } from 'react-router-dom'
import DashboardLayout from './layouts/DashboardLayout'
import LoginPage from './pages/auth/LoginPage'
import DashboardPage from './pages/dashboard/DashboardPage'
import ModulePlaceholder from './pages/placeholder/ModulePlaceholder'
import ProtectedRoute from './routes/ProtectedRoute'

const modules = [
  { path: 'organizations', title: 'Organizations', description: 'Manage customer organizations and their workspace access.', phase: 2 },
  { path: 'orders', title: 'Orders', description: 'Create and manage order requests through approval.', phase: 2 },
  { path: 'invoices', title: 'Invoices', description: 'Create invoices from approved orders and manage invoice approvals.', phase: 2 },
  { path: 'payments', title: 'Payments', description: 'Record incoming payments and review payment history.', phase: 2 },
  { path: 'reconciliation', title: 'Reconciliation', description: 'Review invoice balances, partial payments and outstanding amounts.', phase: 2 },
  { path: 'team', title: 'Team management', description: 'Manage team members and their assigned permissions.', phase: 2 },
  { path: 'reports', title: 'Reports & analytics', description: 'Explore transaction data, business summaries and exports.', phase: 3 },
  { path: 'notifications', title: 'Notifications', description: 'Review WhatsApp notification events and delivery statuses.', phase: 3 },
  { path: 'audit', title: 'Audit logs', description: 'Review important activity and administrative changes.', phase: 3 },
  { path: 'settings', title: 'Settings', description: 'Manage your account and workspace preferences.', phase: 3 },
]

export default function App() {
  return <Routes>
    <Route path="/login" element={<LoginPage/>}/>
    <Route element={<ProtectedRoute/>}>
      <Route element={<DashboardLayout/>}>
        <Route path="/dashboard" element={<DashboardPage/>}/>
        {modules.map((module) => <Route key={module.path} path={`/${module.path}`} element={<ModulePlaceholder title={module.title} description={module.description} nextPhase={module.phase}/>}/>) }
      </Route>
    </Route>
    <Route path="/" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="*" element={<Navigate to="/dashboard" replace/>}/>
  </Routes>
}
