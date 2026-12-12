export function showToast(msg, ms = 2200) {
  let el = document.getElementById('ss-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ss-toast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), ms);
}

export function copyText(text, label = 'Enlace copiado') {
  navigator.clipboard.writeText(text).then(
    () => showToast(label),
    () => showToast('No se pudo copiar automáticamente')
  );
}

/**
 * Compress static images (PNG/JPEG/WebP) larger than 1920px to WebP client-side.
 * Keeps GIFs, videos, and audio untouched.
 */
export async function prepareFileForUpload(file) {
  const result = { file, aspectRatio: 16 / 9 };

  if (file.type.startsWith('image/')) {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = imgUrl;
      });
      result.aspectRatio = img.naturalWidth / Math.max(1, img.naturalHeight);

      // Leave GIFs untouched to preserve animation
      if (file.type !== 'image/gif' && (file.size > 450 * 1024 || img.naturalWidth > 1920 || img.naturalHeight > 1080)) {
        const maxW = 1920;
        const maxH = 1080;
        const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const blob = await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.86));
        if (blob && blob.size < file.size) {
          const baseName = file.name.replace(/\.[^.]+$/, '');
          result.file = new File([blob], `${baseName}.webp`, { type: 'image/webp' });
        }
      }
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  } else if (file.type.startsWith('video/')) {
    const vidUrl = URL.createObjectURL(file);
    try {
      const dims = await new Promise((resolve) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.onloadedmetadata = () => resolve({ w: v.videoWidth, h: v.videoHeight });
        v.onerror = () => resolve({ w: 16, h: 9 });
        v.src = vidUrl;
      });
      result.aspectRatio = dims.w / Math.max(1, dims.h);
    } finally {
      URL.revokeObjectURL(vidUrl);
    }
  }

  return result;
}

export async function uploadMedia({ roomId, token, file, sender, autoSpawn = false }) {
  const prepared = await prepareFileForUpload(file);
  const form = new FormData();
  form.append('token', token);
  form.append('sender', sender || 'Mod');
  form.append('autoSpawn', String(Boolean(autoSpawn)));
  form.append('aspectRatio', String(prepared.aspectRatio));
  form.append('file', prepared.file);

  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/upload`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error al subir (${res.status})`);
  }
  return data;
}

export async function sendTextMeme({ roomId, token, text, sender, textColor, bgColor, autoSpawn = false }) {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, text, sender, textColor, bgColor, autoSpawn }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error al enviar texto (${res.status})`);
  }
  return data;
}

/**
 * Reconnecting WebSocket client for StreamStage rooms.
 */
export class RoomSocket {
  constructor({ roomId, token, name, onMessage, onStatus }) {
    this.roomId = roomId;
    this.token = token;
    this.name = name || '';
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.ws = null;
    this.closed = false;
    this.retryMs = 800;
    this.pingTimer = null;
    this.connect();
  }

  connect() {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams({ token: this.token, name: this.name });
    const url = `${proto}//${location.host}/ws/${encodeURIComponent(this.roomId)}?${qs}`;

    this.onStatus?.('connecting');
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.retryMs = 800;
      this.onStatus?.('connected');
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25000);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'pong') return;
        this.onMessage?.(msg);
      } catch {
        // ignore invalid frames
      }
    };

    ws.onclose = (ev) => {
      clearInterval(this.pingTimer);
      if (ev.code === 4001) {
        this.closed = true;
        this.onStatus?.('revoked');
        return;
      }
      this.onStatus?.('disconnected');
      if (!this.closed) {
        setTimeout(() => this.connect(), this.retryMs);
        this.retryMs = Math.min(8000, this.retryMs * 1.5);
      }
    };

    ws.onerror = () => {
      try { ws.close(); } catch {}
    };
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  destroy() {
    this.closed = true;
    clearInterval(this.pingTimer);
    try { this.ws?.close(); } catch {}
  }
}

/**
 * Interactive 16:9 Stage Controller (used by Studio and by Mod Panel when Mods Live is ON).
 */
