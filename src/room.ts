import { DurableObject } from 'cloudflare:workers';
import {
  constantTimeEqual,
  isValidEmail,
  normalizeModCode,
  sanitizeDisplayName,
  sanitizeHexColor,
  sanitizePlainText,
  sanitizeRoomTitle,
} from './security/validation';
import type {
  Env,
  ModEntry,
  ModLevel,
  PresenceInfo,
  Role,
  RoomMeta,
  RoomSettings,
  ScheduledAlert,
  StageItem,
  TrayItem,
  WsAttachment,
} from './types';

function normalizeModLevel(raw: unknown): ModLevel {
  if (raw === 'modbeginner' || raw === 'modmedium' || raw === 'modexpert') return raw;
  return 'modbeginner';
}

function generateToken(bytes = 24): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateModCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let raw = '';
  for (const b of bytes) raw += chars[b % chars.length];
  return `${raw.slice(0, 3)}-${raw.slice(3)}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

const DEFAULT_SETTINGS: RoomSettings = {
  allowModsLive: false,
  mutedAll: false,
  defaultDurationSec: 0,
};

export class StreamRoom extends DurableObject<Env> {
  private meta: RoomMeta | null = null;
  private settings: RoomSettings = { ...DEFAULT_SETTINGS };
  private stage: Map<string, StageItem> = new Map();
  private tray: Map<string, TrayItem> = new Map();
  private approvalQueue: Map<string, TrayItem> = new Map();
  private alerts: Map<string, ScheduledAlert> = new Map();
  private allowedMods: Map<string, ModLevel> = new Map();
  private codeAttempts: Map<string, { count: number; resetAt: number }> = new Map();
  private previewActive = false;
  private topZ = 1;
  private loaded = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS media_blobs (
        key TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        data BLOB NOT NULL,
        size INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      )
    `);
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const [meta, settings, stageArr, trayArr, queueArr, alertsArr, allowedModsRaw, topZ] = await Promise.all([
      this.ctx.storage.get<RoomMeta>('meta'),
      this.ctx.storage.get<RoomSettings>('settings'),
      this.ctx.storage.get<StageItem[]>('stage'),
      this.ctx.storage.get<TrayItem[]>('tray'),
      this.ctx.storage.get<TrayItem[]>('approvalQueue'),
      this.ctx.storage.get<ScheduledAlert[]>('alerts'),
      this.ctx.storage.get<Array<string | ModEntry>>('allowedMods'),
      this.ctx.storage.get<number>('topZ'),
    ]);
    this.meta = meta ?? null;
    this.settings = settings ? { ...DEFAULT_SETTINGS, ...settings } : { ...DEFAULT_SETTINGS };
    this.stage = new Map((stageArr ?? []).map((item) => [item.id, item]));
    this.tray = new Map((trayArr ?? []).map((item) => [item.id, item]));
    this.approvalQueue = new Map((queueArr ?? []).map((item) => [item.id, item]));
    this.alerts = new Map((alertsArr ?? []).map((a) => [a.id, a]));
    this.allowedMods = new Map();
    for (const entry of allowedModsRaw ?? []) {
      if (typeof entry === 'string') {
        this.allowedMods.set(entry.toLowerCase(), 'modbeginner');
      } else if (entry && typeof entry.email === 'string') {
        this.allowedMods.set(entry.email.toLowerCase(), normalizeModLevel(entry.level));
      }
    }
    this.topZ = topZ ?? 1;
    this.pruneExpired(false);
    this.loaded = true;
  }

  private getAllowedModsList(): ModEntry[] {
    return Array.from(this.allowedMods.entries()).map(([email, level]) => ({ email, level }));
  }

  private getModLevel(email?: string | null): ModLevel | null {
    if (!email) return null;
    const norm = email.trim().toLowerCase();
    if (!norm) return null;
    if (this.meta?.ownerEmail && this.meta.ownerEmail.toLowerCase() === norm) return 'modexpert';
    return this.allowedMods.get(norm) ?? null;
  }

  private async persistState(): Promise<void> {
    await this.ctx.storage.put({
      settings: this.settings,
      stage: Array.from(this.stage.values()),
      tray: Array.from(this.tray.values()),
      approvalQueue: Array.from(this.approvalQueue.values()),
      alerts: Array.from(this.alerts.values()),
      allowedMods: this.getAllowedModsList(),
      topZ: this.topZ,
    });
  }

  private isModEmailAllowed(email?: string | null): boolean {
    return this.getModLevel(email) !== null;
  }

  private sendToClient(clientId: string, payload: unknown): void {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att?.clientId === clientId) {
        try {
          ws.send(raw);
        } catch {
          // ignore
        }
        return;
      }
    }
  }

  private resolveRole(token: string | null): Role | null {
    if (!token || !this.meta) return null;
    if (constantTimeEqual(token, this.meta.tokens.adminToken)) return 'admin';
    if (constantTimeEqual(token, this.meta.tokens.modToken)) return 'mod';
    if (constantTimeEqual(token, this.meta.tokens.overlayToken)) return 'overlay';
    return null;
  }

  private getPresence(): PresenceInfo {
    let admins = 0;
    let mods = 0;
    let overlays = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (!att) continue;
      if (att.role === 'admin') admins++;
      else if (att.role === 'mod') mods++;
      else if (att.role === 'overlay') overlays++;
    }
    return { admins, mods, overlays };
  }

  private broadcast(payload: unknown, roles?: Role[], exclude?: WebSocket): void {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      if (roles) {
        const att = ws.deserializeAttachment() as WsAttachment | null;
        if (!att || !roles.includes(att.role)) continue;
      }
      try {
        ws.send(raw);
      } catch {
        // Ignore closed sockets
      }
    }
  }

  private broadcastPresence(): void {
    this.broadcast({ type: 'presence', presence: this.getPresence() }, ['admin', 'mod']);
  }

  private pruneExpired(notify = true): boolean {
    const now = Date.now();
    let changed = false;
    for (const [id, item] of this.stage.entries()) {
      if (item.expiresAt && item.expiresAt <= now) {
        this.stage.delete(id);
        changed = true;
        if (notify) {
          this.broadcast({ type: 'stage:removed', id });
        }
      }
    }
    return changed;
  }

  private async scheduleNextAlarm(): Promise<void> {
    let earliest: number | null = null;
    for (const item of this.stage.values()) {
      if (item.expiresAt && (earliest === null || item.expiresAt < earliest)) {
        earliest = item.expiresAt;
      }
    }
    for (const alert of this.alerts.values()) {
      if (earliest === null || alert.triggerAt < earliest) {
        earliest = alert.triggerAt;
      }
    }
    if (earliest !== null) {
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 250, earliest));
    }
  }

  override async alarm(): Promise<void> {
    await this.ensureLoaded();
    let changed = this.pruneExpired(true);

    const now = Date.now();
    for (const [id, alert] of this.alerts.entries()) {
      if (alert.triggerAt <= now) {
        this.alerts.delete(id);
        changed = true;
        this.broadcast({ type: 'alert:fired', alert });
        this.broadcast({ type: 'alert:removed', id }, ['admin']);
      }
    }

    if (changed) {
      await this.persistState();
    }
    await this.scheduleNextAlarm();
  }

  override async fetch(request: Request): Promise<Response> {
    await this.ensureLoaded();
    const url = new URL(request.url);

    // WebSocket upgrade
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const token = url.searchParams.get('token');
      const role = this.resolveRole(token);
      if (!role) {
        return new Response('Invalid or expired room token', { status: 401 });
      }
      const rawName = sanitizeDisplayName(url.searchParams.get('name'), '');
      // Strictly trust server-verified email injected from HttpOnly session cookie (anti-spoofing)
      const verifiedEmail = (request.headers.get('X-Verified-Email') ?? '').trim().toLowerCase();
      const modLevel = role === 'mod' ? this.getModLevel(verifiedEmail) : role === 'admin' ? 'modexpert' : undefined;
      if (role === 'mod' && !modLevel) {
        return new Response('Moderator email not authorized', { status: 403 });
      }
      const name = rawName || (role === 'admin' ? 'Streamer' : role === 'mod' ? 'Mod' : 'OBS');

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      const attachment: WsAttachment = {
        clientId: crypto.randomUUID(),
        role,
        name,
        email: verifiedEmail || undefined,
        modLevel: modLevel ?? undefined,
      };

      this.ctx.acceptWebSocket(server, [role]);
      server.serializeAttachment(attachment);

      this.pruneExpired(false);

      // Send initial sync directly to newly connected socket
      server.send(
        JSON.stringify({
          type: 'sync',
          clientId: attachment.clientId,
          role,
          modLevel: attachment.modLevel,
          roomId: this.meta!.roomId,
          title: this.meta!.title,
          settings: this.settings,
          stage: Array.from(this.stage.values()),
          tray: role === 'overlay' ? [] : Array.from(this.tray.values()),
          queue: role === 'admin' ? Array.from(this.approvalQueue.values()) : [],
          alerts: role === 'admin' ? Array.from(this.alerts.values()) : [],
          allowedMods: role === 'admin' ? this.getAllowedModsList() : [],
          previewActive: this.previewActive,
          presence: this.getPresence(),
        })
      );

      this.broadcastPresence();
      return new Response(null, { status: 101, webSocket: client });
    }

    // Internal HTTP endpoints
    if (url.pathname === '/init' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        roomId?: string;
        title?: string;
        ownerUserId?: string;
        ownerEmail?: string;
      };
      if (!this.meta) {
        this.meta = {
          roomId: body.roomId || `stage-${generateToken(4)}`,
          title: sanitizeRoomTitle(body.title, 'Sala Principal'),
          ownerUserId: body.ownerUserId,
          ownerEmail: isValidEmail(body.ownerEmail) ? body.ownerEmail!.trim().toLowerCase() : undefined,
          createdAt: Date.now(),
          tokens: {
            adminToken: generateToken(24),
            modToken: generateToken(18),
            modCode: generateModCode(),
            overlayToken: generateToken(24),
          },
        };
        await this.ctx.storage.put('meta', this.meta);
        await this.persistState();
      } else if (!this.meta.tokens.modCode) {
        this.meta.tokens.modCode = generateModCode();
        await this.ctx.storage.put('meta', this.meta);
      }
      return Response.json(this.meta);
    }

    if (url.pathname === '/verify' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { token?: string };
      const role = this.resolveRole(body.token ?? null);
      if (!role || !this.meta) {
        return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
      }
      if (!this.meta.tokens.modCode) {
        this.meta.tokens.modCode = generateModCode();
        await this.ctx.storage.put('meta', this.meta);
      }
      return Response.json({
        ok: true,
        role,
        roomId: this.meta.roomId,
        title: this.meta.title,
        ownerUserId: this.meta.ownerUserId,
        tokens: role === 'admin' ? this.meta.tokens : undefined,
      });
    }

    if (url.pathname === '/check-mod-email' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { email?: string };
      if (!this.meta) return Response.json({ allowed: false, error: 'Sala no encontrada' }, { status: 404 });
      return Response.json({
        allowed: this.isModEmailAllowed(body.email),
        title: this.meta.title,
      });
    }

    if (url.pathname === '/verify-mod-code' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { code?: string; email?: string };
      if (!this.meta) {
        return Response.json({ error: 'Sala no encontrada' }, { status: 404 });
      }
      if (!this.isModEmailAllowed(body.email)) {
        return Response.json(
          { error: 'Tu correo no está en la lista de moderadores autorizados de esta sala.' },
          { status: 403 }
        );
      }

      // Brute-force protection: max 5 failed attempts per 5 minutes per email
      const attemptKey = (body.email || 'anon').toLowerCase();
      const now = Date.now();
      const rec = this.codeAttempts.get(attemptKey);
      if (rec && rec.resetAt > now && rec.count >= 5) {
        return Response.json(
          { error: 'Demasiados intentos fallidos. Espera 5 minutos.' },
          { status: 429 }
        );
      }

      if (!this.meta.tokens.modCode) {
        this.meta.tokens.modCode = generateModCode();
        await this.ctx.storage.put('meta', this.meta);
      }
      const inputCode = normalizeModCode(body.code);
      const actualCode = normalizeModCode(this.meta.tokens.modCode);
      if (!inputCode || !constantTimeEqual(inputCode, actualCode)) {
        const nextCount = rec && rec.resetAt > now ? rec.count + 1 : 1;
        this.codeAttempts.set(attemptKey, { count: nextCount, resetAt: now + 5 * 60 * 1000 });
        return Response.json({ error: 'Código de acceso incorrecto' }, { status: 401 });
      }
      this.codeAttempts.delete(attemptKey);
      return Response.json({
        ok: true,
        roomId: this.meta.roomId,
        title: this.meta.title,
        modToken: this.meta.tokens.modToken,
      });
    }

    if (url.pathname === '/regenerate-token' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        adminToken?: string;
        target?: 'modToken' | 'overlayToken';
      };
      if (this.resolveRole(body.adminToken ?? null) !== 'admin' || !this.meta) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      if (body.target !== 'modToken' && body.target !== 'overlayToken') {
        return Response.json({ error: 'Invalid target token' }, { status: 400 });
      }

      const newToken = generateToken(body.target === 'overlayToken' ? 24 : 18);
      this.meta.tokens[body.target] = newToken;
      if (body.target === 'modToken') {
        this.meta.tokens.modCode = generateModCode();
      }
      await this.ctx.storage.put('meta', this.meta);

      // Disconnect existing sockets of the rotated role
      const targetRole: Role = body.target === 'modToken' ? 'mod' : 'overlay';
      for (const ws of this.ctx.getWebSockets(targetRole)) {
        try {
          ws.close(4001, 'Token regenerated by streamer');
        } catch {
          // ignore
        }
      }
      this.broadcastPresence();

      return Response.json({ ok: true, tokens: this.meta.tokens });
    }

    if (url.pathname === '/tray' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        token?: string;
        email?: string;
        item?: TrayItem;
        autoSpawn?: boolean;
      };
      const role = this.resolveRole(body.token ?? null);
      if (role !== 'admin' && role !== 'mod') {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }
      if (!body.item) {
        return Response.json({ error: 'Missing item' }, { status: 400 });
      }

      const modLevel: ModLevel | null = role === 'admin' ? 'modexpert' : this.getModLevel(body.email);
      if (role === 'mod' && !modLevel) {
        return Response.json({ error: 'No estás autorizado como moderador de esta sala.' }, { status: 403 });
      }

      const isGif = body.item.mimeType === 'image/gif' || Boolean(body.item.url?.toLowerCase().endsWith('.gif'));

      // Role permission enforcement:
      // - modexpert: can upload everything directly
      // - modmedium: photos/text direct, GIFs MUST go to approval queue, videos/audio forbidden
      // - modbeginner: everything MUST go to approval queue first
      if (modLevel === 'modmedium' && (body.item.kind === 'video' || body.item.kind === 'audio')) {
        return Response.json(
          { error: 'Tu permiso (modmedium) no permite subir videos ni audios.' },
          { status: 403 }
        );
      }

      const requiresApproval =
        modLevel === 'modbeginner' || (modLevel === 'modmedium' && isGif);

      if (requiresApproval) {
        if (this.approvalQueue.size >= 40) {
          const oldestKey = this.approvalQueue.keys().next().value;
          if (oldestKey) this.approvalQueue.delete(oldestKey);
        }
        this.approvalQueue.set(body.item.id, body.item);
        await this.persistState();
        this.broadcast({ type: 'queue:added', item: body.item }, ['admin']);
        return Response.json({ ok: true, queued: true, item: body.item });
      }

      // Limit tray size to 60 items to keep storage snappy
      if (this.tray.size >= 60) {
        const oldestKey = this.tray.keys().next().value;
        if (oldestKey) this.tray.delete(oldestKey);
      }

      this.tray.set(body.item.id, body.item);

      let spawned: StageItem | null = null;
      if (body.autoSpawn && (role === 'admin' || this.settings.allowModsLive)) {
        // Spawn in the left off-screen backstage margin so it never interrupts the live stream
        spawned = this.createStageItemFromTray(body.item, -14, 24);
        this.stage.set(spawned.id, spawned);
        await this.scheduleNextAlarm();
      }

      await this.persistState();

      this.broadcast({ type: 'tray:added', item: body.item }, ['admin', 'mod']);
      if (spawned) {
        this.broadcast({ type: 'stage:added', item: spawned });
      }

      return Response.json({ ok: true, queued: false, item: body.item, spawned });
    }

    // Store media blob directly in SQLite (used when R2 is not enabled — 100% $0 free tier)
    if (url.pathname === '/media' && request.method === 'PUT') {
      const key = url.searchParams.get('key') || '';
      const mime = url.searchParams.get('mime') || 'application/octet-stream';
      const token = url.searchParams.get('token');
      const role = this.resolveRole(token);
      if (role !== 'admin' && role !== 'mod') {
        return new Response('Unauthorized', { status: 401 });
      }
      if (!key) return new Response('Missing key', { status: 400 });

      const buf = new Uint8Array(await request.arrayBuffer());
      const now = Date.now();

      // Hard per-room storage cap (40 MB): auto-evict oldest blobs first
      const MAX_ROOM_BYTES = 40 * 1024 * 1024;
      const totalRow = this.ctx.storage.sql
        .exec<{ total: number }>('SELECT COALESCE(SUM(size), 0) AS total FROM media_blobs')
        .one();
      let currentTotal = Number(totalRow?.total ?? 0);

      if (currentTotal + buf.byteLength > MAX_ROOM_BYTES) {
        const oldRows = this.ctx.storage.sql
          .exec<{ key: string; size: number }>(
            'SELECT key, size FROM media_blobs ORDER BY created_at ASC'
          )
          .toArray();
        for (const r of oldRows) {
          this.ctx.storage.sql.exec('DELETE FROM media_blobs WHERE key = ?', r.key);
          currentTotal -= Number(r.size);
          if (currentTotal + buf.byteLength <= MAX_ROOM_BYTES) break;
        }
      }

      this.ctx.storage.sql.exec(
        'INSERT OR REPLACE INTO media_blobs (key, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)',
        key,
        mime,
        buf,
        buf.byteLength,
        now
      );

      return Response.json({ ok: true, size: buf.byteLength });
    }

    if (url.pathname === '/media' && (request.method === 'GET' || request.method === 'HEAD')) {
      const key = url.searchParams.get('key') || '';
      const rows = this.ctx.storage.sql
        .exec<{ mime: string; data: ArrayBuffer; size: number }>(
          'SELECT mime, data, size FROM media_blobs WHERE key = ?',
          key
        )
        .toArray();
      if (!rows.length) {
        return new Response('Not found', { status: 404 });
      }
      const row = rows[0];
      const bytes = new Uint8Array(row.data);
      const headers = new Headers({
        'Content-Type': row.mime,
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; media-src 'self'; img-src 'self'",
        'Cache-Control': 'public, max-age=86400',
      });

      const rangeHeader = request.headers.get('range');
      if (rangeHeader) {
        const m = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        if (m) {
          const start = Number(m[1]);
          const end = m[2] ? Math.min(bytes.byteLength - 1, Number(m[2])) : bytes.byteLength - 1;
          const slice = bytes.slice(start, end + 1);
          headers.set('Content-Range', `bytes ${start}-${end}/${bytes.byteLength}`);
          headers.set('Content-Length', String(slice.byteLength));
          return new Response(request.method === 'HEAD' ? null : slice, { status: 206, headers });
        }
      }

      headers.set('Content-Length', String(bytes.byteLength));
      return new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers });
    }

    return new Response('Not found', { status: 404 });
  }

  private createStageItemFromTray(trayItem: TrayItem, centerX: number, centerY: number): StageItem {
    const aspect = trayItem.aspectRatio && trayItem.aspectRatio > 0 ? trayItem.aspectRatio : 16 / 9;
    let width = 28;
    let height = 28;

    if (trayItem.kind === 'text') {
      width = 36;
      height = 14;
    } else if (trayItem.kind === 'audio') {
      width = 20;
      height = 10;
    } else {
      // Calculate % height relative to 16:9 canvas so aspect ratio is preserved
      width = 28;
      height = clamp((width * (16 / 9)) / aspect, 10, 65);
    }

    const x = clamp(centerX - width / 2, -40, 120);
    const y = clamp(centerY - height / 2, -35, 115);
    this.topZ += 1;

    const expiresAt =
      this.settings.defaultDurationSec > 0
        ? Date.now() + this.settings.defaultDurationSec * 1000
        : null;

    return {
      ...trayItem,
      id: `stg-${crypto.randomUUID().slice(0, 8)}`,
      x,
      y,
      width,
      height,
      rotation: 0,
      zIndex: this.topZ,
      opacity: 1,
      volume: 0.8,
      muted: this.settings.mutedAll,
      loop: trayItem.kind === 'video',
      expiresAt,
    };
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.ensureLoaded();
    if (typeof message !== 'string') return;

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong' }));
      return;
    }

    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (!att || att.role === 'overlay') return;

    const canEditStage =
      att.role === 'admin' ||
      (att.role === 'mod' && this.settings.allowModsLive && att.modLevel !== 'modbeginner');

    switch (msg.type) {
      case 'stage:spawn': {
        if (!canEditStage) return;
        const trayId = String(msg.trayId ?? '');
        const trayItem = this.tray.get(trayId);
        if (!trayItem) return;

        // Default spawn is in the left backstage margin (-14%, 24%) unless dropped at explicit x/y
        const cx = typeof msg.x === 'number' ? clamp(msg.x, -35, 125) : -14;
        const cy = typeof msg.y === 'number' ? clamp(msg.y, -30, 120) : 24;
        const stageItem = this.createStageItemFromTray(trayItem, cx, cy);
        this.stage.set(stageItem.id, stageItem);
        await this.persistState();
        await this.scheduleNextAlarm();
        this.broadcast({ type: 'stage:added', item: stageItem });
        break;
      }

      case 'stage:update': {
        if (!canEditStage) return;
        const id = String(msg.id ?? '');
        const current = this.stage.get(id);
        if (!current) return;

        const patch = (msg.patch ?? {}) as Partial<StageItem>;
        if (typeof patch.x === 'number') current.x = clamp(patch.x, -55, 130);
        if (typeof patch.y === 'number') current.y = clamp(patch.y, -50, 125);
        if (typeof patch.width === 'number') current.width = clamp(patch.width, 4, 120);
        if (typeof patch.height === 'number') current.height = clamp(patch.height, 4, 120);
        if (typeof patch.rotation === 'number') current.rotation = patch.rotation % 360;
        if (typeof patch.opacity === 'number') current.opacity = clamp(patch.opacity, 0.1, 1);
        if (typeof patch.volume === 'number') current.volume = clamp(patch.volume, 0, 1);
        if (typeof patch.muted === 'boolean') current.muted = patch.muted;
        if (typeof patch.loop === 'boolean') current.loop = patch.loop;
        if (typeof patch.text === 'string') current.text = sanitizePlainText(patch.text, 200);
        if (patch.zIndex === -1) {
          this.topZ += 1;
          current.zIndex = this.topZ;
        }
        if (typeof msg.durationSec === 'number') {
          current.expiresAt =
            msg.durationSec > 0 ? Date.now() + msg.durationSec * 1000 : null;
          await this.scheduleNextAlarm();
        }

        this.stage.set(id, current);
        // Broadcast immediately to all other clients (and back to sender if zIndex changed)
        this.broadcast(
          { type: 'stage:updated', item: current },
          undefined,
          patch.zIndex === -1 ? undefined : ws
        );

        // Persist when commit is true or non-drag property changed
        if (msg.commit !== false) {
          await this.persistState();
        }
        break;
      }

      case 'stage:remove': {
        if (!canEditStage) return;
        const id = String(msg.id ?? '');
        if (!this.stage.has(id)) return;
        this.stage.delete(id);
        await this.persistState();
        this.broadcast({ type: 'stage:removed', id });
        break;
      }

      case 'tray:remove': {
        if (att.role !== 'admin') return;
        const id = String(msg.id ?? '');
        const item = this.tray.get(id);
        if (!item) return;
        this.tray.delete(id);
        await this.persistState();
        this.broadcast({ type: 'tray:removed', id }, ['admin', 'mod']);
        break;
      }

      case 'room:clear_tray': {
        if (att.role !== 'admin') return;
        this.tray.clear();
        await this.persistState();
        this.broadcast({ type: 'tray:cleared' }, ['admin', 'mod']);
        break;
      }

      case 'room:settings': {
        if (att.role !== 'admin') return;
        const patch = (msg.settings ?? {}) as Partial<RoomSettings>;
        if (typeof patch.allowModsLive === 'boolean') {
          this.settings.allowModsLive = patch.allowModsLive;
        }
        if (typeof patch.mutedAll === 'boolean') {
          this.settings.mutedAll = patch.mutedAll;
          for (const item of this.stage.values()) {
            item.muted = patch.mutedAll;
          }
        }
        if (typeof patch.defaultDurationSec === 'number') {
          this.settings.defaultDurationSec = clamp(patch.defaultDurationSec, 0, 300);
        }
        await this.persistState();
        this.broadcast({
          type: 'room:settings',
          settings: this.settings,
          stage: Array.from(this.stage.values()),
        });
        break;
      }

      case 'room:panic': {
        if (att.role !== 'admin') return;
        this.stage.clear();
        this.settings.mutedAll = true;
        await this.persistState();
        this.broadcast({ type: 'room:panic', settings: this.settings });
        break;
      }

      case 'alert:schedule': {
        if (att.role !== 'admin') return;
        const title = sanitizePlainText(msg.title, 80);
        const message = sanitizePlainText(msg.message, 180);
        if (!title) return;
        const delaySec = clamp(Number(msg.delaySec ?? 60), 5, 86400);
        const durationSec = clamp(Number(msg.durationSec ?? 8), 3, 30);
        const accentColor = sanitizeHexColor(String(msg.accentColor ?? ''), '#5b4bff');

        const alert: ScheduledAlert = {
          id: `alr-${crypto.randomUUID().slice(0, 8)}`,
          title,
          message,
          accentColor,
          durationSec,
          triggerAt: Date.now() + delaySec * 1000,
          createdAt: Date.now(),
        };

        this.alerts.set(alert.id, alert);
        await this.persistState();
        await this.scheduleNextAlarm();
        this.broadcast({ type: 'alert:added', alert }, ['admin']);
        break;
      }

      case 'alert:trigger_now': {
        if (att.role !== 'admin') return;
        const id = String(msg.id ?? '');
        const alert = this.alerts.get(id);
        if (!alert) return;
        this.alerts.delete(id);
        await this.persistState();
        this.broadcast({ type: 'alert:fired', alert });
        this.broadcast({ type: 'alert:removed', id }, ['admin']);
        break;
      }

      case 'alert:cancel': {
        if (att.role !== 'admin') return;
        const id = String(msg.id ?? '');
        if (!this.alerts.has(id)) return;
        this.alerts.delete(id);
        await this.persistState();
        this.broadcast({ type: 'alert:removed', id }, ['admin']);
        break;
      }

      // --- Approval Queue Actions (Streamer only) ---
      case 'queue:approve': {
        if (att.role !== 'admin') return;
        const id = String(msg.id ?? '');
        const item = this.approvalQueue.get(id);
        if (!item) return;
        this.approvalQueue.delete(id);
        this.tray.set(item.id, item);

        let spawned: StageItem | null = null;
        if (msg.spawn !== false) {
          spawned = this.createStageItemFromTray(item, -14, 24);
          this.stage.set(spawned.id, spawned);
          await this.scheduleNextAlarm();
        }

        await this.persistState();
        this.broadcast({ type: 'queue:removed', id }, ['admin']);
        this.broadcast({ type: 'tray:added', item }, ['admin', 'mod']);
        if (spawned) {
          this.broadcast({ type: 'stage:added', item: spawned });
        }
        break;
      }

      case 'queue:reject': {
        if (att.role !== 'admin') return;
        const id = String(msg.id ?? '');
        if (!this.approvalQueue.has(id)) return;
        this.approvalQueue.delete(id);
        await this.persistState();
        this.broadcast({ type: 'queue:removed', id }, ['admin']);
        break;
      }

      // --- Manual Moderator Permissions Whitelist ---
      case 'mods:add':
      case 'mods:set_level': {
        if (att.role !== 'admin') return;
        const email = String(msg.email ?? '').trim().toLowerCase();
        if (!isValidEmail(email)) return;
        const level = normalizeModLevel(msg.level);
        this.allowedMods.set(email, level);
        await this.persistState();
        // Update live connected sockets for that mod immediately
        for (const sock of this.ctx.getWebSockets('mod')) {
          const a = sock.deserializeAttachment() as WsAttachment | null;
          if (a?.email?.toLowerCase() === email) {
            a.modLevel = level;
            sock.serializeAttachment(a);
            try { sock.send(JSON.stringify({ type: 'mod:level', modLevel: level })); } catch {}
          }
        }
        this.broadcast({ type: 'mods:list', allowedMods: this.getAllowedModsList() }, ['admin']);
        break;
      }

      case 'mods:remove': {
        if (att.role !== 'admin') return;
        const email = String(msg.email ?? '').trim().toLowerCase();
        if (!this.allowedMods.has(email)) return;
        this.allowedMods.delete(email);
        await this.persistState();
        for (const sock of this.ctx.getWebSockets('mod')) {
          const a = sock.deserializeAttachment() as WsAttachment | null;
          if (a?.email?.toLowerCase() === email) {
            try { sock.close(4003, 'Removed from moderator list'); } catch {}
          }
        }
        this.broadcast({ type: 'mods:list', allowedMods: this.getAllowedModsList() }, ['admin']);
        this.broadcastPresence();
        break;
      }

      // --- Low-Latency WebRTC P2P Preview Signaling ---
      case 'rtc:stream_state': {
        if (att.role !== 'admin') return;
        this.previewActive = Boolean(msg.active);
        this.broadcast({ type: 'rtc:stream_state', active: this.previewActive, hostId: att.clientId }, ['mod']);
        break;
      }

      case 'rtc:request_offer': {
        if (att.role !== 'mod') return;
        this.broadcast({ type: 'rtc:request_offer', viewerId: att.clientId }, ['admin']);
        break;
      }

      case 'rtc:offer': {
        if (att.role !== 'admin') return;
        const targetId = String(msg.targetId ?? '');
        if (targetId) {
          this.sendToClient(targetId, { type: 'rtc:offer', fromId: att.clientId, sdp: msg.sdp });
        }
        break;
      }

      case 'rtc:answer': {
        if (att.role !== 'mod') return;
        const targetId = String(msg.targetId ?? '');
        if (targetId) {
          this.sendToClient(targetId, { type: 'rtc:answer', fromId: att.clientId, sdp: msg.sdp });
        }
        break;
      }

      case 'rtc:ice': {
        const targetId = String(msg.targetId ?? '');
        if (targetId) {
          this.sendToClient(targetId, { type: 'rtc:ice', fromId: att.clientId, candidate: msg.candidate });
        }
        break;
      }

      // --- Live Multiplayer Cursors (Studio & Mod board ONLY, NEVER OBS overlay) ---
      case 'cursor:move': {
        const x = typeof msg.x === 'number' ? clamp(msg.x, -45, 130) : 50;
        const y = typeof msg.y === 'number' ? clamp(msg.y, -40, 125) : 50;
        this.broadcast(
          {
            type: 'cursor:move',
            clientId: att.clientId,
            name: att.name,
            role: att.role,
            x,
            y,
          },
          ['admin', 'mod'],
          ws
        );
        break;
      }

      case 'user:rename': {
        const nextName = sanitizeDisplayName(msg.name, att.name);
        att.name = nextName;
        ws.serializeAttachment(att);
        this.broadcast(
          { type: 'cursor:rename', clientId: att.clientId, name: nextName },
          ['admin', 'mod'],
          ws
        );
        break;
      }
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as WsAttachment | null;
    try {
      ws.close();
    } catch {
      // ignore
    }
    if (att?.clientId) {
      this.broadcast({ type: 'cursor:leave', clientId: att.clientId }, ['admin', 'mod']);
    }
    this.broadcastPresence();
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
    this.broadcastPresence();
  }
}
