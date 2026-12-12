import { AccountRegistry } from './account-registry';
import { StreamRoom } from './room';
import { handleApiRequest } from './routes/api';
import { handleAuthRequest } from './routes/auth';
import { handleBillingRequest } from './routes/billing';
import type { Env } from './types';

export { StreamRoom, AccountRegistry };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Real-time WebSocket upgrade -> Durable Object room
    const wsMatch = pathname.match(/^\/ws\/([a-z0-9-]+)$/i);
    if (wsMatch) {
      const roomId = wsMatch[1];
      const id = env.STREAM_ROOM.idFromName(roomId);
      return env.STREAM_ROOM.get(id).fetch(request);
    }

    // 2. Auth API routes (/api/auth/*)
    if (pathname.startsWith('/api/auth/')) {
      const authRes = await handleAuthRequest(request, env);
      if (authRes) return authRes;
      return Response.json({ error: 'Not found' }, { status: 404 });
    }

    // 3. Billing API routes (/api/billing/*)
    if (pathname.startsWith('/api/billing/')) {
      const billRes = await handleBillingRequest(request, env);
      if (billRes) return billRes;
      return Response.json({ error: 'Not found' }, { status: 404 });
    }

    // 3. Modular HTTP API routes (/api/*)
    if (pathname.startsWith('/api/')) {
      const apiRes = await handleApiRequest(request, env);
      if (apiRes) return apiRes;
      return Response.json({ error: 'Not found' }, { status: 404 });
    }

    // 4. Clean page routes -> static HTML assets
    if (
      pathname === '/dashboard' ||
      pathname === '/studio' ||
      pathname === '/mod' ||
      pathname === '/overlay' ||
      pathname === '/privacidad' ||
      pathname === '/terminos'
    ) {
      const rewritten = new URL(request.url);
      rewritten.pathname = `${pathname}.html`;
      return env.ASSETS.fetch(new Request(rewritten.toString(), request));
    }

    return env.ASSETS.fetch(request);
  },
};
