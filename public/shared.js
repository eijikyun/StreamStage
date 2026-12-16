const MOON_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
const SUN_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

function syncBrandLogos(isDark) {
  const src = isDark ? '/logo-dark.svg' : '/logo.svg';
  document.querySelectorAll('img[src="/logo.svg"], img[src="/logo-dark.svg"]').forEach((img) => {
    img.setAttribute('src', src);
  });
}

export function initThemeToggle(btnEl) {
  const saved = localStorage.getItem('streamtray_theme') || 'light';
  document.documentElement.dataset.theme = saved;
  syncBrandLogos(saved === 'dark');
  if (!btnEl) return;

  const renderIcon = () => {
    const isDark = document.documentElement.dataset.theme === 'dark';
    btnEl.innerHTML = isDark ? SUN_SVG : MOON_SVG;
    btnEl.title = isDark ? 'Cambiar a tema claro' : 'Cambiar a modo oscuro';
    btnEl.setAttribute('aria-label', btnEl.title);
    syncBrandLogos(isDark);
  };

  renderIcon();
  btnEl.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    document.documentElement.style.backgroundColor = next === 'dark' ? '#050506' : '';
    document.documentElement.style.colorScheme = next;
    localStorage.setItem('streamtray_theme', next);
    renderIcon();
  });
}

async function compressAvatarFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen'));
      el.src = url;
    });
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    // Center-crop square
    const side = Math.min(img.naturalWidth || size, img.naturalHeight || size);
    const sx = ((img.naturalWidth || size) - side) / 2;
    const sy = ((img.naturalHeight || size) - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    let dataUrl = canvas.toDataURL('image/webp', 0.84);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    }
    if (dataUrl.length > 64000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function openProfileModal({ name = '', avatarUrl = null, email = '', onUpdated } = {}) {
  document.getElementById('stProfileModal')?.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'stProfileModal';
  backdrop.className = 'modal-backdrop open';

  const modal = document.createElement('div');
  modal.className = 'modal profile-modal';

  const head = document.createElement('div');
  head.style.display = 'flex';
  head.style.alignItems = 'center';
  head.style.justifyContent = 'space-between';
  const title = document.createElement('h3');
  title.textContent = 'Personalizar perfil';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-icon btn-sm';
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', 'Cerrar');
  head.append(title, closeBtn);

  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '16px';

  // Avatar preview + upload controls
  const avatarRow = document.createElement('div');
  avatarRow.className = 'profile-avatar-row';

  const avatarWrap = document.createElement('div');
  avatarWrap.className = 'profile-avatar-preview';
  const previewImg = document.createElement('img');
  previewImg.alt = 'Foto de perfil';
  const previewInitials = document.createElement('span');
  previewInitials.className = 'profile-avatar-initials';
  avatarWrap.append(previewImg, previewInitials);

  let pendingAvatar = undefined; // undefined = unchanged, string = new dataUrl, null = reset
  const renderPreview = (src, currentName) => {
    if (src) {
      previewImg.src = src;
      previewImg.style.display = 'block';
      previewInitials.style.display = 'none';
    } else {
      previewImg.style.display = 'none';
      previewInitials.style.display = 'flex';
      previewInitials.textContent = (currentName || 'U').trim().slice(0, 2).toUpperCase();
    }
  };
  renderPreview(avatarUrl, name);

  const avatarActions = document.createElement('div');
  avatarActions.style.display = 'flex';
  avatarActions.style.flexDirection = 'column';
  avatarActions.style.gap = '6px';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/png,image/jpeg,image/webp';
  fileInput.hidden = true;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '8px';
  btnRow.style.flexWrap = 'wrap';

  const pickBtn = document.createElement('button');
  pickBtn.type = 'button';
  pickBtn.className = 'btn btn-sm';
  pickBtn.textContent = 'Cambiar foto';
  pickBtn.onclick = () => fileInput.click();

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn-ghost btn-sm';
  removeBtn.textContent = 'Quitar foto';
  removeBtn.style.display = avatarUrl ? 'inline-flex' : 'none';
  removeBtn.onclick = () => {
    pendingAvatar = null;
    renderPreview(null, nameInput.value);
    removeBtn.style.display = 'none';
  };

  const hint = document.createElement('div');
  hint.style.fontSize = '11.5px';
  hint.style.color = 'var(--muted)';
  hint.textContent = 'JPG, PNG o WebP. Se recorta y ajusta automáticamente.';

  btnRow.append(pickBtn, removeBtn);
  avatarActions.append(btnRow, hint, fileInput);
  avatarRow.append(avatarWrap, avatarActions);

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressAvatarFile(file);
      pendingAvatar = dataUrl;
      renderPreview(dataUrl, nameInput.value);
      removeBtn.style.display = 'inline-flex';
    } catch (err) {
      showToast(err.message || 'No se pudo procesar la foto', 3000);
    }
  });

  // Name input
  const nameField = document.createElement('div');
  const labelRow = document.createElement('div');
  labelRow.style.display = 'flex';
  labelRow.style.justifyContent = 'space-between';
  labelRow.style.alignItems = 'center';
  const nameLabel = document.createElement('label');
  nameLabel.className = 'field-label';
  nameLabel.textContent = 'Nombre visible';
  nameLabel.htmlFor = 'stProfileNameInput';
  const counter = document.createElement('span');
  counter.style.fontSize = '11px';
  counter.style.color = 'var(--muted)';
  labelRow.append(nameLabel, counter);

  const nameInput = document.createElement('input');
  nameInput.id = 'stProfileNameInput';
  nameInput.className = 'input';
  nameInput.type = 'text';
  nameInput.minLength = 2;
  nameInput.maxLength = 32;
  nameInput.required = true;
  nameInput.value = name || '';
  nameInput.placeholder = 'Tu nombre en pantalla';
  const syncCounter = () => {
    counter.textContent = `${nameInput.value.trim().length} / 32`;
    if (pendingAvatar === null || (!avatarUrl && pendingAvatar === undefined)) {
      previewInitials.textContent = (nameInput.value || 'U').trim().slice(0, 2).toUpperCase();
    }
  };
  syncCounter();
  nameInput.addEventListener('input', syncCounter);
  nameField.append(labelRow, nameInput);

  if (email) {
    const emailNote = document.createElement('div');
    emailNote.style.fontSize = '12px';
    emailNote.style.color = 'var(--muted)';
    emailNote.textContent = `Cuenta: ${email}`;
    form.append(avatarRow, nameField, emailNote);
  } else {
    form.append(avatarRow, nameField);
  }

  // Footer actions
  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.justifyContent = 'flex-end';
  actions.style.gap = '8px';
  actions.style.marginTop = '4px';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-ghost';
  cancelBtn.textContent = 'Cancelar';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Guardar cambios';

  actions.append(cancelBtn, saveBtn);
  form.append(actions);

  modal.append(head, form);
  backdrop.append(modal);
  document.body.append(backdrop);

  const close = () => {
    window.removeEventListener('keydown', onEsc);
    backdrop.remove();
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') close();
  };
  window.addEventListener('keydown', onEsc);
  closeBtn.onclick = close;
  cancelBtn.onclick = close;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const trimmed = nameInput.value.trim();
    if (trimmed.length < 2) {
      showToast('Escribe al menos 2 caracteres', 2600);
      return;
    }
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';
    try {
      const body = { name: trimmed };
      if (pendingAvatar === null) body.resetAvatar = true;
      else if (typeof pendingAvatar === 'string') body.avatarUrl = pendingAvatar;

      const res = await fetch('/api/auth/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el perfil');
      showToast('Perfil actualizado');
      onUpdated?.(data.user || { name: trimmed, avatarUrl: pendingAvatar === undefined ? avatarUrl : pendingAvatar });
      close();
    } catch (err) {
      showToast(err.message, 3200);
      saveBtn.disabled = false;
      saveBtn.textContent = 'Guardar cambios';
    }
  });

  nameInput.focus();
  nameInput.select();
}

