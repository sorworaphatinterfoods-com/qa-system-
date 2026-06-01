import { useEffect, useState } from 'react'
import { api, rows } from '../api'
import { useAuth, canEdit } from '../auth'

const empty = { complaint_id: '', batch_id: '', complaint_type: '', description: '', severity: 'Minor', reported_by: '' }

export default function Complaints() {
  const { user } = useAuth()
  const editable = canEdit(user?.role)
  const [list, setList] = useState([])
  const [form, setForm] = useState(empty)
  const [error, setError] = useState('')

  async function load() {
    try {
      setList(rows(await api('/complaints')))
    } catch (e) {
      setError(e.message)
    }
  }
  useEffect(() => {
    load()
  }, [])

  async function submit(e) {
    e.preventDefault()
    setError('')
    try {
      await api('/complaints', {
        method: 'POST',
        body: { ...form, batch_id: form.batch_id ? Number(form.batch_id) : null }
      })
      setForm(empty)
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  async function resolve(c) {
    const root_cause = window.prompt('Root cause:', c.root_cause || '')
    if (root_cause === null) return
    const corrective_action = window.prompt('Corrective action:', c.corrective_action || '') || ''
    try {
      await api(`/complaints/${c.id}`, { method: 'PUT', body: { status: 'Resolved', root_cause, corrective_action } })
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Complaint Management</h1>
      {error && <div className="mb-4 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</div>}

      {editable && (
        <form onSubmit={submit} className="bg-white rounded-xl shadow-sm p-5 mb-8 grid grid-cols-2 md:grid-cols-3 gap-3">
          <input required placeholder="Complaint ID" value={form.complaint_id} onChange={(e) => setForm({ ...form, complaint_id: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input placeholder="Batch ID (number)" value={form.batch_id} onChange={(e) => setForm({ ...form, batch_id: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input required placeholder="Type" value={form.complaint_type} onChange={(e) => setForm({ ...form, complaint_type: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option>Minor</option>
            <option>Major</option>
            <option>Critical</option>
          </select>
          <input placeholder="Reported by" value={form.reported_by} onChange={(e) => setForm({ ...form, reported_by: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input required placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm md:col-span-2" />
          <button className="bg-orange-500 hover:bg-orange-600 text-white rounded-lg px-4 py-2 text-sm">Log Complaint</button>
        </form>
      )}

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Severity</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Description</th>
              {editable && <th className="px-4 py-3"></th>}
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id} className="border-t border-slate-100">
                <td className="px-4 py-3">{c.complaint_id}</td>
                <td className="px-4 py-3">{c.complaint_type}</td>
                <td className="px-4 py-3">{c.severity}</td>
                <td className="px-4 py-3">{c.status}</td>
                <td className="px-4 py-3 text-slate-500 max-w-xs truncate">{c.description}</td>
                {editable && (
                  <td className="px-4 py-3">
                    {c.status !== 'Resolved' && (
                      <button onClick={() => resolve(c)} className="text-xs text-orange-600 hover:underline">
                        Resolve
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={editable ? 6 : 5} className="px-4 py-6 text-center text-slate-400">
                  No complaints logged.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
