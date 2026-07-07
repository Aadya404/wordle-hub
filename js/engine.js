// ─────────────────────────────────────────────
//  WORDLE HUB — Core Engine
//  Handles: scoring, keyboard, board rendering,
//  input, animations, win/lose state
// ─────────────────────────────────────────────

class WordleEngine {
  /**
   * @param {Object} config
   * @param {string[]}  config.answers        - target words (1 for wordle, 2 for dordle, etc.)
   * @param {number}    config.maxGuesses      - total guesses allowed
   * @param {number}    config.wordLength      - always 5
   * @param {string}    config.boardContainerId - where to render boards
   * @param {string}    config.keyboardId      - keyboard element id
   * @param {Function}  [config.onWin]         - callback when all words solved
   * @param {Function}  [config.onLose]        - callback on game over
   * @param {Function}  [config.onGuess]       - called after each valid guess
   * @param {Function}  [config.wordPicker]    - override: pick answer after each guess (Absurdle)
   */
  constructor(config) {
    this.answers       = config.answers.map(w => w.toUpperCase());
    this.maxGuesses    = config.maxGuesses;
    this.wordLength    = config.wordLength || 5;
    this.boardContainer= document.getElementById(config.boardContainerId);
    this.keyboardEl    = document.getElementById(config.keyboardId);
    this.onWin         = config.onWin  || (() => {});
    this.onLose        = config.onLose || (() => {});
    this.onGuess       = config.onGuess|| (() => {});
    this.wordPicker    = config.wordPicker || null;
    
    // Scoring & Mode info
    this.modeName      = config.name || 'wordle';
    this.dynamicRows   = config.dynamicRows || false;
    this.visibleRows   = this.dynamicRows ? 6 : this.maxGuesses;

    this.numBoards     = this.answers.length;
    this.currentGuess  = '';
    this.guessCount    = 0;
    this.solvedBoards  = new Set();
    this.gameOver      = false;
    this.isAnimating   = false;

    // Per-board state
    this.boards = this.answers.map(() => ({
      guesses: [],      // string[]
      results: [],      // Array<Array<'correct'|'present'|'absent'>>
      solved: false,
    }));

    this._buildBoards();
    this._buildKeyboard();
    this._bindInput();
    this._loadScores();
  }

  // ── Scoring ──────────────────────────────────

  scoreGuess(guess, answer) {
    const result = Array(this.wordLength).fill('absent');
    const answerArr = answer.split('');
    const guessArr  = guess.split('');
    const used = Array(this.wordLength).fill(false);

    // Pass 1: correct
    for (let i = 0; i < this.wordLength; i++) {
      if (guessArr[i] === answerArr[i]) {
        result[i] = 'correct';
        used[i] = true;
        answerArr[i] = null;
      }
    }
    // Pass 2: present
    for (let i = 0; i < this.wordLength; i++) {
      if (result[i] === 'correct') continue;
      const idx = answerArr.indexOf(guessArr[i]);
      if (idx !== -1) {
        result[i] = 'present';
        answerArr[idx] = null;
      }
    }
    return result;
  }

  // ── DOM Building ─────────────────────────────

  _buildBoards() {
    this.boardContainer.innerHTML = '';
    this.tileEls = [];

    const wrapper = document.createElement('div');
    wrapper.className = `boards-wrapper boards-${this.numBoards}`;

    this.answers.forEach((_, bi) => {
      const board = document.createElement('div');
      board.className = 'board';
      board.id = `board-${bi}`;

      const tiles = [];
      for (let r = 0; r < this.visibleRows; r++) {
        const rowTiles = this._createRowEl(board, r);
        tiles.push(rowTiles);
      }
      wrapper.appendChild(board);
      this.tileEls.push(tiles);
    });

    this.boardContainer.appendChild(wrapper);
  }

