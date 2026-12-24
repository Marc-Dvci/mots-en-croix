/* The computer player: picks a move for a level from 1 (very easy) to 5 (champion). */
(function (MC) {
  'use strict';

  /* common: plays only everyday words; aim: share of its best score it aims for;
     joker: puts a joker down whenever it likes, not only when nothing else fits. */
  var LEVELS = {
    1: { common: true, aim: 0.19, joker: false },
    2: { common: true, aim: 0.315, joker: false },
    3: { common: true, aim: 0.465, joker: false },
    4: { common: true, aim: 0.74, joker: true },
    5: { common: false, aim: 0.75, joker: true }
  };
  var SPREAD = 0.1;   // the aim moves a little from one turn to the next
  var MARGIN = 0.15;  // moves this close to the goal, or within 3 points, are all good enough

  /* Every level sees all its moves, long words included, but goes for a score below
     the best one. Among the moves close to that score, longer ones come up more often. */
  function choose(board, rack, dicts, level, bagCount, random) {
    var cfg = LEVELS[level] || LEVELS[3];
    var rnd = random || Math.random;
    var dict = cfg.common ? dicts.common : dicts.full;
    var maxScore = 0, count = 0;
    var plain = {}, withJoker = {};   // score -> number of tiles -> one move, picked at random

    MC.generateMoves(board, rack, dict, function (n, pos, code, blank, score) {
      count++;
      if (score > maxScore) maxScore = score;
      var usesJoker = false;
      for (var t = 0; t < n; t++) if (blank[t]) usesJoker = true;
      var pool = usesJoker && !cfg.joker ? withJoker : plain;
      var byLength = pool[score] || (pool[score] = {});
      var slot = byLength[n] || (byLength[n] = { seen: 0, tiles: null });
      slot.seen++;
      if (rnd() * slot.seen < 1) slot.tiles = MC.toTiles(n, pos, code, blank);
    });
    if (!count) return null;

    var pool = Object.keys(plain).length ? plain : withJoker;
    var scores = Object.keys(pool).map(Number);
    var goal = Math.max(2, (cfg.aim + (rnd() * 2 - 1) * SPREAD) * maxScore);
    var gap = Infinity;
    scores.forEach(function (s) { gap = Math.min(gap, Math.abs(s - goal)); });
    gap = Math.max(gap, goal * MARGIN, 3);

    var options = [], total = 0;
    scores.forEach(function (s) {
      if (Math.abs(s - goal) > gap) return;
      Object.keys(pool[s]).forEach(function (n) {
        var weight = Math.pow(n, 4);
        total += weight;
        options.push({ tiles: pool[s][n].tiles, score: s, weight: weight });
      });
    });
    var at = rnd() * total, k = 0;
    while (k < options.length - 1 && (at -= options[k].weight) > 0) k++;
    return { tiles: options[k].tiles, score: options[k].score, considered: count };
  }

  /* Best-scoring move, for the "Une idée ?" button. */
  function best(board, rack, dict) {
    var top = null;
    MC.generateMoves(board, rack, dict, function (n, pos, code, blank, score) {
      if (!top || score > top.score) top = { tiles: MC.toTiles(n, pos, code, blank), score: score };
    });
    return top;
  }

  /* Letters to give back when no word fits. */
  function lettersToExchange(rack) {
    var keep = { '?': 2, S: 1, E: 1 };
    var out = [];
    rack.forEach(function (ch) {
      if (keep[ch] > 0) keep[ch]--; else out.push(ch);
    });
    return out.length ? out : rack.slice();
  }

  MC.LEVELS = LEVELS;
  MC.chooseMove = choose;
  MC.bestMove = best;
  MC.lettersToExchange = lettersToExchange;
})(typeof globalThis !== 'undefined' ? (globalThis.MC = globalThis.MC || {}) : (self.MC = self.MC || {}));
