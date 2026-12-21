/* Engine checks: word list, rules, move generator, computer player.
   Run from the project folder: node tests/engine.test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
['rules.js', 'dawg.js', 'movegen.js', 'ai.js'].forEach(f => require(path.join(root, 'js', f)));
const MC = globalThis.MC;

function loadDawg(name) {
  const buf = fs.readFileSync(path.join(root, 'data', name));
  return new MC.Dawg(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
}
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
let failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.error('FAIL', msg); } }

const full = loadDawg('mots.bin');
const ordi = loadDawg('mots-ordi.bin');
const common = loadDawg('mots-courants.bin');
const dicts = { full: ordi, common };
['GLUE', 'ANTAN', 'ASPI', 'BIGO', 'DONG', 'AIRBUS', 'ANTIFEU', 'ALCOTEST', 'COVID'].forEach(w => {
  check(full.has(w) && ordi.has(w), 'restored word ' + w);
});
check(!full.has('ABLOC') && !ordi.has('ABLOC') && !common.has('ABLOC'), 'obsolete entry removed');

/* 1. Word lists round-trip through the DAWG. */
const listPath = path.join(root, '_build', 'mots.txt');
if (fs.existsSync(listPath)) {
  const words = fs.readFileSync(listPath, 'ascii').split('\n').filter(Boolean);
  let missing = 0;
  for (const w of words) if (!full.has(w)) missing++;
  check(missing === 0, `full list: ${missing} words not found`);
  const set = new Set(words);
  let enumerated = 0;
  (function walk(node, prefix) {
    if (node === 0) return;
    for (let j = node, more = true; more; j++) {
      const v = full.e[j]; more = (v & 64) === 0;
      const w = prefix + String.fromCharCode(65 + (v & 31));
      if (v & 32) { enumerated++; if (!set.has(w)) check(false, 'extra word ' + w); }
      walk(v >>> 7, w);
    }
  })(full.root, '');
  check(enumerated === words.length, `enumerated ${enumerated} vs ${words.length}`);
  const commonWords = fs.readFileSync(path.join(root, '_build', 'mots_courants.txt'), 'ascii').split('\n').filter(Boolean);
  check(commonWords.every(w => common.has(w) && ordi.has(w)), 'common list subset of the computer list and found');
  const ordiWords = fs.readFileSync(path.join(root, '_build', 'mots_ordi.txt'), 'ascii').split('\n').filter(Boolean);
  check(ordiWords.every(w => ordi.has(w) && full.has(w)), 'computer list subset of full and found');
  console.log(`word list: ${words.length} words ok, ${commonWords.length} common`);
}
['MAISON', 'ZEBRE', 'MANGEASSIONS', 'KIWIS', 'ZOO', 'QI', 'ETE', 'OEUF', 'KA', 'OM', 'TO', 'WU', 'UD', 'SKA', 'KID', 'IEL'].forEach(w => check(full.has(w), 'should have ' + w));
['XQZ', 'MAISONN', 'A', '', 'ZZ', 'PT', 'KG', 'MAISONZ', 'OP', 'JA', 'ABC', 'HMM', 'GOOD', 'ZZZZ'].forEach(w => check(!full.has(w), 'should not have ' + w));
['ZOB', 'CON', 'CUL', 'ENCULER', 'PUTAIN'].forEach(w => check(full.has(w) && !ordi.has(w) && !common.has(w), 'player only: ' + w));
['FOUS', 'CONTE', 'COUP', 'NIQUE', 'BITTER'].forEach(w => check(!full.has(w) || ordi.has(w), 'computer keeps ' + w));
check(MC.Dawg.normalize(' Cœur ') === 'COEUR' && MC.Dawg.normalize('été') === 'ETE', 'normalize');

