# Facturación: estado actual y pendientes

Este documento describe cómo funciona hoy el cobro del plan Pro (`src/routes/billing.ts`) y qué falta para que sea fiable. Revisado el 12-12-2026.

---

## 1. Cómo funciona

1. El usuario pulsa «Mejorar a Pro» y va a `GET /api/billing/checkout?cycle=monthly|yearly`.
2. El Worker lo redirige a la página de pago alojada (`CHECKOUT_URL_MONTHLY` / `CHECKOUT_URL_YEARLY`), añadiendo su `user_id` (`checkout[custom][user_id]` para Lemon Squeezy, `client_reference_id` para Stripe) y su correo.
3. El proveedor llama a `POST /api/billing/webhook`. El Worker comprueba la firma HMAC-SHA256 (`x-signature`) con `BILLING_WEBHOOK_SECRET` y cambia `users.plan` en el `AccountRegistry`.

| Evento recibido | Resultado hoy |
|---|---|
| `subscription_created`, `subscription_updated`, `subscription_resumed`, `order_created` | `pro`, salvo que `status` sea `expired` o `unpaid` (entonces `free`) |
| `subscription_expired`, `subscription_cancelled` | `free` |
| Cualquier otro | Se ignora |

Las cuentas de `FOUNDER_EMAILS` y `VIP_EMAILS` (secretos de Cloudflare) siempre tienen su plan, diga lo que diga el webhook.

---

## 2. Problema bloqueante: el webhook no está configurado

En producción `POST /api/billing/webhook` responde `503 Unavailable` porque **falta el secreto `BILLING_WEBHOOK_SECRET`**. Así, si alguien paga, el proveedor no puede avisar y **su cuenta sigue en Gratis**.

Para activarlo:

```bash
npx wrangler secret put BILLING_WEBHOOK_SECRET   # el "signing secret" del webhook en Lemon Squeezy
```

Y en el panel del proveedor, el webhook debe apuntar a `https://app.streamtray.workers.dev/api/billing/webhook` con los eventos de suscripción activados.

Antes de abrir el cobro, prueba un pago en modo test y comprueba que el plan cambia en `/api/auth/me`.

---

## 3. Fallos de lógica pendientes

### 3.1 Un pago único da Pro para siempre
`order_created` pone `pro`, pero ningún evento lo quita después. Si el checkout es de pago único (o se reembolsa), el usuario se queda en Pro indefinidamente.
**Arreglo:** usar solo los eventos de suscripción para el plan; tratar `order_created` solo como registro, o darle una fecha de fin (`plan_ends_at`). Gestionar `order_refunded`.

### 3.2 Estados de la suscripción mal interpretados
Con `subscription_updated` solo `expired` y `unpaid` bajan a Gratis. Estados como `past_due`, `paused` o `cancelled` dejan al usuario en Pro.
**Arreglo:** decidir el plan con una lista explícita, por ejemplo: `active`, `on_trial` → `pro`; `cancelled` → `pro` hasta `ends_at`; `past_due` → `pro` durante un periodo de gracia corto; `paused`, `unpaid`, `expired` → `free`.

### 3.3 Cancelar quita el Pro al instante
`subscription_cancelled` baja a Gratis en el momento, aunque el usuario ya pagó el mes o el año en curso. En Lemon Squeezy, «cancelled» significa que no se renovará, no que se acabó.
**Arreglo:** guardar `ends_at` del evento y bajar a Gratis cuando llegue `subscription_expired` o pase esa fecha.

### 3.4 Sin idempotencia ni orden de eventos
Los proveedores reintentan y pueden entregar eventos desordenados. Hoy un evento viejo reenviado puede pisar uno más reciente (por ejemplo, un `subscription_updated` antiguo que reactiva Pro tras la expiración).
**Arreglo:** guardar el id del evento ya procesado y el `updated_at` de la suscripción; ignorar duplicados y eventos más antiguos que el último aplicado. La tabla `subscriptions` de `migrations/0001_init.sql` tiene el esquema pensado para esto, pero no se usa (los datos viven en el `AccountRegistry`).

### 3.5 El `user_id` viaja en la URL de pago
El usuario puede cambiar `checkout[custom][user_id]` antes de pagar. Como mucho regala Pro a otra cuenta (paga él), así que no es una escalada de privilegios, pero conviene saberlo.
**Arreglo opcional:** firmar el `user_id` (HMAC con `SESSION_SECRET`) y comprobar la firma en el webhook, o crear el checkout desde el servidor con la API del proveedor.

### 3.6 El portal de cliente no existe
No hay forma de que el usuario cancele o cambie de tarjeta desde StreamTray. Hace falta un enlace al portal del proveedor (Lemon Squeezy lo da en `urls.customer_portal`).

---

## 4. Lista de comprobación antes de cobrar

- [ ] `BILLING_WEBHOOK_SECRET`, `CHECKOUT_URL_MONTHLY` y `CHECKOUT_URL_YEARLY` configurados con `wrangler secret put`.
- [ ] Pago de prueba: el plan pasa a `pro`.
- [ ] Cancelación de prueba: sigue en `pro` hasta fin de periodo y luego pasa a `free` (3.3).
- [ ] Reembolso y pago único no dejan Pro para siempre (3.1).
- [ ] Reenviar un webhook viejo no cambia nada (3.4).
- [ ] Enlace al portal de cliente en el dashboard (3.6).
- [ ] Decidir qué pasa con las cuentas `none` (ver 5): al cancelar, el webhook las pasa a `free` aunque el plan gratis esté cerrado.

---

## 5. Plan gratis cerrado para cuentas nuevas

Desde el 2026-12-12 las cuentas nuevas no reciben el plan gratis. `FREE_PLAN_OPEN = false` en `src/config/plans.ts` hace que `signupPlan()` les dé el plan `none` («Sin plan»):

- Pueden iniciar sesión y ser moderadoras en salas de otros.
- No pueden crear salas (`NO_PLAN`) ni activar la prueba de 7 días.
- Las cuentas que ya existían conservan su plan (`free`, `trial`, `pro`…), y los correos de `FOUNDER_EMAILS` y `VIP_EMAILS` siguen recibiendo su plan.
- La página de planes muestra el plan Gratis como «Cerrado por ahora».

Para volver a abrirlo: poner `FREE_PLAN_OPEN = true`. Las cuentas que ya quedaron en `none` no cambian solas; habría que pasarlas a `free` con una actualización en el registro.