export class InteractiveStage {
  constructor({ canvasEl, canEdit, onUpdate, onRemove, onSelect, onDropTrayItem, onDropLocalFile }) {
    this.canvasEl = canvasEl;
    this.canEdit = canEdit;
    this.onUpdate = onUpdate;
    this.onRemove = onRemove;
    this.onSelect = onSelect;
    this.onDropTrayItem = onDropTrayItem;
    this.onDropLocalFile = onDropLocalFile;

    this.items = new Map();
    this.nodes = new Map();
    this.selectedId = null;
    this.lastEmit = 0;

    this.setupCanvasEvents();
  }

  setCanEdit(flag) {
    this.canEdit = flag;
    if (!flag) this.select(null);
    this.renderAll();
  }

  setItems(list) {
    this.items = new Map(list.map((i) => [i.id, i]));
    if (this.selectedId && !this.items.has(this.selectedId)) {
      this.select(null);
    }
    this.renderAll();
  }

  upsertItem(item) {
    this.items.set(item.id, item);
    this.renderItem(item);
    if (this.selectedId === item.id) {
      this.onSelect?.(item);
    }
  }

  removeItem(id) {
    this.items.delete(id);
    const node = this.nodes.get(id);
    if (node) {
      node.remove();
      this.nodes.delete(id);
    }
    if (this.selectedId === id) {
      this.select(null);
    }
  }

  clearAll() {
    this.items.clear();
    for (const node of this.nodes.values()) node.remove();
    this.nodes.clear();
    this.select(null);
  }

  select(id) {
    this.selectedId = id;
    for (const [itemId, node] of this.nodes.entries()) {
      node.classList.toggle('selected', itemId === id && this.canEdit);
      this.syncHandles(node, itemId === id && this.canEdit);
    }
    this.onSelect?.(id ? this.items.get(id) ?? null : null);
  }

  setupCanvasEvents() {
    this.canvasEl.addEventListener('pointerdown', (e) => {
      if (e.target === this.canvasEl) {
        this.select(null);
      }
    });

    // Drop tray item OR local file directly onto the stage
    this.canvasEl.addEventListener('dragover', (e) => {
      if (!this.canEdit) return;
      e.preventDefault();
      this.canvasEl.classList.add('drag-over');
    });

    this.canvasEl.addEventListener('dragleave', () => {
      this.canvasEl.classList.remove('drag-over');
    });

    this.canvasEl.addEventListener('drop', (e) => {
      this.canvasEl.classList.remove('drag-over');
      if (!this.canEdit) return;
      e.preventDefault();
      const rect = this.canvasEl.getBoundingClientRect();
      const xPct = ((e.clientX - rect.left) / rect.width) * 100;
      const yPct = ((e.clientY - rect.top) / rect.height) * 100;

      const trayId = e.dataTransfer?.getData('text/x-streamstage-tray');
      if (trayId) {
        this.onDropTrayItem?.(trayId, xPct, yPct);
        return;
      }

      const file = e.dataTransfer?.files?.[0];
      if (file) {
        this.onDropLocalFile?.(file);
      }
    });
  }

  renderAll() {
    // Remove stale DOM nodes
    for (const [id, node] of this.nodes.entries()) {
      if (!this.items.has(id)) {
        node.remove();
        this.nodes.delete(id);
      }
    }
    for (const item of this.items.values()) {
      this.renderItem(item);
    }
  }

