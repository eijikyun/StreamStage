import {
  InteractiveStage,
  RTC_CONFIG,
  RoomSocket,
  buildSandboxedWidgetFrame,
  copyText,
  initThemeToggle,
  makePanelDraggable,
  sendTextMeme,
  youtubePreview,
  showToast,
  uploadMedia,
  modLevelBadge,
  modLevelIcon,
  modLevelInfo,
} from '/shared.js';
import { LiveChatWidget } from '/js/chat-widget.js';

initThemeToggle(document.getElementById('themeToggleBtn'));

const params = new URLSearchParams(location.search);
const roomId = params.get('room');
// OBS dock link: /studio?room=X#dock=TOKEN (the fragment never reaches servers or logs).
// The owner needs no token in the URL: their Google session is enough.
const hashParams = new URLSearchParams(location.hash.slice(1));
let token = hashParams.get('dock') || '';
let fromOldLink = false;
if (params.has('token')) {
  // Old links carried the admin token in the query: move it to the fragment (never sent to servers or
  // logs) so anonymous rooms from before Google login still open; owned rooms also need the session.
  if (!token) {
    token = params.get('token') || '';
    fromOldLink = Boolean(token);
  }
  const frag = token ? `#dock=${encodeURIComponent(token)}` : '';
  history.replaceState(null, '', `/studio?room=${encodeURIComponent(roomId || '')}${frag}`);
}
let canManage = false;

if (!roomId) {
  location.href = '/';
}

let tokens = null;
let settings = { allowModsLive: false, mutedAll: false, defaultDurationSec: 0 };
let tray = new Map();
let queue = new Map();
let alerts = new Map();
let allowedMods = [];
let showCamGuide = false;
let localPreviewStream = null;
const rtcPeers = new Map(); // viewerId -> { pc, pendingIce }

