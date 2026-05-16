# 🏭 Smart Factory Platform - Cloudflare Deployment Guide

## Overview

This guide walks you through deploying the **Smart Food Factory Platform** on Cloudflare's global infrastructure using:

- **Cloudflare Workers** - Serverless backend API
- **D1 Database** - SQLite-compatible relational database
- **KV Storage** - Ultra-fast key-value storage for master data
- **R2 Storage** - Object storage for documents
- **Cloudflare Pages** - Frontend deployment
- **Analytics Engine** - Real-time monitoring and insights

---

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                 End Users / Tablets                  │
└────────────────┬────────────────────────────────────┘
                 │
         ┌───────┴────────┐
         ▼                ▼
    ┌─────────┐      ┌──────────┐
    │ Pages   │      │ Workers  │
    │ (React) │      │ (API)    │
    └────┬────┘      └────┬─────┘
         │                │
         └────────┬───────┘
                  ▼
    ┌─────────────────────────┐
    │  Cloudflare Edge (Global)│
    │  ▪ Caching              │
    │  ▪ Security             │
    │  ▪ Rate Limiting        │
    └────────────┬────────────┘
                 │
    ┌────────────┴────────────────────────────┐
    │                                         │
    ▼                 ▼              ▼        ▼
  ┌──────┐      ┌─────────┐    ┌─────┐   ┌──────┐
  │  D1  │      │   KV    │    │ R2  │   │ AE   │
  │   DB │      │ Storage │    │Bucket   │ Logs │
  └──────┘      └─────────┘    └─────┘   └──────┘
```

---

## Prerequisites

### 1. Cloudflare Account
- Sign up at [dash.cloudflare.com](https://dash.cloudflare.com)
- Verify your email
- Create an API Token (Dashboard Settings → API Tokens)

### 2. Tools
```bash
# Install Node.js (v18+)
node --version  # Should be v18 or later

# Install Wrangler CLI (Cloudflare CLI)
npm install -g wrangler
wrangler --version
```

### 3. Project Setup
```bash
# Clone or navigate to project
cd smart-factory-platform

# Copy environment template
cp .env.example .env
```

---

## Step-by-Step Deployment

### Step 1: Configure Cloudflare Credentials

1. **Get your Account ID:**
   ```bash
   wrangler whoami
   ```
   Or find it in Cloudflare Dashboard → Account Home → API → Zone ID

2. **Create API Token:**
   - Go to: https://dash.cloudflare.com/profile/api-tokens
   - Create Token with permissions:
     - ✓ Account.Workers KV Storage
     - ✓ Account.Workers Scripts
     - ✓ Zone.Workers Routes
     - ✓ Account.D1 Databases
     - ✓ Account.R2 Bucket
     - ✓ Account.Pages

3. **Update `.env` file:**
   ```bash
   CLOUDFLARE_ACCOUNT_ID=your_account_id
   CLOUDFLARE_API_TOKEN=your_api_token
   ENVIRONMENT=production
   LOG_LEVEL=info
   ```

### Step 2: Create Infrastructure

```bash
# Make deployment script executable
chmod +x scripts/deploy-cloudflare.sh

# Run automated setup
bash scripts/deploy-cloudflare.sh
```

This script will:
- ✓ Install dependencies
- ✓ Create D1 Database
- ✓ Apply database migrations
- ✓ Create KV Namespaces (3)
- ✓ Create R2 Bucket
- ✓ Build frontend
- ✓ Deploy Worker API
- ✓ Deploy Pages (frontend)

---

## Manual Setup (If Automated Script Fails)

### Create D1 Database

```bash
# Create database
wrangler d1 create smart-factory

# Apply migrations
wrangler d1 execute smart-factory --remote --file=./migrations/0001_init.sql

# Verify tables
wrangler d1 shell smart-factory
# Then: SELECT name FROM sqlite_master WHERE type='table';
```

### Create KV Namespaces

```bash
# Master Data
wrangler kv:namespace create "smart-factory-master-data" --remote

# Sessions
wrangler kv:namespace create "smart-factory-sessions" --remote

