import crypto from "node:crypto";

export const GAME_CONFIG = Object.freeze({
  width: 42,
  height: 28,
  matchDurationMs: 180000,
  matchDurationOptionsMs: [60000, 120000, 180000, 300000],
  tickMs: 140,
  feedLimit: 12,
  boosterSpawnMinMs: 5500,
  boosterSpawnMaxMs: 9500,
  maxBoosters: 3,
  maxExtraTimeMs: 30000,
  palette: [
    { name: "Blue", fill: "#2f7bff", accent: "#0b4cff" },
    { name: "Pink", fill: "#ff2fb2", accent: "#ff0a86" },
    { name: "Orange", fill: "#ff8b1f", accent: "#ff5a00" },
    { name: "Green", fill: "#31f06f", accent: "#0fd95a" },
  ],
  boosters: {
    dash: {
      label: "Dash",
      fill: "#f59e0b",
      accent: "#d97706",
      durationTicks: 18,
    },
    burst: {
      label: "Burst",
      fill: "#14b8a6",
      accent: "#0f766e",
      radius: 1,
    },
    chrono: {
      label: "+Time",
      fill: "#ef4444",
      accent: "#b91c1c",
      bonusMs: 7000,
    },
  },
});

const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DIRECTIONS = Object.freeze({
  up: { name: "up", dx: 0, dy: -1 },
  right: { name: "right", dx: 1, dy: 0 },
  down: { name: "down", dx: 0, dy: 1 },
  left: { name: "left", dx: -1, dy: 0 },
});
const DIRECTION_NAMES = Object.keys(DIRECTIONS);
const BOT_NAME_BANK = Object.freeze({
  easy: ["Pebble", "Drift", "Moss", "Quill", "Pico"],
  medium: ["Nova", "Flint", "Glyph", "Arrow", "Scout"],
  hard: ["Atlas", "Cipher", "Vector", "Nash", "Lattice"],
});
const BOOSTER_NAMES = Object.keys(GAME_CONFIG.boosters);

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function randomBetween(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function normalizeMatchDurationMs(value) {
  const requested = Number(value);
  return GAME_CONFIG.matchDurationOptionsMs.includes(requested)
    ? requested
    : GAME_CONFIG.matchDurationMs;
}

function cellIndex(x, y) {
  return y * GAME_CONFIG.width + x;
}

function inBounds(x, y) {
  return (
    x >= 0 &&
    x < GAME_CONFIG.width &&
    y >= 0 &&
    y < GAME_CONFIG.height
  );
}

function sanitizeName(value, fallback = "Player") {
  const normalized = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 18);
  return normalized || fallback;
}

function randomId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function emitRoomEvent(room, type, payload = {}) {
  room.lastEvent = {
    id: randomId("event"),
    type,
    createdAt: Date.now(),
    ...payload,
  };
}

function territoryCounts(grid) {
  const counts = new Array(GAME_CONFIG.palette.length + 1).fill(0);
  if (!grid) {
    return counts;
  }
  for (const slot of grid) {
    counts[slot] += 1;
  }
  return counts;
}

function serializeGrid(grid) {
  if (!grid) {
    return "";
  }
  let serialized = "";
  for (const slot of grid) {
    serialized += String(slot);
  }
  return serialized;
}

function sortPlayersForScoreboard(players) {
  return [...players].sort((left, right) => {
    if (right.percentage !== left.percentage) {
      return right.percentage - left.percentage;
    }
    if (right.territory !== left.territory) {
      return right.territory - left.territory;
    }
    return left.slot - right.slot;
  });
}

function assignPresentation(room) {
  room.players.forEach((player, index) => {
    const paletteEntry = GAME_CONFIG.palette[index];
    player.slot = index + 1;
    player.color = paletteEntry.fill;
    player.accent = paletteEntry.accent;
  });
}

function roomHumans(room) {
  return room.players.filter((player) => !player.isBot);
}

function connectedHumans(room) {
  return room.players.filter((player) => !player.isBot && player.connected);
}

function canStartMatch(room) {
  if (room.status === "running") {
    return false;
  }

  if (room.mode === "single") {
    return room.players.length >= 2;
  }

  return connectedHumans(room).length >= 2;
}

