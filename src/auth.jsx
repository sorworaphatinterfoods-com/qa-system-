import { createContext, useContext, useState } from 'react'
import { api, getToken, setToken } from './api'

const AuthContext = createContext(null)

function decode(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    if (payload.exp && payload.exp * 1000 < Date.now()) return null
    return { username: payload.username, role: payload.role }
  } catch {
    return null
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const t = getToken()
    return t ? decode(t) : null
  })

  async function login(username, password) {
    const data = await api('/auth/login', { method: 'POST', body: { username, password } })
    setToken(data.token)
    setUser(data.user)
    return data.user
  }

  function logout() {
    setToken(null)
    setUser(null)
    window.location.hash = '#/login'
  }

  return <AuthContext.Provider value={{ user, login, logout }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}

// Roles allowed to mutate data (create/update). Viewers & auditors are read-only.
export function canEdit(role) {
  return ['admin', 'manager', 'qa'].includes(role)
}
