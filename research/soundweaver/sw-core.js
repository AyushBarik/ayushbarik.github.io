/* SoundWeaver project page: the logic shared by the page demos and the overview animation.
 *
 * - a synthetic cache of audios split into segments, with codec-like token prefixes and latents
 * - the Acoustic Composition Graph and its path search (Eqs. 2-5 of the paper)
 * - an illustrative noise schedule, which maps an SNR level to a step of the sampler
 *
 * Everything here is synthetic: there is no audio, codec or diffusion model behind it.
 */
(function (root) {
  'use strict';

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const gaussOf = rnd => () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const reflect = x => { x = Math.abs(x) % 2; return x > 1 ? 2 - x : x; };
  const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

  const DEPTH = 4; // codebooks kept per frame in the synthetic codec

  // Residual quantization of a 2-D latent in the unit square: each codebook has four entries and
  // quantizes what the previous codebooks left, so a longer prefix is a finer acoustic match.
  function rvq(z) {
    let [x, y] = z;
    const c = [];
    for (let l = 0; l < DEPTH; l++) {
      const qx = x >= 0.5 ? 1 : 0, qy = y >= 0.5 ? 1 : 0;
      c.push(qx + 2 * qy);
      x = (x - qx * 0.5) * 2; y = (y - qy * 0.5) * 2;
    }
    return c;
  }

  // K cached audios of S segments each. A segment keeps the latent and the tokens of its first
  // frame, and the latent of its last frame, which is one frame before the next segment.
  function makeCache(seed, K = 6, S = 7) {
    const rnd = mulberry32(seed), g = gaussOf(rnd);
    const WALK = 0.2, FRAME = 0.085; // drift per segment and per frame, in latent units
    const seg = [], frame2 = [];
    for (let k = 0; k < K; k++) {
      let w = [rnd(), rnd()];
      for (let j = 0; j < S; j++) {
        const next = [reflect(w[0] + WALK * g()), reflect(w[1] + WALK * g())];
        const d = [FRAME * g(), FRAME * g()];
        frame2.push(d[0] * d[0] + d[1] * d[1]);
        seg.push({ id: k * S + j, audio: k, pos: j, first: w, last: [next[0] - d[0], next[1] - d[1]], tok: rvq(w) });
        w = next;
      }
    }
    frame2.sort((a, b) => a - b);
    const tau = frame2[frame2.length >> 1]; // median squared distance between adjacent frames
    const next = seg.map(s => (s.pos < S - 1 ? s.id + 1 : -1));
    const pred = seg.map(s => (s.pos > 0 ? s.id - 1 : -1));
    return { K, S, seg, next, pred, tau };
  }

  // Prompt-alignment score rho(v) of every segment: a low level per audio and one or two intervals
  // of high relevance, since the relevance of an audio to a prompt is localized in time.
  function relevance(cache, seed) {
    const rnd = mulberry32(seed);
    const { K, S } = cache;
    const rho = new Array(K * S);
    for (let k = 0; k < K; k++) {
      const base = 0.1 + 0.16 * rnd();
      const bumps = [];
      const nb = rnd() < 0.7 ? 1 : 2;
      for (let b = 0; b < nb; b++) bumps.push([rnd() * (S - 1), 0.45 + 0.4 * rnd(), 0.15 + 0.32 * rnd()]);
      if (rnd() < 0.25) bumps.length = 0; // some audios are irrelevant throughout
      for (let j = 0; j < S; j++) {
        let r = base + 0.05 * rnd();
        bumps.forEach(([m, s, h]) => (r += h * Math.exp(-((j - m) ** 2) / (2 * s * s))));
        rho[k * S + j] = Math.round(Math.min(0.72, r) * 100) / 100;
      }
    }
    return rho;
  }

  const samePrefix = (a, b, d) => { for (let l = 0; l < d; l++) if (a[l] !== b[l]) return false; return true; };

  // Eq. 2: u -> v iff pre_d(f_v) = pre_d(f_{u+}), where u+ follows u in its source audio.
  // Eq. 3: omega(u, v) = -|| z_last(u) - z_last(pred(v)) ||^2 / tau, which is 0 for v = u+.
  // A segment without a successor has no outgoing edge, and one without a predecessor has no
  // incoming edge from another audio, because Eq. 3 is defined through pred(v).
  function buildEdges(cache, d) {
    const { seg, next, pred, tau } = cache;
    const inc = seg.map(() => []); // incoming edges of each segment: [u, omega]
    let cross = 0;
    seg.forEach(u => {
      const up = next[u.id];
      if (up < 0) return;
      inc[up].push([u.id, 0]);
      const want = seg[up].tok;
      seg.forEach(v => {
        if (v.audio === u.audio || pred[v.id] < 0) return; // transitions other than u+ are cross-audio
        if (!samePrefix(v.tok, want, d)) return;
        inc[v.id].push([u.id, -dist2(u.last, seg[pred[v.id]].last) / tau]);
        cross++;
      });
    });
    return { inc, cross };
  }

  // Eqs. 4-5: the length-n path maximizing (1 - alpha) * sum rho + alpha * sum omega, by dynamic programming.
  function search(cache, rho, alpha, d, n) {
    const { seg } = cache;
    const { inc, cross } = buildEdges(cache, d);
    const N = seg.length;
    let R = rho.map(r => (1 - alpha) * r);
    const back = [];
    for (let m = 1; m < n; m++) {
      const Rn = new Array(N).fill(-Infinity), bk = new Array(N).fill(-1);
      for (let v = 0; v < N; v++) {
        let best = -Infinity, arg = -1;
        for (const [u, w] of inc[v]) {
          const s = R[u] + alpha * w;
          if (s > best) { best = s; arg = u; }
        }
        if (arg >= 0) { Rn[v] = (1 - alpha) * rho[v] + best; bk[v] = arg; }
      }
      back.push(bk);
      R = Rn;
    }
    let end = 0;
    for (let v = 1; v < N; v++) if (R[v] > R[end]) end = v;
    const path = [end];
    for (let m = back.length - 1; m >= 0; m--) path.unshift(back[m][path[0]]);
    let sumRho = 0, sumOmega = 0, switches = 0;
    const omega = [];
    path.forEach((v, i) => {
      sumRho += rho[v];
      if (!i) return;
      const e = inc[v].find(x => x[0] === path[i - 1]);
      omega.push(e[1]);
      sumOmega += e[1];
      if (seg[v].audio !== seg[path[i - 1]].audio || v !== path[i - 1] + 1) switches++;
    });
    return { path, omega, objective: R[end], sumRho, sumOmega, switches, cross, inc };
  }

  // Whole-clip reuse for comparison: the best run of n consecutive segments of a single audio.
  function bestSingle(cache, rho, n) {
    const { K, S } = cache;
    let best = null;
    const len = Math.min(n, S);
    for (let k = 0; k < K; k++) {
      for (let j = 0; j + len <= S; j++) {
        let s = 0;
        for (let i = 0; i < len; i++) s += rho[k * S + j + i];
        if (!best || s > best.sumRho) best = { audio: k, start: j, len, sumRho: s };
      }
    }
    return best;
  }

  // An illustrative variance-preserving schedule: scaled-linear betas over 1,000 training
  // timesteps, sampled with 50 uniformly spaced steps. SNR_t = abar_t / (1 - abar_t).
  function schedule(steps = 50, T = 1000, b0 = 0.0015, b1 = 0.0195) {
    const abar = new Array(T);
    let p = 1;
    for (let i = 0; i < T; i++) {
      const b = (Math.sqrt(b0) + (i / (T - 1)) * (Math.sqrt(b1) - Math.sqrt(b0))) ** 2;
      p *= 1 - b;
      abar[i] = p;
    }
    const stride = T / steps, out = [];
    // sampling step k = 1..steps starts at timestep t_k, from the noisiest to the cleanest
    for (let k = 0; k < steps; k++) {
      const t = Math.round((steps - 1 - k) * stride) + (stride - 1);
      out.push({ k: k + 1, t, abar: abar[t], snr: abar[t] / (1 - abar[t]) });
    }
    return out;
  }

  // Returns the index of the last sampling step whose starting SNR is at most snrMax: a warm start at
  // that SNR level begins there, and the steps before it are skipped.
  function shallowest(sched, snrMax) {
    let i = 0;
    while (i + 1 < sched.length && sched[i + 1].snr <= snrMax) i++;
    return i;
  }

  const api = { mulberry32, makeCache, relevance, buildEdges, search, bestSingle, schedule, shallowest, DEPTH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SWCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
