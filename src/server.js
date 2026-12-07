// Post Bridge MVP — backend service (Node.js + Express).
// Cross-posts one post to Facebook Page, Instagram and Threads, on a schedule.
// Queue lives in a private GitHub repo JSON file (see src/queue.js).
// Scheduling is done by an outside cron (Muse) hitting GET /api/due every 10 min
// and then POST /api/publish/:id for each due post — this service runs no cron
// itself, so it works on Render's free web service.
// All credentials come from environment variables. See .env.example.

const express = require('express');
const queue = require('./queue');
const { publishPost } = require('./publishers');

const app = express();
app.use(express.json({ limit: '1mb' }));

// The dashboard is served from GitHub Pages (a different origin), so allow CORS.
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const PLATFORMS = ['facebook', 'instagram', 'threads'];

function validatePost(body) {
  if (!body || typeof body.text !== 'string' || !body.text.trim()) {
    return 'text is required';
  }
  if (body.text.length > 5000) return 'text is too long (max 5000 chars)';
  if (!Array.isArray(body.platforms) || body.platforms.length === 0) {
    return 'platforms must be a non-empty array';
  }
  for (const p of body.platforms) {
    if (!PLATFORMS.includes(p)) return `unknown platform: ${p}`;
  }
  if (body.imageUrl && typeof body.imageUrl !== 'string') return 'imageUrl must be a string URL';
  if (body.videoUrl && typeof body.videoUrl !== 'string') return 'videoUrl must be a string URL';
  if (body.scheduledAt && Number.isNaN(new Date(body.scheduledAt).getTime())) {
    return 'scheduledAt must be an ISO date-time';
  }
  if (body.captionOverrides && typeof body.captionOverrides !== 'object') {
    return 'captionOverrides must be an object keyed by platform';
  }
  return null;
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'postbridge-mvp',
    queueMode: queue.mode,
    githubConfigured: queue.configured,
    platforms: PLATFORMS,
    time: new Date().toISOString(),
  });
});

// List the whole queue (newest last). Used by the dashboard.
app.get('/api/queue', async (req, res) => {
  try {
    const items = await queue.list();
    res.json({ items });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Queue a new post. scheduledAt null/omitted = publish as soon as possible.
app.post('/api/queue', async (req, res) => {
  const err = validatePost(req.body);
  if (err) return res.status(400).json({ error: err });
  try {
    const item = await queue.add({
      text: req.body.text.trim(),
      imageUrl: req.body.imageUrl || null,
      videoUrl: req.body.videoUrl || null,
      platforms: req.body.platforms,
      captionOverrides: req.body.captionOverrides || {},
      scheduledAt: req.body.scheduledAt || null,
    });
    res.status(201).json({ item });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Due posts: queued and scheduledAt in the past (or unscheduled).
// A cron hits this every 10 min, then publishes each returned id.
app.get('/api/due', async (req, res) => {
  try {
    const items = await queue.due();
    res.json({ items });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Publish one queued post to all its platforms, record the per-platform result.
app.post('/api/publish/:id', async (req, res) => {
  try {
    const item = await queue.get(req.params.id);
    if (!item) return res.status(404).json({ error: 'post not found' });
    if (item.status === 'published') {
      return res.status(409).json({ error: 'post already published', item });
    }
    const { results, allOk } = await publishPost(item);
    const updated = await queue.update(item.id, {
      status: allOk ? 'published' : 'failed',
      results,
      publishedAt: allOk ? new Date().toISOString() : item.publishedAt || null,
    });
    res.json({ item: updated, allOk });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`postbridge-mvp listening on port ${PORT} (queue: ${queue.mode})`);
  if (!queue.configured) {
    console.log('WARNING: GitHub queue not configured — using in-memory queue (dev only). Set GITHUB_TOKEN + GITHUB_REPO for production.');
  }
});
