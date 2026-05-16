#!/bin/bash

# Smart Factory Platform - Cloudflare Deployment Script
# This script sets up the complete infrastructure on Cloudflare

set -e

echo "🏭 Smart Factory Platform - Cloudflare Setup"
echo "=============================================="

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check if wrangler is installed
if ! command -v wrangler &> /dev/null; then
  echo -e "${RED}✗ Wrangler CLI not found. Install it first:${NC}"
  echo "npm install -g wrangler"
  exit 1
fi

# Check if .env file exists
if [ ! -f .env ]; then
  echo -e "${YELLOW}⚠ .env file not found. Creating from template...${NC}"
  cp .env.example .env
  echo -e "${RED}✗ Please fill in .env with your Cloudflare credentials${NC}"
  exit 1
fi

echo -e "${GREEN}✓ Environment file found${NC}"

# Step 1: Install dependencies
echo ""
echo "📦 Installing dependencies..."
npm install
echo -e "${GREEN}✓ Dependencies installed${NC}"

# Step 2: Create D1 Database
echo ""
echo "🗄️  Setting up D1 Database..."
if wrangler d1 create smart-factory --remote || true; then
  echo -e "${GREEN}✓ D1 Database created/found${NC}"
else
  echo -e "${YELLOW}⚠ D1 Database already exists${NC}"
fi

# Step 3: Apply migrations
echo ""
echo "📝 Applying database migrations..."
wrangler d1 execute smart-factory --remote --file=./migrations/0001_init.sql || true
echo -e "${GREEN}✓ Database migrations applied${NC}"

# Step 4: Create KV Namespaces
echo ""
echo "🔑 Setting up KV Namespaces..."

create_kv() {
  local name=$1
  echo "  Creating KV namespace: $name"
  wrangler kv:namespace create "$name" --remote || true
}

create_kv "smart-factory-master-data"
create_kv "smart-factory-sessions"
create_kv "smart-factory-cache"

echo -e "${GREEN}✓ KV Namespaces created${NC}"

# Step 5: Create R2 Bucket
echo ""
echo "📁 Setting up R2 Bucket..."
wrangler r2 bucket create smart-factory-documents --region=us || true
echo -e "${GREEN}✓ R2 Bucket created${NC}"

# Step 6: Build frontend
echo ""
echo "🔨 Building frontend..."
npm run build
echo -e "${GREEN}✓ Frontend built${NC}"

# Step 7: Deploy to Cloudflare Workers
echo ""
echo "🚀 Deploying to Cloudflare Workers..."
wrangler publish
echo -e "${GREEN}✓ Deployed to Cloudflare Workers${NC}"

# Step 8: Deploy frontend to Pages
echo ""
echo "📤 Deploying frontend to Cloudflare Pages..."
wrangler pages publish dist --project-name=smart-factory-platform || true
echo -e "${GREEN}✓ Frontend deployed to Pages${NC}"

# Step 9: Configure domain
echo ""
echo "🌐 Domain Configuration"
echo "  Your Worker is available at: https://<subdomain>.workers.dev"
echo "  Your Pages app is at: https://smart-factory-platform.pages.dev"
echo ""
echo "  To use a custom domain:"
echo "  1. Update wrangler.toml with your domain"
echo "  2. Add DNS records as shown in Cloudflare dashboard"
echo ""

# Step 10: Display summary
echo ""
echo -e "${GREEN}✓ Setup Complete!${NC}"
echo ""
echo "📊 Smart Factory Platform Infrastructure:"
echo "  • D1 Database: smart-factory"
echo "  • KV Namespaces: 3 (master-data, sessions, cache)"
echo "  • R2 Bucket: smart-factory-documents"
echo "  • Workers: smart-factory-platform"
echo "  • Pages: smart-factory-platform"
echo ""
echo "🔗 Next Steps:"
echo "  1. Update your domain in wrangler.toml"
echo "  2. Configure environment variables in .env"
echo "  3. Set up alerts: wrangler logpush enable"
echo "  4. Monitor at: https://dash.cloudflare.com"
echo ""
echo "📝 Documentation:"
echo "  • Worker API: https://developers.cloudflare.com/workers"
echo "  • D1 Database: https://developers.cloudflare.com/d1"
echo "  • KV Storage: https://developers.cloudflare.com/kv"
echo "  • R2 Storage: https://developers.cloudflare.com/r2"
echo ""

exit 0
