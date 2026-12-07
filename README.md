# Post Bridge — MVP (Cross-Posting Tool)

Write once, post everywhere. One post → Facebook Page, Instagram and Threads,
on a schedule. This is the first working version of Ram's Post Bridge clone.

> **Status:** MVP built 7 Dec 2026. Backend + dashboard work locally.
> No tokens exist yet and no account is connected — publishing will fail
> until tokens are added (see "Adding tokens" below). That is expected.

## What is built

| Piece | Path | Notes |
|---|---|---|
| Backend (Node.js + Express) | `src/server.js`, `src/queue.js`, `src/publishers.js` | `GET /api/health`, `POST /api/queue`, `GET /api/queue`, `GET /api/due`, `POST /api/publish/:id` |
| Queue storage | `src/queue.js` | JSON file in a **private** GitHub repo via the GitHub API; in-memory fallback for local dev only |
| Publishers | `src/publishers.js` | Facebook Page (Graph API), Instagram (container → publish), Threads (create → publish) |
| Dashboard (static site) | `dashboard/` | Composer, per-platform captions, schedule time, queue list, status line |
| Config | `.env.example` | Every env var the service reads — copy to `.env` locally, never commit real values |

## Run locally

```bash
cd postbridge
npm install
node src/server.js        # listens on http://localhost:3000
```

Test it (in a second terminal):

```bash
curl http://localhost:3000/api/health

curl -X POST http://localhost:3000/api/queue \
  -H 'Content-Type: application/json' \
  -d '{"text":"Hello from Post Bridge MVP","platforms":["facebook","threads"]}'

curl http://localhost:3000/api/due
```

Open the dashboard: serve `dashboard/` with any static server
(`npx serve dashboard` or `python3 -m http.server --directory dashboard 8080`)
and point the Backend URL field at `http://localhost:3000`.

## Environment variables

See `.env.example`. The important ones:

| Variable | What it is |
|---|---|
| `PORT` | Server port (Render sets this itself; default 3000) |
| `GITHUB_TOKEN` | Personal access token with **contents: read+write** on the private queue repo |
| `GITHUB_REPO` | `owner/repo` of the **private** repo holding `queue.json` |
| `GITHUB_QUEUE_PATH` | Path of the queue file in that repo (default `queue.json`) |
| `GITHUB_BRANCH` | Branch (default `main`) |
| `META_PAGE_ID` | Facebook Page id |
| `META_PAGE_TOKEN` | Long-lived Page access token (`pages_manage_posts`) |
| `META_IG_USER_ID` | Instagram business/creator user id (same Page token is used) |
| `META_THREADS_USER_ID` | Threads user id |
| `META_THREADS_TOKEN` | Threads OAuth token (60-day validity — refresh it) |

Without GitHub configured, the service logs a warning and uses an in-memory
queue (lost on restart — dev only). Without a platform's tokens, publishing
to that platform returns a clear `not configured` error and the post is
marked `failed` with the per-platform reason.

## Deploy on Render (free)

1. Push this folder to a GitHub repo (public is fine — it holds no secrets).
2. Render dashboard → **New → Web Service** → connect the repo.
   - Build command: `npm install`
   - Start command: `npm start`
   - Plan: **Free**.
3. In the service's **Environment** tab, add the variables from `.env.example`
   (GitHub token + repo, then the Meta tokens when they exist). Never put
   tokens in the repo.
4. **Keep-alive:** Render free web services sleep after ~15 min idle.
   The existing `render-bot-keep-alive` cron (every 10 min) already pings
   the service, so it stays awake. Without it, the first request after
   sleep takes ~1 min to wake the service.
5. **Scheduling:** this service runs **no cron** (Render cron is paid).
   Muse's cron hits `GET /api/due` every 10 minutes and then calls
   `POST /api/publish/:id` for each due post. That is the scheduler.
6. Publish the dashboard on GitHub Pages from `dashboard/`, and set
   `dashboard/config.js` `BACKEND_URL` to the Render service URL
   (the dashboard also lets you type the backend URL in the form).

## Adding tokens (next step — not done yet)

1. Meta app **"Good Morning Kids Poster"** already exists (App ID
   `1839406290722103`, Development mode; use cases: Threads API,
   Instagram Graph API, Pages API).
2. Connect Ram's Facebook Page + Instagram + Threads in the app and
   generate the long-lived tokens listed above (Page token, IG user id,
   Threads token + user id). This needs Ram's accounts — do it in the
   browser with Ram signed in; tokens go straight into Render env vars,
   never into chat or files.
3. Create the **private** GitHub repo for the queue, add a
   `GITHUB_TOKEN` (contents read+write on that repo only) and
   `GITHUB_REPO` to Render.
4. Test end-to-end: queue a post from the dashboard, wait for the
   10-minute check, verify it appears on all three platforms.

## What is NOT built yet

- **X / Twitter** — API is paid ($0.20 per link post), no free tier.
- **TikTok** — needs app audit and a wide-audience app; private-tool use is
  not accepted by TikTok.
- **LinkedIn** — personal-profile posting is self-serve; Company Page
  posting needs a vetted organisation.
- **Pinterest** — API trial access is sandbox-only; Standard access needs a
  demo-video upgrade.
- **Analytics** — views/likes/comments per post (Post Bridge has this in beta).
- **SaaS / multi-user** — other people's accounts need App Review and
  Business Verification on every platform. This MVP is single-user
  (Ram's accounts only, Development mode).
- **Media upload hosting** — Instagram/Threads need a public URL for
  images/video; pass `imageUrl`/`videoUrl` in the queue request.

## Security notes

- Tokens live in environment variables only. Nothing in this repo reads,
  writes or logs a token value.
- The queue repo must be **private** — it holds your post content.
- The API has no auth in this MVP (it is meant for Ram's own use behind
  Render). Before opening it to anyone else, add an API key check on
  `POST /api/queue` and `POST /api/publish/:id`.
