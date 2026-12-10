# 3D Multiplayer Bomberman

A first-person 3D multiplayer Bomberman game developed for the CS465P Full Stack Web Development final project.

## Live Demo

- **Game:** https://cs465p-bomberman-frontend.onrender.com
- **Backend Health Check:** https://cs465p-bomberman-backend.onrender.com/api/health

No local installation is required to play the deployed game. A desktop browser with a keyboard and mouse is recommended.

## Features

- First-person 3D gameplay
- Grid-based arena with destructible obstacles
- Player movement and collision detection
- Bomb placement and explosion mechanics
- Multiplayer rooms for up to four players
- Room creation and joining through room codes
- Player readiness and lobby management
- Real-time player and bomb synchronization
- Server-side game state management
- Player elimination, win conditions, and draws
- Return to lobby and replay functionality
- Local game prototype

## Technologies

### Frontend

- JavaScript
- HTML and CSS
- React
- Three.js
- Vite
- Socket.IO Client
- ESLint

### Backend

- Node.js
- Express
- Socket.IO
- CORS
- Node.js Test Runner

### Deployment

- Render Static Site
- Render Web Service
- GitHub integration

## How to Play

1. Open the deployed game website.
2. Enter a nickname and create a room.
3. Share the room code with other players.
4. Other players can join using the room code.
5. A match requires two to four players. All players must be connected and ready before starting the game.
6. Click **Start Game**, then click the game canvas to lock the mouse pointer.
7. Move around the arena, place bombs, and avoid explosions. In multiplayer, each player may have one active bomb at a time. Bombs detonate after approximately three seconds and can destroy crates and eliminate players.
8. The last surviving player wins. If no players survive, the match ends in a draw.
9. After the match, select **Return to Lobby** to reset the room for another match, or **Leave Room** to return to the main menu.

To play without joining a room, select **Local Game Prototype** from the main menu.

### Controls

| Control | Action |
|---|---|
| W | Move forward |
| A | Move left |
| S | Move backward |
| D | Move right |
| Mouse | Look around |
| Space | Place a bomb |
| Click the game canvas | Lock the mouse pointer |
| Esc | Release the mouse pointer |

## Project Structure

```text
cs465p-final-project/
├── client/
│   ├── src/
│   │   ├── components/
│   │   ├── game/
│   │   └── services/
│   ├── test/
│   ├── .env.example
│   └── package.json
├── server/
│   ├── src/
│   ├── test/
│   ├── .env.example
│   └── package.json
├── .gitignore
└── README.md
```

## System Architecture

The project uses a separate React frontend and Node.js backend. In production, Render serves the built frontend as a static site, while the backend runs as a Web Service. The browser communicates directly with the backend through REST requests and Socket.IO.

```mermaid
flowchart TD
    CDN[Render Static Site] -->|HTML, CSS, JavaScript| Browser[Browser: React and Three.js]
    Browser <-->|HTTPS REST API| API[Express REST API]
    Browser <-->|Socket.IO over HTTPS / WSS| Socket[Socket.IO handlers]
    subgraph Backend[Node.js backend on Render]
        API --> Rooms[roomStore.js]
        Socket --> Rooms
        Rooms --> Game[gameStore.js]
        Rooms --> Bombs[bombStore.js]
        Rooms --> Match[matchStore.js]
        Game --> Map[gameMap.js]
        Game --> Movement[playerMovement.js]
        Bombs --> Map
        Bombs --> Explosion[calculateExplosion.js]
        Match --> Map
    end
```

### Frontend Responsibilities

| File or module | Responsibility |
|---|---|
| `App.jsx` | Manages application screens, room sessions, connection status, and incoming game updates. |
| `components/` | Provides the main menu, multiplayer lobby, player list, and game-over screen. |
| `game/GameScene.jsx` | Creates and updates the Three.js scene and connects game rendering, controls, and synchronization. |
| `game/createPlayerControls.js` and `createPlayerCollision.js` | Handle keyboard input, mouse look, pointer lock, and local collision checks. |
| `game/createPlayerSync.js` | Sends movement updates, handles acknowledgments, and corrects rejected positions using server data. |
| `game/createRemotePlayers.js` | Manages the rendering of other players. |
| `game/createBombManager.js` and `createBombSync.js` | Manage bomb and explosion visuals and synchronize multiplayer bomb events. |
| `services/roomApi.js` and `socket.js` | Handle REST requests and create authenticated Socket.IO connections. |

### Backend Responsibilities

| File | Responsibility |
|---|---|
| `index.js` | Starts the HTTP server using the configured port. |
| `createGameServer.js` | Configures Express, CORS, REST routes, error handling, and Socket.IO. |
| `socketHandlers.js` | Authenticates socket connections, handles player actions, and broadcasts room and game events. |
| `roomStore.js` | Maintains rooms, player credentials, readiness, match transitions, and bomb timers in memory. |
| `gameStore.js` | Creates and serializes game state and validates player movement. |
| `gameMap.js` | Defines the grid, tile types, and spawn positions. |
| `playerMovement.js` | Checks movement against map obstacles. |
| `bombStore.js` and `calculateExplosion.js` | Validate bomb placement, calculate explosions, and remove destroyed crates. |
| `matchStore.js` | Determines player elimination and the winner or draw result. |

