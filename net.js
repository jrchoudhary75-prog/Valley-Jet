/* =========================================================
   NETWORK: connection to the game server (server.js)
   ========================================================= */
'use strict';

const NET = (() => {
  let ws = null;
  const handlers = {};

  // Same machine that served the page; a page opened from disk tries localhost
  const url = () => location.protocol.startsWith('http')
    ? (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host
    : 'ws://localhost:3000';

  return {
    on(type, fn) { handlers[type] = fn; },
    get open() { return !!ws && ws.readyState === 1; },
    connect() {
      if (this.open) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const sock = new WebSocket(url());
        const timer = setTimeout(() => { sock.close(); reject(new Error('timeout')); }, 6000);
        sock.onopen = () => { clearTimeout(timer); ws = sock; resolve(); };
        sock.onerror = () => { clearTimeout(timer); reject(new Error('no server')); };
        sock.onclose = () => { if (ws === sock) { ws = null; if (handlers.closed) handlers.closed(); } };
        sock.onmessage = e => {
          let m;
          try { m = JSON.parse(e.data); } catch (err) { return; }
          if (ws === sock && handlers[m.t]) handlers[m.t](m);
        };
      });
    },
    send(msg) { if (this.open) ws.send(JSON.stringify(msg)); },
    close() { const s = ws; ws = null; if (s) s.close(); }
  };
})();
