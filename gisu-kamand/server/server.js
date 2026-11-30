#!/usr/bin/env node
/* ============================================================
   Gisu Kamand — tiny relay server (rooms of two)
   ------------------------------------------------------------
   Run locally:   node server.js            → ws://localhost:8099
   Deploy:        any Node host (Railway / Render / Fly / VPS)
                  set PORT env, open the HTTPS/WSS port
   Protocol:      JSON messages, each carries {from, role, t, ...}
                  All messages in a room are fanned out to the
                  other socket in the same room.
   ============================================================ */
'use strict';
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8099;
const rooms = new Map();            // code -> Set<ws>

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/?')) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8',
      'access-control-allow-origin': '*' });
    return res.end('Gisu Kamand relay is running.\n');
  }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({ server, path: '/', maxPayload: 4096 });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const code = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (!code) { try { ws.close(1008, 'no room'); } catch (e) {} return; }

  let set = rooms.get(code);
  if (!set) { set = new Set(); rooms.set(code, set); }
  if (set.size >= 2) { try { ws.close(1013, 'room full'); } catch (e) {} return; }
  set.add(ws);
  ws.meta = { code };

  ws.on('message', (data) => {
    if (data.length > 2048) return;
    for (const peer of set) {
      if (peer !== ws && peer.readyState === 1) { try { peer.send(data.toString()); } catch (e) {} }
    }
  });

  ws.on('close', () => {
    set.delete(ws);
    for (const peer of set) { try { peer.send(JSON.stringify({ t: 'bye' })); } catch (e) {} }
    if (!set.size) rooms.delete(code);
  });
  ws.on('error', () => { try { ws.close(); } catch (e) {} });
});

server.listen(PORT, () => {
  console.log(`Gisu Kamand relay → ws://0.0.0.0:${PORT}  (rooms: 2 sockets each)`);
});
