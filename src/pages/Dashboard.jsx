import { useEffect, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import { Boxes, CheckCircle2, AlertTriangle, MessageSquare } from 'lucide-react'
import { api } from '../api'

function Kpi({ icon: Icon, label, value, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-600',
    green: 'bg-green-100 text-green-600',
    red: 'bg-red-100 text-red-600',
    amber: 'bg-amber-100 text-amber-600'
  }
  return (
    <div className="bg-white rounded-xl shadow-sm p-5 flex items-center gap-4">
      <div className={`p-3 rounded-lg ${tones[tone]}`}>
        <Icon size={24} />
      </div>
      <div>
        <div className="text-2xl font-bold">{value ?? '–'}</div>
        <div className="text-sm text-slate-500">{label}</div>
      </div>
    </div>
  )
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/analytics/summary').then(setSummary).catch((e) => setError(e.message))
  }, [])

  const passed = summary?.passed_inspections ?? 0
  const failed = summary?.failed_inspections ?? 0
  const passRate = passed + failed > 0 ? Math.round((passed / (passed + failed)) * 100) : 0

  const inspectionData = [
    { name: 'Passed', value: passed, color: '#16a34a' },
    { name: 'Failed', value: failed, color: '#dc2626' }
  ]
  const batchData = [
    { name: 'Completed', value: summary?.completed ?? 0 },
    { name: 'Failed', value: summary?.failed ?? 0 },
    { name: 'Total', value: summary?.total_batches ?? 0 }
  ]

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Executive Dashboard</h1>
      {error && <div className="mb-4 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <Kpi icon={Boxes} label="Total Batches" value={summary?.total_batches} />
        <Kpi icon={CheckCircle2} label="QA Pass Rate" value={`${passRate}%`} tone="green" />
        <Kpi icon={AlertTriangle} label="Open CCP Alerts" value={summary?.open_alerts} tone="red" />
        <Kpi icon={MessageSquare} label="Open Complaints" value={summary?.open_complaints} tone="amber" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h2 className="font-semibold mb-4">Inspection Results</h2>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={inspectionData} dataKey="value" nameKey="name" innerRadius={60} outerRadius={90} label>
                {inspectionData.map((d) => (
                  <Cell key={d.name} fill={d.color} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-5">
          <h2 className="font-semibold mb-4">Batch Overview</h2>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={batchData}>
              <XAxis dataKey="name" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" fill="#f97316" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}