### Multiplayer Data Flow

1. The frontend creates or joins a room using the REST API. The server returns a player ID, session token, and room state.
2. The frontend opens a Socket.IO connection with the room code and player credentials. The server validates the credentials before allowing the player into the socket room.
3. Readiness updates are broadcast to room members. When two to four connected players are ready, a start request initializes the match and sends the initial game state.
4. The frontend handles input and renders the scene. The server validates movement and broadcasts accepted positions and rotations. Rejected movement may include the authoritative player state for client correction.
5. Bomb placement is requested through Socket.IO. The server determines the bomb position, schedules its detonation, calculates affected tiles, destroys crates, and determines eliminations.
6. When a match ends, the server sends the final result. A reset request returns the room to the waiting state and clears readiness for the next match.

The backend is authoritative for multiplayer game state. The local game prototype runs its gameplay logic on the client without a multiplayer room.

## REST API

The local API base URL is `http://localhost:3001`. The production base URL is `https://cs465p-bomberman-backend.onrender.com`.

| Method | Endpoint | Request body | Successful response |
|---|---|---|---|
| GET | `/api/health` | None | `200` — server status and message |
| POST | `/api/rooms` | `{ "nickname": "Player1" }` | `201` — player ID, session token, and room |
| GET | `/api/rooms/:code` | None | `200` — serialized room state |
| POST | `/api/rooms/:code/join` | `{ "nickname": "Player2" }` | `200` — player ID, session token, and room |

Room codes are six hexadecimal characters. Nicknames must contain one to twenty characters after trimming whitespace. New players can join only while a room is waiting and has fewer than four players.

Create-room and join-room responses contain `playerId`, `sessionToken`, and `room`. The serialized room includes `code`, `status`, and `players`; it includes `game` when game state exists. Room statuses are `waiting`, `playing`, and `finished`. Session tokens are private player credentials and are not included in public room state.

Expected API errors use a JSON object with an `error` message. Common status codes are `400` for invalid input, `404` for a missing room, `409` for a full room or one not accepting players, and `500` for unexpected server errors.

## Socket.IO Events

### Connection Authentication

After creating or joining a room, the client supplies `roomCode`, `playerId`, and `sessionToken` in the Socket.IO handshake authentication object. Invalid room credentials are rejected. Game events are sent to the corresponding room rather than all connected clients.

### Client to Server

| Event | Payload (excluding acknowledgment callback) | Purpose |
|---|---|---|
| `player:ready` | Boolean (`true` or `false`) | Change the player's readiness while waiting. |
| `game:start` | None | Start a match if all start conditions are met. |
| `player:move` | `{ position: { x, z }, rotationY }` | Request a position and rotation update. |
| `bomb:place` | None | Place a bomb at the player's server-side position. |
| `game:reset` | None | Reset a finished match to the waiting lobby. |
| `room:leave` | None | Leave the room and end the player's socket session. |

Client actions can use acknowledgment callbacks. Successful responses contain `ok: true`; rejected requests contain `ok: false` and an error message. Movement acknowledgments may include a player state, and successful bomb placement includes the bomb object.

### Server to Client

| Event | Payload | Purpose |
|---|---|---|
| `room:update` | Room object | Synchronize room membership, readiness, or game state. |
| `game:started` | Room object with initial game state | Notify players that a match has started. |
| `player:moved` | `{ roomCode, player }` | Broadcast an accepted player movement update. |
| `bomb:placed` | `{ roomCode, bomb }` | Notify clients of a newly placed bomb. |
| `bomb:exploded` | `{ roomCode, bombId, affectedTiles, destroyedCrates }` | Synchronize the explosion and destroyed crates. |
| `player:eliminated` | `{ roomCode, eliminatedPlayerIds }` | Notify clients of eliminated players. |
| `game:finished` | Room object with `game.result` | Notify clients of a winner or draw. |

The frontend also handles the built-in Socket.IO `connect`, `disconnect`, and `connect_error` events. When a player's last socket disconnects, the backend removes that player from the room. Empty rooms are deleted.

## Local Development

### Prerequisites

- Node.js 22 LTS (22.13.1 or a compatible newer release)
- npm
- Git

Clone the repository:

```bash
git clone https://github.com/JH12333/cs465p-final-project.git
cd cs465p-final-project
```

### Start the Backend

Open a terminal in the project directory:

```bash
cd server
npm ci
npm run dev
```

The backend runs at:

```text
http://localhost:3001
```

### Start the Frontend

Open a second terminal in the project directory:

```bash
cd client
npm ci
npm run dev
```

