// Game Registry & Engines
// Each engine receives (container, game, stateStore, reportScore)
// stateStore is a persistent object for this instanceId so skipping & returning preserves progress!

function shuffleArr(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ==========================================
// 1. SUDOKU ENGINE (6x6 or 9x9)
// ==========================================
function generateSudoku(size = 6) {
  const boxRows = size === 9 ? 3 : 2;
  const boxCols = 3;
  const board = Array.from({ length: size }, () => Array(size).fill(0));
  const nums = Array.from({ length: size }, (_, i) => i + 1);

  function isValid(r, c, val) {
    for (let i = 0; i < size; i++) {
      if (board[r][i] === val || board[i][c] === val) return false;
    }
    const br = Math.floor(r / boxRows) * boxRows;
    const bc = Math.floor(c / boxCols) * boxCols;
    for (let r2 = br; r2 < br + boxRows; r2++) {
      for (let c2 = bc; c2 < bc + boxCols; c2++) {
        if (board[r2][c2] === val) return false;
      }
    }
    return true;
  }

  function solve(pos = 0) {
    if (pos === size * size) return true;
    const r = Math.floor(pos / size);
    const c = pos % size;
    for (const val of shuffleArr(nums)) {
      if (isValid(r, c, val)) {
        board[r][c] = val;
        if (solve(pos + 1)) return true;
        board[r][c] = 0;
      }
    }
    return false;
  }

  solve();
  const solution = board.map((row) => [...row]);
  const puzzle = board.map((row) => [...row]);

  const removeCount = size === 9 ? 42 : 18;
  const positions = shuffleArr(Array.from({ length: size * size }, (_, i) => i));
  for (let i = 0; i < removeCount; i++) {
    const r = Math.floor(positions[i] / size);
    const c = positions[i] % size;
    puzzle[r][c] = 0;
  }
  return { size, boxRows, boxCols, puzzle, solution };
}

function mountSudoku(container, game, stateStore, reportScore) {
  const size = game.config?.size === 9 ? 9 : 6;
  if (!stateStore.initialized) {
    const gen = generateSudoku(size);
    stateStore.initialized = true;
    stateStore.size = gen.size;
    stateStore.boxRows = gen.boxRows;
    stateStore.boxCols = gen.boxCols;
    stateStore.puzzle = gen.puzzle;
    stateStore.solution = gen.solution;
    stateStore.userGrid = gen.puzzle.map((r) => [...r]);
    stateStore.checked = false;
    stateStore.completed = false;
  }

  const render = () => {
    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'sudoku-wrap';

    const grid = document.createElement('div');
    grid.className = 'sudoku-grid';
    grid.style.gridTemplateColumns = `repeat(${stateStore.size}, 48px)`;

    let totalBlanks = 0;
    let correctCount = 0;

    for (let r = 0; r < stateStore.size; r++) {
      for (let c = 0; c < stateStore.size; c++) {
        const given = stateStore.puzzle[r][c] !== 0;
        const val = stateStore.userGrid[r][c];
        if (!given) {
          totalBlanks++;
          if (val === stateStore.solution[r][c]) correctCount++;
        }

        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.maxLength = 1;
        input.className = 'sudoku-cell';
        if ((c + 1) % stateStore.boxCols === 0 && c + 1 < stateStore.size) {
          input.classList.add('box-right');
        }
        if ((r + 1) % stateStore.boxRows === 0 && r + 1 < stateStore.size) {
          input.classList.add('box-bottom');
        }

        if (given) {
          input.value = String(val);
          input.readOnly = true;
          input.classList.add('given');
        } else {
          input.value = val ? String(val) : '';
          if (stateStore.checked && val) {
            input.classList.add(val === stateStore.solution[r][c] ? 'correct' : 'wrong');
          }
          input.addEventListener('input', (e) => {
            const cleaned = e.target.value.replace(/[^1-9]/g, '');
            const num = cleaned ? Number(cleaned[0]) : 0;
            if (num > stateStore.size) {
              e.target.value = val ? String(val) : '';
              return;
            }
            stateStore.userGrid[r][c] = num;
            stateStore.checked = false;
            evaluateProgress();
          });
        }
        grid.appendChild(input);
      }
    }

    const controls = document.createElement('div');
    controls.style.display = 'flex';
    controls.style.gap = '0.65rem';
    controls.style.flexWrap = 'wrap';
    controls.style.justifyContent = 'center';

    const checkBtn = document.createElement('button');
    checkBtn.className = 'btn btn-secondary btn-sm';
    checkBtn.textContent = 'Check Entries';
    checkBtn.onclick = () => {
      stateStore.checked = true;
      render();
    };

    const status = document.createElement('div');
    status.className = 'muted';
    status.style.width = '100%';
    status.style.textAlign = 'center';
    status.textContent = stateStore.completed
      ? '✅ Puzzle Solved! Full points awarded.'
      : `Filled ${correctCount} / ${totalBlanks} cells accurately.`;

    controls.appendChild(checkBtn);
    wrap.appendChild(grid);
    wrap.appendChild(controls);
    wrap.appendChild(status);
    container.appendChild(wrap);
  };

  function evaluateProgress() {
    let totalBlanks = 0;
    let correctCount = 0;
    for (let r = 0; r < stateStore.size; r++) {
      for (let c = 0; c < stateStore.size; c++) {
        if (stateStore.puzzle[r][c] === 0) {
          totalBlanks++;
          if (stateStore.userGrid[r][c] === stateStore.solution[r][c]) {
            correctCount++;
          }
        }
      }
    }
    const solved = correctCount === totalBlanks;
    stateStore.completed = solved;
    const partial = Math.round((correctCount / totalBlanks) * game.maxPoints);
    reportScore(partial, solved);
    if (solved) render();
  }

  render();
}

// ==========================================
// 2. WORD FIND ENGINE
// ==========================================
function generateWordFind(gridSize = 10, wordsInput = []) {
  const words = (wordsInput.length ? wordsInput : ['CODE', 'GAME', 'PUZZLE', 'ARENA', 'TIMER'])
    .map((w) => w.toUpperCase().replace(/[^A-Z]/g, ''))
    .filter((w) => w.length >= 3 && w.length <= gridSize);

  const grid = Array.from({ length: gridSize }, () => Array(gridSize).fill(''));
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [0, -1],
    [-1, 0],
  ];
  const placedWords = [];

  for (const word of words) {
    let placed = false;
    for (let attempt = 0; attempt < 80 && !placed; attempt++) {
      const [dr, dc] = dirs[Math.floor(Math.random() * dirs.length)];
      const r0 = Math.floor(Math.random() * gridSize);
      const c0 = Math.floor(Math.random() * gridSize);
      const rEnd = r0 + dr * (word.length - 1);
      const cEnd = c0 + dc * (word.length - 1);
      if (rEnd < 0 || rEnd >= gridSize || cEnd < 0 || cEnd >= gridSize) continue;

      let fits = true;
      for (let i = 0; i < word.length; i++) {
        const ch = grid[r0 + dr * i][c0 + dc * i];
        if (ch !== '' && ch !== word[i]) {
          fits = false;
          break;
        }
      }
      if (fits) {
        for (let i = 0; i < word.length; i++) {
          grid[r0 + dr * i][c0 + dc * i] = word[i];
        }
        placedWords.push(word);
        placed = true;
      }
    }
  }

  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      if (!grid[r][c]) {
        grid[r][c] = letters[Math.floor(Math.random() * letters.length)];
      }
    }
  }

  return { gridSize, grid, words: placedWords };
}

