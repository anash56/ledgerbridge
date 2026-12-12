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
import ModulePlaceholder from './pages/placeholder/ModulePlaceholder'

export default function App() {
  return <Routes>
    <Route path="/login" element={<LoginPage/>}/>
    <Route element={<ProtectedRoute/>}>
      <Route element={<DashboardLayout/>}>
        <Route path="/dashboard" element={<DashboardPage/>}/>
        <Route element={<AccessRoute roles={['PLATFORM_ADMIN']}/> }><Route path="/organizations" element={<OrganizationsPage/>}/></Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN', 'TEAM_MEMBER']} permissions={['ORDER_VIEW']}/> }><Route path="/orders" element={<OrdersPage/>}/></Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN', 'TEAM_MEMBER']} permissions={['INVOICE_VIEW']}/> }><Route path="/invoices" element={<InvoicesPage/>}/></Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN', 'TEAM_MEMBER']} permissions={['PAYMENT_VIEW']}/> }><Route path="/payments" element={<PaymentsPage/>}/><Route path="/reconciliation" element={<ReconciliationPage/>}/></Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN']}/> }><Route path="/team" element={<TeamPage/>}/></Route>
        <Route element={<AccessRoute roles={['CUSTOMER_ADMIN', 'TEAM_MEMBER']} permissions={['ORDER_VIEW']}/> }><Route path="/reports" element={<ModulePlaceholder title="Reports & analytics" description="Reporting enhancements, transaction search and CSV export are part of the next delivery." nextPhase={3}/>}/></Route>
        <Route path="/notifications" element={<ModulePlaceholder title="Notifications" description="Review WhatsApp notification events and delivery statuses." nextPhase={3}/>}/>
        <Route path="/audit" element={<ModulePlaceholder title="Audit logs" description="Review important activity and administrative changes." nextPhase={3}/>}/>
        <Route path="/settings" element={<ModulePlaceholder title="Settings" description="Account and workspace preferences." nextPhase={3}/>}/>
      </Route>
    </Route>
    <Route path="/" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="*" element={<Navigate to="/dashboard" replace/>}/>
  </Routes>
}
