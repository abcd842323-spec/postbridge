// Post Bridge dashboard — talks to the backend API only.
// No tokens live here. Backend URL comes from config.js, or the field below
// (saved in this browser's localStorage).

const DEFAULT_URL = (window.POSTBRIDGE_CONFIG && window.POSTBRIDGE_CONFIG.BACKEND_URL) || 'http://localhost:3000';

const $ = (id) => document.getElementById(id);

function backendUrl() {
  return ($('backendUrl').value || '').trim() || DEFAULT_URL;
}

async function api(path, options) {
  const res = await fetch(backendUrl() + path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function setStatus(text, ok) {
  const el = $('status-line');
  el.textContent = text;
  el.className = 'status ' + (ok === true ? 'ok' : ok === false ? 'bad' : '');
}

async function checkHealth() {
  try {
    const h = await api('/api/health');
    setStatus(`Backend online — queue: ${h.queueMode} · ${h.time.slice(0, 19).replace('T', ' ')} UTC`, true);
  } catch (e) {
    setStatus(`Backend unreachable at ${backendUrl()} — ${e.message}`, false);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function loadQueue() {
  const list = $('queue-list');
  try {
    const { items } = await api('/api/queue');
    if (!items.length) {
      list.innerHTML = '<p class="muted">Queue is empty. Add your first post above.</p>';
      return;
    }
    list.innerHTML = items
      .slice()
      .reverse()
      .map((p) => {
        const when = p.scheduledAt
          ? new Date(p.scheduledAt).toLocaleString()
          : 'as soon as possible';
        const results = p.results
          ? '<div class="q-results">' +
            Object.entries(p.results)
              .map(([pl, r]) =>
                r.ok
                  ? `<div>✓ ${escapeHtml(pl)}</div>`
                  : `<div class="fail">✗ ${escapeHtml(pl)} — ${escapeHtml(r.error || 'failed')}</div>`
              )
              .join('') +
            '</div>'
          : '';
        return `<div class="queue-item">
          <p class="q-text">${escapeHtml(p.text)}</p>
          <div class="q-meta">${escapeHtml(p.platforms.join(', '))} · scheduled: ${escapeHtml(when)} · created: ${escapeHtml(new Date(p.createdAt).toLocaleString())}<span class="badge ${escapeHtml(p.status)}">${escapeHtml(p.status)}</span></div>
          ${results}
        </div>`;
      })
      .join('');
  } catch (e) {
    list.innerHTML = `<p class="muted">Could not load queue — ${escapeHtml(e.message)}</p>`;
  }
}

$('text').addEventListener('input', (e) => {
  $('char-count').textContent = e.target.value.length;
});

$('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('form-msg');
  msg.textContent = '';
  msg.className = 'msg';
  const platforms = [...document.querySelectorAll('.platform:checked')].map((c) => c.value);
  if (!platforms.length) {
    msg.textContent = 'Pick at least one platform.';
    msg.className = 'msg err';
    return;
  }
  const captionOverrides = {};
  for (const p of ['facebook', 'instagram', 'threads']) {
    const v = ($(`cap-${p}`).value || '').trim();
    if (v) captionOverrides[p] = v;
  }
  const body = {
    text: $('text').value.trim(),
    imageUrl: $('imageUrl').value.trim() || undefined,
    videoUrl: $('videoUrl').value.trim() || undefined,
    platforms,
    captionOverrides,
    scheduledAt: $('scheduledAt').value ? new Date($('scheduledAt').value).toISOString() : undefined,
  };
  const btn = $('queue-btn');
  btn.disabled = true;
  try {
    await api('/api/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    msg.textContent = 'Added to the queue.';
    msg.className = 'msg ok';
    e.target.reset();
    $('char-count').textContent = '0';
    loadQueue();
  } catch (err) {
    msg.textContent = 'Could not queue: ' + err.message;
    msg.className = 'msg err';
  } finally {
    btn.disabled = false;
  }
});

$('refresh-btn').addEventListener('click', loadQueue);
$('backendUrl').addEventListener('change', () => {
  localStorage.setItem('postbridge_backend_url', $('backendUrl').value.trim());
  checkHealth();
  loadQueue();
});

// Restore saved backend URL.
const saved = localStorage.getItem('postbridge_backend_url');
if (saved) $('backendUrl').value = saved;

checkHealth();
loadQueue();
setInterval(loadQueue, 60000);