function mountWordFind(container, game, stateStore, reportScore) {
  if (!stateStore.initialized) {
    const rawWords = game.config?.words || ['PLANET', 'GALAXY', 'ROCKET', 'COMET', 'ORBIT', 'STAR'];
    const gen = generateWordFind(game.config?.gridSize || 10, rawWords);
    stateStore.initialized = true;
    stateStore.gridSize = gen.gridSize;
    stateStore.grid = gen.grid;
    stateStore.words = gen.words;
    stateStore.foundWords = [];
    stateStore.foundCells = {}; // "r,c": true
    stateStore.startCell = null;
  }

  function getLineCells(r1, c1, r2, c2) {
    const dr = r2 - r1;
    const dc = c2 - c1;
    const steps = Math.max(Math.abs(dr), Math.abs(dc));
    if (steps === 0) return [[r1, c1]];
    if (dr !== 0 && dc !== 0 && Math.abs(dr) !== Math.abs(dc)) return null;
    const stepR = dr === 0 ? 0 : dr / Math.abs(dr);
    const stepC = dc === 0 ? 0 : dc / Math.abs(dc);
    const cells = [];
    for (let i = 0; i <= steps; i++) {
      cells.push([r1 + stepR * i, c1 + stepC * i]);
    }
    return cells;
  }

  const render = () => {
    container.innerHTML = '';
    const layout = document.createElement('div');
    layout.className = 'wordfind-layout';

    const gridEl = document.createElement('div');
    gridEl.className = 'wordfind-grid';
    gridEl.style.gridTemplateColumns = `repeat(${stateStore.gridSize}, 36px)`;

    for (let r = 0; r < stateStore.gridSize; r++) {
      for (let c = 0; c < stateStore.gridSize; c++) {
        const cell = document.createElement('div');
        cell.className = 'wf-cell';
        cell.textContent = stateStore.grid[r][c];
        const key = `${r},${c}`;
        if (stateStore.foundCells[key]) cell.classList.add('found');
        if (stateStore.startCell && stateStore.startCell[0] === r && stateStore.startCell[1] === c) {
          cell.classList.add('selected');
        }

        cell.onclick = () => {
          if (!stateStore.startCell) {
            stateStore.startCell = [r, c];
            render();
            return;
          }
          const [sr, sc] = stateStore.startCell;
          const line = getLineCells(sr, sc, r, c);
          stateStore.startCell = null;
          if (line) {
            const word = line.map(([lr, lc]) => stateStore.grid[lr][lc]).join('');
            const rev = word.split('').reverse().join('');
            const matched = stateStore.words.find(
              (w) => (w === word || w === rev) && !stateStore.foundWords.includes(w)
            );
            if (matched) {
              stateStore.foundWords.push(matched);
              for (const [lr, lc] of line) {
                stateStore.foundCells[`${lr},${lc}`] = true;
              }
              const done = stateStore.foundWords.length === stateStore.words.length;
              const pts = Math.round((stateStore.foundWords.length / stateStore.words.length) * game.maxPoints);
              reportScore(pts, done);
            }
          }
          render();
        };
        gridEl.appendChild(cell);
      }
    }

    const side = document.createElement('div');
    side.className = 'wf-words';
    const hint = document.createElement('div');
    hint.className = 'muted';
    hint.style.fontSize = '0.82rem';
    hint.textContent = 'Click first letter, then last letter of a word:';
    side.appendChild(hint);

    for (const w of stateStore.words) {
      const item = document.createElement('div');
      item.className = 'wf-word';
      if (stateStore.foundWords.includes(w)) item.classList.add('found');
      item.textContent = w;
      side.appendChild(item);
    }

    layout.appendChild(gridEl);
    layout.appendChild(side);
    container.appendChild(layout);
  };

  render();
}

