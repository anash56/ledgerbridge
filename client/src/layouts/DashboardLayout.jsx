import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, Building2, ChevronDown, ClipboardList, CreditCard, FileText, LayoutDashboard, LogOut, Menu, PanelLeftClose, Search, Settings, Users, Wallet, X } from 'lucide-react'
import Brand from '../components/Brand'
import { useAuth } from '../context/AuthContext'
import { getRole, canAccess } from '../utils/access'

const navigation = [
  { label: 'Overview', items: [{ label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard }] },
  { label: 'WORKSPACE', items: [
    { label: 'Organizations', path: '/organizations', icon: Building2, roles: ['PLATFORM_ADMIN'] },
    { label: 'Orders', path: '/orders', icon: ClipboardList, roles: ['CUSTOMER_ADMIN', 'TEAM_MEMBER'], permissions: ['ORDER_VIEW'] },
    { label: 'Invoices', path: '/invoices', icon: FileText, roles: ['CUSTOMER_ADMIN', 'TEAM_MEMBER'], permissions: ['INVOICE_VIEW'] },
    { label: 'Payments', path: '/payments', icon: CreditCard, roles: ['CUSTOMER_ADMIN', 'TEAM_MEMBER'], permissions: ['PAYMENT_VIEW'] },
    { label: 'Reconciliation', path: '/reconciliation', icon: Wallet, roles: ['CUSTOMER_ADMIN', 'TEAM_MEMBER'], permissions: ['PAYMENT_VIEW'] },
    { label: 'Team management', path: '/team', icon: Users, roles: ['CUSTOMER_ADMIN'] },
  ] },
  { label: 'INSIGHTS', items: [
    { label: 'Reports', path: '/reports', icon: Activity, roles: ['PLATFORM_ADMIN', 'CUSTOMER_ADMIN', 'TEAM_MEMBER'], permissions: ['ORDER_VIEW'] },
    { label: 'Notifications', path: '/notifications', icon: Bell, roles: ['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'] },
    { label: 'Audit logs', path: '/audit', icon: Activity, roles: ['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'] },
  ] },
]

function initials(user) {
  const name = user?.name || user?.fullName || user?.email || 'User'
  return name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('')
}

export default function DashboardLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const role = getRole(user)
  const pageTitle = ({ '/dashboard': 'Dashboard', '/organizations': 'Organizations', '/orders': 'Orders', '/invoices': 'Invoices', '/payments': 'Payments', '/reconciliation': 'Reconciliation', '/team': 'Team management', '/reports': 'Reports', '/notifications': 'Notifications', '/audit': 'Audit logs', '/settings': 'Settings' })[location.pathname] || 'Workspace'
  const displayName = user?.name || user?.fullName || user?.email || 'Workspace user'

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  const sidebarClass = `sidebar ${collapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'sidebar-mobile-open' : ''}`

  return <div className="app-shell">
    {mobileOpen && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
    <aside className={sidebarClass}>
      <div className="sidebar-brand"><Brand compact={collapsed} /><button className="icon-button sidebar-collapse" onClick={() => setCollapsed((value) => !value)} aria-label="Collapse navigation"><PanelLeftClose size={18} /></button><button className="icon-button sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={19} /></button></div>
      <div className="workspace-switch"><span className="workspace-avatar">{(user?.organization?.name || 'LB').slice(0, 1).toUpperCase()}</span><span className="workspace-copy"><strong>{user?.organization?.name || (role === 'PLATFORM_ADMIN' ? 'Platform workspace' : 'Your organization')}</strong><small>{role.replaceAll('_', ' ')}</small></span><ChevronDown size={15} /></div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        {navigation.map((section) => {
          const links = section.items.filter((item) => (!item.roles || item.roles.includes(role)) && (!item.permissions || canAccess(user, item.permissions)))
          if (!links.length) return null
          return <div className="nav-section" key={section.label}><p className="nav-section-label">{collapsed ? '' : section.label}</p>{links.map((item) => <NavLink key={item.path} to={item.path} end={item.path === '/dashboard'} onClick={() => setMobileOpen(false)} className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`} title={collapsed ? item.label : undefined}><item.icon size={18} strokeWidth={1.9} /><span>{item.label}</span></NavLink>)}</div>
        })}
      </nav>
      <div className="sidebar-bottom"><NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`} onClick={() => setMobileOpen(false)}><Settings size={18} /><span>Settings</span></NavLink><div className="sidebar-help"><span className="help-dot"/><span><strong>Workspace secured</strong><small>Your data is protected</small></span></div></div>
    </aside>
    <div className="main-column">
      <header className="topbar">
        <button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={21} /></button>
        <div className="breadcrumbs"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>{pageTitle}</strong></div>
        <div className="topbar-actions"><div className="topbar-search"><Search size={17}/><span>Search workspace</span><kbd>⌘ K</kbd></div>{['PLATFORM_ADMIN', 'CUSTOMER_ADMIN'].includes(role) && <button className="icon-button notification-button" aria-label="Notifications" onClick={() => navigate('/notifications')}><Bell size={19}/><i/></button>}<div className="profile-wrap"><button className="profile-trigger" onClick={() => setProfileOpen((value) => !value)}><span className="user-avatar">{initials(user)}</span><span className="profile-copy"><strong>{displayName}</strong><small>{role.replaceAll('_', ' ')}</small></span><ChevronDown size={15}/></button>{profileOpen && <div className="profile-menu"><button onClick={() => { setProfileOpen(false); navigate('/settings') }}><Settings size={16}/> Account settings</button><button onClick={handleLogout}><LogOut size={16}/> Sign out</button></div>}</div></div>
      </header>
      <main className="page-content"><Outlet /></main>
    </div>
  </div>
}