export function promptRenameUser(currentName, onRenamed) {
  openProfileModal({
    name: currentName,
    onUpdated: (user) => onRenamed?.(user.name, user.avatarUrl),
  });
}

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

/**
 * Build a strictly isolated iframe for purely visual HTML/CSS/SVG/Canvas code widgets.
 * - Opaque origin (sandbox="allow-scripts" WITHOUT allow-same-origin) blocks cookies, storage, and parent DOM.
 * - Inner CSP blocks ALL network requests (fetch, XHR, WebSocket, external images/scripts).
 */
export function buildSandboxedWidgetFrame(code) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('allowtransparency', 'true');
  frame.referrerPolicy = 'no-referrer';
  frame.className = 'widget-frame';
  frame.title = 'Recurso visual';
  frame.srcdoc =
    '<!doctype html><html><head><meta charset="utf-8" />' +
    '<meta name="color-scheme" content="light" />' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:; font-src data:;" />' +
    '<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent !important;color-scheme:light;font-family:system-ui,-apple-system,sans-serif;}</style>' +
    '</head><body>' +
    String(code || '') +
    '</body></html>';
  return frame;
}

export function copyText(text, label = 'Enlace copiado') {
  navigator.clipboard.writeText(text).then(
    () => showToast(label),
    () => showToast('No se pudo copiar automáticamente')
  );
}

/**
 * Client-side video compressor for large videos (>19 MB, the Pro limit is 20 MB) using Canvas + MediaRecorder.
 * Scales down to max 960px wide and encodes WebM at ~1.4 Mbps with audio preserved.
 */
