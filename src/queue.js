// Queue store for the Post Bridge MVP.
// Primary storage: a JSON file in a PRIVATE GitHub repo, via the GitHub API.
//   Env: GITHUB_TOKEN, GITHUB_REPO (owner/repo), GITHUB_QUEUE_PATH (default queue.json),
//        GITHUB_BRANCH (default main)
// Dev fallback: if GitHub is not configured, an in-memory store is used and a
// warning is logged. The in-memory store is lost on restart — it exists ONLY so
// the service can be run and tested locally without credentials. Never rely on
// it in production (Render free has no persistent disk).
// No tokens or secrets are ever written to disk or into this file.

const GITHUB_API = 'https://api.github.com';

const configured =
  !!process.env.GITHUB_TOKEN &&
  !!process.env.GITHUB_REPO &&
  process.env.GITHUB_REPO.includes('/');

const repo = process.env.GITHUB_REPO || '';
const queuePath = process.env.GITHUB_QUEUE_PATH || 'queue.json';
const branch = process.env.GITHUB_BRANCH || 'main';

let memoryQueue = [];
let memoryLoaded = false;

function ghHeaders() {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'postbridge-mvp',
  };
}

async function ghLoad() {
  const url = `${GITHUB_API}/repos/${repo}/contents/${encodeURIComponent(queuePath)}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: ghHeaders() });
  if (res.status === 404) return { items: [], sha: null };
  if (!res.ok) throw new Error(`GitHub load failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  const items = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
  return { items: Array.isArray(items) ? items : [], sha: data.sha };
}

async function ghSave(items, sha) {
  const url = `${GITHUB_API}/repos/${repo}/contents/${encodeURIComponent(queuePath)}`;
  const body = {
    message: `postbridge: queue update (${items.length} posts)`,
    content: Buffer.from(JSON.stringify(items, null, 2)).toString('base64'),
    branch,
  };
  if (sha) body.sha = sha;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub save failed: ${res.status} ${await res.text()}`);
  return (await res.json()).content.sha;
}

// Serialise GitHub writes so two concurrent queue updates cannot clobber each other.
let writeChain = Promise.resolve();
function withWriteLock(fn) {
  writeChain = writeChain.then(fn, fn);
  return writeChain;
}

async function load() {
  if (!configured) {
    if (!memoryLoaded) {
      memoryQueue = [];
      memoryLoaded = true;
    }
    return memoryQueue;
  }
  const { items } = await ghLoad();
  return items;
}

async function save(items) {
  if (!configured) {
    memoryQueue = items;
    return;
  }
  await withWriteLock(async () => {
    const { sha } = await ghLoad();
    await ghSave(items, sha);
  });
}

function newId() {
  return `post_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

module.exports = {
  configured,
  mode: configured ? 'github' : 'memory (dev only)',
  async list() {
    return load();
  },
  async add(post) {
    const items = await load();
    const item = {
      id: newId(),
      text: post.text,
      imageUrl: post.imageUrl || null,
      videoUrl: post.videoUrl || null,
      platforms: post.platforms,
      captionOverrides: post.captionOverrides || {},
      scheduledAt: post.scheduledAt || null,
      status: 'queued',
      createdAt: new Date().toISOString(),
      results: null,
    };
    items.push(item);
    await save(items);
    return item;
  },
  async get(id) {
    const items = await load();
    return items.find((p) => p.id === id) || null;
  },
  async update(id, patch) {
    const items = await load();
    const item = items.find((p) => p.id === id);
    if (!item) return null;
    Object.assign(item, patch);
    await save(items);
    return item;
  },
  async due() {
    const now = Date.now();
    const items = await load();
    return items.filter(
      (p) =>
        p.status === 'queued' &&
        (!p.scheduledAt || new Date(p.scheduledAt).getTime() <= now)
    );
  },
};