const els = {
  roomTitle: document.getElementById('roomTitle'),
  obsStatus: document.getElementById('obsStatus'),
  obsStatusText: document.getElementById('obsStatusText'),
  twitchStatusBtn: document.getElementById('twitchStatusBtn'),
  twitchStatusText: document.getElementById('twitchStatusText'),
  youtubeStatusBtn: document.getElementById('youtubeStatusBtn'),
  youtubeStatusText: document.getElementById('youtubeStatusText'),
  modPresence: document.getElementById('modPresence'),
  allowModsToggle: document.getElementById('allowModsToggle'),
  camGuideBtn: document.getElementById('camGuideBtn'),
  camGuide: document.getElementById('camGuide'),
  stageCanvas: document.getElementById('stageCanvas'),
  selectionControls: document.getElementById('selectionControls'),
  muteAllBtn: document.getElementById('muteAllBtn'),
  defaultDuration: document.getElementById('defaultDuration'),
  trayList: document.getElementById('trayList'),
  trayCount: document.getElementById('trayCount'),
  trayToolbar: document.getElementById('trayToolbar'),
  clearTrayBtn: document.getElementById('clearTrayBtn'),
  tabTrayBtn: document.getElementById('tabTrayBtn'),
  tabQueueBtn: document.getElementById('tabQueueBtn'),
  tabAlertsBtn: document.getElementById('tabAlertsBtn'),
  tabChatBtn: document.getElementById('tabChatBtn'),
  tabCodeBtn: document.getElementById('tabCodeBtn'),
  trayPanel: document.getElementById('trayPanel'),
  queuePanel: document.getElementById('queuePanel'),
  queueCount: document.getElementById('queueCount'),
  queueList: document.getElementById('queueList'),
  alertsPanel: document.getElementById('alertsPanel'),
  chatPanel: document.getElementById('chatPanel'),
  codePanel: document.getElementById('codePanel'),
  chatForm: document.getElementById('chatForm'),
  chatEnabledToggle: document.getElementById('chatEnabledToggle'),
  chatPlatform: document.getElementById('chatPlatform'),
  chatChannel: document.getElementById('chatChannel'),
  chatStyle: document.getElementById('chatStyle'),
  chatThemeGrid: document.getElementById('chatThemeGrid'),
  chatPosition: document.getElementById('chatPosition'),
  chatMaxMessages: document.getElementById('chatMaxMessages'),
  chatActiveSeconds: document.getElementById('chatActiveSeconds'),
  chatTestBtn: document.getElementById('chatTestBtn'),
  codeWidgetForm: document.getElementById('codeWidgetForm'),
  widgetName: document.getElementById('widgetName'),
  widgetCode: document.getElementById('widgetCode'),
  widgetPreviewBox: document.getElementById('widgetPreviewBox'),
  widgetPreviewBtn: document.getElementById('widgetPreviewBtn'),
  alertCount: document.getElementById('alertCount'),
  alertForm: document.getElementById('alertForm'),
  alertTitle: document.getElementById('alertTitle'),
  alertMessage: document.getElementById('alertMessage'),
  alertDelay: document.getElementById('alertDelay'),
  alertDuration: document.getElementById('alertDuration'),
  alertsList: document.getElementById('alertsList'),
  quickText: document.getElementById('quickText'),
  localFileInput: document.getElementById('localFileInput'),
  shareBtn: document.getElementById('shareBtn'),
  panicBtn: document.getElementById('panicBtn'),
  shareModal: document.getElementById('shareModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  obsUrlInput: document.getElementById('obsUrlInput'),
  modUrlInput: document.getElementById('modUrlInput'),
  modCodeInput: document.getElementById('modCodeInput'),
  addModForm: document.getElementById('addModForm'),
  addModEmailInput: document.getElementById('addModEmailInput'),
  addModLevelSelect: document.getElementById('addModLevelSelect'),
  allowedModsList: document.getElementById('allowedModsList'),
  streamPreviewBtn: document.getElementById('streamPreviewBtn'),
  studioPreviewFloat: document.getElementById('studioPreviewFloat'),
  studioPreviewBar: document.getElementById('studioPreviewBar'),
  studioPreviewVideo: document.getElementById('studioPreviewVideo'),
  studioPreviewSizeBtn: document.getElementById('studioPreviewSizeBtn'),
  studioPreviewStopBtn: document.getElementById('studioPreviewStopBtn'),
  copyObsBtn: document.getElementById('copyObsBtn'),
  copyModBtn: document.getElementById('copyModBtn'),
  copyModCodeBtn: document.getElementById('copyModCodeBtn'),
  regenObsBtn: document.getElementById('regenObsBtn'),
  regenModBtn: document.getElementById('regenModBtn'),
  dockSection: document.getElementById('dockSection'),
  dockUrlInput: document.getElementById('dockUrlInput'),
  copyDockBtn: document.getElementById('copyDockBtn'),
  regenDockBtn: document.getElementById('regenDockBtn'),
};

async function initAuth() {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/auth?token=${encodeURIComponent(token)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.role !== 'admin') {
    if (data.loginRequired && (!token || fromOldLink)) {
      // No session: sign in (as the owner) and come back
      location.href = `/api/auth/google?returnTo=${encodeURIComponent(`/studio?room=${roomId}`)}`;
    } else {
      location.href = '/?notice=studio_denied';
    }
    return false;
  }
  tokens = data.tokens;
  canManage = Boolean(data.canManage);
  if (tokens.adminToken) token = tokens.adminToken;
  els.roomTitle.textContent = data.title || 'Sala Principal';
  // Only the owner's session may rotate links or see the OBS dock link
  for (const el of [els.regenObsBtn, els.regenModBtn]) el.style.display = canManage ? '' : 'none';
  els.dockSection.hidden = !canManage;
  els.addModForm.style.display = canManage ? '' : 'none';
  updateShareInputs();
  return true;
}

function updateShareInputs() {
  if (!tokens) return;
  const base = location.origin;
  els.obsUrlInput.value = `${base}/overlay?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(tokens.overlayToken)}`;
  els.modUrlInput.value = `${base}/mod?room=${encodeURIComponent(roomId)}`;
  els.modCodeInput.value = tokens.modCode || '---';
  els.dockUrlInput.value = tokens.dockToken
    ? `${base}/studio?room=${encodeURIComponent(roomId)}#dock=${encodeURIComponent(tokens.dockToken)}`
    : '';
}

const stage = new InteractiveStage({
  canvasEl: els.stageCanvas,
  canEdit: true,
  onUpdate: (id, patch, commit) => socket.send({ type: 'stage:update', id, patch, commit }),
  onRemove: (id) => socket.send({ type: 'stage:remove', id }),
  onSelect: (item) => renderSelectionBar(item),
  onDropTrayItem: (trayId, x, y, reqId) => socket.send({ type: 'stage:spawn', trayId, x, y, reqId }),
  onRestore: (id) => socket?.send({ type: 'stage:restore', id }),
  onMediaControl: (id, action) => socket?.send({ type: 'stage:media', id, action }),
  onDropLocalFile: async (file) => handleUpload(file, true),
  onCursorMove: (x, y) => socket?.send({ type: 'cursor:move', x, y }),
  onDraw: (stroke) => socket?.send({ type: 'stage:draw', ...stroke }),
  onAddText: (t) => socket?.send({ type: 'stage:text', ...t }),
});

function renderSelectionBar(item) {
  if (!item) {
    els.selectionControls.innerHTML =
      '<span style="font-size:12.5px;color:var(--muted)">Arrastra desde la bandeja o pega con Ctrl+V</span>';
    return;
  }
  els.selectionControls.innerHTML = '';

  const name = document.createElement('span');
  name.style.fontSize = '12.5px';
  name.style.fontWeight = '500';
  name.style.color = 'var(--text)';
  name.textContent = item.name;

  const frontBtn = document.createElement('button');
  frontBtn.className = 'btn btn-sm';
  frontBtn.textContent = 'Al frente';
  frontBtn.onclick = () => socket.send({ type: 'stage:update', id: item.id, patch: { zIndex: -1 }, commit: true });

  const timerBtn = document.createElement('button');
  timerBtn.className = 'btn btn-sm';
  timerBtn.textContent = '10 s';
  timerBtn.title = 'Ocultar automáticamente en 10 segundos';
  timerBtn.onclick = () => {
    socket.send({ type: 'stage:update', id: item.id, patch: {}, durationSec: 10, commit: true });
    showToast('Se ocultará en 10 segundos');
  };

  els.selectionControls.append(name, frontBtn, timerBtn);

  if (stage.canFlip(item)) {
    const flipBtn = document.createElement('button');
    flipBtn.className = 'btn btn-sm';
    flipBtn.textContent = 'Espejo';
    flipBtn.title = 'Voltear en espejo (H)';
    flipBtn.onclick = () => stage.flipSelected();
    els.selectionControls.append(flipBtn);
  }

  if (item.kind === 'video' || item.kind === 'audio' || item.kind === 'youtube') {
    const muteBtn = document.createElement('button');
    muteBtn.className = 'btn btn-sm';
    muteBtn.textContent = item.muted ? 'Activar audio' : 'Mutear';
    muteBtn.onclick = () =>
      socket.send({ type: 'stage:update', id: item.id, patch: { muted: !item.muted }, commit: true });

    const vol = document.createElement('input');
    vol.type = 'range';
    vol.min = '0';
    vol.max = '1';
    vol.step = '0.05';
    vol.value = String(item.volume ?? 0.8);
    vol.style.width = '72px';
    vol.oninput = () =>
      socket.send({ type: 'stage:update', id: item.id, patch: { volume: Number(vol.value) }, commit: false });
    vol.onchange = () =>
      socket.send({ type: 'stage:update', id: item.id, patch: { volume: Number(vol.value) }, commit: true });
    els.selectionControls.append(muteBtn, vol);
  }

  const delBtn = document.createElement('button');
  delBtn.className = 'btn btn-danger-soft btn-sm';
  delBtn.textContent = 'Quitar';
  delBtn.onclick = () => stage.removeWithHistory(item.id);
  els.selectionControls.append(delBtn);
}

function setTabCount(el, count) {
  if (!el) return;
  el.textContent = String(count);
  el.dataset.zero = count > 0 ? 'false' : 'true';
}

function renderTray() {
  const list = Array.from(tray.values()).reverse();
  setTabCount(els.trayCount, list.length);
  if (els.trayToolbar) els.trayToolbar.style.display = list.length ? 'flex' : 'none';
  els.clearTrayBtn.style.display = list.length ? 'inline-flex' : 'none';
  els.trayList.innerHTML = '';

  if (!list.length) {
    els.trayList.innerHTML =
      '<div class="empty-state">Sin elementos en bandeja.<br />Comparte el enlace de mods o suelta un archivo aquí.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of list) {
    const card = document.createElement('div');
    card.className = 'tray-card';
    card.draggable = true;
    card.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-streamstage-tray', item.id);
    });

    const preview = document.createElement('div');
    preview.className = 'tray-preview';
    if (item.kind === 'image') {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.fetchPriority = 'low';
      img.src = item.url;
      preview.appendChild(img);
    } else if (item.kind === 'video') {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.muted = true;
      vid.playsInline = true;
      vid.src = item.url;
      preview.appendChild(vid);
    } else if (item.kind === 'audio') {
      preview.textContent = `Audio: ${item.name}`;
    } else if (item.kind === 'youtube') {
      preview.appendChild(youtubePreview(item));
    } else if (item.kind === 'widget') {
      const badge = document.createElement('div');
      badge.style.padding = '10px';
      badge.style.textAlign = 'center';
      badge.style.color = 'var(--text)';
      badge.style.fontWeight = '600';
      badge.style.fontSize = '12px';
      badge.textContent = `</> ${item.name}`;
      preview.appendChild(badge);
    } else {
      const txt = document.createElement('div');
      txt.style.padding = '10px';
      txt.style.textAlign = 'center';
      txt.style.color = 'var(--text)';
      txt.style.fontWeight = '600';
      txt.textContent = item.text || item.name;
      preview.appendChild(txt);
    }

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'tray-quick-send';
    sendBtn.title = 'Colocar en margen fuera de cámara';
    sendBtn.textContent = '↗';
    sendBtn.onclick = (e) => {
      e.stopPropagation();
      socket.send({ type: 'stage:spawn', trayId: item.id, reqId: stage.newReq() });
    };
    preview.appendChild(sendBtn);

    const footer = document.createElement('div');
    footer.className = 'tray-footer';

    const sender = document.createElement('span');
    sender.className = 'tray-sender';
    sender.textContent = item.sender.startsWith('@') ? item.sender : `@${item.sender}`;

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'tray-dismiss';
    dismiss.title = 'Descartar';
    dismiss.textContent = '×';
    dismiss.onclick = () => socket.send({ type: 'tray:remove', id: item.id });

    footer.append(sender, dismiss);
    card.append(preview, footer);
    frag.append(card);
  }
  els.trayList.append(frag);
}