async function compressVideoIfNeeded(file, targetBytes = 19 * 1024 * 1024) {
  if (!file.type.startsWith('video/') || file.size <= targetBytes) return file;
  if (typeof MediaRecorder === 'undefined') return file;

  const mimeCandidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ];
  const recMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
  if (!recMime) return file;

  showToast('Comprimiendo video antes de subir...', 8000);
  const srcUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.src = srcUrl;
    video.muted = false;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = reject;
    });

    // Skip client re-encode for very long videos (>35s) to keep it fast
    if (!Number.isFinite(video.duration) || video.duration > 35) {
      return file;
    }

    const maxW = 960;
    const scale = Math.min(1, maxW / Math.max(1, video.videoWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round((video.videoWidth * scale) / 2) * 2);
    canvas.height = Math.max(2, Math.round((video.videoHeight * scale) / 2) * 2);
    const ctx = canvas.getContext('2d');

    const canvasStream = canvas.captureStream(24);
    const tracks = [...canvasStream.getVideoTracks()];

    // Try capturing audio track if browser supports captureStream on <video>
    try {
      const vidStream = video.captureStream ? video.captureStream() : video.mozCaptureStream?.();
      if (vidStream) {
        for (const t of vidStream.getAudioTracks()) tracks.push(t);
      }
    } catch {
      // Proceed with video-only if audio capture is restricted
    }

    const combined = new MediaStream(tracks);
    const bitrate = Math.min(1_500_000, Math.max(450_000, Math.floor((targetBytes * 7) / Math.max(1, video.duration))));
    const recorder = new MediaRecorder(combined, { mimeType: recMime, videoBitsPerSecond: bitrate });
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const done = new Promise((resolve) => {
      recorder.onstop = resolve;
    });

    let rafId = 0;
    const drawFrame = () => {
      if (video.paused || video.ended) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      rafId = requestAnimationFrame(drawFrame);
    };

    video.muted = true; // Keep silent during background re-encode
    recorder.start(250);
    await video.play();
    drawFrame();

    await new Promise((resolve) => {
      video.onended = resolve;
      setTimeout(resolve, Math.min(38000, Math.ceil(video.duration * 1000) + 1500));
    });

    cancelAnimationFrame(rafId);
    if (recorder.state !== 'inactive') recorder.stop();
    await done;

    const blob = new Blob(chunks, { type: 'video/webm' });
    if (blob.size > 0 && blob.size < file.size) {
      const baseName = file.name.replace(/\.[^.]+$/, '');
      return new File([blob], `${baseName}.webm`, { type: 'video/webm' });
    }
    return file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

/**
 * Compress static images (PNG/JPEG/WebP) and large videos client-side before upload.
 * Keeps GIFs untouched so animations stay intact.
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
    result.file = await compressVideoIfNeeded(file);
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

// --- GIFs by link (like Discord): Tenor, Giphy and Imgur links are sent as GIFs, nothing is uploaded ---
const GIF_LINK_RE = /^https:\/\/((www\.)?(tenor|giphy|imgur)\.com|media\d?\.tenor\.com|c\.tenor\.com|media\d?\.giphy\.com|i\.giphy\.com|i\.imgur\.com)\/\S+$/i;

export function looksLikeGifLink(text) {
  return GIF_LINK_RE.test(String(text || '').trim());
}

function measureImage(url, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const img = new Image();
    const done = (ratio) => {
      clearTimeout(timer);
      resolve(ratio);
    };
    const timer = setTimeout(() => done(1), timeoutMs);
    img.onload = () => done(img.naturalWidth / Math.max(1, img.naturalHeight));
    img.onerror = () => done(null);
    img.referrerPolicy = 'no-referrer';
    img.src = url;
  });
}

export async function sendGifLink({ roomId, token, url, sender, autoSpawn = false }) {
  const resolveRes = await fetch('/api/gif-resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const resolved = await resolveRes.json().catch(() => ({}));
  if (!resolveRes.ok) throw new Error(resolved.error || 'No se pudo leer ese enlace');
  const aspectRatio = await measureImage(resolved.url);
  if (aspectRatio === null) throw new Error('No se pudo cargar ese GIF');
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/gif`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, url: resolved.url, sender, autoSpawn, aspectRatio }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error al enviar el GIF (${res.status})`);
  return data;
}

// --- YouTube by link: OBS plays it with YouTube's player, nothing is uploaded ---
const YT_LINK_RE = /^https:\/\/((www\.|m\.|music\.)?youtube\.com\/(watch\?|shorts\/|live\/|embed\/)|youtu\.be\/)\S+$/i;

export function looksLikeYouTubeLink(text) {
  return YT_LINK_RE.test(String(text || '').trim());
}

export async function sendYouTubeLink({ roomId, token, url, sender, autoSpawn = false }) {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/youtube`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, url, sender, autoSpawn }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error al enviar el vídeo (${res.status})`);
  return data;
}

// Board copy of a YouTube video: always muted (the sound comes only from OBS),
// follows the same play/pause/position as the overlay.
function boardYtPosition(item) {
  const elapsed = item.playing ? Math.max(0, (Date.now() - (item.playStartedAt || Date.now())) / 1000) : 0;
  return (item.playOffset || 0) + elapsed;
}

function boardYtCommand(frame, func, args = []) {
  frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube-nocookie.com');
}

const boardYtEndedHandlers = new Map(); // window -> () => void

window.addEventListener('message', (ev) => {
  if (ev.origin !== 'https://www.youtube-nocookie.com' && ev.origin !== 'https://www.youtube.com') return;
  let data;
  try {
    data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
  } catch {
    return;
  }
  if (data?.event === 'infoDelivery' && data.info?.playerState === 0) {
    const cb = boardYtEndedHandlers.get(ev.source);
    if (cb) cb();
  }
});

function buildBoardYouTubeFrame(item, host, onEnded) {
  const frame = document.createElement('iframe');
  const params = new URLSearchParams({
    enablejsapi: '1',
    autoplay: item.playing ? '1' : '0',
    mute: '1',
    controls: '0',
    fs: '0',
    modestbranding: '1',
    playsinline: '1',
    rel: '0',
    iv_load_policy: '3',
    disablekb: '1',
    start: String(Math.floor(boardYtPosition(item))),
    origin: location.origin,
  });
  frame.src = `https://www.youtube-nocookie.com/embed/${item.videoId}?${params}`;
  frame.allow = 'autoplay; encrypted-media';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.tabIndex = -1;
  frame.title = item.name || 'YouTube';
  frame.className = 'yt-board-frame';
  frame.addEventListener('load', () => {
    if (frame.contentWindow && onEnded) {
      boardYtEndedHandlers.set(frame.contentWindow, () => {
        if (frame.isConnected && host._ytItem?.playing) onEnded(host._ytItem.id);
      });
    }
    try {
      frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: item.id }), 'https://www.youtube-nocookie.com');
    } catch {}
    for (const delay of [700, 1800, 3500]) {
      setTimeout(() => {
        if (!frame.isConnected) return;
        try {
          frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: item.id }), 'https://www.youtube-nocookie.com');
        } catch {}
        boardYtCommand(frame, 'mute');
        if (delay === 700) host.dataset.ytState = '';
        else boardYtCommand(frame, host._ytItem?.playing ? 'playVideo' : 'pauseVideo');
        applyBoardYouTube(host, host._ytItem);
      }, delay);
    }
  });
  return frame;
}

function applyBoardYouTube(host, item) {
  if (!item) return;
  host._ytItem = item;
  const frame = host.querySelector('.yt-board-frame');
  if (!frame) return;
  const key = `${item.playing}|${item.playOffset}|${item.playStartedAt}`;
  if (host.dataset.ytState === key) return;
  host.dataset.ytState = key;
  boardYtCommand(frame, 'mute');
  boardYtCommand(frame, 'seekTo', [boardYtPosition(item), true]);
  boardYtCommand(frame, item.playing ? 'playVideo' : 'pauseVideo');
}

/** Tray/queue preview of a YouTube item: thumbnail with a play badge */
export function youtubePreview(item) {
  const box = document.createElement('div');
  box.className = 'yt-preview';
  if (/^[A-Za-z0-9_-]{11}$/.test(item.videoId || '')) {
    const img = document.createElement('img');
    img.src = `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`;
    img.alt = '';
    img.draggable = false;
    img.referrerPolicy = 'no-referrer';
    box.appendChild(img);
  }
  const badge = document.createElement('span');
  badge.className = 'yt-badge';
  badge.textContent = '▶ YouTube';
  box.appendChild(badge);
  box.title = item.name || 'YouTube';
  return box;
}

export async function sendTextMeme({ roomId, token, text, sender, textColor, bgColor, autoSpawn = false }) {
  // A pasted YouTube link becomes a video (played from YouTube, nothing uploaded)
  if (looksLikeYouTubeLink(text)) {
    return sendYouTubeLink({ roomId, token, url: text.trim(), sender, autoSpawn });
  }
  // A pasted Tenor/Giphy/Imgur link becomes a GIF instead of text
  if (looksLikeGifLink(text)) {
    return sendGifLink({ roomId, token, url: text.trim(), sender, autoSpawn });
  }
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
 * Make any floating panel smoothly draggable within the viewport by its header bar.
 */
export function makePanelDraggable(panelEl, handleEl) {
  handleEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const rect = panelEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    const onMove = (ev) => {
      const nextLeft = Math.max(8, Math.min(window.innerWidth - rect.width - 8, ev.clientX - offsetX));
      const nextTop = Math.max(8, Math.min(window.innerHeight - 40, ev.clientY - offsetY));
      panelEl.style.left = `${nextLeft}px`;
      panelEl.style.top = `${nextTop}px`;
      panelEl.style.right = 'auto';
      panelEl.style.bottom = 'auto';
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

export const RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

/**
 * Reconnecting WebSocket client for StreamStage rooms.
 */
export class RoomSocket {
  constructor({ roomId, token, name, email, onMessage, onStatus, extraParams }) {
    this.extraParams = extraParams || {};
    this.roomId = roomId;
    this.token = token;
    this.name = name || '';
    this.email = email || '';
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
    if (this.email) qs.set('email', this.email);
    for (const [k, v] of Object.entries(this.extraParams)) qs.set(k, String(v));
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
      if (ev.code === 4001 || ev.code === 4003 || ev.code === 4004) {
        this.closed = true;
        this.onStatus?.(ev.code === 4003 ? 'removed' : ev.code === 4004 ? 'deleted' : 'revoked');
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
 * SVG for a pen drawing. Points are x,y pairs 0..1000 inside the item box; the stroke
 * width is a % of the stage width (--stage-w), so it looks the same on the board and in OBS.
 */
export function buildDrawingSvg(item) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 1000 1000');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'drawing-svg');
  const line = document.createElementNS(ns, 'polyline');
  const pts = Array.isArray(item.points) ? item.points : [];
  let attr = '';
  for (let i = 0; i + 1 < pts.length; i += 2) attr += `${Number(pts[i]) || 0},${Number(pts[i + 1]) || 0} `;
  line.setAttribute('points', attr);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', /^#[0-9a-f]{6}$/i.test(item.strokeColor || '') ? item.strokeColor : '#ffffff');
  line.setAttribute('stroke-linecap', 'round');
  line.setAttribute('stroke-linejoin', 'round');
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  line.style.strokeWidth = `calc(var(--stage-w, 1920px) * ${(Number(item.strokeWidth) || 0.4) / 100})`;
  svg.appendChild(line);
  return svg;
}

/**
 * Interactive 16:9 Stage Controller (used by Studio and by Mod Panel when Mods Live is ON).
 */
export class InteractiveStage {
  constructor({ canvasEl, canEdit, onUpdate, onRemove, onSelect, onDropTrayItem, onDropLocalFile, onCursorMove, onDraw, onAddText, onRestore, onMediaControl }) {
    this.canvasEl = canvasEl;
    this.canEdit = canEdit;
    this.onUpdate = onUpdate;
    this.onRemove = onRemove;
    this.onSelect = onSelect;
    this.onDropTrayItem = onDropTrayItem;
    this.onDropLocalFile = onDropLocalFile;
    this.onCursorMove = onCursorMove;
    this.onDraw = onDraw;
    this.onAddText = onAddText;
    this.onRestore = onRestore;
    this.onMediaControl = onMediaControl;
    // Undo/redo of this user's own board actions
    this.undoStack = [];
    this.redoStack = [];
    this.pendingReqs = new Set(); // requests whose new item should enter the history
    this.localEditAt = new Map(); // id -> time of this user's last committed edit
    this.tool = 'select'; // select | pen | text
    this.penColor = '#ef4444';
    this.penWidth = 0.5; // % of the stage width

    this.items = new Map();
    this.nodes = new Map();
    this.remoteCursors = new Map(); // clientId -> { el, timer }
    this.selectedId = null;
    this.draggingId = null;
    this.lastEmit = 0;
    this.lastCursorEmit = 0;

    this.setupCanvasEvents();
    this.setupStageWidthVar();
    if (onDraw || onAddText) this.setupBoardTools();
  }

  // --stage-w lets drawings and text scale with the board, exactly like in OBS
  setupStageWidthVar() {
    const apply = () => this.canvasEl.style.setProperty('--stage-w', `${this.canvasEl.clientWidth}px`);
    apply();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(apply).observe(this.canvasEl);
  }

  // --- Board tools: move, pen and text (only shown to whoever can edit the board) ---
  setupBoardTools() {
    const desk = this.canvasEl.closest('.stage-desk') || this.canvasEl;
    const bar = document.createElement('div');
    bar.className = 'board-tools';
    const icons = {
      select: '<path d="M5 3l14 8-6 1.6L10 19z"/>',
      pen: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>',
      text: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
      eraser: '<path d="M7 21h10"/><path d="M5.5 14.5l7-7a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L13 19H9.5z"/><path d="M9 11l5.5 5.5"/>',
    };
    const labels = { select: 'Mover (V)', pen: 'Dibujar (B)', text: 'Escribir texto (T)', eraser: 'Borrar trazos (E)' };
    this.toolButtons = {};
    for (const tool of ['select', 'pen', 'text', 'eraser']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'board-tool';
      b.title = labels[tool];
      b.setAttribute('aria-label', labels[tool]);
      b.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[tool]}</svg>`;
      b.addEventListener('click', () => this.setTool(tool));
      this.toolButtons[tool] = b;
      bar.appendChild(b);
    }
    const sep0 = document.createElement('span');
    sep0.className = 'board-tools-sep';
    bar.appendChild(sep0);
    const histIcons = {
      undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
      redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>',
    };
    for (const [key, label] of [['undo', 'Deshacer (Ctrl+Z)'], ['redo', 'Rehacer (Ctrl+Y)']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'board-tool';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${histIcons[key]}</svg>`;
      b.addEventListener('click', () => (key === 'undo' ? this.undo() : this.redo()));
      this[`${key}Btn`] = b;
      bar.appendChild(b);
    }
    this.syncHistoryButtons();

    const flip = document.createElement('button');
    flip.type = 'button';
    flip.className = 'board-tool';
    flip.title = 'Voltear en espejo (H)';
    flip.setAttribute('aria-label', flip.title);
    flip.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 7L3 18h6z"/><path d="M15 7l6 11h-6z"/></svg>';
    flip.addEventListener('click', () => this.flipSelected());
    this.flipBtn = flip;
    bar.appendChild(flip);
    this.syncFlipButton();

    const sep = document.createElement('span');
    sep.className = 'board-tools-sep';
    bar.appendChild(sep);

    const color = document.createElement('input');
    color.type = 'color';
    color.value = this.penColor;
    color.className = 'board-color';
    color.title = 'Color';
    color.setAttribute('aria-label', 'Color');
    color.addEventListener('input', () => (this.penColor = color.value));
    bar.appendChild(color);

    const sizes = [
      [0.25, 'Fino'],
      [0.5, 'Medio'],
      [1.1, 'Grueso'],
    ];
    this.sizeButtons = [];
    for (const [w, label] of sizes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'board-tool board-size';
      b.title = `Trazo ${label.toLowerCase()}`;
      b.setAttribute('aria-label', b.title);
      const dot = document.createElement('span');
      dot.style.width = dot.style.height = `${Math.round(4 + w * 7)}px`;
      b.appendChild(dot);
      b.addEventListener('click', () => {
        this.penWidth = w;
        this.sizeButtons.forEach(([bw, bb]) => bb.classList.toggle('active', bw === w));
      });
      this.sizeButtons.push([w, b]);
      bar.appendChild(b);
    }
    this.sizeButtons.forEach(([bw, bb]) => bb.classList.toggle('active', bw === this.penWidth));

    desk.appendChild(bar);
    this.toolsBar = bar;
    this.setTool('select');
    this.toolsBar.hidden = !this.canEdit;

    document.addEventListener('keydown', (e) => {
      if (!this.canEdit) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          this.undo();
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          this.redo();
        }
        return;
      }
      if (e.altKey) return;
      if (key === 'v') this.setTool('select');
      else if (key === 'b' || key === 'p') this.setTool('pen');
      else if (key === 't') this.setTool('text');
      else if (key === 'e') this.setTool('eraser');
      else if (key === 'h') this.flipSelected();
      else if (key === 'escape') this.setTool('select');
    });
  }

  // ---------- Undo / redo ----------
  newReq() {
    const id = `r-${Math.random().toString(36).slice(2, 12)}`;
    this.pendingReqs.add(id);
    return id;
  }

  // Called for every stage:added; records the items this user created
  noteAdded(item, reqId) {
    if (!reqId || !this.pendingReqs.has(reqId)) return;
    this.pendingReqs.delete(reqId);
    this.record({ t: 'add', id: item.id });
  }

  record(entry) {
    this.undoStack.push(entry);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
    this.syncHistoryButtons();
  }

  snapshot(item) {
    return { x: item.x, y: item.y, width: item.width, height: item.height, rotation: item.rotation || 0, flipX: Boolean(item.flipX) };
  }

  recordUpdate(id, before) {
    this.localEditAt.set(id, performance.now());
    const item = this.items.get(id);
    if (!item) return;
    const after = this.snapshot(item);
    if (Object.keys(after).every((k) => after[k] === before[k])) return;
    this.record({ t: 'update', id, before, after });
  }

  removeWithHistory(id) {
    if (!this.items.has(id)) return;
    this.record({ t: 'remove', id });
    this.onRemove?.(id);
  }

  applyPatch(id, patch) {
    const item = this.items.get(id);
    if (!item) return false;
    Object.assign(item, patch);
    this.renderItem(item);
    this.localEditAt.set(id, performance.now());
    this.onUpdate?.(id, patch, true);
    return true;
  }

  // Runs one history step; returns false if the item is gone (then the step is skipped)
  runStep(entry, direction) {
    const undo = direction === 'undo';
    if (entry.t === 'update') return this.applyPatch(entry.id, undo ? entry.before : entry.after);
    const shouldExist = entry.t === 'add' ? !undo : undo;
    if (shouldExist) {
      if (this.items.has(entry.id)) return false;
      this.onRestore?.(entry.id);
    } else {
      if (!this.items.has(entry.id)) return false;
      this.onRemove?.(entry.id);
    }
    return true;
  }

  undo() {
    while (this.undoStack.length) {
      const entry = this.undoStack.pop();
      if (this.runStep(entry, 'undo')) {
        this.redoStack.push(entry);
        break;
      }
    }
    this.syncHistoryButtons();
  }

  redo() {
    while (this.redoStack.length) {
      const entry = this.redoStack.pop();
      if (this.runStep(entry, 'redo')) {
        this.undoStack.push(entry);
        break;
      }
    }
    this.syncHistoryButtons();
  }

  // ---------- Mirror ----------
  canFlip(item) {
    return Boolean(item) && ['image', 'video', 'youtube', 'drawing'].includes(item.kind);
  }

  flipSelected() {
    const item = this.items.get(this.selectedId);
    if (!this.canEdit || !this.canFlip(item)) return;
    const before = this.snapshot(item);
    this.applyPatch(item.id, { flipX: !item.flipX });
    this.recordUpdate(item.id, before);
  }

  syncFlipButton() {
    if (this.flipBtn) this.flipBtn.disabled = !this.canFlip(this.items.get(this.selectedId));
  }

  syncHistoryButtons() {
    if (this.undoBtn) this.undoBtn.disabled = this.undoStack.length === 0;
    if (this.redoBtn) this.redoBtn.disabled = this.redoStack.length === 0;
  }

  setTool(tool) {
    this.tool = tool;
    if (this.toolButtons) {
      for (const [t, b] of Object.entries(this.toolButtons)) b.classList.toggle('active', t === tool);
    }
    this.canvasEl.classList.toggle('tool-pen', tool === 'pen');
    this.canvasEl.classList.toggle('tool-text', tool === 'text');
    this.canvasEl.classList.toggle('tool-eraser', tool === 'eraser');
    if (tool !== 'select') this.select(null);
  }

  stagePoint(e) {
    const rect = this.canvasEl.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * 100, ((e.clientY - rect.top) / rect.height) * 100];
  }

  startStroke(e) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'stroke-preview');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', this.penColor);
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    line.style.strokeWidth = `calc(var(--stage-w) * ${this.penWidth / 100})`;
    svg.appendChild(line);
    this.canvasEl.appendChild(svg);

    const clampPct = (v) => Math.max(0, Math.min(100, v));
    const pts = [];
    const add = (ev) => {
      const [x, y] = this.stagePoint(ev).map(clampPct);
      const n = pts.length;
      if (n >= 2 && Math.hypot(x - pts[n - 2], (y - pts[n - 1]) * (9 / 16)) < 0.2) return;
      pts.push(+x.toFixed(2), +y.toFixed(2));
      let attr = '';
      for (let i = 0; i < pts.length; i += 2) attr += `${pts[i]},${pts[i + 1]} `;
      line.setAttribute('points', attr);
    };
    add(e);

    const onMove = (ev) => {
      const list = ev.getCoalescedEvents?.();
      for (const c of list?.length ? list : [ev]) add(c);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      // Keep at most 400 points (the server limit) by thinning evenly
      let out = pts;
      if (pts.length > 800) {
        const step = Math.ceil(pts.length / 2 / 400);
        out = [];
        for (let i = 0; i < pts.length; i += 2 * step) out.push(pts[i], pts[i + 1]);
        out.push(pts[pts.length - 2], pts[pts.length - 1]);
      }
      this.onDraw?.({ points: out, color: this.penColor, strokeWidth: this.penWidth, reqId: this.newReq() });
      // The real item arrives from the server in a moment; keep the preview until then
      setTimeout(() => svg.remove(), 700);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // Eraser: removes whole pen strokes the pointer passes over (never images, videos or texts)
  drawingHit(item, px, py) {
    // Pointer in stage %, undo the item's rotation around its centre
    const cx = item.x + item.width / 2;
    const cy = item.y + item.height / 2;
    const a = (-(item.rotation || 0) * Math.PI) / 180;
    // Work in a square space (y scaled by 9/16) so rotation and distances are not skewed
    const dx = px - cx;
    const dy = (py - cy) * (9 / 16);
    const lx = cx + dx * Math.cos(a) - dy * Math.sin(a);
    const ly = cy + (dx * Math.sin(a) + dy * Math.cos(a)) * (16 / 9);
    const pts = item.points || [];
    const tol = (Number(item.strokeWidth) || 0.4) / 2 + 0.8;
    let prev = null;
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const x = item.x + ((item.flipX ? 1000 - pts[i] : pts[i]) / 1000) * item.width;
      const y = (item.y + (pts[i + 1] / 1000) * item.height) * (9 / 16);
      const q = [x, y];
      if (prev) {
        const [x1, y1] = prev;
        const ex = x - x1;
        const ey = y - y1;
        const len = ex * ex + ey * ey || 1e-9;
        const t = Math.max(0, Math.min(1, ((lx - x1) * ex + (ly * (9 / 16) - y1) * ey) / len));
        if (Math.hypot(lx - (x1 + t * ex), ly * (9 / 16) - (y1 + t * ey)) <= tol) return true;
      } else if (Math.hypot(lx - x, ly * (9 / 16) - y) <= tol) {
        return true;
      }
      prev = q;
    }
    return false;
  }

  startErase(e) {
    const erased = new Set();
    const eraseAt = (ev) => {
      const [px, py] = this.stagePoint(ev);
      for (const item of this.items.values()) {
        if (item.kind !== 'drawing' || erased.has(item.id)) continue;
        if (this.drawingHit(item, px, py)) {
          erased.add(item.id);
          const node = this.nodes.get(item.id);
          if (node) node.style.opacity = '0.25'; // instant feedback until the server confirms
          this.removeWithHistory(item.id);
        }
      }
    };
    eraseAt(e);
    const onMove = (ev) => {
      const list = ev.getCoalescedEvents?.();
      for (const c of list?.length ? list : [ev]) eraseAt(c);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // Inline text box on the board: Enter adds it, Esc cancels
  openTextInput(xPct, yPct, { initial = '', onDone } = {}) {
    this.textInput?.remove();
    const input = document.createElement('textarea');
    input.className = 'board-text-input';
    input.rows = 1;
    input.maxLength = 200;
    input.value = initial;
    input.placeholder = 'Escribe y pulsa Enter';
    input.style.left = `${Math.max(0, Math.min(80, xPct))}%`;
    input.style.top = `${Math.max(0, Math.min(92, yPct))}%`;
    input.style.color = this.penColor;
    this.canvasEl.appendChild(input);
    this.textInput = input;
    setTimeout(() => input.focus(), 0);

    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      input.remove();
      if (this.textInput === input) this.textInput = null;
      if (commit && text) onDone?.(text);
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === 'Escape') {
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }

  getCursorColor(clientId) {
    const palette = ['#5b4bff', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9'];
    let h = 0;
    for (let i = 0; i < clientId.length; i++) h = (h * 31 + clientId.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  updateRemoteCursor({ clientId, name, x, y }) {
    if (!clientId) return;
    let entry = this.remoteCursors.get(clientId);
    if (!entry) {
      const color = this.getCursorColor(clientId);
      const el = document.createElement('div');
      el.className = 'remote-cursor';
      el.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="${color}"><path d="M4 2l16 10-7 2-3 7z" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></svg>`;
      const tag = document.createElement('div');
      tag.className = 'remote-cursor-label';
      tag.style.background = color;
      tag.textContent = name || 'Mod';
      el.appendChild(tag);
      this.canvasEl.appendChild(el);
      entry = { el, tag, timer: null };
      this.remoteCursors.set(clientId, entry);
    }

    entry.tag.textContent = name || 'Mod';
    entry.el.style.left = `${x}%`;
    entry.el.style.top = `${y}%`;
    entry.el.style.opacity = '1';

    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.el.style.opacity = '0';
    }, 4500);
  }

  renameRemoteCursor(clientId, name) {
    const entry = this.remoteCursors.get(clientId);
    if (entry && entry.tag) entry.tag.textContent = name;
  }

  removeRemoteCursor(clientId) {
    const entry = this.remoteCursors.get(clientId);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.el.remove();
    this.remoteCursors.delete(clientId);
  }

  setCanEdit(flag) {
    this.canEdit = flag;
    if (!flag) this.select(null);
    if (this.toolsBar) {
      this.toolsBar.hidden = !flag;
      if (!flag) this.setTool('select');
    }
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
    // Never let a delayed server echo overwrite coordinates while the user is dragging/resizing,
    // nor right after (the echo of the "bring to front" sent on pointerdown carries the old position)
    const justEdited = performance.now() - (this.localEditAt.get(item.id) ?? -1e9) < 1500;
    if (this.draggingId === item.id || justEdited) {
      const existing = this.items.get(item.id);
      if (existing) {
        existing.zIndex = item.zIndex;
        const node = this.nodes.get(item.id);
        if (node) node.style.zIndex = String(item.zIndex || 1);
      }
      return;
    }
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
    this.syncFlipButton();
    this.onSelect?.(id ? this.items.get(id) ?? null : null);
  }

  setupCanvasEvents() {
    const dropTarget = this.canvasEl.closest('.stage-desk') || this.canvasEl;

    dropTarget.addEventListener('pointerdown', (e) => {
      if (e.target === this.canvasEl || e.target === dropTarget) {
        this.select(null);
      }
    });

    // Pen and text tools take the pointer before the items under it (capture phase)
    dropTarget.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.canEdit || this.tool === 'select' || e.button !== 0) return;
        if (e.target.closest('.board-tools, .board-text-input')) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.tool === 'pen') {
          this.startStroke(e);
        } else if (this.tool === 'eraser') {
          this.startErase(e);
        } else if (this.tool === 'text') {
          const [x, y] = this.stagePoint(e);
          this.openTextInput(x, y, {
            onDone: (text) => this.onAddText?.({ text, x, y: y + 2, color: this.penColor, fontSize: 56, reqId: this.newReq() }),
          });
        }
      },
      true
    );

    // Emit local cursor coordinates to other Studio/Mod users (throttled ~20fps, never sent to OBS)
    dropTarget.addEventListener('pointermove', (e) => {
      if (!this.onCursorMove) return;
      const now = performance.now();
      if (now - this.lastCursorEmit < 50) return;
      this.lastCursorEmit = now;
      const rect = this.canvasEl.getBoundingClientRect();
      const xPct = ((e.clientX - rect.left) / rect.width) * 100;
      const yPct = ((e.clientY - rect.top) / rect.height) * 100;
      this.onCursorMove(xPct, yPct);
    });

    // Drop tray item OR local file onto the stage OR the gray backstage margin
    dropTarget.addEventListener('dragover', (e) => {
      if (!this.canEdit) return;
      e.preventDefault();
      this.canvasEl.classList.add('drag-over');
    });

    dropTarget.addEventListener('dragleave', (e) => {
      if (e.target === dropTarget) this.canvasEl.classList.remove('drag-over');
    });

    dropTarget.addEventListener('drop', (e) => {
      this.canvasEl.classList.remove('drag-over');
      if (!this.canEdit) return;
      e.preventDefault();
      const rect = this.canvasEl.getBoundingClientRect();
      const xPct = ((e.clientX - rect.left) / rect.width) * 100;
      const yPct = ((e.clientY - rect.top) / rect.height) * 100;

      const trayId = e.dataTransfer?.getData('text/x-streamstage-tray');
      if (trayId) {
        this.onDropTrayItem?.(trayId, xPct, yPct, this.newReq());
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
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = item.url;
        img.draggable = false;
        node.appendChild(img);
      } else if (item.kind === 'video') {
        const vid = document.createElement('video');
        vid.preload = 'metadata';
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
        node.appendChild(box);
        // Double-click a text to change it
        node.addEventListener('dblclick', () => {
          const current = this.items.get(item.id);
          if (!this.canEdit || !current) return;
          this.openTextInput(current.x, current.y, {
            initial: current.text || '',
            onDone: (text) => {
              // Same box width rule as the server uses for new board texts
              const longest = Math.max(...text.split('\n').map((l) => l.length));
              const fs = current.fontSize || 56;
              const width = Math.max(6, Math.min(75, ((Math.min(longest, 28) * fs * 0.68 + 96) / 1920) * 100));
              const patch = { text, width };
              this.record({ t: 'update', id: item.id, before: { text: current.text, width: current.width }, after: patch });
              Object.assign(current, patch);
              this.renderItem(current);
              this.onUpdate?.(item.id, patch, true);
            },
          });
        });
      } else if (item.kind === 'drawing') {
        node.appendChild(buildDrawingSvg(item));
      } else if (item.kind === 'widget' && item.code) {
        node.appendChild(buildSandboxedWidgetFrame(item.code));
      } else if (item.kind === 'youtube') {
        // Board shows the real video muted (sound only from OBS) plus play/pause controls
        const preview = youtubePreview(item);
        if (/^[A-Za-z0-9_-]{11}$/.test(item.videoId || '')) {
          preview.insertBefore(
            buildBoardYouTubeFrame(item, preview, (endedId) => {
              if (this.canEdit) this.onMediaControl?.(endedId, 'ended');
            }),
            preview.querySelector('.yt-badge')
          );
        }
        node.appendChild(preview);
        const controls = document.createElement('div');
        controls.className = 'yt-controls';
        const mk = (cls, label, action) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `yt-btn ${cls}`;
          b.title = label;
          b.setAttribute('aria-label', label);
          b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
          b.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const current = this.items.get(item.id);
            if (!current || !this.canEdit) return;
            this.onMediaControl?.(item.id, action === 'toggle' ? (current.playing ? 'pause' : 'play') : action);
          });
          return b;
        };
        controls.append(mk('yt-toggle', 'Reproducir / pausar', 'toggle'), mk('yt-restart', 'Volver a empezar', 'restart'));
        node.appendChild(controls);

        // Volume: starts at 5 % and goes up 1 % at a time
        const vol = document.createElement('div');
        vol.className = 'yt-volume';
        vol.innerHTML =
          '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 010 7"/></svg>';
        const range = document.createElement('input');
        range.type = 'range';
        range.min = '0';
        range.max = '100';
        range.step = '1';
        range.setAttribute('aria-label', 'Volumen');
        const pct = document.createElement('span');
        pct.className = 'yt-volume-pct';
        vol.append(range, pct);
        for (const ev of ['pointerdown', 'mousedown', 'dblclick']) vol.addEventListener(ev, (e) => e.stopPropagation());
        const send = (commit) => {
          const current = this.items.get(item.id);
          if (!current || !this.canEdit) return;
          const volume = Number(range.value) / 100;
          current.volume = volume;
          current.muted = false;
          pct.textContent = `${range.value}%`;
          this.localEditAt.set(item.id, performance.now());
          this.onUpdate?.(item.id, { volume, muted: false }, commit);
        };
        let lastSent = 0;
        range.addEventListener('input', () => {
          const now = performance.now();
          if (now - lastSent > 80) {
            lastSent = now;
            send(false);
          } else {
            pct.textContent = `${range.value}%`;
          }
        });
        range.addEventListener('change', () => send(true));
        node.appendChild(vol);
      }

      this.attachItemInteractions(node, item.id);
      this.canvasEl.appendChild(node);
      this.nodes.set(item.id, node);
    }

    if (item.kind === 'youtube') {
      const toggle = node.querySelector('.yt-toggle');
      if (toggle) {
        toggle.innerHTML = item.playing
          ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
          : '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';
        toggle.title = item.playing ? 'Pausar' : 'Reproducir';
      }
      const restart = node.querySelector('.yt-restart');
      if (restart && !restart.firstChild) {
        restart.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 108-8 8 8 0 00-6 2.7"/><path d="M4 4v4h4"/></svg>';
      }
      node.querySelector('.yt-controls').hidden = !this.canEdit;
      const volBox = node.querySelector('.yt-volume');
      if (volBox) {
        volBox.hidden = !this.canEdit;
        const range = volBox.querySelector('input');
        if (document.activeElement !== range) {
          const v = Math.round((item.volume ?? 0.05) * 100);
          range.value = String(v);
          volBox.querySelector('.yt-volume-pct').textContent = item.muted ? 'Silencio' : `${v}%`;
        }
      }
      node.classList.toggle('yt-paused', !item.playing);
      const host = node.querySelector('.yt-preview');
      if (host) applyBoardYouTube(host, item);
    }

    if (item.kind === 'text') {
      const box = node.querySelector('.stage-text-box');
      box.textContent = item.text || '';
      box.style.color = item.textColor || '#ffffff';
      box.style.background = item.bgColor || 'transparent';
      // Same size relative to the board as in OBS (font size is in 1920-wide pixels)
      box.style.fontSize = `calc(var(--stage-w, 860px) * ${(item.fontSize || 42) / 1920})`;
    }

    node.style.left = `${item.x}%`;
    node.style.top = `${item.y}%`;
    node.style.width = `${item.width}%`;
    node.style.height = `${item.height}%`;
    node.style.zIndex = String(item.zIndex || 1);
    node.style.opacity = String(item.opacity ?? 1);
    node.style.transform = `rotate(${item.rotation || 0}deg)`;
    node.classList.toggle('flip-x', Boolean(item.flipX));
    node.style.cursor = this.canEdit ? 'grab' : 'default';

    const isSelected = this.selectedId === item.id && this.canEdit;
    node.classList.toggle('selected', isSelected);
    this.syncHandles(node, isSelected);
  }

  syncHandles(node, show) {
    const existing = node.querySelectorAll('.handle-resize, .handle-edge, .handle-rotate, .handle-delete');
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
    del.setAttribute('aria-label', 'Quitar del directo');
    del.innerHTML =
      '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg>';
    del.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.removeWithHistory(id);
    });

    const resize = document.createElement('div');
    resize.className = 'handle-resize';
    resize.title = 'Redimensionar proporcionalmente';
    this.attachResize(resize, id);

    const rotate = document.createElement('div');
    rotate.className = 'handle-rotate';
    rotate.title = 'Rotar';
    this.attachRotate(rotate, id);

    const edges = [
      ['e', 'Estirar ancho'],
      ['w', 'Estirar ancho'],
      ['n', 'Estirar alto'],
      ['s', 'Estirar alto'],
    ].map(([dir, tip]) => {
      const h = document.createElement('div');
      h.className = `handle-edge edge-${dir}`;
      h.title = tip;
      this.attachEdgeResize(h, id, dir);
      return h;
    });

    node.append(del, resize, rotate, ...edges);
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
      if (e.target.closest('.handle-resize, .handle-edge, .handle-rotate, .handle-delete')) return;
      e.stopPropagation();
      e.preventDefault();

      this.select(id);
      const item = this.items.get(id);
      if (!item) return;

      this.draggingId = id;
      try { node.setPointerCapture(e.pointerId); } catch {}

      // Bring to front on click without overwriting current drag position
      this.onUpdate?.(id, { zIndex: -1 }, false);

      const rect = this.canvasEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = item.x;
      const origY = item.y;
      const before = this.snapshot(item);

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;
        item.x = origX + dxPct;
        item.y = origY + dyPct;
        node.style.left = `${item.x}%`;
        node.style.top = `${item.y}%`;
        this.emitThrottled(id, { x: item.x, y: item.y }, false);
      };

      const onUp = (ev) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        try { node.releasePointerCapture(ev.pointerId); } catch {}
        this.draggingId = null;
        this.onUpdate?.(id, { x: item.x, y: item.y }, true);
        this.recordUpdate(id, before);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  attachResize(handle, id) {
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const item = this.items.get(id);
      const node = this.nodes.get(id);
      if (!item || !node) return;

      this.draggingId = id;
      const rect = this.canvasEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origW = item.width;
      const origH = item.height;
      const before = this.snapshot(item);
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
        window.removeEventListener('pointercancel', onUp);
        this.draggingId = null;
        this.onUpdate?.(id, { width: item.width, height: item.height }, true);
        this.recordUpdate(id, before);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  attachEdgeResize(handle, id, dir) {
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const item = this.items.get(id);
      const node = this.nodes.get(id);
      if (!item || !node) return;

      this.draggingId = id;
      const rect = this.canvasEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = item.x;
      const origY = item.y;
      const origW = item.width;
      const origH = item.height;
      const before = this.snapshot(item);

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;

        if (dir === 'e') {
          item.width = Math.max(4, Math.min(120, origW + dxPct));
        } else if (dir === 'w') {
          const nextW = Math.max(4, Math.min(120, origW - dxPct));
          item.x = origX + (origW - nextW);
          item.width = nextW;
        } else if (dir === 's') {
          item.height = Math.max(4, Math.min(120, origH + dyPct));
        } else if (dir === 'n') {
          const nextH = Math.max(4, Math.min(120, origH - dyPct));
          item.y = origY + (origH - nextH);
          item.height = nextH;
        }

        node.style.left = `${item.x}%`;
        node.style.top = `${item.y}%`;
        node.style.width = `${item.width}%`;
        node.style.height = `${item.height}%`;
        this.emitThrottled(id, { x: item.x, y: item.y, width: item.width, height: item.height }, false);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        this.draggingId = null;
        this.onUpdate?.(id, { x: item.x, y: item.y, width: item.width, height: item.height }, true);
        this.recordUpdate(id, before);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  attachRotate(handle, id) {
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const item = this.items.get(id);
      const node = this.nodes.get(id);
      if (!item || !node) return;

      this.draggingId = id;
      const before = this.snapshot(item);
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
        window.removeEventListener('pointercancel', onUp);
        this.draggingId = null;
        this.onUpdate?.(id, { rotation: item.rotation }, true);
        this.recordUpdate(id, before);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }
}

// --- Mod permission levels: names and icons ---
// Icon: three offset rounded ribbons, like the interlocking "S" of the logo and a stacked tray.
// Each level fills one more ribbon in the brand indigo; the rest stay neutral (works in light and dark).
export const MOD_LEVELS = {
  modbeginner: { label: 'Mod básico', filled: 1, hint: 'Todo lo que envías pasa primero por la cola de aprobación del streamer.' },
  modmedium: { label: 'Mod medio', filled: 2, hint: 'Puedes subir fotos directo; los GIFs pasan por la cola de aprobación. Sin videos ni audios.' },
  modexpert: { label: 'Mod experto', filled: 3, hint: 'Acceso completo: imágenes, GIFs, videos y audios.' },
};

export function modLevelInfo(level) {
  return MOD_LEVELS[level] || MOD_LEVELS.modbeginner;
}

export function modLevelIcon(level, size = 16) {
  const { filled, label } = modLevelInfo(level);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.style.flexShrink = '0';
  // Bottom ribbon first: the level fills from the base up
  const ribbons = [
    { x: 1.5, y: 11 },
    { x: 4.5, y: 6.5 },
    { x: 1.5, y: 2 },
  ];
  ribbons.forEach((r, i) => {
    const rect = document.createElementNS(NS, 'rect');
    rect.setAttribute('x', String(r.x));
    rect.setAttribute('y', String(r.y));
    rect.setAttribute('width', '10');
    rect.setAttribute('height', '3');
    rect.setAttribute('rx', '1.5');
    rect.setAttribute('fill', i < filled ? 'var(--accent)' : 'var(--border-strong)');
    svg.append(rect);
  });
  return svg;
}

/** Inline badge: icon + level name. */
export function modLevelBadge(level, size = 14) {
  const span = document.createElement('span');
  span.className = 'mod-level-badge';
  span.append(modLevelIcon(level, size), document.createTextNode(modLevelInfo(level).label));
  return span;
}
