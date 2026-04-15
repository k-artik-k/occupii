import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { upgradeToWebSocket } from "./lib/websocket.js";
import {
  GAME_CONFIG,
  addBots,
  addHumanPlayer,
  createRoom,
  endMatch,
  generateRoomCode,
  pushFeed,
  removeHumanPlayer,
  serializeRoom,
  setPlayerDirection,
  startMatch,
  tickRoom,
} from "./src/game.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");

const sessions = new Map();
const rooms = new Map();

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function localWebSocketUrl(request) {
  const forwardedProtoHeader = request.headers["x-forwarded-proto"];
  const forwardedHostHeader = request.headers["x-forwarded-host"];
  const protocol = Array.isArray(forwardedProtoHeader)
    ? forwardedProtoHeader[0]
    : forwardedProtoHeader ?? "http";
  const hostHeader = Array.isArray(forwardedHostHeader)
    ? forwardedHostHeader[0]
    : forwardedHostHeader ?? request.headers.host ?? `${host}:${port}`;
  const wsProtocol = protocol === "https" ? "wss" : "ws";
  return `${wsProtocol}://${hostHeader}/ws`;
}

function json(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

function send(session, payload) {
  if (!session || session.closed) {
    return;
  }
  try {
    session.peer.send(payload);
  } catch {
    session.closed = true;
  }
}

function sendNotice(session, message, level = "info") {
  send(session, {
    type: "notice",
    level,
    message,
  });
}

function roomForSession(session) {
  return session.roomCode ? rooms.get(session.roomCode) ?? null : null;
}

function sendRoomState(session, room) {
  send(session, {
    type: "room_state",
    room: room ? serializeRoom(room, session.id) : null,
  });
}

function broadcastRoom(room) {
  for (const session of sessions.values()) {
    if (session.roomCode === room.code) {
      sendRoomState(session, room);
    }
  }
}

function dropEmptyRoom(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) {
    return;
  }

  if (room.players.filter((player) => !player.isBot).length === 0) {
    rooms.delete(roomCode);
  }
}

function leaveCurrentRoom(session, announceToSelf = true) {
  const room = roomForSession(session);
  if (!room) {
    session.roomCode = null;
    if (announceToSelf) {
      sendRoomState(session, null);
    }
    return;
  }

  const result = removeHumanPlayer(room, session.id);
  session.roomCode = null;

  if (announceToSelf) {
    sendRoomState(session, null);
  }

  if (result.destroyRoom) {
    rooms.delete(room.code);
    return;
  }

  if (room.status === "running" && room.players.length < 2) {
    endMatch(room, "Not enough players remained to keep the round alive.");
  }

  dropEmptyRoom(room.code);
  if (rooms.has(room.code)) {
    broadcastRoom(room);
  }
}

function createSession(peer) {
  const session = {
    id: crypto.randomUUID(),
    peer,
    roomCode: null,
    closed: false,
  };

  sessions.set(session.id, session);

  send(session, {
    type: "hello",
    clientId: session.id,
    config: GAME_CONFIG,
  });
  sendRoomState(session, null);

  peer.on("message", (rawMessage) => {
    handleMessage(session, rawMessage);
  });

  peer.on("close", () => {
    session.closed = true;
    leaveCurrentRoom(session, false);
    sessions.delete(session.id);
  });
}

function createMultiplayerRoom(session, payload) {
  leaveCurrentRoom(session);

  const code = generateRoomCode(new Set(rooms.keys()));
  const room = createRoom({
    code,
    mode: "multi",
    maxPlayers: payload.maxPlayers,
    matchDurationMs: payload.matchDurationMs,
  });

  const player = addHumanPlayer(room, session.id, payload.name);
  room.feed = [];
  pushFeed(room, `${player.name} opened room ${room.code}.`);
  rooms.set(code, room);
  session.roomCode = code;
  broadcastRoom(room);
}

function createSinglePlayerRoom(session, payload) {
  leaveCurrentRoom(session);

  const code = generateRoomCode(new Set(rooms.keys()));
  const room = createRoom({
    code,
    mode: "single",
    botCount: payload.botCount,
    botDifficulty: payload.botDifficulty,
    matchDurationMs: payload.matchDurationMs,
  });

  const player = addHumanPlayer(room, session.id, payload.name);
  room.feed = [];
  addBots(room);
  pushFeed(
    room,
    `${player.name} launched a ${room.botDifficulty} room with ${room.botCount} bots.`,
  );
  rooms.set(code, room);
  session.roomCode = code;
  startMatch(room);
  broadcastRoom(room);
}