function updatePlatformStatus({ platform, state } = {}) {
  if (els.twitchStatusBtn && els.twitchStatusText) {
    const twConn = platform === 'twitch' && state === 'connected';
    const twWait = platform === 'twitch' && state === 'connecting';
    els.twitchStatusBtn.className = 'platform-pill' + (twConn ? ' connected' : twWait ? ' connecting' : '');
    els.twitchStatusText.textContent = twConn ? 'Twitch conectado' : twWait ? 'Conectando...' : 'Twitch';
  }
  if (els.youtubeStatusBtn && els.youtubeStatusText) {
    const ytConn = platform === 'youtube' && state === 'connected';
    const ytWait = platform === 'youtube' && state === 'connecting';
    els.youtubeStatusBtn.className = 'platform-pill' + (ytConn ? ' connected' : ytWait ? ' connecting' : '');
    els.youtubeStatusText.textContent = ytConn ? 'YouTube conectado' : ytWait ? 'Conectando...' : 'YouTube';
  }
}

const chatPreview = new LiveChatWidget(els.stageCanvas, { onStatus: updatePlatformStatus });

function applySettingsUI() {
  els.allowModsToggle.checked = Boolean(settings.allowModsLive);
  els.muteAllBtn.textContent = settings.mutedAll ? 'Audio muteado' : 'Audio activo';
  els.muteAllBtn.classList.toggle('btn-danger-soft', Boolean(settings.mutedAll));
  els.muteAllBtn.classList.toggle('btn-ghost', !settings.mutedAll);
  els.defaultDuration.value = String(settings.defaultDurationSec || 0);

  const chat = settings.chat || {
    enabled: false,
    platform: 'twitch',
    channel: '',
    style: 'cards',
    position: 'bottom-left',
    maxMessages: 5,
    activeSeconds: 12,
  };
  if (els.chatEnabledToggle) {
    els.chatEnabledToggle.checked = Boolean(chat.enabled);
    els.chatPlatform.value = chat.platform || 'twitch';
    if (document.activeElement !== els.chatChannel) els.chatChannel.value = chat.channel || '';
    els.chatStyle.value = chat.style || 'cards';
    els.chatThemeGrid?.querySelectorAll('.chat-theme-card').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.chatStyle === els.chatStyle.value);
    });
    els.chatPosition.value = chat.position || 'bottom-left';
    els.chatMaxMessages.value = String(chat.maxMessages ?? 5);
    els.chatActiveSeconds.value = String(chat.activeSeconds ?? 12);
    els.chatChannel.placeholder =
      els.chatPlatform.value === 'youtube'
        ? 'URL del directo o ID de YouTube (11 caracteres)'
        : 'Ej. elrubius (usuario de Twitch)';
  }
  chatPreview.applyConfig(chat);
}

