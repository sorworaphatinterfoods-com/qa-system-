import { NavLink } from 'react-router-dom'
import { LayoutDashboard, ClipboardCheck, AlertTriangle, Search, MessageSquare, LogOut, Factory } from 'lucide-react'
import { useAuth } from '../auth'

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/inspections', label: 'QA Inspections', icon: ClipboardCheck },
  { to: '/alerts', label: 'CCP Alerts', icon: AlertTriangle },
  { to: '/traceability', label: 'Traceability', icon: Search },
  { to: '/complaints', label: 'Complaints', icon: MessageSquare }
]

export default function Layout({ children }) {
  const { user, logout } = useAuth()

  return (
    <div className="min-h-screen flex">
      <aside className="w-60 bg-slate-900 text-slate-200 flex flex-col">
        <div className="flex items-center gap-2 px-5 py-5 text-white font-semibold border-b border-slate-700">
          <Factory size={22} className="text-orange-400" />
          Smart Factory
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition ${
                  isActive ? 'bg-orange-500 text-white' : 'hover:bg-slate-800'
                }`
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="px-5 py-4 border-t border-slate-700 text-sm">
          <div className="font-medium text-white">{user?.username}</div>
          <div className="text-slate-400 capitalize mb-3">{user?.role}</div>
          <button onClick={logout} className="flex items-center gap-2 text-slate-300 hover:text-white">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>
      <main className="flex-1 p-8 overflow-auto">{children}</main>
    </div>
  )
}
