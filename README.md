<p align="center">
  <img src="./public/og-image.jpg" alt="StreamStage banner" width="100%" />
</p>

# StreamStage

Plataforma en tiempo real para que streamers y moderadores arrastren imágenes, GIFs, videos, audios y textos sobre una única Fuente de Navegador transparente en **OBS Studio**.

Construida sobre **Cloudflare Workers**, **Durable Objects (SQLite y WebSocket Hibernation)** y soporte intercambiable para **Cloudflare R2**.

**Demo en vivo:** [app.streamstage.workers.dev](https://app.streamstage.workers.dev)

## Documentación del proyecto

- **[Arquitectura Modular](./docs/ARCHITECTURE.md)**: mapa de módulos, flujo de datos y guía para actualizar o reemplazar cada componente de forma independiente.
- **[Costos, Prueba Segura y Monetización](./docs/COSTS_AND_MONETIZATION.md)**: evaluación real de costos en Cloudflare, punto de equilibrio y diseño de planes Gratis, Prueba 7 días y Pro sin riesgo de pérdidas.
- **[Despliegue, Seguridad y R2](./docs/DEPLOYMENT_AND_SECURITY.md)**: desarrollo local, despliegue gratis, migración segura a R2 con autolimpieza 24 h y checklist de seguridad.

## Inicio rápido en local

```bash
npm install
npm run dev
```

Abre `http://localhost:8787`, crea una sala y conecta:
1. **`/overlay`** en OBS Studio como Fuente de Navegador (`1920 × 1080`).
2. **`/mod`** en tu celular o en el navegador de un moderador para enviar imágenes, GIFs, videos o texto.
3. **`/studio`** en tu segundo monitor o incrustado dentro de OBS desde **Paneles → Paneles de navegador personalizados**.

## Scripts disponibles

- `npm run dev`: inicia el servidor local de Wrangler en `http://localhost:8787`.
- `npm run typecheck`: verifica tipos de TypeScript (`tsc --noEmit`).
- `npm run deploy`: despliega a Cloudflare Workers.

## Licencia

Distribuido bajo licencia **GNU AGPL-3.0**. Consulta [LICENSE](./LICENSE).
