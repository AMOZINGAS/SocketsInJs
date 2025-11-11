// server.js — Servidor HTTP + WebSocket completo (Node.js)
// Requisitos: npm install express ws uuid
const express = require('express');
const http = require('http');
const path = require('path');
const WebSocket = require('ws');
// const { v4: randomUUID } = require('uuid');
const { randomUUID } = require('crypto');

const PORT = process.env.PORT || 3000;
const STATIC_DIR = path.join(__dirname, '.'); // sirve archivos desde la carpeta del proyecto

const app = express();
app.use(express.static(STATIC_DIR));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Mapa de WebSocket -> { id, name, lastPongAt }
const clients = new Map();

// Historial simple en memoria (últimos N mensajes)
const MAX_HISTORY = 50;
const history = [];

/** Helpers **/
function broadcast(obj, skipWs = null) {
  const data = JSON.stringify(obj);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && client !== skipWs) {
      try { client.send(data); } catch (e) { /* ignore send error */ }
    }
  }
}

function sendUsersList() {
  const list = Array.from(clients.values()).map(c => c.name || 'Anon');
  broadcast({ type: 'users', count: list.length, list });
}

function pushHistory(msg) {
  history.push(msg);
  while (history.length > MAX_HISTORY) history.shift();
}

/** WebSocket connection handling **/
wss.on('connection', (ws, req) => {
  const clientId = randomUUID();
  clients.set(ws, { id: clientId, name: null, lastPongAt: Date.now() });
  console.log(`[${new Date().toISOString()}] Nuevo socket conectado: ${clientId} from ${req.socket.remoteAddress}`);

  // Send initial handshake: give the client its id and recent history
  try {
    ws.send(JSON.stringify({ type: 'handshake', id: clientId }));
    ws.send(JSON.stringify({ type: 'history', messages: history }));
  } catch (e) {}

  // Message handler
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) {
      console.warn('Mensaje inválido (no JSON). Ignorando.');
      return;
    }

    const clientInfo = clients.get(ws);

    switch (msg.type) {
      case 'join':
        // msg: { type:'join', name: '...' }
        clientInfo.name = (msg.name && msg.name.trim().slice(0, 40)) || `Anon-${clientInfo.id.slice(0,6)}`;
        console.log(`Usuario conectado: ${clientInfo.name} (${clientInfo.id})`);
        // announce to everyone
        const joinMsg = { name: 'Sistema', text: `Usuario ${clientInfo.name} ha entrado al chat. ¡Bienvenido! 🎉`, ts: Date.now() };
        pushHistory(joinMsg);
        broadcast({ type: 'message', payload: joinMsg });
        sendUsersList();
        break;

      case 'message':
        // msg: { type:'message', name: 'Juan', text: 'Hola', ts: ... }
        // Sanitize and broadcast
        const payload = {
          name: clientInfo.name || (msg.name || 'Anon'),
          text: String(msg.text || '').slice(0, 1000),
          ts: msg.ts || Date.now()
        };
        console.log(`Mensaje de ${payload.name}: ${payload.text}`);
        pushHistory(payload);
        broadcast({ type: 'message', payload });
        break;

      case 'leave':
        // voluntary leave
        const nameLeft = clientInfo.name || (msg.name || 'Anon');
        console.log(`Usuario desconectado (voluntario): ${nameLeft}`);
        clients.delete(ws);
        const leaveMsg = { name: 'Sistema', text: `Usuario ${nameLeft} ha salido del chat. Se llevó sus emojis consigo 🧳`, ts: Date.now() };
        pushHistory(leaveMsg);
        broadcast({ type: 'message', payload: leaveMsg });
        sendUsersList();
        try { ws.close(); } catch (e) {}
        break;

      case 'pong':
        // keepalive reply from client (optional)
        clientInfo.lastPongAt = Date.now();
        break;

      default:
        console.warn('Tipo de mensaje desconocido:', msg.type);
    }
  });

  // close handler
  ws.on('close', (code, reason) => {
    const info = clients.get(ws) || { name: 'Anon' };
    const name = info.name || 'Anon';
    console.log(`Desconectado: ${name} (${clientId}) code=${code} reason=${String(reason).slice(0,80)}`);
    clients.delete(ws);
    const sysMsg = { name: 'Sistema', text: `Usuario ${name} ha salido del chat. Se llevó sus emojis consigo 🧳`, ts: Date.now() };
    pushHistory(sysMsg);
    broadcast({ type: 'message', payload: sysMsg });
    sendUsersList();
  });

  ws.on('error', err => {
    console.warn('WebSocket error:', err && err.message ? err.message : err);
  });

  // respond to pings from server (we will send periodic pings)
  ws.on('pong', () => {
    const clientInfo = clients.get(ws);
    if (clientInfo) clientInfo.lastPongAt = Date.now();
  });
});

/** Heartbeat: detect dead clients and terminate them **/
const INTERVAL = 30000; // 30s
const MAX_PONG_AGE = 60000; // 60s
const heartbeat = setInterval(() => {
  const now = Date.now();
  for (const [ws, info] of clients.entries()) {
    // if last pong is too old, terminate
    if (now - (info.lastPongAt || 0) > MAX_PONG_AGE) {
      console.log(`Terminando conexión inactiva: ${info.name || info.id}`);
      try { ws.terminate(); } catch (e) {}
      clients.delete(ws);
      const sysMsg = { name: 'Sistema', text: `Usuario ${info.name || 'Anon'} se desconectó (inactividad).`, ts: Date.now() };
      pushHistory(sysMsg);
      broadcast({ type: 'message', payload: sysMsg });
      sendUsersList();
    } else {
      // send ping to client to request pong
      try { ws.ping(); } catch (e) {}
    }
  }
}, INTERVAL);

/** Graceful shutdown **/
function gracefulShutdown() {
  console.log('Servidor cerrándose — avisando a clientes.');
  try {
    broadcast({ type: 'server_down', message: 'Servidor se apagó' });
  } catch (e) {}
  // close all sockets
  for (const client of wss.clients) {
    try { client.close(1012, 'Server shutting down'); } catch (e) {}
  }
  // stop heartbeat
  clearInterval(heartbeat);
  // close server after a short delay
  setTimeout(() => {
    server.close(() => {
      console.log('HTTP server cerrado. Saliendo.');
      process.exit(0);
    });
  }, 500);
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

server.listen(PORT, () => {
  console.log(`Servidor HTTP+WebSocket escuchando en http://localhost:${PORT}`);
});
