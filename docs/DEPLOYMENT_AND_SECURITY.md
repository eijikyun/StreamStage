# Despliegue, Seguridad y Migración a R2

## 1. Desarrollo local (sin cuenta de Cloudflare)

```bash
npm install
npm run dev
```

Abre `http://localhost:8787`. Wrangler emula localmente el Worker, los Durable Objects con SQLite y (si está configurado) R2.

Antes de desplegar cambios, valida siempre TypeScript:

```bash
npm run typecheck
```

---

## 2. Despliegue en Cloudflare Workers (Plan \$0 garantizado)

Con la configuración actual (`wrangler.toml` sin R2), la app corre **100% en el plan gratuito de Workers + Durable Objects SQLite**. En el plan Free, Cloudflare nunca realiza cobros por exceso: si se alcanza el tope diario, las peticiones se pausan hasta el siguiente reinicio UTC.

```bash
# Usando API Token (recomendado si OAuth del navegador se bloquea)
# PowerShell:
$env:CLOUDFLARE_API_TOKEN = "TU_TOKEN"
npx wrangler deploy
```

Permisos mínimos recomendados del API Token:
- `Account` → `Workers Scripts: Edit`
- `Account` → `Account Settings: Read`
- `Account` → `Workers R2 Storage: Edit` *(solo si vas a activar R2)*
- `Account` → `D1: Edit` *(cuando añadas Login con Google)*

---

## 3. Cómo activar Cloudflare R2 con protección anti-cobros

Cuando quieras habilitar videos hasta 20 MB y biblioteca permanente Pro:

1. **Activa R2** en el dashboard de Cloudflare y crea el bucket:
   ```bash
   npx wrangler r2 bucket create streamstage-media
   ```
2. **Configura autolimpieza a 24 h (gratis):**
   - En Cloudflare Dashboard → **R2 → `streamstage-media` → Settings → Object lifecycle rules**.
   - Crea una regla con prefijo `rooms/` que elimine objetos automáticamente tras **1 día (24 horas)**.
   - Para el Plan Pro, los archivos permanentes usarán el prefijo `library/` (fuera de esa regla).
3. **Añade el binding en `wrangler.toml`:**
   ```toml
   [[r2_buckets]]
   binding = "MEDIA_BUCKET"
   bucket_name = "streamstage-media"
   ```
4. **Activa el QuotaGuard en código** antes de abrir registros públicos:
   - Tope duro en código al **70% de almacenamiento (7 GB)** y **50% de operaciones (500k Class A / 5M Class B al mes)**.
   - Configura además una **Billing Notification** en Cloudflare Dashboard al 50% de uso como segunda capa de aviso.

---

## 4. Checklist de seguridad en producción

- **Anti IP-Logger:** nunca se renderizan URLs externas directamente en `/overlay` de OBS. Todo archivo pasa por `/api/media/*` desde tu propio dominio.
- **Bloqueo de XSS por archivos:** `src/security/validation.ts` solo permite formatos multimedia seguros (`png`, `jpg`, `webp`, `gif`, `mp4`, `webm`, `mp3`, `ogg`, `wav`). Bloquea `svg`, `html`, `js` y cualquier MIME desconocido.
- **Headers de aislamiento en medios:** cada respuesta de `/api/media/*` envía `X-Content-Type-Options: nosniff` y `Content-Security-Policy: default-src 'none'; media-src 'self'; img-src 'self'`.
- **Tokens rotables independientes:** `adminToken`, `modToken` y `overlayToken` están separados. Si se filtra el enlace de OBS o de Mods en directo, se rota en 1 clic y los sockets viejos se desconectan con código `4001`.
- **Botón de Pánico (`Ctrl+Shift+X`):** limpia toda la pantalla y mutea todo en menos de 50 ms.
- **Secretos:** nunca guardar tokens de Google OAuth, Stripe/Lemon Squeezy ni `CLOUDFLARE_API_TOKEN` en el repositorio. Usar `npx wrangler secret put NOMBRE_SECRETO`.
