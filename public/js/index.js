import { initThemeToggle, showToast } from '/shared.js';

initThemeToggle(document.getElementById('themeToggleBtn'));

// --- 1. Choreographed Multiplayer Cursor & Meme Showcase ---
const c1 = document.getElementById('cursorMod1');
const c2 = document.getElementById('cursorMod2');
const cat = document.getElementById('demoCat');
const homer = document.getElementById('demoHomer');
const cardCat = document.getElementById('trayCardCat');
const cardHomer = document.getElementById('trayCardHomer');
const homerLabel = document.getElementById('homerStateLabel');

function setPos(el, left, top) {
  el.style.left = left;
  el.style.top = top;
}

function setBox(el, left, top, width, height, rot = 0) {
  el.style.left = left;
  el.style.top = top;
  el.style.width = width;
  el.style.height = height;
  el.style.transform = `scale(1) rotate(${rot}deg)`;
}

function runShowcaseCycle() {
  // Reset cleanly
  cat.classList.remove('visible', 'selected-indigo');
  homer.classList.remove('visible', 'selected-emerald');
  cardCat.classList.remove('active-grab');
  cardHomer.classList.remove('active-grab');
  homerLabel.textContent = 'meme_homero.jpg';
  setPos(c1, '86%', '25%');
  setPos(c2, '86%', '62%');

  // 0.6s: @carlos_mod grabs Cat from tray
  setTimeout(() => {
    cardCat.classList.add('active-grab');
  }, 600);

  // 1.1s: @carlos_mod drags Cat onto the stage
  setTimeout(() => {
    cardCat.classList.remove('active-grab');
    setBox(cat, '42%', '30%', '22%', '38%', 0);
    cat.classList.add('visible', 'selected-indigo');
    setPos(c1, '42%', '45%');
  }, 1100);

  // 2.2s: @carlos_mod grabs Cat's bottom-right corner and enlarges it
  setTimeout(() => {
    setPos(c1, '51%', '63%');
  }, 2100);

  setTimeout(() => {
    setBox(cat, '38%', '20%', '34%', '58%', -3);
    setPos(c1, '57%', '72%');
  }, 2800);

  // 3.6s: @lucia_mod grabs Homer from tray
  setTimeout(() => {
    cat.classList.remove('selected-indigo');
    cardHomer.classList.add('active-grab');
  }, 3600);

  // 4.1s: @lucia_mod drops Homer window onto stage
  setTimeout(() => {
    cardHomer.classList.remove('active-grab');
    setBox(homer, '6%', '12%', '24%', '42%', 0);
    homer.classList.add('visible', 'selected-emerald');
    setPos(c2, '18%', '32%');
  }, 4100);

  // 5.2s: @lucia_mod enlarges Homer window big
  setTimeout(() => {
    setPos(c2, '24%', '50%');
  }, 5000);

  setTimeout(() => {
    setBox(homer, '5%', '8%', '35%', '62%', 0);
    homerLabel.textContent = 'Ampliando...';
    setPos(c2, '31%', '66%');
  }, 5600);

  // 7.0s: @lucia_mod minimizes Homer window to a neat compact pip
  setTimeout(() => {
    setBox(homer, '5%', '68%', '19%', '25%', 0);
    homerLabel.textContent = 'Minimizado';
    setPos(c2, '19%', '85%');
  }, 7000);

  // 8.2s: @carlos_mod resizes Cat down slightly and parks it cleanly
  setTimeout(() => {
    homer.classList.remove('selected-emerald');
    cat.classList.add('selected-indigo');
    setBox(cat, '44%', '28%', '25%', '44%', 4);
    setPos(c1, '54%', '66%');
  }, 8200);

  // 9.8s: Clear selection before smooth loop restart
  setTimeout(() => {
    cat.classList.remove('selected-indigo');
  }, 9800);
}

runShowcaseCycle();
setInterval(runShowcaseCycle, 11000);