  renderItem(item) {
    let node = this.nodes.get(item.id);
    if (!node) {
      node = document.createElement('div');
      node.className = 'stage-item';
      node.dataset.id = item.id;

      if (item.kind === 'image') {
        const img = document.createElement('img');
        img.src = item.url;
        img.draggable = false;
        node.appendChild(img);
      } else if (item.kind === 'video') {
        const vid = document.createElement('video');
        vid.src = item.url;
        vid.autoplay = true;
        vid.loop = item.loop !== false;
        vid.muted = true; // Studio preview muted by default to avoid double echo with OBS
        vid.playsInline = true;
        node.appendChild(vid);
      } else if (item.kind === 'audio') {
        const box = document.createElement('div');
        box.className = 'stage-audio-box';
        box.textContent = `🔊 ${item.name}`;
        node.appendChild(box);
      } else if (item.kind === 'text') {
        const box = document.createElement('div');
        box.className = 'stage-text-box';
        box.textContent = item.text || '';
        box.style.color = item.textColor || '#ffffff';
        box.style.background = item.bgColor || 'transparent';
        box.style.fontSize = `${Math.max(12, Math.round((item.fontSize || 42) * 0.45))}px`;
        node.appendChild(box);
      }

      this.attachItemInteractions(node, item.id);
      this.canvasEl.appendChild(node);
      this.nodes.set(item.id, node);
    }

    node.style.left = `${item.x}%`;
    node.style.top = `${item.y}%`;
    node.style.width = `${item.width}%`;
    node.style.height = `${item.height}%`;
    node.style.zIndex = String(item.zIndex || 1);
    node.style.opacity = String(item.opacity ?? 1);
    node.style.transform = `rotate(${item.rotation || 0}deg)`;
    node.style.cursor = this.canEdit ? 'grab' : 'default';

    const isSelected = this.selectedId === item.id && this.canEdit;
    node.classList.toggle('selected', isSelected);
    this.syncHandles(node, isSelected);
  }

  syncHandles(node, show) {
    const existing = node.querySelectorAll('.handle-resize, .handle-rotate, .handle-delete');
    if (!show) {
      existing.forEach((el) => el.remove());
      return;
    }
    if (existing.length > 0) return;

    const id = node.dataset.id;

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'handle-delete';
    del.title = 'Quitar del directo';
    del.textContent = '×';
    del.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onRemove?.(id);
    });

    const resize = document.createElement('div');
    resize.className = 'handle-resize';
    resize.title = 'Redimensionar';
    this.attachResize(resize, id);

    const rotate = document.createElement('div');
    rotate.className = 'handle-rotate';
    rotate.title = 'Rotar';
    this.attachRotate(rotate, id);

    node.append(del, resize, rotate);
  }

  emitThrottled(id, patch, commit = false) {
    const now = performance.now();
    if (!commit && now - this.lastEmit < 22) return; // ~45fps smooth sync
    this.lastEmit = now;
    this.onUpdate?.(id, patch, commit);
  }

  attachItemInteractions(node, id) {
    node.addEventListener('pointerdown', (e) => {
      if (!this.canEdit) return;
      if (e.target.closest('.handle-resize, .handle-rotate, .handle-delete')) return;
      e.stopPropagation();

      this.select(id);
      const item = this.items.get(id);
      if (!item) return;

      // Bring to front on click
      this.onUpdate?.(id, { zIndex: -1 }, true);

      const rect = this.canvasEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = item.x;
      const origY = item.y;

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;
        item.x = origX + dxPct;
        item.y = origY + dyPct;
        node.style.left = `${item.x}%`;
        node.style.top = `${item.y}%`;
        this.emitThrottled(id, { x: item.x, y: item.y }, false);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        this.emitThrottled(id, { x: item.x, y: item.y }, true);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  attachResize(handle, id) {
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const item = this.items.get(id);
      const node = this.nodes.get(id);
      if (!item || !node) return;

      const rect = this.canvasEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origW = item.width;
      const origH = item.height;
      const ratio = origW / Math.max(1, origH);

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;
        const nextW = Math.max(5, Math.min(110, origW + dxPct));
        const nextH = ev.shiftKey
          ? Math.max(5, Math.min(110, origH + dyPct))
          : Math.max(5, Math.min(110, nextW / ratio));

        item.width = nextW;
        item.height = nextH;
        node.style.width = `${item.width}%`;
        node.style.height = `${item.height}%`;
        this.emitThrottled(id, { width: item.width, height: item.height }, false);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        this.emitThrottled(id, { width: item.width, height: item.height }, true);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  attachRotate(handle, id) {
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const item = this.items.get(id);
      const node = this.nodes.get(id);
      if (!item || !node) return;

      const box = node.getBoundingClientRect();
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;

      const onMove = (ev) => {
        const angle = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
        item.rotation = Math.round(angle);
        node.style.transform = `rotate(${item.rotation}deg)`;
        this.emitThrottled(id, { rotation: item.rotation }, false);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        this.emitThrottled(id, { rotation: item.rotation }, true);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }
}
