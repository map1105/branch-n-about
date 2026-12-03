/*
 * format.js
 * Small helpers for showing numbers nicely (rounding, fractions, vectors).
 */
(function (root) {
  'use strict';

  const TOL = 1e-9;

  // Snap values that are extremely close to an integer (floating point noise).
  function clean(v) {
    if (Math.abs(v) < TOL) return 0;
    const r = Math.round(v);
    return Math.abs(v - r) < TOL ? r : v;
  }

  // Number as text with up to `digits` decimals and a real minus sign.
  function num(v, digits) {
    if (digits === undefined) digits = 3;
    if (v === Infinity) return '∞';
    if (v === -Infinity) return '−∞';
    v = clean(v);
    const text = Number.isInteger(v) ? String(v) : String(parseFloat(v.toFixed(digits)));
    return text.replace('-', '−');
  }

  // Best fraction p/q (q <= maxDen) that matches v exactly, or null.
  function fraction(v, maxDen) {
    if (maxDen === undefined) maxDen = 1000;
    v = clean(v);
    if (Number.isInteger(v)) return null;
    const sign = v < 0 ? -1 : 1;
    let x = Math.abs(v);
    let h0 = 0, h1 = 1, k0 = 1, k1 = 0;
    for (let i = 0; i < 25; i++) {
      const a = Math.floor(x);
      const h2 = a * h1 + h0;
      const k2 = a * k1 + k0;
      if (k2 > maxDen) break;
      h0 = h1; h1 = h2; k0 = k1; k1 = k2;
      if (Math.abs(Math.abs(v) - h1 / k1) < 1e-9) {
        return { num: sign * h1, den: k1, text: (sign < 0 ? '−' : '') + h1 + '/' + k1 };
      }
      const rest = x - a;
      if (rest < 1e-12) break;
      x = 1 / rest;
    }
    return null;
  }

  function vec(values, digits) {
    return '(' + values.map(v => num(v, digits)).join(', ') + ')';
  }

  function ordinal(n) {
    const mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return n + 'th';
    switch (n % 10) {
      case 1: return n + 'st';
      case 2: return n + 'nd';
      case 3: return n + 'rd';
      default: return n + 'th';
    }
  }

  root.Fmt = { clean, num, fraction, vec, ordinal };
})(typeof window !== 'undefined' ? window : globalThis);