function chooseSpawnPoints(count) {
  const margin = 2;
  const farX = GAME_CONFIG.width - 3;
  const farY = GAME_CONFIG.height - 3;
  const centerX = Math.floor(GAME_CONFIG.width / 2);

  if (count === 2) {
    return [
      { x: margin, y: margin },
      { x: farX, y: farY },
    ];
  }

  if (count === 3) {
    return [
      { x: margin, y: margin },
      { x: farX, y: margin },
      { x: centerX, y: farY },
    ];
  }

  return [
    { x: margin, y: margin },
    { x: farX, y: margin },
    { x: farX, y: farY },
    { x: margin, y: farY },
  ];
}

function initialDirection(position) {
  const centerX = Math.floor(GAME_CONFIG.width / 2);
  const centerY = Math.floor(GAME_CONFIG.height / 2);
  const deltaX = centerX - position.x;
  const deltaY = centerY - position.y;

  if (Math.abs(deltaX) >= Math.abs(deltaY)) {
    return deltaX >= 0 ? "right" : "left";
  }
  return deltaY >= 0 ? "down" : "up";
}

function claimStartingZone(grid, slot, position) {
  for (let y = position.y - 1; y <= position.y + 1; y += 1) {
    for (let x = position.x - 1; x <= position.x + 1; x += 1) {
      if (inBounds(x, y)) {
        grid[cellIndex(x, y)] = slot;
      }
    }
  }
}

function scheduleNextBoosterSpawn(room) {
  room.nextBoosterSpawnAt =
    Date.now() +
    randomBetween(GAME_CONFIG.boosterSpawnMinMs, GAME_CONFIG.boosterSpawnMaxMs);
}

function boosterByType(type) {
  return GAME_CONFIG.boosters[type];
}

function serializeActiveEffects(player) {
  const effects = [];

  if (player.dashTicks > 0) {
    effects.push({
      type: "dash",
      label: "Dash",
      remainingMs: player.dashTicks * GAME_CONFIG.tickMs,
    });
  }

  return effects;
}

function boosterCandidates(room) {
  const occupiedPlayers = new Set(
    room.players
      .filter((player) => player.position)
      .map((player) => `${player.position.x}:${player.position.y}`),
  );
  const occupiedBoosters = new Set(
    room.boosters.map((booster) => `${booster.x}:${booster.y}`),
  );
  const candidates = [];

  for (let y = 1; y < GAME_CONFIG.height - 1; y += 1) {
    for (let x = 1; x < GAME_CONFIG.width - 1; x += 1) {
      const key = `${x}:${y}`;
      if (occupiedPlayers.has(key) || occupiedBoosters.has(key)) {
        continue;
      }
      candidates.push({ x, y });
    }
  }

  return candidates;
}

function spawnBooster(room) {
  if (room.status !== "running" || !room.grid) {
    return false;
  }

  if (
    room.boosters.length >= GAME_CONFIG.maxBoosters ||
    room.remainingMs < 12000
  ) {
    scheduleNextBoosterSpawn(room);
    return false;
  }

  const candidates = boosterCandidates(room);
  if (candidates.length === 0) {
    scheduleNextBoosterSpawn(room);
    return false;
  }

  const position = candidates[Math.floor(Math.random() * candidates.length)];
  const type = BOOSTER_NAMES[Math.floor(Math.random() * BOOSTER_NAMES.length)];
  const definition = boosterByType(type);
  const booster = {
    id: randomId("booster"),
    type,
    x: position.x,
    y: position.y,
    fill: definition.fill,
    accent: definition.accent,
    label: definition.label,
  };

  room.boosters.push(booster);
  scheduleNextBoosterSpawn(room);
  pushFeed(room, `${definition.label} spawned.`);
  emitRoomEvent(room, "booster_spawn", {
    boosterId: booster.id,
    boosterType: booster.type,
  });
  return true;
}

function claimBurstZone(room, player, radius) {
  let claimed = 0;

  for (let y = player.position.y - radius; y <= player.position.y + radius; y += 1) {
    for (let x = player.position.x - radius; x <= player.position.x + radius; x += 1) {
      if (!inBounds(x, y)) {
        continue;
      }

      const index = cellIndex(x, y);
      if (room.grid[index] !== player.slot) {
        room.grid[index] = player.slot;
        claimed += 1;
      }
    }
  }

  const captured = floodCapture(room.grid, player.slot);
  return claimed + captured.captured;
}