The frontend runs at:

```text
http://localhost:5173
```

## Environment Variables

The application uses environment variables to configure the connection between the frontend and backend.

The default local configuration works without additional environment files.

### Frontend

| Variable | Default Value |
|---|---|
| VITE_SERVER_URL | http://localhost:3001 |

A configuration template is provided in `client/.env.example`.

To customize the frontend configuration:

```bash
cd client
cp .env.example .env
```

Vite automatically loads the frontend `.env` file.

### Backend

| Variable | Default Value |
|---|---|
| PORT | 3001 |
| CLIENT_ORIGIN | http://localhost:5173 |

A configuration template is provided in `server/.env.example`.

To customize the backend configuration using an environment file:

```bash
cd server
cp .env.example .env
node --env-file=.env src/index.js
```

The backend can also receive environment variables directly from the operating system or deployment platform.

Actual `.env` files should not be committed to the repository.

## Testing

### Backend Tests

```bash
cd server
npm test
```

### Frontend Tests

```bash
cd client
node --test
```

### Linting

```bash
cd client
npm run lint
```

### Production Build

```bash
cd client
npm run build
```

### Local Production Preview

Build the frontend with the local backend URL:

```bash
cd client
VITE_SERVER_URL=http://localhost:3001 npm run build
npm run preview -- --port 4173 --strictPort
```

In another terminal, start the backend from the project root with the preview origin:

```bash
cd server
NODE_ENV=production CLIENT_ORIGIN=http://localhost:4173 npm start
```

Open `http://localhost:4173` and verify the multiplayer flow. The production frontend receives `VITE_SERVER_URL` at build time; changing this value requires rebuilding the frontend.

## Production Deployment

The application is deployed on Render using separate frontend and backend services from the same GitHub repository.

### Backend — Render Web Service

| Setting | Value |
|---|---|
| Branch | main |
| Runtime | Node |
| Region | Oregon (US West) |
| Root Directory | server |
| Build Command | npm ci |
| Start Command | npm start |
| Health Check Path | /api/health |
| Compute Plan | Free |

Environment variables:

```dotenv
NODE_ENV=production
NODE_VERSION=22.13.1
CLIENT_ORIGIN=https://cs465p-bomberman-frontend.onrender.com
```

The server automatically uses the port provided by Render.

### Frontend — Render Static Site

| Setting | Value |
|---|---|
| Branch | main |
| Root Directory | client |
| Build Command | npm ci && npm run build |
| Publish Directory | dist |

Environment variables:

```dotenv
NODE_VERSION=22.13.1
VITE_SERVER_URL=https://cs465p-bomberman-backend.onrender.com
```

The frontend communicates with the backend through HTTPS REST API requests and Socket.IO connections.

Both services are configured for automatic deployment when relevant changes are pushed to the main branch.

### Known Limitations

- The free backend instance may spin down after periods of inactivity.
- The first request after inactivity may take longer than usual.
- Rooms and game states are stored in server memory and are lost when the backend restarts.
- Active multiplayer sessions may be interrupted during backend redeployment.
- Multiplayer matches are limited to two to four players on a fixed grid-based arena.
- Gameplay requires a browser with WebGL and pointer-lock support; keyboard and mouse controls are provided rather than touch controls.
- A disconnected player is removed after their last socket closes; there is no persistent match recovery or automatic session restoration after a disconnect.

## External Sources and References

### Frontend

- [React](https://react.dev/) and [React DOM](https://react.dev/reference/react-dom) — Components, Hooks, and DOM rendering.
- [Three.js](https://threejs.org/docs/) — 3D graphics, controls, models, and resource management.
- [Vite](https://vite.dev/) — Development server and production build.

### Backend

- [Node.js](https://nodejs.org/docs/latest-v22.x/api/) — Backend JavaScript runtime.
- [Express](https://expressjs.com/) — HTTP routes and middleware.
- [CORS Middleware](https://expressjs.com/en/resources/middleware/cors.html) — Cross-origin configuration.

### Communication

- [Socket.IO](https://socket.io/docs/v4/) — Real-time communication between the frontend and backend.

### Testing and Code Quality

- [Node.js Test Runner](https://nodejs.org/api/test.html) — Automated testing.
- [ESLint](https://eslint.org/) — Code analysis and linting.
- [Airbnb JavaScript Style Guide](https://github.com/airbnb/javascript) — Code style reference.

### Development and Deployment

- [MDN Web Docs](https://developer.mozilla.org/) — JavaScript and web API references.
- [npm](https://docs.npmjs.com/) — Dependency management.
- [Git](https://git-scm.com/doc) — Version control.
- [GitHub Documentation](https://docs.github.com/) — Repository management, issues, pull requests, and code reviews.
- [Render Documentation](https://render.com/docs) — Production deployment and hosting.

## AI Usage

This project was developed with the assistance and guidance of ChatGPT.

## Course

CS465P — Full Stack Web Development

Portland State University
