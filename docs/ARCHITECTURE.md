# Arquitectura Modular — StreamStage

StreamStage está diseñado con separación estricta por módulos para que **cualquier pieza pueda actualizarse, probarse o reemplazarse** (almacenamiento, autenticación, pagos, reglas de planes o interfaz) sin tocar el resto del sistema.

---

## 1. Mapa de módulos

```text
StreamStage/
├── src/
│   ├── index.ts                 # Entrypoint del Worker (enrutamiento limpio)
│   ├── types.ts                 # Contratos y tipos compartidos
│   ├── room.ts                  # Motor en tiempo real (Durable Object + WebSockets)
│   ├── config/
│   │   └── plans.ts             # Fuente única de verdad para límites (Free / Trial / Pro)
│   ├── security/
│   │   └── validation.ts        # Validación MIME, generación de tokens y headers
│   ├── storage/
│   │   └── media-store.ts       # Adaptador intercambiable (SQLite gratis <-> Cloudflare R2)
│   └── routes/
│       └── api.ts               # Router HTTP modular (/api/rooms, /api/media)
│       # Próximas fases (módulos independientes):
│       # ├── auth.ts            # Google OAuth 2.0 + sesiones en D1
│       # └── billing.ts         # Checkout + Webhooks de Lemon Squeezy / Stripe
├── public/
│   ├── logo.svg                 # Identidad vectorial propia
│   ├── styles.css               # Sistema de diseño editorial minimalista (tema blanco)
│   ├── shared.js                # Cliente WebSocket, compresor WebP y motor drag & drop
│   ├── index.html               # Inicio y creación de salas
│   ├── studio.html              # Panel de control del streamer (2do monitor / OBS Dock)
│   ├── mod.html                 # Panel de moderadores
│   └── overlay.html             # Lienzo transparente 1920x1080 para OBS
└── docs/
    ├── ARCHITECTURE.md          # Este documento
    ├── COSTS_AND_MONETIZATION.md # Costos reales, márgenes y modelo Free/Trial/Pro
    └── DEPLOYMENT_AND_SECURITY.md # Guía de despliegue, R2 y seguridad
```

---

## 2. Flujo de datos en tiempo real

```mermaid
flowchart LR
  Mod["Mod (/mod)"] -->|"1. POST /upload (HTTP)"| API["src/routes/api.ts"]
  API -->|"2. Valida MIME y peso"| SEC["src/security/validation.ts"]
  API -->|"3. Guarda binario"| STORE["src/storage/media-store.ts"]
  STORE -->|"Modo gratis"| SQL["Durable Object SQLite"]
  STORE -->|"Modo escala"| R2["Cloudflare R2 + QuotaGuard"]
  API -->|"4. Notifica metadata"| ROOM["StreamRoom (Durable Object)"]
  ROOM <-->|"5. WebSockets (<50ms)"| Studio["Streamer (/studio)"]
  ROOM -->|"6. Coordenadas x,y,z"| OBS["OBS (/overlay)"]
  OBS -->|"7. GET /api/media/* (cache)"| STORE
```

---

## 3. Cómo actualizar cada componente sin romper nada

### A. Cambiar almacenamiento (SQLite gratis → Cloudflare R2)
- Todo el acceso a binarios vive en `src/storage/media-store.ts`.
- Cuando `env.MEDIA_BUCKET` no existe, usa automáticamente la tabla `media_blobs` del Durable Object con límite duro de 40 MB por sala (reciclaje FIFO).
- Cuando añades `[[r2_buckets]]` en `wrangler.toml`, `saveMediaObject` y `serveMediaObject` cambian automáticamente a R2 con soporte HTTP `Range` para videos. **Cero cambios en rutas ni en frontend.**

### B. Ajustar límites de planes o precios
- Edita únicamente `src/config/plans.ts` (`PLAN_LIMITS`).
- Todas las validaciones de peso, número de salas, mods simultáneos y retención leen de ahí.

### C. Añadir Login con Google (Fase 1 de Auth)
- Se agrega `src/routes/auth.ts` + binding `DB` (Cloudflare D1) en `wrangler.toml`.
- `src/index.ts` solo delega `/api/auth/*` a `handleAuthRequest(request, env)`.
- `/overlay` sigue usando su token secreto (OBS no comparte cookies del navegador).

### D. Añadir Pagos (Fase 2 de Billing)
- Se agrega `src/routes/billing.ts` (`/api/billing/checkout` y `/api/billing/webhook`).
- El webhook actualiza `users.plan` en D1 (`free` | `trial` | `pro`) y el resto de módulos respeta automáticamente los nuevos límites.

### E. Actualizar diseño visual
- Todos los tokens de color, tipografía y espaciado viven en las variables `:root` de `public/styles.css`.
- La lógica de arrastre, escalado y rotación está encapsulada en la clase `InteractiveStage` dentro de `public/shared.js`, compartida entre `/studio` y `/mod`.