function collectBooster(room, player) {
  const boosterIndex = room.boosters.findIndex(
    (booster) =>
      booster.x === player.position.x &&
      booster.y === player.position.y,
  );

  if (boosterIndex === -1) {
    return;
  }

  const booster = room.boosters[boosterIndex];
  room.boosters.splice(boosterIndex, 1);

  if (booster.type === "dash") {
    const durationTicks = GAME_CONFIG.boosters.dash.durationTicks;
    player.dashTicks = Math.max(player.dashTicks, durationTicks);
    pushFeed(room, `${player.name} picked up Dash.`);
  } else if (booster.type === "burst") {
    const claimed = claimBurstZone(
      room,
      player,
      GAME_CONFIG.boosters.burst.radius,
    );
    pushFeed(room, `${player.name} burst for ${claimed} cells.`);
  } else if (booster.type === "chrono") {
    const previousEndsAt = room.endsAt;
    room.endsAt = Math.min(
      room.maxEndsAt,
      room.endsAt + GAME_CONFIG.boosters.chrono.bonusMs,
    );
    const extraMs = Math.max(0, room.endsAt - previousEndsAt);
    room.remainingMs = Math.max(0, room.endsAt - Date.now());
    if (extraMs > 0) {
      pushFeed(room, `${player.name} added ${Math.round(extraMs / 1000)}s.`);
    } else {
      pushFeed(room, `${player.name} hit the time cap.`);
    }
  }

  emitRoomEvent(room, "booster_collect", {
    playerId: player.id,
    boosterId: booster.id,
    boosterType: booster.type,
  });
}

function floodCapture(grid, slot) {
  const size = GAME_CONFIG.width * GAME_CONFIG.height;
  const visited = new Uint8Array(size);
  const queue = [];

  const enqueue = (x, y) => {
    const index = cellIndex(x, y);
    if (visited[index] || grid[index] === slot) {
      return;
    }
    visited[index] = 1;
    queue.push(index);
  };

  for (let x = 0; x < GAME_CONFIG.width; x += 1) {
    enqueue(x, 0);
    enqueue(x, GAME_CONFIG.height - 1);
  }

  for (let y = 0; y < GAME_CONFIG.height; y += 1) {
    enqueue(0, y);
    enqueue(GAME_CONFIG.width - 1, y);
  }

  while (queue.length > 0) {
    const index = queue.shift();
    const x = index % GAME_CONFIG.width;
    const y = Math.floor(index / GAME_CONFIG.width);

    for (const direction of Object.values(DIRECTIONS)) {
      const nextX = x + direction.dx;
      const nextY = y + direction.dy;
      if (!inBounds(nextX, nextY)) {
        continue;
      }

      const nextIndex = cellIndex(nextX, nextY);
      if (visited[nextIndex] || grid[nextIndex] === slot) {
        continue;
      }

      visited[nextIndex] = 1;
      queue.push(nextIndex);
    }
  }

  let captured = 0;
  let stolen = 0;
  for (let index = 0; index < size; index += 1) {
    if (grid[index] !== slot && visited[index] === 0) {
      if (grid[index] !== 0) {
        stolen += 1;
      }
      grid[index] = slot;
      captured += 1;
    }
  }

  return { captured, stolen };
}

function countMobility(grid, slot, position) {
  let score = 0;
  for (const direction of Object.values(DIRECTIONS)) {
    const nextX = position.x + direction.dx;
    const nextY = position.y + direction.dy;
    if (!inBounds(nextX, nextY)) {
      continue;
    }
    const nextSlot = grid[cellIndex(nextX, nextY)];
    score += nextSlot === slot ? 1 : 2;
  }
  return score;
}

function cloneSimState(room, bot, rival) {
  return {
    grid: room.grid ? new Uint8Array(room.grid) : new Uint8Array(0),
    bot: bot
      ? { slot: bot.slot, x: bot.position.x, y: bot.position.y }
      : null,
    rival: rival && rival.position
      ? { slot: rival.slot, x: rival.position.x, y: rival.position.y }
      : null,
  };
}

