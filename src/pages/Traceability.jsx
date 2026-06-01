import { useState } from 'react'
import { Search } from 'lucide-react'
import { api, rows } from '../api'

export default function Traceability() {
  const [batchId, setBatchId] = useState('')
  const [trace, setTrace] = useState(null)
  const [error, setError] = useState('')

  async function lookup(e) {
    e.preventDefault()
    setError('')
    setTrace(null)
    try {
      setTrace(rows(await api(`/traceability/${encodeURIComponent(batchId)}`)))
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Food Traceability</h1>

      <form onSubmit={lookup} className="flex gap-2 mb-6 max-w-md">
        <input
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
          placeholder="Enter Batch ID (e.g. BATCH-001)"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2"
        />
        <button className="bg-orange-500 hover:bg-orange-600 text-white rounded-lg px-4 flex items-center gap-2">
          <Search size={18} /> Trace
        </button>
      </form>

      {error && <div className="mb-4 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</div>}

      {trace && (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          {trace.length === 0 ? (
            <div className="p-8 text-center text-slate-400">No traceability records for this batch.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-left">
                <tr>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Material</th>
                  <th className="px-4 py-3">Process</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody>
                {trace.map((t, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="px-4 py-3">{t.supplier_name || '–'}</td>
                    <td className="px-4 py-3">{t.material_name || '–'}</td>
                    <td className="px-4 py-3">{t.process_name || '–'}</td>
                    <td className="px-4 py-3">{t.result_value ?? '–'}</td>
                    <td className="px-4 py-3">{t.inspection_status || '–'}</td>
                    <td className="px-4 py-3 text-slate-500">{t.batch_date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  )
}
