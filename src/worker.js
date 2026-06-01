import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { jwt, sign } from 'hono/jwt'
import { HTTPException } from 'hono/http-exception'

const app = new Hono()

// ============================================
// MIDDLEWARE
// ============================================
app.use('*', logger())
app.use('/api/*', cors())

// JWT auth on the API surface, except the public auth/health endpoints.
const PUBLIC_PATHS = [
  '/api/v1/auth/login',
  '/api/v1/auth/bootstrap',
  '/api/v1/system/status'
]

app.use('/api/v1/*', async (c, next) => {
  if (PUBLIC_PATHS.includes(c.req.path)) return next()

  const secret = c.env.JWT_SECRET || 'dev-insecure-secret-change-me'
  const middleware = jwt({ secret })
  return middleware(c, next)
})

// Role guard: pass the roles allowed to perform the action.
function requireRole(c, ...roles) {
  const payload = c.get('jwtPayload')
  if (!payload || !roles.includes(payload.role)) {
    throw new HTTPException(403, { message: 'Insufficient permissions' })
  }
  return payload
}

// ============================================
// AUTH HELPERS (Web Crypto PBKDF2)
// ============================================
function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16)
  return out
}

async function derivePassword(password, saltBytes) {
  const enc = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  )
  return bytesToHex(new Uint8Array(bits))
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derivePassword(password, salt)
  return { hash, salt: bytesToHex(salt) }
}

async function verifyPassword(password, saltHex, expectedHash) {
  const hash = await derivePassword(password, hexToBytes(saltHex))
  // Constant-time-ish comparison
  if (hash.length !== expectedHash.length) return false
  let diff = 0
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i)
  return diff === 0
}

// ============================================
// AUTH ENDPOINTS
// ============================================