function cloneNestedState(state) {
  return {
    grid: new Uint8Array(state.grid),
    bot: state.bot ? { ...state.bot } : null,
    rival: state.rival ? { ...state.rival } : null,
  };
}

function simulateMove(state, token, directionName) {
  if (!token) {
    return false;
  }

  const direction = DIRECTIONS[directionName];
  const nextX = token.x + direction.dx;
  const nextY = token.y + direction.dy;

  if (!inBounds(nextX, nextY)) {
    return false;
  }

  token.x = nextX;
  token.y = nextY;
  state.grid[cellIndex(nextX, nextY)] = token.slot;
  floodCapture(state.grid, token.slot);
  return true;
}

function evaluateState(state) {
  const counts = territoryCounts(state.grid);
  const botArea = counts[state.bot.slot];
  const rivalArea = state.rival ? counts[state.rival.slot] : 0;
  const mobility = countMobility(state.grid, state.bot.slot, state.bot);
  const centerDistance =
    Math.abs(state.bot.x - Math.floor(GAME_CONFIG.width / 2)) +
    Math.abs(state.bot.y - Math.floor(GAME_CONFIG.height / 2));
  return botArea * 4 - rivalArea * 3 + mobility * 2 - centerDistance * 0.15;
}

function strongestRival(room, bot) {
  const rivals = room.players.filter(
    (player) =>
      player.slot !== bot.slot &&
      player.position &&
      (player.connected || player.isBot),
  );

  if (rivals.length === 0) {
    return null;
  }

  return rivals.sort((left, right) => {
    if (right.territory !== left.territory) {
      return right.territory - left.territory;
    }
    const leftDistance =
      Math.abs(left.position.x - bot.position.x) +
      Math.abs(left.position.y - bot.position.y);
    const rightDistance =
      Math.abs(right.position.x - bot.position.x) +
      Math.abs(right.position.y - bot.position.y);
    return leftDistance - rightDistance;
  })[0];
}

function validDirectionsForPosition(position) {
  return DIRECTION_NAMES.filter((name) => {
    const direction = DIRECTIONS[name];
    return inBounds(position.x + direction.dx, position.y + direction.dy);
  });
}

function directionHeuristic(room, bot, directionName) {
  const scratch = cloneSimState(room, bot, strongestRival(room, bot));
  const previousCounts = territoryCounts(room.grid);
  const moved = simulateMove(scratch, scratch.bot, directionName);
  if (!moved) {
    return Number.NEGATIVE_INFINITY;
  }
  const nextCounts = territoryCounts(scratch.grid);
  const territoryGain = nextCounts[bot.slot] - previousCounts[bot.slot];
  const mobility = countMobility(scratch.grid, bot.slot, scratch.bot);
  const centerDistance =
    Math.abs(scratch.bot.x - Math.floor(GAME_CONFIG.width / 2)) +
    Math.abs(scratch.bot.y - Math.floor(GAME_CONFIG.height / 2));
  return territoryGain * 8 + mobility * 2 - centerDistance * 0.2;
}

function minimaxDirection(room, bot) {
  const rival = strongestRival(room, bot);
  const options = validDirectionsForPosition(bot.position);

  if (options.length === 0) {
    return bot.direction;
  }

  if (!rival) {
    return options
      .map((directionName) => ({
        directionName,
        score: directionHeuristic(room, bot, directionName),
      }))
      .sort((left, right) => right.score - left.score)[0].directionName;
  }

  let bestDirection = options[0];
  let bestScore = Number.NEGATIVE_INFINITY;

  // A shallow minimax pass keeps hard bots intentional without overcomplicating the prototype.
  for (const directionName of options) {
    const afterBotMove = cloneSimState(room, bot, rival);
    const moved = simulateMove(afterBotMove, afterBotMove.bot, directionName);
    if (!moved) {
      continue;
    }

    const rivalOptions = validDirectionsForPosition(afterBotMove.rival);
    let worstReply = Number.POSITIVE_INFINITY;

    if (rivalOptions.length === 0) {
      worstReply = evaluateState(afterBotMove);
    } else {
      for (const rivalDirection of rivalOptions) {
        const afterReply = cloneNestedState(afterBotMove);
        simulateMove(afterReply, afterReply.rival, rivalDirection);
        const score = evaluateState(afterReply);
        worstReply = Math.min(worstReply, score);
      }
    }

    if (worstReply > bestScore) {
      bestScore = worstReply;
      bestDirection = directionName;
    }
  }

  return bestDirection;
}

