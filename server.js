const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || 'admin123';
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const DEFAULT_CATALOG = [
  {
    id: 'sudoku-6',
    type: 'sudoku',
    title: 'Sudoku (6×6)',
    description: 'Fill the 6×6 grid so every row, column, and 2×3 box has digits 1–6.',
    icon: '🔢',
    maxPoints: 300,
    isBuiltin: true,
    config: { size: 6 },
  },
  {
    id: 'wordfind-tech',
    type: 'wordfind',
    title: 'Word Find',
    description: 'Locate all hidden words horizontally, vertically, or diagonally.',
    icon: '🔍',
    maxPoints: 250,
    isBuiltin: true,
    config: {
      gridSize: 10,
      words: ['PLANET', 'GALAXY', 'ROCKET', 'COMET', 'ORBIT', 'NEBULA', 'STAR'],
    },
  },
  {
    id: 'memory-match',
    type: 'memory',
    title: 'Memory Match',
    description: 'Flip cards to match all pairs in as few moves as possible.',
    icon: '🃏',
    maxPoints: 200,
    isBuiltin: true,
    config: { pairs: 8 },
  },
  {
    id: 'quick-math',
    type: 'math',
    title: 'Quick Math Sprint',
    description: 'Solve 10 rapid arithmetic challenges accurately.',
    icon: '⚡',
    maxPoints: 250,
    isBuiltin: true,
    config: { totalQuestions: 10 },
  },
  {
    id: 'word-scramble',
    type: 'scramble',
    title: 'Word Scramble',
    description: 'Unscramble 6 jumbled words before moving on.',
    icon: '🔤',
    maxPoints: 200,
    isBuiltin: true,
    config: {
      words: [
        { word: 'PUZZLE', hint: 'A brain-teasing game' },
        { word: 'CIPHER', hint: 'A secret code' },
        { word: 'TROPHY', hint: 'Prize for the winner' },
        { word: 'ARCADE', hint: 'Place full of games' },
        { word: 'VICTORY', hint: 'Winning the match' },
        { word: 'RIDDLE', hint: 'A tricky question' },
      ],
    },
  },
  {
    id: 'sliding-puzzle',
    type: 'sliding',
    title: 'Sliding Tiles (3×3)',
    description: 'Slide numbered tiles into order from 1 to 8.',
    icon: '🧩',
    maxPoints: 250,
    isBuiltin: true,
    config: { size: 3 },
  },
];

function createDefaultState() {
  const catalog = structuredClone(DEFAULT_CATALOG);
  const playlist = catalog.slice(0, 4).map((g) => ({
    instanceId: `inst_${g.id}_1`,
    gameId: g.id,
  }));
  return {
    catalog,
    playlist,
    session: {
      id: `sess_${Date.now()}`,
      status: 'idle', // 'idle' | 'active' | 'ended'
      durationSeconds: 300,
      startedAt: null,
      endsAt: null,
      endedAt: null,
    },
    players: {},
  };
}

function loadState() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STATE_FILE)) {
      const initial = createDefaultState();
      fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2));
      return initial;
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.catalog || !parsed.playlist || !parsed.session || !parsed.players) {
      return createDefaultState();
    }
    return parsed;
  } catch (err) {
    console.error('Failed to load state, using default:', err);
    return createDefaultState();
  }
}

let state = loadState();
const sseClients = new Set();

function saveState() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('Failed to save state:', err);
  }
}

function buildPublicState() {
  const catalogMap = new Map(state.catalog.map((g) => [g.id, g]));
  const resolvedPlaylist = state.playlist
    .map((item, idx) => {
      const game = catalogMap.get(item.gameId);
      if (!game) return null;
      return {
        serial: idx + 1,
        instanceId: item.instanceId,
        gameId: item.gameId,
        ...game,
      };
    })
    .filter(Boolean);

  const leaderboard = Object.values(state.players)
    .map((p) => ({
      id: p.id,
      name: p.name,
      totalScore: p.totalScore || 0,
      completedCount: p.completedCount || 0,
      scores: p.scores || {},
      joinedAt: p.joinedAt,
    }))
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
      return a.joinedAt - b.joinedAt;
    });

  return {
    serverTime: Date.now(),
    session: state.session,
    playlist: resolvedPlaylist,
    catalog: state.catalog,
    leaderboard,
  };
}

