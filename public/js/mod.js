import {
  InteractiveStage,
  RTC_CONFIG,
  RoomSocket,
  initThemeToggle,
  makePanelDraggable,
  openProfileModal,
  sendTextMeme,
  youtubePreview,
  showToast,
  uploadMedia,
  modLevelBadge,
  modLevelInfo,
} from '/shared.js';

initThemeToggle(document.getElementById('themeToggleBtn'));

// Code input: uppercase letters, digits and dash only (was an inline oninput, not allowed by the CSP)
document.getElementById('codeInput')?.addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
});

const params = new URLSearchParams(location.search);
const roomId = params.get('room');
let modToken = params.get('token') || sessionStorage.getItem(`ss_mod_token_${roomId}`) || '';

if (!roomId) {
  document.body.innerHTML = '<div class="empty-state" style="padding:80px">Enlace de moderación inválido.</div>';
  throw new Error('Missing room');
}

const els = {
  roomTitle: document.getElementById('roomTitle'),
  wsStatus: document.getElementById('wsStatus'),
  wsStatusText: document.getElementById('wsStatusText'),
  modeText: document.getElementById('modeText'),
  roleBadge: document.getElementById('roleBadge'),
  permHint: document.getElementById('permHint'),
  modAvatar: document.getElementById('modAvatar'),
  modUserLabel: document.getElementById('modUserLabel'),
  modNameBtn: document.getElementById('modNameBtn'),
  loginGate: document.getElementById('loginGate'),
  modGoogleLoginBtn: document.getElementById('modGoogleLoginBtn'),
  deniedGate: document.getElementById('deniedGate'),
  deniedEmail: document.getElementById('deniedEmail'),
  codeGate: document.getElementById('codeGate'),
  modPreviewFloat: document.getElementById('modPreviewFloat'),
  modPreviewBar: document.getElementById('modPreviewBar'),
  modPreviewVideo: document.getElementById('modPreviewVideo'),
  modPreviewSizeBtn: document.getElementById('modPreviewSizeBtn'),
  modPreviewHideBtn: document.getElementById('modPreviewHideBtn'),
  showPreviewBtn: document.getElementById('showPreviewBtn'),
  codeForm: document.getElementById('codeForm'),
  codeInput: document.getElementById('codeInput'),
  codeSubmitBtn: document.getElementById('codeSubmitBtn'),
  modWorkspace: document.getElementById('modWorkspace'),
  liveStagePanel: document.getElementById('liveStagePanel'),
  stageHint: document.getElementById('stageHint'),
  modStageCanvas: document.getElementById('modStageCanvas'),
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('fileInput'),
  textInput: document.getElementById('textInput'),
  sendTextBtn: document.getElementById('sendTextBtn'),
  trayList: document.getElementById('trayList'),
  trayCount: document.getElementById('trayCount'),
};

let currentUser = null;
let modLevel = 'modbeginner';
let allowModsLive = false;
let tray = new Map();
let socket = null;
let rtcPc = null;
let pendingModIce = [];

makePanelDraggable(els.modPreviewFloat, els.modPreviewBar);
els.modPreviewBar.addEventListener('pointerdown', () => {
  els.modPreviewFloat.style.transform = 'none';
});
els.modPreviewSizeBtn.onclick = () => {
  const isCompact = els.modPreviewFloat.classList.toggle('compact');
  els.modPreviewSizeBtn.textContent = isCompact ? 'Normal' : 'Mini';
};
els.modPreviewHideBtn.onclick = () => {
  els.modPreviewFloat.classList.remove('open');
};
els.showPreviewBtn.onclick = () => {
  els.modPreviewFloat.classList.add('open');
  socket?.send({ type: 'rtc:request_offer' });
};

function closeModRtc() {
  if (rtcPc) {
    rtcPc.close();
    rtcPc = null;
  }
  pendingModIce = [];
  els.modPreviewVideo.srcObject = null;
  els.modPreviewFloat.classList.remove('open');
  els.showPreviewBtn.style.display = 'none';
}