// --- 2. Auth & Demo Session Handling ---
const navAuth = document.getElementById('navAuth');
const heroGoogleBtn = document.getElementById('heroGoogleBtn');
const noticeBar = document.getElementById('noticeBar');
const demoFallback = document.getElementById('demoFallback');
const quickDemoBtn = document.getElementById('quickDemoBtn');

const params = new URLSearchParams(location.search);
if (params.get('notice') === 'google_pending') {
  noticeBar.style.display = 'block';
  noticeBar.textContent =
    'El inicio de sesión con Google no está disponible en este momento. Puedes probar una sala ahora abajo.';
} else if (params.get('notice') === 'auth_failed') {
  noticeBar.style.display = 'block';
  noticeBar.textContent = 'No se pudo iniciar sesión con Google. Inténtalo de nuevo.';
}

async function checkSession() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    if (data.authenticated && data.user) {
      navAuth.innerHTML = '';
      const dashBtn = document.createElement('a');
      dashBtn.className = 'btn btn-primary';
      dashBtn.href = '/dashboard';
      dashBtn.textContent = 'Ir a mis salas →';
      navAuth.append(dashBtn);

      heroGoogleBtn.href = '/dashboard';
      heroGoogleBtn.textContent = 'Abrir mi panel de salas →';
      return;
    }
    if (!data.googleConfigured) {
      demoFallback.style.display = 'block';
    }
  } catch {
    // ignore
  }
}

quickDemoBtn?.addEventListener('click', async () => {
  quickDemoBtn.disabled = true;
  quickDemoBtn.textContent = 'Creando sala...';
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Sala Principal' }),
    });
    const meta = await res.json();
    if (!res.ok) throw new Error(meta.error || 'Error al crear sala');
    // Owned rooms authenticate with the session; ownerless (no Google configured) rooms keep the token, in the fragment
    location.href = meta.ownerUserId
      ? `/studio?room=${encodeURIComponent(meta.roomId)}`
      : `/studio?room=${encodeURIComponent(meta.roomId)}#dock=${encodeURIComponent(meta.tokens.adminToken)}`;
  } catch (err) {
    showToast(err.message);
    quickDemoBtn.disabled = false;
    quickDemoBtn.textContent = 'Probar una sala ahora sin iniciar sesión →';
  }
});

checkSession();

// Billing cycle toggle (Monthly vs Yearly)
const billMonthlyBtn = document.getElementById('billMonthlyBtn');
const billYearlyBtn = document.getElementById('billYearlyBtn');
const proPriceAmount = document.getElementById('proPriceAmount');
const proBuyBtn = document.getElementById('proBuyBtn');

billMonthlyBtn?.addEventListener('click', () => {
  billMonthlyBtn.className = 'btn btn-primary btn-sm';
  billYearlyBtn.className = 'btn btn-ghost btn-sm';
  proPriceAmount.innerHTML = '$6 <span>/ mes</span>';
  proBuyBtn.href = '/api/billing/checkout?cycle=monthly';
  proBuyBtn.textContent = 'Suscribirme a Pro ($6/mes)';
});

billYearlyBtn?.addEventListener('click', () => {
  billYearlyBtn.className = 'btn btn-primary btn-sm';
  billMonthlyBtn.className = 'btn btn-ghost btn-sm';
  proPriceAmount.innerHTML = '$59 <span>/ año</span>';
  proBuyBtn.href = '/api/billing/checkout?cycle=yearly';
  proBuyBtn.textContent = 'Suscribirme a Pro ($59/año)';
});

// Cookie consent banner
const cookieBanner = document.getElementById('cookieBanner');
const cookieAcceptBtn = document.getElementById('cookieAcceptBtn');
const cookieEssentialBtn = document.getElementById('cookieEssentialBtn');

if (cookieBanner && !localStorage.getItem('st_cookie_consent')) {
  cookieBanner.classList.add('show');
}
function saveCookieChoice(choice) {
  localStorage.setItem('st_cookie_consent', choice);
  cookieBanner?.classList.remove('show');
}
cookieAcceptBtn?.addEventListener('click', () => saveCookieChoice('all'));
cookieEssentialBtn?.addEventListener('click', () => saveCookieChoice('essential'));
