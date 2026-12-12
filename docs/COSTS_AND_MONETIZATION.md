# Evaluación de Costos, Prueba Segura y Modelo de Monetización

Este documento evalúa cuánto cuesta operar **StreamStage** en Cloudflare desde 10 hasta 10.000 streamers, cómo diseñar una **versión de prueba/gratis que nunca genere pérdidas** y en qué punto el negocio se paga solo y escala con márgenes altos (>85%).

---

## 1. Costo real por streamer activo (Unit Economics)

Supuesto realista de un streamer activo (3 directos por semana, 4 horas por directo, 2–3 mods activos):
- **Subidas:** ~35 archivos por directo → **~420 subidas/mes** (Class A).
- **Lecturas:** cada archivo se descarga 1 vez por OBS + 1 vez por Studio + 2 veces por Mods (y luego queda en caché HTTP) → **~1.700 lecturas/mes** (Class B).
- **Tráfico / Egress:** **\$0** en Cloudflare R2 (clave de nuestro margen).
- **Almacenamiento activo:** con compresión WebP en cliente y autolimpieza a las 24 h → **~30–60 MB promedio** por streamer gratis; **~300–500 MB** por streamer Pro con biblioteca permanente.
- **WebSockets (Durable Objects con Hibernation):** ~10.000 mensajes entrantes/mes → con el ratio 20:1 de Cloudflare equivale a **~500 requests facturables/mes** por streamer.

### Proyección de costos en Cloudflare

| Escala | Plan Cloudflare | Costo estimado / mes | Ingreso estimado (5% conversión a Pro \$6/mes) | Margen neto aprox. |
| :--- | :--- | :--- | :--- | :--- |
| **1–30 streamers** (arranque) | **Workers Free** (sin R2 o R2 Free) | **\$0 / mes** | \$0 – \$12 / mes | **\$0 riesgo** |
| **100 streamers** | Workers Paid (\$5) + R2 Free | **\$5 / mes** | ~\$30 / mes (5 Pro) | **+\$25 / mes (83%)** |
| **500 streamers** | Workers Paid + R2 (~25 GB) | **~\$8 – \$12 / mes** | ~\$150 / mes (25 Pro) | **+\$138 / mes (92%)** |
| **2.000 streamers** | Workers Paid + R2 (~100 GB) | **~\$25 – \$40 / mes** | ~\$600 / mes (100 Pro) | **+\$560 / mes (93%)** |
| **10.000 streamers** | Workers Paid + R2 (~500 GB) | **~\$95 – \$140 / mes** | ~\$3.000 / mes (500 Pro) | **+\$2.860 / mes (95%)** |

> **Punto de equilibrio (Break-even):** Con **1 solo usuario Pro (\$6/mes)** ya cubres el salto al plan **Workers Paid (\$5/mes)** de Cloudflare. A partir del segundo cliente Pro ya estás en positivo.

---

## 2. Cómo diseñar la versión Gratis y la Prueba Pro sin que nos perjudique

El mayor riesgo de un SaaS multimedia es que usuarios gratis suban gigas de videos o abusen creando cuentas falsas. Así lo evitamos de raíz (ya configurado en `src/config/plans.ts`):

| Palanca de protección | Gratis (`\$0`) | Prueba Pro (`7 días`) | Pro (`\$6/mes` o `\$59/año`) |
| :--- | :--- | :--- | :--- |
| **Login requerido** | Google (1 cuenta = 1 sala) | Google (1 prueba única por `google_id`) | Google |
| **Salas activas** | 1 | 2 | Hasta 10 |
| **Mods simultáneos** | 2 | 5 | Hasta 25 |
| **Peso máximo por archivo** | 4 MB (compresión WebP automática) | 12 MB | 20 MB |
| **Espacio por sala** | 40 MB (reciclaje FIFO automático) | 150 MB (reciclaje 24 h) | 1 GB + Biblioteca permanente |
| **Biblioteca permanente** | No (se borra en 24 h) | **No** *(evita que usen la prueba para guardar archivos gratis)* | **Sí** |
| **Integración Discord / Presets** | No | Sí (durante 7 días) | Sí |

### Reglas anti-abuso que garantizan \$0 pérdidas
1. **Autolimpieza a 24 horas en Gratis y Prueba:** nadie puede acumular almacenamiento gratis mes a mes.
2. **Compresión en el navegador del mod:** las fotos 4K pasan a WebP 1080p (~150 KB) antes de tocar tu servidor.
3. **1 sola prueba por cuenta de Google:** registrada en D1 (`trial_used_at`), sin tarjetas necesarias para probar, pero sin permitir biblioteca permanente hasta pagar.
4. **QuotaGuard global (cuando se active R2):** si el consumo mensual global se acerca al límite gratuito (antes de que tengas suficientes clientes Pro), el Worker corta nuevas subidas automáticamente antes de generar sobrecargos.

---

## 3. Estrategia de precios y escalado

- **Ancla principal — Plan Pro:** **\$6/mes** o **\$59/año** (2 meses gratis). Precio impulsivo para cualquier streamer pequeño/mediano (menos que 2 suscripciones de Twitch).
- **Upsell futuro — Plan Equipo / Agencia (\$19/mes):** pensado para streamers grandes o productoras (múltiples canales, moderadores con roles granulares, 5 GB de biblioteca compartida, dominio/overlay personalizado).
- **Pasarela recomendada para arrancar:** **Lemon Squeezy** o **Paddle** (comisión ~5% + \$0.50, pero actúan como *Merchant of Record*: cobran IVA/impuestos internacionales por ti y te depositan directo a tu cuenta/Wise/PayPal).
- **Licencia AGPL-3.0 (Open Core):** el código base puede publicarse en GitHub bajo AGPL-3.0 para generar confianza y tracción en `r/obs` y `r/Twitch`, mientras monetizas el servicio oficial alojado (`streamstage.app`), con login instantáneo, almacenamiento R2 gestionado e integraciones Pro.