async function handleIncomingOffer(fromId, sdp) {
  if (rtcPc) rtcPc.close();
  pendingModIce = [];
  const pc = new RTCPeerConnection(RTC_CONFIG);
  rtcPc = pc;

  pc.ontrack = (e) => {
    const stream = (e.streams && e.streams[0]) || new MediaStream([e.track]);
    els.modPreviewVideo.srcObject = stream;
    els.modPreviewVideo.play().catch(() => {});
    els.modPreviewFloat.classList.add('open');
    els.showPreviewBtn.style.display = 'inline-flex';
  };

  pc.onicecandidate = (e) => {
    if (e.candidate) {
      socket?.send({ type: 'rtc:ice', targetId: fromId, candidate: e.candidate });
    }
  };

  await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  for (const c of pendingModIce) {
    await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
  }
  pendingModIce = [];

  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket?.send({ type: 'rtc:answer', targetId: fromId, sdp: answer });
}

function getSender() {
  return currentUser?.name || 'mod';
}

const stage = new InteractiveStage({
  canvasEl: els.modStageCanvas,
  canEdit: false,
  onUpdate: (id, patch, commit) => socket?.send({ type: 'stage:update', id, patch, commit }),
  onRemove: (id) => socket?.send({ type: 'stage:remove', id }),
  onDropTrayItem: (trayId, x, y, reqId) => socket?.send({ type: 'stage:spawn', trayId, x, y, reqId }),
  onRestore: (id) => socket?.send({ type: 'stage:restore', id }),
  onMediaControl: (id, action) => socket?.send({ type: 'stage:media', id, action }),
  onDropLocalFile: (file) => handleUpload(file),
  onCursorMove: (x, y) => socket?.send({ type: 'cursor:move', x, y }),
  onDraw: (stroke) => socket?.send({ type: 'stage:draw', ...stroke }),
  onAddText: (t) => socket?.send({ type: 'stage:text', ...t }),
});

// What this mod sent that waits for the streamer's approval (only they see it)
let pending = new Map();
// Tray items this mod sent (they can delete them; Mod experto can delete anything)
let myTrayIds = new Set();

function canDeleteTrayItem(id) {
  return modLevel === 'modexpert' || myTrayIds.has(id);
}

function canMoveLive() {
  return allowModsLive && modLevel !== 'modbeginner';
}

function applyModeUI(skipTrayRender = false) {
  const canMove = canMoveLive();
  // Everyone sees the canvas; it is greyed out and view-only when this mod can't move things
  els.liveStagePanel.style.display = 'flex';
  els.liveStagePanel.classList.toggle('stage-readonly', !canMove);
  els.stageHint.textContent = canMove
    ? 'El margen gris queda fuera de cámara en OBS; arrastra hacia el centro blanco para mostrarlo'
    : modLevel === 'modbeginner'
      ? 'Solo vista: lo que envíes aparece cuando el streamer lo aprueba'
      : 'Solo vista: el streamer no ha activado Mods en vivo';
  stage.setCanEdit(canMove);
  els.roleBadge.style.display = 'inline-flex';
  els.roleBadge.replaceChildren(modLevelBadge(modLevel));
  els.modeText.style.display = 'inline';
  els.modeText.textContent = canMove ? 'Mods en vivo activo' : allowModsLive ? 'Solo vista' : 'Modo bandeja';
  els.modeText.style.color = canMove ? 'var(--emerald)' : 'var(--muted)';

  const info = modLevelInfo(modLevel);
  els.permHint.textContent = `${info.label}: ${info.hint}`;
  if (!skipTrayRender) renderTray();
}

