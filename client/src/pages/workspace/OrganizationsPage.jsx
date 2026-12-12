import { Building2, ShieldAlert } from 'lucide-react'
import { PageHeading } from '../../components/DataState'

export default function OrganizationsPage() {
  return <div><PageHeading eyebrow="PLATFORM ADMIN" title="Organizations" description="Organization administration is not yet available through the current backend API."/><section className="panel blocked-panel"><span className="blocked-icon"><ShieldAlert size={22}/></span><h2>Backend capability required</h2><p>The current server exposes tenant-scoped business workflows but does not expose organization listing, creation, suspension, or Customer Admin assignment endpoints. This screen is intentionally read-only instead of presenting fake organization data or non-functional controls.</p><div className="blocked-list"><span><Building2 size={16}/> Organization CRUD endpoints</span><span>Platform Admin authorization and tenant assignment operations</span><span>Audit logging for organization lifecycle changes</span></div></section></div>
}
