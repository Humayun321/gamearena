// Static/GitHub Pages fallback backend using localStorage + BroadcastChannel
const STORAGE_KEY = 'game_arena_static_state_v1';
const ADMIN_PIN = 'admin123';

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
      status: 'idle',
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
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const init = createDefaultState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    return JSON.parse(raw);
  } catch {
    return createDefaultState();
  }
}

let subscribers = new Set();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('game_arena_sync') : null;

function buildPublicState(raw) {
  const catalogMap = new Map(raw.catalog.map((g) => [g.id, g]));
  const playlist = raw.playlist
    .map((item, idx) => {
      const game = catalogMap.get(item.gameId);
      if (!game) return null;
      return { serial: idx + 1, instanceId: item.instanceId, gameId: item.gameId, ...game };
    })
    .filter(Boolean);

  const leaderboard = Object.values(raw.players)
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
    session: raw.session,
    playlist,
    catalog: raw.catalog,
    leaderboard,
  };
}

function saveAndNotify(raw) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
  const pub = buildPublicState(raw);
  subscribers.forEach((cb) => cb(pub));
  if (channel) channel.postMessage(pub);
  return pub;
}

if (channel) {
  channel.onmessage = (e) => {
    subscribers.forEach((cb) => cb(e.data));
  };
}

window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY) {
    const pub = buildPublicState(loadState());
    subscribers.forEach((cb) => cb(pub));
  }
});

setInterval(() => {
  const raw = loadState();
  if (raw.session.status === 'active' && raw.session.endsAt && Date.now() >= raw.session.endsAt) {
    raw.session.status = 'ended';
    raw.session.endedAt = Date.now();
    saveAndNotify(raw);
  }
}, 500);

function recalcPlayer(player, playlist) {
  const valid = new Set(playlist.map((p) => p.instanceId));
  let total = 0;
  let done = 0;
  for (const [id, entry] of Object.entries(player.scores || {})) {
    if (!valid.has(id)) continue;
    total += Number(entry.score) || 0;
    if (entry.completed) done += 1;
  }
  player.totalScore = total;
  player.completedCount = done;
}

export function subscribeLocalState(cb) {
  subscribers.add(cb);
  return () => subscribers.delete(cb);
}

export function getLocalState() {
  return buildPublicState(loadState());
}

