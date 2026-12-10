import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { fetchAlerts, fetchCaseMarks, fetchSchool, fetchStudents } from '../lib/api.ts'
import type { AlertRow, CaseMark, SchoolSettings, Student } from '../lib/types.ts'

const DEFAULT_SCHOOL: SchoolSettings = {
  school_name: 'Napindan Integrated School',
  office_name: 'Guidance and Counseling Office',
}

interface OfficeValue {
  students: Student[]
  caseMarks: CaseMark[]
  alerts: AlertRow[]
  openAlerts: AlertRow[]
  school: SchoolSettings
  loading: boolean
  error: string | null
  refresh: (options?: { afterCurrent?: boolean }) => Promise<void>
}

const OfficeContext = createContext<OfficeValue | null>(null)

export function OfficeProvider({ children }: { children: ReactNode }) {
  const [students, setStudents] = useState<Student[]>([])
  const [caseMarks, setCaseMarks] = useState<CaseMark[]>([])
  const [alerts, setAlerts] = useState<AlertRow[]>([])
  const [school, setSchool] = useState<SchoolSettings>(DEFAULT_SCHOOL)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)
  const lastRefresh = useRef(0)

  const refresh = useCallback(function refresh(options?: { afterCurrent?: boolean }): Promise<void> {
    if (inFlight.current) {
      return options?.afterCurrent ? inFlight.current.then(() => refresh()) : inFlight.current
    }
    inFlight.current = Promise.all([fetchStudents(), fetchCaseMarks(), fetchAlerts(), fetchSchool()])
      .then(([nextStudents, nextCaseMarks, nextAlerts, nextSchool]) => {
        setStudents(nextStudents)
        setCaseMarks(nextCaseMarks)
        setAlerts(nextAlerts)
        if (nextSchool) setSchool(nextSchool)
        setError(null)
        lastRefresh.current = Date.now()
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load records.'))
      .finally(() => {
        inFlight.current = null
        setLoading(false)
      })
    return inFlight.current
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastRefresh.current >= 60_000) void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  const value = useMemo<OfficeValue>(() => ({
    students,
    caseMarks,
    alerts,
    openAlerts: alerts.filter((alert) => alert.acknowledged_at == null),
    school,
    loading,
    error,
    refresh,
  }), [alerts, caseMarks, error, loading, refresh, school, students])

  return <OfficeContext.Provider value={value}>{children}</OfficeContext.Provider>
}

export function useOffice(): OfficeValue {
  const value = useContext(OfficeContext)
  if (!value) throw new Error('useOffice must be used inside OfficeProvider')
  return value
}
