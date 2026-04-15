const DEFAULT_CONFIG = {
  width: 42,
  height: 28,
  matchDurationMs: 180000,
  matchDurationOptionsMs: [60000, 120000, 180000, 300000],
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
    },
    burst: {
      label: "Burst",
      fill: "#14b8a6",
      accent: "#0f766e",
    },
    chrono: {
      label: "+Time",
      fill: "#ef4444",
      accent: "#b91c1c",
    },
  },
};

const KEY_TO_DIRECTION = {
  ArrowUp: "up",
  ArrowRight: "right",
  ArrowDown: "down",
  ArrowLeft: "left",
  w: "up",
  d: "right",
  s: "down",
  a: "left",
};

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

const state = {
  socket: null,
  clientId: null,
  config: DEFAULT_CONFIG,
  room: null,
  mode: "single",
  notice: "connecting...",
  menuOpen: false,
  theme: localStorage.getItem("occupii-theme") === "dark" ? "dark" : "light",
  soundEnabled: localStorage.getItem("occupii-sound") !== "off",
  runtime: {
    deploymentTarget: "local",
    websocketUrl: "",
    vercelRealtimeReady: false,
  },
  realtimeAvailable: false,
  lastEventId: null,
};

const audioState = {
  context: null,
};

const elements = {
  arenaCanvas: document.getElementById("arenaCanvas"),
  arenaFrame: document.getElementById("arenaFrame"),
  boosterDock: document.getElementById("boosterDock"),
  copyCodeButton: document.getElementById("copyCodeButton"),
  leaderboard: document.getElementById("leaderboard"),
  infoGrid: document.getElementById("infoGrid"),
  feedList: document.getElementById("feedList"),
  playerCountText: document.getElementById("playerCountText"),
  roomCodeText: document.getElementById("roomCodeText"),
  modeText: document.getElementById("modeText"),
  statusText: document.getElementById("statusText"),
  matchText: document.getElementById("matchText"),
  statusCopy: document.getElementById("statusCopy"),
  heroStatus: document.getElementById("heroStatus"),
  timerText: document.getElementById("timerText"),
  viewRoomText: document.getElementById("viewRoomText"),
  connectionBadge: document.getElementById("connectionBadge"),
  themeButton: document.getElementById("themeButton"),
  soundButton: document.getElementById("soundButton"),
  entryCard: document.getElementById("entryCard"),
  stateCard: document.getElementById("stateCard"),
  entryNotice: document.getElementById("entryNotice"),
  stateKicker: document.getElementById("stateKicker"),
  stateTitle: document.getElementById("stateTitle"),
  stateBody: document.getElementById("stateBody"),
  statePrimaryButton: document.getElementById("statePrimaryButton"),
  stateSecondaryButton: document.getElementById("stateSecondaryButton"),
  nameInput: document.getElementById("nameInput"),
  difficultySelect: document.getElementById("difficultySelect"),
  botCountSelect: document.getElementById("botCountSelect"),
  singleDurationSelect: document.getElementById("singleDurationSelect"),
  startSingleButton: document.getElementById("startSingleButton"),
  roomSizeSelect: document.getElementById("roomSizeSelect"),
  roomCodeInput: document.getElementById("roomCodeInput"),
  multiDurationSelect: document.getElementById("multiDurationSelect"),
  createRoomButton: document.getElementById("createRoomButton"),
  joinRoomButton: document.getElementById("joinRoomButton"),
  startButton: document.getElementById("startButton"),
  leaveButton: document.getElementById("leaveButton"),
  mobileMenuButton: document.getElementById("mobileMenuButton"),
  singleOptions: document.getElementById("singleOptions"),
  multiOptions: document.getElementById("multiOptions"),
  modeButtons: Array.from(document.querySelectorAll("[data-mode]")),
};

const context = elements.arenaCanvas.getContext("2d");
let touchStart = null;

elements.nameInput.value = localStorage.getItem("occupii-name") ?? "Player";

function applyTheme() {
  document.body.dataset.theme = state.theme;
}