export async function localApiPost(url, body) {
  const raw = loadState();
  const requireAdmin = () => {
    if (!body || body.pin !== ADMIN_PIN) throw new Error('Invalid admin PIN');
  };
  const randId = () => Math.random().toString(36).slice(2, 10);

  if (url === '/api/player/join') {
    const name = String(body.name || '').trim().slice(0, 32);
    if (!name) throw new Error('Please enter your name');
    let pid = body.playerId && raw.players[body.playerId] ? body.playerId : null;
    if (!pid) {
      const existing = Object.values(raw.players).find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        pid = existing.id;
        existing.name = name;
      } else {
        pid = `p_${randId()}`;
        raw.players[pid] = { id: pid, name, joinedAt: Date.now(), scores: {}, totalScore: 0, completedCount: 0 };
      }
    } else {
      raw.players[pid].name = name;
    }
    const pub = saveAndNotify(raw);
    return { player: raw.players[pid], state: pub };
  }

  if (url === '/api/player/score') {
    const player = raw.players[body.playerId];
    if (!player) throw new Error('Player not found');
    if (raw.session.status !== 'active') throw new Error('Session is not active');
    const item = raw.playlist.find((p) => p.instanceId === body.instanceId);
    if (!item) throw new Error('Game not in playlist');
    const game = raw.catalog.find((g) => g.id === item.gameId);
    const maxPts = game ? game.maxPoints : 1000;
    const clamped = Math.max(0, Math.min(maxPts, Math.round(Number(body.score) || 0)));
    const prev = player.scores[body.instanceId] || { score: 0, completed: false };
    player.scores[body.instanceId] = {
      score: Math.max(prev.score, clamped),
      completed: Boolean(prev.completed || body.completed),
      updatedAt: Date.now(),
    };
    recalcPlayer(player, raw.playlist);
    saveAndNotify(raw);
    return { player };
  }

  if (url === '/api/admin/auth') {
    requireAdmin();
    return { ok: true };
  }

  if (url === '/api/admin/session/start') {
    requireAdmin();
    if (!raw.playlist.length) throw new Error('Add at least one game to the playlist before starting.');
    const duration = Math.max(15, Math.min(7200, Math.round(Number(body.durationSeconds) || 300)));
    for (const p of Object.values(raw.players)) {
      p.scores = {};
      p.totalScore = 0;
      p.completedCount = 0;
    }
    const now = Date.now();
    raw.session = { id: `sess_${now}`, status: 'active', durationSeconds: duration, startedAt: now, endsAt: now + duration * 1000, endedAt: null };
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/session/end') {
    requireAdmin();
    if (raw.session.status === 'active') {
      raw.session.status = 'ended';
      raw.session.endedAt = Date.now();
    }
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/session/reset') {
    requireAdmin();
    for (const p of Object.values(raw.players)) {
      p.scores = {};
      p.totalScore = 0;
      p.completedCount = 0;
    }
    raw.session = { id: `sess_${Date.now()}`, status: 'idle', durationSeconds: raw.session.durationSeconds || 300, startedAt: null, endsAt: null, endedAt: null };
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/players/clear') {
    requireAdmin();
    raw.players = {};
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/playlist/add') {
    requireAdmin();
    const game = raw.catalog.find((g) => g.id === body.gameId);
    if (!game) throw new Error('Game not found');
    raw.playlist.push({ instanceId: `inst_${game.id}_${randId()}`, gameId: game.id });
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/playlist/remove') {
    requireAdmin();
    raw.playlist = raw.playlist.filter((i) => i.instanceId !== body.instanceId);
    for (const p of Object.values(raw.players)) recalcPlayer(p, raw.playlist);
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/playlist/shuffle') {
    requireAdmin();
    for (let i = raw.playlist.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [raw.playlist[i], raw.playlist[j]] = [raw.playlist[j], raw.playlist[i]];
    }
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/playlist/move') {
    requireAdmin();
    const idx = raw.playlist.findIndex((i) => i.instanceId === body.instanceId);
    const target = body.direction === 'up' ? idx - 1 : idx + 1;
    if (idx !== -1 && target >= 0 && target < raw.playlist.length) {
      [raw.playlist[idx], raw.playlist[target]] = [raw.playlist[target], raw.playlist[idx]];
    }
    return { state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/catalog/add') {
    requireAdmin();
    const id = `custom_${randId()}`;
    const newGame = {
      id,
      type: body.type,
      title: String(body.title || '').trim().slice(0, 50),
      description: String(body.description || 'Custom arena challenge').trim().slice(0, 140),
      icon: String(body.icon || '🎮').slice(0, 4),
      maxPoints: Math.max(50, Math.min(1000, Math.round(Number(body.maxPoints) || 250))),
      isBuiltin: false,
      config: body.config || {},
    };
    raw.catalog.push(newGame);
    if (body.addToPlaylist !== false) {
      raw.playlist.push({ instanceId: `inst_${id}_${randId()}`, gameId: id });
    }
    return { game: newGame, state: saveAndNotify(raw) };
  }

  if (url === '/api/admin/catalog/remove') {
    requireAdmin();
    const t = raw.catalog.find((g) => g.id === body.gameId);
    if (!t || t.isBuiltin) throw new Error('Cannot remove built-in game');
    raw.catalog = raw.catalog.filter((g) => g.id !== body.gameId);
    raw.playlist = raw.playlist.filter((i) => i.gameId !== body.gameId);
    for (const p of Object.values(raw.players)) recalcPlayer(p, raw.playlist);
    return { state: saveAndNotify(raw) };
  }

  throw new Error('Unknown endpoint');
}