function updatePresence(p) {
  const obsOnline = p.overlays > 0;
  els.obsStatus.className = 'status-inline' + (obsOnline ? ' online' : '');
  els.obsStatusText.textContent = obsOnline ? 'OBS conectado' : 'OBS desconectado';

  // OBS keeps an old cached copy of the overlay: it would not show drawings
  const outdated = (p.overlaysOutdated || 0) > 0;
  if (outdated) {
    els.obsStatus.className = 'status-inline warn';
    els.obsStatusText.textContent = 'OBS desactualizado';
    els.obsStatus.title =
      'Tu OBS usa una versión antigua y no mostrará los dibujos. En OBS: propiedades de la fuente de navegador → «Actualizar la caché de la página actual».';
    if (!updatePresence.warned) {
      updatePresence.warned = true;
      showToast('Tu OBS usa una versión antigua y no mostrará los dibujos. En OBS abre las propiedades de la fuente de navegador y pulsa «Actualizar la caché de la página actual».', 12000);
    }
  } else {
    els.obsStatus.title = '';
    updatePresence.warned = false;
  }

  if (p.mods > 0) {
    els.modPresence.style.display = 'inline';
    els.modPresence.textContent = `${p.mods} ${p.mods === 1 ? 'mod conectado' : 'mods conectados'}`;
  } else {
    els.modPresence.style.display = 'none';
  }
}

async function handleUpload(file, autoSpawn = true) {
  try {
    showToast('Subiendo...');
    await uploadMedia({ roomId, token, file, sender: 'streamer', autoSpawn });
    showToast(autoSpawn ? 'En pantalla' : 'Añadido a la bandeja');
  } catch (err) {
    showToast(err.message, 3200);
  }
}

let socket;
if (await initAuth()) {
  socket = new RoomSocket({
    roomId,
    token,
    name: 'streamer',
    onStatus: (st) => {
      if (st === 'revoked' || st === 'deleted') {
        els.obsStatus.className = 'status-inline warn';
        els.obsStatusText.textContent = st === 'deleted' ? 'Sala eliminada' : 'Enlace rotado';
        showToast(st === 'deleted' ? 'Esta sala fue eliminada.' : 'Este enlace del panel ya no es válido. Pide el nuevo al dueño de la sala.');
        return;
      }
      if (st !== 'connected') {
        els.obsStatus.className = 'status-inline warn';
        els.obsStatusText.textContent = 'Reconectando...';
      }
    },
    onMessage: (msg) => {
      switch (msg.type) {
        case 'sync': {
          settings = msg.settings;
          applySettingsUI();
          tray = new Map((msg.tray || []).map((i) => [i.id, i]));
          queue = new Map((msg.queue || []).map((i) => [i.id, i]));
          alerts = new Map((msg.alerts || []).map((a) => [a.id, a]));
          allowedMods = msg.allowedMods || [];
          setTabCount(els.trayCount, tray.size);
          setTabCount(els.queueCount, queue.size);
          renderAlerts();
          renderAllowedMods();
          updatePresence(msg.presence || { admins: 1, mods: 0, overlays: 0 });
          // Let the UI shell paint first; hydrate stage and tray media afterward
          const stageSnapshot = msg.stage || [];
          requestAnimationFrame(() => {
            stage.setItems(stageSnapshot);
            setTimeout(() => {
              renderTray();
              renderQueue();
            }, 0);
          });
          break;
        }
        case 'notice':
          showToast(msg.message);
          break;
        case 'queue:added':
          queue.set(msg.item.id, msg.item);
          renderQueue();
          showToast(`Nuevo envío en Cola de @${msg.item.sender}`);
          break;
        case 'queue:removed':
          queue.delete(msg.id);
          renderQueue();
          break;
        case 'mods:list':
          allowedMods = msg.allowedMods || [];
          renderAllowedMods();
          break;
        case 'rtc:request_offer':
          if (localPreviewStream && msg.viewerId) {
            createRtcOfferForViewer(msg.viewerId);
          }
          break;
        case 'rtc:answer': {
          const entry = rtcPeers.get(msg.fromId);
          if (entry && msg.sdp) {
            entry.pc
              .setRemoteDescription(new RTCSessionDescription(msg.sdp))
              .then(async () => {
                for (const c of entry.pendingIce) {
                  await entry.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
                }
                entry.pendingIce.length = 0;
              })
              .catch(() => {});
          }
          break;
        }
        case 'rtc:ice': {
          const entry = rtcPeers.get(msg.fromId);
          if (entry && msg.candidate) {
            if (entry.pc.remoteDescription) {
              entry.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
            } else {
              entry.pendingIce.push(msg.candidate);
            }
          }
          break;
        }
        case 'cursor:move':
          stage.updateRemoteCursor(msg);
          break;
        case 'cursor:rename':
          stage.renameRemoteCursor(msg.clientId, msg.name);
          break;
        case 'cursor:leave':
          stage.removeRemoteCursor(msg.clientId);
          break;
        case 'alert:added':
          alerts.set(msg.alert.id, msg.alert);
          renderAlerts();
          break;
        case 'alert:removed':
          alerts.delete(msg.id);
          renderAlerts();
          break;
        case 'alert:fired':
          showToast(`Alerta mostrada: ${msg.alert.title}`);
          break;
        case 'presence':
          updatePresence(msg.presence);
          break;
        case 'tray:added':
          tray.set(msg.item.id, msg.item);
          renderTray();
          break;
        case 'tray:removed':
          tray.delete(msg.id);
          renderTray();
          break;
        case 'tray:cleared':
          tray.clear();
          renderTray();
          break;
        case 'stage:added':
        case 'stage:updated':
          stage.upsertItem(msg.item);
          if (msg.type === 'stage:added') stage.noteAdded(msg.item, msg.reqId);
          break;
        case 'stage:removed':
          stage.removeItem(msg.id);
          break;
        case 'room:settings':
          settings = msg.settings;
          applySettingsUI();
          if (msg.stage) stage.setItems(msg.stage);
          break;
        case 'chat:test':
          chatPreview.pushMessage(msg);
          break;
        case 'room:panic':
          settings = msg.settings;
          applySettingsUI();
          stage.clearAll();
          chatPreview.clear();
          showToast('Pantalla limpiada y audio muteado');
          break;
      }
    },
  });
}