function broadcastState() {
  const payload = `event: state\ndata: ${JSON.stringify(buildPublicState())}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Server-side session countdown monitor
setInterval(() => {
  if (state.session.status === 'active' && state.session.endsAt && Date.now() >= state.session.endsAt) {
    state.session.status = 'ended';
    state.session.endedAt = Date.now();
    saveState();
    broadcastState();
  }
}, 500);

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e6) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function requireAdmin(body, res) {
  if (!body || body.pin !== ADMIN_PIN) {
    sendJson(res, 401, { error: 'Invalid admin PIN' });
    return false;
  }
  return true;
}

function recalculatePlayerTotals(player) {
  const validInstanceIds = new Set(state.playlist.map((p) => p.instanceId));
  let totalScore = 0;
  let completedCount = 0;
  for (const [instId, entry] of Object.entries(player.scores || {})) {
    if (!validInstanceIds.has(instId)) continue;
    totalScore += Number(entry.score) || 0;
    if (entry.completed) completedCount += 1;
  }
  player.totalScore = totalScore;
  player.completedCount = completedCount;
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/state') {
    return sendJson(res, 200, buildPublicState());
  }

  if (req.method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`event: state\ndata: ${JSON.stringify(buildPublicState())}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  if (pathname === '/api/player/join') {
    const rawName = String(body.name || '').trim().slice(0, 32);
    if (!rawName) {
      return sendJson(res, 400, { error: 'Please enter your name' });
    }
    let playerId = body.playerId && state.players[body.playerId] ? body.playerId : null;
    if (!playerId) {
      // Reuse if same name exists (case-insensitive) or create new
      const existing = Object.values(state.players).find(
        (p) => p.name.toLowerCase() === rawName.toLowerCase()
      );
      if (existing) {
        playerId = existing.id;
        existing.name = rawName;
      } else {
        playerId = `p_${crypto.randomBytes(6).toString('hex')}`;
        state.players[playerId] = {
          id: playerId,
          name: rawName,
          joinedAt: Date.now(),
          scores: {},
          totalScore: 0,
          completedCount: 0,
        };
      }
    } else {
      state.players[playerId].name = rawName;
    }
    saveState();
    broadcastState();
    return sendJson(res, 200, {
      player: state.players[playerId],
      state: buildPublicState(),
    });
  }

  if (pathname === '/api/player/score') {
    const { playerId, instanceId, score, completed, timeSpentSec } = body;
    const player = state.players[playerId];
    if (!player) {
      return sendJson(res, 404, { error: 'Player not found' });
    }
    if (state.session.status !== 'active') {
      return sendJson(res, 409, { error: 'Session is not active' });
    }
    const playlistItem = state.playlist.find((p) => p.instanceId === instanceId);
    if (!playlistItem) {
      return sendJson(res, 404, { error: 'Game not in active playlist' });
    }
    const game = state.catalog.find((g) => g.id === playlistItem.gameId);
    const maxPts = game ? game.maxPoints : 1000;
    const clampedScore = Math.max(0, Math.min(maxPts, Math.round(Number(score) || 0)));

    const prev = player.scores[instanceId] || { score: 0, completed: false };
    player.scores[instanceId] = {
      score: Math.max(prev.score, clampedScore),
      completed: Boolean(prev.completed || completed),
      timeSpentSec: Number(timeSpentSec) || prev.timeSpentSec || 0,
      updatedAt: Date.now(),
    };
    recalculatePlayerTotals(player);
    saveState();
    broadcastState();
    return sendJson(res, 200, { player });
  }

  if (pathname === '/api/admin/auth') {
    if (!requireAdmin(body, res)) return;
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/admin/session/start') {
    if (!requireAdmin(body, res)) return;
    if (state.playlist.length === 0) {
      return sendJson(res, 400, { error: 'Add at least one game to the playlist before starting.' });
    }
    const duration = Math.max(15, Math.min(7200, Math.round(Number(body.durationSeconds) || 300)));
    // Clear previous session scores for a fresh session while keeping registered players
    for (const player of Object.values(state.players)) {
      player.scores = {};
      player.totalScore = 0;
      player.completedCount = 0;
    }
    const now = Date.now();
    state.session = {
      id: `sess_${now}`,
      status: 'active',
      durationSeconds: duration,
      startedAt: now,
      endsAt: now + duration * 1000,
      endedAt: null,
    };
    saveState();
    broadcastState();
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/session/end') {
    if (!requireAdmin(body, res)) return;
    if (state.session.status === 'active') {
      state.session.status = 'ended';
      state.session.endedAt = Date.now();
      saveState();
      broadcastState();
    }
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/session/reset') {
    if (!requireAdmin(body, res)) return;
    for (const player of Object.values(state.players)) {
      player.scores = {};
      player.totalScore = 0;
      player.completedCount = 0;
    }
    state.session = {
      id: `sess_${Date.now()}`,
      status: 'idle',
      durationSeconds: state.session.durationSeconds || 300,
      startedAt: null,
      endsAt: null,
      endedAt: null,
    };
    saveState();
    broadcastState();
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/players/clear') {
    if (!requireAdmin(body, res)) return;
    state.players = {};
    saveState();
    broadcastState();
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/playlist/add') {
    if (!requireAdmin(body, res)) return;
    const game = state.catalog.find((g) => g.id === body.gameId);
    if (!game) {
      return sendJson(res, 404, { error: 'Game not found in catalog' });
    }
    state.playlist.push({
      instanceId: `inst_${game.id}_${crypto.randomBytes(3).toString('hex')}`,
      gameId: game.id,
    });
    saveState();
    broadcastState();
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/playlist/remove') {
    if (!requireAdmin(body, res)) return;
    state.playlist = state.playlist.filter((item) => item.instanceId !== body.instanceId);
    for (const player of Object.values(state.players)) {
      recalculatePlayerTotals(player);
    }
    saveState();
    broadcastState();
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/playlist/shuffle') {
    if (!requireAdmin(body, res)) return;
    for (let i = state.playlist.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.playlist[i], state.playlist[j]] = [state.playlist[j], state.playlist[i]];
    }
    saveState();
    broadcastState();
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/playlist/move') {
    if (!requireAdmin(body, res)) return;
    const idx = state.playlist.findIndex((item) => item.instanceId === body.instanceId);
    if (idx === -1) return sendJson(res, 404, { error: 'Playlist item not found' });
    const targetIdx = body.direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx >= 0 && targetIdx < state.playlist.length) {
      [state.playlist[idx], state.playlist[targetIdx]] = [
        state.playlist[targetIdx],
        state.playlist[idx],
      ];
      saveState();
      broadcastState();
    }
    return sendJson(res, 200, { state: buildPublicState() });
  }

  if (pathname === '/api/admin/catalog/add') {
    if (!requireAdmin(body, res)) return;
    const title = String(body.title || '').trim().slice(0, 50);
    const type = String(body.type || '').trim();
    if (!title || !['sudoku', 'wordfind', 'memory', 'math', 'scramble', 'sliding', 'quiz'].includes(type)) {
      return sendJson(res, 400, { error: 'Valid title and game type are required' });
    }
    const id = `custom_${crypto.randomBytes(4).toString('hex')}`;
    const newGame = {
      id,
      type,
      title,
      description: String(body.description || 'Custom arena challenge').trim().slice(0, 140),
      icon: String(body.icon || '🎮').slice(0, 4),
      maxPoints: Math.max(50, Math.min(1000, Math.round(Number(body.maxPoints) || 250))),
      isBuiltin: false,
      config: body.config || {},
    };
    state.catalog.push(newGame);
    if (body.addToPlaylist !== false) {
      state.playlist.push({
        instanceId: `inst_${id}_${crypto.randomBytes(3).toString('hex')}`,
        gameId: id,
      });
    }
    saveState();
    broadcastState();
    return sendJson(res, 200, { game: newGame, state: buildPublicState() });
  }

  if (pathname === '/api/admin/catalog/remove') {
    if (!requireAdmin(body, res)) return;
    const target = state.catalog.find((g) => g.id === body.gameId);
    if (!target) return sendJson(res, 404, { error: 'Game not found' });
    if (target.isBuiltin) {
      return sendJson(res, 400, { error: 'Built-in games cannot be deleted from catalog; remove them from the playlist instead.' });
    }
    state.catalog = state.catalog.filter((g) => g.id !== body.gameId);
    state.playlist = state.playlist.filter((item) => item.gameId !== body.gameId);
    for (const player of Object.values(state.players)) {
      recalculatePlayerTotals(player);
    }
    saveState();
    broadcastState();
    return sendJson(res, 200, { state: buildPublicState() });
  }

  return sendJson(res, 404, { error: 'API endpoint not found' });
}

function serveStatic(req, res, pathname) {
  let relPath = pathname === '/' ? '/index.html' : pathname;
  // Normalize & prevent directory traversal
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(500);
      return res.end('Server error');
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    return handleApi(req, res, url.pathname);
  }
  return serveStatic(req, res, url.pathname);
});

server.listen(PORT, () => {
  console.log(`Game Arena server running at http://localhost:${PORT}`);
  console.log(`Admin PIN: ${ADMIN_PIN}`);
});
