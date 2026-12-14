import { Navigate, Route, Routes } from 'react-router-dom'
import DashboardLayout from './layouts/DashboardLayout'
import LoginPage from './pages/auth/LoginPage'
import DashboardPage from './pages/dashboard/DashboardPage'
import ProtectedRoute from './routes/ProtectedRoute'
import AccessRoute from './routes/AccessRoute'
import OrdersPage from './pages/workspace/OrdersPage'
import InvoicesPage from './pages/workspace/InvoicesPage'
import PaymentsPage from './pages/workspace/PaymentsPage'
import ReconciliationPage from './pages/workspace/ReconciliationPage'
import TeamPage from './pages/workspace/TeamPage'
import OrganizationsPage from './pages/workspace/OrganizationsPage'
import PlatformOrdersPage from './pages/workspace/PlatformOrdersPage'
import PlatformReconciliationPage from './pages/workspace/PlatformReconciliationPage'
import ReportsPage from './pages/workspace/ReportsPage'
import NotificationsPage from './pages/workspace/NotificationsPage'
import AuditPage from './pages/workspace/AuditPage'
import SettingsPage from './pages/workspace/SettingsPage'

export default function App() {
  return <Routes>
    <Route path="/login" element={<LoginPage/>}/>
    <Route element={<ProtectedRoute/>}>
      <Route element={<DashboardLayout/>}>
        <Route path="/dashboard" element={<DashboardPage/>}/>
        <Route element={<AccessRoute roles={['PLATFORM_ADMIN']}/> }>
          <Route path="/organizations" element={<OrganizationsPage/>}/>
          <Route path="/platform/orders" element={<PlatformOrdersPage/>}/>
          <Route path="/platform/reconciliation" element={<PlatformReconciliationPage/>}/>
        </Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN', 'TEAM_MEMBER']} permissions={['ORDER_VIEW']}/> }>
          <Route path="/orders" element={<OrdersPage/>}/>
        </Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN', 'TEAM_MEMBER']} permissions={['INVOICE_VIEW']}/> }>
          <Route path="/invoices" element={<InvoicesPage/>}/>
        </Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN', 'TEAM_MEMBER']} permissions={['PAYMENT_VIEW']}/> }>
          <Route path="/payments" element={<PaymentsPage/>}/>
          <Route path="/reconciliation" element={<ReconciliationPage/>}/>
        </Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN']}/> }>
          <Route path="/team" element={<TeamPage/>}/>
        </Route>
        <Route element={<AccessRoute roles={['PLATFORM_ADMIN', 'CUSTOMER_ADMIN', 'TEAM_MEMBER']} anyPermissions={['ORDER_VIEW', 'INVOICE_VIEW', 'PAYMENT_VIEW']}/> }>
          <Route path="/reports" element={<ReportsPage/>}/>
        </Route>
        <Route element={<AccessRoute roles={['PLATFORM_ADMIN', 'CUSTOMER_ADMIN']}/> }>
          <Route path="/notifications" element={<NotificationsPage/>}/>
          <Route path="/audit" element={<AuditPage/>}/>
        </Route>
        <Route path="/settings" element={<SettingsPage/>}/>
      </Route>
    </Route>
    <Route path="/" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="*" element={<Navigate to="/dashboard" replace/>}/>
  </Routes>
}