function renderTray() {
  const canMove = canMoveLive();
  const list = [
    ...Array.from(pending.values()).reverse().map((item) => ({ item, isPending: true })),
    ...Array.from(tray.values()).reverse().map((item) => ({ item, isPending: false })),
  ];
  els.trayCount.textContent = String(list.length);
  els.trayList.innerHTML = '';

  if (!list.length) {
    els.trayList.innerHTML = '<div class="empty-state">La bandeja está vacía.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const { item, isPending } of list) {
    const card = document.createElement('div');
    card.className = isPending ? 'tray-card tray-card-pending' : 'tray-card';
    card.draggable = canMove && !isPending;
    card.addEventListener('dragstart', (e) => {
      if (!canMove || isPending) return;
      e.dataTransfer.setData('text/x-streamstage-tray', item.id);
    });

    const preview = document.createElement('div');
    preview.className = 'tray-preview';
    preview.style.height = '88px';
    if (item.kind === 'image') {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.fetchPriority = 'low';
      img.src = item.url;
      preview.appendChild(img);
    } else if (item.kind === 'video') {
      preview.textContent = `Video: ${item.name}`;
    } else if (item.kind === 'audio') {
      preview.textContent = `Audio: ${item.name}`;
    } else if (item.kind === 'youtube') {
      preview.appendChild(youtubePreview(item));
    } else if (item.kind === 'widget') {
      preview.textContent = `</> ${item.name}`;
    } else {
      preview.textContent = item.text || item.name;
    }

    if (canMove && !isPending) {
      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'tray-quick-send';
      sendBtn.title = 'Colocar en margen fuera de cámara';
      sendBtn.textContent = '↗';
      sendBtn.onclick = () => socket?.send({ type: 'stage:spawn', trayId: item.id, reqId: stage.newReq() });
      preview.appendChild(sendBtn);
    }

    const footer = document.createElement('div');
    footer.className = 'tray-footer';
    const sender = document.createElement('span');
    sender.className = 'tray-sender';
    sender.textContent = item.sender.startsWith('@') ? item.sender : `@${item.sender}`;
    footer.append(sender);
    if (isPending) {
      const tag = document.createElement('span');
      tag.className = 'pending-tag';
      tag.textContent = 'Esperando aprobación';
      footer.append(tag);
    }
    if (isPending || canDeleteTrayItem(item.id)) {
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'tray-dismiss';
      dismiss.title = isPending ? 'Retirar envío' : 'Quitar de la bandeja';
      dismiss.textContent = '×';
      dismiss.onclick = () => {
        if (isPending) {
          pending.delete(item.id);
          renderTray();
          socket?.send({ type: 'queue:withdraw', id: item.id });
        } else {
          socket?.send({ type: 'tray:remove', id: item.id });
        }
      };
      footer.append(dismiss);
    }

    card.append(preview, footer);
    frag.append(card);
  }
  els.trayList.append(frag);
}

async function handleUpload(file) {
  if (!modToken) return;
  try {
    showToast('Procesando archivo...');
    const res = await uploadMedia({ roomId, token: modToken, file, sender: getSender(), autoSpawn: allowModsLive && modLevel !== 'modbeginner' });
    if (res.queued) {
      if (res.item) pending.set(res.item.id, res.item);
      renderTray();
      showToast('Enviado a la cola de aprobación del streamer', 3200);
    } else {
      if (res.item) myTrayIds.add(res.item.id);
      renderTray();
      showToast(allowModsLive && modLevel !== 'modbeginner' ? 'Colocado en margen fuera de cámara' : 'Enviado a la bandeja');
    }
  } catch (err) {
    showToast(err.message, 3500);
  }
}

