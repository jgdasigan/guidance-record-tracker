import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Banner, PageHeader } from '../components/ui.tsx'
import { acknowledgeAlert } from '../lib/api.ts'
import { formatTimestamp, messageFrom } from '../lib/format.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import type { AlertRow } from '../lib/types.ts'

export function AlertsPage() {
  const { alerts, openAlerts, loading, error } = useOffice()
  const acknowledged = alerts.filter((alert) => alert.acknowledged_at != null)

  return (
    <div className="page workspace-page">
      <PageHeader
        title="Alerts"
        lede="Review and acknowledge parent conference alerts from student case records."
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <section className="panel alert-panel">
        <h2 className="alert-panel-heading">
          <AlertIcon />
          Open alerts
          {!loading ? <span className="alert-count">{openAlerts.length}</span> : null}
        </h2>
        {loading ? <p className="muted">Loading alerts…</p> : openAlerts.length > 0 ? (
          <AlertList alerts={openAlerts} />
        ) : !error ? (
          <div className="alert-empty">
            <AlertIcon confirmed />
            <div>
              <strong>No open alerts</strong>
              <p className="muted">New parent conference alerts will appear here.</p>
            </div>
          </div>
        ) : null}
      </section>
      {acknowledged.length > 0 ? (
        <details className="panel alert-panel">
          <summary>
            <AlertIcon confirmed />
            Acknowledged
            <span className="alert-count">{acknowledged.length}</span>
          </summary>
          <AlertList alerts={acknowledged} />
        </details>
      ) : null}
    </div>
  )
}

function AlertIcon({ confirmed = false }: { confirmed?: boolean }) {
  return (
    <span className={`alert-icon${confirmed ? ' alert-icon-confirmed' : ''}`} aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {confirmed ? <path d="m5 12 4 4L19 6" /> : <path d="M18 8a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8Zm-8 12a2 2 0 0 0 4 0" />}
      </svg>
    </span>
  )
}

function AlertList({ alerts }: { alerts: AlertRow[] }) {
  const { refresh } = useOffice()
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function acknowledge(alert: AlertRow) {
    setBusyId(alert.id)
    setError(null)
    try {
      await acknowledgeAlert(alert.student_id, alert.id)
      await refresh()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="alert-list">
      {error ? <Banner tone="error">{error}</Banner> : null}
      {alerts.map((alert) => (
        <article key={alert.id} className={`alert-row${alert.acknowledged_at == null ? ' alert-row-open' : ''}`}>
          <div className="alert-copy">
            <strong className="alert-name">{alert.student_name}</strong>
            <p className="alert-metadata muted">
              {[alert.grade_level, alert.section].filter(Boolean).join(' · ')}
              {' · '}
              {formatTimestamp(alert.created_at)}
            </p>
            <p className="alert-message">{alert.message}</p>
          </div>
          <div className="row-actions">
            <Link className="btn btn-ghost" to={`/students/${alert.student_id}`}>Open record</Link>
            {alert.acknowledged_at == null ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyId !== null}
                onClick={() => void acknowledge(alert)}
              >
                {busyId === alert.id ? 'Saving…' : 'Acknowledge'}
              </button>
            ) : (
              <span className="alert-confirmed">Acknowledged {formatTimestamp(alert.acknowledged_at)}</span>
            )}
          </div>
        </article>
      ))}
    </div>
  )
}