  _createRowEl(parent, rowIndex) {
    const row = document.createElement('div');
    row.className = 'tile-row';
    const rowTiles = [];
    for (let c = 0; c < this.wordLength; c++) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.dataset.row = rowIndex;
      tile.dataset.col = c;
      row.appendChild(tile);
      rowTiles.push(tile);
    }
    parent.appendChild(row);
    return rowTiles;
  }

  _appendRow() {
    this.visibleRows++;
    this.answers.forEach((_, bi) => {
      const board = document.getElementById(`board-${bi}`);
      if (board) {
        const rowTiles = this._createRowEl(board, this.visibleRows - 1);
        this.tileEls[bi].push(rowTiles);
      }
    });
  }

  _buildKeyboard() {
    if (!this.keyboardEl) return;
    const rows = [
      ['Q','W','E','R','T','Y','U','I','O','P'],
      ['A','S','D','F','G','H','J','K','L'],
      ['ENTER','Z','X','C','V','B','N','M','⌫']
    ];
    this.keyboardEl.innerHTML = '';
    this.keyMap = {};

    rows.forEach(row => {
      const rowEl = document.createElement('div');
      rowEl.className = 'key-row';
      row.forEach(key => {
        const btn = document.createElement('button');
        btn.className = 'key';
        btn.textContent = key;
        btn.dataset.key = key;
        if (key === 'ENTER' || key === '⌫') btn.classList.add('key-wide');
        btn.addEventListener('click', () => this._handleKey(key));
        rowEl.appendChild(btn);
        if (key !== 'ENTER' && key !== '⌫') this.keyMap[key] = btn;
      });
      this.keyboardEl.appendChild(rowEl);
    });
  }

  _bindInput() {
    document.addEventListener('keydown', (e) => {
      if (this.gameOver || this.isAnimating) return;
      const k = e.key.toUpperCase();
      if (k === 'ENTER') {
        e.preventDefault();
        this._handleKey('ENTER');
      }
      else if (k === 'BACKSPACE') this._handleKey('⌫');
      else if (/^[A-Z]$/.test(k)) this._handleKey(k);
    });
  }

  // ── Input Handling ───────────────────────────

  _handleKey(key) {
    if (this.gameOver || this.isAnimating) return;

    if (key === '⌫') {
      if (this.currentGuess.length > 0) {
        this.currentGuess = this.currentGuess.slice(0, -1);
        this._updateCurrentRow();
      }
      return;
    }

    if (key === 'ENTER') {
      this._submitGuess();
      return;
    }

    if (this.currentGuess.length < this.wordLength) {
      this.currentGuess += key;
      this._updateCurrentRow();
    }
  }

  _updateCurrentRow() {
    // Update all unsolved boards' current row
    this.answers.forEach((_, bi) => {
      if (this.boards[bi].solved) return;
      const row = this.tileEls[bi][this.guessCount];
      if (!row) return;
      for (let c = 0; c < this.wordLength; c++) {
        const tile = row[c];
        tile.textContent = this.currentGuess[c] || '';
        tile.className = 'tile' + (this.currentGuess[c] ? ' filled' : '');
      }
    });
  }

  async _submitGuess() {
    if (this.isAnimating) return;
    if (this.currentGuess.length !== this.wordLength) {
      this._shakeCurrent();
      return;
    }
    if (!isValidWord(this.currentGuess)) {
      this._shakeCurrent();
      this._showToast('Not in word list');
      return;
    }

    this.isAnimating = true;

    if (this.wordPicker) {
      this.wordPicker(this.currentGuess, this);
    }

    const guess = this.currentGuess;
    this.currentGuess = '';

    const results = [];
    for (let bi = 0; bi < this.numBoards; bi++) {
      if (this.boards[bi].solved) { results.push(null); continue; }
      const result = this.scoreGuess(guess, this.answers[bi]);
      this.boards[bi].guesses.push(guess);
      this.boards[bi].results.push(result);
      results.push(result);
    }

    await Promise.all(
      results.map((result, bi) => {
        if (!result) return Promise.resolve();
        return this._revealRow(bi, this.guessCount, guess, result);
      })
    );

    let allSolved = true;
    for (let bi = 0; bi < this.numBoards; bi++) {
      if (this.boards[bi].solved) continue;
      if (results[bi] && results[bi].every(r => r === 'correct')) {
        this.boards[bi].solved = true;
        this.solvedBoards.add(bi);
        this._markBoardSolved(bi);
      }
      if (!this.boards[bi].solved) allSolved = false;
    }

    this._updateKeyboard();
    this.onGuess(guess, this.guessCount);
    this.guessCount++;

    if (allSolved) {
      this.gameOver = true;
      this._saveScore(true);
      setTimeout(() => {
        this.isAnimating = false;
        this.onWin(this.guessCount);
      }, 400);
      return;
    }

    if (this.guessCount >= this.maxGuesses) {
      this.gameOver = true;
      this._saveScore(false);
      setTimeout(() => {
        this.isAnimating = false;
        this.onLose(this.answers);
      }, 400);
      return;
    }

    // Dynamic row growth
    if (this.dynamicRows && this.guessCount >= this.visibleRows) {
      this._appendRow();
    }

    this.isAnimating = false;
  }

  // ── Animations ───────────────────────────────

