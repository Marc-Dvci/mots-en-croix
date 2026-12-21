/* Finds every legal move for a rack (anchor-square method of Appel and Jacobson).
   Moves are generated row by row; columns are handled on a transposed copy. */
(function (MC) {
  'use strict';

  var N = MC.N, ALL = (1 << 26) - 1, BLANK = 26;
  var VAL = new Int8Array(26);
  var LMT = new Int8Array(N * N), WMT = new Int8Array(N * N);
  (function () {
    for (var i = 0; i < 26; i++) VAL[i] = MC.VALUES[String.fromCharCode(65 + i)];
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      LMT[r * N + c] = MC.LM[c * N + r];
      WMT[r * N + c] = MC.WM[c * N + r];
    }
  })();

  /* board: 225 strings ('' / 'A' / 'a' for a joker); rack: array like ['A','?',...]
     onMove(count, positions, letterCodes, isJoker, score, rackLeftCounts) is called for
     each move; the arrays are reused, so copy what you keep. */
  function generate(board, rack, dawg, onMove) {
    var E = dawg.e, ROOT = dawg.root;
    var counts = new Int8Array(27);
    rack.forEach(function (ch) { counts[ch === '?' ? BLANK : ch.charCodeAt(0) - 65]++; });

    var g = new Int8Array(N * N), gv = new Int8Array(N * N);
    var mask = new Int32Array(N * N), csum = new Int16Array(N * N);
    var hasX = new Uint8Array(N * N), anchor = new Uint8Array(N * N);
    var pPos = new Int16Array(8), pCode = new Int8Array(8), pBlank = new Uint8Array(8);
    var outPos = new Int16Array(8);
    var np = 0, row = 0, anc = 0, transposed = false, empty = true, LMc = MC.LM, WMc = MC.WM;

    function load(t) {
      transposed = t;
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
        var ch = board[t ? c * N + r : r * N + c];
        g[r * N + c] = ch ? ch.toUpperCase().charCodeAt(0) - 65 : -1;
        gv[r * N + c] = ch ? MC.tileValue(ch) : 0;
      }
      LMc = t ? LMT : MC.LM;
      WMc = t ? WMT : MC.WM;
    }

    /* Letters allowed on each empty square by the column word it would join. */
    function crossChecks() {
      for (var i = 0; i < N * N; i++) {
        hasX[i] = 0; csum[i] = 0;
        if (g[i] >= 0) { mask[i] = 0; continue; }
        var r = (i / N) | 0, c = i % N, k;
        var up = r; while (up > 0 && g[(up - 1) * N + c] >= 0) up--;
        var dn = r; while (dn < N - 1 && g[(dn + 1) * N + c] >= 0) dn++;
        if (up === r && dn === r) { mask[i] = ALL; continue; }
        hasX[i] = 1;
        var s = 0, node = ROOT, ok = true;
        for (k = up; k < r; k++) {
          s += gv[k * N + c];
          if (ok) {
            var idx = dawg.edge(node, g[k * N + c]);
            if (idx < 0) ok = false; else node = E[idx] >>> 7;
          }
        }
        for (k = r + 1; k <= dn; k++) s += gv[k * N + c];
        csum[i] = s;
        var m = 0;
        if (ok && node !== 0) {
          for (var j = node, more = true; more; j++) {
            var v = E[j];
            more = (v & 64) === 0;
            if (dn === r) {
              if (v & 32) m |= 1 << (v & 31);
            } else {
              var n2 = v >>> 7, last = -1, good = true;
              for (k = r + 1; k <= dn; k++) {
                last = dawg.edge(n2, g[k * N + c]);
                if (last < 0) { good = false; break; }
                n2 = E[last] >>> 7;
              }
              if (good && (E[last] & 32)) m |= 1 << (v & 31);
            }
          }
        }
        mask[i] = m;
      }
    }

    function findAnchors() {
      empty = true;
      for (var i = 0; i < N * N; i++) if (g[i] >= 0) { empty = false; break; }
      for (i = 0; i < N * N; i++) {
        anchor[i] = 0;
        if (g[i] >= 0) continue;
        var r = (i / N) | 0, c = i % N;
        if ((r > 0 && g[i - N] >= 0) || (r < N - 1 && g[i + N] >= 0) ||
            (c > 0 && g[i - 1] >= 0) || (c < N - 1 && g[i + 1] >= 0)) anchor[i] = 1;
      }
      if (empty) anchor[MC.CENTER] = 1;
    }

    function record(sum, wm, cross) {
      if (transposed && np === 1 && hasX[pPos[0]]) return; // already found across
      for (var t = 0; t < np; t++) {
        var p = pPos[t];
        outPos[t] = transposed ? (p % N) * N + ((p / N) | 0) : p;
      }
      onMove(np, outPos, pCode, pBlank, sum * wm + cross + (np === 7 ? MC.BINGO : 0), counts);
    }

    function extend(node, col, sum, wm, cross, isWord) {
      if (col >= N) {
        if (col > anc && isWord) record(sum, wm, cross);
        return;
      }
      var pos = row * N + col, code = g[pos];
      if (code < 0) {
        if (col > anc && isWord) record(sum, wm, cross);
        if (node === 0) return;
        var m = mask[pos];
        if (m === 0) return;
        var lm = LMc[pos], w = WMc[pos], hx = hasX[pos], cs = csum[pos];
        for (var j = node, more = true; more; j++) {
          var v = E[j];
          more = (v & 64) === 0;
          var L = v & 31;
          if (!(m & (1 << L))) continue;
          var child = v >>> 7, eow = (v & 32) !== 0;
          if (counts[L] > 0) {
            var ls = VAL[L] * lm;
            counts[L]--; pPos[np] = pos; pCode[np] = L; pBlank[np] = 0; np++;
            extend(child, col + 1, sum + ls, wm * w, cross + (hx ? (cs + ls) * w : 0), eow);
            np--; counts[L]++;
          }
          if (counts[BLANK] > 0) {
            counts[BLANK]--; pPos[np] = pos; pCode[np] = L; pBlank[np] = 1; np++;
            extend(child, col + 1, sum, wm * w, cross + (hx ? cs * w : 0), eow);
            np--; counts[BLANK]++;
          }
        }
      } else {
        if (node === 0) return;
        var idx = dawg.edge(node, code);
        if (idx < 0) return;
        var v2 = E[idx];
        extend(v2 >>> 7, col + 1, sum + gv[pos], wm, cross, (v2 & 32) !== 0);
      }
    }

    /* Builds every prefix that fits on the free squares left of the anchor. */
    function leftPart(node, limit) {
      var sum = 0, wm = 1;
      for (var t = 0; t < np; t++) {
        var pos = row * N + anc - np + t;
        pPos[t] = pos;
        sum += (pBlank[t] ? 0 : VAL[pCode[t]]) * LMc[pos];
        wm *= WMc[pos];
      }
      extend(node, anc, sum, wm, 0, false);
      if (limit <= 0 || node === 0) return;
      for (var j = node, more = true; more; j++) {
        var v = E[j];
        more = (v & 64) === 0;
        var L = v & 31, child = v >>> 7;
        if (child === 0) continue;
        if (counts[L] > 0) {
          counts[L]--; pCode[np] = L; pBlank[np] = 0; np++;
          leftPart(child, limit - 1);
          np--; counts[L]++;
        }
        if (counts[BLANK] > 0) {
          counts[BLANK]--; pCode[np] = L; pBlank[np] = 1; np++;
          leftPart(child, limit - 1);
          np--; counts[BLANK]++;
        }
      }
    }

    function rows() {
      for (row = 0; row < N; row++) {
        for (var a = 0; a < N; a++) {
          var i = row * N + a;
          if (!anchor[i]) continue;
          anc = a;
          np = 0;
          if (a > 0 && g[i - 1] >= 0) {
            var s = a - 1;
            while (s > 0 && g[row * N + s - 1] >= 0) s--;
            var node = ROOT, sum = 0, ok = true;
            for (var k = s; k < a; k++) {
              var idx = dawg.edge(node, g[row * N + k]);
              if (idx < 0) { ok = false; break; }
              node = E[idx] >>> 7;
              sum += gv[row * N + k];
            }
            if (ok) extend(node, a, sum, 1, 0, false);
          } else {
            var limit = 0, k2 = a - 1;
            while (k2 >= 0 && g[row * N + k2] < 0 && !anchor[row * N + k2]) { limit++; k2--; }
            leftPart(ROOT, limit);
          }
        }
      }
    }

    load(false); crossChecks(); findAnchors(); rows();
    if (!empty) { load(true); crossChecks(); findAnchors(); rows(); }
  }

  /* Copies a move from generate() into [{i, ch}] (lowercase ch for a joker). */
  function toTiles(count, pos, code, blank) {
    var tiles = [];
    for (var t = 0; t < count; t++) {
      var ch = String.fromCharCode(65 + code[t]);
      tiles.push({ i: pos[t], ch: blank[t] ? ch.toLowerCase() : ch });
    }
    return tiles;
  }

  MC.generateMoves = generate;
  MC.toTiles = toTiles;
})(typeof globalThis !== 'undefined' ? (globalThis.MC = globalThis.MC || {}) : (self.MC = self.MC || {}));