els.allowModsToggle.addEventListener('change', () => {
  socket.send({ type: 'room:settings', settings: { allowModsLive: els.allowModsToggle.checked } });
  showToast(els.allowModsToggle.checked ? 'Mods en vivo activado' : 'Modo bandeja activado');
});

els.camGuideBtn.addEventListener('click', () => {
  showCamGuide = !showCamGuide;
  els.camGuide.style.display = showCamGuide ? 'flex' : 'none';
  els.camGuideBtn.style.color = showCamGuide ? 'var(--text)' : 'var(--muted)';
});

els.muteAllBtn.addEventListener('click', () => {
  socket.send({ type: 'room:settings', settings: { mutedAll: !settings.mutedAll } });
});

els.defaultDuration.addEventListener('change', () => {
  socket.send({ type: 'room:settings', settings: { defaultDurationSec: Number(els.defaultDuration.value) } });
});

els.panicBtn.addEventListener('click', () => socket.send({ type: 'room:panic' }));
els.clearTrayBtn.addEventListener('click', () => socket.send({ type: 'room:clear_tray' }));

els.quickText.addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const text = els.quickText.value.trim();
  if (!text) return;
  els.quickText.value = '';
  try {
    await sendTextMeme({
      roomId,
      token,
      text,
      sender: 'streamer',
      textColor: '#ffffff',
      bgColor: '#111827',
      autoSpawn: true,
    });
  } catch (err) {
    showToast(err.message);
  }
});

els.localFileInput.addEventListener('change', () => {
  const file = els.localFileInput.files?.[0];
  if (file) handleUpload(file, true);
  els.localFileInput.value = '';
});

window.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const it of items) {
    if (it.kind === 'file') {
      const file = it.getAsFile();
      if (file) {
        handleUpload(file, true);
        break;
      }
    }
  }
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'x') {
    e.preventDefault();
    socket.send({ type: 'room:panic' });
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && stage.selectedId) {
    if (document.activeElement?.tagName === 'INPUT') return;
    stage.removeWithHistory(stage.selectedId);
  }
});

els.shareBtn.onclick = () => els.shareModal.classList.add('open');
els.closeModalBtn.onclick = () => els.shareModal.classList.remove('open');
els.shareModal.addEventListener('click', (e) => {
  if (e.target === els.shareModal) els.shareModal.classList.remove('open');
});
els.copyObsBtn.onclick = () => copyText(els.obsUrlInput.value, 'Enlace de OBS copiado');
els.copyModBtn.onclick = () => copyText(els.modUrlInput.value, 'Enlace de mods copiado');
els.copyModCodeBtn.onclick = () => copyText(els.modCodeInput.value, 'Código de mods copiado');

async function regenerate(target) {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/tokens/regenerate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminToken: token, target }),
  });
  const data = await res.json();
  if (res.ok && data.tokens) {
    tokens = data.tokens;
    updateShareInputs();
    showToast('Enlace rotado. El anterior quedó invalidado.');
  } else {
    showToast(data.error || 'Error al rotar enlace');
  }
}

els.regenObsBtn.onclick = () => regenerate('overlayToken');
els.regenModBtn.onclick = () => regenerate('modToken');
els.regenDockBtn.onclick = () => regenerate('dockToken');
els.copyDockBtn.onclick = () => copyText(els.dockUrlInput.value, 'Enlace del panel de OBS copiado');

// --- Sidebar Tabs (Bandeja / Cola / Alertas / Chat / Código) ---
function switchSidebarTab(tab) {
  const isTray = tab === 'tray';
  const isQueue = tab === 'queue';
  const isAlerts = tab === 'alerts';
  const isChat = tab === 'chat';
  const isCode = tab === 'code';
  els.trayPanel.style.display = isTray ? 'flex' : 'none';
  els.queuePanel.style.display = isQueue ? 'flex' : 'none';
  els.alertsPanel.style.display = isAlerts ? 'flex' : 'none';
  if (els.chatPanel) els.chatPanel.style.display = isChat ? 'flex' : 'none';
  if (els.codePanel) els.codePanel.style.display = isCode ? 'flex' : 'none';
  els.tabTrayBtn.classList.toggle('active', isTray);
  els.tabTrayBtn.setAttribute('aria-selected', String(isTray));
  els.tabQueueBtn.classList.toggle('active', isQueue);
  els.tabQueueBtn.setAttribute('aria-selected', String(isQueue));
  els.tabAlertsBtn.classList.toggle('active', isAlerts);
  els.tabAlertsBtn.setAttribute('aria-selected', String(isAlerts));
  if (els.tabChatBtn) {
    els.tabChatBtn.classList.toggle('active', isChat);
    els.tabChatBtn.setAttribute('aria-selected', String(isChat));
  }
  if (els.tabCodeBtn) {
    els.tabCodeBtn.classList.toggle('active', isCode);
    els.tabCodeBtn.setAttribute('aria-selected', String(isCode));
  }
}

els.tabTrayBtn.onclick = () => switchSidebarTab('tray');
els.tabQueueBtn.onclick = () => switchSidebarTab('queue');
els.tabAlertsBtn.onclick = () => switchSidebarTab('alerts');
if (els.tabChatBtn) els.tabChatBtn.onclick = () => switchSidebarTab('chat');
if (els.tabCodeBtn) els.tabCodeBtn.onclick = () => switchSidebarTab('code');

