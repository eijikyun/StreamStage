import { RoomSocket, buildDrawingSvg, buildSandboxedWidgetFrame } from '/shared.js';
import { LiveChatWidget } from '/js/chat-widget.js';

const params = new URLSearchParams(location.search);
const roomId = params.get('room');
const token = params.get('token');
const root = document.getElementById('root');
const alertLayer = document.getElementById('alertLayer');
const nodes = new Map();
const chatWidget = new LiveChatWidget(root);

function showBroadcastAlert(alert) {
  const card = document.createElement('div');
  card.className = 'obs-alert';
  card.style.borderLeftColor = alert.accentColor || '#5b4bff';

  const title = document.createElement('div');
  title.className = 'obs-alert-title';
  title.textContent = alert.title || '';
  card.appendChild(title);

  if (alert.message) {
    const msg = document.createElement('div');
    msg.className = 'obs-alert-msg';
    msg.textContent = alert.message;
    card.appendChild(msg);
  }

  alertLayer.appendChild(card);
  const ms = Math.max(3000, (alert.durationSec || 8) * 1000);
  setTimeout(() => {
    card.style.transition = 'opacity 0.25s, transform 0.25s';
    card.style.opacity = '0';
    card.style.transform = 'translateY(-12px)';
    setTimeout(() => card.remove(), 260);
  }, ms);
}

function upsert(item) {
  let el = nodes.get(item.id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'obs-item';

    if (item.kind === 'image') {
      const img = document.createElement('img');
      img.src = item.url;
      el.appendChild(img);
    } else if (item.kind === 'video') {
      const vid = document.createElement('video');
      vid.src = item.url;
      vid.autoplay = true;
      vid.loop = item.loop !== false;
      vid.playsInline = true;
      vid.muted = Boolean(item.muted);
      vid.volume = item.volume ?? 0.8;
      vid.play().catch(() => {});
      el.appendChild(vid);
    } else if (item.kind === 'audio') {
      const aud = document.createElement('audio');
      aud.src = item.url;
      aud.autoplay = true;
      aud.muted = Boolean(item.muted);
      aud.volume = item.volume ?? 0.8;
      aud.play().catch(() => {});
      el.appendChild(aud);
    } else if (item.kind === 'text') {
      const box = document.createElement('div');
      box.className = 'obs-text';
      el.appendChild(box);
    } else if (item.kind === 'drawing') {
      el.appendChild(buildDrawingSvg(item));
    } else if (item.kind === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(item.videoId || '')) {
      el.classList.add('kind-youtube', 'yt-hidden');
      el.appendChild(buildYouTubeFrame(item));
    } else if (item.kind === 'widget' && item.code) {
      el.appendChild(buildSandboxedWidgetFrame(item.code));
    }

    root.appendChild(el);
    nodes.set(item.id, el);
  }

  if (item.kind === 'text') {
    const box = el.querySelector('.obs-text');
    box.textContent = item.text || '';
    box.style.color = item.textColor || '#ffffff';
    box.style.background = item.bgColor || 'transparent';
    // Font size is in 1920-wide pixels; scale with the stage like the studio board
    box.style.fontSize = `calc(var(--stage-w) * ${(item.fontSize || 42) / 1920})`;
  }

  el.style.left = `${item.x}%`;
  el.style.top = `${item.y}%`;
  el.style.width = `${item.width}%`;
  el.style.height = `${item.height}%`;
  el.style.zIndex = String(item.zIndex || 1);
  el.style.opacity = String(item.opacity ?? 1);
  el.style.transform = `rotate(${item.rotation || 0}deg)`;
  el.classList.toggle('flip-x', Boolean(item.flipX));

  if (item.kind === 'youtube') applyYouTube(el, item);

  const media = el.querySelector('video, audio');
  if (media) {
    media.muted = Boolean(item.muted);
    media.volume = item.volume ?? 0.8;
  }
}

// ---------- YouTube (YouTube's own embedded player; controlled with postMessage) ----------
const ytFrameToEl = new WeakMap();

window.addEventListener('message', (ev) => {
  if (ev.origin !== 'https://www.youtube-nocookie.com' && ev.origin !== 'https://www.youtube.com') return;
  let data;
  try {
    data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
  } catch {
    return;
  }
  if (!data || data.event !== 'infoDelivery' || !data.info) return;
  const state = data.info.playerState;
  if (typeof state !== 'number') return;

  for (const el of nodes.values()) {
    const frame = el.querySelector('.yt-frame');
    if (!frame || frame.contentWindow !== ev.source) continue;
    if (state === 1 && el._item?.playing) {
      // Playing: reveal clean video once YouTube frames start rolling
      clearTimeout(el._ytRevealTimer);
      el.classList.remove('yt-hidden');
    } else if (state === 0 || state === 2) {
      // Ended or paused: hide immediately so YouTube's pause/recommendations UI never shows on stream
      clearTimeout(el._ytRevealTimer);
      el.classList.add('yt-hidden');
      if (state === 0) ytCommand(frame, 'pauseVideo');
    }
    break;
  }
});

