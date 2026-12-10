import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Banner, PageHeader } from '../components/ui.tsx'
import { acknowledgeAlert } from '../lib/api.ts'
import { formatTimestamp, messageFrom } from '../lib/format.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import type { AlertRow } from '../lib/types.ts'

export function AlertsPage() {
  const { alerts, openAlerts } = useOffice()
  const acknowledged = alerts.filter((alert) => alert.acknowledged_at != null)

  return (
    <div className="page workspace-page">
      <PageHeader
        title="Alerts"
        lede="These appear only when a combined case record requires a parent conference."
      />
      <section className="panel alert-panel">
        <h2 className="alert-panel-heading">Open <span className="alert-count">{openAlerts.length}</span></h2>
        {openAlerts.length === 0 ? <p className="muted">No open alerts.</p> : <AlertList alerts={openAlerts} />}
      </section>
      {acknowledged.length > 0 ? (
        <details className="panel alert-panel">
          <summary>Acknowledged <span className="alert-count">{acknowledged.length}</span></summary>
          <AlertList alerts={acknowledged} />
        </details>
      ) : null}
    </div>
  )
}

export function AlertList({ alerts }: { alerts: AlertRow[] }) {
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
          <div>
            <strong className="alert-name">{alert.student_name}</strong>
            <p className="muted">
              {[alert.grade_level, alert.section].filter(Boolean).join(' · ')}
              {' · '}
              {formatTimestamp(alert.created_at)}
            </p>
            <p>{alert.message}</p>
          </div>
          <div className="row-actions">
            <Link className="btn btn-ghost" to={`/students/${alert.student_id}`}>Open record</Link>
            {alert.acknowledged_at == null ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyId === alert.id}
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