# Cache
wrangler kv:namespace create "smart-factory-cache" --remote
```

### Create R2 Bucket

```bash
# Create bucket
wrangler r2 bucket create smart-factory-documents --region=us

# List buckets
wrangler r2 bucket list
```

### Deploy Worker API

```bash
# Test locally
wrangler dev

# Deploy to production
wrangler publish
```

### Deploy Frontend

```bash
# Build React app
npm run build

# Deploy to Pages
wrangler pages publish dist --project-name=smart-factory-platform
```

---

## Configuration

### Update wrangler.toml

```toml
name = "smart-factory-platform"
main = "src/worker.js"
compatibility_date = "2024-01-01"

# Link your D1 database
[[d1_databases]]
binding = "DB"
database_name = "smart-factory"
database_id = "your_database_id"  # Get from: wrangler d1 list

# Link your KV namespaces
[[kv_namespaces]]
binding = "MASTER_DATA"
id = "your_master_data_id"

[[kv_namespaces]]
binding = "SESSION"
id = "your_session_id"

[[kv_namespaces]]
binding = "CACHE"
id = "your_cache_id"

# Link your R2 bucket
[[r2_buckets]]
binding = "BUCKET"
bucket_name = "smart-factory-documents"
```

### Get IDs from Wrangler

```bash
# Get D1 Database ID
wrangler d1 list
# Copy the "id" field

# Get KV Namespace IDs
wrangler kv:namespace list
# Copy the "id" fields for each namespace

# Get R2 Bucket name
wrangler r2 bucket list
```

---

## Environment Variables

### Frontend (.env)

```bash
VITE_API_BASE=https://smart-factory.workers.dev/api/v1
VITE_ENVIRONMENT=production
```

### Worker (in wrangler.toml)

```toml
[env.production.vars]
ENVIRONMENT = "production"
LOG_LEVEL = "info"
API_VERSION = "v1"
```

### Secrets (if needed)

```bash
# Add secrets (for JWT, API keys, etc.)
wrangler secret put JWT_SECRET --remote
wrangler secret put DATABASE_PASSWORD --remote
```

---

## Testing Deployment

### Check Worker Status

```bash
# List deployed workers
wrangler deployments list

# View worker code
wrangler deployments view <deployment-id>

# Check logs
wrangler tail --remote
```

### Test API Endpoints

```bash
# Test health endpoint
curl https://smart-factory.workers.dev/health

# Test database
curl https://smart-factory.workers.dev/api/v1/batches

# Test with authentication
curl -H "Authorization: Bearer YOUR_TOKEN" \
     https://smart-factory.workers.dev/api/v1/system/status
```

### Verify Database

```bash
# Connect to D1 shell
wrangler d1 shell smart-factory --remote

# Run queries
SELECT COUNT(*) FROM production_batch;
SELECT COUNT(*) FROM inspection_record;
```

---

## Database Backup & Restore

### Export Data

```bash
# Backup database
sqlite3 smart-factory.db ".dump" > backup.sql

# Or use D1
wrangler d1 export smart-factory --output=backup.sql
```

### Import Data

```bash
# Restore to new database
sqlite3 smart-factory.db < backup.sql

# Or via D1
wrangler d1 import smart-factory backup.sql
```

---

## Monitoring & Analytics

### View Logs

```bash
# Real-time logs
wrangler tail --remote

# Tail specific worker
wrangler tail --remote --service=smart-factory-platform
```

### Analytics Engine

The worker automatically sends metrics to Analytics Engine:

```javascript
await env.ANALYTICS.writeDataPoint({
  indexes: [batch_id, parameter_id],
  blobs: [inspection_status],
  doubles: [result_value]
})
```

### View Analytics

1. Go to: https://dash.cloudflare.com
2. Select your account
3. Navigate to Analytics → Logs
4. Query your data:

```sql
SELECT 
  indexes[0] as batch_id,
  indexes[1] as parameter_id,
  blobs[0] as status,
  doubles[0] as value,
  timestamp
