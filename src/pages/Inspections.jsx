import { useEffect, useState } from 'react'
import { api, rows } from '../api'
import { useAuth, canEdit } from '../auth'

const empty = {
  batch_id: '',
  process_id: '',
  parameter_id: '',
  result_value: '',
  lower_limit: '',
  upper_limit: '',
  unit: '',
  notes: ''
}

export default function Inspections() {
  const { user } = useAuth()
  const editable = canEdit(user?.role)
  const [list, setList] = useState([])
  const [form, setForm] = useState(empty)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  async function load() {
    try {
      setList(rows(await api('/inspections')))
    } catch (e) {
      setError(e.message)
    }
  }
  useEffect(() => {
    load()
  }, [])

  function update(k, v) {
    setForm((f) => ({ ...f, [k]: v }))
  }

  async function submit(e) {
    e.preventDefault()
    setMsg('')
    setError('')
    try {
      const payload = {
        ...form,
        batch_id: Number(form.batch_id),
        process_id: Number(form.process_id),
        parameter_id: Number(form.parameter_id),
        result_value: Number(form.result_value),
        lower_limit: Number(form.lower_limit),
        upper_limit: Number(form.upper_limit)
      }
      const res = await api('/inspections', { method: 'POST', body: payload })
      setMsg(
        res.alert
          ? `Recorded as ${res.status}. ⚠️ CCP deviation alert raised (${res.alert.deviation_type}).`
          : `Recorded as ${res.status}.`
      )
      setForm(empty)
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">QA Inspections</h1>
      {error && <div className="mb-4 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</div>}
      {msg && <div className="mb-4 text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2">{msg}</div>}

      {editable && (
        <form onSubmit={submit} className="bg-white rounded-xl shadow-sm p-5 mb-8 grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            ['batch_id', 'Batch ID (number)'],
            ['process_id', 'Process ID'],
            ['parameter_id', 'Parameter ID'],
            ['result_value', 'Result Value'],
            ['lower_limit', 'Lower Limit'],
            ['upper_limit', 'Upper Limit'],
            ['unit', 'Unit']
          ].map(([k, label]) => (
            <input
              key={k}
              placeholder={label}
              value={form[k]}
              onChange={(e) => update(k, e.target.value)}
              required={k !== 'unit'}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          ))}
          <input
            placeholder="Notes"
            value={form.notes}
            onChange={(e) => update('notes', e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm col-span-2"
          />
          <button className="bg-orange-500 hover:bg-orange-600 text-white rounded-lg px-4 py-2 text-sm md:col-span-2">
            Record Inspection
          </button>
        </form>
      )}

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-4 py-3">Batch</th>
              <th className="px-4 py-3">Param</th>
              <th className="px-4 py-3">Value</th>
              <th className="px-4 py-3">Limits</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Date</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-4 py-3">{r.batch_id}</td>
                <td className="px-4 py-3">{r.parameter_id}</td>
                <td className="px-4 py-3">
                  {r.result_value} {r.unit}
                </td>
                <td className="px-4 py-3 text-slate-500">
                  {r.lower_limit}–{r.upper_limit}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                      r.status === 'Pass' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {r.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-500">{r.inspection_date}</td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan="6" className="px-4 py-6 text-center text-slate-400">
                  No inspections yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