function chooseBotDirection(room, bot) {
  const options = validDirectionsForPosition(bot.position);

  if (options.length === 0) {
    return bot.direction;
  }

  if (bot.difficulty === "easy") {
    if (Math.random() < 0.6 && options.includes(bot.direction)) {
      return bot.direction;
    }
    return options[Math.floor(Math.random() * options.length)];
  }

  if (bot.difficulty === "medium") {
    return options
      .map((directionName) => ({
        directionName,
        score: directionHeuristic(room, bot, directionName),
      }))
      .sort((left, right) => right.score - left.score)[0].directionName;
  }

  return minimaxDirection(room, bot);
}

function applyMove(room, player) {
  if (!player.position) {
    return;
  }

  const stepCount = 1 + (player.dashTicks > 0 ? 1 : 0);

  for (let step = 0; step < stepCount; step += 1) {
    const preferred = DIRECTIONS[player.nextDirection] || DIRECTIONS[player.direction];
    const current = DIRECTIONS[player.direction];

    let chosen = preferred;
    let nextX = player.position.x + chosen.dx;
    let nextY = player.position.y + chosen.dy;

    if (!inBounds(nextX, nextY)) {
      chosen = current;
      nextX = player.position.x + chosen.dx;
      nextY = player.position.y + chosen.dy;

      if (!inBounds(nextX, nextY)) {
        break;
      }
    }

    player.direction = chosen.name;
    player.nextDirection = chosen.name;
    player.position = { x: nextX, y: nextY };

    const index = cellIndex(nextX, nextY);
    const previousOwner = room.grid[index];
    room.grid[index] = player.slot;

    collectBooster(room, player);

    const capture = floodCapture(room.grid, player.slot);
    const now = Date.now();

    if (
      capture.captured >= 6 &&
      now - player.lastCaptureNoticeAt > 1200
    ) {
      pushFeed(room, `${player.name} sealed ${capture.captured} cells.`);
      player.lastCaptureNoticeAt = now;
    } else if (
      previousOwner !== 0 &&
      previousOwner !== player.slot &&
      now - player.lastCaptureNoticeAt > 1200
    ) {
      const victim = room.players.find((candidate) => candidate.slot === previousOwner);
      if (victim) {
        pushFeed(room, `${player.name} stole ground from ${victim.name}.`);
        player.lastCaptureNoticeAt = now;
      }
    }
  }

  if (player.dashTicks > 0) {
    player.dashTicks -= 1;
  }
}

function refreshTerritory(room) {
  const counts = territoryCounts(room.grid);
  const totalCells = GAME_CONFIG.width * GAME_CONFIG.height;
  room.players.forEach((player) => {
    player.territory = counts[player.slot];
    player.percentage = totalCells > 0 ? (player.territory / totalCells) * 100 : 0;
  });
}

function removeDisconnectedPlayers(room) {
  room.players = room.players.filter(
    (player) => (player.isBot && !player.standInBot) || player.connected,
  );
  assignPresentation(room);
  refreshTerritory(room);
}

function updateHost(room) {
  const firstHuman = room.players.find((player) => !player.isBot && player.connected);
  room.hostId = firstHuman ? firstHuman.id : null;
}

export function createRoom(options) {
  const mode = options.mode === "multi" ? "multi" : "single";
  const botCount = clamp(Number(options.botCount ?? 1), 1, 3);
  const matchDurationMs = normalizeMatchDurationMs(options.matchDurationMs);
  const maxPlayers =
    mode === "multi"
      ? clamp(Number(options.maxPlayers ?? 2), 2, 4)
      : clamp(botCount + 1, 2, 4);

  return {
    code: options.code ?? generateRoomCode(),
    mode,
    maxPlayers,
    botCount,
    matchDurationMs,
    botDifficulty: normalizeDifficulty(options.botDifficulty),
    status: "lobby",
    matchNumber: 0,
    remainingMs: matchDurationMs,
    hostId: null,
    players: [],
    feed: [],
    grid: null,
    boosters: [],
    nextBoosterSpawnAt: 0,
    maxEndsAt: 0,
    winnerId: null,
    lastEvent: null,
  };
}