els.chatThemeGrid?.addEventListener('click', (e) => {
  const card = e.target.closest('.chat-theme-card');
  if (!card) return;
  const style = card.dataset.chatStyle;
  if (!style) return;
  els.chatStyle.value = style;
  els.chatThemeGrid.querySelectorAll('.chat-theme-card').forEach((btn) => {
    btn.classList.toggle('active', btn === card);
  });
  saveChatSettings(`Tema de chat: ${card.querySelector('.chat-theme-name')?.textContent || style}`);
});

// --- Isolated Visual Code Widgets ---
const WIDGET_TEMPLATES = {
  clock: {
    name: 'Reloj neón',
    code: `<style>
  .box { height:100%; display:flex; align-items:center; justify-content:center; }
  .clk { font:700 42px/1 ui-monospace,monospace; color:#fff; padding:12px 22px; border-radius:14px; background:rgba(9,10,16,.85); border:2px solid #8b5cf6; box-shadow:0 0 22px rgba(139,92,246,.55); letter-spacing:.06em; }
</style>
<div class="box"><div class="clk" id="c">00:00:00</div></div>
<script>
  const el = document.getElementById('c');
  const tick = () => el.textContent = new Date().toLocaleTimeString('es-ES', { hour12:false });
  tick(); setInterval(tick, 1000);
</script>`,
  },
  particles: {
    name: 'Partículas brillantes',
    code: `<canvas id="cv" style="width:100%;height:100%;display:block"></canvas>
<script>
  const c = document.getElementById('cv'), ctx = c.getContext('2d');
  const fit = () => { c.width = innerWidth; c.height = innerHeight; };
  fit(); addEventListener('resize', fit);
  const pts = Array.from({length:36}, () => ({ x:Math.random()*c.width, y:Math.random()*c.height, r:2+Math.random()*4, v:.5+Math.random()*1.4, a:.3+Math.random()*.7 }));
  (function loop(){
    ctx.clearRect(0,0,c.width,c.height);
    for(const p of pts){
      p.y += p.v; if(p.y > c.height + 10){ p.y = -10; p.x = Math.random()*c.width; }
      ctx.fillStyle = 'rgba(167,139,250,'+p.a+')';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
    }
    requestAnimationFrame(loop);
  })();
</script>`,
  },
  frame: {
    name: 'Marco animado RGB',
    code: `<style>
  @keyframes spin { to { filter: hue-rotate(360deg); } }
  .fr { box-sizing:border-box; width:100%; height:100%; border-radius:18px; border:5px solid #8b5cf6; box-shadow:inset 0 0 24px rgba(139,92,246,.45), 0 0 24px rgba(56,189,248,.45); animation:spin 5s linear infinite; }
</style>
<div class="fr"></div>`,
  },
};

function renderWidgetPreview() {
  if (!els.widgetPreviewBox) return;
  const code = (els.widgetCode?.value || '').trim();
  els.widgetPreviewBox.replaceChildren();
  if (code) {
    els.widgetPreviewBox.appendChild(buildSandboxedWidgetFrame(code));
  }
}

els.codePanel?.querySelectorAll('[data-widget-tpl]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tpl = WIDGET_TEMPLATES[btn.dataset.widgetTpl];
    if (!tpl) return;
    els.widgetName.value = tpl.name;
    els.widgetCode.value = tpl.code;
    renderWidgetPreview();
  });
});

els.widgetPreviewBtn?.addEventListener('click', renderWidgetPreview);

els.codeWidgetForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = (els.widgetName.value || '').trim() || 'Recurso visual';
  const code = (els.widgetCode.value || '').trim();
  if (!code) return;
  socket?.send({ type: 'widget:add', name, code, width: 30, height: 26, autoSpawn: true, reqId: stage.newReq() });
  showToast('Recurso visual añadido al directo');
});

function openPlatformChatConfig(platform) {
  switchSidebarTab('chat');
  if (els.chatPlatform) {
    els.chatPlatform.value = platform;
    els.chatChannel.placeholder =
      platform === 'youtube'
        ? 'URL del directo o ID de YouTube (11 caracteres)'
        : 'Ej. elrubius (usuario de Twitch)';
  }
  els.chatChannel?.focus();
}

els.twitchStatusBtn?.addEventListener('click', () => openPlatformChatConfig('twitch'));
els.youtubeStatusBtn?.addEventListener('click', () => openPlatformChatConfig('youtube'));

function collectChatSettings() {
  return {
    enabled: Boolean(els.chatEnabledToggle?.checked),
    platform: els.chatPlatform?.value === 'youtube' ? 'youtube' : 'twitch',
    channel: (els.chatChannel?.value || '').trim(),
    style: els.chatStyle?.value || 'cards',
    position: els.chatPosition?.value || 'bottom-left',
    maxMessages: Math.max(1, Math.min(15, Number(els.chatMaxMessages?.value) || 5)),
    activeSeconds: Math.max(0, Math.min(120, Number(els.chatActiveSeconds?.value ?? 12))),
  };
}

function saveChatSettings(toastMsg) {
  const chat = collectChatSettings();
  socket?.send({ type: 'room:settings', settings: { chat } });
  if (toastMsg) showToast(toastMsg);
}

els.chatPlatform?.addEventListener('change', () => {
  els.chatChannel.placeholder =
    els.chatPlatform.value === 'youtube'
      ? 'URL del directo o ID de YouTube (11 caracteres)'
      : 'Ej. elrubius (usuario de Twitch)';
});

els.chatEnabledToggle?.addEventListener('change', () => {
  saveChatSettings(els.chatEnabledToggle.checked ? 'Chat en pantalla activado' : 'Chat en pantalla ocultado');
});

els.chatForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  saveChatSettings('Configuración de chat guardada');
});

els.chatTestBtn?.addEventListener('click', () => {
  if (!els.chatEnabledToggle.checked) {
    els.chatEnabledToggle.checked = true;
    saveChatSettings();
  }
  const samples = [
    { author: 'CarlosMod', text: '¡Buena jugada! El chat está explotando 🔥', color: '#a78bfa' },
    { author: 'LuciaGG', text: 'Se ve súper limpio el overlay con este diseño', color: '#34d399' },
    { author: 'EijiViewer', text: 'Probando la opacidad automática del chat en directo', color: '#60a5fa' },
  ];
  const pick = samples[Math.floor(Math.random() * samples.length)];
  socket?.send({ type: 'chat:test', ...pick });
});

