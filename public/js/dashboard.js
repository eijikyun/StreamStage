import { initThemeToggle, modLevelBadge, openProfileModal, showToast } from '/shared.js';

initThemeToggle(document.getElementById('themeToggleBtn'));

const els = {
  planLabel: document.getElementById('planLabel'),
  manageSubBtn: document.getElementById('manageSubBtn'),
  userAvatar: document.getElementById('userAvatar'),
  userName: document.getElementById('userName'),
  userNameBtn: document.getElementById('userNameBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  trialBanner: document.getElementById('trialBanner'),
  buyMonthlyBtn: document.getElementById('buyMonthlyBtn'),
  buyYearlyBtn: document.getElementById('buyYearlyBtn'),
  startTrialBtn: document.getElementById('startTrialBtn'),
  quotaText: document.getElementById('quotaText'),
  createForm: document.getElementById('createForm'),
  roomTitle: document.getElementById('roomTitle'),
  createBtn: document.getElementById('createBtn'),
  roomsList: document.getElementById('roomsList'),
  modRoomsSection: document.getElementById('modRoomsSection'),
  modRoomsList: document.getElementById('modRoomsList'),
  modRoomsCount: document.getElementById('modRoomsCount'),
};

let currentUser = null;
let billingConfig = null;

async function initPaddleBilling() {
  try {
    const res = await fetch('/api/billing/config');
    billingConfig = await res.json();
    if (billingConfig.enabled && window.Paddle) {
      if (billingConfig.environment === 'sandbox') {
        window.Paddle.Environment.set('sandbox');
      }
      window.Paddle.Initialize({
        token: billingConfig.clientToken,
        eventCallback: (ev) => {
          if (ev.name === 'checkout.completed') {
            showToast('¡Pago recibido! Activando tu plan Pro...', 4000);
            setTimeout(loadDashboard, 2500);
          }
        },
      });
    }
  } catch {
    // ignore
  }
}

function openPaddleCheckout(cycle) {
  if (!billingConfig?.enabled || !window.Paddle) {
    showToast('Los pagos directos se habilitarán muy pronto.', 4000);
    return;
  }
  const priceId = cycle === 'yearly' ? billingConfig.priceYearly : billingConfig.priceMonthly;
  window.Paddle.Checkout.open({
    items: [{ priceId, quantity: 1 }],
    customer: currentUser?.email ? { email: currentUser.email } : undefined,
    customData: currentUser?.id ? { user_id: currentUser.id } : undefined,
    settings: {
      displayMode: 'overlay',
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      locale: 'es',
    },
  });
}

els.buyMonthlyBtn?.addEventListener('click', () => openPaddleCheckout('monthly'));
els.buyYearlyBtn?.addEventListener('click', () => openPaddleCheckout('yearly'));

async function loadDashboard() {
  const res = await fetch('/api/auth/me');
  const data = await res.json();
  if (!data.authenticated || !data.user) {
    location.href = '/';
    return;
  }

  const { user, limits, rooms } = data;
  currentUser = user;
  els.userName.textContent = user.name;
  const openProfile = () =>
    openProfileModal({
      name: currentUser.name,
      avatarUrl: currentUser.avatarUrl,
      email: currentUser.email,
      onUpdated: (updated) => {
        currentUser = { ...currentUser, ...updated };
        els.userName.textContent = currentUser.name;
        if (currentUser.avatarUrl) {
          els.userAvatar.src = currentUser.avatarUrl;
          els.userAvatar.style.display = 'block';
        } else {
          els.userAvatar.style.display = 'none';
        }
      },
    });
  els.userNameBtn.onclick = openProfile;
  els.userAvatar.style.cursor = 'pointer';
  els.userAvatar.title = 'Personalizar perfil';
  els.userAvatar.onclick = openProfile;
  els.planLabel.textContent = limits.label;
  if (user.plan === 'founder') {
    els.planLabel.style.background = '#111827';
    els.planLabel.style.color = '#ffffff';
    els.planLabel.style.padding = '3px 9px';
    els.planLabel.style.borderRadius = '6px';
    els.planLabel.style.fontWeight = '600';
  }
  if (user.avatarUrl) {
    els.userAvatar.src = user.avatarUrl;
    els.userAvatar.style.display = 'block';
  }

  const hasFullAccess = user.plan === 'pro' || user.plan === 'founder';
  els.trialBanner.style.display = !hasFullAccess ? 'flex' : 'none';
  const manageUrl = user.billingManageUrl || user.billingCancelUrl;
  if (els.manageSubBtn) {
    if (user.plan === 'pro' && manageUrl) {
      els.manageSubBtn.href = manageUrl;
      els.manageSubBtn.style.display = 'inline-flex';
    } else {
      els.manageSubBtn.style.display = 'none';
    }
  }
  els.startTrialBtn.style.display = user.plan === 'free' && !user.trialUsed ? 'inline-flex' : 'none';
  const noPlan = user.plan === 'none';
  els.quotaText.textContent = noPlan
    ? 'Sin plan'
    : `${rooms.length} / ${limits.maxRooms} ${limits.maxRooms === 1 ? 'sala' : 'salas'}`;
  // New accounts (free plan closed for now) can moderate other rooms but can't create their own
  els.createForm.style.display = noPlan ? 'none' : '';

  if (new URLSearchParams(location.search).get('notice') === 'billing_soon') {
    showToast(
      noPlan || user.trialUsed
        ? 'Los pagos directos se habilitarán muy pronto.'
        : 'Los pagos directos se habilitarán muy pronto. Puedes activar tu prueba Pro de 7 días.',
      4000
    );
  }

  if (noPlan && !rooms.length) {
    els.roomsList.innerHTML =
      '<div class="empty-state">Tu cuenta ya puede moderar las salas donde te agreguen. Por ahora no se abren cuentas nuevas para crear salas; los planes de pago llegarán muy pronto.</div>';
  } else {
    renderRooms(rooms);
  }
  renderModRooms(data.modRooms || []);
}

function renderModRooms(modRooms) {
  els.modRoomsSection.style.display = modRooms.length ? 'block' : 'none';
  els.modRoomsList.innerHTML = '';
  els.modRoomsCount.textContent = `${modRooms.length} ${modRooms.length === 1 ? 'sala' : 'salas'}`;
  for (const r of modRooms) {
    const row = document.createElement('div');
    row.className = 'room-row';

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.style.fontWeight = '600';
    title.style.fontSize = '14px';
    title.textContent = r.title;
    const sub = document.createElement('div');
    sub.style.fontSize = '12px';
    sub.style.color = 'var(--muted)';
    sub.style.display = 'flex';
    sub.style.alignItems = 'center';
    sub.style.flexWrap = 'wrap';
    sub.style.gap = '4px 10px';
    sub.style.marginTop = '3px';
    const by = document.createElement('span');
    by.textContent = `Te agregó ${r.ownerName}`;
    sub.append(modLevelBadge(r.level), by);
    info.append(title, sub);

    const openBtn = document.createElement('a');
    openBtn.className = 'btn btn-primary btn-sm';
    openBtn.href = `/mod?room=${encodeURIComponent(r.id)}`;
    openBtn.textContent = 'Entrar como mod';

    row.append(info, openBtn);
    els.modRoomsList.append(row);
  }
}

function renderRooms(rooms) {
  els.roomsList.innerHTML = '';
  if (!rooms.length) {
    els.roomsList.innerHTML =
      '<div class="empty-state">Todavía no has creado ninguna sala. Escribe un nombre arriba para empezar.</div>';
    return;
  }

  for (const r of rooms) {
    const row = document.createElement('div');
    row.className = 'room-row';

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.style.fontWeight = '600';
    title.style.fontSize = '14px';
    title.textContent = r.title;
    const sub = document.createElement('div');
    sub.style.fontSize = '12px';
    sub.style.color = 'var(--muted)';
    sub.textContent = r.id;
    info.append(title, sub);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '8px';

    const openBtn = document.createElement('a');
    openBtn.className = 'btn btn-primary btn-sm';
    openBtn.href = `/studio?room=${encodeURIComponent(r.id)}`;
    openBtn.textContent = 'Abrir Studio';

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-ghost btn-sm';
    delBtn.textContent = 'Eliminar';
    delBtn.onclick = async () => {
      if (!confirm(`¿Eliminar la sala "${r.title}"? Se borran sus archivos y sus enlaces dejan de funcionar. No se puede deshacer.`)) return;
      await fetch(`/api/rooms/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
      showToast('Sala eliminada');
      loadDashboard();
    };

    actions.append(openBtn, delBtn);
    row.append(info, actions);
    els.roomsList.append(row);
  }
}

els.createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.createBtn.disabled = true;
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: els.roomTitle.value.trim() || 'Sala Principal' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo crear la sala');
    location.href = `/studio?room=${encodeURIComponent(data.roomId)}`;
  } catch (err) {
    showToast(err.message, 3500);
    els.createBtn.disabled = false;
  }
});

els.startTrialBtn.addEventListener('click', async () => {
  els.startTrialBtn.disabled = true;
  const res = await fetch('/api/auth/trial', { method: 'POST' });
  const data = await res.json();
  if (res.ok) {
    showToast('¡Prueba Pro de 7 días activada!');
    loadDashboard();
  } else {
    showToast(data.error || 'No se pudo activar la prueba');
    els.startTrialBtn.disabled = false;
  }
});

els.logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  location.href = '/';
});

Promise.all([initPaddleBilling(), loadDashboard()]).then(() => {
  const autoCheckout = new URLSearchParams(location.search).get('checkout');
  if (
    (autoCheckout === 'monthly' || autoCheckout === 'yearly') &&
    currentUser &&
    currentUser.plan !== 'pro' &&
    currentUser.plan !== 'founder'
  ) {
    openPaddleCheckout(autoCheckout);
  }
});
// Back on the tab: refresh, so a level change or a new room from a streamer shows up
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') loadDashboard();
});