/* 2. Bag and board. */
const bag = MC.newBag(mulberry32(1));
check(bag.length === 102, 'bag has 102 tiles');
/* French letter set of the official rules. */
const FR = 'A1x9 B3x2 C3x2 D2x3 E1x15 F4x2 G2x2 H4x2 I1x8 J8x1 K10x1 L1x5 M2x3 N1x6 O1x6 P3x2 Q8x1 R1x6 S1x6 T1x6 U1x6 V4x2 W10x1 X10x1 Y10x1 Z10x1';
FR.split(' ').forEach(t => {
  const m = /^([A-Z])(\d+)x(\d+)$/.exec(t);
  check(MC.VALUES[m[1]] === +m[2] && MC.COUNTS[m[1]] === +m[3], 'letter ' + t);
});
check(MC.VALUES['?'] === 0 && MC.COUNTS['?'] === 2, 'two jokers worth 0');
const prem = { TW: 0, DW: 0, TL: 0, DL: 0 };
MC.PREMIUM.forEach(p => { if (p) prem[p]++; });
check(prem.TW === 8 && prem.DW === 17 && prem.TL === 12 && prem.DL === 24, 'premium counts ' + JSON.stringify(prem));
check(MC.PREMIUM[MC.CENTER] === 'DW', 'centre square doubles the word');
// Independent row-by-row check. Counts and symmetry alone miss displaced bonuses.
const rows = [
  'T..l...T...l..T',
  '.D...t...t...D.',
  '..D...l.l...D..',
  'l..D...l...D..l',
  '....D.....D....',
  '.t...t...t...t.',
  '..l...l.l...l..',
  'T..l...D...l..T'
];
for (let i = 0; i < 225; i++) {
  const r = Math.floor(i / 15), c = i % 15;
  const mark = rows[Math.min(r, 14 - r)][c];
  check(MC.PREMIUM[i] === ({T:'TW', D:'DW', t:'TL', l:'DL', '.':''})[mark], 'bonus at ' + i);
  check(MC.WM[i] === (mark === 'T' ? 3 : mark === 'D' ? 2 : 1), 'word multiplier at ' + i);
  check(MC.LM[i] === (mark === 't' ? 3 : mark === 'l' ? 2 : 1), 'letter multiplier at ' + i);
}
for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) {
  check(MC.PREMIUM[r * 15 + c] === MC.PREMIUM[c * 15 + r], 'layout symmetric');
}

/* 3. Rules on hand-made positions. */
(function () {
  const b = new Array(225).fill('');
  const C = MC.CENTER;
  let v = MC.validate(b, [{ i: C, ch: 'L' }, { i: C + 1, ch: 'A' }], full);
  check(v.ok && v.words[0].word === 'LA', 'first move LA');
  check(v.score === (1 + 1) * 2, 'LA on center doubles: ' + v.score);
  for (const step of [1, -1, 15, -15]) {
    const tiles = Array.from('MAISON', (ch, j) => ({ i: C + step * (step < 0 ? 5 - j : j), ch }));
    v = MC.validate(b, tiles, full);
    check(v.ok && v.score === 16, 'MAISON crosses one double letter and the star: ' + v.score);
  }
  v = MC.validate(b, [{ i: C + 1, ch: 'L' }, { i: C + 2, ch: 'A' }], full);
  check(!v.ok && v.code === 'center', 'first move must cover center');
  v = MC.validate(b, [{ i: C, ch: 'L' }, { i: C + 16, ch: 'A' }], full);
  check(v.code === 'line', 'not in line');
  v = MC.validate(b, [{ i: C, ch: 'L' }, { i: C + 2, ch: 'A' }], full);
  check(v.code === 'gap', 'gap');
  b[C] = 'L'; b[C + 1] = 'A';
  v = MC.validate(b, [{ i: C + 30, ch: 'S' }], full);
  check(v.code === 'connect', 'must touch');
  v = MC.validate(b, [{ i: C + 2, ch: 'S' }], full);
  check(v.ok && v.words.length === 1 && v.words[0].word === 'LAS', 'extend LA -> LAS');
  v = MC.validate(b, [{ i: C + 2, ch: 'X' }], full);
  check(!v.ok && v.code === 'words' && v.unknown[0] === 'LAX', 'unknown word reported');
  v = MC.validate(b, [{ i: C - 15, ch: 'i' }, { i: C - 14, ch: 'L' }], full);
  check(v.ok, 'IL above LA with joker: ' + JSON.stringify(v.unknown));
})();

/* 4. Simulated games: every generated move must pass the rules with the same score. */
function shortWords(maxLen) {
  const out = [];
  (function walk(node, prefix) {
    if (node === 0 || prefix.length >= maxLen) return;
    for (let j = node, more = true; more; j++) {
      const v = full.e[j]; more = (v & 64) === 0;
      const w = prefix + String.fromCharCode(65 + (v & 31));
      if (v & 32) out.push(w);
      walk(v >>> 7, w);
    }
  })(full.root, '');
  return out;
}
const SHORT = shortWords(3);
/* Two- and three-letter words are exactly the official ODS 9 list. */
const OFFICIAL = fs.readFileSync(path.join(root, 'tools', 'mots_2_3_lettres.txt'), 'utf8')
  .split('\n').map(w => w.trim()).filter(w => w && w[0] !== '#');
check(OFFICIAL.length === 720, 'official short list has 81 + 639 words: ' + OFFICIAL.length);
check(SHORT.length === OFFICIAL.length && OFFICIAL.every(w => full.has(w)), 'short words match the official list: ' + SHORT.length);
let bruteFound = 0;