// ==========================================
// 3. MEMORY MATCH ENGINE
// ==========================================
function mountMemory(container, game, stateStore, reportScore) {
  const emojis = ['🚀', '🌟', '🔥', '💎', '🎯', '⚡', '🍀', '🎲', '🎨', '🧠'];
  const pairs = Math.min(emojis.length, game.config?.pairs || 8);

  if (!stateStore.initialized) {
    const deck = shuffleArr([...emojis.slice(0, pairs), ...emojis.slice(0, pairs)]);
    stateStore.initialized = true;
    stateStore.deck = deck;
    stateStore.matched = Array(deck.length).fill(false);
    stateStore.flipped = [];
    stateStore.moves = 0;
    stateStore.locked = false;
  }

  const render = () => {
    container.innerHTML = '';
    const info = document.createElement('div');
    info.style.textAlign = 'center';
    info.style.marginBottom = '0.85rem';
    const matchedPairs = stateStore.matched.filter(Boolean).length / 2;
    info.textContent = `Pairs Found: ${matchedPairs} / ${pairs}  •  Moves: ${stateStore.moves}`;
    container.appendChild(info);

    const grid = document.createElement('div');
    grid.className = 'memory-grid';

    stateStore.deck.forEach((symbol, idx) => {
      const btn = document.createElement('button');
      btn.className = 'mem-card';
      const isFlipped = stateStore.flipped.includes(idx) || stateStore.matched[idx];
      if (stateStore.matched[idx]) btn.classList.add('matched');
      btn.textContent = isFlipped ? symbol : '❓';

      btn.onclick = () => {
        if (stateStore.locked || isFlipped) return;
        stateStore.flipped.push(idx);
        render();

        if (stateStore.flipped.length === 2) {
          stateStore.moves++;
          const [a, b] = stateStore.flipped;
          if (stateStore.deck[a] === stateStore.deck[b]) {
            stateStore.matched[a] = true;
            stateStore.matched[b] = true;
            stateStore.flipped = [];
            const foundPairs = stateStore.matched.filter(Boolean).length / 2;
            const done = foundPairs === pairs;
            const efficiencyBonus = done ? Math.max(0, 40 - stateStore.moves) : 0;
            const pts = Math.min(
              game.maxPoints,
              Math.round((foundPairs / pairs) * (game.maxPoints - 20)) + (done ? 20 + efficiencyBonus : 0)
            );
            reportScore(pts, done);
            render();
          } else {
            stateStore.locked = true;
            setTimeout(() => {
              stateStore.flipped = [];
              stateStore.locked = false;
              render();
            }, 650);
          }
        }
      };
      grid.appendChild(btn);
    });
    container.appendChild(grid);
  };

  render();
}

