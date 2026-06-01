import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { HTTPException } from 'hono/http-exception'

const app = new Hono()

// Middleware
app.use('*', logger())
app.use('*', cors())

// Type definitions for bindings.
// NOTE: these names match the bindings configured on the deployed
// `smart-qa-api` Worker. A single KV namespace (KV_SESSIONS) backs
// sessions, caching and master data, separated by key prefixes.
interface Env {
  DB: D1Database
  KV_SESSIONS: KVNamespace
  R2_DOCS: R2Bucket
  R2_PHOTOS: R2Bucket
  ANALYTICS?: AnalyticsEngineDataset
  ENVIRONMENT?: string
}

const API_VERSION = '1.1.0'

// ============================================
// SMALL HELPERS
// ============================================

// Wrap a handler so DB / runtime errors return a consistent JSON shape.
const handle = (fn, status = 500) => async (c) => {
  try {
    return await fn(c)
  } catch (error) {
    return c.json({ error: error.message }, status)
  }
}

// Basic numeric statistics used by the analytics / AI endpoints.
function stats(values) {
  const n = values.length
  if (n === 0) return { n: 0, mean: 0, stdev: 0, min: 0, max: 0 }
  const mean = values.reduce((a, b) => a + b, 0) / n
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n
  return {
    n,
    mean,
    stdev: Math.sqrt(variance),
    min: Math.min(...values),
    max: Math.max(...values)
  }
}

// ============================================
// API ENDPOINT REGISTRY
// Single source of truth -> drives the landing
// page, the JSON index and the OpenAPI spec.
// ============================================

