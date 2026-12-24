/* Mots en croix: the page (board, rack, buttons, dialogs, saved game). */
(function () {
  'use strict';

  var MC = window.MC, N = MC.N;
  var SAVE_KEY = 'mots-en-croix/partie';
  var STATS_KEY = 'mots-en-croix/stats';
  var PREFS_KEY = 'mots-en-croix/prefs';
  var COMPUTER_PAUSE = 1100;
  var LEVELS = [
    { n: 1, name: 'Très facile', help: 'Joue des mots courants qui rapportent peu.' },
    { n: 2, name: 'Facile', help: 'Joue des mots courants, sans se presser.' },
    { n: 3, name: 'Moyen', help: 'Un adversaire de bonne compagnie.' },
    { n: 4, name: 'Fort', help: 'Joue de bons coups, avec des mots courants.' },
    { n: 5, name: 'Champion', help: 'Connaît tous les mots du dictionnaire.' }
  ];
  var PREMIUM_TEXT = { TW: ['×3', 'mot'], DW: ['×2', 'mot'], TL: ['×3', 'lettre'], DL: ['×2', 'lettre'] };
  var PROBLEMS = {
    line: 'Les lettres doivent être sur une même ligne, ou dans une même colonne.',
    gap: 'Il ne doit pas rester de case vide entre vos lettres.',
    center: 'Le premier mot doit passer par l’étoile, au centre du plateau.',
    single: 'Le premier mot doit avoir au moins deux lettres.',
    connect: 'Votre mot doit toucher une lettre déjà posée sur le plateau.'
  };

  var dict = null, dicts = null;
  var state = null;
  var pending = [];        // tiles put down this turn: {id, i, ch}
  var selectedId = null;   // rack tile chosen by a tap
  var cursor = null;       // typing cursor {i, dir}
  var undoStack = [];
  var busy = false;        // the computer is playing
  var fresh = {};          // squares to animate on the next drawing
  var pointerKind = 'mouse';
  var drag = null;
  var modalCancel = null, modalDismissable = true;
  var prefs = load(PREFS_KEY, { level: 2 });
  var stats = load(STATS_KEY, { played: 0, won: 0, best: 0 });
  var els = {};

  /* ---------- small helpers ---------- */

  function load(key, fallback) {
    try { var s = localStorage.getItem(key); return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; }
  }
  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: play without saving */ }
  }
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) {
      if (c !== null && c !== undefined) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }
  function plural(n, word) { return n + ' ' + word + (Math.abs(n) > 1 ? 's' : ''); }
  function points(n) { return plural(n, 'point'); }
  function quote(w) { return '« ' + w + ' »'; }
  function defLink(word, label) {
    return h('a', {
      class: 'def', target: '_blank', rel: 'noopener',
      href: 'https://fr.wiktionary.org/w/index.php?search=' + encodeURIComponent(word.toLowerCase()),
      text: label
    });
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------- game state ---------- */

  function save() { if (state) store(SAVE_KEY, state); }

  function canAct() {
    return !!(dict && state && !state.over && state.turn === 'p' && !busy);
  }

  function drawTile() {
    return state.bag.splice(Math.floor(Math.random() * state.bag.length), 1)[0];
  }
  function fillPlayer() {
    while (state.rack.length < 7 && state.bag.length) state.rack.push({ id: state.nextId++, ch: drawTile() });
  }
  function fillComputer() {
    while (state.cpu.length < 7 && state.bag.length) state.cpu.push(drawTile());
  }

  function newGame(level) {
    state = {
      v: 2, level: level, board: [], bag: MC.newBag(), rack: [], cpu: [],
      scores: { p: 0, c: 0 }, turn: 'p', history: [], cpuPasses: 0, over: false,
      last: [], nextId: 1, ended: null
    };
    for (var i = 0; i < N * N; i++) state.board.push('');
    fillPlayer();
    fillComputer();
    pending = []; selectedId = null; cursor = null; undoStack = []; busy = false;
    prefs.level = level;
    store(PREFS_KEY, prefs);
    save();
    update();
    say('À vous de commencer ! Posez un mot sur l’étoile, changez des lettres ou passez votre tour.');
  }

  function validState(s) {
    return s && s.v === 2 && s.board && s.board.length === N * N && s.rack && s.cpu && s.bag && s.scores && s.history;
  }

  function canFinish() {
    return state && !state.over && (state.passedEmpty || state.cpuPasses >= 2);
  }

  function pushUndo() {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length > 40) undoStack.shift();
  }

  function rackTile(id) {
    for (var k = 0; k < state.rack.length; k++) if (state.rack[k].id === id) return state.rack[k];
    return null;
  }
  function pendingById(id) {
    for (var k = 0; k < pending.length; k++) if (pending[k].id === id) return pending[k];
    return null;
  }
  function pendingAt(i) {
    for (var k = 0; k < pending.length; k++) if (pending[k].i === i) return pending[k];
    return null;
  }
  function removePending(id) {
    pending = pending.filter(function (p) { return p.id !== id; });
  }
  function pendingTiles() {
    return pending.map(function (p) { return { i: p.i, ch: p.ch }; });
  }
  function mainWord(v) {
    var best = v.words[0];
    v.words.forEach(function (w) { if (w.word.length > best.word.length) best = w; });
    return best;
  }

  /* ---------- drawing ---------- */

  function tileEl(ch, o) {
    o = o || {};
    var joker = ch === '?' || ch >= 'a';
    var letter = ch === '?' ? '' : ch.toUpperCase();
    var cls = 'tile' + (joker ? ' joker' : '') + (o.pending ? ' pending' : '') + (o.last ? ' last' : '') +
      (o.selected ? ' selected' : '') + (o.fresh ? ' fresh' : '');
    var label = joker ? (letter ? 'Joker, lettre ' + letter : 'Joker') : 'Lettre ' + letter + ', ' + points(MC.VALUES[letter]);
    var t = h('div', { class: cls, 'data-id': o.id || null, 'aria-label': label, role: o.id ? 'button' : null });
    t.appendChild(h('span', { class: 'L', text: letter }));
    if (!joker) t.appendChild(h('span', { class: 'v', text: String(MC.VALUES[letter]) }));
    return t;
  }

  function buildBoard() {
    var frag = document.createDocumentFragment();
    for (var i = 0; i < N * N; i++) {
      var p = MC.PREMIUM[i];
      frag.appendChild(h('div', { class: 'cell' + (p ? ' p-' + p : '') + (i === MC.CENTER ? ' center' : ''), 'data-i': String(i) }));
    }
    els.board.appendChild(frag);
    els.cells = els.board.children;
  }

  function renderBoard() {
    var pend = {}, last = {};
    pending.forEach(function (p) { pend[p.i] = p; });
    if (state) state.last.forEach(function (i) { last[i] = true; });
    for (var i = 0; i < N * N; i++) {
      var cell = els.cells[i];
      var ch = state ? state.board[i] : '';
      cell.textContent = '';
      cell.classList.toggle('filled', !!ch);
      cell.classList.toggle('cursor', !!(cursor && cursor.i === i));
      cell.classList.toggle('down', !!(cursor && cursor.i === i && cursor.dir === N));
      if (ch) {
        cell.appendChild(tileEl(ch, { last: last[i], fresh: fresh[i] }));
      } else if (pend[i]) {
        cell.appendChild(tileEl(pend[i].ch || '?', { id: pend[i].id, pending: true }));
      } else if (i === MC.CENTER) {
        cell.appendChild(h('span', { class: 'star', text: '★', 'aria-hidden': 'true' }));
      } else if (MC.PREMIUM[i]) {
        var t = PREMIUM_TEXT[MC.PREMIUM[i]];
        cell.appendChild(h('span', { class: 'plabel' }, [h('b', { text: t[0] }), h('small', { text: t[1] })]));
      }
    }
    fresh = {};
  }

  function renderRack() {
    els.rack.textContent = '';
    if (!state) return;
    var used = {};
    pending.forEach(function (p) { used[p.id] = true; });
    state.rack.forEach(function (t) {
      if (!used[t.id]) els.rack.appendChild(tileEl(t.ch, { id: t.id, selected: selectedId === t.id }));
    });
  }

  function renderPanel() {
    if (!state) return;
    els.scoreP.textContent = state.scores.p;
    els.scoreC.textContent = state.scores.c;
    els.boxP.classList.toggle('active', !state.over && state.turn === 'p');
    els.boxC.classList.toggle('active', !state.over && state.turn === 'c');
    els.lvl.textContent = '· ' + LEVELS[state.level - 1].name.toLowerCase();
    var n = state.bag.length;
    els.bag.textContent = n ? plural(n, 'lettre') + ' dans le sac' : 'Le sac est vide';

    els.lastmove.textContent = '';
    for (var k = state.history.length - 1; k >= 0; k--) {
      var e = state.history[k];
      if (e.who !== 'c' || e.kind === 'end') continue;
      if (e.kind === 'play') {
        els.lastmove.appendChild(document.createTextNode('L’ordinateur a joué '));
        els.lastmove.appendChild(h('strong', { text: e.word }));
        els.lastmove.appendChild(document.createTextNode(' : ' + points(e.score) + '.'));
        els.lastmove.appendChild(defLink(e.word, 'Que veut dire ce mot ?'));
      } else if (e.kind === 'exchange') {
        els.lastmove.textContent = 'L’ordinateur a changé ' + plural(e.count, 'lettre') + '.';
      } else {
        els.lastmove.textContent = 'L’ordinateur a passé son tour.';
      }
      break;
    }

    els.history.textContent = '';
    if (!state.history.length) els.history.appendChild(h('li', { class: 'empty', text: 'Aucun coup pour le moment.' }));
    for (k = state.history.length - 1; k >= 0; k--) {
      e = state.history[k];
      var li = h('li', { class: 'h-' + e.who });
      li.appendChild(h('span', { class: 'h-who', text: e.who === 'p' ? 'Vous' : 'Ordinateur' }));
      if (e.kind === 'play') {
        li.appendChild(h('span', { class: 'h-word', text: e.word }));
        if (e.bingo) li.appendChild(h('span', { class: 'badge', text: '7 lettres' }));
        li.appendChild(h('span', { class: 'h-pts', text: '+' + e.score }));
      } else if (e.kind === 'exchange') {
        li.appendChild(h('span', { class: 'h-note', text: 'a changé ' + plural(e.count, 'lettre') }));
      } else if (e.kind === 'pass') {
        li.appendChild(h('span', { class: 'h-note', text: 'a passé son tour' }));
      } else if (e.kind === 'end') {
        li.appendChild(h('span', { class: 'h-note', text: e.note }));
        li.appendChild(h('span', { class: 'h-pts', text: (e.score > 0 ? '+' : '') + e.score }));
      }
      els.history.appendChild(li);
    }
  }

  function renderButtons() {
    var act = canAct();
    var ready = pending.length && pending.every(function (p) { return p.ch; });
    var v = act && ready ? MC.validate(state.board, pendingTiles(), dict) : null;
    if (state && state.over) {
      els.play.disabled = false;
      els.play.textContent = 'Nouvelle partie';
    } else {
      els.play.disabled = !(v && v.ok);
      els.play.textContent = v && v.ok ? 'Jouer (' + points(v.score).replace(' ', '\u00a0') + ')' : 'Jouer';
    }
    els.recall.disabled = !(act && pending.length);
    els.shuffle.disabled = !(state && !state.over && state.rack.length > 1);
    els.exchange.disabled = !act;
    els.pass.disabled = !act;
    els.pass.textContent = canFinish() ? 'Terminer' : 'Passer mon tour';
    els.hint.disabled = !act;
    els.undo.disabled = !(dict && !busy && undoStack.length && state && !state.over);
  }

  function render() {
    renderBoard();
    renderRack();
    renderPanel();
    renderButtons();
  }

  function say(text, tone, extra) {
    els.message.className = 'message' + (tone ? ' ' + tone : '');
    els.message.textContent = '';
    els.message.appendChild(document.createTextNode(text));
    (extra || []).forEach(function (n) { els.message.appendChild(n); });
  }

  /* Re-draws and explains what the tiles on the board are worth. */
  function update() {
    render();
    if (!state || busy) return;
    if (state.over) { say(endSummary(), 'good'); return; }
    if (!pending.length) {
      if (state.history.length) say('À vous de jouer !');
      return;
    }
    if (pending.some(function (p) { return !p.ch; })) { say('Choisissez la lettre du joker.'); return; }
    var v = MC.validate(state.board, pendingTiles(), dict);
    if (v.ok) {
      var main = mainWord(v);
      var detail = [];
      if (v.words.length > 1) {
        detail.push(h('span', { class: 'detail', text: v.words.map(function (w) { return w.word + ' ' + w.score; }).join('  +  ') }));
      }
      if (v.bingo) detail.push(h('span', { class: 'detail', text: 'Bravo, les 7 lettres : 50 points de bonus !' }));
      say(quote(main.word) + ' : ' + points(v.score) + '. Appuyez sur « Jouer » pour valider.', 'good', detail);
    } else if (v.code === 'words') {
      var list = v.unknown.map(quote);
      var text = list.length === 1 ? list[0] + ' n’est pas dans le dictionnaire.'
        : list.join(' et ') + ' ne sont pas dans le dictionnaire.';
      say(text, 'warn', [
        h('span', { class: 'detail', text: 'Si vous êtes sûre de votre mot, vous pouvez le jouer quand même.' }),
        h('button', { type: 'button', class: 'btn small inline-btn', text: 'Le jouer quand même', onclick: function () { play(true); } })
      ]);
    } else if (PROBLEMS[v.code]) {
      say(PROBLEMS[v.code], 'warn');
    }
  }

  /* ---------- putting tiles down ---------- */

  function placeTile(id, i) {
    var tile = rackTile(id);
    if (!tile || state.board[i]) return;
    var p = pendingById(id);
    if (p) { p.i = i; update(); return; }
    p = { id: id, i: i, ch: tile.ch === '?' ? null : tile.ch };
    pending.push(p);
    update();
    if (!p.ch) askJoker(p);
  }

  function recall() {
    pending = []; selectedId = null;
    update();
  }

  function tapTile(id, onBoard) {
    if (onBoard) {
      if (!canAct()) return;
      var p = pendingById(id);
      if (!p) return;
      if (selectedId && selectedId !== id) {
        var sel = selectedId;
        selectedId = null;
        removePending(id);
        placeTile(sel, p.i);
      } else {
        removePending(id);
        update();
      }
      return;
    }
    selectedId = selectedId === id ? null : id;
    if (selectedId && canAct()) {
      render();
      say('Touchez maintenant la case où poser cette lettre.');
    } else {
      update();
    }
  }

  function tapCell(i) {
    if (!canAct() || state.board[i] || pendingAt(i)) return;
    if (selectedId) {
      var id = selectedId;
      selectedId = null;
      placeTile(id, i);
      return;
    }
    if (pointerKind === 'mouse') {
      cursor = cursor && cursor.i === i ? { i: i, dir: cursor.dir === 1 ? N : 1 } : { i: i, dir: 1 };
      render();
      say(cursor.dir === 1
        ? 'Tapez votre mot au clavier : il s’écrira vers la droite. Cliquez encore sur la case pour écrire vers le bas.'
        : 'Tapez votre mot au clavier : il s’écrira vers le bas. Cliquez encore sur la case pour écrire vers la droite.');
    } else {
      say('Touchez d’abord une lettre de votre chevalet, puis cette case.');
    }
  }

  function nextSquare(i, dir) {
    if (dir === 1) return i % N === N - 1 ? -1 : i + 1;
    return i + N < N * N ? i + N : -1;
  }
  function freeFrom(i, dir) {
    while (i >= 0 && (state.board[i] || pendingAt(i))) i = nextSquare(i, dir);
    return i;
  }

  function typeLetter(L) {
    if (!canAct() || !cursor) return;
    var i = freeFrom(cursor.i, cursor.dir);
    if (i < 0) return;
    var used = {};
    pending.forEach(function (p) { used[p.id] = true; });
    var tile = null, k;
    for (k = 0; k < state.rack.length && !tile; k++) if (!used[state.rack[k].id] && state.rack[k].ch === L) tile = state.rack[k];
    for (k = 0; k < state.rack.length && !tile; k++) if (!used[state.rack[k].id] && state.rack[k].ch === '?') tile = state.rack[k];
    if (!tile) { say('Vous n’avez pas de ' + L + ' sur votre chevalet.', 'warn'); return; }
    pending.push({ id: tile.id, i: i, ch: tile.ch === '?' ? L.toLowerCase() : L });
    var nxt = freeFrom(nextSquare(i, cursor.dir), cursor.dir);
    cursor = nxt >= 0 ? { i: nxt, dir: cursor.dir } : null;
    update();
  }

  function backspace() {
    if (!canAct() || !pending.length) return;
    var p = pending.pop();
    cursor = { i: p.i, dir: cursor ? cursor.dir : 1 };
    update();
  }

  /* ---------- drag and drop (mouse and touch) ---------- */

  function onPointerDown(e) {
    pointerKind = e.pointerType || 'mouse';
    if (e.button) return;
    var t = e.target.closest && e.target.closest('.tile[data-id]');
    if (!t || !state || state.over) return;
    drag = {
      id: +t.getAttribute('data-id'), el: t, onBoard: !!t.closest('#board'),
      x0: e.clientX, y0: e.clientY, moved: false, ghost: null, over: null
    };
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (!drag) return;
    var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moved) {
      if (dx * dx + dy * dy < 64) return;
      drag.moved = true;
      selectedId = null;
      drag.ghost = drag.el.cloneNode(true);
      drag.ghost.className = drag.el.className.replace(/\b(selected|pending|fresh)\b/g, '') + ' ghost';
      document.body.appendChild(drag.ghost);
      drag.el.classList.add('dragging');
    }
    var size = drag.ghost.offsetWidth;
    var lift = drag.touch || e.pointerType !== 'mouse' ? size * 0.9 : size / 2;
    drag.ghost.style.transform = 'translate(' + (e.clientX - size / 2) + 'px,' + (e.clientY - lift) + 'px)';
    var target = document.elementFromPoint(e.clientX, e.clientY - (e.pointerType !== 'mouse' ? size * 0.4 : 0));
    var cell = target && target.closest ? target.closest('.cell') : null;
    if (drag.over && drag.over !== cell) drag.over.classList.remove('drop-target');
    if (cell && canAct() && !state.board[+cell.getAttribute('data-i')]) {
      cell.classList.add('drop-target');
      drag.over = cell;
    } else {
      drag.over = null;
    }
    e.preventDefault();
  }

  function onPointerUp(e) {
    if (!drag) return;
    var d = drag;
    drag = null;
    if (!d.moved) { tapTile(d.id, d.onBoard); return; }
    if (d.ghost) d.ghost.remove();
    if (d.over) d.over.classList.remove('drop-target');
    var cell = d.over;
    var target = document.elementFromPoint(e.clientX, e.clientY);
    if (cell && canAct()) {
      var i = +cell.getAttribute('data-i');
      var other = pendingAt(i);
      if (other && other.id !== d.id) removePending(other.id);
      if (!other || other.id !== d.id) { placeTile(d.id, i); return; }
    } else if (target && target.closest && target.closest('#rack-wrap')) {
      if (d.onBoard && canAct()) removePending(d.id);
      moveInRack(d.id, e.clientX);
    }
    update();
  }

  function onPointerCancel() {
    if (!drag) return;
    if (drag.ghost) drag.ghost.remove();
    if (drag.over) drag.over.classList.remove('drop-target');
    drag = null;
    update();
  }

  function moveInRack(id, x) {
    var tiles = els.rack.querySelectorAll('.tile[data-id]');
    var beforeId = null;
    for (var k = 0; k < tiles.length; k++) {
      var tid = +tiles[k].getAttribute('data-id');
      if (tid === id) continue;
      var r = tiles[k].getBoundingClientRect();
      if (x < r.left + r.width / 2) { beforeId = tid; break; }
    }
    var tile = rackTile(id);
    state.rack = state.rack.filter(function (t) { return t.id !== id; });
    var at = beforeId === null ? state.rack.length : state.rack.indexOf(rackTile(beforeId));
    state.rack.splice(at, 0, tile);
    save();
  }

  /* ---------- turns ---------- */

  function play(force) {
    if (state && state.over) { openNewGame(false); return; }
    if (!canAct() || !pending.length || pending.some(function (p) { return !p.ch; })) return;
    var tiles = pendingTiles();
    var v = MC.validate(state.board, tiles, dict);
    if (!v.ok && !(force === true && v.code === 'words')) { update(); return; }
    pushUndo();
    tiles.forEach(function (t) { state.board[t.i] = t.ch; });
    var ids = {};
    pending.forEach(function (p) { ids[p.id] = true; });
    state.rack = state.rack.filter(function (t) { return !ids[t.id]; });
    state.scores.p += v.score;
    state.history.push({ who: 'p', kind: 'play', word: mainWord(v).word, score: v.score, bingo: !!v.bingo });
    state.last = [];
    pending = []; selectedId = null; cursor = null;
    fillPlayer();
    if (!state.rack.length && !state.bag.length) { finish('p'); return; }
    if (state.cpuPasses >= 2) {
      save();
      update();
      say('L’ordinateur a terminé. À vous de rejouer !');
      return;
    }
    computerTurn();
  }

  function pass() {
    if (!canAct()) return;
    var ending = canFinish();
    modal({
      title: ending ? 'Terminer votre jeu ?' : 'Passer votre tour ?',
      body: [h('p', { text: ending
        ? 'Vous ne poserez plus de lettres. L’ordinateur finira de jouer s’il le peut.'
        : 'Vous ne posez rien ce tour-ci, et c’est à l’ordinateur de jouer.' })],
      actions: [
        { label: ending ? 'Oui, terminer' : 'Oui, passer mon tour', primary: true, onClick: function () {
          closeModal();
          pushUndo();
          pending = []; selectedId = null; cursor = null;
          state.history.push({ who: 'p', kind: 'pass' });
          if (ending && state.cpuPasses) { finish(null); return; }
          if (ending) state.playerDone = true;
          if (!state.bag.length) state.passedEmpty = true;
          computerTurn();
        } },
        { label: 'Non, continuer' }
      ]
    });
  }

  function openExchange() {
    if (!canAct()) return;
    if (state.bag.length < 7) {
      say('Il reste moins de 7 lettres dans le sac : on ne peut plus changer de lettres.', 'warn');
      return;
    }
    pending = []; selectedId = null; cursor = null;
    update();
    var chosen = {};
    var okBtn;
    var box = h('div', { class: 'exchange-tiles' });
    function refresh() {
      var n = Object.keys(chosen).filter(function (k) { return chosen[k]; }).length;
      okBtn.disabled = !n;
      okBtn.textContent = n ? 'Changer ' + (n === 1 ? 'cette lettre' : 'ces ' + n + ' lettres') : 'Changer ces lettres';
    }
    state.rack.forEach(function (t) {
      var b = h('button', { type: 'button', 'aria-pressed': 'false' }, [tileEl(t.ch)]);
      b.addEventListener('click', function () {
        chosen[t.id] = !chosen[t.id];
        b.classList.toggle('on', chosen[t.id]);
        b.setAttribute('aria-pressed', String(chosen[t.id]));
        refresh();
      });
      box.appendChild(b);
    });
    modal({
      title: 'Changer des lettres',
      body: [
        h('p', { text: 'Touchez les lettres que vous voulez remettre dans le sac. Vous en piocherez autant de nouvelles.' }),
        box,
        h('p', { class: 'note', text: 'Changer des lettres compte comme votre tour.' })
      ],
      actions: [
        { label: 'Changer ces lettres', primary: true, id: 'exchange-ok', onClick: function () {
          var ids = Object.keys(chosen).filter(function (k) { return chosen[k]; }).map(Number);
          if (!ids.length) return;
          closeModal();
          pushUndo();
          var back = [];
          state.rack = state.rack.filter(function (t) {
            if (ids.indexOf(t.id) >= 0) { back.push(t.ch); return false; }
            return true;
          });
          fillPlayer();
          back.forEach(function (ch) { state.bag.push(ch); });
          state.history.push({ who: 'p', kind: 'exchange', count: back.length });
          computerTurn();
        } },
        { label: 'Annuler' }
      ]
    });
    okBtn = document.getElementById('exchange-ok');
    refresh();
  }

  function hint() {
    if (!canAct()) return;
    pending = []; selectedId = null; cursor = null;
    var rack = state.rack.map(function (t) { return t.ch; });
    var m = MC.bestMove(state.board, rack, dicts.common) || MC.bestMove(state.board, rack, dicts.full);
    if (!m) {
      update();
      say('Je ne trouve aucun mot avec vos lettres. Vous pouvez changer des lettres, ou passer votre tour.', 'warn');
      return;
    }
    var free = state.rack.slice();
    m.tiles.forEach(function (t) {
      var want = t.ch >= 'a' ? '?' : t.ch;
      for (var k = 0; k < free.length; k++) {
        if (free[k].ch === want) {
          pending.push({ id: free[k].id, i: t.i, ch: t.ch });
          free.splice(k, 1);
          return;
        }
      }
    });
    update();
    var v = MC.validate(state.board, pendingTiles(), dict);
    say('Une idée : ' + quote(mainWord(v).word) + ' pour ' + points(v.score) + '. Appuyez sur « Jouer » pour le poser.', 'good');
  }

  function undo() {
    if (busy || !undoStack.length || (state && state.over)) return;
    state = JSON.parse(undoStack.pop());
    pending = []; selectedId = null; cursor = null;
    save();
    update();
    say('Votre dernier coup est annulé. À vous de rejouer.');
  }

  function computerTurn() {
    busy = true;
    state.turn = 'c';
    save();
    render();
    say('L’ordinateur réfléchit…', 'wait');
    var t0 = Date.now();
    setTimeout(function () {
      var res;
      try {
        var m = MC.chooseMove(state.board, state.cpu, dicts, state.level, state.bag.length);
        if (m) res = { kind: 'play', tiles: m.tiles };
        else if (state.bag.length >= 7) res = { kind: 'exchange', letters: MC.lettersToExchange(state.cpu) };
        else res = { kind: 'pass' };
      } catch (err) {
        if (window.console) console.error(err);
        res = { kind: 'pass' };
      }
      setTimeout(function () { applyComputer(res); }, Math.max(0, COMPUTER_PAUSE - (Date.now() - t0)));
    }, 50);
  }

  function takeFromCpu(ch) {
    var k = state.cpu.indexOf(ch);
    if (k >= 0) state.cpu.splice(k, 1);
  }

  function applyComputer(res) {
    if (res.kind === 'play') {
      var v = MC.validate(state.board, res.tiles, dict);
      if (!v.ok) {
        res = { kind: 'pass' };
      } else {
        res.tiles.forEach(function (t) {
          state.board[t.i] = t.ch;
          takeFromCpu(t.ch >= 'a' ? '?' : t.ch);
          fresh[t.i] = true;
        });
        state.scores.c += v.score;
        state.last = res.tiles.map(function (t) { return t.i; });
        state.history.push({ who: 'c', kind: 'play', word: mainWord(v).word, score: v.score, bingo: !!v.bingo });
        fillComputer();
        state.cpuPasses = 0;
        if (!state.cpu.length && !state.bag.length) { busy = false; finish('c'); return; }
      }
    }
    if (res.kind === 'exchange') {
      res.letters.forEach(takeFromCpu);
      fillComputer();
      res.letters.forEach(function (ch) { state.bag.push(ch); });
      state.history.push({ who: 'c', kind: 'exchange', count: res.letters.length });
      state.last = [];
      state.cpuPasses = 0;
    } else if (res.kind === 'pass') {
      state.history.push({ who: 'c', kind: 'pass' });
      state.last = [];
      if (state.bag.length < 7) state.cpuPasses = (state.cpuPasses || 0) + 1;
    }
    busy = false;
    if (state.playerDone) {
      if (res.kind === 'pass') { finish(null); return; }
      computerTurn();
      return;
    }
    state.turn = 'p';
    save();
    update();
    say(state.cpuPasses >= 2 ? 'L’ordinateur a terminé. Jouez encore ou choisissez « Terminer ».' : 'À vous de jouer !');
  }

  /* outWho: 'p' or 'c' when that player used all their letters, null when both kept passing. */
  function finish(outWho) {
    var pLeft = MC.rackValue(state.rack.map(function (t) { return t.ch; }));
    var cLeft = MC.rackValue(state.cpu);
    if (outWho === 'p') {
      state.scores.p += cLeft; state.scores.c -= cLeft;
      state.history.push({ who: 'p', kind: 'end', note: 'a posé toutes ses lettres', score: cLeft });
      state.history.push({ who: 'c', kind: 'end', note: 'lettres restantes', score: -cLeft });
    } else if (outWho === 'c') {
      state.scores.c += pLeft; state.scores.p -= pLeft;
      state.history.push({ who: 'c', kind: 'end', note: 'a posé toutes ses lettres', score: pLeft });
      state.history.push({ who: 'p', kind: 'end', note: 'lettres restantes', score: -pLeft });
    } else {
      state.scores.p -= pLeft; state.scores.c -= cLeft;
      state.history.push({ who: 'p', kind: 'end', note: 'lettres restantes', score: -pLeft });
      state.history.push({ who: 'c', kind: 'end', note: 'lettres restantes', score: -cLeft });
    }
    state.over = true;
    state.turn = null;
    state.ended = { out: outWho, pLeft: pLeft, cLeft: cLeft };
    busy = false;
    pending = []; selectedId = null; cursor = null;
    stats.played++;
    if (state.scores.p > state.scores.c) stats.won++;
    stats.best = Math.max(stats.best, state.scores.p);
    store(STATS_KEY, stats);
    save();
    update();
    showEnd();
  }

  function endSummary() {
    var p = state.scores.p, c = state.scores.c;
    if (p > c) return 'Partie terminée : vous avez gagné, ' + p + ' à ' + c + ' !';
    if (p < c) return 'Partie terminée : l’ordinateur gagne, ' + c + ' à ' + p + '.';
    return 'Partie terminée : égalité, ' + p + ' partout !';
  }

  function showEnd() {
    var p = state.scores.p, c = state.scores.c;
    var title = p > c ? 'Bravo, vous avez gagné !' : p < c ? 'L’ordinateur a gagné cette fois' : 'Égalité !';
    var body = [
      h('p', { class: 'final', text: 'Vous : ' + points(p) + '  ·  Ordinateur : ' + points(c) })
    ];
    var e = state.ended || {};
    if (e.out === 'p') body.push(h('p', { text: 'Vous avez posé toutes vos lettres : vous gagnez les ' + points(e.cLeft) + ' des lettres de l’ordinateur.' }));
    else if (e.out === 'c') body.push(h('p', { text: 'L’ordinateur a posé toutes ses lettres : vos lettres restantes (' + points(e.pLeft) + ') lui reviennent.' }));
    else body.push(h('p', { text: 'La partie est terminée. Chacun perd la valeur des lettres qui lui restent.' }));
    body.push(h('p', { text: 'Parties gagnées : ' + stats.won + ' sur ' + stats.played + '.  Votre meilleur score : ' + points(stats.best) + '.' }));
    modal({
      title: title,
      body: body,
      actions: [
        { label: 'Nouvelle partie', primary: true, onClick: function () { closeModal(); openNewGame(false); } },
        { label: 'Regarder le plateau' }
      ]
    });
  }

  /* ---------- dialogs ---------- */

  function modal(o) {
    var box = els.modalBox;
    box.textContent = '';
    box.appendChild(h('h2', { id: 'modal-title', text: o.title }));
    var body = h('div', { class: 'modal-body' });
    (o.body || []).forEach(function (n) { body.appendChild(n); });
    box.appendChild(body);
    if (o.actions && o.actions.length) {
      var acts = h('div', { class: 'modal-actions' });
      o.actions.forEach(function (a) {
        var b = h('button', { type: 'button', class: 'btn' + (a.primary ? ' primary' : ''), text: a.label, id: a.id || null });
        b.addEventListener('click', function () { if (a.onClick) a.onClick(); else closeModal(true); });
        acts.appendChild(b);
      });
      box.appendChild(acts);
    }
    modalCancel = o.onCancel || null;
    modalDismissable = o.dismissable !== false;
    els.modal.hidden = false;
    document.body.classList.add('modal-open');
    box.scrollTop = 0;
    var focus = box.querySelector('.modal-actions .primary') || box.querySelector('button');
    if (focus && o.focus !== false) focus.focus();
  }

  function closeModal(cancelled) {
    els.modal.hidden = true;
    document.body.classList.remove('modal-open');
    var cb = modalCancel;
    modalCancel = null;
    if (cancelled && cb) cb();
  }

  function askJoker(p) {
    var grid = h('div', { class: 'letter-grid' });
    MC.LETTERS.split('').forEach(function (L) {
      var b = h('button', { type: 'button', 'aria-label': 'Lettre ' + L }, [tileEl(L.toLowerCase())]);
      b.addEventListener('click', function () {
        modalCancel = null;
        closeModal();
        p.ch = L.toLowerCase();
        update();
      });
      grid.appendChild(b);
    });
    modal({
      title: 'Le joker',
      body: [h('p', { text: 'Quelle lettre doit-il remplacer ? (Le joker vaut 0 point.)' }), grid],
      actions: [{ label: 'Annuler' }],
      onCancel: function () { removePending(p.id); update(); }
    });
  }

  function openNewGame(first) {
    var level = prefs.level || 2;
    var list = h('div', { class: 'levels', role: 'radiogroup', 'aria-label': 'Force de l’ordinateur' });
    LEVELS.forEach(function (L) {
      var dots = h('span', { class: 'dots', 'aria-hidden': 'true' });
      for (var k = 1; k <= 5; k++) dots.appendChild(h('i', { class: k <= L.n ? 'on' : null }));
      var b = h('button', { type: 'button', class: 'level' + (L.n === level ? ' on' : ''), role: 'radio', 'aria-checked': String(L.n === level) },
        [dots, h('span', { class: 'name', text: L.name }), h('span', { class: 'help', text: L.help })]);
      b.addEventListener('click', function () {
        level = L.n;
        Array.prototype.forEach.call(list.children, function (c, k) {
          c.classList.toggle('on', k === L.n - 1);
          c.setAttribute('aria-checked', String(k === L.n - 1));
        });
      });
      list.appendChild(b);
    });
    var body = [];
    if (first) body.push(h('p', { class: 'lead', text: 'Bienvenue ! Posez des mots sur le plateau et marquez plus de points que l’ordinateur.' }));
    body.push(h('p', { text: 'Choisissez la force de l’ordinateur :' }), list);
    if (state && !state.over && state.history.length) body.push(h('p', { class: 'note', text: 'La partie en cours sera abandonnée.' }));
    var actions = [{ label: 'Commencer la partie', primary: true, onClick: function () { closeModal(); newGame(level); } }];
    if (state) actions.push({ label: 'Annuler' });
    modal({ title: first ? 'Mots en croix' : 'Nouvelle partie', body: body, actions: actions, dismissable: !!state });
  }

  function openCheck() {
    var input = h('input', {
      type: 'text', class: 'check-input', autocomplete: 'off', autocapitalize: 'characters',
      spellcheck: 'false', maxlength: '15', 'aria-label': 'Mot à vérifier'
    });
    var out = h('p', { class: 'check-out', 'aria-live': 'polite' });
    function run() {
      var w = MC.Dawg.normalize(input.value);
      out.textContent = '';
      out.className = 'check-out';
      if (!w) return;
      if (!/^[A-Z]+$/.test(w)) { out.textContent = 'Tapez un seul mot, sans espace ni trait d’union.'; out.className += ' warn'; return; }
      if (!dict) { out.textContent = 'Le dictionnaire se charge encore…'; return; }
      if (dict.has(w)) {
        out.textContent = 'Oui, ' + quote(w) + ' est accepté.';
        out.className += ' good';
        out.appendChild(defLink(w, 'Que veut dire ce mot ?'));
      } else {
        out.textContent = 'Non, ' + quote(w) + ' n’est pas dans le dictionnaire.';
        out.className += ' warn';
      }
    }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
    modal({
      title: 'Vérifier un mot',
      body: [
        h('p', { text: 'Tapez un mot pour savoir s’il est accepté. Les accents ne comptent pas.' }),
        h('div', { class: 'check-row' }, [input, h('button', { type: 'button', class: 'btn primary', text: 'Vérifier', onclick: run })]),
        out
      ],
      actions: [{ label: 'Fermer' }],
      focus: false
    });
    setTimeout(function () { input.focus(); }, 30);
  }

  function openRules() {
    function para(t) { return h('p', { text: t }); }
    var legend = h('div', { class: 'rules-legend' });
    [['DL', 'Lettre ×2 : la lettre posée dessus compte double.'],
     ['TL', 'Lettre ×3 : la lettre posée dessus compte triple.'],
     ['DW', 'Mot ×2 : tout le mot compte double (l’étoile du centre aussi).'],
     ['TW', 'Mot ×3 : tout le mot compte triple.']].forEach(function (r) {
      legend.appendChild(h('i', { class: 'sw p-' + r[0] }));
      legend.appendChild(h('span', { text: r[1] }));
    });
    var values = h('div', { class: 'values' });
    MC.LETTERS.split('').concat(['?']).forEach(function (L) {
      values.appendChild(h('figure', null, [tileEl(L), h('figcaption', { text: '×' + MC.COUNTS[L] })]));
    });
    modal({
      title: 'Règles du jeu',
      body: [
        h('h3', { text: 'Le but' }),
        para('Former des mots sur le plateau, comme dans des mots croisés, et marquer plus de points que l’ordinateur.'),
        h('h3', { text: 'Qui commence' }),
        para('Chacun reçoit 7 lettres. Vous commencez. Pour laisser l’ordinateur jouer en premier, passez votre tour ou changez des lettres.'),
        h('h3', { text: 'Poser un mot' }),
        para('Touchez une lettre de votre chevalet, puis la case où la poser. Vous pouvez aussi faire glisser les lettres avec le doigt ou la souris. Avec un clavier, cliquez sur une case puis tapez le mot.'),
        para('Le premier mot passe par l’étoile du centre. Ensuite, chaque mot doit toucher une lettre déjà posée, et toutes les lettres d’un coup sont sur une même ligne ou une même colonne.'),
        para('Le jeu affiche les points avant que vous jouiez. Appuyez sur « Jouer » pour valider, ou sur « Reprendre mes lettres » pour recommencer.'),
        h('h3', { text: 'Les points' }),
        para('Chaque lettre vaut le petit chiffre écrit sur la tuile. Les cases de couleur ne comptent que le tour où on les recouvre :'),
        legend,
        para('Un mot posé sur deux cases « mot ×2 » compte quatre fois ; sur deux cases « mot ×3 », neuf fois. Quand un coup forme plusieurs mots, chacun compte, et une case de couleur commune aux deux mots compte pour les deux.'),
        para('Poser ses 7 lettres d’un coup rapporte 50 points de bonus.'),
        h('h3', { text: 'Le joker' }),
        para('La tuile blanche remplace la lettre de votre choix. Elle vaut 0 point.'),
        h('h3', { text: 'Changer des lettres, passer' }),
        para('Tant qu’il reste au moins 7 lettres dans le sac, vous pouvez changer tout ou partie de vos lettres. Cela compte comme votre tour. Vous pouvez aussi passer votre tour.'),
        h('h3', { text: 'Fin de la partie' }),
        para('Quand le sac est vide et qu’un joueur a posé toutes ses lettres, il gagne la valeur des lettres restées chez l’autre, qui la perd.'),
        para('Quand le sac est vide, passez une fois pour pouvoir ensuite choisir « Terminer ». Si l’ordinateur a terminé, vous pouvez encore jouer. Si personne ne vide son chevalet, chacun perd la valeur de ses lettres restantes.'),
        h('h3', { text: 'Les mots acceptés' }),
        para('Le jeu accepte 407 128 mots de 2 à 15 lettres, pluriels et conjugaisons compris, d’après la liste communautaire Thecoolsim/ODS9. Les accents ne comptent pas. Par exemple, « été » s’écrit ETE.'),
        para('Un mot rare peut manquer. Si un mot que vous connaissez est refusé, vous pouvez le jouer quand même.'),
        h('h3', { text: 'Les lettres du sac' }),
        para('Chaque tuile montre sa valeur ; le chiffre en dessous dit combien il y en a dans le sac.'),
        values,
        h('h3', { text: 'Les boutons utiles' }),
        para('« Une idée ? » propose un bon mot avec vos lettres. « Annuler mon coup » revient avant votre dernier coup. La partie est enregistrée toute seule : vous pouvez fermer la page et la reprendre plus tard.')
      ],
      actions: [{ label: 'J’ai compris', primary: true }]
    });
  }

  /* ---------- sizes ---------- */

  /* The board takes all the room it can: either beside the panel, using the full
     height, or above the rack, using the full width. The larger board wins. */
  function layout() {
    var root = document.documentElement, body = document.body;
    var vw = root.clientWidth, vh = window.innerHeight, dpr = window.devicePixelRatio || 1;
    function snap(px) { return Math.floor(px * dpr + 0.01) / dpr; }
    function set(name, px) { root.style.setProperty(name, px + 'px'); }
    var gap = Math.max(1, Math.round((vw < 600 ? 1 : 2) * dpr)) / dpr;
    var pad = snap(vw < 600 ? 3 : 5);
    var extra = 14 * gap + 2 * pad;
    set('--gap', gap);
    set('--pad', pad);
    set('--vh', vh);

    body.classList.remove('wide');
    var rt = Math.floor(Math.max(34, Math.min(64, (vw - 12 - 20 - 36) / 7)));
    set('--rt', rt);
    var around = els.topbar.offsetHeight + els.scores.offsetHeight + els.hand.offsetHeight + 86;
    var byWidth = (vw - 6 - extra) / 15;
    var byHeight = (vh - around - extra) / 15;
    var tall = Math.min(byWidth, byHeight);

    var panelMin = vw < 900 ? 320 : 360;
    var side = Math.min((vh - 16 - extra) / 15, (vw - 24 - 20 - panelMin - extra) / 15);

    var wide = vw >= 640 && side >= tall;
    /* In a column, squares never get too small to touch: the page scrolls instead. */
    var cell = snap(Math.max(18, Math.min(84, wide ? side : Math.min(byWidth, Math.max(byHeight, 30)))));
    body.classList.toggle('wide', wide);
    if (wide) {
      var panel = Math.floor(Math.min(560, vw - 24 - 20 - 15 * cell - extra));
      set('--panel', panel);
      body.classList.toggle('roomy', panel >= 28 * parseFloat(getComputedStyle(body).fontSize));
      set('--rt', Math.floor(Math.max(38, Math.min(76, (panel - 24 - 36) / 7, vh * 0.11))));
    }
    set('--cell', cell);
    body.classList.toggle('compact', cell < 34);
  }

  /* ---------- start ---------- */

  function loadDictionaries() {
    function get(url) {
      return fetch(url + '?v=ods9-407128').then(function (r) {
        if (!r.ok) throw new Error(url + ' ' + r.status);
        return r.arrayBuffer();
      });
    }
    /* The player may play any word of mots.bin; the computer and the hint use
       mots-ordi.bin (the same list without rude words) and its common part. */
    return Promise.all([get('data/mots.bin'), get('data/mots-ordi.bin'), get('data/mots-courants.bin')]).then(function (bufs) {
      dict = new MC.Dawg(bufs[0]);
      dicts = { full: new MC.Dawg(bufs[1]), common: new MC.Dawg(bufs[2]) };
    });
  }

  function onKey(e) {
    if (!els.modal.hidden) {
      if (e.key === 'Escape' && modalDismissable) closeModal(true);
      return;
    }
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter') {
      if (pending.length && canAct()) { e.preventDefault(); play(); }
      return;
    }
    if (e.key === 'Escape') { cursor = null; recall(); return; }
    if (e.key === 'Backspace') { e.preventDefault(); backspace(); return; }
    if (e.key && e.key.length === 1 && cursor) {
      var L = MC.Dawg.normalize(e.key);
      if (/^[A-Z]$/.test(L)) { e.preventDefault(); typeLetter(L); }
    }
  }

  function init() {
    ['topbar', 'board', 'rack', 'scores', 'hand', 'lastmove', 'message', 'history', 'bag', 'lvl', 'modal'].forEach(function (id) {
      els[id] = document.getElementById(id);
    });
    els.rackWrap = document.getElementById('rack-wrap');
    els.modalBox = document.getElementById('modal-box');
    els.scoreP = document.getElementById('score-p');
    els.scoreC = document.getElementById('score-c');
    els.boxP = document.getElementById('box-p');
    els.boxC = document.getElementById('box-c');
    ['play', 'recall', 'shuffle', 'exchange', 'pass', 'hint', 'undo'].forEach(function (k) {
      els[k] = document.getElementById('btn-' + k);
    });

    buildBoard();
    layout();
    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', function () { setTimeout(layout, 200); });

    document.addEventListener('pointerdown', function (e) { pointerKind = e.pointerType || 'mouse'; }, true);
    els.board.addEventListener('pointerdown', onPointerDown);
    els.rackWrap.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    els.board.addEventListener('click', function (e) {
      if (e.target.closest('.tile')) return;
      var cell = e.target.closest('.cell');
      if (cell) tapCell(+cell.getAttribute('data-i'));
    });
    document.addEventListener('keydown', onKey);
    els.modal.addEventListener('click', function (e) {
      if (e.target === els.modal && modalDismissable) closeModal(true);
    });

    els.play.addEventListener('click', function () { play(false); });
    els.recall.addEventListener('click', function () { cursor = null; recall(); });
    els.shuffle.addEventListener('click', function () {
      if (!state || state.over) return;
      shuffle(state.rack);
      selectedId = null;
      save();
      renderRack();
    });
    els.exchange.addEventListener('click', openExchange);
    els.pass.addEventListener('click', pass);
    els.hint.addEventListener('click', hint);
    els.undo.addEventListener('click', undo);
    document.getElementById('btn-new').addEventListener('click', function () { if (!busy) openNewGame(false); });
    document.getElementById('btn-check').addEventListener('click', openCheck);
    document.getElementById('btn-rules').addEventListener('click', openRules);

    var saved = load(SAVE_KEY, null);
    if (validState(saved)) state = saved;
    render();

    loadDictionaries().then(function () {
      layout();
      if (!state) {
        update();
        say('Bienvenue !');
        openNewGame(true);
        return;
      }
      update();
      if (state.over) return;
      if (state.turn === 'c') { computerTurn(); return; }
      say(state.history.length ? 'Bon retour ! Votre partie continue : à vous de jouer.' : 'À vous de commencer ! Le premier mot doit passer par l’étoile du centre.');
    }).catch(function (err) {
      if (window.console) console.error(err);
      say('Le dictionnaire n’a pas pu être chargé. Vérifiez la connexion à internet, puis rechargez la page.', 'warn', [
        h('button', { type: 'button', class: 'btn small inline-btn', text: 'Recharger la page', onclick: function () { location.reload(); } })
      ]);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
