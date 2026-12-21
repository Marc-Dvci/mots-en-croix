/* Mots en croix: board, tiles, word checking and scoring.
   Shared by the page, the computer player (web worker) and the tests (Node). */
(function (MC) {
  'use strict';

  var N = 15;
  var CENTER = 7 * N + 7;
  var BINGO = 50;
  var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  /* The French letter set: 102 tiles, values and counts of the official rules. */
  var VALUES = {
    A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 10, L: 1, M: 2,
    N: 1, O: 1, P: 3, Q: 8, R: 1, S: 1, T: 1, U: 1, V: 4, W: 10, X: 10, Y: 10, Z: 10, '?': 0
  };
  var COUNTS = {
    A: 9, B: 2, C: 2, D: 3, E: 15, F: 2, G: 2, H: 2, I: 8, J: 1, K: 1, L: 5, M: 3,
    N: 6, O: 6, P: 2, Q: 1, R: 6, S: 6, T: 6, U: 6, V: 2, W: 1, X: 1, Y: 1, Z: 1, '?': 2
  };

  /* Bonus squares, drawn on one eighth of the board and mirrored:
     8 word ×3, 17 word ×2 (the centre included), 12 letter ×3, 24 letter ×2. */
  var OCTANT = {
    TW: [[0, 0], [0, 7]],
    DW: [[1, 1], [2, 2], [3, 3], [4, 4], [7, 7]],
    TL: [[1, 5], [5, 5]],
    DL: [[0, 3], [2, 6], [3, 7], [6, 6]]
  };
  var PREMIUM = [];
  var LM = new Int8Array(N * N);
  var WM = new Int8Array(N * N);
  (function buildPremiums() {
    var i, k;
    for (i = 0; i < N * N; i++) { PREMIUM[i] = ''; LM[i] = 1; WM[i] = 1; }
    Object.keys(OCTANT).forEach(function (kind) {
      OCTANT[kind].forEach(function (rc) {
        [[rc[0], rc[1]], [rc[1], rc[0]]].forEach(function (p) {
          [[p[0], p[1]], [N - 1 - p[0], p[1]], [p[0], N - 1 - p[1]], [N - 1 - p[0], N - 1 - p[1]]].forEach(function (q) {
            k = q[0] * N + q[1];
            PREMIUM[k] = kind;
            LM[k] = kind === 'TL' ? 3 : kind === 'DL' ? 2 : 1;
            WM[k] = kind === 'TW' ? 3 : kind === 'DW' ? 2 : 1;
          });
        });
      });
    });
  })();

  /* A board is an array of 225 strings: '' for empty, 'A'..'Z' for a tile,
     'a'..'z' for a joker standing for that letter (worth 0). */
  function tileValue(ch) {
    return ch >= 'a' ? 0 : VALUES[ch] || 0;
  }

  function newBag(random) {
    var bag = [], rnd = random || Math.random;
    Object.keys(COUNTS).forEach(function (ch) {
      for (var n = 0; n < COUNTS[ch]; n++) bag.push(ch);
    });
    for (var i = bag.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = bag[i]; bag[i] = bag[j]; bag[j] = t;
    }
    return bag;
  }

  function isEmptyBoard(board) {
    for (var i = 0; i < board.length; i++) if (board[i]) return false;
    return true;
  }

  /* Checks the tiles a player put down this turn.
     placed: [{i: index, ch: 'A' or 'a' for a joker}]
     Returns {ok, code, words: [{word, cells, score, known}], score, unknown: [...]}
     code: 'empty' | 'line' | 'gap' | 'center' | 'single' | 'connect' | 'words' | 'ok' */
  function validate(board, placed, dict) {
    if (!placed.length) return { ok: false, code: 'empty', words: [], score: 0, unknown: [] };
    var put = {};
    var r0 = Math.floor(placed[0].i / N), c0 = placed[0].i % N;
    var sameRow = true, sameCol = true;
    placed.forEach(function (p) {
      put[p.i] = p.ch;
      if (Math.floor(p.i / N) !== r0) sameRow = false;
      if (p.i % N !== c0) sameCol = false;
    });
    function at(r, c) {
      if (r < 0 || c < 0 || r >= N || c >= N) return '';
      var i = r * N + c;
      return put[i] !== undefined ? put[i] : board[i];
    }
    if (!sameRow && !sameCol) return fail('line');

    var idx = placed.map(function (p) { return p.i; }).sort(function (a, b) { return a - b; });
    var step = sameRow ? 1 : N;
    for (var k = idx[0]; k <= idx[idx.length - 1]; k += step) {
      if (!at(Math.floor(k / N), k % N)) return fail('gap');
    }

    if (isEmptyBoard(board)) {
      if (put[CENTER] === undefined) return fail('center');
      if (placed.length < 2) return fail('single');
    } else {
      var touches = placed.some(function (p) {
        var r = Math.floor(p.i / N), c = p.i % N;
        return [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].some(function (q) {
          return q[0] >= 0 && q[1] >= 0 && q[0] < N && q[1] < N && board[q[0] * N + q[1]];
        });
      });
      if (!touches) return fail('connect');
    }

    function line(i, dr, dc) {
      var r = Math.floor(i / N), c = i % N;
      while (at(r - dr, c - dc)) { r -= dr; c -= dc; }
      var cells = [];
      while (at(r, c)) { cells.push(r * N + c); r += dr; c += dc; }
      return cells;
    }
    var lines = [];
    if (placed.length === 1) {
      lines.push(line(placed[0].i, 0, 1), line(placed[0].i, 1, 0));
    } else {
      var dr = sameRow ? 0 : 1, dc = sameRow ? 1 : 0;
      lines.push(line(placed[0].i, dr, dc));
      placed.forEach(function (p) { lines.push(line(p.i, dc, dr)); });
    }
    var words = [];
    lines.forEach(function (cells) {
      if (cells.length < 2) return;
      var sum = 0, mult = 1, text = '';
      cells.forEach(function (i) {
        var ch = put[i] !== undefined ? put[i] : board[i];
        text += ch.toUpperCase();
        if (put[i] !== undefined) {
          sum += tileValue(ch) * LM[i];
          mult *= WM[i];
        } else {
          sum += tileValue(ch);
        }
      });
      words.push({ word: text, cells: cells, score: sum * mult, known: dict ? dict.has(text) : true });
    });
    if (!words.length) return fail('single');

    var score = 0, unknown = [];
    words.forEach(function (w) {
      score += w.score;
      if (!w.known) unknown.push(w.word);
    });
    if (placed.length === 7) score += BINGO;
    return { ok: unknown.length === 0, code: unknown.length ? 'words' : 'ok', words: words, score: score, unknown: unknown, bingo: placed.length === 7 };

    function fail(code) { return { ok: false, code: code, words: [], score: 0, unknown: [] }; }
  }

  function rackValue(rack) {
    var s = 0;
    for (var i = 0; i < rack.length; i++) s += VALUES[rack[i]] || 0;
    return s;
  }

  MC.N = N;
  MC.CENTER = CENTER;
  MC.BINGO = BINGO;
  MC.LETTERS = LETTERS;
  MC.VALUES = VALUES;
  MC.COUNTS = COUNTS;
  MC.PREMIUM = PREMIUM;
  MC.LM = LM;
  MC.WM = WM;
  MC.tileValue = tileValue;
  MC.newBag = newBag;
  MC.isEmptyBoard = isEmptyBoard;
  MC.validate = validate;
  MC.rackValue = rackValue;
})(typeof globalThis !== 'undefined' ? (globalThis.MC = globalThis.MC || {}) : (self.MC = self.MC || {}));