const ENDPOINTS = [
  // System
  { group: 'System', method: 'GET', path: '/health', summary: 'Service health check' },
  { group: 'System', method: 'GET', path: '/api/v1/system/status', summary: 'Backing services status' },
  { group: 'System', method: 'GET', path: '/api', summary: 'JSON API index' },
  { group: 'System', method: 'GET', path: '/openapi.json', summary: 'OpenAPI 3.0 specification' },
  { group: 'System', method: 'GET', path: '/docs', summary: 'Swagger UI documentation' },

  // Batches
  { group: 'Batches', method: 'GET', path: '/api/v1/batches', summary: 'List production batches' },
  { group: 'Batches', method: 'POST', path: '/api/v1/batches', summary: 'Create a production batch' },
  { group: 'Batches', method: 'GET', path: '/api/v1/batches/:id', summary: 'Get a batch with its inspections' },

  // Inspections
  { group: 'Inspections', method: 'GET', path: '/api/v1/inspections', summary: 'List inspection records (filter by batch_id)' },
  { group: 'Inspections', method: 'POST', path: '/api/v1/inspections', summary: 'Record an inspection (auto pass/fail)' },

  // CCP
  { group: 'CCP', method: 'GET', path: '/api/v1/ccp/master', summary: 'List critical control points' },
  { group: 'CCP', method: 'GET', path: '/api/v1/ccp/deviations', summary: 'List CCP deviations' },

  // Traceability
  { group: 'Traceability', method: 'GET', path: '/api/v1/traceability/:batchId', summary: 'Trace a batch end to end' },
  { group: 'Traceability', method: 'POST', path: '/api/v1/traceability', summary: 'Append a traceability event' },

  // Suppliers
  { group: 'Suppliers', method: 'GET', path: '/api/v1/suppliers', summary: 'List suppliers' },
  { group: 'Suppliers', method: 'POST', path: '/api/v1/suppliers', summary: 'Create a supplier' },
  { group: 'Suppliers', method: 'GET', path: '/api/v1/suppliers/:id', summary: 'Get a supplier with raw materials' },
  { group: 'Suppliers', method: 'PUT', path: '/api/v1/suppliers/:id', summary: 'Update a supplier' },

  // Raw materials
  { group: 'Raw Materials', method: 'GET', path: '/api/v1/raw-materials', summary: 'List raw materials' },
  { group: 'Raw Materials', method: 'POST', path: '/api/v1/raw-materials', summary: 'Create a raw material' },

  // Finished goods
  { group: 'Finished Goods', method: 'GET', path: '/api/v1/products', summary: 'List finished goods' },
  { group: 'Finished Goods', method: 'POST', path: '/api/v1/products', summary: 'Create a finished good' },
  { group: 'Finished Goods', method: 'GET', path: '/api/v1/products/:id/allergens', summary: 'Allergen matrix for a product' },
  { group: 'Finished Goods', method: 'POST', path: '/api/v1/products/:id/allergens', summary: 'Set a product allergen entry' },

  // Allergens
  { group: 'Allergens', method: 'GET', path: '/api/v1/allergens', summary: 'List allergens' },
  { group: 'Allergens', method: 'POST', path: '/api/v1/allergens', summary: 'Create an allergen' },

  // Processes & parameters
  { group: 'Processes', method: 'GET', path: '/api/v1/processes', summary: 'List processes' },
  { group: 'Processes', method: 'GET', path: '/api/v1/parameters', summary: 'List parameters (filter by process_id)' },

  // Tools & calibration
  { group: 'Tools', method: 'GET', path: '/api/v1/tools', summary: 'List equipment / tools' },
  { group: 'Tools', method: 'GET', path: '/api/v1/tools/calibration-due', summary: 'Tools with calibration due' },
  { group: 'Tools', method: 'POST', path: '/api/v1/tools/:id/calibrate', summary: 'Record a calibration' },

  // Machines & maintenance
  { group: 'Machines', method: 'GET', path: '/api/v1/machines', summary: 'List machines' },
  { group: 'Machines', method: 'GET', path: '/api/v1/machines/:id/maintenance', summary: 'Maintenance log for a machine' },
  { group: 'Machines', method: 'POST', path: '/api/v1/machines/:id/maintenance', summary: 'Record maintenance' },

  // Cleaning
  { group: 'Cleaning', method: 'GET', path: '/api/v1/cleaning-schedule', summary: 'List cleaning schedule' },
  { group: 'Cleaning', method: 'POST', path: '/api/v1/cleaning-schedule/:id/complete', summary: 'Complete a cleaning task' },

  // Complaints
  { group: 'Complaints', method: 'GET', path: '/api/v1/complaints', summary: 'List complaints' },
  { group: 'Complaints', method: 'POST', path: '/api/v1/complaints', summary: 'File a complaint' },
  { group: 'Complaints', method: 'PUT', path: '/api/v1/complaints/:id', summary: 'Update / resolve a complaint' },

  // Audits
  { group: 'Audits', method: 'GET', path: '/api/v1/audits', summary: 'List audits' },
  { group: 'Audits', method: 'POST', path: '/api/v1/audits', summary: 'Create an audit' },
  { group: 'Audits', method: 'GET', path: '/api/v1/audits/:id/findings', summary: 'List findings for an audit' },
  { group: 'Audits', method: 'POST', path: '/api/v1/audits/:id/findings', summary: 'Add a finding to an audit' },

  // Master data (KV)
  { group: 'Master Data', method: 'GET', path: '/api/v1/master-data/:type', summary: 'Read cached master data' },
  { group: 'Master Data', method: 'PUT', path: '/api/v1/master-data/:type', summary: 'Write cached master data' },

  // Storage (R2)
  { group: 'Storage', method: 'GET', path: '/api/v1/documents', summary: 'List stored documents' },
  { group: 'Storage', method: 'POST', path: '/api/v1/documents', summary: 'Upload a document (multipart field: file)' },
  { group: 'Storage', method: 'GET', path: '/api/v1/documents/:key', summary: 'Download a document by key' },
  { group: 'Storage', method: 'POST', path: '/api/v1/photos', summary: 'Upload a photo (multipart field: file)' },
  { group: 'Storage', method: 'GET', path: '/api/v1/photos/:key', summary: 'Fetch a photo by key' },

  // Analytics & AI
  { group: 'Analytics & AI', method: 'GET', path: '/api/v1/analytics/summary', summary: 'High level counts' },
  { group: 'Analytics & AI', method: 'GET', path: '/api/v1/analytics/dashboard', summary: 'Full KPI dashboard' },
  { group: 'Analytics & AI', method: 'GET', path: '/api/v1/analytics/trends', summary: 'Inspection pass-rate trend' },
  { group: 'Analytics & AI', method: 'POST', path: '/api/v1/ai/predict-quality', summary: 'Predict batch quality risk' },
  { group: 'Analytics & AI', method: 'GET', path: '/api/v1/ai/anomaly/:parameterId', summary: 'Statistical anomaly detection' },
  { group: 'Analytics & AI', method: 'GET', path: '/api/v1/ai/supplier-risk', summary: 'Supplier risk scoring' }
]

// ============================================
// LANDING PAGE & DOCUMENTATION
// ============================================