function renderQueue() {
  const list = Array.from(queue.values()).reverse();
  setTabCount(els.queueCount, list.length);
  els.queueList.innerHTML = '';

  if (!list.length) {
    els.queueList.innerHTML = '<div class="empty-state">No hay envíos pendientes por aprobar.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of list) {
    const card = document.createElement('div');
    card.className = 'tray-card';
    card.style.cursor = 'default';

    const preview = document.createElement('div');
    preview.className = 'tray-preview';
    if (item.kind === 'image') {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.fetchPriority = 'low';
      img.src = item.url;
      preview.appendChild(img);
    } else if (item.kind === 'video') {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.muted = true;
      vid.controls = true;
      vid.playsInline = true;
      vid.src = item.url;
      preview.appendChild(vid);
    } else if (item.kind === 'audio') {
      preview.textContent = `Audio: ${item.name}`;
    } else if (item.kind === 'youtube') {
      preview.appendChild(youtubePreview(item));
    } else if (item.kind === 'widget') {
      const badge = document.createElement('div');
      badge.style.padding = '10px';
      badge.style.textAlign = 'center';
      badge.style.color = 'var(--text)';
      badge.style.fontWeight = '600';
      badge.style.fontSize = '12px';
      badge.textContent = `</> ${item.name}`;
      preview.appendChild(badge);
    } else {
      preview.textContent = item.text || item.name;
    }

    const meta = document.createElement('div');
    meta.style.fontSize = '12px';
    meta.style.color = 'var(--muted)';
    meta.textContent = `@${item.sender} (${item.mimeType === 'image/gif' ? 'GIF' : item.kind === 'youtube' ? 'YouTube' : item.kind.toUpperCase()})`;

    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '6px';

    const approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'btn btn-primary btn-sm';
    approveBtn.style.flex = '1';
    approveBtn.textContent = 'Aprobar';
    approveBtn.onclick = () => {
      socket.send({ type: 'queue:approve', id: item.id, spawn: true });
      showToast('Aprobado y colocado en el margen');
    };

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'btn btn-danger-soft btn-sm';
    rejectBtn.textContent = 'Rechazar';
    rejectBtn.onclick = () => {
      socket.send({ type: 'queue:reject', id: item.id });
      showToast('Envío rechazado');
    };

    row.append(approveBtn, rejectBtn);
    card.append(preview, meta, row);
    frag.append(card);
  }
  els.queueList.append(frag);
}

