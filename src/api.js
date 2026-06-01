// Thin fetch wrapper that attaches the JWT and centralises error handling.
const TOKEN_KEY = 'sf_token'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(`/api/v1${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  })

  if (res.status === 401) {
    setToken(null)
    window.location.hash = '#/login'
    throw new Error('Session expired — please log in again')
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`)
  return data
}

// D1 .all() responses come back as { results: [...] }; normalise to an array.
export function rows(result) {
  if (Array.isArray(result)) return result
  return result?.results ?? []
}
