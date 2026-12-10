import type { ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.tsx'
import { roleLabel } from '../lib/labels.ts'
import { useOffice } from '../office/OfficeContext.tsx'

export function Shell({ children }: { children: ReactNode }) {
  const { profile, signOut } = useAuth()
  const { openAlerts, school } = useOffice()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const onStudents = pathname === '/' || pathname.startsWith('/students')
  const currentArea = onStudents ? 'Student records' : pathname === '/alerts' ? 'Alerts'
    : pathname === '/letterhead' ? 'Office settings' : 'Dashboard'

  return (
    <div className="shell">
      <nav className="nav" aria-label="Guidance workspace">
        <div className="brand">
          <span className="brand-symbol"><WorkspaceIcon name="school" /></span>
          <div>
            <strong>Guidance Records</strong>
            <span>{school.school_name}</span>
          </div>
        </div>
        <button type="button" className="nav-search" onClick={() => navigate('/students', { state: { focusSearch: true } })}>
          <WorkspaceIcon name="search" /> Search students
        </button>
        <div className="nav-links">
          <span className="nav-caption">Workspace</span>
          <NavLink to="/dashboard"><WorkspaceIcon name="dashboard" /> Dashboard</NavLink>
          <NavLink to="/students" className={onStudents ? 'active' : undefined}>
            <WorkspaceIcon name="students" /> Students
          </NavLink>
          <NavLink to="/alerts">
            <WorkspaceIcon name="bell" /> Alerts
            {openAlerts.length > 0 ? <span className="badge">{openAlerts.length}</span> : null}
          </NavLink>
          <NavLink to="/letterhead"><WorkspaceIcon name="settings" /> Office settings</NavLink>
        </div>
        <div className="nav-spacer" />
        {profile ? (
          <div className="who">
            <span className="staff-avatar" aria-hidden="true">{profile.full_name.trim().at(0)?.toUpperCase() ?? 'S'}</span>
            <p><strong>{profile.full_name}</strong><span>{roleLabel(profile.role)}</span></p>
          </div>
        ) : null}
        <button type="button" className="nav-signout" onClick={() => void signOut()}>
          <WorkspaceIcon name="exit" /> Sign out
        </button>
      </nav>
      <div className="workspace">
        <header className="workspace-bar">
          <span>{currentArea}</span>
          <span className="workspace-access"><span /> Staff workspace</span>
        </header>
        <main className="main" key={pathname}>{children}</main>
      </div>
    </div>
  )
}

const iconPaths = {
  school: 'M3 9l9-5 9 5-9 5-9-5Zm4 2.2V16c3 2 7 2 10 0v-4.8M21 9v6',
  search: 'm16 16 4 4M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Z',
  dashboard: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  students: 'M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5 20v-1a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v1',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4',
  settings: 'M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-6 1v4',
  exit: 'M10 17l-5-5 5-5m-5 5h11m-2-8h5v16h-5',
}

function WorkspaceIcon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={iconPaths[name]} />
    </svg>
  )
}