app.get('/', (c) => {
  const groups = {}
  for (const e of ENDPOINTS) (groups[e.group] ??= []).push(e)

  const methodColor = {
    GET: '#16a34a', POST: '#2563eb', PUT: '#d97706', DELETE: '#dc2626'
  }

  const sections = Object.entries(groups).map(([group, items]) => {
    const rows = items.map((e) => `
      <li>
        <span class="m" style="background:${methodColor[e.method] || '#64748b'}">${e.method}</span>
        <code>${e.path}</code>
        <span class="d">${e.summary}</span>
      </li>`).join('')
    return `<section><h2>${group}</h2><ul>${rows}</ul></section>`
  }).join('')

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Smart QA API · Smart Food Factory Platform</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
         background:#0f172a; color:#e2e8f0; line-height:1.5; }
  header { padding:48px 24px; background:linear-gradient(135deg,#1e3a8a,#0e7490); }
  header .wrap { max-width:960px; margin:0 auto; }
  h1 { margin:0 0 8px; font-size:30px; }
  .sub { opacity:.85; max-width:640px; }
  .badges { margin-top:16px; display:flex; gap:8px; flex-wrap:wrap; }
  .badge { background:rgba(255,255,255,.15); padding:4px 10px; border-radius:999px; font-size:13px; }
  main { max-width:960px; margin:0 auto; padding:24px; }
  .links { display:flex; gap:12px; flex-wrap:wrap; margin-bottom:24px; }
  .links a { background:#1e293b; color:#93c5fd; text-decoration:none; padding:8px 14px;
             border-radius:8px; font-size:14px; border:1px solid #334155; }
  .links a:hover { background:#334155; }
  section { margin-bottom:28px; }
  h2 { font-size:18px; border-bottom:1px solid #334155; padding-bottom:6px; }
  ul { list-style:none; padding:0; margin:0; }
  li { display:flex; align-items:center; gap:12px; padding:7px 0; border-bottom:1px solid #1e293b; flex-wrap:wrap; }
  .m { color:#fff; font-size:11px; font-weight:700; padding:2px 8px; border-radius:5px; min-width:48px; text-align:center; }
  code { color:#e2e8f0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:14px; }
  .d { color:#94a3b8; font-size:13px; }
  footer { text-align:center; padding:32px; color:#64748b; font-size:13px; }
</style>
</head>
<body>
  <header><div class="wrap">
    <h1>🏭 Smart QA API</h1>
    <p class="sub">AI-driven quality, traceability &amp; HACCP/GHP monitoring for food manufacturing — running on Cloudflare Workers.</p>
    <div class="badges">
      <span class="badge">v${API_VERSION}</span>
      <span class="badge">Hono · D1 · KV · R2</span>
      <span class="badge">${ENDPOINTS.length} endpoints</span>
    </div>
  </div></header>
  <main>
    <div class="links">
      <a href="/docs">📘 Swagger UI</a>
      <a href="/openapi.json">📄 OpenAPI spec</a>
      <a href="/api">🔌 JSON index</a>
      <a href="/health">💚 Health</a>
    </div>
    ${sections}
  </main>
  <footer>Smart Food Factory Platform · HACCP &amp; GHP compliant</footer>
</body>
</html>`

  return c.html(html)
})

app.get('/api', (c) => {
  return c.json({
    name: 'Smart QA API',
    description: 'AI-driven quality, traceability & HACCP/GHP monitoring for food manufacturing',
    version: API_VERSION,
    documentation: { swagger: '/docs', openapi: '/openapi.json' },
    endpoints: ENDPOINTS
  })
})

// Build a minimal but valid OpenAPI 3.0 document from the registry.
app.get('/openapi.json', (c) => {
  const paths = {}
  for (const e of ENDPOINTS) {
    const openapiPath = e.path.replace(/:([A-Za-z0-9_]+)/g, '{$1}')
    const params = [...openapiPath.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => ({
      name: m[1],
      in: 'path',
      required: true,
      schema: { type: 'string' }
    }))
    paths[openapiPath] ??= {}
    paths[openapiPath][e.method.toLowerCase()] = {
      tags: [e.group],
      summary: e.summary,
      ...(params.length ? { parameters: params } : {}),
      responses: { '200': { description: 'Successful response' } }
    }
  }

  return c.json({
    openapi: '3.0.3',
    info: {
      title: 'Smart QA API',
      description: 'AI-driven quality, traceability & HACCP/GHP monitoring for food manufacturing.',
      version: API_VERSION
    },
    servers: [{ url: '/' }],
    paths
  })
})

app.get('/docs', (c) => {
  return c.html(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Smart QA API · Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({ url: '/openapi.json', dom_id: '#swagger-ui' })
  </script>
</body>
</html>`)
})

// ============================================
// HEALTH & SYSTEM ENDPOINTS
// ============================================

app.get('/health', async (c) => {
  return c.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: API_VERSION,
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
    const { batch_id, process_id, parameter_id, result_value, lower_limit, upper_limit, unit, notes } = body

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
    if (c.env.ANALYTICS) {
      await c.env.ANALYTICS.writeDataPoint({
        indexes: [String(batch_id)],
        blobs: [inspectionStatus, String(parameter_id)],
        doubles: [result_value]
      })
    }

    return c.json({ ...result, computed_status: inspectionStatus }, 201)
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
    // Try to get from cache first (KV_SESSIONS, 'ccp:' prefix)
    const cached = await env.KV_SESSIONS.get('ccp:master')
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
    await env.KV_SESSIONS.put('ccp:master', JSON.stringify(ccps), { expirationTtl: 300 })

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
// SUPPLIER ENDPOINTS
// ============================================

app.get('/api/v1/suppliers', handle(async (c) => {
  const env = c.env as Env
  const status = c.req.query('approval_status')

  let query = 'SELECT * FROM supplier_master'
  const params = []
  if (status) {
    query += ' WHERE approval_status = ?'
    params.push(status)
  }
  query += ' ORDER BY supplier_name LIMIT 200'

  const suppliers = await env.DB.prepare(query).bind(...params).all()
  return c.json(suppliers)
}))

app.post('/api/v1/suppliers', handle(async (c) => {
  const env = c.env as Env
  const { supplier_id, supplier_name, location, contact_person, email, phone, approval_status, certification_status } = await c.req.json()

  const result = await env.DB
    .prepare(`
      INSERT INTO supplier_master
      (supplier_id, supplier_name, location, contact_person, email, phone, approval_status, certification_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(supplier_id, supplier_name, location, contact_person, email, phone, approval_status || 'Conditional', certification_status)
    .run()

  return c.json(result, 201)
}, 400))

app.get('/api/v1/suppliers/:id', handle(async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')

  const supplier = await env.DB
    .prepare('SELECT * FROM supplier_master WHERE supplier_id = ? OR id = ?')
    .bind(id, id)
    .first()

  if (!supplier) return c.json({ error: 'Supplier not found' }, 404)

  const materials = await env.DB
    .prepare('SELECT * FROM raw_material_master WHERE supplier_id = ? ORDER BY material_name')
    .bind(supplier.id)
    .all()

  return c.json({ ...supplier, raw_materials: materials.results })
}))

app.put('/api/v1/suppliers/:id', handle(async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')
  const { supplier_name, location, contact_person, email, phone, approval_status, certification_status, last_audit_date } = await c.req.json()

  const result = await env.DB
    .prepare(`
      UPDATE supplier_master
      SET supplier_name = COALESCE(?, supplier_name),
          location = COALESCE(?, location),
          contact_person = COALESCE(?, contact_person),
          email = COALESCE(?, email),
          phone = COALESCE(?, phone),
          approval_status = COALESCE(?, approval_status),
          certification_status = COALESCE(?, certification_status),
          last_audit_date = COALESCE(?, last_audit_date),
          updated_at = datetime('now')
      WHERE supplier_id = ? OR id = ?
    `)
    .bind(supplier_name, location, contact_person, email, phone, approval_status, certification_status, last_audit_date, id, id)
    .run()

  return c.json(result)
}, 400))

// ============================================
// RAW MATERIAL ENDPOINTS
// ============================================

app.get('/api/v1/raw-materials', handle(async (c) => {
  const env = c.env as Env
  const supplierId = c.req.query('supplier_id')

  let query = `
    SELECT rm.*, sm.supplier_name
    FROM raw_material_master rm
    LEFT JOIN supplier_master sm ON rm.supplier_id = sm.id
  `
  const params = []
  if (supplierId) {
    query += ' WHERE rm.supplier_id = ?'
    params.push(supplierId)
  }
  query += ' ORDER BY rm.material_name LIMIT 200'

  const materials = await env.DB.prepare(query).bind(...params).all()
  return c.json(materials)
}))

app.post('/api/v1/raw-materials', handle(async (c) => {
  const env = c.env as Env
  const { material_id, material_name, supplier_id, material_type, unit, specification, shelf_life, storage_condition, hazard_analysis } = await c.req.json()

  const result = await env.DB
    .prepare(`
      INSERT INTO raw_material_master
      (material_id, material_name, supplier_id, material_type, unit, specification, shelf_life, storage_condition, hazard_analysis)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(material_id, material_name, supplier_id, material_type, unit, specification, shelf_life, storage_condition, hazard_analysis)
    .run()

  return c.json(result, 201)
}, 400))

// ============================================
// FINISHED GOODS (PRODUCT) ENDPOINTS
// ============================================

app.get('/api/v1/products', handle(async (c) => {
  const env = c.env as Env
  const products = await env.DB
    .prepare('SELECT * FROM finished_goods_master ORDER BY product_name LIMIT 200')
    .all()
  return c.json(products)
}))

app.post('/api/v1/products', handle(async (c) => {
  const env = c.env as Env
  const { product_id, product_name, sku, shelf_life, storage_temp_min, storage_temp_max, specification } = await c.req.json()

  const result = await env.DB
    .prepare(`
      INSERT INTO finished_goods_master
      (product_id, product_name, sku, shelf_life, storage_temp_min, storage_temp_max, specification)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(product_id, product_name, sku, shelf_life, storage_temp_min, storage_temp_max, specification)
    .run()

  return c.json(result, 201)
}, 400))

app.get('/api/v1/products/:id/allergens', handle(async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')

  const product = await env.DB
    .prepare('SELECT id, product_id, product_name FROM finished_goods_master WHERE product_id = ? OR id = ?')
    .bind(id, id)
    .first()

  if (!product) return c.json({ error: 'Product not found' }, 404)

  const allergens = await env.DB
    .prepare(`
      SELECT am.allergen_id, am.allergen_name, am.severity,
             COALESCE(pa.present, 0) as present,
             COALESCE(pa.may_contain, 0) as may_contain
      FROM allergen_master am
      LEFT JOIN product_allergen pa
        ON pa.allergen_id = am.id AND pa.product_id = ?
      ORDER BY am.severity, am.allergen_name
    `)
    .bind(product.id)
    .all()

  return c.json({ ...product, allergens: allergens.results })
}))

app.post('/api/v1/products/:id/allergens', handle(async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')
  const { allergen_id, present, may_contain } = await c.req.json()

  const product = await env.DB
    .prepare('SELECT id FROM finished_goods_master WHERE product_id = ? OR id = ?')
    .bind(id, id)
    .first()

  if (!product) return c.json({ error: 'Product not found' }, 404)

  const result = await env.DB
    .prepare(`
      INSERT INTO product_allergen (product_id, allergen_id, present, may_contain)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(product_id, allergen_id)
      DO UPDATE SET present = excluded.present, may_contain = excluded.may_contain
    `)
    .bind(product.id, allergen_id, present ? 1 : 0, may_contain ? 1 : 0)
    .run()

  return c.json(result, 201)
}, 400))

// ============================================
// ALLERGEN ENDPOINTS
// ============================================

app.get('/api/v1/allergens', handle(async (c) => {
  const env = c.env as Env
  const allergens = await env.DB
    .prepare('SELECT * FROM allergen_master ORDER BY severity, allergen_name')
    .all()
  return c.json(allergens)
}))

app.post('/api/v1/allergens', handle(async (c) => {
  const env = c.env as Env
  const { allergen_id, allergen_name, severity, description } = await c.req.json()

  const result = await env.DB
    .prepare('INSERT INTO allergen_master (allergen_id, allergen_name, severity, description) VALUES (?, ?, ?, ?)')
    .bind(allergen_id, allergen_name, severity, description)
    .run()

  return c.json(result, 201)
}, 400))

// ============================================
// PROCESS & PARAMETER ENDPOINTS
// ============================================

app.get('/api/v1/processes', handle(async (c) => {
  const env = c.env as Env
  const processes = await env.DB
    .prepare('SELECT * FROM process_master ORDER BY sequence, process_name')
    .all()
  return c.json(processes)
}))

app.get('/api/v1/parameters', handle(async (c) => {
  const env = c.env as Env
  const processId = c.req.query('process_id')

  let query = 'SELECT * FROM parameter_master'
  const params = []
  if (processId) {
    query += ' WHERE process_id = ?'
    params.push(processId)
  }
  query += ' ORDER BY parameter_name'

  const parameters = await env.DB.prepare(query).bind(...params).all()
  return c.json(parameters)
}))

// ============================================
// TOOL & CALIBRATION ENDPOINTS
// ============================================

app.get('/api/v1/tools', handle(async (c) => {
  const env = c.env as Env
  const tools = await env.DB
    .prepare('SELECT * FROM tool_master ORDER BY tool_name')
    .all()
  return c.json(tools)
}))

// Tools whose calibration is overdue or due within the next `days` (default 30).
app.get('/api/v1/tools/calibration-due', handle(async (c) => {
  const env = c.env as Env
  const days = parseInt(c.req.query('days') || '30', 10)

  const tools = await env.DB
    .prepare(`
      SELECT *,
        CASE
          WHEN next_calibration IS NULL THEN 'Unknown'
          WHEN next_calibration < datetime('now') THEN 'Overdue'
          ELSE 'Due Soon'
        END as calibration_status
      FROM tool_master
      WHERE calibration_required = 1
        AND (next_calibration IS NULL OR next_calibration <= datetime('now', '+' || ? || ' days'))
      ORDER BY next_calibration
    `)
    .bind(days)
    .all()

  return c.json(tools)
}))

app.post('/api/v1/tools/:id/calibrate', handle(async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')
  const { next_interval_days } = await c.req.json().catch(() => ({}))
  const interval = next_interval_days || 365

  const result = await env.DB
    .prepare(`
      UPDATE tool_master
      SET last_calibrated = datetime('now'),
          next_calibration = datetime('now', '+' || ? || ' days')
      WHERE tool_id = ? OR id = ?
    `)
    .bind(interval, id, id)
    .run()

  return c.json(result)
}, 400))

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
        SET status = ?, root_cause = ?, corrective_action = ?,
            resolution_date = CASE WHEN ? = 'Resolved' THEN datetime('now') ELSE resolution_date END
        WHERE id = ?
      `)
      .bind(status, root_cause, corrective_action, status, id)
      .run()

    return c.json(result)
  } catch (error) {
    return c.json({ error: error.message }, 400)
  }
})

// ============================================
// AUDIT ENDPOINTS
// ============================================

app.get('/api/v1/audits', handle(async (c) => {
  const env = c.env as Env
  const audits = await env.DB
    .prepare('SELECT * FROM audit_master ORDER BY audit_date DESC LIMIT 100')
    .all()
  return c.json(audits)
}))

app.post('/api/v1/audits', handle(async (c) => {
  const env = c.env as Env
  const { audit_id, audit_date, audit_type, auditor_name, scope, status } = await c.req.json()

  const result = await env.DB
    .prepare(`
      INSERT INTO audit_master (audit_id, audit_date, audit_type, auditor_name, scope, status)
      VALUES (?, COALESCE(?, datetime('now')), ?, ?, ?, ?)
    `)
    .bind(audit_id, audit_date, audit_type, auditor_name, scope, status || 'Planned')
    .run()

  return c.json(result, 201)
}, 400))

app.get('/api/v1/audits/:id/findings', handle(async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')

  const audit = await env.DB
    .prepare('SELECT * FROM audit_master WHERE audit_id = ? OR id = ?')
    .bind(id, id)
    .first()

  if (!audit) return c.json({ error: 'Audit not found' }, 404)

  const findings = await env.DB
    .prepare('SELECT * FROM audit_finding WHERE audit_id = ? ORDER BY severity, created_at DESC')
    .bind(audit.id)
    .all()

  return c.json({ ...audit, findings: findings.results })
}))

app.post('/api/v1/audits/:id/findings', handle(async (c) => {
  const env = c.env as Env
  const id = c.req.param('id')
  const { finding_id, finding_description, severity, corrective_action, target_date } = await c.req.json()

  const audit = await env.DB
    .prepare('SELECT id FROM audit_master WHERE audit_id = ? OR id = ?')
    .bind(id, id)
    .first()

  if (!audit) return c.json({ error: 'Audit not found' }, 404)

  const result = await env.DB
    .prepare(`
      INSERT INTO audit_finding (audit_id, finding_id, finding_description, severity, corrective_action, target_date)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .bind(audit.id, finding_id, finding_description, severity, corrective_action, target_date)
    .run()

  return c.json(result, 201)
}, 400))

// ============================================
// DOCUMENT & PHOTO STORAGE (R2)
// ============================================

// Store a multipart-uploaded file (form field `file`) in an R2 bucket.
async function uploadToBucket(c, bucket, prefix) {
  const form = await c.req.parseBody()
  const file = form['file']
  if (!file || typeof file === 'string') {
    return c.json({ error: 'Expected a multipart form field named "file"' }, 400)
  }

  const safeName = (file.name || 'file').replace(/[^A-Za-z0-9._-]/g, '_')
  const key = `${prefix}/${crypto.randomUUID()}-${safeName}`

  await bucket.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type || 'application/octet-stream' }
  })

  return c.json({ key, name: safeName, size: file.size, content_type: file.type }, 201)
}

// Stream an object back from an R2 bucket with its stored metadata.
async function serveFromBucket(c, bucket, key) {
  const obj = await bucket.get(key)
  if (!obj) return c.json({ error: 'Not found' }, 404)

  const headers = new Headers()
  obj.writeHttpMetadata(headers)
  headers.set('etag', obj.httpEtag)
  return new Response(obj.body, { headers })
}

app.get('/api/v1/documents', handle(async (c) => {
  const env = c.env as Env
  const list = await env.R2_DOCS.list({ limit: 100 })
  return c.json(list.objects.map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded })))
}))

app.post('/api/v1/documents', handle(async (c) => {
  return uploadToBucket(c, (c.env as Env).R2_DOCS, 'docs')
}, 400))

app.get('/api/v1/documents/:key{.+}', handle(async (c) => {
  return serveFromBucket(c, (c.env as Env).R2_DOCS, c.req.param('key'))
}))

app.post('/api/v1/photos', handle(async (c) => {
  return uploadToBucket(c, (c.env as Env).R2_PHOTOS, 'photos')
}, 400))

app.get('/api/v1/photos/:key{.+}', handle(async (c) => {
  return serveFromBucket(c, (c.env as Env).R2_PHOTOS, c.req.param('key'))
}))

// ============================================
// MASTER DATA ENDPOINTS (KV Storage)
// ============================================

app.get('/api/v1/master-data/:type', async (c) => {
  const env = c.env as Env
  const type = c.req.param('type')

  try {
    const data = await env.KV_SESSIONS.get(`master:${type}`)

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
    await env.KV_SESSIONS.put(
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

// Comprehensive KPI dashboard combining several aggregates in one call.
app.get('/api/v1/analytics/dashboard', handle(async (c) => {
  const env = c.env as Env

  const [batches, inspections, complaints, ccp, maintenance] = await env.DB.batch([
    env.DB.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status IN ('Pending','In Progress') THEN 1 ELSE 0 END) as active
      FROM production_batch
    `),
    env.DB.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'Pass' THEN 1 ELSE 0 END) as passed,
        SUM(CASE WHEN status = 'Fail' THEN 1 ELSE 0 END) as failed
      FROM inspection_record
    `),
    env.DB.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'Open' THEN 1 ELSE 0 END) as open,
        SUM(CASE WHEN severity = 'Critical' THEN 1 ELSE 0 END) as critical
      FROM complaint_log
    `),
    env.DB.prepare(`
      SELECT COUNT(*) as deviations
      FROM ccp_master c
      JOIN inspection_record ir ON c.parameter_id = ir.parameter_id
      WHERE ir.result_value NOT BETWEEN c.lower_limit AND c.upper_limit
    `),
    env.DB.prepare(`
      SELECT COUNT(*) as due
      FROM maintenance_log
      WHERE status = 'Scheduled' AND next_date IS NOT NULL AND next_date <= datetime('now', '+7 days')
    `)
  ])

  const ins = inspections.results[0]
  const passRate = ins.total ? Math.round((ins.passed / ins.total) * 1000) / 10 : null

  // A simple composite "factory health" score (0-100).
  let health = 100
  if (passRate !== null) health -= (100 - passRate) * 0.5
  health -= (ccp.results[0].deviations || 0) * 2
  health -= (complaints.results[0].open || 0) * 1.5
  health -= (complaints.results[0].critical || 0) * 5
  health = Math.max(0, Math.min(100, Math.round(health)))

  return c.json({
    generated_at: new Date().toISOString(),
    batches: batches.results[0],
    inspections: { ...ins, pass_rate: passRate },
    complaints: complaints.results[0],
    ccp_deviations: ccp.results[0].deviations,
    maintenance_due: maintenance.results[0].due,
    factory_health_score: health,
    health_level: health >= 80 ? 'Good' : health >= 60 ? 'Fair' : 'At Risk'
  })
}))

// Inspection pass-rate trend grouped by day.
app.get('/api/v1/analytics/trends', handle(async (c) => {
  const env = c.env as Env
  const days = parseInt(c.req.query('days') || '30', 10)

  const trend = await env.DB
    .prepare(`
      SELECT
        date(inspection_date) as day,
        COUNT(*) as total,
        SUM(CASE WHEN status = 'Pass' THEN 1 ELSE 0 END) as passed,
        SUM(CASE WHEN status = 'Fail' THEN 1 ELSE 0 END) as failed,
        ROUND(100.0 * SUM(CASE WHEN status = 'Pass' THEN 1 ELSE 0 END) / COUNT(*), 1) as pass_rate
      FROM inspection_record
      WHERE inspection_date >= datetime('now', '-' || ? || ' days')
      GROUP BY date(inspection_date)
      ORDER BY day
    `)
    .bind(days)
    .all()

  return c.json({ window_days: days, points: trend.results })
}))

// ============================================
// AI / ML ENDPOINTS
// ============================================

// Predict quality risk for a batch. Combines rule-based parameter checks
// with the batch's historical inspection failure rate when available.
app.post('/api/v1/ai/predict-quality', async (c) => {
  const env = c.env as Env
  const body = await c.req.json()
  const { temperature, mixing_time, metal_detection, ph, batch_id } = body

  let riskScore = 0
  const factors = []

  // Temperature check (75-85°C is the cooking CCP safe range)
  if (temperature != null) {
    if (temperature < 75) {
      riskScore += 40
      factors.push('Temperature too low — food safety risk (pathogen survival)')
    } else if (temperature > 85) {
      riskScore += 20
      factors.push('Temperature too high — product degradation')
    }
  }

  // Mixing time check (20-40 minutes is ideal)
  if (mixing_time != null) {
    if (mixing_time < 15) {
      riskScore += 25
      factors.push('Mixing time insufficient — inconsistent product')
    } else if (mixing_time > 45) {
      riskScore += 15
      factors.push('Mixing time excessive')
    }
  }

  // Metal detection (CCP2): any reading above ~2.0mm is a contamination risk
  if (metal_detection != null && metal_detection > 2.0) {
    riskScore += 50
    factors.push('Metal detection above limit — physical contamination')
  }

  // pH check (typical safe range 4.6-7.0 for many products)
  if (ph != null && (ph < 4.6 || ph > 7.0)) {
    riskScore += 20
    factors.push('pH outside expected range')
  }

  // Historical signal: fold in the batch's past inspection failure rate.
  let history = null
  if (batch_id != null) {
    try {
      const h = await env.DB
        .prepare(`
          SELECT COUNT(*) as total,
                 SUM(CASE WHEN status = 'Fail' THEN 1 ELSE 0 END) as failed
          FROM inspection_record
          WHERE batch_id = ?
        `)
        .bind(batch_id)
        .first()

      if (h && h.total > 0) {
        const failRate = h.failed / h.total
        const historyContribution = Math.round(failRate * 30)
        riskScore += historyContribution
        history = { inspections: h.total, failed: h.failed, fail_rate: Math.round(failRate * 100) / 100 }
        if (failRate > 0) {
          factors.push(`Batch has ${h.failed}/${h.total} failed inspections on record`)
        }
      }
    } catch (e) {
      // DB optional — prediction still works on the provided parameters alone.
    }
  }

  riskScore = Math.max(0, Math.min(100, riskScore))
  const riskLevel = riskScore >= 70 ? 'High' : riskScore >= 40 ? 'Medium' : 'Low'

  return c.json({
    batch_id,
    riskScore,
    riskLevel,
    factors: factors.length ? factors : ['All evaluated parameters within expected ranges'],
    history,
    recommendation:
      riskLevel === 'High' ? 'Hold batch and review parameters immediately'
      : riskLevel === 'Medium' ? 'Increase monitoring frequency'
      : 'Continue normal monitoring'
  })
})

// Statistical anomaly detection over a parameter's inspection history (z-score).
app.get('/api/v1/ai/anomaly/:parameterId', handle(async (c) => {
  const env = c.env as Env
  const parameterId = c.req.param('parameterId')
  const threshold = parseFloat(c.req.query('threshold') || '2')

  const records = await env.DB
    .prepare(`
      SELECT id, batch_id, result_value, inspection_date
      FROM inspection_record
      WHERE parameter_id = ?
      ORDER BY inspection_date DESC
      LIMIT 200
    `)
    .bind(parameterId)
    .all()

  const values = records.results.map((r) => Number(r.result_value))
  const s = stats(values)

  if (s.n < 3) {
    return c.json({ parameter_id: parameterId, message: 'Not enough data for anomaly detection', sample_size: s.n })
  }

  const anomalies = records.results
    .map((r) => {
      const z = s.stdev ? (Number(r.result_value) - s.mean) / s.stdev : 0
      return { ...r, z_score: Math.round(z * 100) / 100 }
    })
    .filter((r) => Math.abs(r.z_score) >= threshold)

  return c.json({
    parameter_id: parameterId,
    statistics: {
      mean: Math.round(s.mean * 100) / 100,
      stdev: Math.round(s.stdev * 100) / 100,
      min: s.min,
      max: s.max,
      sample_size: s.n
    },
    threshold,
    anomaly_count: anomalies.length,
    anomalies
  })
}))

// Risk-rank suppliers by linked complaints and failed inspections.
app.get('/api/v1/ai/supplier-risk', handle(async (c) => {
  const env = c.env as Env

  const rows = await env.DB
    .prepare(`
      SELECT
        sm.id, sm.supplier_id, sm.supplier_name, sm.approval_status,
        COUNT(DISTINCT pb.id) as batches,
        SUM(CASE WHEN ir.status = 'Fail' THEN 1 ELSE 0 END) as failed_inspections,
        COUNT(DISTINCT cl.id) as complaints
      FROM supplier_master sm
      LEFT JOIN raw_material_master rm ON rm.supplier_id = sm.id
      LEFT JOIN production_batch pb ON pb.raw_material_id = rm.id
      LEFT JOIN inspection_record ir ON ir.batch_id = pb.id
      LEFT JOIN complaint_log cl ON cl.batch_id = pb.id
      GROUP BY sm.id
      ORDER BY sm.supplier_name
    `)
    .all()

  const scored = rows.results.map((r) => {
    let score = 0
    score += (r.failed_inspections || 0) * 8
    score += (r.complaints || 0) * 12
    if (r.approval_status === 'Conditional') score += 15
    if (r.approval_status === 'Rejected') score += 40
    score = Math.min(100, score)
    return {
      ...r,
      risk_score: score,
      risk_level: score >= 60 ? 'High' : score >= 30 ? 'Medium' : 'Low'
    }
  }).sort((a, b) => b.risk_score - a.risk_score)

  return c.json({ generated_at: new Date().toISOString(), suppliers: scored })
}))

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
