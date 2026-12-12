import { getSessionUserId } from '../security/session';
import { securityHeaders } from '../security/validation';
import type { Env } from '../types';
import { getRegistryStub } from './auth';

async function verifyHmacHex(secret: string, body: string, signatureHex: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigBuf = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
    const expected = Array.from(sigBuf, (b) => b.toString(16).padStart(2, '0')).join('');
    if (expected.length !== signatureHex.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
      diff |= expected.charCodeAt(i) ^ signatureHex.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

/**
 * Modular Billing router.
 * Supports hosted checkout redirects (Lemon Squeezy / Paddle / Stripe Payment Links)
 * and HMAC-verified subscription webhooks to upgrade/downgrade users automatically.
 */
export async function handleBillingRequest(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const { pathname } = url;

  // 1. Start direct Pro checkout: GET /api/billing/checkout?cycle=monthly|yearly
  if (pathname === '/api/billing/checkout' && request.method === 'GET') {
    const uid = await getSessionUserId(request, env);
    if (!uid) {
      return Response.redirect(`${url.origin}/api/auth/google`, 302);
    }

    const cycle = url.searchParams.get('cycle') === 'yearly' ? 'yearly' : 'monthly';
    const baseCheckout = cycle === 'yearly' ? env.CHECKOUT_URL_YEARLY : env.CHECKOUT_URL_MONTHLY;

    if (!baseCheckout) {
      return Response.redirect(`${url.origin}/dashboard?notice=billing_soon`, 302);
    }

    const reg = getRegistryStub(env);
    const userRes = await reg.fetch(`https://registry/users/${encodeURIComponent(uid)}`);
    const userData = userRes.ok
      ? ((await userRes.json()) as { user?: { email?: string; name?: string } })
      : null;

    const checkoutUrl = new URL(baseCheckout);
    // Compatible with Lemon Squeezy hosted checkout & Stripe Payment Links
    checkoutUrl.searchParams.set('checkout[custom][user_id]', uid);
    checkoutUrl.searchParams.set('client_reference_id', uid);
    if (userData?.user?.email) {
      checkoutUrl.searchParams.set('checkout[email]', userData.user.email);
      checkoutUrl.searchParams.set('prefilled_email', userData.user.email);
    }

    return Response.redirect(checkoutUrl.toString(), 302);
  }

  // 2. Billing webhook: POST /api/billing/webhook (Lemon Squeezy HMAC-SHA256)
  if (pathname === '/api/billing/webhook' && request.method === 'POST') {
    if (!env.BILLING_WEBHOOK_SECRET) {
      return Response.json({ error: 'Unavailable' }, { status: 503 });
    }

    const rawBody = await request.text();
    const signature = request.headers.get('x-signature') || '';
    const valid = await verifyHmacHex(env.BILLING_WEBHOOK_SECRET, rawBody, signature);
    if (!valid) {
      return Response.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody) as {
      meta?: { event_name?: string; custom_data?: { user_id?: string } };
      data?: { attributes?: { customer_id?: number | string; status?: string } };
    };

    const eventName = payload.meta?.event_name || '';
    const userId = payload.meta?.custom_data?.user_id;
    const customerId = payload.data?.attributes?.customer_id
      ? String(payload.data.attributes.customer_id)
      : undefined;

    if (!userId) {
      return Response.json({ ok: true, ignored: true }, { headers: securityHeaders() });
    }

    const reg = getRegistryStub(env);
    if (
      eventName === 'subscription_created' ||
      eventName === 'subscription_updated' ||
      eventName === 'subscription_resumed' ||
      eventName === 'order_created'
    ) {
      const status = payload.data?.attributes?.status || 'active';
      const nextPlan = status === 'expired' || status === 'unpaid' ? 'free' : 'pro';
      await reg.fetch(`https://registry/users/${encodeURIComponent(userId)}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: nextPlan, billingCustomerId: customerId }),
      });
    } else if (eventName === 'subscription_expired' || eventName === 'subscription_cancelled') {
      await reg.fetch(`https://registry/users/${encodeURIComponent(userId)}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'free', billingCustomerId: customerId }),
      });
    }

    return Response.json({ ok: true }, { headers: securityHeaders() });
  }

  return null;
}