function bruteForce(board, rack) {
  const found = [];
  const empty = MC.isEmptyBoard(board);
  for (const w of SHORT) {
    for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) for (const across of [true, false]) {
      if (empty && !across) continue;
      const dr = across ? 0 : 1, dc = across ? 1 : 0;
      const er = r + dr * (w.length - 1), ec = c + dc * (w.length - 1);
      if (er >= 15 || ec >= 15) continue;
      const br = r - dr, bc = c - dc, ar = er + dr, ac = ec + dc;
      if (br >= 0 && bc >= 0 && board[br * 15 + bc]) continue;
      if (ar < 15 && ac < 15 && board[ar * 15 + ac]) continue;
      const pool = rack.slice();
      const placed = [];
      let ok = true;
      for (let k = 0; k < w.length && ok; k++) {
        const i = (r + dr * k) * 15 + (c + dc * k);
        if (board[i]) { if (board[i].toUpperCase() !== w[k]) ok = false; continue; }
        let at = pool.indexOf(w[k]);
        if (at >= 0) { pool.splice(at, 1); placed.push({ i, ch: w[k] }); continue; }
        at = pool.indexOf('?');
        if (at >= 0) { pool.splice(at, 1); placed.push({ i, ch: w[k].toLowerCase() }); continue; }
        ok = false;
      }
      if (!ok || !placed.length) continue;
      if (MC.validate(board, placed, full).ok) found.push(placed);
    }
  }
  return found;
}
const keyOf = tiles => tiles.map(t => t.i + t.ch.toUpperCase()).sort().join(',');

function simulate(seed, levels, deepChecks) {
  const rnd = mulberry32(seed);
  const board = new Array(225).fill('');
  const bag = MC.newBag(rnd);
  const racks = [bag.splice(0, 7), bag.splice(0, 7)];
  const scores = [0, 0];
  let turn = 0, passes = 0, moves = 0, maxMs = 0, totalChecked = 0;
  while (moves < 80) {
    const rack = racks[turn];
    if (deepChecks) {
      const seen = new Set();
      let checked = 0;
      MC.generateMoves(board, rack, full, (n, pos, code, blank, score) => {
        const tiles = MC.toTiles(n, pos, code, blank);
        const key = keyOf(tiles) + '|' + tiles.map(t => t.ch).join('');
        check(!seen.has(key), 'duplicate move ' + key);
        seen.add(key);
        if (checked < 3000 || rnd() < 0.02) {
          checked++;
          const v = MC.validate(board, tiles, full);
          if (!v.ok || v.score !== score) {
            check(false, `seed ${seed} move ${moves}: ${JSON.stringify(tiles)} gen=${score} rules=${v.score} ${v.code} ${v.unknown}`);
          }
        }
      });
      totalChecked += checked;
      if (moves % 6 === 0) {
        const keys = new Set([...seen].map(k => k.split('|')[0]));
        const brute = bruteForce(board, rack);
        bruteFound += brute.length;
        for (const p of brute) {
          if (!keys.has(keyOf(p))) check(false, `seed ${seed} move ${moves}: generator missed ${JSON.stringify(p)} rack ${rack.join('')}`);
        }
      }
    }
    const t0 = Date.now();
    const move = MC.chooseMove(board, rack, dicts, levels[turn], bag.length, rnd);
    maxMs = Math.max(maxMs, Date.now() - t0);
    if (move) {
      const v = MC.validate(board, move.tiles, full);
      check(v.ok && v.score === move.score, `chosen move valid seed ${seed}`);
      move.tiles.forEach(t => {
        board[t.i] = t.ch;
        const at = rack.indexOf(t.ch >= 'a' ? '?' : t.ch);
        check(at >= 0, 'tile from rack');
        rack.splice(at, 1);
      });
      scores[turn] += v.score;
      while (rack.length < 7 && bag.length) rack.push(bag.pop());
      passes = 0;
      if (!rack.length && !bag.length) break;
    } else {
      passes++;
      if (passes >= 6) break;
    }
    turn = 1 - turn;
    moves++;
  }
  return { scores, moves, maxMs, totalChecked };
}

const t0 = Date.now();
for (const seed of [1, 2, 3, 4, 5, 6]) {
  const r = simulate(seed, [5, 3], true);
  console.log(`checked game ${seed}: ${r.moves} turns, scores ${r.scores}, ${r.totalChecked} moves verified, slowest pick ${r.maxMs} ms`);
}
console.log(`brute force found ${bruteFound} short-word moves, all generated`);
const levelTotals = {};
for (const lv of [1, 2, 3, 4, 5]) {
  let sum = 0, slow = 0;
  for (const seed of [11, 12, 13, 14]) {
    const r = simulate(seed * 7 + lv, [lv, 5], false);
    sum += r.scores[0]; slow = Math.max(slow, r.maxMs);
  }
  levelTotals[lv] = Math.round(sum / 4);
  console.log(`level ${lv}: average ${levelTotals[lv]} points against level 5, slowest pick ${slow} ms`);
}
check(levelTotals[1] < levelTotals[3] && levelTotals[3] < levelTotals[5], 'levels get stronger');
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
