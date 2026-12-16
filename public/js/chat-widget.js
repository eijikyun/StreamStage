const PALETTE = [
  '#a78bfa',
  '#34d399',
  '#60a5fa',
  '#f472b6',
  '#fbbf24',
  '#fb7185',
  '#38bdf8',
  '#4ade80',
];

function colorForAuthor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

function parseTwitchTags(raw) {
  const tags = {};
  if (!raw || !raw.startsWith('@')) return tags;
  for (const part of raw.slice(1).split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) tags[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return tags;
}

function parseTwitchPrivmsg(line) {
  const privIdx = line.indexOf(' PRIVMSG #');
  if (privIdx === -1) return null;
  const tagEnd = line.startsWith('@') ? line.indexOf(' ') : -1;
  const tags = tagEnd > 0 ? parseTwitchTags(line.slice(0, tagEnd)) : {};
  const rest = line.slice(privIdx + 10);
  const msgIdx = rest.indexOf(' :');
  if (msgIdx === -1) return null;
  const text = rest.slice(msgIdx + 2).trim();
  if (!text) return null;

  let author = tags['display-name'] || '';
  if (!author) {
    const prefixStart = tagEnd > 0 ? tagEnd + 2 : 1;
    const bang = line.indexOf('!', prefixStart);
    author = bang > prefixStart ? line.slice(prefixStart, bang) : 'Viewer';
  }
  const color = /^#[0-9a-f]{6}$/i.test(tags.color || '') ? tags.color : colorForAuthor(author);
  const rawBadges = tags.badges || '';
  const badge = rawBadges.includes('broadcaster/')
    ? 'HOST'
    : rawBadges.includes('moderator/')
      ? 'MOD'
      : rawBadges.includes('vip/')
        ? 'VIP'
        : rawBadges.includes('subscriber/')
          ? 'SUB'
          : undefined;
  return {
    id: tags.id || `tw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    author: author.slice(0, 40),
    text: text.slice(0, 260),
    color,
    badge,
  };
}

export class LiveChatWidget {
  constructor(mountEl, { onStatus } = {}) {
    this.mountEl = mountEl;
    this.onStatus = onStatus || null;
    this.el = document.createElement('div');
    this.el.className = 'st-chat-layer';
    this.el.setAttribute('aria-live', 'polite');
    this.mountEl.appendChild(this.el);

    this.config = {
      enabled: false,
      platform: 'twitch',
      channel: '',
      style: 'cards',
      position: 'bottom-left',
      maxMessages: 5,
      activeSeconds: 12,
    };
    this.messages = [];
    this.seenIds = new Set();
    this.fadeTimer = null;

    // Connection state
    this.connKey = '';
    this.twitchWs = null;
    this.twitchReconnectTimer = null;
    this.ytTimer = null;
    this.ytCont = '';
    this.ytKey = '';
  }

  applyConfig(nextCfg) {
    const cfg = {
      enabled: Boolean(nextCfg?.enabled),
      platform: nextCfg?.platform === 'youtube' ? 'youtube' : 'twitch',
      channel: String(nextCfg?.channel || '').trim(),
      style: ['cards', 'minimal', 'ticker', 'bubble', 'neon', 'glass'].includes(nextCfg?.style) ? nextCfg.style : 'cards',
      position: ['bottom-left', 'bottom-right', 'top-left', 'top-right', 'bottom-bar'].includes(nextCfg?.position)
        ? nextCfg.position
        : 'bottom-left',
      maxMessages: Math.max(1, Math.min(15, Number(nextCfg?.maxMessages) || 5)),
      activeSeconds: Math.max(0, Math.min(120, Number(nextCfg?.activeSeconds ?? 12))),
    };
    this.config = cfg;

    this.el.className = `st-chat-layer st-chat-style-${cfg.style} st-chat-pos-${cfg.position}`;

    if (!cfg.enabled) {
      this.el.style.display = 'none';
      this.el.classList.remove('active');
      this.disconnect();
      return;
    }

    this.el.style.display = '';
    // Enforce updated maxMessages limit immediately
    while (this.messages.length > cfg.maxMessages) {
      this.messages.shift();
      this.el.firstElementChild?.remove();
    }

    if (cfg.activeSeconds === 0 && this.messages.length > 0) {
      this.showActive();
    } else if (this.messages.length > 0) {
      this.bumpActivity();
    }

    const nextKey = cfg.channel ? `${cfg.platform}:${cfg.channel}` : '';
    if (nextKey !== this.connKey) {
      this.disconnect();
      this.connKey = nextKey;
      if (nextKey) {
        if (cfg.platform === 'twitch') this.connectTwitch(cfg.channel);
        else this.connectYouTube(cfg.channel);
      }
    }
  }

  showActive() {
    clearTimeout(this.fadeTimer);
    this.fadeTimer = null;
    this.el.classList.add('active');
  }

  bumpActivity() {
    clearTimeout(this.fadeTimer);
    this.fadeTimer = null;
    this.el.classList.add('active');
    if (this.config.activeSeconds > 0) {
      this.fadeTimer = setTimeout(() => {
        this.el.classList.remove('active');
      }, this.config.activeSeconds * 1000);
    }
  }

  pushMessage(msg) {
    if (!this.config.enabled || !msg?.text) return;
    const id = msg.id || `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (this.seenIds.has(id)) return;
    this.seenIds.add(id);
    if (this.seenIds.size > 400) {
      const first = this.seenIds.values().next().value;
      if (first) this.seenIds.delete(first);
    }

    const author = String(msg.author || 'Viewer').slice(0, 40);
    const text = String(msg.text).slice(0, 260);
    const color = /^#[0-9a-f]{6}$/i.test(msg.color || '') ? msg.color : colorForAuthor(author);

    const row = document.createElement('div');
    row.className = 'st-chat-msg';
    row.style.setProperty('--chat-accent', color);

    const head = document.createElement('span');
    head.className = 'st-chat-author-wrap';

    if (msg.badge) {
      const badge = document.createElement('span');
      badge.className = 'st-chat-badge';
      badge.textContent = msg.badge;
      head.appendChild(badge);
    }

    const authorEl = document.createElement('span');
    authorEl.className = 'st-chat-author';
    authorEl.style.color = color;
    authorEl.textContent = author;
    head.appendChild(authorEl);

    const bodyEl = document.createElement('span');
    bodyEl.className = 'st-chat-text';
    bodyEl.textContent = text;

    row.append(head, bodyEl);
    this.el.appendChild(row);
    this.messages.push(id);

    while (this.messages.length > this.config.maxMessages) {
      this.messages.shift();
      this.el.firstElementChild?.remove();
    }

    this.bumpActivity();
  }

  clear() {
    this.messages = [];
    this.el.replaceChildren();
    this.el.classList.remove('active');
    clearTimeout(this.fadeTimer);
    this.fadeTimer = null;
  }

  connectTwitch(channel) {
    const clean = channel.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!clean) return;
    const expectedKey = `twitch:${channel}`;

    const open = () => {
      if (this.connKey !== expectedKey) return;
      this.onStatus?.({ platform: 'twitch', state: 'connecting' });
      const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      this.twitchWs = ws;

      ws.addEventListener('open', () => {
        const nick = `justinfan${Math.floor(10000 + Math.random() * 89999)}`;
        ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        ws.send('PASS SCHMOOPIIE');
        ws.send(`NICK ${nick}`);
        ws.send(`JOIN #${clean}`);
        this.onStatus?.({ platform: 'twitch', state: 'connected' });
      });

      ws.addEventListener('message', (ev) => {
        const raw = String(ev.data || '');
        for (const line of raw.split('\r\n')) {
          if (!line) continue;
          if (line.startsWith('PING')) {
            ws.send('PONG :tmi.twitch.tv');
            continue;
          }
          const parsed = parseTwitchPrivmsg(line);
          if (parsed) this.pushMessage(parsed);
        }
      });

      ws.addEventListener('close', () => {
        if (this.connKey === expectedKey && this.config.enabled) {
          this.onStatus?.({ platform: 'twitch', state: 'offline' });
          this.twitchReconnectTimer = setTimeout(open, 4000);
        }
      });
    };

    open();
  }

  connectYouTube(videoId) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
    const expectedKey = `youtube:${videoId}`;
    this.ytCont = '';
    this.ytKey = '';

    const poll = async () => {
      if (this.connKey !== expectedKey || !this.config.enabled) return;
      if (!this.ytCont) this.onStatus?.({ platform: 'youtube', state: 'connecting' });
      let delay = 4000;
      try {
        const qs = new URLSearchParams({ v: videoId });
        if (this.ytCont && this.ytKey) {
          qs.set('c', this.ytCont);
          qs.set('k', this.ytKey);
        }
        const res = await fetch(`/api/chat/youtube?${qs.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (this.connKey !== expectedKey || !this.config.enabled) return;
        if (data.live) {
          this.onStatus?.({ platform: 'youtube', state: 'connected' });
          if (data.continuation) this.ytCont = data.continuation;
          if (data.apiKey) this.ytKey = data.apiKey;
          delay = Number(data.pollMs) || 3500;
          for (const m of data.messages || []) {
            this.pushMessage(m);
          }
        } else {
          this.onStatus?.({ platform: 'youtube', state: 'offline' });
          delay = 10000;
        }
      } catch {
        this.onStatus?.({ platform: 'youtube', state: 'offline' });
        delay = 8000;
      }
      if (this.connKey === expectedKey && this.config.enabled) {
        this.ytTimer = setTimeout(poll, delay);
      }
    };

    poll();
  }

  disconnect() {
    this.connKey = '';
    this.onStatus?.({ platform: null, state: 'idle' });
    clearTimeout(this.twitchReconnectTimer);
    this.twitchReconnectTimer = null;
    if (this.twitchWs) {
      try {
        this.twitchWs.close();
      } catch {}
      this.twitchWs = null;
    }
    clearTimeout(this.ytTimer);
    this.ytTimer = null;
    this.ytCont = '';
    this.ytKey = '';
  }

  destroy() {
    clearTimeout(this.fadeTimer);
    this.disconnect();
    this.el.remove();
  }
}
