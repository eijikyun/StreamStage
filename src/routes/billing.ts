import { signupPlan, type PlanId } from '../config/plans';
import { getSessionUserId } from '../security/session';
import { constantTimeEqual, securityHeaders } from '../security/validation';
import type { Env } from '../types';
import { getRegistryStub } from './auth';

async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
  return Array.from(sigBuf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Verify Paddle Billing v2 webhook signature (`Paddle-Signature: ts=...;h1=...`).
 * Includes replay protection (rejects timestamps older than 5 minutes).
 */
async function verifyPaddleSignature(secret: string, rawBody: string, header: string): Promise<boolean> {
  const parts: Record<string, string> = {};
  for (const seg of header.split(';')) {
    const [k, v] = seg.split('=');
    if (k && v) parts[k.trim()] = v.trim();
  }
  const ts = parts.ts;
  const h1 = parts.h1;
  if (!ts || !h1) return false;

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }

  const expected = await hmacSha256Hex(secret, `${ts}:${rawBody}`);
  return constantTimeEqual(expected, h1);
}

/**
 * Modular Billing router powered by Paddle Billing v2.
 */
export async function handleBillingRequest(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const { pathname } = url;

  // 1. Public client config for Paddle.js Overlay Checkout: GET /api/billing/config
  if (pathname === '/api/billing/config' && request.method === 'GET') {
    const enabled = Boolean(
      env.PADDLE_CLIENT_TOKEN && env.PADDLE_PRICE_MONTHLY && env.PADDLE_PRICE_YEARLY
    );
    const environment =
      env.PADDLE_ENV === 'sandbox' || env.PADDLE_CLIENT_TOKEN?.startsWith('test_')
        ? 'sandbox'
        : 'production';

    return Response.json(
      {
        provider: 'paddle',
        enabled,
        environment,
        clientToken: enabled ? env.PADDLE_CLIENT_TOKEN : null,
        priceMonthly: enabled ? env.PADDLE_PRICE_MONTHLY : null,
        priceYearly: enabled ? env.PADDLE_PRICE_YEARLY : null,
      },
      { headers: securityHeaders() }
    );
  }

  // 2. Fallback redirect route if someone visits /api/billing/checkout directly
  if (pathname === '/api/billing/checkout' && request.method === 'GET') {
    const uid = await getSessionUserId(request, env);
    const cycle = url.searchParams.get('cycle') === 'yearly' ? 'yearly' : 'monthly';
    if (!uid) {
      return Response.redirect(
        `${url.origin}/api/auth/google?returnTo=${encodeURIComponent(`/dashboard?checkout=${cycle}`)}`,
        302
      );
    }
    return Response.redirect(`${url.origin}/dashboard?checkout=${cycle}`, 302);
  }

  // 3. Paddle Billing v2 Webhook: POST /api/billing/webhook
  if (pathname === '/api/billing/webhook' && request.method === 'POST') {
    const secret = env.PADDLE_WEBHOOK_SECRET || env.BILLING_WEBHOOK_SECRET;
    if (!secret) {
      return Response.json({ error: 'Unavailable' }, { status: 503 });
    }

    const rawBody = await request.text();
    const paddleSig = request.headers.get('paddle-signature') || '';
    const valid = await verifyPaddleSignature(secret, rawBody, paddleSig);
    if (!valid) {
      return Response.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody) as {
      event_id?: string;
      event_type?: string;
      occurred_at?: string;
      data?: {
        id?: string;
        customer_id?: string;
        status?: string;
        custom_data?: { user_id?: string };
        management_urls?: {
          update_payment_method?: string;
          cancel?: string;
        };
      };
    };

    const eventType = payload.event_type || '';
    const userId = payload.data?.custom_data?.user_id;
    const customerId = payload.data?.customer_id;

    // Only subscription lifecycle events change plan state (prevents one-off or refunded transactions from granting permanent Pro).
    const SUBSCRIPTION_EVENTS = new Set([
      'subscription.created',
      'subscription.activated',
      'subscription.updated',
      'subscription.resumed',
      'subscription.paused',
      'subscription.past_due',
      'subscription.canceled',
    ]);

    if (!userId || !SUBSCRIPTION_EVENTS.has(eventType)) {
      return Response.json({ ok: true, ignored: true }, { headers: securityHeaders() });
    }

    const status = (payload.data?.status || '').toLowerCase();
    let nextPlan: PlanId | null = null;
    if (status === 'active' || status === 'trialing') {
      nextPlan = 'pro';
    } else if (
      status === 'paused' ||
      status === 'past_due' ||
      status === 'canceled' ||
      eventType === 'subscription.paused' ||
      eventType === 'subscription.past_due' ||
      eventType === 'subscription.canceled'
    ) {
      // Respect FREE_PLAN_OPEN: if free plan is closed, canceled Pro accounts return to 'none'
      nextPlan = signupPlan();
    }

    if (!nextPlan) {
      return Response.json({ ok: true, ignored: true }, { headers: securityHeaders() });
    }

    const parsedOccurredAt = payload.occurred_at ? Date.parse(payload.occurred_at) : NaN;
    const occurredAt = Number.isFinite(parsedOccurredAt) ? parsedOccurredAt : Date.now();

    const reg = getRegistryStub(env);
    await reg.fetch(`https://registry/users/${encodeURIComponent(userId)}/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plan: nextPlan,
        billingCustomerId: customerId,
        eventId: payload.event_id,
        occurredAt,
        subscriptionId: payload.data?.id,
        subscriptionStatus: status || eventType,
        manageUrl: payload.data?.management_urls?.update_payment_method ?? null,
        cancelUrl: payload.data?.management_urls?.cancel ?? null,
      }),
    });

    return Response.json({ ok: true }, { headers: securityHeaders() });
  }

  return null;
}
