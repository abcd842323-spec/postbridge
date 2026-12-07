// Publishers for the Post Bridge MVP.
// Each function publishes one post to one platform and returns
// { ok: true, platformPostId } or { ok: false, error }.
// All credentials come from environment variables only — never from code.
//   META_PAGE_ID, META_PAGE_TOKEN      — Facebook Page (Graph API, pages_manage_posts)
//   META_IG_USER_ID                    — Instagram business/creator user id (same page token)
//   META_THREADS_USER_ID, META_THREADS_TOKEN — Threads API
// Without the tokens for a platform, publishing to it fails with a clear
// "not configured" error. That is expected until tokens are added.

const GRAPH = 'https://graph.facebook.com/v19.0';
const THREADS = 'https://graph.threads.net/v1.0';

function captionFor(post, platform) {
  const o = post.captionOverrides || {};
  return o[platform] || post.text;
}

async function graphPost(path, params, token) {
  const res = await fetch(`${GRAPH}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, access_token: token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.error ? `${data.error.message} (${data.error.code || 'no-code'})` : `HTTP ${res.status}`);
  }
  return data;
}

async function graphGet(path, token) {
  const res = await fetch(`${GRAPH}${path}?access_token=${encodeURIComponent(token)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.error ? `${data.error.message} (${data.error.code || 'no-code'})` : `HTTP ${res.status}`);
  }
  return data;
}

// --- Facebook Page -------------------------------------------------------
async function publishFacebook(post) {
  const pageId = process.env.META_PAGE_ID;
  const token = process.env.META_PAGE_TOKEN;
  if (!pageId || !token) return { ok: false, error: 'Facebook not configured: set META_PAGE_ID and META_PAGE_TOKEN' };
  const caption = captionFor(post, 'facebook');
  try {
    if (post.imageUrl) {
      // Photo post to the Page.
      const data = await graphPost(`/${pageId}/photos`, { url: post.imageUrl, caption }, token);
      return { ok: true, platformPostId: data.post_id || data.id };
    }
    if (post.videoUrl) {
      const data = await graphPost(`/${pageId}/videos`, { file_url: post.videoUrl, description: caption }, token);
      return { ok: true, platformPostId: data.id };
    }
    const data = await graphPost(`/${pageId}/feed`, { message: caption }, token);
    return { ok: true, platformPostId: data.id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// --- Instagram -----------------------------------------------------------
// Two-step flow: create a media container, then publish it.
async function publishInstagram(post) {
  const igUserId = process.env.META_IG_USER_ID;
  const token = process.env.META_PAGE_TOKEN; // same long-lived Page token
  if (!igUserId || !token) return { ok: false, error: 'Instagram not configured: set META_IG_USER_ID and META_PAGE_TOKEN' };
  if (!post.imageUrl && !post.videoUrl) {
    return { ok: false, error: 'Instagram needs an image or video URL (text-only posts are not supported)' };
  }
  const caption = captionFor(post, 'instagram');
  try {
    const containerParams = post.videoUrl
      ? { media_type: 'VIDEO', video_url: post.videoUrl, caption }
      : { image_url: post.imageUrl, caption };
    const container = await graphPost(`/${igUserId}/media`, containerParams, token);
    // Video containers need a moment to finish processing; poll the status.
    if (post.videoUrl) {
      for (let i = 0; i < 10; i++) {
        const status = await graphGet(`/${container.id}?fields=status_code`, token);
        if (status.status_code === 'FINISHED') break;
        if (status.status_code === 'ERROR') throw new Error('Instagram video processing failed');
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
    const published = await graphPost(`/${igUserId}/media_publish`, { creation_id: container.id }, token);
    return { ok: true, platformPostId: published.id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// --- Threads -------------------------------------------------------------
async function threadsPost(path, params, token) {
  const res = await fetch(`${THREADS}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, access_token: token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.error ? `${data.error.message} (${data.error.code || 'no-code'})` : `HTTP ${res.status}`);
  }
  return data;
}

async function publishThreads(post) {
  const userId = process.env.META_THREADS_USER_ID;
  const token = process.env.META_THREADS_TOKEN;
  if (!userId || !token) return { ok: false, error: 'Threads not configured: set META_THREADS_USER_ID and META_THREADS_TOKEN' };
  const caption = captionFor(post, 'threads');
  try {
    const createParams = { text: caption };
    if (post.imageUrl) {
      createParams.media_type = 'IMAGE';
      createParams.image_url = post.imageUrl;
    } else if (post.videoUrl) {
      createParams.media_type = 'VIDEO';
      createParams.video_url = post.videoUrl;
    } else {
      createParams.media_type = 'TEXT';
    }
    const container = await threadsPost(`/${userId}/threads`, createParams, token);
    const published = await threadsPost(`/${userId}/threads_publish`, { creation_id: container.id }, token);
    return { ok: true, platformPostId: published.id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

const PUBLISHERS = {
  facebook: publishFacebook,
  instagram: publishInstagram,
  threads: publishThreads,
};

async function publishPost(post) {
  const results = {};
  for (const platform of post.platforms) {
    const fn = PUBLISHERS[platform];
    if (!fn) {
      results[platform] = { ok: false, error: `Unknown platform: ${platform}` };
      continue;
    }
    results[platform] = await fn(post);
  }
  const allOk = Object.values(results).every((r) => r.ok);
  return { results, allOk };
}

module.exports = { publishPost, PUBLISHERS };
