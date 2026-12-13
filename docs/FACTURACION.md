# Facturación con Paddle Billing v2

Este documento describe cómo funciona el cobro del plan Pro (`src/routes/billing.ts`, `src/account-registry.ts`, `public/js/dashboard.js`) y qué controles están activos en producción. Actualizado el 12-12-2026.

---

## 1. Cómo funciona

1. El dashboard consulta `GET /api/billing/config` y carga `https://cdn.paddle.com/paddle/v2/paddle.js`.
2. Al pulsar en suscripción mensual o anual, se abre el Overlay Checkout de Paddle con `customer.email` y `customData.user_id`.
3. Paddle envía eventos firmados a `POST /api/billing/webhook` con la cabecera `Paddle-Signature: ts=...;h1=...`.
4. El Worker verifica la firma HMAC-SHA256 con `PADDLE_WEBHOOK_SECRET` y rechaza marcas de tiempo con más de 5 minutos de diferencia (protección contra repetición).
5. `AccountRegistry` aplica el cambio de plan con idempotencia (`billing_events`) y control de orden (`billing_subscriptions.occurred_at`).

---

## 2. Reglas de negocio y eventos

Solo los eventos de ciclo de vida de suscripción cambian el plan del usuario (`subscription.created`, `subscription.activated`, `subscription.updated`, `subscription.resumed`, `subscription.paused`, `subscription.past_due`, `subscription.canceled`). Los eventos `transaction.*` se ignoran para el cambio de plan, evitando que un pago único o reembolsado deje Pro activo para siempre.

| Estado en Paddle (`data.status`) | Plan resultante |
|---|---|
| `active`, `trialing` | `pro` |
| `paused`, `past_due`, `canceled` | `signupPlan()` (`none` si `FREE_PLAN_OPEN = false`, `free` si está abierto) |

Cuando un usuario cancela al final del periodo en Paddle, la suscripción permanece en `active` (con `scheduled_change.action = "cancel"`) hasta el último día pagado; solo cuando vence el periodo llega `subscription.canceled` y baja el plan.

Las cuentas en `FOUNDER_EMAILS` y `VIP_EMAILS` conservan siempre su plan designado.

---

## 3. Idempotencia, orden y portal de gestión

- **Idempotencia:** cada `event_id` procesado se guarda en la tabla `billing_events` (con limpieza automática de registros mayores a 90 días). Los reintentos duplicados se ignoran.
- **Orden de eventos:** cada usuario guarda el último `occurred_at` en `billing_subscriptions`. Si llega un evento más antiguo que el último aplicado, se ignora sin sobrescribir el plan.
- **Gestión de suscripción:** las URLs oficiales de Paddle (`management_urls.update_payment_method` y `management_urls.cancel`) se validan contra `https://*.paddle.com` antes de guardarse y aparecen en el botón «Suscripción» del dashboard para usuarios Pro.

---

## 4. CSP y secretos necesarios

Los dominios oficiales de Paddle están autorizados tanto en `public/_headers` como en `pageCsp()` de `src/index.ts` (`cdn.paddle.com`, `buy.paddle.com`, `checkout.paddle.com` y variantes `sandbox-*`).

Secretos configurados en Cloudflare Workers:

- `PADDLE_CLIENT_TOKEN`
- `PADDLE_PRICE_MONTHLY`
- `PADDLE_PRICE_YEARLY`
- `PADDLE_WEBHOOK_SECRET`

---

## 5. Plan gratis cerrado para cuentas nuevas

Con `FREE_PLAN_OPEN = false` en `src/config/plans.ts`, `signupPlan()` asigna `none` («Sin plan»):

- Las cuentas nuevas pueden iniciar sesión y moderar salas de otros streamers.
- No pueden crear salas ni activar la prueba de 7 días hasta suscribirse a Pro.
- Si una cuenta Pro cancela su suscripción mientras `FREE_PLAN_OPEN` sigue en `false`, vuelve a `none`.

---

## 6. Cuentas fundador y VIP: tienen prioridad sobre los pagos

Las cuentas de `FOUNDER_EMAILS` y `VIP_EMAILS` no dependen de Paddle y **nada del cobro puede quitarles el plan**:

- Su plan se calcula por el correo **cada vez que se leen sus datos** (`normalizeUser` en `src/account-registry.ts` → `resolveDesignatedPlan`). El plan guardado en la base de datos se ignora para ellas.
- Por eso un webhook de Paddle (pago, cancelación, reembolso) o el fin de una prueba puede escribir otro plan en su fila sin efecto: siguen siendo `founder` o `pro`.
- El panel no les muestra el botón de suscribirse ni abre el pago automático (`dashboard.js` solo lo hace si el plan no es `pro` ni `founder`).
- Si una de estas personas llegara a pagar por error, el plan no cambia, pero el cobro sí se hace: habría que reembolsarlo desde Paddle.

**Al tocar los pagos, no rompas esto:**
- Toda lectura del plan tiene que pasar por `normalizeUser`. No leas `row.plan` directamente para dar o quitar acceso.
- No añadas caminos que quiten a alguien de la lista de VIP o fundador: esa lista solo cambia con `npx wrangler secret put`.
- Prueba cualquier cambio del webhook también con una cuenta VIP: tras «cancelado» o «reembolsado» debe seguir con acceso completo.

---

## 7. Pendiente fuera del código

- Completar la verificación de identidad y método de cobro en Paddle (`Verify your account`).
- Aprobar el dominio `app.streamtray.workers.dev` (o el dominio propio definitivo) en Paddle con las páginas públicas `/#planes`, `/terminos`, `/privacidad` y `/reembolsos`.