function joinRoom(session, payload) {
  leaveCurrentRoom(session);

  const roomCode = String(payload.code ?? "").trim().toUpperCase();
  const room = rooms.get(roomCode);

  if (!room) {
    sendNotice(session, "Room not found.", "error");
    return;
  }

  if (room.mode !== "multi") {
    sendNotice(session, "Single-player rooms cannot be joined.", "error");
    return;
  }

  if (room.status === "running") {
    sendNotice(session, "That room is mid-match. Wait for the next round.", "error");
    return;
  }

  const player = addHumanPlayer(room, session.id, payload.name);
  if (!player) {
    sendNotice(session, "That room is already full.", "error");
    return;
  }

  session.roomCode = room.code;
  broadcastRoom(room);
}

function startRoomMatch(session) {
  const room = roomForSession(session);
  if (!room) {
    sendNotice(session, "Join a room first.", "error");
    return;
  }

  if (room.hostId !== session.id) {
    sendNotice(session, "Only the current host can start the round.", "error");
    return;
  }

  if (!startMatch(room)) {
    sendNotice(session, "This room needs at least two active players.", "error");
    return;
  }

  broadcastRoom(room);
}

function handleDirectionChange(session, payload) {
  const room = roomForSession(session);
  if (!room || room.status !== "running") {
    return;
  }

  setPlayerDirection(room, session.id, payload.direction);
}

function handleMessage(session, rawMessage) {
  let message;
  try {
    message = JSON.parse(rawMessage);
  } catch {
    sendNotice(session, "Malformed message payload.", "error");
    return;
  }

  switch (message.type) {
    case "create_room": {
      if (message.mode === "multi") {
        createMultiplayerRoom(session, message);
      } else {
        createSinglePlayerRoom(session, message);
      }
      return;
    }

    case "join_room": {
      joinRoom(session, message);
      return;
    }

    case "leave_room": {
      leaveCurrentRoom(session);
      return;
    }

    case "start_match": {
      startRoomMatch(session);
      return;
    }

    case "change_direction": {
      handleDirectionChange(session, message);
      return;
    }

    default: {
      sendNotice(session, "Unknown client message.", "error");
    }
  }
}

async function serveStatic(request, response) {
  const requestUrl = new URL(request.url, "http://localhost");

  if (requestUrl.pathname === "/api/config") {
    json(response, 200, {
      deploymentTarget: "local",
      websocketUrl: process.env.OCCUPII_WS_URL?.trim() || localWebSocketUrl(request),
      vercelRealtimeReady: true,
    });
    return;
  }

  if (requestUrl.pathname === "/api/health") {
    json(response, 200, {
      ok: true,
      rooms: rooms.size,
      sessions: sessions.size,
      tickMs: GAME_CONFIG.tickMs,
    });
    return;
  }

  let pathname = requestUrl.pathname;
  if (pathname === "/") {
    pathname = "/index.html";
  }

  const resolvedPath = path.resolve(publicDir, `.${pathname}`);
  if (!resolvedPath.startsWith(publicDir)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const file = await readFile(resolvedPath);
    const extension = path.extname(resolvedPath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extension] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    response.end(file);
  } catch {
    response.writeHead(404, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    response.end("Not found");
  }
}

const server = http.createServer((request, response) => {
  serveStatic(request, response).catch(() => {
    response.writeHead(500, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    response.end("Internal server error");
  });
});

server.on("upgrade", (request, socket, head) => {
  const requestUrl = new URL(request.url, "http://localhost");
  if (requestUrl.pathname !== "/ws") {
    socket.destroy();
    return;
  }

  const peer = upgradeToWebSocket(request, socket, head);
  if (!peer) {
    socket.destroy();
    return;
  }

  createSession(peer);
});

setInterval(() => {
  for (const room of rooms.values()) {
    if (room.status !== "running") {
      continue;
    }
    tickRoom(room);
    broadcastRoom(room);
  }
}, GAME_CONFIG.tickMs);

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";

server.listen(port, host, () => {
  console.log(`OCCUPII listening on http://${host}:${port}`);
});