function cssVar(name, fallback) {
  const value = getComputedStyle(document.body).getPropertyValue(name).trim();
  return value || fallback;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isSocketReady() {
  return state.socket && state.socket.readyState === WebSocket.OPEN;
}

function rememberName() {
  const value = elements.nameInput.value.trim();
  localStorage.setItem("occupii-name", value || "Player");
  return value || "Player";
}

function formatTime(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function formatCompactTime(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function durationLabel(ms) {
  const minutes = Math.round(Number(ms) / 60000);
  return `${minutes} min`;
}

function roomStatusLabel(room) {
  if (!room) {
    return "Offline";
  }
  if (room.status === "running") {
    return "Live";
  }
  if (room.status === "ended") {
    return "Ended";
  }
  return "Lobby";
}

function roomModeLabel(room) {
  if (!room) {
    return "-";
  }
  return room.mode === "multi" ? "Room" : "Solo";
}

function getYou(room) {
  return room?.players.find((player) => player.id === state.clientId) ?? null;
}

async function loadRuntimeConfig() {
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (response.ok) {
      const payload = await response.json();
      state.runtime = {
        deploymentTarget: payload.deploymentTarget ?? "local",
        websocketUrl: String(payload.websocketUrl ?? "").trim(),
        vercelRealtimeReady: Boolean(payload.vercelRealtimeReady),
      };
    }
  } catch {
    state.runtime = {
      deploymentTarget: "local",
      websocketUrl: "",
      vercelRealtimeReady: false,
    };
  }

  if (!state.runtime.websocketUrl && LOCAL_HOSTS.has(window.location.hostname)) {
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    state.runtime.websocketUrl = `${protocol}://${window.location.host}/ws`;
  }

  state.realtimeAvailable = Boolean(state.runtime.websocketUrl);

  if (!state.realtimeAvailable) {
    state.notice = "frontend is live. add OCCUPII_WS_URL for realtime.";
  }
}

function ensureAudioContext() {
  if (!state.soundEnabled) {
    return null;
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    return null;
  }

  if (!audioState.context) {
    audioState.context = new AudioContextClass();
  }

  if (audioState.context.state === "suspended") {
    audioState.context.resume().catch(() => {});
  }

  return audioState.context;
}

function pulseTone({
  frequency,
  duration,
  type = "sine",
  gain = 0.04,
  delay = 0,
}) {
  const audioContext = ensureAudioContext();
  if (!audioContext) {
    return;
  }

  const startAt = audioContext.currentTime + delay;
  const endAt = startAt + duration;
  const oscillator = audioContext.createOscillator();
  const amplifier = audioContext.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startAt);
  amplifier.gain.setValueAtTime(0.0001, startAt);
  amplifier.gain.exponentialRampToValueAtTime(gain, startAt + 0.02);
  amplifier.gain.exponentialRampToValueAtTime(0.0001, endAt);

  oscillator.connect(amplifier);
  amplifier.connect(audioContext.destination);
  oscillator.start(startAt);
  oscillator.stop(endAt + 0.02);
}

function playCue(kind) {
  if (!state.soundEnabled) {
    return;
  }

  if (kind === "spawn") {
    pulseTone({ frequency: 620, duration: 0.09, type: "triangle", gain: 0.03 });
    pulseTone({ frequency: 760, duration: 0.08, type: "triangle", gain: 0.02, delay: 0.05 });
    return;
  }

  if (kind === "collect") {
    pulseTone({ frequency: 780, duration: 0.08, type: "sine", gain: 0.035 });
    pulseTone({ frequency: 1040, duration: 0.12, type: "sine", gain: 0.03, delay: 0.05 });
    return;
  }

  if (kind === "start") {
    pulseTone({ frequency: 420, duration: 0.1, type: "triangle", gain: 0.025 });
    pulseTone({ frequency: 560, duration: 0.1, type: "triangle", gain: 0.025, delay: 0.06 });
    return;
  }

  if (kind === "end") {
    pulseTone({ frequency: 660, duration: 0.14, type: "sine", gain: 0.04 });
    pulseTone({ frequency: 880, duration: 0.18, type: "sine", gain: 0.04, delay: 0.08 });
    pulseTone({ frequency: 1180, duration: 0.2, type: "sine", gain: 0.03, delay: 0.16 });
  }
}

function syncEventSound(previousRoom, nextRoom) {
  if (!nextRoom?.lastEvent) {
    state.lastEventId = null;
    return;
  }

  if (nextRoom.lastEvent.id === state.lastEventId) {
    return;
  }

  state.lastEventId = nextRoom.lastEvent.id;

  if (!previousRoom) {
    return;
  }

  if (nextRoom.lastEvent.type === "booster_spawn") {
    playCue("spawn");
    return;
  }

  if (nextRoom.lastEvent.type === "booster_collect") {
    playCue("collect");
    return;
  }

  if (nextRoom.lastEvent.type === "match_start") {
    playCue("start");
    return;
  }

  if (nextRoom.lastEvent.type === "match_end") {
    playCue("end");
  }
}

function handleRoomState(nextRoom) {
  const previousRoom = state.room;
  state.room = nextRoom;

  if (!nextRoom) {
    state.menuOpen = false;
    state.lastEventId = null;
    document.body.classList.remove("menu-open");
  } else {
    syncEventSound(previousRoom, nextRoom);
  }

  render();
}

function connect() {
  if (!state.realtimeAvailable) {
    render();
    return;
  }

  const socket = new WebSocket(state.runtime.websocketUrl);
  state.socket = socket;

  socket.addEventListener("open", () => {
    state.notice = state.runtime.deploymentTarget === "vercel"
      ? "connected to realtime backend"
      : "connected";
    render();
  });

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);

    if (message.type === "hello") {
      state.clientId = message.clientId;
      state.config = message.config ?? DEFAULT_CONFIG;
      render();
      return;
    }

    if (message.type === "room_state") {
      handleRoomState(message.room);
      return;
    }

    if (message.type === "notice") {
      state.notice = message.message;
      render();
    }
  });

  socket.addEventListener("close", () => {
    state.room = null;
    state.lastEventId = null;
    state.notice = state.realtimeAvailable
      ? "realtime disconnected. refresh to reconnect."
      : state.notice;
    render();
  });
}

