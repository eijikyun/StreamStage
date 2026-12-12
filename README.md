# StreamStage

Plataforma en tiempo real para que streamers y moderadores arrastren imágenes, GIFs, videos, audios y textos sobre una única Fuente de Navegador transparente en **OBS Studio**.

Desplegada sobre **Cloudflare Workers + Durable Objects (SQLite + WebSocket Hibernation)** con soporte intercambiable para **Cloudflare R2**.

## Documentación del proyecto

- **[Arquitectura Modular](./docs/ARCHITECTURE.md)** — Mapa de módulos, flujo de datos y cómo actualizar o reemplazar cada componente de forma independiente.
- **[Costos, Prueba Segura y Monetización](./docs/COSTS_AND_MONETIZATION.md)** — Evaluación real de costos en Cloudflare, punto de equilibrio y diseño de planes Gratis / Prueba 7 días / Pro sin riesgo de pérdidas.
- **[Despliegue, Seguridad y R2](./docs/DEPLOYMENT_AND_SECURITY.md)** — Desarrollo local, despliegue gratis, migración segura a R2 con autolimpieza 24 h y checklist de seguridad.

## Inicio rápido en local

```bash
npm install
npm run dev
```

Abre `http://localhost:8787`, crea una sala y conecta:
1. **`/overlay`** en OBS Studio como *Fuente de Navegador* (`1920 × 1080`).
2. **`/mod`** en tu celular o navegador de un moderador para enviar imágenes, GIFs, videos o texto.
3. **`/studio`** en tu segundo monitor o incrustado dentro de OBS (*Paneles → Paneles de navegador personalizados*).

## Scripts disponibles

- `npm run dev` — Inicia el servidor local de Wrangler en `http://localhost:8787`.
- `npm run typecheck` — Verifica tipos de TypeScript (`tsc --noEmit`).
- `npm run deploy` — Despliega a Cloudflare Workers.

## Licencia

Distribuido bajo licencia **GNU AGPL-3.0**. Consulta [LICENSE](./LICENSE).