function startModSession(token) {
  modToken = token;
  sessionStorage.setItem(`ss_mod_token_${roomId}`, token);
  els.loginGate.style.display = 'none';
  els.codeGate.style.display = 'none';
  els.modWorkspace.style.display = 'flex';
  els.wsStatus.style.display = 'inline-flex';

  socket = new RoomSocket({
    roomId,
    token: modToken,
    name: getSender(),
    email: currentUser?.email || '',
    onStatus: (st) => {
      if (st === 'deleted') {
        sessionStorage.removeItem(`ss_mod_token_${roomId}`);
        closeModRtc();
        els.modWorkspace.style.display = 'none';
        showToast('El streamer eliminó esta sala.', 5000);
        return;
      }
      if (st === 'removed') {
        sessionStorage.removeItem(`ss_mod_token_${roomId}`);
        closeModRtc();
        els.modWorkspace.style.display = 'none';
        els.deniedEmail.textContent = currentUser?.email || '';
        els.deniedGate.style.display = 'flex';
        return;
      }
      if (st === 'revoked') {
        sessionStorage.removeItem(`ss_mod_token_${roomId}`);
        closeModRtc();
        els.modWorkspace.style.display = 'none';
        els.codeGate.style.display = 'flex';
        showToast('El streamer rotó el código. Pide el código nuevo.', 5000);
        return;
      }
      els.wsStatus.className = 'status-inline' + (st === 'connected' ? ' online' : ' warn');
      els.wsStatusText.textContent = st === 'connected' ? 'Conectado' : 'Reconectando...';
    },
    onMessage: (msg) => {
      switch (msg.type) {
        case 'sync': {
          els.roomTitle.textContent = msg.title || 'Moderación';
          modLevel = msg.modLevel || 'modbeginner';
          allowModsLive = Boolean(msg.settings?.allowModsLive);
          tray = new Map((msg.tray || []).map((i) => [i.id, i]));
          pending = new Map((msg.myPending || []).map((i) => [i.id, i]));
          myTrayIds = new Set(msg.myTrayIds || []);
          els.trayCount.textContent = String(tray.size + pending.size);
          applyModeUI(true);
          // Let the UI shell paint first; hydrate stage and tray media afterward
          const stageSnapshot = msg.stage || [];
          requestAnimationFrame(() => {
            stage.setItems(stageSnapshot);
            setTimeout(() => renderTray(), 0);
          });
          if (msg.previewActive) {
            socket?.send({ type: 'rtc:request_offer' });
          }
          break;
        }
        case 'queue:resolved':
          if (msg.approved) myTrayIds.add(msg.id);
          if (pending.delete(msg.id)) {
            renderTray();
            showToast(msg.approved ? 'El streamer aprobó tu envío' : 'El streamer descartó tu envío', 2800);
          }
          break;
        case 'notice':
          showToast(msg.message);
          break;
        case 'mod:level':
          modLevel = msg.modLevel || 'modbeginner';
          applyModeUI();
          showToast(`El streamer cambió tu permiso a ${modLevelInfo(modLevel).label}`);
          break;
        case 'rtc:stream_state':
          if (msg.active) {
            els.showPreviewBtn.style.display = 'inline-flex';
            socket?.send({ type: 'rtc:request_offer' });
          } else {
            closeModRtc();
          }
          break;
        case 'rtc:offer':
          if (msg.fromId && msg.sdp) {
            handleIncomingOffer(msg.fromId, msg.sdp).catch(() => {});
          }
          break;
        case 'rtc:ice':
          if (rtcPc && msg.candidate) {
            if (rtcPc.remoteDescription) {
              rtcPc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
            } else {
              pendingModIce.push(msg.candidate);
            }
          }
          break;
        case 'cursor:move':
          stage.updateRemoteCursor(msg);
          break;
        case 'cursor:rename':
          stage.renameRemoteCursor(msg.clientId, msg.name);
          break;
        case 'cursor:leave':
          stage.removeRemoteCursor(msg.clientId);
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
          allowModsLive = Boolean(msg.settings?.allowModsLive);
          if (msg.stage) stage.setItems(msg.stage);
          applyModeUI();
          break;
        case 'room:panic':
          stage.clearAll();
          showToast('El streamer limpió la pantalla');
          break;
      }
    },
  });
}