function ytPosition(item) {
  const elapsed = item.playing ? Math.max(0, (Date.now() - (item.playStartedAt || Date.now())) / 1000) : 0;
  return (item.playOffset || 0) + elapsed;
}

function buildYouTubeFrame(item) {
  const frame = document.createElement('iframe');
  const params = new URLSearchParams({
    enablejsapi: '1',
    autoplay: item.playing ? '1' : '0',
    controls: '0',
    fs: '0',
    modestbranding: '1',
    playsinline: '1',
    rel: '0',
    iv_load_policy: '3',
    disablekb: '1',
    start: String(Math.floor(ytPosition(item))),
    origin: location.origin,
  });
  frame.src = `https://www.youtube-nocookie.com/embed/${item.videoId}?${params}`;
  frame.allow = 'autoplay; encrypted-media';
  // YouTube refuses embeds without a referrer (the site sends no-referrer by default)
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.className = 'yt-frame';
  frame.addEventListener('load', () => {
    try {
      frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: item.id }), 'https://www.youtube-nocookie.com');
    } catch {}
    // Re-apply the current state once the player is ready
    const el = frame.parentElement;
    if (!el) return;
    ytFrameToEl.set(frame, el);
    // (commands sent before the player is ready are lost, so send them again)
    for (const delay of [600, 1600, 3200]) {
      setTimeout(() => {
        if (!el.isConnected) return;
        try {
          frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: item.id }), 'https://www.youtube-nocookie.com');
        } catch {}
        el.dataset.ytSound = '';
        if (delay === 600) {
          el.dataset.ytState = '';
        } else {
          ytCommand(frame, el._item?.playing ? 'playVideo' : 'pauseVideo'); // no seek: avoids jumps
        }
        applyYouTube(el, el._item);
      }, delay);
    }
  });
  return frame;
}

function ytCommand(frame, func, args = []) {
  frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube-nocookie.com');
}

function applyYouTube(el, item) {
  el._item = item;
  const frame = el.querySelector('iframe');
  if (!frame) return;
  if (!item.playing) {
    clearTimeout(el._ytRevealTimer);
    el.classList.add('yt-hidden');
  }
  const playKey = `${item.playing}|${item.playOffset}|${item.playStartedAt}`;
  if (el.dataset.ytState !== playKey) {
    el.dataset.ytState = playKey;
    ytCommand(frame, 'seekTo', [ytPosition(item), true]);
    ytCommand(frame, item.playing ? 'playVideo' : 'pauseVideo');
    if (item.playing) {
      clearTimeout(el._ytRevealTimer);
      el._ytRevealTimer = setTimeout(() => {
        if (el.isConnected && el._item?.playing) el.classList.remove('yt-hidden');
      }, 950);
    }
  }
  const soundKey = `${Boolean(item.muted)}|${item.volume ?? 0.8}`;
  if (el.dataset.ytSound !== soundKey) {
    el.dataset.ytSound = soundKey;
    ytCommand(frame, item.muted ? 'mute' : 'unMute');
    ytCommand(frame, 'setVolume', [Math.round((item.volume ?? 0.8) * 100)]);
  }
}

function remove(id) {
  const el = nodes.get(id);
  if (el) {
    el.remove();
    nodes.delete(id);
  }
}

function clearAll() {
  for (const el of nodes.values()) el.remove();
  nodes.clear();
}

if (roomId && token) {
  new RoomSocket({
    roomId,
    token,
    name: 'OBS',
    // Lets the studio warn when OBS keeps an old cached copy of this page (see OVERLAY_VERSION in room.ts)
    extraParams: { v: 7 },
    onMessage: (msg) => {
      switch (msg.type) {
        case 'sync':
          clearAll();
          for (const item of msg.stage || []) upsert(item);
          chatWidget.applyConfig(msg.settings?.chat);
          break;
        case 'stage:added':
        case 'stage:updated':
          upsert(msg.item);
          break;
        case 'stage:removed':
          remove(msg.id);
          break;
        case 'room:settings':
          if (msg.stage) {
            const ids = new Set(msg.stage.map((i) => i.id));
            for (const id of Array.from(nodes.keys())) {
              if (!ids.has(id)) remove(id);
            }
            for (const item of msg.stage) upsert(item);
          }
          if (msg.settings?.chat) chatWidget.applyConfig(msg.settings.chat);
          break;
        case 'chat:test':
          chatWidget.pushMessage(msg);
          break;
        case 'alert:fired':
          if (msg.alert) showBroadcastAlert(msg.alert);
          break;
        case 'room:panic':
          clearAll();
          alertLayer.innerHTML = '';
          chatWidget.clear();
          break;
      }
    },
  });
}