function formatCountdown(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `en ${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `en ${m}m ${s}s`;
}

function renderAlerts() {
  const list = Array.from(alerts.values()).sort((a, b) => a.triggerAt - b.triggerAt);
  setTabCount(els.alertCount, list.length);
  els.alertsList.innerHTML = '';

  if (!list.length) {
    els.alertsList.innerHTML = '<div class="empty-state">No hay alertas programadas.</div>';
    return;
  }

  const now = Date.now();
  for (const al of list) {
    const card = document.createElement('div');
    card.className = 'tray-card';
    card.style.cursor = 'default';

    const title = document.createElement('div');
    title.style.fontSize = '13px';
    title.style.fontWeight = '600';
    title.textContent = al.title;

    const sub = document.createElement('div');
    sub.style.fontSize = '12px';
    sub.style.color = 'var(--muted)';
    sub.textContent = al.message
      ? `${al.message} (${formatCountdown(al.triggerAt - now)})`
      : `Sale ${formatCountdown(al.triggerAt - now)}`;

    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '6px';

    const fireBtn = document.createElement('button');
    fireBtn.type = 'button';
    fireBtn.className = 'btn btn-sm';
    fireBtn.textContent = 'Lanzar ya';
    fireBtn.onclick = () => socket.send({ type: 'alert:trigger_now', id: al.id });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-ghost btn-sm';
    cancelBtn.textContent = 'Cancelar';
    cancelBtn.onclick = () => socket.send({ type: 'alert:cancel', id: al.id });

    row.append(fireBtn, cancelBtn);
    card.append(title, sub, row);
    els.alertsList.append(card);
  }
}

els.alertForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const title = els.alertTitle.value.trim();
  if (!title) return;
  socket.send({
    type: 'alert:schedule',
    title,
    message: els.alertMessage.value.trim(),
    delaySec: Number(els.alertDelay.value),
    durationSec: Number(els.alertDuration.value),
  });
  els.alertTitle.value = '';
  els.alertMessage.value = '';
  showToast('Alerta programada');
});

setInterval(() => {
  if (alerts.size > 0 && els.alertsPanel.style.display !== 'none') {
    renderAlerts();
  }
}, 1000);

// --- Manual Moderator Permissions Whitelist ---
function renderAllowedMods() {
  els.allowedModsList.innerHTML = '';
  if (!allowedMods.length) {
    els.allowedModsList.innerHTML =
      '<div style="font-size:12px;color:var(--muted);padding:6px 2px">Aún no has agregado moderadores. Solo los correos de esta lista podrán entrar.</div>';
    return;
  }
  for (const entry of allowedMods) {
    const email = typeof entry === 'string' ? entry : entry.email;
    const level = typeof entry === 'string' ? 'modbeginner' : entry.level;

    const row = document.createElement('div');
    row.className = 'mod-chip-row';
    row.style.gap = '8px';

    const icon = modLevelIcon(level, 16);
    icon.style.marginLeft = '2px';
    const span = document.createElement('span');
    span.style.overflow = 'hidden';
    span.style.textOverflow = 'ellipsis';
    span.style.flex = '1';
    span.textContent = email;
    span.title = `${email} · ${modLevelInfo(level).label}`;

    const sel = document.createElement('select');
    sel.className = 'input';
    sel.style.width = '126px';
    sel.style.height = '26px';
    sel.style.fontSize = '11.5px';
    sel.style.padding = '0 6px';
    for (const optVal of ['modbeginner', 'modmedium', 'modexpert']) {
      const opt = document.createElement('option');
      opt.value = optVal;
      opt.textContent = modLevelInfo(optVal).label;
      if (optVal === level) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.onchange = () => {
      socket.send({ type: 'mods:set_level', email, level: sel.value });
      showToast(`${email} ahora es ${modLevelInfo(sel.value).label}`);
    };

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'btn btn-ghost btn-sm';
    rm.textContent = 'Quitar';
    rm.onclick = () => {
      socket.send({ type: 'mods:remove', email });
      showToast(`Moderador quitado: ${email}`);
    };

    // Only the owner's session can change who moderates (the OBS dock link can't)
    row.append(icon, span, ...(canManage ? [sel, rm] : []));
    els.allowedModsList.append(row);
  }
}

// Legend of mod levels with their icons
{
  const legend = document.getElementById('modLevelsLegend');
  const short = { modbeginner: 'todo pasa por tu Cola', modmedium: 'fotos directo, GIFs a tu Cola, sin videos', modexpert: 'puede subir todo' };
  for (const level of ['modbeginner', 'modmedium', 'modexpert']) {
    const item = document.createElement('div');
    item.className = 'mod-levels-legend-item';
    const text = document.createElement('span');
    text.textContent = short[level];
    item.append(modLevelBadge(level, 13), text);
    legend?.append(item);
  }
}

els.addModForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = els.addModEmailInput.value.trim().toLowerCase();
  const level = els.addModLevelSelect.value;
  if (!email) return;
  socket.send({ type: 'mods:add', email, level });
  els.addModEmailInput.value = '';
  showToast(`Moderador autorizado (${modLevelInfo(level).label}): ${email}`);
});

// --- Draggable Low-Latency WebRTC Preview (480p @ 15fps) ---
makePanelDraggable(els.studioPreviewFloat, els.studioPreviewBar);

els.studioPreviewSizeBtn.onclick = () => {
  const isCompact = els.studioPreviewFloat.classList.toggle('compact');
  els.studioPreviewSizeBtn.textContent = isCompact ? 'Normal' : 'Mini';
};

async function createRtcOfferForViewer(viewerId) {
  if (!localPreviewStream) return;
  const old = rtcPeers.get(viewerId);
  if (old) old.pc.close();

  const pc = new RTCPeerConnection(RTC_CONFIG);
  const entry = { pc, pendingIce: [] };
  rtcPeers.set(viewerId, entry);

  for (const track of localPreviewStream.getTracks()) {
    pc.addTrack(track, localPreviewStream);
  }

  pc.onicecandidate = (e) => {
    if (e.candidate) {
      socket.send({ type: 'rtc:ice', targetId: viewerId, candidate: e.candidate });
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
      pc.close();
      rtcPeers.delete(viewerId);
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  socket.send({ type: 'rtc:offer', targetId: viewerId, sdp: offer });
}

function stopStreamPreview() {
  if (localPreviewStream) {
    for (const t of localPreviewStream.getTracks()) t.stop();
    localPreviewStream = null;
  }
  for (const entry of rtcPeers.values()) entry.pc.close();
  rtcPeers.clear();
  els.studioPreviewVideo.srcObject = null;
  els.studioPreviewFloat.classList.remove('open');
  els.streamPreviewBtn.textContent = 'Retransmitir vista';
  els.streamPreviewBtn.classList.remove('btn-danger-soft');
  socket?.send({ type: 'rtc:stream_state', active: false });
}

async function startStreamPreview() {
  let stream = null;

  // 1. If OBS Virtual Camera is already visible in devices, grab it silently (0 popups)
  if (navigator.mediaDevices?.enumerateDevices && navigator.mediaDevices?.getUserMedia) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const obsCam = devices.find(
        (d) => d.kind === 'videoinput' && /obs virtual camera/i.test(d.label || '')
      );
      if (obsCam) {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: obsCam.deviceId },
            width: { ideal: 854, max: 854 },
            height: { ideal: 480, max: 480 },
            frameRate: { ideal: 15, max: 20 },
          },
          audio: false,
        });
      }
    } catch {
      // Fall through to screen capture
    }
  }

  // 2. Screen / Window picker (lets you pick OBS window directly in Chrome/Edge)
  if (!stream && navigator.mediaDevices?.getDisplayMedia) {
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { max: 854 }, height: { max: 480 }, frameRate: { max: 15 } },
        audio: false,
      });
    } catch {
      // Cancelled or unavailable
    }
  }

  // 3. Final fallback: default camera (picks OBS Virtual Camera if set as default)
  if (!stream && navigator.mediaDevices?.getUserMedia) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { max: 854 }, height: { max: 480 }, frameRate: { max: 15 } },
        audio: false,
      });
    } catch {
      // Denied
    }
  }

  if (!stream) {
    showToast(
      'Abre el Studio en Chrome o Edge, o activa "Iniciar cámara virtual" en OBS.',
      4500
    );
    return;
  }

  localPreviewStream = stream;
  els.studioPreviewVideo.srcObject = stream;
  els.studioPreviewVideo.play().catch(() => {});
  els.studioPreviewFloat.classList.add('open');
  els.streamPreviewBtn.textContent = 'Detener vista';
  els.streamPreviewBtn.classList.add('btn-danger-soft');
  stream.getVideoTracks()[0]?.addEventListener('ended', stopStreamPreview);
  socket.send({ type: 'rtc:stream_state', active: true });
  showToast('Retransmitiendo vista ligera (480p) a tus mods');
}

els.streamPreviewBtn.onclick = () => {
  if (localPreviewStream) stopStreamPreview();
  else startStreamPreview();
};
els.studioPreviewStopBtn.onclick = stopStreamPreview;