async function bootstrap() {
  // Run auth, whitelist, and optional saved-token checks in parallel to avoid serial round-trips
  const [meRes, accessRes, tokenRes] = await Promise.all([
    fetch('/api/auth/me'),
    fetch(`/api/rooms/${encodeURIComponent(roomId)}/mod-access`),
    modToken ? fetch(`/api/rooms/${encodeURIComponent(roomId)}/auth?token=${encodeURIComponent(modToken)}`) : Promise.resolve(null),
  ]);
  const data = await meRes.json().catch(() => ({}));

  if (!data.authenticated || !data.user) {
    const returnUrl = `/mod?room=${encodeURIComponent(roomId)}`;
    els.modGoogleLoginBtn.href = `/api/auth/google?returnTo=${encodeURIComponent(returnUrl)}`;
    els.loginGate.style.display = 'flex';
    return;
  }

  currentUser = data.user;
  els.modUserLabel.textContent = currentUser.name;
  const openModProfile = () =>
    openProfileModal({
      name: currentUser.name,
      avatarUrl: currentUser.avatarUrl,
      email: currentUser.email,
      onUpdated: (updated) => {
        currentUser = { ...currentUser, ...updated };
        els.modUserLabel.textContent = currentUser.name;
        if (currentUser.avatarUrl) {
          els.modAvatar.src = currentUser.avatarUrl;
          els.modAvatar.style.display = 'block';
        } else {
          els.modAvatar.style.display = 'none';
        }
        socket?.send({ type: 'user:rename', name: currentUser.name });
      },
    });
  els.modNameBtn.onclick = openModProfile;
  els.modAvatar.style.cursor = 'pointer';
  els.modAvatar.title = 'Personalizar perfil';
  els.modAvatar.onclick = openModProfile;
  if (currentUser.avatarUrl) {
    els.modAvatar.src = currentUser.avatarUrl;
    els.modAvatar.style.display = 'block';
  }

  // Strict whitelist check: if not added by streamer, never open code gate or board!
  const accessData = await accessRes.json().catch(() => ({ allowed: false }));
  if (!accessRes.ok || !accessData.allowed) {
    els.deniedEmail.textContent = currentUser.email || '';
    els.deniedGate.style.display = 'flex';
    return;
  }

  // If we already have a valid token in sessionStorage, reuse the parallel verification
  if (modToken) {
    if (tokenRes?.ok) {
      startModSession(modToken);
      return;
    }
    sessionStorage.removeItem(`ss_mod_token_${roomId}`);
    modToken = '';
  }

  els.codeGate.style.display = 'flex';
  els.codeInput.focus();
}

els.codeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.codeSubmitBtn.disabled = true;
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/mod-join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: els.codeInput.value.trim() }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Código incorrecto');
    startModSession(data.modToken);
  } catch (err) {
    showToast(err.message, 3200);
    els.codeSubmitBtn.disabled = false;
  }
});

els.dropzone.onclick = () => els.fileInput.click();
els.fileInput.addEventListener('change', () => {
  const file = els.fileInput.files?.[0];
  if (file) handleUpload(file);
  els.fileInput.value = '';
});

els.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.dropzone.classList.add('drag-over');
});
els.dropzone.addEventListener('dragleave', () => els.dropzone.classList.remove('drag-over'));
els.dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  els.dropzone.classList.remove('drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (file) handleUpload(file);
});

window.addEventListener('paste', (e) => {
  if (!modToken) return;
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const it of items) {
    if (it.kind === 'file') {
      const file = it.getAsFile();
      if (file) {
        handleUpload(file);
        break;
      }
    }
  }
});

els.sendTextBtn.addEventListener('click', async () => {
  if (!modToken) return;
  const text = els.textInput.value.trim();
  if (!text) return;
  els.textInput.value = '';
  try {
    const res = await sendTextMeme({
      roomId,
      token: modToken,
      text,
      sender: getSender(),
      textColor: '#ffffff',
      bgColor: '#111827',
      autoSpawn: allowModsLive && modLevel !== 'modbeginner',
    });
    if (res.queued) {
      if (res.item) pending.set(res.item.id, res.item);
      renderTray();
      showToast(`${res.item?.kind === 'youtube' ? 'Vídeo' : res.item?.kind === 'image' ? 'GIF' : 'Texto'} enviado a la cola de aprobación`, 3000);
    } else {
      if (res.item) myTrayIds.add(res.item.id);
      renderTray();
      showToast(
        allowModsLive && modLevel !== 'modbeginner'
          ? 'Colocado en margen fuera de cámara'
          : `${res.item?.kind === 'youtube' ? 'Vídeo' : res.item?.kind === 'image' ? 'GIF' : 'Texto'} enviado a la bandeja`
      );
    }
  } catch (err) {
    showToast(err.message);
  }
});

els.textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') els.sendTextBtn.click();
});

bootstrap();
