import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { jwt } from 'hono/jwt'
import { HTTPException } from 'hono/http-exception'

const app = new Hono()

// Middleware
app.use('*', logger())
app.use('*', cors())

// Type definitions for bindings
interface Env {
  DB: D1Database
  MASTER_DATA: KVNamespace
  SESSION: KVNamespace
  CACHE: KVNamespace
  BUCKET: R2Bucket
  ANALYTICS: AnalyticsEngineDataset
}

// ============================================
// HEALTH & SYSTEM ENDPOINTS
// ============================================

app.get('/health', async (c) => {
  return c.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    environment: c.env.ENVIRONMENT || 'development'
  })
})

app.get('/api/v1/system/status', async (c) => {
  const env = c.env as Env
  
  try {
    // Check database connectivity
    const dbStatus = await env.DB.prepare('SELECT 1').first()
    
    return c.json({
      database: dbStatus ? 'connected' : 'disconnected',
      kv: 'operational',
      storage: 'operational',
      analytics: 'operational',
      timestamp: new Date().toISOString()
    })
  } catch (error) {
    return c.json({
      database: 'error',
      error: error.message
    }, 500)
  }
})

// ============================================
// BATCH MANAGEMENT ENDPOINTS
// ============================================

app.get('/api/v1/batches', async (c) => {
  const env = c.env as Env
  
  try {
    const batches = await env.DB
      .prepare(`
        SELECT 
          id, batch_id, quantity, unit, status, 
          batch_date, created_at
        FROM production_batch
        ORDER BY created_at DESC
        LIMIT 100
      `)
      .all()
    
    return c.json(batches)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/batches', async (c) => {
  const env = c.env as Env
  const body = await c.req.json()
  
  try {
    const { batch_id, raw_material_id, process_id, quantity, unit } = body
    
    const result = await env.DB
      .prepare(`
        INSERT INTO production_batch 
        (batch_id, raw_material_id, process_id, batch_date, quantity, unit, status)
        VALUES (?, ?, ?, datetime('now'), ?, ?, 'Pending')
      `)
      .bind(batch_id, raw_material_id, process_id, quantity, unit)
      .run()
    
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

app.get('/api/v1/batches/:id', async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')
  
  try {
    const batch = await env.DB
      .prepare('SELECT * FROM production_batch WHERE batch_id = ?')
      .bind(id)
      .first()
    
    if (!batch) return c.json({ error: 'Batch not found' }, 404)
    
    // Get inspection records for this batch
    const inspections = await env.DB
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
  const env = c.env as Env
  const batchId = c.req.query('batch_id')
  
  try {
    let query = 'SELECT * FROM inspection_record'
    const params = []
    
    if (batchId) {
      query += ' WHERE batch_id = ?'
      params.push(batchId)
    }
    
    query += ' ORDER BY inspection_date DESC LIMIT 100'
    
    const records = await env.DB
      .prepare(query)
      .bind(...params)
      .all()
    
    return c.json(records)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/inspections', async (c) => {
  const env = c.env as Env
  const body = await c.req.json()
  
  try {
    const { batch_id, process_id, parameter_id, result_value, lower_limit, upper_limit, unit, status, notes } = body
    
    // Determine pass/fail status
    const inspectionStatus = (result_value >= lower_limit && result_value <= upper_limit) ? 'Pass' : 'Fail'
    
    const result = await env.DB
      .prepare(`
        INSERT INTO inspection_record 
        (batch_id, process_id, parameter_id, result_value, lower_limit, upper_limit, unit, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(batch_id, process_id, parameter_id, result_value, lower_limit, upper_limit, unit, inspectionStatus, notes)
      .run()
    
    // Send to Analytics Engine
    await c.env.ANALYTICS.writeDataPoint({
      indexes: [batch_id, parameter_id],
      blobs: [inspectionStatus],
      doubles: [result_value]
    })
    
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// CCP MONITORING ENDPOINTS
// ============================================

app.get('/api/v1/ccp/master', async (c) => {
  const env = c.env as Env
  
  try {
    // Try to get from cache first
    const cached = await env.CACHE.get('ccp:master')
    if (cached) return c.json(JSON.parse(cached))
    
    const ccps = await env.DB
      .prepare(`
        SELECT c.*, pm.parameter_name, pm.unit
        FROM ccp_master c
        JOIN parameter_master pm ON c.parameter_id = pm.id
        ORDER BY c.ccp_number
      `)
      .all()
    
    // Cache for 5 minutes
    await env.CACHE.put('ccp:master', JSON.stringify(ccps), { expirationTtl: 300 })
    
    return c.json(ccps)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.get('/api/v1/ccp/deviations', async (c) => {
  const env = c.env as Env
  
  try {
    const deviations = await env.DB
      .prepare(`
        SELECT 
          c.ccp_number, c.critical_control_point,
          ir.result_value, c.lower_limit, c.upper_limit,
          ir.inspection_date,
          CASE 
            WHEN ir.result_value < c.lower_limit THEN 'Below Minimum'
            WHEN ir.result_value > c.upper_limit THEN 'Above Maximum'
            ELSE 'Within Limits'
          END as deviation_type
        FROM ccp_master c
        JOIN inspection_record ir ON c.parameter_id = ir.parameter_id
        WHERE ir.result_value NOT BETWEEN c.lower_limit AND c.upper_limit
        ORDER BY ir.inspection_date DESC
        LIMIT 50
      `)
      .all()
    
    return c.json(deviations)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

// ============================================
// TRACEABILITY ENDPOINTS
// ============================================

app.get('/api/v1/traceability/:batchId', async (c) => {
  const env = c.env as Env
  const batchId = c.req.param('batchId')
  
  try {
    const trace = await env.DB
      .prepare(`
        SELECT * FROM v_traceability WHERE batch_id = ?
      `)
      .bind(batchId)
      .all()
    
    return c.json(trace)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/traceability', async (c) => {
  const env = c.env as Env
  const body = await c.req.json()
  
  try {
    const { batch_id, supplier_id, raw_material_id, process_id, finished_goods_id, event_type, details } = body
    
    const result = await env.DB
      .prepare(`
        INSERT INTO traceability_log 
        (batch_id, supplier_id, raw_material_id, process_id, finished_goods_id, event_type, details)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(batch_id, supplier_id, raw_material_id, process_id, finished_goods_id, event_type, details)
      .run()
    
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// QUALITY PREDICTION ENDPOINT (AI/ML)
// ============================================

app.post('/api/v1/ai/predict-quality', async (c) => {
  const body = await c.req.json()
  const { temperature, mixing_time, batch_id } = body
  
  // Simple ML model for quality prediction
  let riskScore = 0
  const factors = []
  
  // Temperature check (75-85°C is safe for cooking)
  if (temperature < 75) {
    riskScore += 40
    factors.push('Temperature too low - Food safety risk')
  } else if (temperature > 85) {
    riskScore += 25
    factors.push('Temperature too high - Product degradation')
  }
  
  // Mixing time check (20-40 minutes is ideal)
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
  const env = c.env as Env
  
  try {
    const machines = await env.DB
      .prepare('SELECT * FROM machine_master ORDER BY machine_name')
      .all()
    
    return c.json(machines)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.get('/api/v1/machines/:id/maintenance', async (c) => {
  const env = c.env as Env
  const machineId = c.req.param('id')
  
  try {
    const logs = await env.DB
      .prepare('SELECT * FROM maintenance_log WHERE machine_id = ? ORDER BY maintenance_date DESC LIMIT 50')
      .bind(machineId)
      .all()
    
    return c.json(logs)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/machines/:id/maintenance', async (c) => {
  const env = c.env as Env
  const machineId = c.req.param('id')
  const body = await c.req.json()
  
  try {
    const { maintenance_type, performed_by, next_date, notes } = body
    
    const result = await env.DB
      .prepare(`
        INSERT INTO maintenance_log 
        (machine_id, maintenance_type, maintenance_date, performed_by, next_date, status, notes)
        VALUES (?, ?, datetime('now'), ?, ?, 'Completed', ?)
      `)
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
  const env = c.env as Env
  
  try {
    const schedule = await env.DB
      .prepare(`
        SELECT cs.*, mm.machine_name
        FROM cleaning_schedule cs
        JOIN machine_master mm ON cs.machine_id = mm.id
        ORDER BY cs.next_scheduled
      `)
      .all()
    
    return c.json(schedule)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/cleaning-schedule/:id/complete', async (c) => {
  const env = c.env as Env
  const scheduleId = c.req.param('id')
  const body = await c.req.json()
  
  try {
    const { cleaned_by, cleaning_agent, verification_result } = body
    
    // Record sanitation
    await env.DB
      .prepare(`
        INSERT INTO sanitation_record 
        (cleaning_schedule_id, cleaned_date, cleaned_by, cleaning_agent, verification_result)
        VALUES (?, datetime('now'), ?, ?, ?)
      `)
      .bind(scheduleId, cleaned_by, cleaning_agent, verification_result)
      .run()
    
    // Update cleaning schedule
    const result = await env.DB
      .prepare(`
        UPDATE cleaning_schedule 
        SET last_cleaned = datetime('now'), 
            status = 'Completed',
            next_scheduled = datetime('now', '+1 day')
        WHERE id = ?
      `)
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
  const env = c.env as Env
  
  try {
    const complaints = await env.DB
      .prepare('SELECT * FROM complaint_log ORDER BY complaint_date DESC LIMIT 100')
      .all()
    
    return c.json(complaints)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.post('/api/v1/complaints', async (c) => {
  const env = c.env as Env
  const body = await c.req.json()
  
  try {
    const { complaint_id, batch_id, complaint_type, description, severity, reported_by } = body
    
    const result = await env.DB
      .prepare(`
        INSERT INTO complaint_log 
        (complaint_id, batch_id, complaint_date, complaint_type, description, severity, reported_by, status)
        VALUES (?, ?, datetime('now'), ?, ?, ?, ?, 'Open')
      `)
      .bind(complaint_id, batch_id, complaint_type, description, severity, reported_by)
      .run()
    
    return c.json(result, 201)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

app.put('/api/v1/complaints/:id', async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')
  const body = await c.req.json()
  
  try {
    const { status, root_cause, corrective_action } = body
    
    const result = await env.DB
      .prepare(`
        UPDATE complaint_log 
        SET status = ?, root_cause = ?, corrective_action = ?
        WHERE id = ?
      `)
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
  const env = c.env as Env
  const type = c.req.param('type')
  
  try {
    const data = await env.MASTER_DATA.get(`master:${type}`)
    
    if (!data) {
      return c.json({ error: 'Not found' }, 404)
    }
    
    return c.json(JSON.parse(data))
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

app.put('/api/v1/master-data/:type', async (c) => {
  const env = c.env as Env
  const type = c.req.param('type')
  const body = await c.req.json()
  
  try {
    await env.MASTER_DATA.put(
      `master:${type}`,
      JSON.stringify(body),
      { expirationTtl: 86400 * 30 } // 30 days
    )
    
    return c.json({ success: true })
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// ANALYTICS ENDPOINTS
// ============================================

app.get('/api/v1/analytics/summary', async (c) => {
  const env = c.env as Env
  
  try {
    const summary = await env.DB
      .prepare(`
        SELECT 
          COUNT(*) as total_batches,
          SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed,
          SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed,
          (SELECT COUNT(*) FROM inspection_record WHERE status = 'Pass') as passed_inspections,
          (SELECT COUNT(*) FROM inspection_record WHERE status = 'Fail') as failed_inspections,
          (SELECT COUNT(*) FROM complaint_log WHERE status = 'Open') as open_complaints
        FROM production_batch
      `)
      .first()
    
    return c.json(summary)
  } catch (error) {
    return c.json({ error: error.message }, 500)
  }
})

// ============================================
// ERROR HANDLING
// ============================================

app.onError((err, c) => {
  console.error(err)
  
  if (err instanceof HTTPException) {
    return err.getResponse()
  }
  
  return c.json({
    error: 'Internal Server Error',
    message: err.message
  }, 500)
})

// ============================================
// NOT FOUND
// ============================================

app.notFound((c) => {
  return c.json({ error: 'Not Found' }, 404)
})

export default app
