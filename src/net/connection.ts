/*
  The WebSocket to the Goldenhour server, on the same address the game came
  from (`/ws`). Says hello with the protocol version, and reconnects by itself
  after a dropped connection (Wi-Fi hiccup, laptop lid), waiting a little
  longer each time.

  Opened from GitHub Pages or plain `npm run dev` there is no server: the
  connection simply stays offline and the game is played alone.
*/
import { PROTOCOL, type ClientMessage, type ServerMessage } from './protocol.ts';

export type ConnectionStatus = 'offline' | 'connecting' | 'online';

export interface Connection {
  readonly status: ConnectionStatus;
  /** True once the server has answered at least once: there is a server to play together on. */
  readonly everOnline: boolean;
  send(msg: ClientMessage): void;
  onMessage(handler: (msg: ServerMessage) => void): void;
  onStatus(handler: (status: ConnectionStatus) => void): void;
}

export function connect(url = defaultUrl()): Connection {
  let socket: WebSocket | null = null;
  let status: ConnectionStatus = 'offline';
  let everOnline = false;
  let retry = 0;
  const messageHandlers: ((msg: ServerMessage) => void)[] = [];
  const statusHandlers: ((status: ConnectionStatus) => void)[] = [];

  const setStatus = (next: ConnectionStatus) => {
    if (next === status) return;
    status = next;
    for (const h of statusHandlers) h(next);
  };

  const open = () => {
    setStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      return later();
    }
    socket = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL } satisfies ClientMessage));
    ws.onmessage = e => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(e.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.t === 'welcome') {
        retry = 0;
        everOnline = true;
        setStatus('online');
      }
      for (const h of messageHandlers) h(msg);
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      setStatus('offline');
      later();
    };
  };

  /** Without a server (no answer ever), try rarely; after a drop, try again soon, then less often. */
  const later = () => {
    retry++;
    const seconds = everOnline ? Math.min(30, 0.5 * 2 ** Math.min(retry, 6)) : Math.min(60, 5 * retry);
    window.setTimeout(open, seconds * 1000);
  };

  open();

  return {
    get status() {
      return status;
    },
    get everOnline() {
      return everOnline;
    },
    send(msg) {
      if (socket && status === 'online') socket.send(JSON.stringify(msg));
    },
    onMessage(handler) {
      messageHandlers.push(handler);
    },
    onStatus(handler) {
      statusHandlers.push(handler);
    },
  };
}

function defaultUrl(): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}/ws`;
}
