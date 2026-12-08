# CivicEye AI — Smart Public Issue Detection & Resolution System

**CivicEye AI** is a full-stack civic infrastructure reporting, triage, and resolution platform powered by **React 19**, **Express**, **TypeScript**, **Google Gemini AI**, and **OpenStreetMap / Google Maps**. Citizens can submit geo-tagged photographic and voice reports, municipal authorities can verify evidence and upload AI-checked repair proof, and administrators monitor SLA compliance, hotspots, duplicate clusters, and system audit logs.

---

## Features

- **AI Vision Triage & Verification:** Analyzes uploaded issue photographs (potholes, garbage overflow, broken streetlights, water leaks, blocked drainage, damaged public property) via Gemini Vision and verifies before/after repair evidence.
- **Voice-Assisted Reporting:** Uses Web Speech API with automatic `MediaRecorder` → Gemini `/api/ai/transcribe` fallback across English and Indian languages.
- **Interactive Maps & Reverse Geocoding:** Supports Google Maps (`VITE_GOOGLE_MAPS_API_KEY`) and automatically falls back to OpenStreetMap (`Leaflet`) + Nominatim geocoding when no Google Maps key is configured.
- **Duplicate & Spatial Hotspot Detection:** Flags nearby/similar/image-hash duplicates for human review and clusters complaints geographically (`1500m` radius) to highlight recurring issue zones.
- **End-to-End Lifecycle & RBAC:** Enforces backend role permissions (`Citizen`, `Authority`, `Administrator`) across `Submitted → Verified → Assigned → In Progress → Resolved → Citizen Verified → Closed`.
- **Citizen Rewards, Notifications & Analytics:** Tracks verified Civic Hero points/badges, per-user in-app & optional email alerts (SMTP or Resend), date-filtered dashboards, and CSV analytics exports.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide Icons, Recharts, Motion, Leaflet, `@vis.gl/react-google-maps`
- **Backend:** Node.js (`>=20`), Express 4, `tsx`, HMAC-SHA256 HttpOnly cookie + Bearer session tokens, Scrypt password hashing, rate limiting, magic-byte file upload validation
- **AI & Services:** `@google/genai` (`gemini-2.5-flash` / fallback), `nodemailer` / Resend HTTP API, OpenStreetMap Nominatim
- **Storage:** File-backed JSON database (`data/civiceye-db.json` or custom `CIVICEYE_DATA_DIR`) with automatic migrations, atomic temp-file writes, and snapshots

---

## Installation & Local Development

### Prerequisites
- **Node.js** `v20+` (verified with `v26.13.0`)
- **npm** `v10+`

### 1. Clone and install dependencies
```bash
git clone https://github.com/samreenmaheboob169-alt/CivicEye-AI.git
cd CivicEye-AI
npm install
```

### 2. Configure environment variables
```bash
cp .env.example .env
```
Edit `.env` and add your keys (`GEMINI_API_KEY` is required for AI image/voice/brief features; email and Google Maps keys are optional).

### 3. Start local development server
```bash
npm run dev
```
Open `http://localhost:3000`.

### 4. Run type checks, tests, and production build
```bash
npm run lint
npm test
npm run build
```

To test production mode locally:
```bash
NODE_ENV=production npm start
```
*(In PowerShell: `$env:NODE_ENV="production"; npm.cmd start`)*

---

## Environment Variables

See [`.env.example`](.env.example) for the full template. Never commit `.env` or real secrets to Git.

| Variable | Required | Description |
| :--- | :--- | :--- |
| `PORT` | No | Server port (defaults to `3000`, overridden automatically by hosting platforms) |
| `NODE_ENV` | Prod | Set `production` in deployment to serve built `dist/` static assets |
| `APP_URL` | Recommended | Public HTTPS URL (`https://your-app.onrender.com`) for CORS and verification/reset links |
| `CIVICEYE_DATA_DIR` | No | Custom persistent directory for `civiceye-db.json`, `.session-secret`, backups, and `uploads/` (defaults to `./data`) |
| `GEMINI_API_KEY` | For AI | Google Gemini API key for Vision analysis, voice transcription, and AI briefs |
| `VITE_GOOGLE_MAPS_API_KEY` | No | Google Maps Platform JS/Geocoding key (defaults cleanly to OpenStreetMap + Nominatim if omitted) |
| `SESSION_SECRET` | Prod | 32+ character secret for signing session tokens |
| `ADMIN_PASSCODE` | No | Optional server passcode required for Authority/Admin onboarding under **Staff Access** |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | No | Option A for verification, password reset, and alert emails |
| `RESEND_API_KEY` | No | Option B HTTP email provider (alternative to SMTP) |

---

## Deployment Instructions

CivicEye AI runs as a unified full-stack Node/Express web service serving both `/api/*` endpoints and the built Vite React frontend (`dist/`).

### Option A: Deploy to Render (via `render.yaml`)
1. Push this repository (`samreenmaheboob169-alt/CivicEye-AI`) to GitHub.
2. In the [Render Dashboard](https://dashboard.render.com), click **New → Blueprint** (or **New → Web Service**) and connect `samreenmaheboob169-alt/CivicEye-AI`.
3. Render reads [`render.yaml`](render.yaml) automatically:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check:** `/api/health`
4. Set environment variables (`GEMINI_API_KEY`, `APP_URL`, `ADMIN_PASSCODE`, optional SMTP/Resend keys) in Render's **Environment** tab.
   *(Note: For persistent JSON storage & uploaded photos across redeploys on paid plans, mount a Render Disk at `/var/data/civiceye` and set `CIVICEYE_DATA_DIR=/var/data/civiceye`.)*

### Option B: Deploy to Railway
1. Connect your GitHub repository in [Railway](https://railway.com) (**New Project → Deploy from GitHub repo**).
2. Set:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `NODE_ENV=production npm start`
   - **Healthcheck Path:** `/api/health`
3. Add a Railway Volume mounted at `/data` and set `CIVICEYE_DATA_DIR=/data` alongside `GEMINI_API_KEY`, `SESSION_SECRET`, `APP_URL`, and optional email keys.

### Option C: Deploy to Vercel
1. Connect `samreenmaheboob169-alt/CivicEye-AI` in the [Vercel Dashboard](https://vercel.com/new) (**Import Git Repository**).
2. Vercel reads [`vercel.json`](vercel.json) automatically (`npm run build` → `dist/`, and routes `/api/*` to the Express serverless entrypoint [`api/index.ts`](api/index.ts)).
3. Add `SESSION_SECRET` (32+ random characters) and `GEMINI_API_KEY` (plus optional `ADMIN_PASSCODE`, `APP_URL`, `VITE_GOOGLE_MAPS_API_KEY`, and SMTP/Resend variables) in Vercel **Project Settings → Environment Variables**.
   > **Storage Note on Vercel:** Because Vercel Serverless Functions do not provide a persistent local disk across cold starts or multiple instances, `VERCEL=1` stores JSON data/uploads inside `/tmp/civiceye-data` per warm instance (suitable for previews/demos; use Render/Railway with a persistent volume or migrate `server/store.ts` to a managed database for permanent production state).
