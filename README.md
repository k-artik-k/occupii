OCCUPII

OCCUPII is a fast, minimal, grid-based territory control game designed for the web and later packaged as an APK. It emphasizes simplicity, clarity, and competitive gameplay without unnecessary visual effects or complexity.

The game delivers a responsive, strategy-focused experience where players compete to control the largest area within a constrained time and space.

Live Links
Frontend (Vercel): https://occupii-nine.vercel.app
Realtime Server (Render): https://occupii.onrender.com
Overview

OCCUPII takes place on a rectangular grid composed of uniform square cells. Players move cell-by-cell to capture and control territory over a fixed match duration of three minutes.

The design avoids animations, trails, and visual noise. All actions resolve instantly, keeping gameplay sharp and readable at all times.

Core Gameplay
Players spawn at fixed corners based on the number of participants.
Movement is grid-based in four directions.
Players can:
Capture empty cells
Invade and overwrite enemy territory
Enclose regions to instantly convert them into owned territory
Territory updates occur in real time with no animation delay.

Mistakes in positioning can lead to loss of territory, allowing opponents to reclaim space. Strategic movement and timing are critical.

At the end of the match, players are ranked by total area controlled.

Game Modes
Single Player
AI opponents with three difficulty levels:
Easy
Medium
Hard (minimax-based decision logic)
Multiplayer
Supports 2 to 4 players per room
Players can create or join rooms from a simple entry interface
Rooms persist across matches
Rooms are destroyed only when all players leave
Interface
Desktop Layout

The interface is divided into three sections:

Left Panel
Displays player names, colors, and real-time percentage of area controlled
Center Arena
The main gameplay grid where all interactions occur
Right Panel
Displays kill feed and basic match information
Mobile Layout
Fullscreen arena view
Minimal menu button in the top-left corner
Swipe-based movement controls
Features
Grid-based territory control system
Real-time ownership updates for every cell
Live percentage tracking and ranking system
Three-minute match timer
Persistent multiplayer rooms
Session-based architecture (no database required)
Minimal synthesized sound effects
Cross-platform controls:
Keyboard (desktop)
Swipe gestures (mobile)
Boosters

Random boosters spawn during gameplay:

Dash
Enables rapid movement across cells
Burst
Allows quick expansion in a short duration
+Time
Extends the match duration
Technical Architecture
Frontend
Plain HTML, CSS, and JavaScript
Minimal glass-style UI
Responsive layout for desktop and mobile
Backend
Node.js HTTP server
Lightweight WebSocket layer for real-time communication
Server-authoritative game state management
Realtime System
Grid state, territory ownership, and scoring are controlled server-side
Clients act as rendering and input layers
Project Structure
server.js           Static file server and WebSocket room/session handling
api/config.js       Runtime configuration endpoint (Vercel + local)
api/health.js       Health check endpoint
src/game.js         Core game logic, grid simulation, capture rules, bot logic
public/index.html   Entry screen and game container
public/styles.css   UI styling and mobile behavior
public/app.js       Client rendering, input handling, audio, WebSocket logic
Local Development
Start the server
npm start
Open in browser
http://127.0.0.1:3000
Deployment
Vercel (Frontend)

The frontend is configured for deployment on Vercel using:

vercel.json
api/config.js
api/health.js
Environment Variable
OCCUPII_WS_URL=wss://your-realtime-server.example.com/ws
Notes
The frontend fetches the WebSocket endpoint dynamically via /api/config
The same frontend build works locally and in production
Vercel does not support long-lived WebSocket servers
Realtime Server

The WebSocket server must be hosted separately (e.g., Render):

Production server: https://occupii.onrender.com
Design Principles
Minimal visual design
No animations or visual effects
High readability with strong color contrast
Pure white background with subtle grid lines
No dark mode or heavy styling

The focus is entirely on gameplay clarity and responsiveness.

Summary

OCCUPII is a lightweight, competitive territory control game built around:

Simple rules
Clean presentation
Real-time interaction
Strategic depth within a constrained environment

It is designed to be instantly understandable while still offering meaningful competitive play.
