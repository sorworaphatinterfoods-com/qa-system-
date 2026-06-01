import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { api, rows } from '../api'
import { useAuth, canEdit } from '../auth'

const STATUSES = ['Open', 'Acknowledged', 'Resolved']

export default function Alerts() {
  const { user } = useAuth()
  const editable = canEdit(user?.role)
  const [list, setList] = useState([])
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')

  async function load() {
    try {
      setList(rows(await api(`/alerts${filter ? `?status=${filter}` : ''}`)))
    } catch (e) {
      setError(e.message)
    }
  }
  useEffect(() => {
    load()
  }, [filter])

  async function setStatus(alert, status) {
    let corrective_action = alert.corrective_action
    if (status !== 'Open') {
      const input = window.prompt('Corrective action (optional):', corrective_action || '')
      if (input !== null) corrective_action = input
    }
    try {
      await api(`/alerts/${alert.id}`, { method: 'PUT', body: { status, corrective_action } })
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <AlertTriangle className="text-red-500" /> CCP Deviation Alerts
        </h1>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {error && <div className="mb-4 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</div>}

      <div className="space-y-3">
        {list.map((a) => (
          <div key={a.id} className="bg-white rounded-xl shadow-sm p-5 border-l-4 border-red-500">
            <div className="flex justify-between items-start gap-4">
              <div>
                <div className="font-semibold">
                  CCP#{a.ccp_number} — {a.critical_control_point}
                </div>
                <div className="text-sm text-slate-600 mt-1">{a.message}</div>
                <div className="text-xs text-slate-400 mt-2">
                  {a.deviation_type} · value {a.result_value} (limits {a.lower_limit}–{a.upper_limit}) · {a.created_at}
                  {a.notified ? ' · 🔔 notified' : ''}
                </div>
                {a.corrective_action && (
                  <div className="text-xs text-slate-500 mt-1">Action: {a.corrective_action}</div>
                )}
              </div>
              <div className="text-right shrink-0">
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                    a.status === 'Open'
                      ? 'bg-red-100 text-red-700'
                      : a.status === 'Acknowledged'
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-green-100 text-green-700'
                  }`}
                >
                  {a.status}
                </span>
                {editable && (
                  <div className="mt-2 flex flex-col gap-1">
                    {STATUSES.filter((s) => s !== a.status).map((s) => (
                      <button
                        key={s}
                        onClick={() => setStatus(a, s)}
                        className="text-xs text-orange-600 hover:underline"
                      >
                        Mark {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
        {list.length === 0 && (
          <div className="bg-white rounded-xl shadow-sm p-8 text-center text-slate-400">No alerts. 🎉</div>
        )}
      </div>
    </div>
  )
}