// Bootstrap: create the first admin account. Only works while no users exist.
app.post('/api/v1/auth/bootstrap', async (c) => {
  try {
    const existing = await c.env.DB.prepare('SELECT COUNT(*) as n FROM users').first()
    if (existing && existing.n > 0) {
      return c.json({ error: 'Already initialized' }, 409)
    }

    const { username, password, email } = await c.req.json()
    if (!username || !password || password.length < 8) {
      return c.json({ error: 'username and password (min 8 chars) required' }, 400)
    }

    const { hash, salt } = await hashPassword(password)
    await c.env.DB
      .prepare('INSERT INTO users (username, email, password_hash, salt, role) VALUES (?, ?, ?, ?, ?)')
      .bind(username, email || null, hash, salt, 'admin')
      .run()

    return c.json({ success: true, username, role: 'admin' }, 201)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/auth/login', async (c) => {
  try {
    const { username, password } = await c.req.json()
    if (!username || !password) return c.json({ error: 'Credentials required' }, 400)

    const user = await c.env.DB
      .prepare('SELECT * FROM users WHERE username = ? AND active = 1')
      .bind(username)
      .first()

    if (!user || !(await verifyPassword(password, user.salt, user.password_hash))) {
      return c.json({ error: 'Invalid credentials' }, 401)
    }

    const secret = c.env.JWT_SECRET || 'dev-insecure-secret-change-me'
    const now = Math.floor(Date.now() / 1000)
    const token = await sign(
      {
        sub: user.id,
        username: user.username,
        role: user.role,
        iat: now,
        exp: now + 60 * 60 * 8 // 8 hours
      },
      secret
    )

    await c.env.DB.prepare('UPDATE users SET last_login = datetime(\'now\') WHERE id = ?').bind(user.id).run()

    return c.json({ token, user: { username: user.username, role: user.role, email: user.email } })
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.get('/api/v1/auth/me', (c) => {
  const payload = c.get('jwtPayload')
  return c.json({ username: payload.username, role: payload.role })
})

// Admin: create additional users.
app.post('/api/v1/auth/users', async (c) => {
  requireRole(c, 'admin')
  try {
    const { username, password, email, role } = await c.req.json()
    const validRoles = ['admin', 'manager', 'qa', 'auditor', 'viewer']
    if (!username || !password || password.length < 8 || !validRoles.includes(role)) {
      return c.json({ error: 'Invalid payload' }, 400)
    }
    const { hash, salt } = await hashPassword(password)
    await c.env.DB
      .prepare('INSERT INTO users (username, email, password_hash, salt, role) VALUES (?, ?, ?, ?, ?)')
      .bind(username, email || null, hash, salt, role)
      .run()
    return c.json({ success: true, username, role }, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

app.get('/api/v1/auth/users', async (c) => {
  requireRole(c, 'admin')
  const users = await c.env.DB
    .prepare('SELECT id, username, email, role, active, last_login, created_at FROM users ORDER BY created_at')
    .all()
  return c.json(users)
})

// ============================================
// HEALTH & SYSTEM ENDPOINTS
// ============================================
app.get('/health', (c) =>
  c.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.1.0',
    environment: c.env.ENVIRONMENT || 'development'
  })
)

app.get('/api/v1/system/status', async (c) => {
  try {
    const dbStatus = await c.env.DB.prepare('SELECT 1').first()
    return c.json({
      database: dbStatus ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString()
    })
  } catch (error) {
    return c.json({ database: 'error', error: error.message }, 500)
  }
})

// ============================================
// BATCH MANAGEMENT ENDPOINTS
// ============================================
app.get('/api/v1/batches', async (c) => {
  try {
    const batches = await c.env.DB
      .prepare(
        `SELECT id, batch_id, quantity, unit, status, batch_date, created_at
         FROM production_batch ORDER BY created_at DESC LIMIT 100`
      )
      .all()
    return c.json(batches)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/batches', async (c) => {
  requireRole(c, 'admin', 'manager', 'qa')
  try {
    const { batch_id, raw_material_id, process_id, quantity, unit } = await c.req.json()
    const result = await c.env.DB
      .prepare(
        `INSERT INTO production_batch
         (batch_id, raw_material_id, process_id, batch_date, quantity, unit, status)
         VALUES (?, ?, ?, datetime('now'), ?, ?, 'Pending')`
      )
      .bind(batch_id, raw_material_id, process_id, quantity, unit)
      .run()
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

app.get('/api/v1/batches/:id', async (c) => {
  const id = c.req.param('id')
  try {
    const batch = await c.env.DB
      .prepare('SELECT * FROM production_batch WHERE batch_id = ?')
      .bind(id)
      .first()
    if (!batch) return c.json({ error: 'Batch not found' }, 404)

    const inspections = await c.env.DB
      .prepare('SELECT * FROM inspection_record WHERE batch_id = ? ORDER BY inspection_date DESC')
      .bind(batch.id)
      .all()
    return c.json({ ...batch, inspections: inspections.results })
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

// ============================================
// INSPECTION ENDPOINTS
// ============================================
app.get('/api/v1/inspections', async (c) => {
  const batchId = c.req.query('batch_id')
  try {
    let query = 'SELECT * FROM inspection_record'
    const params = []
    if (batchId) {
      query += ' WHERE batch_id = ?'
      params.push(batchId)
    }
    query += ' ORDER BY inspection_date DESC LIMIT 100'
    const records = await c.env.DB.prepare(query).bind(...params).all()
    return c.json(records)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/inspections', async (c) => {
  const payload = requireRole(c, 'admin', 'manager', 'qa')
  try {
    const body = await c.req.json()
    const { batch_id, process_id, parameter_id, result_value, lower_limit, upper_limit, unit, notes } = body

    const inspectionStatus =
      result_value >= lower_limit && result_value <= upper_limit ? 'Pass' : 'Fail'

    const result = await c.env.DB
      .prepare(
        `INSERT INTO inspection_record
         (batch_id, process_id, parameter_id, result_value, lower_limit, upper_limit, unit, status, inspector_id, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        batch_id,
        process_id,
        parameter_id,
        result_value,
        lower_limit,
        upper_limit,
        unit ?? null,
        inspectionStatus,
        payload.username,
        notes ?? null
      )
      .run()

    const inspectionId = result.meta?.last_row_id

    // Analytics Engine is optional in some environments.
    if (c.env.ANALYTICS) {
      try {
        c.env.ANALYTICS.writeDataPoint({
          indexes: [String(batch_id)],
          blobs: [inspectionStatus, String(parameter_id)],
          doubles: [Number(result_value)]
        })
      } catch (_) {
        /* non-fatal */
      }
    }

    // CCP deviation detection + alerting.
    const alert = await checkCcpDeviation(c.env, {
      parameter_id,
      batch_id,
      inspection_id: inspectionId,
      result_value
    })

    return c.json({ ...result, status: inspectionStatus, alert }, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// CCP MONITORING ENDPOINTS
// ============================================
app.get('/api/v1/ccp/master', async (c) => {
  try {
    const cached = await c.env.CACHE?.get('ccp:master')
    if (cached) return c.json(JSON.parse(cached))

    const ccps = await c.env.DB
      .prepare(
        `SELECT c.*, pm.parameter_name FROM ccp_master c
         JOIN parameter_master pm ON c.parameter_id = pm.id
         ORDER BY c.ccp_number`
      )
      .all()

    if (c.env.CACHE) await c.env.CACHE.put('ccp:master', JSON.stringify(ccps), { expirationTtl: 300 })
    return c.json(ccps)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.get('/api/v1/ccp/deviations', async (c) => {
  try {
    const deviations = await c.env.DB
      .prepare(
        `SELECT c.ccp_number, c.critical_control_point, ir.result_value,
                c.lower_limit, c.upper_limit, ir.inspection_date,
                CASE
                  WHEN ir.result_value < c.lower_limit THEN 'Below Minimum'
                  WHEN ir.result_value > c.upper_limit THEN 'Above Maximum'
                  ELSE 'Within Limits'
                END as deviation_type
         FROM ccp_master c
         JOIN inspection_record ir ON c.parameter_id = ir.parameter_id
         WHERE ir.result_value NOT BETWEEN c.lower_limit AND c.upper_limit
         ORDER BY ir.inspection_date DESC LIMIT 50`
      )
      .all()
    return c.json(deviations)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

// ============================================
// CCP ALERTS (deviation tracking + notification)
// ============================================

// Detect whether an inspection value breaches a CCP limit. If so, record an
// alert and fire an optional webhook notification (Slack/Discord/LINE/Telegram).
async function checkCcpDeviation(env, { parameter_id, batch_id, inspection_id, result_value }) {
  const ccp = await env.DB
    .prepare(
      `SELECT c.*, pm.parameter_name FROM ccp_master c
       JOIN parameter_master pm ON c.parameter_id = pm.id
       WHERE c.parameter_id = ?`
    )
    .bind(parameter_id)
    .first()

  if (!ccp) return null

  const value = Number(result_value)
  if (value >= ccp.lower_limit && value <= ccp.upper_limit) return null

  const deviationType = value < ccp.lower_limit ? 'Below Minimum' : 'Above Maximum'
  const message =
    `🚨 CCP DEVIATION — CCP#${ccp.ccp_number} ${ccp.critical_control_point}: ` +
    `${ccp.parameter_name} = ${value} (limits ${ccp.lower_limit}–${ccp.upper_limit}). ` +
    `${deviationType}. Batch ${batch_id}.`

  let notified = 0
  if (env.ALERT_WEBHOOK_URL) {
    notified = (await sendWebhook(env.ALERT_WEBHOOK_URL, message)) ? 1 : 0
  }

  const result = await env.DB
    .prepare(
      `INSERT INTO ccp_alert
       (ccp_number, critical_control_point, parameter_id, batch_id, inspection_id,
        result_value, lower_limit, upper_limit, deviation_type, severity, message, notified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'High', ?, ?)`
    )
    .bind(
      ccp.ccp_number,
      ccp.critical_control_point,
      parameter_id,
      batch_id,
      inspection_id,
      value,
      ccp.lower_limit,
      ccp.upper_limit,
      deviationType,
      message,
      notified
    )
    .run()

  return {
    id: result.meta?.last_row_id,
    deviation_type: deviationType,
    message,
    notified: Boolean(notified)
  }
}

async function sendWebhook(url, text) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // `text` works for Slack; `content` for Discord; `message` for generic.
      body: JSON.stringify({ text, content: text, message: text })
    })
    return res.ok
  } catch (_) {
    return false
  }
}

app.get('/api/v1/alerts', async (c) => {
  const status = c.req.query('status')
  try {
    let query = 'SELECT * FROM ccp_alert'
    const params = []
    if (status) {
      query += ' WHERE status = ?'
      params.push(status)
    }
    query += ' ORDER BY created_at DESC LIMIT 100'
    const alerts = await c.env.DB.prepare(query).bind(...params).all()
    return c.json(alerts)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.put('/api/v1/alerts/:id', async (c) => {
  const payload = requireRole(c, 'admin', 'manager', 'qa')
  const id = c.req.param('id')
  try {
    const { status, corrective_action } = await c.req.json()
    const acknowledgedAt = status === 'Open' ? null : "datetime('now')"
    const result = await c.env.DB
      .prepare(
        `UPDATE ccp_alert
         SET status = ?, corrective_action = ?, acknowledged_by = ?,
             acknowledged_at = ${acknowledgedAt === null ? 'NULL' : "datetime('now')"}
         WHERE id = ?`
      )
      .bind(status, corrective_action || null, payload.username, id)
      .run()
    return c.json(result)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// TRACEABILITY ENDPOINTS
// ============================================
app.get('/api/v1/traceability/:batchId', async (c) => {
  const batchId = c.req.param('batchId')
  try {
    const trace = await c.env.DB
      .prepare('SELECT * FROM v_traceability WHERE batch_id = ?')
      .bind(batchId)
      .all()
    return c.json(trace)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/traceability', async (c) => {
  requireRole(c, 'admin', 'manager', 'qa')
  try {
    const { batch_id, supplier_id, raw_material_id, process_id, finished_goods_id, event_type, details } =
      await c.req.json()
    const result = await c.env.DB
      .prepare(
        `INSERT INTO traceability_log
         (batch_id, supplier_id, raw_material_id, process_id, finished_goods_id, event_type, details)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(batch_id, supplier_id, raw_material_id, process_id, finished_goods_id, event_type, details)
      .run()
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// QUALITY PREDICTION ENDPOINT (AI/ML heuristic)
// ============================================
app.post('/api/v1/ai/predict-quality', async (c) => {
  const { temperature, mixing_time, batch_id } = await c.req.json()
  let riskScore = 0
  const factors = []

  if (temperature < 75) {
    riskScore += 40
    factors.push('Temperature too low - Food safety risk')
  } else if (temperature > 85) {
    riskScore += 25
    factors.push('Temperature too high - Product degradation')
  }

  if (mixing_time < 15) {
    riskScore += 30
    factors.push('Mixing time insufficient')
  } else if (mixing_time > 45) {
    riskScore += 20
    factors.push('Mixing time excessive')
  }

  riskScore = Math.max(0, Math.min(100, riskScore + 50))
  const riskLevel = riskScore >= 70 ? 'High' : riskScore >= 40 ? 'Medium' : 'Low'

  return c.json({
    batch_id,
    riskScore: Math.round(riskScore),
    riskLevel,
    factors,
    recommendation: riskLevel === 'High' ? 'Review parameters immediately' : 'Continue monitoring'
  })
})

// ============================================
// MACHINE MAINTENANCE ENDPOINTS
// ============================================
app.get('/api/v1/machines', async (c) => {
  try {
    const machines = await c.env.DB.prepare('SELECT * FROM machine_master ORDER BY machine_name').all()
    return c.json(machines)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.get('/api/v1/machines/:id/maintenance', async (c) => {
  const machineId = c.req.param('id')
  try {
    const logs = await c.env.DB
      .prepare('SELECT * FROM maintenance_log WHERE machine_id = ? ORDER BY maintenance_date DESC LIMIT 50')
      .bind(machineId)
      .all()
    return c.json(logs)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/machines/:id/maintenance', async (c) => {
  requireRole(c, 'admin', 'manager')
  const machineId = c.req.param('id')
  try {
    const { maintenance_type, performed_by, next_date, notes } = await c.req.json()
    const result = await c.env.DB
      .prepare(
        `INSERT INTO maintenance_log
         (machine_id, maintenance_type, maintenance_date, performed_by, next_date, status, notes)
         VALUES (?, ?, datetime('now'), ?, ?, 'Completed', ?)`
      )
      .bind(machineId, maintenance_type, performed_by, next_date, notes)
      .run()
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// CLEANING & SANITATION ENDPOINTS
// ============================================
app.get('/api/v1/cleaning-schedule', async (c) => {
  try {
    const schedule = await c.env.DB
      .prepare(
        `SELECT cs.*, mm.machine_name FROM cleaning_schedule cs
         JOIN machine_master mm ON cs.machine_id = mm.id
         ORDER BY cs.next_scheduled`
      )
      .all()
    return c.json(schedule)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/cleaning-schedule/:id/complete', async (c) => {
  requireRole(c, 'admin', 'manager', 'qa')
  const scheduleId = c.req.param('id')
  try {
    const { cleaned_by, cleaning_agent, verification_result } = await c.req.json()
    await c.env.DB
      .prepare(
        `INSERT INTO sanitation_record
         (cleaning_schedule_id, cleaned_date, cleaned_by, cleaning_agent, verification_result)
         VALUES (?, datetime('now'), ?, ?, ?)`
      )
      .bind(scheduleId, cleaned_by, cleaning_agent, verification_result)
      .run()

    const result = await c.env.DB
      .prepare(
        `UPDATE cleaning_schedule
         SET last_cleaned = datetime('now'), status = 'Completed',
             next_scheduled = datetime('now', '+1 day')
         WHERE id = ?`
      )
      .bind(scheduleId)
      .run()
    return c.json(result)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// COMPLAINT MANAGEMENT ENDPOINTS
// ============================================
app.get('/api/v1/complaints', async (c) => {
  try {
    const complaints = await c.env.DB
      .prepare('SELECT * FROM complaint_log ORDER BY complaint_date DESC LIMIT 100')
      .all()
    return c.json(complaints)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/complaints', async (c) => {
  requireRole(c, 'admin', 'manager', 'qa')
  try {
    const { complaint_id, batch_id, complaint_type, description, severity, reported_by } = await c.req.json()
    const result = await c.env.DB
      .prepare(
        `INSERT INTO complaint_log
         (complaint_id, batch_id, complaint_date, complaint_type, description, severity, reported_by, status)
         VALUES (?, ?, datetime('now'), ?, ?, ?, ?, 'Open')`
      )
      .bind(complaint_id, batch_id, complaint_type, description, severity, reported_by)
      .run()
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

app.put('/api/v1/complaints/:id', async (c) => {
  requireRole(c, 'admin', 'manager', 'qa')
  const id = c.req.param('id')
  try {
    const { status, root_cause, corrective_action } = await c.req.json()
    const result = await c.env.DB
      .prepare('UPDATE complaint_log SET status = ?, root_cause = ?, corrective_action = ? WHERE id = ?')
      .bind(status, root_cause, corrective_action, id)
      .run()
    return c.json(result)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// MASTER DATA ENDPOINTS (KV Storage)
// ============================================
app.get('/api/v1/master-data/:type', async (c) => {
  const type = c.req.param('type')
  try {
    const data = await c.env.MASTER_DATA?.get(`master:${type}`)
    if (!data) return c.json({ error: 'Not found' }, 404)
    return c.json(JSON.parse(data))
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.put('/api/v1/master-data/:type', async (c) => {
  requireRole(c, 'admin', 'manager')
  const type = c.req.param('type')
  try {
    const body = await c.req.json()
    await c.env.MASTER_DATA.put(`master:${type}`, JSON.stringify(body), { expirationTtl: 86400 * 30 })
    return c.json({ success: true })
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// ANALYTICS ENDPOINTS
// ============================================
app.get('/api/v1/analytics/summary', async (c) => {
  try {
    const summary = await c.env.DB
      .prepare(
        `SELECT
          COUNT(*) as total_batches,
          SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed,
          SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed,
          (SELECT COUNT(*) FROM inspection_record WHERE status = 'Pass') as passed_inspections,
          (SELECT COUNT(*) FROM inspection_record WHERE status = 'Fail') as failed_inspections,
          (SELECT COUNT(*) FROM complaint_log WHERE status = 'Open') as open_complaints,
          (SELECT COUNT(*) FROM ccp_alert WHERE status = 'Open') as open_alerts
        FROM production_batch`
      )
      .first()
    return c.json(summary)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

// ============================================
// ERROR HANDLING & 404
// ============================================
app.onError((err, c) => {
  console.error(err)
  if (err instanceof HTTPException) return err.getResponse()
  return c.json({ error: 'Internal Server Error', message: err.message }, 500)
})

app.notFound((c) => c.json({ error: 'Not Found' }, 404))

export default app