async _revealRow(bi, row, guess, result) {
    const tiles = this.tileEls[bi][row];
    const stagger = 80;
    const flipHalf = 80;

    const tilePromises = tiles.map((tile, c) => {
      return new Promise(resolve => {
        setTimeout(() => {
          tile.classList.add('flip');
          setTimeout(() => {
            tile.textContent = guess[c];
            tile.className = `tile reveal ${result[c]}`;
            resolve();
          }, flipHalf);
        }, stagger * c);
      });
    });

    await Promise.all(tilePromises);
    await this._sleep(60);
  }

  _shakeCurrent() {
    this.answers.forEach((_, bi) => {
      if (this.boards[bi].solved) return;
      const row = this.tileEls[bi][this.guessCount];
      if (!row) return;
      row.forEach(tile => {
        tile.classList.add('shake');
        tile.addEventListener('animationend', () => tile.classList.remove('shake'), { once: true });
      });
    });
  }

  _markBoardSolved(bi) {
    const boardEl = document.getElementById(`board-${bi}`);
    if (boardEl) boardEl.classList.add('solved');
  }

  // ── Keyboard coloring ────────────────────────

  _updateKeyboard() {
    if (!this.keyboardEl) return;

    // Merge best result across all boards for each letter
    const best = {};
    const priority = { correct: 3, present: 2, absent: 1 };

    this.boards.forEach(board => {
      board.guesses.forEach((g, gi) => {
        g.split('').forEach((ch, ci) => {
          const r = board.results[gi][ci];
          if (!best[ch] || priority[r] > priority[best[ch]]) {
            best[ch] = r;
          }
        });
      });
    });

    Object.entries(best).forEach(([ch, state]) => {
      const btn = this.keyMap[ch];
      if (btn) btn.className = `key key-${state}`;
    });
  }

  // ── Toast ────────────────────────────────────

  _showToast(msg) {
    let toast = document.getElementById('toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toast';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 1800);
  }

  // ── Utils ────────────────────────────────────

  _sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  // Public method to show toast from outside
  showToast(msg) { this._showToast(msg); }

  // ── Scoring System ──────────────────────────

  // ── Scoring System ──────────────────────────

  _loadScores() {
    if (this.modeName === 'absurdle') {
      const version = parseInt(localStorage.getItem('absurdleStatsVersion')) || 1;
      if (version < 2) {
        // Purge all legacy values
        localStorage.removeItem('absurdleScore');
        localStorage.removeItem('absurdleBestScore');
        localStorage.removeItem('absurdleCurrentScore');
        localStorage.removeItem('absurdleBestScore');
        localStorage.setItem('absurdleCurrentStreak', '0');
        localStorage.setItem('absurdleBestStreak', '0');
        localStorage.setItem('absurdleStatsVersion', '2');
      }
      this.currentScoreValue = parseInt(localStorage.getItem('absurdleCurrentStreak')) || 0;
      this.bestScoreValue = parseInt(localStorage.getItem('absurdleBestStreak')) || 0;
    } else {
      const curKey = `${this.modeName}CurrentScore`;
      const bestKey = `${this.modeName}BestScore`;
      this.currentScoreValue = parseInt(localStorage.getItem(curKey)) || 0;
      this.bestScoreValue = parseInt(localStorage.getItem(bestKey)) || 0;
    }
    this._updateScoreUI();
  }

  _calculateWinPoints(mode, guessCount) {
    // Points based on efficiency (1 to 5)
    switch (mode) {
      case 'wordle':
      case 'speedle':
        if (guessCount === 1) return 5;
        if (guessCount === 2) return 4;
        if (guessCount === 3) return 3;
        if (guessCount === 4) return 2;
        return 1; // 5 or 6 guesses
      case 'dordle':
        if (guessCount <= 2) return 5;
        if (guessCount === 3) return 4;
        if (guessCount === 4) return 3;
        if (guessCount === 5) return 2;
        return 1; 
      case 'quordle':
        if (guessCount <= 3) return 5;
        if (guessCount === 4) return 4;
        if (guessCount === 5) return 3;
        if (guessCount === 6) return 2;
        return 1;
      case 'octordle':
        if (guessCount <= 5) return 5;
        if (guessCount <= 7) return 4;
        if (guessCount <= 9) return 3;
        if (guessCount <= 11) return 2;
        return 1;
      case 'duotrigordle':
        if (guessCount <= 20) return 5;
        if (guessCount <= 28) return 4;
        if (guessCount <= 33) return 3;
        if (guessCount <= 36) return 2;
        return 1;
      default:
        return 1;
    }
  }

  _saveScore(win) {
    if (this.modeName === 'absurdle') {
      if (!win) {
        this.currentScoreValue = 0;
      } else {
        // Absurdle uses 1 win = +1 streak
        this.currentScoreValue += 1;
        if (this.currentScoreValue > this.bestScoreValue) {
          this.bestScoreValue = this.currentScoreValue;
          localStorage.setItem('absurdleBestStreak', this.bestScoreValue);
        }
      }
      localStorage.setItem('absurdleCurrentStreak', this.currentScoreValue);
    } else {
      const curKey = `${this.modeName}CurrentScore`;
      const bestKey = `${this.modeName}BestScore`;

      if (!win) {
        // Streak broken
        this.currentScoreValue = 0;
      } else {
        // Streak continues - add points based on performance
        const pointsToAdd = this._calculateWinPoints(this.modeName, this.guessCount);
        this.currentScoreValue += pointsToAdd;
        
        // Update best if current ever exceeds it
        if (this.currentScoreValue > this.bestScoreValue) {
          this.bestScoreValue = this.currentScoreValue;
          localStorage.setItem(bestKey, this.bestScoreValue);
        }
      }

      localStorage.setItem(curKey, this.currentScoreValue);
    }
    this._updateScoreUI();
  }

  _updateScoreUI() {
    const curEl = document.getElementById('current-score');
    const bestEl = document.getElementById('best-score');
    if (curEl) curEl.textContent = this.currentScoreValue;
    if (bestEl) bestEl.textContent = this.bestScoreValue;
  }

  // Get board state for Absurdle
  getBoardState(bi) { return this.boards[bi]; }
}