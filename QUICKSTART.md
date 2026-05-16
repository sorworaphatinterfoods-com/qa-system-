# 🚀 Smart Factory Platform - Quick Start

## 5-Minute Setup

### 1. Prerequisites
```bash
# Install Node.js v18+
node -v

# Install Wrangler
npm install -g wrangler

# Verify installation
wrangler --version
```

### 2. Get Cloudflare Credentials
1. Go to: https://dash.cloudflare.com
2. Sign in or create account
3. Go to: Settings → API Tokens
4. Create API Token with these scopes:
   - ✓ Account Workers KV Storage
   - ✓ Account Workers Scripts  
   - ✓ Account D1 Databases
   - ✓ Account R2 Bucket

### 3. Configure Project
```bash
# Clone project
cd smart-factory-platform

# Copy environment template
cp .env.example .env

# Edit .env with your:
# - CLOUDFLARE_ACCOUNT_ID (from dashboard)
# - CLOUDFLARE_API_TOKEN (just created)
nano .env
```

### 4. Deploy Everything
```bash
# Make script executable
chmod +x scripts/deploy-cloudflare.sh

# Run automated deployment
bash scripts/deploy-cloudflare.sh
```

✓ Database created and populated
✓ KV Namespaces ready
✓ Storage bucket configured
✓ Worker API deployed
✓ Frontend deployed to Pages

### 5. Access Your App
- **API:** `https://smart-factory.workers.dev`
- **App:** `https://smart-factory-platform.pages.dev`
- **Dashboard:** https://dash.cloudflare.com

---

## Common Commands

```bash
# Development
npm run dev              # Local frontend dev
wrangler dev            # Local Worker dev

# Database
wrangler d1 shell smart-factory --remote    # Query database
npm run db:migrate      # Run migrations

# Deployment
npm run deploy          # Deploy everything
npm run worker:deploy   # Deploy Worker only
npm run deploy:pages    # Deploy frontend only

# Monitoring
wrangler tail --remote  # View real-time logs
wrangler d1 list        # List databases
wrangler kv:key list    # List KV data
```

---

## Architecture

```
Users (Web/Mobile)
    ↓
Cloudflare Edge Network
    ├─→ Pages (React App)
    └─→ Workers (API)
         ├─→ D1 Database (Production data)
         ├─→ KV Storage (Master data, cache)
         └─→ R2 Bucket (Documents)
```

---

## Database Schema

Key tables:
- `production_batch` - Batch tracking
- `inspection_record` - QA test results
- `ccp_master` - Critical Control Points
- `machine_master` - Equipment list
- `complaint_log` - Customer feedback

View schema:
```bash
wrangler d1 shell smart-factory --remote
.schema
```

---

## API Endpoints

### Batches
```
GET    /api/v1/batches          # List all batches
GET    /api/v1/batches/:id      # Get batch details
POST   /api/v1/batches          # Create batch
```

### Inspections
```
GET    /api/v1/inspections      # List inspections
POST   /api/v1/inspections      # Record inspection
```

### CCP Monitoring
```
GET    /api/v1/ccp/master       # Get CCPs
GET    /api/v1/ccp/deviations   # Get deviations
```

### Traceability
```
GET    /api/v1/traceability/:batchId    # Trace batch
POST   /api/v1/traceability              # Add trace event
```

### Analytics
```
GET    /api/v1/analytics/summary         # Get summary stats
POST   /api/v1/ai/predict-quality       # AI quality prediction
```

---

## Testing

### Test API with curl
```bash
# Get batches
curl https://smart-factory.workers.dev/api/v1/batches

# Create inspection
curl -X POST https://smart-factory.workers.dev/api/v1/inspections \
  -H "Content-Type: application/json" \
  -d '{
    "batch_id": 1,
    "process_id": 1,
    "parameter_id": 1,
    "result_value": 78.5,
    "lower_limit": 75,
    "upper_limit": 85,
    "unit": "°C",
    "notes": "Test reading"
  }'

# Check system status
curl https://smart-factory.workers.dev/api/v1/system/status
```

---

## Environment Variables

Frontend (Vite):
```
VITE_API_BASE=https://smart-factory.workers.dev/api/v1
VITE_ENVIRONMENT=production
```

Worker (wrangler.toml):
```
[env.production.vars]
ENVIRONMENT = "production"
LOG_LEVEL = "info"
```

---

## File Structure

```
smart-factory-platform/
├── src/
│   ├── worker.js              # Hono API backend
│   ├── App.jsx                # React app
│   ├── pages/                 # Page components
│   ├── components/            # UI components
│   └── services/              # Business logic
├── migrations/
│   └── 0001_init.sql          # Database schema
├── wrangler.toml              # Worker config
├── vite.config.js             # Frontend config
├── package.json
├── .env.example               # Environment template
├── CLOUDFLARE_DEPLOYMENT.md   # Full guide
└── scripts/
    └── deploy-cloudflare.sh   # Setup script
```

---

## Next Steps After Deployment

1. **Add Custom Domain**
   - Cloudflare Dashboard → Workers Routes
   - Add route: `api.yourdomain.com/*`

2. **Enable HTTPS**
   - Already enabled! ✓ Let's Encrypt via Cloudflare

3. **Set Up Monitoring**
   ```bash
   wrangler tail --remote
   ```

4. **Configure Backups**
   - D1: Automatic backups included
   - R2: Enable bucket versioning

5. **Add Team Members**
   - Cloudflare Dashboard → Members
   - Grant appropriate roles

---

## Troubleshooting

### Worker won't deploy
```bash
# Check syntax
npm run build

# View errors
wrangler publish --verbose
```

### Database connection error
```bash
# Verify database exists
wrangler d1 list

# Check bindings in wrangler.toml
wrangler deployments view <id>
```

### Frontend won't load
```bash
# Rebuild
npm run build

# Check build output
ls -la dist/

# Deploy again
npm run deploy:pages
```

### API returning 500 errors
```bash
# View logs
wrangler tail --remote

# Check database
wrangler d1 shell smart-factory --remote
```

---

## Performance Tips

1. **Cache frequently accessed data in KV**
   - Master data (suppliers, materials, parameters)
   - User sessions
   - Static content

2. **Use database indexes**
   - Already included in schema
   - Query plan: `EXPLAIN QUERY PLAN SELECT...`

3. **Enable Cloudflare caching**
   - Set Cache-Control headers
   - Default: 5 minutes for API endpoints

4. **Monitor usage**
   ```bash
   wrangler analytics
   ```

---

## Cost Breakdown (Monthly)

| Service | Free Tier | Cost |
|---------|-----------|------|
| Workers | 100k req | $0.50/M requests |
| D1 | 1GB | $0.75/GB/month |
| KV | 100k ops | $0.50/M operations |
| R2 | Limited | $0.015/GB stored |
| Pages | Unlimited | Free |
| **Total** | Generous | ~$20-50 |

---

## Support

- **Docs:** https://developers.cloudflare.com
- **Status:** https://www.cloudflarestatus.com
- **Community:** https://community.cloudflare.com
- **Discord:** https://discord.gg/cloudflaredev

---

## Key Features Deployed

✅ Real-time batch tracking
✅ HACCP CCP monitoring
✅ AI quality prediction
✅ Food traceability
✅ Complaint management
✅ Machine maintenance
✅ Cleaning schedules
✅ Internal audits
✅ Global edge network
✅ Automatic backups
✅ Real-time analytics

---

**Ready to deploy?** → Run `bash scripts/deploy-cloudflare.sh`

Last updated: 2024-01-15
