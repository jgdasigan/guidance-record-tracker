import { lazy, Suspense } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthContext.tsx'
import { AskGia } from './components/AskGia.tsx'
import { LoadingStatus } from './components/LoadingStatus.tsx'
import { Shell } from './components/Shell.tsx'
import { OfficeProvider } from './office/OfficeContext.tsx'
import { SetupScreen, SignIn } from './pages/SignIn.tsx'

const AlertsPage = lazy(() => import('./pages/AlertsPage.tsx').then(({ AlertsPage }) => ({ default: AlertsPage })))
const CallSlipPage = lazy(() => import('./pages/CallSlipPage.tsx').then(({ CallSlipPage }) => ({ default: CallSlipPage })))
const Dashboard = lazy(() => import('./pages/Dashboard.tsx').then(({ Dashboard }) => ({ default: Dashboard })))
const GoodMoralPage = lazy(() => import('./pages/GoodMoralPage.tsx').then(({ GoodMoralPage }) => ({ default: GoodMoralPage })))
const IncidentReportPage = lazy(() => import('./pages/IncidentReportPage.tsx').then(({ IncidentReportPage }) => ({ default: IncidentReportPage })))
const LetterheadPage = lazy(() => import('./pages/LetterheadPage.tsx').then(({ LetterheadPage }) => ({ default: LetterheadPage })))
const OverviewPage = lazy(() => import('./pages/OverviewPage.tsx').then(({ OverviewPage }) => ({ default: OverviewPage })))
const StudentRecord = lazy(() => import('./pages/StudentRecord.tsx').then(({ StudentRecord }) => ({ default: StudentRecord })))
const WaiverPage = lazy(() => import('./pages/WaiverPage.tsx').then(({ WaiverPage }) => ({ default: WaiverPage })))

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  )
}

function Gate() {
  const { configured, loading, profile } = useAuth()
  if (!configured) return <SetupScreen />
  if (loading) return <p className="boot">Checking your session…</p>
  if (!profile) return <SignIn />
  return (
    <OfficeProvider>
      <HashRouter>
        <Shell>
          <Suspense fallback={<LoadingStatus>Loading workspace…</LoadingStatus>}>
            <Routes>
              <Route path="/" element={<Navigate to="/students" replace />} />
              <Route path="/students" element={<Dashboard />} />
              <Route path="/dashboard" element={<OverviewPage />} />
              <Route path="/alerts" element={<AlertsPage />} />
              <Route path="/letterhead" element={<LetterheadPage />} />
              <Route path="/students/:studentId" element={<StudentRecord />} />
              <Route path="/students/:studentId/call-slip" element={<CallSlipPage />} />
              <Route path="/students/:studentId/good-moral" element={<GoodMoralPage />} />
              <Route path="/students/:studentId/incident-report" element={<IncidentReportPage />} />
              <Route path="/students/:studentId/waiver" element={<WaiverPage />} />
              <Route path="*" element={<Navigate to="/students" replace />} />
            </Routes>
          </Suspense>
        </Shell>
        <AskGia key={profile.id} />
      </HashRouter>
    </OfficeProvider>
  )
}