FROM analytics_dataset
LIMIT 100
```

---

## Performance Optimization

### Enable Caching

```javascript
// In Worker API
c.header('Cache-Control', 'public, max-age=300')  // 5 minutes
```

### KV Edge Caching

Master data is cached in KV for ultra-fast access:
```javascript
await env.CACHE.put('ccp:master', JSON.stringify(data), {
  expirationTtl: 300  // 5 minutes
})
```

### Database Query Optimization

- Indexes are automatically created
- Use Views for complex queries
- Batch operations when possible

---

## Security Best Practices

### 1. API Authentication

```javascript
// Add JWT verification middleware
app.use('/api/v1/*', jwt({
  secret: c.env.JWT_SECRET
}))
```

### 2. CORS Configuration

```javascript
app.use('*', cors({
  origin: c.env.CORS_ORIGINS?.split(','),
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE']
}))
```

### 3. Rate Limiting

```bash
# Configure in wrangler.toml
[limits]
cpu_ms = 30000  # 30 second timeout

# Or use middleware
app.use('/api/v1/*', rateLimiter({
  windowMs: 60000,  // 1 minute
  maxRequests: 100   // 100 requests per window
}))
```

### 4. Secrets Management

```bash
# Never commit secrets
wrangler secret put API_KEY
wrangler secret put DATABASE_PASSWORD
wrangler secret put ENCRYPTION_KEY

# Access in code
const apiKey = c.env.API_KEY
```

---

## Troubleshooting

### Database Connection Issues

```bash
# Check database status
wrangler d1 info smart-factory

# Verify bindings
wrangler deployments view <id>
```

### Worker Timeout

The default timeout is 30 seconds. For longer operations:

```javascript
// Use Durable Objects or Queues for async work
app.post('/api/v1/batch/process', async (c) => {
  const env = c.env as Env
  
  // Queue async job
  await env.QUALITY_QUEUE.send({
    batch_id: body.batch_id,
    action: 'process_quality'
  })
  
  return c.json({ queued: true }, 202)
})
```

### KV Bandwidth Limits

If hitting limits:
- Use D1 for frequently accessed data
- Compress values before storing
- Set appropriate TTLs

### R2 Costs

Monitor usage:
```bash
wrangler r2 bucket list --detailed
```

---

## Deployment Checklist

- [ ] Cloudflare account created
- [ ] API Token generated
- [ ] .env file configured
- [ ] D1 Database created
- [ ] Database migrations applied
- [ ] KV Namespaces created
- [ ] R2 Bucket created
- [ ] Worker deployed
- [ ] Pages deployed
- [ ] Custom domain configured
- [ ] SSL/TLS enabled
- [ ] Monitoring set up
- [ ] Backups configured
- [ ] Disaster recovery plan

---

## Cost Estimation

### Free Tier (Monthly)

- **Workers:** 100,000 requests free
- **D1:** Limited to 1GB
- **KV:** 100k operations free
- **R2:** Limited storage
- **Pages:** Unlimited deployments

### Pricing Tiers

- **Bundled Plan:** $20/month
  - Unlimited Workers requests
  - 25GB D1 database
  - 10GB KV storage
  - 1GB R2 storage

- **Advanced Plans:** Custom pricing
  - Larger databases
  - Increased storage
  - Priority support

See: https://developers.cloudflare.com/workers/platform/pricing/

---

## Next Steps

1. **Enable HTTP/3:** Settings → Network → HTTP/3 (QUIC)
2. **Set up DDoS Protection:** Security → DDoS Protection
3. **Configure WAF Rules:** Security → WAF Rules
4. **Enable Bot Management:** Security → Bot Management
5. **Set up Logpush:** Analytics → Logs → Configure Logpush
6. **Create Alert Policies:** Notifications → Alert Policies

---

## Support & Resources

- **Cloudflare Docs:** https://developers.cloudflare.com
- **Workers Guide:** https://developers.cloudflare.com/workers
- **D1 Documentation:** https://developers.cloudflare.com/d1
- **Community Discord:** https://discord.gg/cloudflaredev
- **GitHub Issues:** https://github.com/cloudflare/workers-types/issues

---

## License

MIT License - See LICENSE file for details

---

**Last Updated:** 2024-01-15
**Version:** 1.0.0