// ==========================================
// 4. QUICK MATH SPRINT ENGINE
// ==========================================
function mountMath(container, game, stateStore, reportScore) {
  const total = game.config?.totalQuestions || 10;
  if (!stateStore.initialized) {
    stateStore.initialized = true;
    stateStore.questions = Array.from({ length: total }, () => {
      const ops = ['+', '-', '×'];
      const op = ops[Math.floor(Math.random() * ops.length)];
      let a = Math.floor(Math.random() * 18) + 3;
      let b = Math.floor(Math.random() * 12) + 2;
      if (op === '-' && b > a) [a, b] = [b, a];
      const ans = op === '+' ? a + b : op === '-' ? a - b : a * b;
      return { text: `${a} ${op} ${b} = ?`, ans };
    });
    stateStore.index = 0;
    stateStore.correct = 0;
  }

  const render = () => {
    container.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'math-box';

    if (stateStore.index >= total) {
      box.innerHTML = `<h3>⚡ Sprint Complete!</h3><p class="muted">You answered ${stateStore.correct} of ${total} correctly.</p>`;
      container.appendChild(box);
      return;
    }

    const q = stateStore.questions[stateStore.index];
    box.innerHTML = `
      <div class="muted">Question ${stateStore.index + 1} of ${total} • Correct: ${stateStore.correct}</div>
      <h2 style="font-size:2.2rem; margin:1rem 0;">${q.text}</h2>
    `;
    const form = document.createElement('form');
    form.className = 'inline-form';
    form.style.margin = '0 auto';
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'input input-lg';
    input.placeholder = 'Answer...';
    input.required = true;
    const btn = document.createElement('button');
    btn.type = 'submit';
    btn.className = 'btn btn-primary btn-lg';
    btn.textContent = 'Submit';
    form.appendChild(input);
    form.appendChild(btn);

    form.onsubmit = (e) => {
      e.preventDefault();
      if (Number(input.value) === q.ans) {
        stateStore.correct++;
      }
      stateStore.index++;
      const done = stateStore.index >= total;
      const pts = Math.round((stateStore.correct / total) * game.maxPoints);
      reportScore(pts, done);
      render();
    };
    box.appendChild(form);
    container.appendChild(box);
    input.focus();
  };

  render();
}

// ==========================================
// 5. WORD SCRAMBLE ENGINE
// ==========================================
function scrambleWord(w) {
  const letters = w.split('');
  for (let i = 0; i < 6; i++) {
    const s = shuffleArr(letters).join('');
    if (s !== w) return s;
  }
  return letters.reverse().join('');
}

