import {
  InteractiveStage,
  RTC_CONFIG,
  RoomSocket,
  buildSandboxedWidgetFrame,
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
import { LiveChatWidget } from '/js/chat-widget.js';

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
  modExpertTabs: document.getElementById('modExpertTabs'),
  modTrayHeading: document.getElementById('modTrayHeading'),
  modTrayBadge: document.getElementById('modTrayBadge'),
  modTabTrayBtn: document.getElementById('modTabTrayBtn'),
  modTabChatBtn: document.getElementById('modTabChatBtn'),
  modTabCodeBtn: document.getElementById('modTabCodeBtn'),
  modTrayPanel: document.getElementById('modTrayPanel'),
  modChatPanel: document.getElementById('modChatPanel'),
  modCodePanel: document.getElementById('modCodePanel'),
  modChatForm: document.getElementById('modChatForm'),
  modChatEnabledToggle: document.getElementById('modChatEnabledToggle'),
  modChatPlatform: document.getElementById('modChatPlatform'),
  modChatChannel: document.getElementById('modChatChannel'),
  modChatStyle: document.getElementById('modChatStyle'),
  modChatThemeGrid: document.getElementById('modChatThemeGrid'),
  modChatPosition: document.getElementById('modChatPosition'),
  modChatMaxMessages: document.getElementById('modChatMaxMessages'),
  modChatActiveSeconds: document.getElementById('modChatActiveSeconds'),
  modChatTestBtn: document.getElementById('modChatTestBtn'),
  modCodeWidgetForm: document.getElementById('modCodeWidgetForm'),
  modWidgetName: document.getElementById('modWidgetName'),
  modWidgetCode: document.getElementById('modWidgetCode'),
  modWidgetPreviewBox: document.getElementById('modWidgetPreviewBox'),
  modWidgetPreviewBtn: document.getElementById('modWidgetPreviewBtn'),
};

const modChatPreview = new LiveChatWidget(els.modStageCanvas);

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
  const isExpert = modLevel === 'modexpert';
  if (els.modExpertTabs) els.modExpertTabs.style.display = isExpert ? 'grid' : 'none';
  if (els.modTrayHeading) els.modTrayHeading.style.display = isExpert ? 'none' : '';
  if (!isExpert) switchModTab('tray');
  if (!skipTrayRender) renderTray();
}

function switchModTab(tab) {
  const isTray = tab === 'tray';
  const isChat = tab === 'chat';
  const isCode = tab === 'code';
  if (els.modTrayPanel) els.modTrayPanel.style.display = isTray ? '' : 'none';
  if (els.modChatPanel) els.modChatPanel.style.display = isChat ? '' : 'none';
  if (els.modCodePanel) els.modCodePanel.style.display = isCode ? '' : 'none';
  els.modTabTrayBtn?.classList.toggle('active', isTray);
  els.modTabChatBtn?.classList.toggle('active', isChat);
  els.modTabCodeBtn?.classList.toggle('active', isCode);
}

els.modTabTrayBtn?.addEventListener('click', () => switchModTab('tray'));
els.modTabChatBtn?.addEventListener('click', () => switchModTab('chat'));
els.modTabCodeBtn?.addEventListener('click', () => switchModTab('code'));

function applyModChatUI(chatCfg) {
  const chat = chatCfg || {
    enabled: false,
    platform: 'twitch',
    channel: '',
    style: 'cards',
    position: 'bottom-left',
    maxMessages: 5,
    activeSeconds: 12,
  };
  if (els.modChatEnabledToggle) {
    els.modChatEnabledToggle.checked = Boolean(chat.enabled);
    els.modChatPlatform.value = chat.platform || 'twitch';
    if (document.activeElement !== els.modChatChannel) els.modChatChannel.value = chat.channel || '';
    els.modChatStyle.value = chat.style || 'cards';
    els.modChatThemeGrid?.querySelectorAll('.chat-theme-card').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.chatStyle === els.modChatStyle.value);
    });
    els.modChatPosition.value = chat.position || 'bottom-left';
    els.modChatMaxMessages.value = String(chat.maxMessages ?? 5);
    els.modChatActiveSeconds.value = String(chat.activeSeconds ?? 12);
    els.modChatChannel.placeholder =
      els.modChatPlatform.value === 'youtube'
        ? 'URL del directo o ID de YouTube (11 caracteres)'
        : 'Ej. elrubius (usuario de Twitch)';
  }
  modChatPreview.applyConfig(chat);
}

function saveModChat(toastMsg) {
  const chat = {
    enabled: Boolean(els.modChatEnabledToggle?.checked),
    platform: els.modChatPlatform?.value === 'youtube' ? 'youtube' : 'twitch',
    channel: (els.modChatChannel?.value || '').trim(),
    style: els.modChatStyle?.value || 'cards',
    position: els.modChatPosition?.value || 'bottom-left',
    maxMessages: Math.max(1, Math.min(15, Number(els.modChatMaxMessages?.value) || 5)),
    activeSeconds: Math.max(0, Math.min(120, Number(els.modChatActiveSeconds?.value ?? 12))),
  };
  socket?.send({ type: 'room:settings', settings: { chat } });
  if (toastMsg) showToast(toastMsg);
}

