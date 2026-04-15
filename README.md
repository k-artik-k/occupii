# OCCUPII

OCCUPII is a fast, minimal, grid-based territory control game designed for the web and later packaged as an APK, built around simplicity, clarity, and competitive gameplay without any unnecessary visual effects or complexity. The game runs on a rectangular arena composed of uniform square pixels arranged in a grid, where players move cell by cell to capture and control space within a limited time of three minutes. On desktop, the interface is divided into three clean sections, with a left panel displaying player names, colors, and real-time percentage of area occupied, a central arena where all gameplay happens, and a right panel showing a simple kill feed and basic match information, while on mobile the layout is reduced to only the arena with a small menu button at the top left and swipe-based controls for movement in any direction. At the start of a match, players spawn at fixed corners depending on the number of participants, and the objective is to occupy as much area as possible by moving across empty or enemy-controlled cells and enclosing regions, which are then instantly converted into the player's territory in a clean, grid-aligned manner with no trails or animations, keeping the experience sharp and distraction-free. Players can invade and overwrite opponent territory, but doing so requires careful movement and positioning, as mistakes can lead to loss of control and allow others to reclaim space. The system continuously updates ownership of each cell, calculates live percentages, and ranks players at the end of the match based on total area controlled. Matches take place inside lightweight rooms that players can join or create from a simple entry screen supporting both single player and multiplayer modes, where multiplayer allows two to four players and rooms persist after a match ends so players can continue playing without interruption, only being destroyed when all participants leave. The game does not rely on any database or persistent storage, keeping everything session-based and lightweight, while single player mode includes AI opponents with three difficulty levels, including a hard mode that uses a minimax-based decision approach to make optimal moves within the grid. The visual design uses a pure white background, subtle grid lines, and bright distinct colors such as blue, pink, orange, and green to clearly represent player territories, with no dark mode and no heavy styling, ensuring maximum readability and focus on gameplay. Overall, OCCUPII is designed to be instantly understandable, highly responsive, and strategically engaging, delivering a competitive experience through clean design, simple rules, and efficient real-time interaction within a constrained space and time.

## Run

1. Start the local server:

   ```bash
   npm start
   ```

2. Open the game in a browser:

   ```text
   http://127.0.0.1:3000
   ```

## Current MVP

- Plain `HTML`, `CSS`, and `JavaScript` frontend with a minimal glassmorphism layout
- Node HTTP server with a lightweight WebSocket connection layer
- Single-player matches with `easy`, `medium`, and minimax-based `hard` bots
- Multiplayer room creation and joining for `2` to `4` players
- Server-authoritative grid ownership, live percentages, capture filling, timer, and end-of-match ranking
- Random boosters: `Dash`, `Burst`, and `+Time`
- Minimal synthesized sound effects for booster spawns, pickups, match start, and match end
- Mobile swipe controls plus desktop keyboard controls

## Vercel

- Added `vercel.json`, `api/config.js`, and `api/health.js` for a Vercel-hosted frontend
- Set `OCCUPII_WS_URL` in Vercel to point to an external realtime websocket server
- The local Node server now exposes `/api/config` too, so the same frontend can run locally without edits
- Current Vercel limitation: the frontend is deployable there, but the built-in WebSocket game server should stay on a separate realtime host

## Env

```bash
OCCUPII_WS_URL=wss://your-realtime-server.example.com/ws
```

## Project Files

- `server.js`: static file server plus WebSocket room/session handling
- `api/config.js`: Vercel runtime config endpoint for the browser client
- `api/health.js`: Vercel health endpoint
- `src/game.js`: room lifecycle, grid simulation, capture rules, and bot logic
- `public/index.html`: entry screen and game shell
- `public/styles.css`: minimal glass UI and mobile drawer behavior
- `public/app.js`: client rendering, sounds, booster visuals, and WebSocket messaging
