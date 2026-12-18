import { mountGame } from './games.js';
import { getLocalState, localApiPost, subscribeLocalState } from './localBackend.js';

const $ = (id) => document.getElementById(id);

let useLocalBackend = false;
let appState = null;
let clockOffsetMs = 0;
let currentPlayer = {
  id: sessionStorage.getItem('arena_player_id') || null,
  name: sessionStorage.getItem('arena_player_name') || '',
};
let adminPin = sessionStorage.getItem('arena_admin_pin') || '';
let activeGameIndex = 0;
let lastRenderedSessionId = null;
let lastMountedKey = null;

// Per-session, per-game-instance state store so skipping & reversing preserves progress
const gameStatesBySession = {};

function getGameStateStore(sessionId, instanceId) {
  if (!gameStatesBySession[sessionId]) gameStatesBySession[sessionId] = {};
  if (!gameStatesBySession[sessionId][instanceId]) gameStatesBySession[sessionId][instanceId] = {};
  return gameStatesBySession[sessionId][instanceId];
}

function formatTime(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function apiPost(url, payload) {
  if (useLocalBackend) {
    return localApiPost(url, payload);
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// ==========================================
// TIMER LOOP
// ==========================================
function updateTimerUI() {
  if (!appState) return;
  const { session } = appState;
  const pill = $('timerPill');
  const val = $('timerValue');

  pill.classList.remove('active', 'urgent');

  if (session.status === 'idle') {
    val.textContent = formatTime(session.durationSeconds || 300);
    $('sessionStatusText').textContent = 'Waiting for Admin to start session';
  } else if (session.status === 'active') {
    const nowServer = Date.now() + clockOffsetMs;
    const remainingSec = Math.max(0, Math.ceil((session.endsAt - nowServer) / 1000));
    val.textContent = formatTime(remainingSec);
    pill.classList.add('active');
    if (remainingSec <= 15) pill.classList.add('urgent');
    $('sessionStatusText').textContent = 'Session Live';
  } else {
    val.textContent = '00:00';
    $('sessionStatusText').textContent = 'Session Ended';
  }
}

setInterval(updateTimerUI, 250);

// ==========================================
// VIEW ROUTING & RENDERING
// ==========================================
function showOnlyView(viewId) {
  ['viewJoin', 'viewLobby', 'viewArena', 'viewLeaderboard'].forEach((id) => {
    $(id).classList.toggle('hidden', id !== viewId);
  });
}

function getCurrentPlayerRecord() {
  if (!appState || !currentPlayer.id) return null;
  return appState.leaderboard.find((p) => p.id === currentPlayer.id) || null;
}

function renderApp() {
  if (!appState) return;
  updateTimerUI();

  // Verify if stored playerId still exists on server
  const me = getCurrentPlayerRecord();
  if (currentPlayer.id && !me) {
    currentPlayer = { id: null, name: '' };
    sessionStorage.removeItem('arena_player_id');
    sessionStorage.removeItem('arena_player_name');
  }

  // Update topbar player chip
  if (me) {
    $('playerChip').classList.remove('hidden');
    $('playerChipName').textContent = me.name;
    $('playerChipScore').textContent = `${me.totalScore} pts`;
  } else {
    $('playerChip').classList.add('hidden');
  }

  const { session } = appState;

  if (session.status === 'ended') {
    lastMountedKey = null;
    showOnlyView('viewLeaderboard');
    renderLeaderboard();
  } else if (!me) {
    lastMountedKey = null;
    showOnlyView('viewJoin');
  } else if (session.status === 'idle') {
    lastMountedKey = null;
    showOnlyView('viewLobby');
    renderLobby();
  } else if (session.status === 'active') {
    if (lastRenderedSessionId !== session.id) {
      lastRenderedSessionId = session.id;
      activeGameIndex = 0;
      lastMountedKey = null;
    }
    showOnlyView('viewArena');
    renderArena(me);
  }

  if (!$('adminModal').classList.contains('hidden') && adminPin) {
    renderAdminDashboard();
  }
}

function renderLobby() {
  const { session, playlist, leaderboard } = appState;
  $('lobbyDuration').textContent = formatTime(session.durationSeconds || 300);
  $('lobbyGameCount').textContent = String(playlist.length);
  $('lobbyPlayerCount').textContent = String(leaderboard.length);

  const ol = $('lobbyPlaylist');
  ol.innerHTML = '';
  if (playlist.length === 0) {
    ol.innerHTML = '<li class="muted">No games queued yet.</li>';
  } else {
    playlist.forEach((g) => {
      const li = document.createElement('li');
      li.textContent = `${g.icon} ${g.title} (${g.maxPoints} pts)`;
      ol.appendChild(li);
    });
  }

  const ul = $('lobbyPlayers');
  ul.innerHTML = '';
  leaderboard.forEach((p) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${escapeHtml(p.name)}</span><span class="muted">${p.id === currentPlayer.id ? 'You' : 'Ready'}</span>`;
    ul.appendChild(li);
  });
}

function renderArena(me) {
  const playlist = appState.playlist;
  if (!playlist.length) {
    $('gameMount').innerHTML = '<p class="muted">No games in playlist.</p>';
    return;
  }
  if (activeGameIndex >= playlist.length) activeGameIndex = playlist.length - 1;
  if (activeGameIndex < 0) activeGameIndex = 0;

  // Render stepper
  const stepper = $('gameStepper');
  stepper.innerHTML = '';
  playlist.forEach((g, idx) => {
    const pScore = me.scores?.[g.instanceId];
    const btn = document.createElement('button');
    btn.className = 'step-pill';
    if (idx === activeGameIndex) btn.classList.add('active');
    if (pScore?.completed) btn.classList.add('completed');

    const statusBadge = pScore?.completed
      ? `✓ ${pScore.score}`
      : pScore?.score
      ? `${pScore.score} pts`
      : 'Open';
    btn.innerHTML = `<span>#${idx + 1} ${g.icon} ${escapeHtml(g.title)}</span><span class="step-badge">${statusBadge}</span>`;
    btn.onclick = () => {
      activeGameIndex = idx;
      renderArena(getCurrentPlayerRecord() || me);
    };
    stepper.appendChild(btn);
  });

  $('prevGameBtn').disabled = activeGameIndex === 0;
  $('nextGameBtn').disabled = activeGameIndex === playlist.length - 1;

  const game = playlist[activeGameIndex];
  $('gameSerialBadge').textContent = `Game ${activeGameIndex + 1} of ${playlist.length}`;
  $('gameTitle').textContent = `${game.icon} ${game.title}`;
  $('gameDesc').textContent = game.description;
  const myGameScore = me.scores?.[game.instanceId]?.score || 0;
  $('currentGameScore').textContent = String(myGameScore);

  const mountKey = `${appState.session.id}:${game.instanceId}`;
  if (lastMountedKey !== mountKey) {
    lastMountedKey = mountKey;
    const stateStore = getGameStateStore(appState.session.id, game.instanceId);
    mountGame($('gameMount'), game, stateStore, async (score, completed) => {
      $('currentGameScore').textContent = String(score);
      try {
        await apiPost('/api/player/score', {
          playerId: currentPlayer.id,
          instanceId: game.instanceId,
          score,
          completed,
        });
      } catch (err) {
        console.error('Score submit error:', err);
      }
    });
  }
}

function renderLeaderboard() {
  const { leaderboard, playlist } = appState;
  const podium = $('lbPodium');
  const tbody = $('lbTableBody');
  podium.innerHTML = '';
  tbody.innerHTML = '';

  const medals = ['🥇', '🥈', '🥉'];
  leaderboard.slice(0, 3).forEach((p, idx) => {
    const card = document.createElement('div');
    card.className = `podium-card rank-${idx + 1}`;
    card.innerHTML = `
      <div class="podium-medal">${medals[idx]}</div>
      <div class="podium-name">${escapeHtml(p.name)}</div>
      <div class="podium-pts">${p.totalScore} pts</div>
      <div class="muted" style="font-size:0.8rem;">${p.completedCount} / ${playlist.length} completed</div>
    `;
    podium.appendChild(card);
  });

  if (leaderboard.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="muted">No players participated in this session.</td></tr>';
    return;
  }

  leaderboard.forEach((p, idx) => {
    const breakdown = playlist
      .map((g) => {
        const s = p.scores?.[g.instanceId]?.score || 0;
        return `${g.icon} ${s}`;
      })
      .join('  •  ');

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>#${idx + 1}</strong></td>
      <td>${escapeHtml(p.name)} ${p.id === currentPlayer.id ? '<span class="muted">(You)</span>' : ''}</td>
      <td>${p.completedCount} / ${playlist.length}</td>
      <td class="muted" style="font-size:0.85rem;">${breakdown || '—'}</td>
      <td><strong>${p.totalScore}</strong></td>
    `;
    tbody.appendChild(tr);
  });
}

// ==========================================
// PLAYER ACTIONS
// ==========================================
$('joinForm').onsubmit = async (e) => {
  e.preventDefault();
  $('joinError').classList.add('hidden');
  const name = $('playerNameInput').value.trim();
  if (!name) return;
  try {
    const res = await apiPost('/api/player/join', { name, playerId: currentPlayer.id });
    currentPlayer = { id: res.player.id, name: res.player.name };
    sessionStorage.setItem('arena_player_id', currentPlayer.id);
    sessionStorage.setItem('arena_player_name', currentPlayer.name);
    appState = res.state;
    renderApp();
  } catch (err) {
    $('joinError').textContent = err.message;
    $('joinError').classList.remove('hidden');
  }
};

$('prevGameBtn').onclick = () => {
  if (activeGameIndex > 0) {
    activeGameIndex--;
    renderApp();
  }
};

$('nextGameBtn').onclick = () => {
  if (appState && activeGameIndex < appState.playlist.length - 1) {
    activeGameIndex++;
    renderApp();
  }
};

// ==========================================
// ADMIN PANEL
// ==========================================
$('openAdminBtn').onclick = () => {
  $('adminModal').classList.remove('hidden');
  if (adminPin) {
    $('adminAuthGate').classList.add('hidden');
    $('adminDashboard').classList.remove('hidden');
    renderAdminDashboard();
  } else {
    $('adminAuthGate').classList.remove('hidden');
    $('adminDashboard').classList.add('hidden');
  }
};

const closeAdmin = () => $('adminModal').classList.add('hidden');
$('closeAdminBtn').onclick = closeAdmin;
$('closeAdminBackdrop').onclick = closeAdmin;

$('adminAuthForm').onsubmit = async (e) => {
  e.preventDefault();
  $('adminAuthError').classList.add('hidden');
  const pin = $('adminPinInput').value;
  try {
    await apiPost('/api/admin/auth', { pin });
    adminPin = pin;
    sessionStorage.setItem('arena_admin_pin', pin);
    $('adminAuthGate').classList.add('hidden');
    $('adminDashboard').classList.remove('hidden');
    renderAdminDashboard();
  } catch (err) {
    $('adminAuthError').textContent = err.message;
    $('adminAuthError').classList.remove('hidden');
  }
};

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.onclick = () => {
    const sec = Number(btn.dataset.sec);
    $('adminDurMin').value = Math.floor(sec / 60);
    $('adminDurSec').value = sec % 60;
  };
});

function showAdminMsg(msg, isError = false) {
  const el = $('adminStatusMsg');
  el.textContent = msg;
  el.className = isError ? 'error-msg' : 'info-msg';
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3000);
}

$('adminStartBtn').onclick = async () => {
  const mins = Number($('adminDurMin').value) || 0;
  const secs = Number($('adminDurSec').value) || 0;
  const durationSeconds = mins * 60 + secs;
  try {
    const res = await apiPost('/api/admin/session/start', { pin: adminPin, durationSeconds });
    appState = res.state;
    showAdminMsg('Session activated!');
    renderApp();
  } catch (err) {
    showAdminMsg(err.message, true);
  }
};

$('adminEndBtn').onclick = async () => {
  try {
    const res = await apiPost('/api/admin/session/end', { pin: adminPin });
    appState = res.state;
    showAdminMsg('Session ended — leaderboard displayed.');
    renderApp();
  } catch (err) {
    showAdminMsg(err.message, true);
  }
};

$('adminResetBtn').onclick = async () => {
  try {
    const res = await apiPost('/api/admin/session/reset', { pin: adminPin });
    appState = res.state;
    showAdminMsg('Session reset to lobby.');
    renderApp();
  } catch (err) {
    showAdminMsg(err.message, true);
  }
};

$('adminClearPlayersBtn').onclick = async () => {
  try {
    const res = await apiPost('/api/admin/players/clear', { pin: adminPin });
    appState = res.state;
    showAdminMsg('Players cleared.');
    renderApp();
  } catch (err) {
    showAdminMsg(err.message, true);
  }
};

$('adminShuffleBtn').onclick = async () => {
  try {
    const res = await apiPost('/api/admin/playlist/shuffle', { pin: adminPin });
    appState = res.state;
    renderApp();
  } catch (err) {
    showAdminMsg(err.message, true);
  }
};

function renderNewGameConfig() {
  const type = $('newGameType').value;
  const area = $('newGameConfigArea');
  if (type === 'wordfind') {
    area.innerHTML = `<input type="text" id="cfgWords" class="input" placeholder="Comma-separated words (e.g. SUN,MOON,MARS,STAR)" />`;
  } else if (type === 'scramble') {
    area.innerHTML = `<input type="text" id="cfgScrambleWords" class="input" placeholder="Comma-separated words (e.g. TIGER,EAGLE,SHARK)" />`;
  } else if (type === 'quiz') {
    area.innerHTML = `<textarea id="cfgQuizJson" class="input" rows="3" placeholder="Question | Opt1, Opt2, Opt3, Opt4 | CorrectIndex(0-3) (one per line)"></textarea>`;
  } else if (type === 'sudoku') {
    area.innerHTML = `
      <select id="cfgSudokuSize" class="input">
        <option value="6">6×6 Grid (Fast)</option>
        <option value="9">9×9 Grid (Classic)</option>
      </select>`;
  } else {
    area.innerHTML = '';
  }
}
$('newGameType').onchange = renderNewGameConfig;
renderNewGameConfig();

$('createGameForm').onsubmit = async (e) => {
  e.preventDefault();
  const type = $('newGameType').value;
  const title = $('newGameTitle').value.trim();
  const icon = $('newGameIcon').value.trim() || '🎮';
  const maxPoints = Number($('newGamePoints').value) || 250;
  const description = $('newGameDesc').value.trim() || `Custom ${type} challenge`;
  let config = {};

  if (type === 'wordfind') {
    const raw = ($('cfgWords')?.value || '').trim();
    const words = raw ? raw.split(',').map((w) => w.trim()).filter(Boolean) : ['ALPHA', 'BRAVO', 'DELTA', 'OMEGA'];
    config = { gridSize: 10, words };
  } else if (type === 'scramble') {
    const raw = ($('cfgScrambleWords')?.value || '').trim();
    const words = (raw ? raw.split(',') : ['CYBER', 'PIXEL', 'LASER'])
      .map((w) => w.trim())
      .filter(Boolean)
      .map((w) => ({ word: w, hint: 'Custom word' }));
    config = { words };
  } else if (type === 'quiz') {
    const lines = ($('cfgQuizJson')?.value || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const questions = lines.map((line) => {
      const [q, optsRaw, ansRaw] = line.split('|').map((s) => s.trim());
      const options = (optsRaw || 'A,B,C,D').split(',').map((o) => o.trim());
      return { q: q || 'Question?', options, answer: Number(ansRaw) || 0 };
    });
    config = { questions };
  } else if (type === 'sudoku') {
    config = { size: Number($('cfgSudokuSize')?.value) || 6 };
  }

  try {
    const res = await apiPost('/api/admin/catalog/add', {
      pin: adminPin,
      title,
      type,
      icon,
      maxPoints,
      description,
      config,
      addToPlaylist: true,
    });
    appState = res.state;
    $('createGameForm').reset();
    renderNewGameConfig();
    showAdminMsg(`Added "${title}" to catalog & playlist!`);
    renderApp();
  } catch (err) {
    showAdminMsg(err.message, true);
  }
};

function renderAdminDashboard() {
  if (!appState) return;
  const pl = $('adminPlaylist');
  pl.innerHTML = '';
  appState.playlist.forEach((item, idx) => {
    const li = document.createElement('li');
    li.className = 'admin-item';
    li.innerHTML = `<span><strong>#${idx + 1}</strong> ${item.icon} ${escapeHtml(item.title)}</span>`;
    const acts = document.createElement('div');
    acts.className = 'admin-item-actions';

    const up = document.createElement('button');
    up.className = 'btn btn-ghost btn-xs';
    up.textContent = '↑';
    up.disabled = idx === 0;
    up.onclick = async () => {
      const res = await apiPost('/api/admin/playlist/move', { pin: adminPin, instanceId: item.instanceId, direction: 'up' });
      appState = res.state;
      renderApp();
    };

    const down = document.createElement('button');
    down.className = 'btn btn-ghost btn-xs';
    down.textContent = '↓';
    down.disabled = idx === appState.playlist.length - 1;
    down.onclick = async () => {
      const res = await apiPost('/api/admin/playlist/move', { pin: adminPin, instanceId: item.instanceId, direction: 'down' });
      appState = res.state;
      renderApp();
    };

    const rem = document.createElement('button');
    rem.className = 'btn btn-danger btn-xs';
    rem.textContent = '✕';
    rem.onclick = async () => {
      const res = await apiPost('/api/admin/playlist/remove', { pin: adminPin, instanceId: item.instanceId });
      appState = res.state;
      renderApp();
    };

    acts.append(up, down, rem);
    li.appendChild(acts);
    pl.appendChild(li);
  });

  const cat = $('adminCatalog');
  cat.innerHTML = '';
  appState.catalog.forEach((g) => {
    const li = document.createElement('li');
    li.className = 'admin-item';
    li.innerHTML = `<span>${g.icon} ${escapeHtml(g.title)} <span class="muted">(${g.type})</span></span>`;
    const acts = document.createElement('div');
    acts.className = 'admin-item-actions';

    const addBtn = document.createElement('button');
    addBtn.className = 'btn btn-primary btn-xs';
    addBtn.textContent = '+ Queue';
    addBtn.onclick = async () => {
      const res = await apiPost('/api/admin/playlist/add', { pin: adminPin, gameId: g.id });
      appState = res.state;
      renderApp();
    };
    acts.appendChild(addBtn);

    if (!g.isBuiltin) {
      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-danger btn-xs';
      delBtn.textContent = '🗑';
      delBtn.onclick = async () => {
        const res = await apiPost('/api/admin/catalog/remove', { pin: adminPin, gameId: g.id });
        appState = res.state;
        renderApp();
      };
      acts.appendChild(delBtn);
    }

    li.appendChild(acts);
    cat.appendChild(li);
  });

  const lp = $('adminLivePlayers');
  lp.innerHTML = '';
  if (appState.leaderboard.length === 0) {
    lp.innerHTML = '<span class="muted">No players joined yet.</span>';
  } else {
    appState.leaderboard.forEach((p) => {
      const chip = document.createElement('div');
      chip.className = 'player-chip';
      chip.innerHTML = `<span>${escapeHtml(p.name)}</span><span class="player-chip-score">${p.totalScore} pts</span>`;
      lp.appendChild(chip);
    });
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==========================================
// REAL-TIME SSE CONNECTION
// ==========================================
function connectSSE() {
  const es = new EventSource('/api/events');
  es.addEventListener('state', (e) => {
    const incoming = JSON.parse(e.data);
    clockOffsetMs = incoming.serverTime - Date.now();
    appState = incoming;
    renderApp();
  });
  es.onerror = () => {
    // Browser auto-reconnects EventSource
  };
}

// Initial bootstrap (try Node API first, fallback to static localStorage backend for GitHub Pages)
fetch('/api/state')
  .then((r) => {
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.includes('application/json')) throw new Error('No API server');
    return r.json();
  })
  .then((initial) => {
    clockOffsetMs = initial.serverTime - Date.now();
    appState = initial;
    renderApp();
    connectSSE();
  })
  .catch(() => {
    useLocalBackend = true;
    appState = getLocalState();
    clockOffsetMs = 0;
    renderApp();
    subscribeLocalState((incoming) => {
      appState = incoming;
      renderApp();
    });
  });