function mountScramble(container, game, stateStore, reportScore) {
  const list = game.config?.words?.length
    ? game.config.words
    : [
        { word: 'PUZZLE', hint: 'A brain teaser' },
        { word: 'ARENA', hint: 'Where players compete' },
        { word: 'TROPHY', hint: 'Winner prize' },
      ];

  if (!stateStore.initialized) {
    stateStore.initialized = true;
    stateStore.items = list.map((item) => ({
      word: item.word.toUpperCase(),
      hint: item.hint || '',
      scrambled: scrambleWord(item.word.toUpperCase()),
    }));
    stateStore.index = 0;
    stateStore.solved = 0;
    stateStore.feedback = '';
  }

  const render = () => {
    container.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'scramble-box';

    if (stateStore.index >= stateStore.items.length) {
      box.innerHTML = `<h3>🔤 All Words Completed!</h3><p class="muted">Solved ${stateStore.solved} / ${stateStore.items.length}</p>`;
      container.appendChild(box);
      return;
    }

    const curr = stateStore.items[stateStore.index];
    box.innerHTML = `
      <div class="muted">Word ${stateStore.index + 1} of ${stateStore.items.length}</div>
      <h2 style="font-size:2.1rem; letter-spacing:0.25em; margin:0.9rem 0;">${curr.scrambled}</h2>
      <p class="muted">Hint: ${curr.hint || 'Unscramble the letters'}</p>
    `;

    const form = document.createElement('form');
    form.className = 'inline-form';
    form.style.margin = '0 auto';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'input';
    input.placeholder = 'Type the word...';
    input.autocomplete = 'off';
    input.required = true;
    const submitBtn = document.createElement('button');
    submitBtn.className = 'btn btn-primary';
    submitBtn.textContent = 'Check';

    const skipWordBtn = document.createElement('button');
    skipWordBtn.type = 'button';
    skipWordBtn.className = 'btn btn-secondary';
    skipWordBtn.textContent = 'Pass';
    skipWordBtn.onclick = () => {
      stateStore.feedback = '';
      stateStore.index++;
      const done = stateStore.index >= stateStore.items.length;
      const pts = Math.round((stateStore.solved / stateStore.items.length) * game.maxPoints);
      reportScore(pts, done);
      render();
    };

    form.appendChild(input);
    form.appendChild(submitBtn);
    form.appendChild(skipWordBtn);

    form.onsubmit = (e) => {
      e.preventDefault();
      if (input.value.trim().toUpperCase() === curr.word) {
        stateStore.solved++;
        stateStore.index++;
        stateStore.feedback = '';
        const done = stateStore.index >= stateStore.items.length;
        const pts = Math.round((stateStore.solved / stateStore.items.length) * game.maxPoints);
        reportScore(pts, done);
        render();
      } else {
        stateStore.feedback = 'Not quite! Try again or pass.';
        render();
      }
    };

    box.appendChild(form);
    if (stateStore.feedback) {
      const fb = document.createElement('div');
      fb.className = 'error-msg';
      fb.textContent = stateStore.feedback;
      box.appendChild(fb);
    }
    container.appendChild(box);
    input.focus();
  };

  render();
}

