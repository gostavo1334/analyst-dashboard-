# Metfone Express — Dashboard API & Minimalist React Dashboard

Single-service Node.js (Express + TypeScript) + React (Vite) dashboard with:

- **Encrypted Bearer Token Store** (`AES-256-GCM`) for Metfone Express TMS.
- **Hashed API Key Auth** (`SHA-256`, `mfe_live_...`) for external systems calling `/api/dashboard/*`.
- **Zero Secrets in Browser**: React dashboard calls same-origin `/ui-api/*` BFF routes on Express.
- **30-Minute Auto-Export (Month-to-Date)**: Pulls both Metfone Express reports (`1st of month → today`), replaces old `.xlsx` files in `data/exports/`, and purges yesterday's JSON snapshots.

---

## Deploy to Railway (Recommended)

### 1. Push to GitHub (or deploy with Railway CLI)
Make sure `.env` and `data/` are NOT committed (already in `.gitignore`).
```bash
git init
git add .
git commit -m "Metfone Express Dashboard & API"
```
Push to a private GitHub repo, then in **Railway → New Project → Deploy from GitHub Repo** (Railway automatically detects `railway.json` + `Dockerfile`).

### 2. Attach a Persistent Volume
In Railway → your service → **Volumes → Add Volume**:
- **Mount Path**: `/app/data`

*(Keeps your encrypted Bearer tokens, hashed API keys, latest `.xlsx` exports, and JSON snapshots persistent across redeploys.)*

### 3. Set Railway Environment Variables
In Railway → your service → **Variables**, add:

| Variable | Value |
|---|---|
| `DATA_DIR` | `/app/data` |
| `APP_TIMEZONE` | `Asia/Phnom_Penh` |
| `SYNC_INTERVAL_MINUTES` | `30` |
| `SYNC_ON_STARTUP` | `true` |
| `ADMIN_MASTER_KEY` | Strong random string (e.g. `openssl rand -hex 24`) |
| `TOKEN_ENCRYPTION_KEY` | 64 hex chars (`openssl rand -hex 32`) |
| `UPSTREAM_EXPORT_URL` | `https://gw-express.metfone.com.kh` |
| `INITIAL_BEARER_TOKEN` | Your Metfone Express JWT Bearer token (auto-encrypted on first boot; you can remove it from Variables after first deploy) |

### 4. Generate a Domain & Verify
In Railway → **Settings → Networking → Generate Domain**.
- Open `https://<your-app>.up.railway.app/` → Minimalist React Dashboard (Month-to-Date Live + Overview)
- Check `https://<your-app>.up.railway.app/health` → `{"ok": true, ...}`

### 5. Create an API Key for Your External System
```bash
curl -X POST https://<your-app>.up.railway.app/api/admin/api-keys \
  -H "X-Admin-Key: <YOUR_ADMIN_MASTER_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"name":"External System","scopes":["read:dashboard","export:today","sync:today"]}'
```

### 6. Rotate Bearer Token When JWT Expires (every 24h)
List tokens to get the ID, then rotate:
```bash
curl -X PUT https://<your-app>.up.railway.app/api/admin/bearer-tokens/<TOKEN_ID> \
  -H "X-Admin-Key: <YOUR_ADMIN_MASTER_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"token":"NEW_BEARER_TOKEN"}'
```

---

## Local Development

```bash
# Terminal 1: Backend API + 30-min scheduler
npm install && npm run build && npm start

# Terminal 2: React Dashboard (optional hot-reload dev mode)
cd dashboard-react && npm install && npm run dev
```
Or open `http://localhost:3000/` directly after building `dashboard-react` (`cd dashboard-react && npm run build`) — Express serves the React app directly on port `3000`!
