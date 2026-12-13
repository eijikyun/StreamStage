import { RoomSocket, buildDrawingSvg } from '/shared.js';

const params = new URLSearchParams(location.search);
const roomId = params.get('room');
const token = params.get('token');
const root = document.getElementById('root');
const alertLayer = document.getElementById('alertLayer');
const nodes = new Map();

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

  const media = el.querySelector('video, audio');
  if (media) {
    media.muted = Boolean(item.muted);
    media.volume = item.volume ?? 0.8;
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
    extraParams: { v: 2 },
    onMessage: (msg) => {
      switch (msg.type) {
        case 'sync':
          clearAll();
          for (const item of msg.stage || []) upsert(item);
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
          break;
        case 'alert:fired':
          if (msg.alert) showBroadcastAlert(msg.alert);
          break;
        case 'room:panic':
          clearAll();
          alertLayer.innerHTML = '';
          break;
      }
    },
  });
}