export function generateRoomCode(existingCodes = new Set()) {
  let roomCode = "";
  do {
    roomCode = Array.from({ length: 4 }, () => {
      const index = Math.floor(Math.random() * ROOM_CODE_CHARS.length);
      return ROOM_CODE_CHARS[index];
    }).join("");
  } while (existingCodes.has(roomCode));
  return roomCode;
}

export function normalizeDifficulty(value) {
  if (value === "easy" || value === "medium" || value === "hard") {
    return value;
  }
  return "medium";
}

export function addHumanPlayer(room, playerId, name) {
  const humanCount = connectedHumans(room).length;
  if (room.mode === "multi" && humanCount >= room.maxPlayers) {
    return null;
  }

  const player = {
    id: playerId,
    name: sanitizeName(name),
    isBot: false,
    standInBot: false,
    difficulty: null,
    connected: true,
    slot: 0,
    color: GAME_CONFIG.palette[0].fill,
    accent: GAME_CONFIG.palette[0].accent,
    direction: "right",
    nextDirection: "right",
    territory: 0,
    percentage: 0,
    position: null,
    lastCaptureNoticeAt: 0,
    dashTicks: 0,
  };

  room.players.push(player);
  assignPresentation(room);
  updateHost(room);
  pushFeed(room, `${player.name} joined room ${room.code}.`);
  return player;
}

export function addBots(room) {
  const desiredBotCount = clamp(room.botCount, 1, 3);
  const currentBots = room.players.filter((player) => player.isBot).length;

  for (let index = currentBots; index < desiredBotCount; index += 1) {
    const names = BOT_NAME_BANK[room.botDifficulty];
    const bot = {
      id: randomId("bot"),
      name: names[index % names.length],
      isBot: true,
      standInBot: false,
      difficulty: room.botDifficulty,
      connected: true,
      slot: 0,
      color: GAME_CONFIG.palette[0].fill,
      accent: GAME_CONFIG.palette[0].accent,
      direction: "right",
      nextDirection: "right",
      territory: 0,
      percentage: 0,
      position: null,
      lastCaptureNoticeAt: 0,
      dashTicks: 0,
    };

    room.players.push(bot);
  }

  assignPresentation(room);
}

export function removeHumanPlayer(room, playerId) {
  const player = room.players.find((candidate) => candidate.id === playerId);
  if (!player) {
    return { removed: false, destroyRoom: roomHumans(room).length === 0 };
  }

  if (room.status === "running" && room.mode === "multi" && connectedHumans(room).length > 1) {
    player.connected = false;
    player.isBot = true;
    player.standInBot = true;
    player.difficulty = "medium";
    player.name = `${player.name} Bot`;
    updateHost(room);
    pushFeed(room, `${player.name} is holding position after a disconnect.`);
    return { removed: false, destroyRoom: false };
  }

  room.players = room.players.filter((candidate) => candidate.id !== playerId);
  assignPresentation(room);
  updateHost(room);
  pushFeed(room, `${player.name} left the room.`);

  return {
    removed: true,
    destroyRoom: roomHumans(room).length === 0,
  };
}