function sendMessage(type, payload = {}) {
  if (!isSocketReady()) {
    state.notice = state.realtimeAvailable
      ? "server is not ready."
      : "no realtime backend configured.";
    render();
    return;
  }

  ensureAudioContext();
  state.socket.send(JSON.stringify({ type, ...payload }));
}

function copyRoomCode() {
  if (!state.room?.code) {
    return;
  }

  if (!navigator.clipboard?.writeText) {
    state.notice = "copy unavailable";
    render();
    return;
  }

  navigator.clipboard.writeText(state.room.code).then(
    () => {
      state.notice = `copied ${state.room.code}`;
      render();
    },
    () => {
      state.notice = "copy unavailable";
      render();
    },
  );
}

function requestCreateSingle() {
  sendMessage("create_room", {
    mode: "single",
    name: rememberName(),
    botCount: Number(elements.botCountSelect.value),
    botDifficulty: elements.difficultySelect.value,
    matchDurationMs: Number(elements.singleDurationSelect.value),
  });
}

function requestCreateMulti() {
  sendMessage("create_room", {
    mode: "multi",
    name: rememberName(),
    maxPlayers: Number(elements.roomSizeSelect.value),
    matchDurationMs: Number(elements.multiDurationSelect.value),
  });
}

function requestJoinRoom() {
  sendMessage("join_room", {
    name: rememberName(),
    code: elements.roomCodeInput.value.trim().toUpperCase(),
  });
}

function requestStartMatch() {
  sendMessage("start_match");
}

function requestLeaveRoom() {
  sendMessage("leave_room");
}

function handleStatePrimaryAction() {
  if (!state.room) {
    return;
  }

  const isHost = state.room.hostId === state.clientId;
  if ((state.room.status === "lobby" || state.room.status === "ended") && isHost && state.room.canStart) {
    requestStartMatch();
    return;
  }

  copyRoomCode();
}

function updateModeButtons() {
  for (const button of elements.modeButtons) {
    button.classList.toggle("active", button.dataset.mode === state.mode);
  }

  elements.singleOptions.classList.toggle("hidden", state.mode !== "single");
  elements.multiOptions.classList.toggle("hidden", state.mode !== "multi");
}

