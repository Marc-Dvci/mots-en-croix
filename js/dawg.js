/* Word list reader. The list is a minimal DAWG compiled by tools/build_dawg.py:
   one uint32 per edge = letter (bits 0-4), word ends here (bit 5),
   last edge of its node (bit 6), first edge of the child node (bits 7-31). */
(function (MC) {
  'use strict';

  function Dawg(buffer) {
    this.e = new Uint32Array(buffer);
    this.root = 1;
  }

  /* Index of the edge for letter code (0-25) leaving node, or -1. */
  Dawg.prototype.edge = function (node, code) {
    if (node === 0) return -1;
    var e = this.e;
    for (var i = node; ; i++) {
      var v = e[i], l = v & 31;
      if (l === code) return i;
      if (l > code || (v & 64)) return -1;
    }
  };

  Dawg.prototype.has = function (word) {
    var node = this.root, idx = -1;
    if (!word || word.length < 2) return false;
    for (var k = 0; k < word.length; k++) {
      var c = word.charCodeAt(k) - 65;
      if (c < 0 || c > 25) return false;
      idx = this.edge(node, c);
      if (idx < 0) return false;
      node = this.e[idx] >>> 7;
    }
    return (this.e[idx] & 32) !== 0;
  };

  /* Turns typed text into the form stored in the list: capitals, no accents. */
  Dawg.normalize = function (text) {
    var s = String(text || '').trim().replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE');
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.toUpperCase();
  };

  MC.Dawg = Dawg;
})(typeof globalThis !== 'undefined' ? (globalThis.MC = globalThis.MC || {}) : (self.MC = self.MC || {}));