export function startMatch(room) {
  if (!canStartMatch(room)) {
    return false;
  }

  if (room.mode === "single") {
    addBots(room);
  }

  assignPresentation(room);

  room.grid = new Uint8Array(GAME_CONFIG.width * GAME_CONFIG.height);
  room.status = "running";
  room.matchNumber += 1;
  room.remainingMs = room.matchDurationMs;
  room.endsAt = Date.now() + room.matchDurationMs;
  room.maxEndsAt = room.endsAt + GAME_CONFIG.maxExtraTimeMs;
  room.winnerId = null;
  room.boosters = [];
  scheduleNextBoosterSpawn(room);

  const spawns = chooseSpawnPoints(room.players.length);
  room.players.forEach((player, index) => {
    const spawn = spawns[index];
    const direction = initialDirection(spawn);
    player.direction = direction;
    player.nextDirection = direction;
    player.position = { x: spawn.x, y: spawn.y };
    player.territory = 0;
    player.percentage = 0;
    player.lastCaptureNoticeAt = 0;
    player.dashTicks = 0;
    claimStartingZone(room.grid, player.slot, spawn);
  });

  refreshTerritory(room);
  pushFeed(room, `Match ${room.matchNumber} started.`);
  emitRoomEvent(room, "match_start", {
    matchNumber: room.matchNumber,
  });
  return true;
}

export function endMatch(room, reason = null) {
  if (room.status !== "running") {
    return;
  }

  room.remainingMs = 0;
  room.status = "ended";
  refreshTerritory(room);

  const ranking = sortPlayersForScoreboard(room.players);
  room.winnerId = ranking[0]?.id ?? null;

  if (reason) {
    pushFeed(room, reason);
  }

  if (ranking[0]) {
    pushFeed(
      room,
      `${ranking[0].name} wins with ${ranking[0].percentage.toFixed(1)}%.`,
    );
  }

  emitRoomEvent(room, "match_end", {
    winnerId: room.winnerId,
  });

  removeDisconnectedPlayers(room);
  updateHost(room);
}

export function setPlayerDirection(room, playerId, directionName) {
  const player = room.players.find(
    (candidate) => candidate.id === playerId && !candidate.isBot,
  );
  if (!player || !DIRECTIONS[directionName]) {
    return false;
  }

  player.nextDirection = directionName;
  return true;
}

export function tickRoom(room) {
  if (room.status !== "running" || !room.grid) {
    return;
  }

  const now = Date.now();
  room.remainingMs = Math.max(0, room.endsAt - now);

  if (now >= room.nextBoosterSpawnAt) {
    spawnBooster(room);
  }

  for (const player of room.players) {
    if (player.isBot && player.position) {
      player.nextDirection = chooseBotDirection(room, player);
    }
  }

  const moveOrder = [...room.players].sort((left, right) => left.slot - right.slot);
  for (const player of moveOrder) {
    applyMove(room, player);
  }

  refreshTerritory(room);

  if (room.remainingMs === 0) {
    endMatch(room, "Time expired.");
  }
}

export function serializeRoom(room, viewerId) {
  const orderedPlayers =
    room.status === "running" || room.status === "ended"
      ? sortPlayersForScoreboard(room.players)
      : [...room.players].sort((left, right) => left.slot - right.slot);

  return {
    code: room.code,
    mode: room.mode,
    status: room.status,
    maxPlayers: room.maxPlayers,
    hostId: room.hostId,
    viewerId,
    matchNumber: room.matchNumber,
    remainingMs: room.remainingMs,
    matchDurationMs: room.matchDurationMs,
    canStart: canStartMatch(room),
    winnerId: room.winnerId,
    lastEvent: room.lastEvent,
    dimensions: {
      width: GAME_CONFIG.width,
      height: GAME_CONFIG.height,
    },
    grid: serializeGrid(room.grid),
    boosters: room.boosters.map((booster) => ({
      id: booster.id,
      type: booster.type,
      x: booster.x,
      y: booster.y,
      fill: booster.fill,
      accent: booster.accent,
      label: booster.label,
    })),
    feed: [...room.feed].reverse(),
    players: orderedPlayers.map((player) => ({
      id: player.id,
      name: player.name,
      slot: player.slot,
      color: player.color,
      accent: player.accent,
      isBot: player.isBot,
      difficulty: player.difficulty,
      connected: player.connected,
      territory: player.territory,
      percentage: Number(player.percentage.toFixed(1)),
      position: player.position,
      effects: serializeActiveEffects(player),
    })),
  };
}

export function pushFeed(room, message) {
  room.feed.push({
    id: randomId("feed"),
    message,
    createdAt: Date.now(),
  });

  if (room.feed.length > GAME_CONFIG.feedLimit) {
    room.feed = room.feed.slice(-GAME_CONFIG.feedLimit);
  }
}