function renderLeaderboard(room) {
  if (!room) {
    elements.leaderboard.innerHTML = `
      <div class="leaderboard-row">
        <div class="leaderboard-main">
          <div>
            <div class="player-name">empty</div>
            <div class="player-sub">create or join</div>
          </div>
        </div>
      </div>
    `;
    elements.playerCountText.textContent = "0/0";
    return;
  }

  elements.playerCountText.textContent = `${room.players.length}/${room.maxPlayers}`;
  elements.leaderboard.innerHTML = room.players
    .map((player) => {
      const tags = [];
      if (player.id === state.clientId) {
        tags.push("you");
      }
      if (player.id === room.hostId) {
        tags.push("host");
      }
      if (player.isBot) {
        tags.push(player.difficulty || "ai");
      }
      if (player.effects?.length) {
        tags.push(...player.effects.map((effect) => effect.label.toLowerCase()));
      }

      return `
        <div class="leaderboard-row">
          <div class="leaderboard-main">
            <span class="color-dot" style="background:${escapeHtml(player.color)};"></span>
            <div>
              <div class="player-name">${escapeHtml(player.name)}</div>
              <div class="tag-row">
                ${tags.map((tag) => `<span class="tiny-tag">${escapeHtml(tag)}</span>`).join("")}
              </div>
            </div>
          </div>
          <div>
            <div class="player-name">${player.percentage.toFixed(1)}%</div>
            <div class="player-sub">${player.territory} cells</div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderInfo(room) {
  if (!room) {
  elements.infoGrid.innerHTML = `
    <div class="info-cell">
      <span>arena</span>
      <strong class="info-value">${state.config.width} x ${state.config.height}</strong>
    </div>
    <div class="info-cell">
      <span>default</span>
      <strong class="info-value">${durationLabel(state.config.matchDurationMs)}</strong>
    </div>
  `;
  return;
}

  const you = getYou(room);
  elements.infoGrid.innerHTML = `
    <div class="info-cell">
      <span>timer</span>
      <strong class="info-value">${formatTime(room.remainingMs)}</strong>
    </div>
    <div class="info-cell">
      <span>limit</span>
      <strong class="info-value">${durationLabel(room.matchDurationMs)}</strong>
    </div>
    <div class="info-cell">
      <span>boosters</span>
      <strong class="info-value">${room.boosters.length}</strong>
    </div>
    <div class="info-cell">
      <span>you</span>
      <strong class="info-value">${escapeHtml(you?.name ?? "viewer")}</strong>
    </div>
  `;
}

function renderFeed(room) {
  if (!room || room.feed.length === 0) {
    elements.feedList.innerHTML = `
      <div class="feed-item">
        <span>quiet</span>
      </div>
    `;
    return;
  }

  elements.feedList.innerHTML = room.feed
    .map(
      (item) => `
        <div class="feed-item">
          <span>${escapeHtml(item.message)}</span>
        </div>
      `,
    )
    .join("");
}

function renderBoosterDock(room) {
  const you = getYou(room);
  const chips = [];

  if (room?.boosters?.length) {
    chips.push(`<span class="effect-chip">Board ${room.boosters.length}</span>`);
  }

  if (you?.effects?.length) {
    for (const effect of you.effects) {
      chips.push(
        `<span class="effect-chip">${escapeHtml(effect.label)} ${formatCompactTime(effect.remainingMs)}</span>`,
      );
    }
  }

  if (chips.length === 0) {
    chips.push(`<span class="effect-chip">Clean</span>`);
  }

  elements.boosterDock.innerHTML = chips.join("");
}

function renderRoomPanels() {
  const room = state.room;

  elements.roomCodeText.textContent = room?.code ?? "----";
  elements.modeText.textContent = roomModeLabel(room);
  elements.statusText.textContent = roomStatusLabel(room);
  elements.matchText.textContent = room ? String(room.matchNumber) : "0";
  elements.heroStatus.textContent = room ? roomStatusLabel(room) : "Ready";
  elements.timerText.textContent = room ? formatTime(room.remainingMs) : "03:00";
  elements.viewRoomText.textContent = room ? `Room ${room.code}` : "No room";
  elements.connectionBadge.textContent = isSocketReady() ? "Online" : "Offline";
  elements.themeButton.textContent = state.theme === "dark" ? "Light" : "Dark";
  elements.soundButton.textContent = state.soundEnabled ? "Sound On" : "Sound Off";

  if (room) {
    elements.statusCopy.textContent =
      room.status === "running"
        ? "live control"
        : room.status === "ended"
          ? "round closed"
          : "waiting";
    return;
  }

  elements.statusCopy.textContent = state.notice;
}

function renderButtons() {
  const room = state.room;
  const isHost = room && room.hostId === state.clientId;
  const canStart = Boolean(room && isHost && room.canStart);

  elements.startButton.disabled = !canStart;
  elements.startButton.textContent = room?.status === "ended" ? "Again" : "Start";
  elements.startButton.classList.toggle("hidden", !room);
  elements.leaveButton.classList.toggle("hidden", !room);
  elements.copyCodeButton.disabled = !room;

  const locked = !state.realtimeAvailable;
  elements.startSingleButton.disabled = locked;
  elements.createRoomButton.disabled = locked;
  elements.joinRoomButton.disabled = locked;
  elements.statePrimaryButton.disabled = locked && !room;
}

function renderOverlays() {
  const room = state.room;
  elements.entryCard.classList.toggle("hidden", Boolean(room));
  elements.entryNotice.textContent = state.notice;

  if (!room || room.status === "running") {
    elements.stateCard.classList.add("hidden");
    return;
  }

  const isHost = room.hostId === state.clientId;
  const winner = room.players[0];
  elements.stateCard.classList.remove("hidden");
  elements.statePrimaryButton.textContent =
    isHost && room.canStart
      ? room.status === "ended"
        ? "Again"
        : "Start"
      : "Copy";

  if (room.status === "ended") {
    elements.stateKicker.textContent = "end";
    elements.stateTitle.textContent = winner ? `${winner.name} top` : "done";
    elements.stateBody.textContent = winner
      ? `${winner.percentage.toFixed(1)}% at the buzzer`
      : "ready for the next round";
    return;
  }

  elements.stateKicker.textContent = "room";
  elements.stateTitle.textContent = `Room ${room.code}`;
  elements.stateBody.textContent = isHost
    ? room.canStart
      ? "ready"
      : "need one more player"
    : "waiting for host";
}

function drawBooster(booster, cellSize) {
  const centerX = booster.x * cellSize + cellSize / 2;
  const centerY = booster.y * cellSize + cellSize / 2;
  const radius = Math.max(3, cellSize * 0.24);
  const innerRadius = Math.max(2, cellSize * 0.13);

  context.fillStyle = `${booster.fill}66`;
  context.beginPath();
  context.arc(centerX, centerY, radius * 1.6, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = booster.fill;
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = booster.accent;
  context.beginPath();
  context.arc(centerX, centerY, innerRadius, 0, Math.PI * 2);
  context.fill();
}

function drawBoard() {
  const room = state.room;
  const dimensions = room?.dimensions ?? {
    width: state.config.width,
    height: state.config.height,
  };

  const bounds = elements.arenaFrame.getBoundingClientRect();
  const availableWidth = Math.max(180, bounds.width - 52);
  const availableHeight = Math.max(180, bounds.height - 52);
  const cellSize = Math.max(
    8,
    Math.floor(Math.min(availableWidth / dimensions.width, availableHeight / dimensions.height)),
  );

  const boardWidth = cellSize * dimensions.width;
  const boardHeight = cellSize * dimensions.height;
  const dpr = window.devicePixelRatio || 1;

  elements.arenaCanvas.style.width = `${boardWidth}px`;
  elements.arenaCanvas.style.height = `${boardHeight}px`;
  elements.arenaCanvas.width = Math.floor(boardWidth * dpr);
  elements.arenaCanvas.height = Math.floor(boardHeight * dpr);

  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, boardWidth, boardHeight);
  context.fillStyle = cssVar("--board-bg", "rgba(255, 255, 255, 0.88)");
  context.fillRect(0, 0, boardWidth, boardHeight);

  const grid = room?.grid ?? "";
  const palette = state.config.palette ?? DEFAULT_CONFIG.palette;

  for (let y = 0; y < dimensions.height; y += 1) {
    for (let x = 0; x < dimensions.width; x += 1) {
      const slot = Number(grid[y * dimensions.width + x] ?? "0");
      if (slot > 0) {
        context.fillStyle = `${palette[slot - 1]?.fill ?? "#ffffff"}d9`;
        context.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }
  }

  if (room?.boosters?.length) {
    for (const booster of room.boosters) {
      drawBooster(booster, cellSize);
    }
  }

  context.strokeStyle = cssVar("--board-grid", "rgba(148, 163, 184, 0.16)");
  context.lineWidth = 1;
  for (let x = 0; x <= dimensions.width; x += 1) {
    const drawX = Math.round(x * cellSize) + 0.5;
    context.beginPath();
    context.moveTo(drawX, 0);
    context.lineTo(drawX, boardHeight);
    context.stroke();
  }
  for (let y = 0; y <= dimensions.height; y += 1) {
    const drawY = Math.round(y * cellSize) + 0.5;
    context.beginPath();
    context.moveTo(0, drawY);
    context.lineTo(boardWidth, drawY);
    context.stroke();
  }

  if (room) {
    for (const player of room.players) {
      if (!player.position) {
        continue;
      }

      const inset = Math.max(2, cellSize * 0.18);
      const size = Math.max(4, cellSize - inset * 2);
      const x = player.position.x * cellSize + inset;
      const y = player.position.y * cellSize + inset;

      context.fillStyle = player.accent;
      context.fillRect(x, y, size, size);
      context.strokeStyle =
        player.id === state.clientId
          ? cssVar("--self-outline", "#101827")
          : cssVar("--other-outline", "rgba(255, 255, 255, 0.9)");
      context.lineWidth = player.id === state.clientId ? 2.4 : 1.8;
      context.strokeRect(x, y, size, size);
    }
  } else {
    context.fillStyle = cssVar("--board-label", "rgba(16, 24, 39, 0.42)");
    context.font = `${Math.max(18, cellSize)}px Trebuchet MS`;
    context.textAlign = "center";
    context.fillText("occupii", boardWidth / 2, boardHeight / 2);
  }
}

function render() {
  applyTheme();
  updateModeButtons();
  renderRoomPanels();
  renderLeaderboard(state.room);
  renderInfo(state.room);
  renderFeed(state.room);
  renderBoosterDock(state.room);
  renderButtons();
  renderOverlays();
  drawBoard();
  document.body.classList.toggle("menu-open", state.menuOpen);
}

elements.modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    ensureAudioContext();
    state.mode = button.dataset.mode;
    render();
  });
});

elements.nameInput.addEventListener("input", () => {
  rememberName();
});

elements.roomCodeInput.addEventListener("input", () => {
  elements.roomCodeInput.value = elements.roomCodeInput.value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 4);
});

elements.startSingleButton.addEventListener("click", requestCreateSingle);
elements.createRoomButton.addEventListener("click", requestCreateMulti);
elements.joinRoomButton.addEventListener("click", requestJoinRoom);
elements.startButton.addEventListener("click", requestStartMatch);
elements.leaveButton.addEventListener("click", requestLeaveRoom);
elements.copyCodeButton.addEventListener("click", copyRoomCode);
elements.statePrimaryButton.addEventListener("click", handleStatePrimaryAction);
elements.stateSecondaryButton.addEventListener("click", requestLeaveRoom);
elements.mobileMenuButton.addEventListener("click", () => {
  ensureAudioContext();
  state.menuOpen = !state.menuOpen;
  render();
});

elements.themeButton.addEventListener("click", () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  localStorage.setItem("occupii-theme", state.theme);
  render();
});

elements.soundButton.addEventListener("click", () => {
  state.soundEnabled = !state.soundEnabled;
  localStorage.setItem("occupii-sound", state.soundEnabled ? "on" : "off");
  ensureAudioContext();
  render();
});

elements.arenaFrame.addEventListener("click", () => {
  if (state.menuOpen) {
    state.menuOpen = false;
    render();
  }
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.menuOpen) {
    state.menuOpen = false;
    render();
    return;
  }

  if (!state.room || state.room.status !== "running") {
    return;
  }

  const activeTag = document.activeElement?.tagName;
  if (activeTag === "INPUT" || activeTag === "SELECT" || activeTag === "TEXTAREA") {
    return;
  }

  const direction =
    KEY_TO_DIRECTION[event.key] ??
    KEY_TO_DIRECTION[String(event.key).toLowerCase()];
  if (!direction) {
    return;
  }

  ensureAudioContext();
  event.preventDefault();
  sendMessage("change_direction", { direction });
});

elements.arenaFrame.addEventListener(
  "touchstart",
  (event) => {
    ensureAudioContext();
    if (event.touches.length !== 1) {
      return;
    }
    const touch = event.touches[0];
    touchStart = { x: touch.clientX, y: touch.clientY };
  },
  { passive: true },
);

elements.arenaFrame.addEventListener(
  "touchend",
  (event) => {
    if (!touchStart || !state.room || state.room.status !== "running") {
      touchStart = null;
      return;
    }

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;
    touchStart = null;

    if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 24) {
      return;
    }

    const direction =
      Math.abs(deltaX) > Math.abs(deltaY)
        ? deltaX > 0
          ? "right"
          : "left"
        : deltaY > 0
          ? "down"
          : "up";

    sendMessage("change_direction", { direction });
  },
  { passive: true },
);

new ResizeObserver(() => {
  drawBoard();
}).observe(elements.arenaFrame);

async function init() {
  await loadRuntimeConfig();
  connect();
  render();
}

init();