els.modChatPlatform?.addEventListener('change', () => {
  els.modChatChannel.placeholder =
    els.modChatPlatform.value === 'youtube'
      ? 'URL del directo o ID de YouTube (11 caracteres)'
      : 'Ej. elrubius (usuario de Twitch)';
});
els.modChatEnabledToggle?.addEventListener('change', () => {
  saveModChat(els.modChatEnabledToggle.checked ? 'Chat en pantalla activado' : 'Chat en pantalla ocultado');
});
els.modChatThemeGrid?.addEventListener('click', (e) => {
  const card = e.target.closest('.chat-theme-card');
  if (!card) return;
  const style = card.dataset.chatStyle;
  if (!style) return;
  els.modChatStyle.value = style;
  els.modChatThemeGrid.querySelectorAll('.chat-theme-card').forEach((btn) => {
    btn.classList.toggle('active', btn === card);
  });
  saveModChat(`Tema de chat: ${card.querySelector('.chat-theme-name')?.textContent || style}`);
});
els.modChatForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  saveModChat('Configuración de chat guardada');
});
els.modChatTestBtn?.addEventListener('click', () => {
  if (!els.modChatEnabledToggle.checked) {
    els.modChatEnabledToggle.checked = true;
    saveModChat();
  }
  socket?.send({ type: 'chat:test', author: getSender(), text: '¡Probando el chat en directo desde moderación!', color: '#a78bfa' });
});

const MOD_WIDGET_TEMPLATES = {
  clock: {
    name: 'Reloj neón',
    code: `<style>.box{height:100%;display:flex;align-items:center;justify-content:center}.clk{font:700 42px/1 ui-monospace,monospace;color:#fff;padding:12px 22px;border-radius:14px;background:rgba(9,10,16,.85);border:2px solid #8b5cf6;box-shadow:0 0 22px rgba(139,92,246,.55);letter-spacing:.06em}</style><div class="box"><div class="clk" id="c">00:00:00</div></div><script>const el=document.getElementById('c');const tick=()=>el.textContent=new Date().toLocaleTimeString('es-ES',{hour12:false});tick();setInterval(tick,1000);</script>`,
  },
  particles: {
    name: 'Partículas brillantes',
    code: `<canvas id="cv" style="width:100%;height:100%;display:block"></canvas><script>const c=document.getElementById('cv'),ctx=c.getContext('2d');const fit=()=>{c.width=innerWidth;c.height=innerHeight};fit();addEventListener('resize',fit);const pts=Array.from({length:36},()=>({x:Math.random()*c.width,y:Math.random()*c.height,r:2+Math.random()*4,v:.5+Math.random()*1.4,a:.3+Math.random()*.7}));(function loop(){ctx.clearRect(0,0,c.width,c.height);for(const p of pts){p.y+=p.v;if(p.y>c.height+10){p.y=-10;p.x=Math.random()*c.width}ctx.fillStyle='rgba(167,139,250,'+p.a+')';ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fill()}requestAnimationFrame(loop)})();</script>`,
  },
  frame: {
    name: 'Marco animado RGB',
    code: `<style>@keyframes spin{to{filter:hue-rotate(360deg)}}.fr{box-sizing:border-box;width:100%;height:100%;border-radius:18px;border:5px solid #8b5cf6;box-shadow:inset 0 0 24px rgba(139,92,246,.45),0 0 24px rgba(56,189,248,.45);animation:spin 5s linear infinite}</style><div class="fr"></div>`,
  },
};

function renderModWidgetPreview() {
  if (!els.modWidgetPreviewBox) return;
  const code = (els.modWidgetCode?.value || '').trim();
  els.modWidgetPreviewBox.replaceChildren();
  if (code) els.modWidgetPreviewBox.appendChild(buildSandboxedWidgetFrame(code));
}

els.modCodePanel?.querySelectorAll('[data-mod-tpl]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tpl = MOD_WIDGET_TEMPLATES[btn.dataset.modTpl];
    if (!tpl) return;
    els.modWidgetName.value = tpl.name;
    els.modWidgetCode.value = tpl.code;
    renderModWidgetPreview();
  });
});
els.modWidgetPreviewBtn?.addEventListener('click', renderModWidgetPreview);
els.modCodeWidgetForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = (els.modWidgetName.value || '').trim() || 'Recurso visual';
  const code = (els.modWidgetCode.value || '').trim();
  if (!code) return;
  socket?.send({ type: 'widget:add', name, code, width: 30, height: 26, autoSpawn: allowModsLive, reqId: stage.newReq() });
  showToast(allowModsLive ? 'Recurso visual añadido al directo' : 'Recurso visual añadido a la bandeja');
});

function renderTray() {
  const canMove = canMoveLive();
  const list = [
    ...Array.from(pending.values()).reverse().map((item) => ({ item, isPending: true })),
    ...Array.from(tray.values()).reverse().map((item) => ({ item, isPending: false })),
  ];
  els.trayCount.textContent = String(list.length);
  if (els.modTrayBadge) {
    els.modTrayBadge.textContent = String(list.length);
    els.modTrayBadge.dataset.zero = list.length > 0 ? 'false' : 'true';
  }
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
          if (els.modTrayBadge) {
            const total = tray.size + pending.size;
            els.modTrayBadge.textContent = String(total);
            els.modTrayBadge.dataset.zero = total > 0 ? 'false' : 'true';
          }
          applyModChatUI(msg.settings?.chat);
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
          if (msg.settings?.chat) applyModChatUI(msg.settings.chat);
          if (msg.stage) stage.setItems(msg.stage);
          applyModeUI();
          break;
        case 'chat:test':
          modChatPreview.pushMessage(msg);
          break;
        case 'room:panic':
          stage.clearAll();
          modChatPreview.clear();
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
