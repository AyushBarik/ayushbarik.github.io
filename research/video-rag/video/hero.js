/* Lembas overview animation.
 *
 * A deterministic canvas scene: draw(ctx, t) paints the frame at time t (seconds), so the same
 * code previews live in render.html and renders to research/video-rag/media/lembas-overview.mp4
 * through render.mjs. The frames and the kept-patch masks come from Figure 2 of the paper
 * (question: "What is the color of the pneumatic air gun?"). The relevance timeline at the
 * bottom is a schematic, not measured data.
 */
(function (global) {
  const W = 1920, H = 1080;
  const DURATION = 28;

  const C = {
    bg: '#0b0e14', panel: '#131822', line: '#262d3b', ink: '#eef1f5', mute: '#8b94a5',
    dim: '#4b5363', blue: '#338ced', orange: '#e76624', good: '#53c556', bad: '#eb6263',
  };
  const SERIF = '"Instrument Serif", Georgia, serif';
  const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';
  const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

  // Kept patches for each Lembas frame in Figure 2 (8 columns x 4 rows, row-major, 1 = kept).
  // Measured from the figure: dropped patches are washed out there.
  const MASKS = [
    '00000000000000000100000100111100', '00000000010010000000111000000100',
    '11111111111111111111111111111111', '11111111111111111111111111111111',
    '11111100111111001111110011111100', '11111000111111000001000000000000',
    '00000000000010000000110000000000', '11111111111111111111111111111111',
    '00000000000100001011000000110000', '00111111111111111111111111111111',
    '00010000111101000111100001001000', '11111100111111001111111000111110',
  ];
  const KEPT = MASKS.map(m => m.split('').filter(c => c === '1').length); // sums to 219
  const RAG_TOTAL = 8 * 32;

  // ---------- helpers ----------
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const easeOut = x => 1 - Math.pow(1 - x, 3);
  const back = x => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const lerp = (a, b, x) => a + (b - a) * x;
  const fadeIO = (t, a, b, c, d) => Math.min(prog(t, a, b), 1 - prog(t, c, d));

  function txt(ctx, s, x, y, o = {}) {
    ctx.save();
    ctx.globalAlpha *= o.alpha == null ? 1 : o.alpha;
    ctx.font = `${o.style || ''} ${o.weight || 400} ${o.size || 28}px ${o.font || SANS}`;
    ctx.fillStyle = o.color || C.ink;
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'alphabetic';
    if (o.ls) ctx.letterSpacing = o.ls + 'px';
    ctx.fillText(s, x, y);
    const w = ctx.measureText(s).width;
    ctx.restore();
    return w;
  }

  function measure(ctx, s, o) {
    ctx.save();
    ctx.font = `${o.style || ''} ${o.weight || 400} ${o.size || 28}px ${o.font || SANS}`;
    if (o.ls) ctx.letterSpacing = o.ls + 'px';
    const w = ctx.measureText(s).width;
    ctx.restore();
    return w;
  }

  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- schematic relevance timeline ----------
  const N = 150;
  const TL = { x: 136, w: 1648, base: 948, hmax: 78 };
  const REL = (() => {
    const rnd = mulberry32(7);
    const bumps = [[0.1, 0.55, 0.035], [0.27, 0.8, 0.03], [0.46, 0.62, 0.05], [0.71, 1.0, 0.022], [0.88, 0.58, 0.03]];
    const r = [];
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1);
      let v = 0.07 + 0.08 * rnd();
      for (const [m, h, s] of bumps) v += h * Math.exp(-((x - m) ** 2) / (2 * s * s));
      r.push(Math.min(1, v));
    }
    return r;
  })();
  const order = REL.map((v, i) => i).sort((a, b) => REL[b] - REL[a]);
  const TOPK = order.slice(0, 8).sort((a, b) => a - b);
  const LEMPICK = (() => {
    const picked = [];
    for (const i of order) {
      if (picked.length === 12) break;
      if (picked.every(j => Math.abs(i - j) > 7)) picked.push(i);
    }
    return picked.sort((a, b) => a - b);
  })();
  const tickX = i => TL.x + (i + 0.5) * (TL.w / N);

  // ---------- assets ----------
  const IMG = { rag: [], lem: [] };
  function load(base) {
    const one = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
    const jobs = [];
    for (let i = 0; i < 8; i++) jobs.push(one(`${base}/rag${i}.jpg`).then(im => (IMG.rag[i] = im)));
    for (let i = 0; i < 12; i++) jobs.push(one(`${base}/lem${i}.jpg`).then(im => (IMG.lem[i] = im)));
    return Promise.all(jobs);
  }

  // ---------- pieces ----------
  // A frame drawn as a grid of 8x4 token patches; lit(i) in [0,1] says how visible patch i is.
  function drawFrame(ctx, img, x, y, w, h, lit, alpha = 1) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    rrect(ctx, x, y, w, h, Math.max(3, w * 0.018));
    ctx.clip();
    ctx.drawImage(img, x, y, w, h);
    const cw = w / 8, ch = h / 4;
    for (let i = 0; i < 32; i++) {
      const a = lit(i);
      if (a >= 1) continue;
      ctx.fillStyle = `rgba(11,14,20,${0.86 * (1 - a)})`;
      ctx.fillRect(x + (i % 8) * cw, y + Math.floor(i / 8) * ch, cw, ch);
    }
    ctx.strokeStyle = C.bg;
    ctx.lineWidth = Math.max(1.5, w / 160);
    ctx.beginPath();
    for (let c = 1; c < 8; c++) { ctx.moveTo(x + c * cw, y); ctx.lineTo(x + c * cw, y + h); }
    for (let r = 1; r < 4; r++) { ctx.moveTo(x, y + r * ch); ctx.lineTo(x + w, y + r * ch); }
    ctx.stroke();
    ctx.restore();
  }

  const OPTIONS = [['A', 'Green'], ['B', 'Red'], ['C', 'Blue'], ['D', 'Orange']];
  const QUESTION = 'What is the color of the pneumatic air gun?';

  function drawQuestion(ctx, t) {
    const appear = prog(t, 3.6, 4.2);
    const gone = prog(t, 21.0, 21.6);
    const a = easeOut(appear) * (1 - gone);
    if (a <= 0) return;
    const m = ease(prog(t, 6.5, 7.4)); // move from center to the top
    const cx = W / 2, cy = lerp(470, 196, m), s = lerp(1, 0.74, m);
    const bw = 1240, bh = 230;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(cx, cy + (1 - easeOut(appear)) * 24);
    ctx.scale(s, s);
    rrect(ctx, -bw / 2, -bh / 2, bw, bh, 18);
    ctx.fillStyle = C.panel; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke();
    txt(ctx, 'QUESTION', -bw / 2 + 48, -bh / 2 + 56, { font: MONO, size: 20, color: C.mute, ls: 3, weight: 500 });
    const n = Math.round(QUESTION.length * prog(t, 4.0, 5.6));
    const qs = QUESTION.slice(0, n);
    const qw = txt(ctx, qs, -bw / 2 + 48, -bh / 2 + 124, { font: SERIF, size: 58 });
    if (n < QUESTION.length && n > 0 && Math.floor(t * 3) % 2 === 0) {
      ctx.fillStyle = C.ink; ctx.fillRect(-bw / 2 + 52 + qw, -bh / 2 + 80, 3, 52);
    }
    // options
    const oa = easeOut(prog(t, 5.5, 6.1));
    let ox = -bw / 2 + 48;
    const oy = -bh / 2 + 186;
    const wrongOn = fadeIO(t, 11.4, 11.8, 13.4, 13.8);
    const rightOn = prog(t, 19.6, 20.0);
    for (const [k, v] of OPTIONS) {
      const label = `${k}. ${v}`;
      const w = measure(ctx, label, { size: 30 });
      const mark = k === 'D' ? wrongOn : k === 'C' ? rightOn : 0;
      if (mark > 0) {
        const col = k === 'D' ? C.bad : C.good;
        ctx.save();
        ctx.globalAlpha *= mark;
        rrect(ctx, ox - 14, oy - 34, w + 64, 48, 24);
        ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke();
        txt(ctx, k === 'D' ? '✗' : '✓', ox + w + 14, oy, { size: 30, color: col, weight: 700 });
        ctx.restore();
      }
      txt(ctx, label, ox, oy, { size: 30, color: C.ink, alpha: oa });
      ox += w + 110;
    }
    ctx.restore();
  }

  function drawTimeline(ctx, t) {
    const a = easeOut(prog(t, 4.4, 5.0)) * (1 - prog(t, 21.0, 21.6));
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    txt(ctx, 'RELEVANCE OF EACH CANDIDATE FRAME  →  TIME', TL.x, TL.base - TL.hmax - 22, { font: MONO, size: 17, color: C.mute, ls: 2, weight: 500, alpha: 1 - prog(t, 6.6, 7.2) });
    const bw = TL.w / N;
    const topkOn = fadeIO(t, 7.3, 8.0, 13.0, 13.6);
    const lemOn = fadeIO(t, 13.8, 14.4, 21.0, 21.6);
    for (let i = 0; i < N; i++) {
      const rise = easeOut(prog(t, 4.6 + (i / N) * 1.4, 5.2 + (i / N) * 1.4));
      const h = Math.max(2, REL[i] * TL.hmax * rise);
      let hi = 0;
      if (TOPK.includes(i)) hi = Math.max(hi, topkOn * prog(t, 7.3 + TOPK.indexOf(i) * 0.06, 7.6 + TOPK.indexOf(i) * 0.06));
      if (LEMPICK.includes(i)) hi = Math.max(hi, lemOn * prog(t, 13.8 + LEMPICK.indexOf(i) * 0.04, 14.1 + LEMPICK.indexOf(i) * 0.04));
      ctx.fillStyle = hi > 0 ? C.blue : C.dim;
      ctx.globalAlpha = a * (hi > 0 ? 0.45 + 0.55 * hi : 0.55);
      rrect(ctx, TL.x + i * bw + 1.5, TL.base - h, bw - 3, h, [3, 3, 0, 0]);
      ctx.fill();
    }
    ctx.globalAlpha = a;
    ctx.fillStyle = C.line;
    ctx.fillRect(TL.x, TL.base, TL.w, 2);
    ctx.restore();
  }

  function budget(ctx, t, frac, label, alpha) {
    if (alpha <= 0) return;
    const x = 136, y = 1002, w = 820, h = 12;
    ctx.save();
    ctx.globalAlpha = alpha;
    txt(ctx, 'TOKEN BUDGET', x, y - 16, { font: MONO, size: 17, color: C.mute, ls: 2, weight: 500 });
    rrect(ctx, x, y, w, h, 6); ctx.fillStyle = C.line; ctx.fill();
    if (frac > 0) { rrect(ctx, x, y, Math.max(h, w * frac), h, 6); ctx.fillStyle = C.blue; ctx.fill(); }
    if (label) txt(ctx, label.text, x + w + 28, y + 13, { size: 24, color: C.ink, alpha: label.alpha });
    ctx.restore();
  }

  function pill(ctx, x, y, text, ok, a) {
    if (a <= 0) return;
    const col = ok ? C.good : C.bad;
    const w = measure(ctx, text, { size: 28, weight: 600 }) + 92;
    ctx.save();
    ctx.globalAlpha = a;
    const s = 0.9 + 0.1 * back(a);
    ctx.translate(x - w, y);
    ctx.scale(s, s);
    rrect(ctx, 0, -30, w, 60, 30);
    ctx.fillStyle = C.panel; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke();
    txt(ctx, text, 30, 10, { size: 28, weight: 600 });
    txt(ctx, ok ? '✓' : '✗', w - 46, 11, { size: 32, color: col, weight: 700 });
    ctx.restore();
  }

  function caption(ctx, s, a) {
    if (a > 0) txt(ctx, s, W / 2, 344, { size: 30, color: C.mute, align: 'center', alpha: a });
  }

  // ---------- scenes ----------
  function sceneTopK(ctx, t) {
    if (t < 7 || t > 13.8) return;
    const out = prog(t, 12.9, 13.6);
    caption(ctx, 'Top-K retrieval: the 8 most relevant frames, every one at full tokens.', fadeIO(t, 7.2, 7.8, 12.9, 13.4));
    const cw = 372, ch = 209.25, g = 16, x0 = (W - (4 * cw + 3 * g)) / 2, y0 = 384;
    let landed = 0;
    for (let i = 0; i < 8; i++) {
      const p = ease(prog(t, 8.0 + i * 0.26, 8.75 + i * 0.26));
      if (p <= 0) continue;
      if (p >= 1) landed++;
      const tx = x0 + (i % 4) * (cw + g), ty = y0 + Math.floor(i / 4) * (ch + g);
      const sx = tickX(TOPK[i]) - 6, sy = TL.base - 40;
      const x = lerp(sx, tx, p), y = lerp(sy, ty, p), w = lerp(12, cw, p), h = lerp(12 * 0.5625, ch, p);
      drawFrame(ctx, IMG.rag[i], x, y, w, h, () => 1, (0.3 + 0.7 * p) * (1 - out));
    }
    const lastLand = 8.75 + 7 * 0.26;
    const frac = lerp(0, 1, landed / 8);
    budget(ctx, t, frac, { text: '8 frames  ·  256 patches', alpha: prog(t, lastLand, lastLand + 0.4) }, fadeIO(t, 7.8, 8.2, 12.9, 13.6));
    pill(ctx, 1784, 1008, 'Answer: D. Orange', false, easeOut(prog(t, 11.3, 11.8)) * (1 - out));
  }

  function sceneLembas(ctx, t) {
    if (t < 13.6 || t > 21.8) return;
    const out = prog(t, 21.0, 21.6);
    caption(ctx, 'Lembas: decide how many tokens each frame is worth, under the same budget.', fadeIO(t, 13.8, 14.4, 21.0, 21.5));
    const g = 14, cw = (1648 - 5 * g) / 6, ch = cw * 0.5625, x0 = 136, y0 = 430;
    const revealStart = 16.5;
    let revealed = 0;
    for (let f = 0; f < 12; f++) {
      const p = ease(prog(t, 14.4 + f * 0.14, 15.1 + f * 0.14));
      if (p <= 0) continue;
      const tx = x0 + (f % 6) * (cw + g), ty = y0 + Math.floor(f / 6) * (ch + g + 40);
      const sx = tickX(LEMPICK[f]) - 6, sy = TL.base - 40;
      const x = lerp(sx, tx, p), y = lerp(sy, ty, p), w = lerp(12, cw, p), h = lerp(12 * 0.5625, ch, p);
      const mask = MASKS[f];
      const fs = revealStart + f * 0.2;
      let k = 0, lit = 0;
      const litOf = new Array(32);
      for (let i = 0; i < 32; i++) {
        if (mask[i] === '1') {
          const a = easeOut(prog(t, fs + k * 0.018, fs + k * 0.018 + 0.35));
          litOf[i] = a; lit += a; k++;
        } else litOf[i] = 0;
      }
      revealed += lit;
      drawFrame(ctx, IMG.lem[f], x, y, w, h, i => litOf[i], (0.3 + 0.7 * p) * (1 - out));
      if (p >= 1) {
        const ca = prog(t, fs, fs + 0.3) * (1 - out);
        const shown = Math.round(lit);
        txt(ctx, `${shown}/32`, tx, ty + ch + 30, { font: MONO, size: 20, color: C.mute, alpha: ca, weight: 500 });
        // small per-frame bar: share of the frame's patches kept
        ctx.save();
        ctx.globalAlpha = ca;
        rrect(ctx, tx + 78, ty + ch + 18, cw - 78, 6, 3); ctx.fillStyle = C.line; ctx.fill();
        if (lit > 0) { rrect(ctx, tx + 78, ty + ch + 18, Math.max(6, (cw - 78) * lit / 32), 6, 3); ctx.fillStyle = C.blue; ctx.fill(); }
        ctx.restore();
      }
    }
    const done = revealStart + 11 * 0.2 + 32 * 0.018 + 0.35;
    budget(ctx, t, revealed / RAG_TOTAL, { text: '12 frames  ·  219 patches', alpha: prog(t, done, done + 0.4) * (1 - out) }, fadeIO(t, 14.0, 14.4, 21.0, 21.6));
    pill(ctx, 1784, 1008, 'Answer: C. Blue', true, easeOut(prog(t, 19.6, 20.1)) * (1 - out));
  }

  function sceneResults(ctx, t) {
    if (t < 21.6) return;
    const out = prog(t, 25.6, 26.2);
    txt(ctx, 'What the budget buys', W / 2, 330, { font: SERIF, size: 64, align: 'center', alpha: fadeIO(t, 21.7, 22.2, 25.6, 26.1) });
    const tiles = [
      ['+7.2 pts', 'accuracy over prior methods', 'best case, at comparable compute'],
      ['+8.1 pts', 'over Top-K on 30–60 min videos', 'Video-MME long, Qwen3-VL-8B'],
      ['1.7–17.3×', 'fewer TFLOPs in multi-turn', 'video QA, with higher accuracy'],
    ];
    const tw = 500, g = 74, x0 = (W - (3 * tw + 2 * g)) / 2, y0 = 440;
    tiles.forEach(([big, l1, l2], i) => {
      const a = easeOut(prog(t, 22.0 + i * 0.45, 22.6 + i * 0.45)) * (1 - out);
      if (a <= 0) return;
      const x = x0 + i * (tw + g) + tw / 2, y = y0 + (1 - a) * 30;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = C.blue;
      rrect(ctx, x - 28, y, 56, 6, 3); ctx.fill();
      ctx.restore();
      txt(ctx, big, x, y + 128, { size: 104, weight: 600, alpha: a, ls: -2, align: 'center' });
      txt(ctx, l1, x, y + 196, { size: 30, color: C.ink, alpha: a, align: 'center' });
      txt(ctx, l2, x, y + 238, { size: 26, color: C.mute, alpha: a, align: 'center' });
    });
    // end card
    const e = easeOut(prog(t, 26.1, 26.8)) * (1 - prog(t, 27.4, 28));
    if (e > 0) {
      txt(ctx, 'Lembas', W / 2, 560, { font: SERIF, size: 170, align: 'center', alpha: e });
      txt(ctx, 'Efficient video RAG via token allocation', W / 2, 640, { size: 34, color: C.mute, align: 'center', alpha: e });
    }
  }

  function chrome(ctx, t) {
    // opening title
    const ta = fadeIO(t, 0.2, 1.1, 3.0, 3.5);
    if (ta > 0) {
      const lift = (1 - easeOut(prog(t, 0.2, 1.4))) * 30;
      txt(ctx, 'Lembas', W / 2, 560 + lift, { font: SERIF, size: 200, align: 'center', alpha: ta });
      txt(ctx, 'A few tokens go a long way.', W / 2, 650 + lift, { size: 36, color: C.mute, align: 'center', alpha: ta * easeOut(prog(t, 0.9, 1.8)) });
    }
    // persistent wordmark and chapter label
    const wa = fadeIO(t, 3.4, 4.0, 25.6, 26.1);
    if (wa > 0) {
      txt(ctx, 'Lembas', 96, 108, { font: SERIF, size: 52, alpha: wa });
      const chapters = [[3.6, 7.0, 'THE QUESTION'], [7.0, 13.6, 'BASELINE · TOP-K RAG'], [13.6, 21.6, 'OURS · TOKEN ALLOCATION'], [21.6, 26.1, 'RESULTS']];
      for (const [a, b, s] of chapters) {
        const ca = fadeIO(t, a, a + 0.4, b - 0.3, b) * wa;
        if (ca > 0) txt(ctx, s, 98, 146, { font: MONO, size: 18, color: C.mute, ls: 3, weight: 500, alpha: ca });
      }
    }
  }

  function draw(ctx, t) {
    ctx.save();
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    chrome(ctx, t);
    drawTimeline(ctx, t);
    drawQuestion(ctx, t);
    sceneTopK(ctx, t);
    sceneLembas(ctx, t);
    sceneResults(ctx, t);
    ctx.restore();
  }

  global.LembasHero = { W, H, DURATION, load, draw };
})(window);