// ==========================================
// 6. SLIDING TILES (3x3) ENGINE
// ==========================================
function mountSliding(container, game, stateStore, reportScore) {
  const size = 3;
  if (!stateStore.initialized) {
    // Generate guaranteed solvable board via legal random moves from solved state
    const tiles = [1, 2, 3, 4, 5, 6, 7, 8, 0];
    let empty = 8;
    for (let i = 0; i < 60; i++) {
      const r = Math.floor(empty / size);
      const c = empty % size;
      const neighbors = [];
      if (r > 0) neighbors.push(empty - size);
      if (r < size - 1) neighbors.push(empty + size);
      if (c > 0) neighbors.push(empty - 1);
      if (c < size - 1) neighbors.push(empty + 1);
      const swapIdx = neighbors[Math.floor(Math.random() * neighbors.length)];
      [tiles[empty], tiles[swapIdx]] = [tiles[swapIdx], tiles[empty]];
      empty = swapIdx;
    }
    stateStore.initialized = true;
    stateStore.tiles = tiles;
    stateStore.moves = 0;
    stateStore.completed = false;
  }

  const render = () => {
    container.innerHTML = '';
    const info = document.createElement('div');
    info.style.textAlign = 'center';
    info.style.marginBottom = '0.85rem';
    info.textContent = stateStore.completed
      ? `✅ Solved in ${stateStore.moves} moves!`
      : `Moves: ${stateStore.moves} — Arrange tiles 1 to 8`;
    container.appendChild(info);

    const grid = document.createElement('div');
    grid.className = 'sliding-grid';
    grid.style.gridTemplateColumns = `repeat(${size}, 78px)`;

    stateStore.tiles.forEach((val, idx) => {
      const btn = document.createElement('button');
      btn.className = 'slide-tile';
      if (val === 0) {
        btn.classList.add('empty');
      } else {
        btn.textContent = String(val);
      }
      btn.onclick = () => {
        if (stateStore.completed || val === 0) return;
        const emptyIdx = stateStore.tiles.indexOf(0);
        const r1 = Math.floor(idx / size), c1 = idx % size;
        const r2 = Math.floor(emptyIdx / size), c2 = emptyIdx % size;
        if (Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1) {
          [stateStore.tiles[idx], stateStore.tiles[emptyIdx]] = [
            stateStore.tiles[emptyIdx],
            stateStore.tiles[idx],
          ];
          stateStore.moves++;
          const solved = stateStore.tiles.every((v, i) => (i === 8 ? v === 0 : v === i + 1));
          if (solved) {
            stateStore.completed = true;
            reportScore(game.maxPoints, true);
          } else {
            const correctPos = stateStore.tiles.filter((v, i) => v !== 0 && v === i + 1).length;
            reportScore(Math.round((correctPos / 8) * (game.maxPoints * 0.5)), false);
          }
          render();
        }
      };
      grid.appendChild(btn);
    });
    container.appendChild(grid);
  };

  render();
}

// ==========================================
// 7. CUSTOM QUIZ / TRIVIA ENGINE
// ==========================================
function mountQuiz(container, game, stateStore, reportScore) {
  const questions = game.config?.questions?.length
    ? game.config.questions
    : [
        { q: 'Which planet is known as the Red Planet?', options: ['Mars', 'Venus', 'Jupiter', 'Saturn'], answer: 0 },
        { q: 'What is 12 × 12?', options: ['124', '144', '132', '156'], answer: 1 },
      ];

  if (!stateStore.initialized) {
    stateStore.initialized = true;
    stateStore.index = 0;
    stateStore.correct = 0;
  }

  const render = () => {
    container.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'quiz-box';

    if (stateStore.index >= questions.length) {
      box.innerHTML = `<h3>🎯 Quiz Complete!</h3><p class="muted">You got ${stateStore.correct} of ${questions.length} right.</p>`;
      container.appendChild(box);
      return;
    }

    const curr = questions[stateStore.index];
    box.innerHTML = `
      <div class="muted">Question ${stateStore.index + 1} of ${questions.length}</div>
      <h3 style="margin:0.85rem 0;">${curr.q}</h3>
    `;
    const opts = document.createElement('div');
    opts.className = 'quiz-options';

    curr.options.forEach((optText, i) => {
      const btn = document.createElement('button');
      btn.className = 'btn btn-secondary';
      btn.textContent = optText;
      btn.onclick = () => {
        if (i === Number(curr.answer)) stateStore.correct++;
        stateStore.index++;
        const done = stateStore.index >= questions.length;
        const pts = Math.round((stateStore.correct / questions.length) * game.maxPoints);
        reportScore(pts, done);
        render();
      };
      opts.appendChild(btn);
    });

    box.appendChild(opts);
    container.appendChild(box);
  };

  render();
}

export function mountGame(container, game, stateStore, reportScore) {
  switch (game.type) {
    case 'sudoku':
      return mountSudoku(container, game, stateStore, reportScore);
    case 'wordfind':
      return mountWordFind(container, game, stateStore, reportScore);
    case 'memory':
      return mountMemory(container, game, stateStore, reportScore);
    case 'math':
      return mountMath(container, game, stateStore, reportScore);
    case 'scramble':
      return mountScramble(container, game, stateStore, reportScore);
    case 'sliding':
      return mountSliding(container, game, stateStore, reportScore);
    case 'quiz':
      return mountQuiz(container, game, stateStore, reportScore);
    default:
      container.innerHTML = `<p class="muted">Unsupported game type: ${game.type}</p>`;
  }
}
