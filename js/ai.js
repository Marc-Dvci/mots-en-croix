/* The computer player: picks a move for a level from 1 (very easy) to 5 (champion). */
(function (MC) {
  'use strict';

  /* common: plays only everyday words; aim: share of its best score it aims for;
     maxTiles: longest move it will put down; leave: weighs the letters it keeps. */
  var LEVELS = {
    1: { common: true, aim: 0.35, spread: 0.12, maxTiles: 4, leave: false },
    2: { common: true, aim: 0.55, spread: 0.12, maxTiles: 5, leave: false },
    3: { common: true, aim: 0.75, spread: 0.10, maxTiles: 7, leave: false },
    4: { common: true, aim: 1, spread: 0, maxTiles: 7, leave: true },
    5: { common: false, aim: 1, spread: 0, maxTiles: 7, leave: true }
  };

  var VOWEL = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0];
  var KEEP = { A: 0.5, B: -1, C: 0, D: 0, E: 2, F: -1, G: -1.5, H: -1, I: 0.5, J: -2, K: -4, L: 1,
    M: 0, N: 1, O: 0, P: -0.5, Q: -6, R: 1.5, S: 6, T: 1, U: -1, V: -2.5, W: -5, X: -1, Y: -2, Z: -1 };
  var KEEP_CODE = new Float32Array(26);
  for (var k = 0; k < 26; k++) KEEP_CODE[k] = KEEP[String.fromCharCode(65 + k)];

  /* Rough worth of the letters left on the rack after a move. */
  function leaveScore(counts) {
    var v = 0, vowels = 0, cons = 0;
    for (var i = 0; i < 26; i++) {
      var n = counts[i];
      if (!n) continue;
      v += KEEP_CODE[i] * n;
      if (n > 1) v -= (VOWEL[i] ? 2.5 : 3.5) * (n - 1);
      if (VOWEL[i]) vowels += n; else cons += n;
    }
    v += counts[26] * 18;
    if (counts[16] && !counts[20] && !counts[26]) v -= 4;
    var total = vowels + cons;
    if (total >= 2) v -= 1.5 * Math.max(0, Math.abs(vowels - cons) - 1);
    return v;
  }

  function choose(board, rack, dicts, level, bagCount, random) {
    var cfg = LEVELS[level] || LEVELS[3];
    var rnd = random || Math.random;
    var dict = cfg.common ? dicts.common : dicts.full;
    var best = null, bestEq = -Infinity, maxScore = 0;
    var buckets = {}, jokerBuckets = {};
    var count = 0;

    MC.generateMoves(board, rack, dict, function (n, pos, code, blank, score, left) {
      if (n > cfg.maxTiles) return;
      count++;
      if (cfg.aim >= 1) {
        var eq = score;
        if (cfg.leave && bagCount > 0) eq += leaveScore(left);
        if (bagCount === 0 && n === rack.length) eq += 12;
        eq += rnd() * 0.01;
        if (eq > bestEq) { bestEq = eq; best = { tiles: MC.toTiles(n, pos, code, blank), score: score }; }
        return;
      }
      var usesJoker = false;
      for (var t = 0; t < n; t++) if (blank[t]) usesJoker = true;
      var target = usesJoker ? jokerBuckets : buckets;
      var list = target[score] || (target[score] = []);
      if (list.length < 4) list.push(MC.toTiles(n, pos, code, blank));
      else if (rnd() < 0.25) list[Math.floor(rnd() * 4)] = MC.toTiles(n, pos, code, blank);
      if (score > maxScore) maxScore = score;
    });

    if (cfg.aim >= 1) return best ? { tiles: best.tiles, score: best.score, considered: count } : null;

    var pool = Object.keys(buckets).length ? buckets : jokerBuckets;
    var scores = Object.keys(pool).map(Number);
    if (!scores.length) return null;
    var aim = cfg.aim + (rnd() * 2 - 1) * cfg.spread;
    var goal = Math.max(2, aim * maxScore);
    var pick = scores[0];
    scores.forEach(function (s) { if (Math.abs(s - goal) < Math.abs(pick - goal)) pick = s; });
    var options = pool[pick];
    return { tiles: options[Math.floor(rnd() * options.length)], score: pick, considered: count };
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
  MC.leaveScore = leaveScore;
  MC.chooseMove = choose;
  MC.bestMove = best;
  MC.lettersToExchange = lettersToExchange;
})(typeof globalThis !== 'undefined' ? (globalThis.MC = globalThis.MC || {}) : (self.MC = self.MC || {}));
