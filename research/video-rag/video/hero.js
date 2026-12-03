/* Lembas overview animation.
 *
 * A deterministic canvas scene: draw(ctx, t) paints the frame at time t (seconds), so the same
 * code previews live in render.html and renders to research/video-rag/media/lembas-overview.mp4
 * through render.mjs. The frames and the retained-token masks come from Figure 2 of the paper
 * (question: "What is the color of the pneumatic air gun?"). The 8 x 4 grid over each frame is a
 * coarse view of its visual tokens. Top-K processes K = 8 frames at their full token count; Lembas
 * allocates a token count to each of 12 frames under the same token budget.
 *
 * Two further scenes show the method on the synthetic examples of the page's demos: iterative
 * water-filling (Algorithm 1) and incremental allocation across the turns of a conversation.
 * Their equations are KaTeX images written by formulas.mjs.
 *
 * Scenes are written against a scene clock. draw(ctx, T) takes the time T of the video and stops
 * the scene clock at the times in HOLDS, where a caption or an answer stays on screen to be read.
 */
(function (global) {
  const W = 1920, H = 1080;
  // scene starts on the scene clock: the solver, multi-turn conversations, and the results
  const SOL = 21.6, MT = 37.0, RES = 49.8;
  const SHIFT = RES - 21.6; // the results scene was written to start at 21.6
  // [scene time, seconds]: the scene clock stops here while the video clock runs on. The first hold
  // shows the problem statement under the question; the second keeps the correct answer on screen.
  const HOLDS = [[6.3, 5.4], [20.8, 1.6]];
  const sceneTime = T => { let t = T; for (const [at, d] of HOLDS) { if (t <= at) break; t = Math.max(at, t - d); } return t; };
  const videoTime = s => s + HOLDS.reduce((x, [at, d]) => x + (s > at ? d : 0), 0);
  const DURATION = videoTime(RES + 6.6);

  const C = {
    bg: '#0b0e14', panel: '#131822', line: '#262d3b', ink: '#eef1f5', mute: '#8b94a5',
    dim: '#4b5363', blue: '#338ced', orange: '#e76624', good: '#53c556', bad: '#eb6263',
  };
  const SERIF = '"Instrument Serif", Georgia, serif';
  const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';
  const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

  // Retained tokens of each Lembas frame in Figure 2, on a coarse 8 x 4 grid (row-major, 1 = retained).
  // Measured from the figure, where pruned tokens are washed out.
  const MASKS = [
    '00000000000000000100000100111100', '00000000010010000000111000000100',
    '11111111111111111111111111111111', '11111111111111111111111111111111',
    '11111100111111001111110011111100', '11111000111111000001000000000000',
    '00000000000010000000110000000000', '11111111111111111111111111111111',
    '00000000000100001011000000110000', '00111111111111111111111111111111',
    '00010000111101000111100001001000', '11111100111111001111111000111110',
  ];
  const KEPT = MASKS.map(m => m.split('').filter(c => c === '1').length); // sums to 219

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

  // ---------- assets ----------
  const IMG = { rag: [], lem: [], eq: {} };
  function load(base) {
    const one = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
    const jobs = [];
    for (let i = 0; i < 8; i++) jobs.push(one(`${base}/rag${i}.jpg`).then(im => (IMG.rag[i] = im)));
    for (let i = 0; i < 12; i++) jobs.push(one(`${base}/lem${i}.jpg`).then(im => (IMG.lem[i] = im)));
    for (const k of ['objective', 'waterfill', 'discount', 'incremental']) jobs.push(one(`${base}/eq-${k}.png`).then(im => (IMG.eq[k] = im)));
    return Promise.all(jobs);
  }

  // ---------- pieces ----------
  // A frame drawn with a coarse 8 x 4 token grid; lit(i) in [0,1] says how visible grid cell i is.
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

  // ---------- tokens-per-frame chart ----------
  // One slot per candidate frame along the video timeline. A bar is the token count b_i of a frame,
  // relative to the full token count of a frame. Top-K: K bars, all at the full token count.
  // Lembas: 12 bars at the share of tokens retained in Figure 2. Slot positions are illustrative;
  // the figure does not give timestamps.
  const N = 60;
  const CH = { x: 136, w: 1648, base: 1000, full: 92 };
  // rag3.jpg and lem7.jpg are the same frame, so both methods place it in slot 36.
  const TOPK_SLOT = [3, 9, 22, 36, 41, 44, 52, 55];
  const LEM_SLOT = [1, 6, 14, 17, 20, 27, 30, 36, 39, 46, 50, 57];
  const SLOT_W = CH.w / N;
  const slotMid = i => CH.x + (i + 0.5) * SLOT_W;
  const LEM_H = KEPT.map(k => (CH.full * k) / 32);

  const topkRise = (t, k) => ease(prog(t, 7.6 + k * 0.08, 8.2 + k * 0.08));
  // Lembas bars rise together and each stops at its own token count.
  const lemLevel = t => CH.full * ease(prog(t, 14.3, 15.5));

  function drawChart(ctx, t) {
    const a = easeOut(prog(t, 4.4, 5.0)) * (1 - prog(t, 21.0, 21.6));
    if (a <= 0) return;
    ctx.save();
    // candidate frames
    for (let i = 0; i < N; i++) {
      const r = easeOut(prog(t, 4.6 + (i / N) * 1.2, 5.0 + (i / N) * 1.2));
      ctx.globalAlpha = a * 0.7 * r;
      ctx.fillStyle = C.dim;
      rrect(ctx, CH.x + i * SLOT_W + 5, CH.base - 5, SLOT_W - 10, 5, [2, 2, 0, 0]);
      ctx.fill();
    }
    ctx.globalAlpha = a;
    ctx.fillStyle = C.line;
    ctx.fillRect(CH.x, CH.base, CH.w, 2);
    txt(ctx, 'CANDIDATE FRAMES', CH.x, CH.base + 32, { font: MONO, size: 17, color: C.mute, ls: 2, weight: 500 });
    txt(ctx, 'VIDEO TIME  →', CH.x + CH.w, CH.base + 32, { font: MONO, size: 17, color: C.mute, ls: 2, weight: 500, align: 'right' });

    // y axis: tokens per frame, up to the full token count of a frame
    const ax = prog(t, 7.2, 7.8);
    if (ax > 0) {
      ctx.globalAlpha = a * ax;
      txt(ctx, 'TOKENS PER FRAME', CH.x, CH.base - CH.full - 16, { font: MONO, size: 17, color: C.mute, ls: 2, weight: 500 });
      txt(ctx, 'FULL', CH.x - 14, CH.base - CH.full + 6, { font: MONO, size: 15, color: C.mute, ls: 1, weight: 500, align: 'right' });
      txt(ctx, '0', CH.x - 14, CH.base + 5, { font: MONO, size: 15, color: C.mute, weight: 500, align: 'right' });
      ctx.strokeStyle = C.dim; ctx.lineWidth = 1.5; ctx.setLineDash([6, 8]);
      ctx.beginPath(); ctx.moveTo(CH.x, CH.base - CH.full); ctx.lineTo(CH.x + CH.w, CH.base - CH.full); ctx.stroke();
      ctx.setLineDash([]);
    }
    const bar = (slot, h, alpha) => {
      if (h <= 0.5 || alpha <= 0) return;
      ctx.globalAlpha = a * alpha;
      ctx.fillStyle = C.blue;
      rrect(ctx, CH.x + slot * SLOT_W + 4, CH.base - h, SLOT_W - 8, h, [3, 3, 0, 0]);
      ctx.fill();
    };
    const topkOut = 1 - prog(t, 12.9, 13.6);
    TOPK_SLOT.forEach((slot, k) => bar(slot, CH.full * topkRise(t, k), topkOut));
    const level = lemLevel(t);
    LEM_SLOT.forEach((slot, f) => bar(slot, Math.min(LEM_H[f], level), 1));

    // right-hand summary of the allocation on screen
    const note = (s, al) => { if (al > 0) { ctx.globalAlpha = a * al; txt(ctx, s, CH.x + CH.w, CH.base - CH.full - 16, { font: MONO, size: 17, color: C.ink, ls: 1, weight: 500, align: 'right' }); } };
    note('K = 8 FRAMES  ×  FULL TOKEN COUNT', fadeIO(t, 8.3, 8.8, 12.9, 13.5));
    note('12 FRAMES  ·  VARIABLE TOKEN COUNT  ·  SAME TOKEN BUDGET', fadeIO(t, 15.5, 16.0, 21.0, 21.5));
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

  function caption(ctx, s, a, y = 344) {
    if (a > 0) s.split('\n').forEach((ln, i) => txt(ctx, ln, W / 2, y + i * 44, { size: 30, color: C.mute, align: 'center', alpha: a }));
  }

  // ---------- scenes ----------
  const PILL = { x: 1824, y: 196 };

  // The problem statement, shown under the question while the scene clock is held (HOLDS[0]).
  function sceneProblem(ctx, T) {
    const [at, d] = HOLDS[0];
    caption(ctx, 'A VLM encodes every frame as visual tokens, and the frames of a long video can exceed its context window.\nVideo RAG retrieves the frames most relevant to the query.',
      fadeIO(T, at - 0.4, at + 0.2, at + d - 0.2, at + d + 0.2), 672);
  }

  function sceneTopK(ctx, t) {
    if (t < 7 || t > 13.8) return;
    const out = prog(t, 12.9, 13.6);
    caption(ctx, 'Top-K retrieves the K = 8 most relevant frames and processes each at its full token count.', fadeIO(t, 7.2, 7.8, 12.9, 13.4));
    const cw = 372, ch = 209.25, g = 16, x0 = (W - (4 * cw + 3 * g)) / 2, y0 = 384;
    for (let i = 0; i < 8; i++) {
      const p = ease(prog(t, 8.5 + i * 0.24, 9.2 + i * 0.24));
      if (p <= 0) continue;
      const tx = x0 + (i % 4) * (cw + g), ty = y0 + Math.floor(i / 4) * (ch + g);
      const sx = slotMid(TOPK_SLOT[i]) - 6, sy = CH.base - CH.full;
      const x = lerp(sx, tx, p), y = lerp(sy, ty, p), w = lerp(12, cw, p), h = lerp(12 * 0.5625, ch, p);
      drawFrame(ctx, IMG.rag[i], x, y, w, h, () => 1, (0.3 + 0.7 * p) * (1 - out));
    }
    pill(ctx, PILL.x, PILL.y, 'Answer: D. Orange', false, easeOut(prog(t, 11.3, 11.8)) * (1 - out));
  }

  function sceneLembas(ctx, t) {
    if (t < 13.6 || t > 21.8) return;
    const out = prog(t, 21.0, 21.6);
    caption(ctx, 'Lembas allocates a token count to each frame under the same token budget and prunes each frame to its allocated count.', fadeIO(t, 13.8, 14.4, 21.0, 21.5));
    const g = 14, cw = (1648 - 5 * g) / 6, ch = cw * 0.5625, x0 = 136, y0 = 440;
    for (let f = 0; f < 12; f++) {
      const p = ease(prog(t, 15.6 + f * 0.1, 16.3 + f * 0.1));
      if (p <= 0) continue;
      const tx = x0 + (f % 6) * (cw + g), ty = y0 + Math.floor(f / 6) * (ch + g);
      const sx = slotMid(LEM_SLOT[f]) - 6, sy = CH.base - LEM_H[f];
      const x = lerp(sx, tx, p), y = lerp(sy, ty, p), w = lerp(12, cw, p), h = lerp(12 * 0.5625, ch, p);
      // the figure's frames are already pruned (pruned tokens are faded in the source image)
      const mask = MASKS[f];
      drawFrame(ctx, IMG.lem[f], x, y, w, h, i => (mask[i] === '1' ? 1 : 0), (0.3 + 0.7 * p) * (1 - out));
    }
    pill(ctx, PILL.x, PILL.y, 'Answer: C. Blue', true, easeOut(prog(t, 19.6, 20.1)) * (1 - out));
  }

  // ---------- solver and synthetic examples ----------
  // The solver scene and the multi-turn scene run Algorithm 1 on the same synthetic examples as the
  // demos on the page (lembas-play.js), with the same seeds, so the video and the demos agree.
  const TAU_F = 38, TAU_T = 13.6;
  const val = (b, tau) => b / (b + tau);

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // items: [{mod: 0 frame | 1 subtitle, r, tau, bmax}]; relevance is normalized within each modality
  function relevanceBar(items, beta) {
    const sum = [0, 0];
    items.forEach(it => (sum[it.mod] += it.r));
    return items.map(it => (sum[it.mod] > 0 ? it.r / sum[it.mod] : 0) * (it.mod ? beta : 1));
  }

  // iterative water-filling (Algorithm 1 in the paper)
  function solve(items, Sbase, B, eta, beta, L) {
    const n = items.length;
    const rbar = relevanceBar(items, beta);
    const Sm = (i, j) => (items[i].mod === 1 ? beta * Sbase[i][j] : Sbase[i][j]);
    const zbar = new Array(n).fill(0);
    let b = new Array(n).fill(0);
    const trace = [];
    for (let l = 1; l <= L; l++) {
      const rt = rbar.map((r, i) => {
        let s = 0;
        for (let j = 0; j < n; j++) if (items[j].mod === items[i].mod && zbar[j]) s += Sm(i, j) * zbar[j];
        return r - 2 * eta * s;
      });
      let lo = 0, hi = Math.max(1e-12, ...rt.map((r, i) => r / items[i].tau));
      const lam0 = hi;
      let bstar = new Array(n).fill(0);
      for (let k = 0; k < 60 && hi - lo > 1e-15; k++) {
        const lam = (lo + hi) / 2;
        const bb = rt.map((r, i) => Math.min(items[i].bmax, Math.max(0, Math.sqrt(Math.max(0, r) * items[i].tau / lam) - items[i].tau)));
        if (bb.reduce((a, c) => a + c, 0) > B) lo = lam; else { hi = lam; bstar = bb; }
      }
      const g = 2 / (l + 1);
      for (let i = 0; i < n; i++) zbar[i] = (1 - g) * zbar[i] + g * val(bstar[i], items[i].tau);
      b = zbar.map((z, i) => (items[i].tau * z) / (1 - z));
      trace.push({ rt, lam: hi, lam0, b: b.slice() });
    }
    return { b: b.map(Math.floor), trace };
  }

  function objective(items, Sbase, b, eta, beta) {
    const rbar = relevanceBar(items, beta);
    const z = b.map((x, i) => val(x, items[i].tau));
    let J = 0;
    for (let i = 0; i < items.length; i++) {
      J += rbar[i] * z[i];
      for (let j = 0; j < items.length; j++) {
        if (items[i].mod !== items[j].mod || !z[i] || !z[j]) continue;
        J -= eta * (items[i].mod ? beta : 1) * Sbase[i][j] * z[i] * z[j];
      }
    }
    return J;
  }

  const NF = 36, NS = 18, DIM = 12, BMAX_F = 256, BMAX_T = 40;

  // the synthetic video of the solver demo: scenes of similar consecutive frames, a few of them relevant
  function makeVideo(seed) {
    const rnd = mulberry32(seed);
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const unit = a => { const n = Math.hypot(...a) || 1; return a.map(x => x / n); };
    const vec = () => Array.from({ length: DIM }, gauss);
    const scene = [];
    let s = 0;
    while (scene.length < NF) {
      const len = 3 + Math.floor(rnd() * 5);
      for (let k = 0; k < len && scene.length < NF; k++) scene.push(s);
      s++;
    }
    const nScenes = s;
    const sv = Array.from({ length: nScenes }, vec), tv = Array.from({ length: nScenes }, vec);
    const hot = new Set([Math.floor(rnd() * nScenes), Math.floor(rnd() * nScenes), Math.floor(rnd() * nScenes)]);
    const said = Math.floor(rnd() * nScenes);
    const level = Array.from({ length: nScenes }, (_, k) => (hot.has(k) ? 0.6 + 0.35 * rnd() : 0.08 + 0.3 * rnd()));
    const items = [];
    for (let i = 0; i < NF; i++) {
      items.push({ mod: 0, tau: TAU_F, bmax: BMAX_F, slot: i, span: 1, scene: scene[i],
        r: Math.min(1, Math.max(0.02, level[scene[i]] * (0.7 + 0.35 * rnd()))),
        emb: unit(sv[scene[i]].map(x => x + 0.45 * gauss())) });
    }
    for (let k = 0; k < NS; k++) {
      const sc = scene[2 * k];
      const lv = sc === said ? 0.85 : hot.has(sc) ? 0.35 + 0.3 * rnd() : 0.05 + 0.25 * rnd();
      items.push({ mod: 1, tau: TAU_T, bmax: BMAX_T, slot: 2 * k, span: 2, scene: sc,
        r: Math.min(1, Math.max(0.02, lv * (0.75 + 0.3 * rnd()))),
        emb: unit(tv[sc].map(x => x + 0.6 * gauss())) });
    }
    const Sbase = items.map(a => items.map(c => (a.mod === c.mod ? a.emb.reduce((t, x, d) => t + x * c.emb[d], 0) : 0)));
    return { items, Sbase };
  }

  // solver demo at its default setting: B = 1400, eta = 0.006, beta = 0.5, L = 20
  const SD = (() => {
    const B = 1400, eta = 0.006, beta = 0.5;
    const { items, Sbase } = makeVideo(3);
    const res = solve(items, Sbase, B, eta, beta, 20);
    const sum = [0, 0];
    items.forEach(it => (sum[it.mod] += it.r));
    // discounted relevance and the threshold lambda * tau, in the units of the relevance bars
    const disp = rt => rt.map((r, i) => Math.max(0, (r / (items[i].mod ? beta : 1)) * sum[items[i].mod]));
    const line = lam => [lam * TAU_F * sum[0], (lam * TAU_T * sum[1]) / beta];
    const J = b => objective(items, Sbase, b, eta, beta);
    return { B, items, tr: res.trace, final: res.b, disp, line, J };
  })();

  // multi-turn demo: four queries over 24 candidate frames, B = 900 tokens allocated at each turn
  const MTD = (() => {
    const N = 24, BM = 256, BT = 900;
    const TURNS = [
      { q: 'What is the color of the pneumatic air gun?', at: [[0.62, 0.05, 1], [0.2, 0.04, 0.5]] },
      { q: 'What does he fasten with it?', at: [[0.64, 0.06, 1], [0.82, 0.04, 0.7]] },
      { q: 'Where did he buy the supplies?', at: [[0.15, 0.05, 1], [0.6, 0.05, 0.4]] },
      { q: 'What does he use to reach the top of the frame?', at: [[0.84, 0.05, 1], [0.66, 0.05, 0.5]] },
    ];
    const rnd = mulberry32(11);
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const scenes = Array.from({ length: N }, (_, i) => Math.floor(i / 3));
    const sv = Array.from({ length: 8 }, () => Array.from({ length: DIM }, gauss));
    const emb = scenes.map(s => { const a = sv[s].map(x => x + 0.45 * gauss()); const n = Math.hypot(...a); return a.map(x => x / n); });
    const Sb = emb.map(a => emb.map(c => a.reduce((t, x, d) => t + x * c[d], 0)));
    const noise = Array.from({ length: N }, () => 0.04 * rnd());
    const allocs = TURNS.map(T => {
      const items = Array.from({ length: N }, (_, i) => {
        const x = (i + 0.5) / N;
        let r = 0.05 + noise[i];
        T.at.forEach(([m, s, h]) => (r += h * Math.exp(-((x - m) ** 2) / (2 * s * s))));
        return { mod: 0, tau: TAU_F, bmax: BM, r };
      });
      return solve(items, Sb, BT, 0.006, 1, 20).b;
    });
    // c(t) = max(c(t-1), b(t)); p(t) = max(0, b(t) - c(t-1))
    const cache = [new Array(N).fill(0)];
    allocs.forEach((b, t) => cache.push(b.map((x, i) => Math.max(cache[t][i], x))));
    const pre = allocs.map((b, t) => b.map((x, i) => Math.max(0, x - cache[t][i])));
    const tot = a => a.reduce((x, y) => x + y, 0);
    const pNow = pre.map(tot);
    const naive = [], inc = [];
    allocs.forEach((b, t) => { naive.push((naive[t - 1] || 0) + tot(b)); inc.push((inc[t - 1] || 0) + pNow[t]); });
    return { N, BM, BT, TURNS, allocs, pre, pNow, naive, inc };
  })();

  const sq = x => Math.sqrt(clamp(x));
  const fmtInt = n => Math.round(n).toLocaleString('en-US');
  const LABEL = { font: MONO, size: 17, color: C.mute, ls: 2, weight: 500 };
  const label = (ctx, s, x, y, o = {}) => txt(ctx, s, x, y, Object.assign({}, LABEL, o));

  // an equation image typeset at 80 px (video/formulas.mjs), drawn centered at a scale
  function eq(ctx, img, cx, cy, scale, alpha) {
    if (alpha <= 0 || !img) return;
    const w = img.width * scale, h = img.height * scale;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    ctx.restore();
  }

  function meter(ctx, x, y, w, frac, col, alpha) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = C.line;
    rrect(ctx, x, y, w, 8, 4); ctx.fill();
    if (frac > 0) { ctx.fillStyle = col; rrect(ctx, x, y, Math.max(8, w * clamp(frac)), 8, 4); ctx.fill(); }
    ctx.restore();
  }

  // ---------- scene: iterative water-filling ----------
  const SL = { x: 136, w: 1140, rel: [{ y: 452, h: 150 }, { y: 640, h: 76 }], tok: [{ y: 778, h: 120 }, { y: 934, h: 66 }], col: 1340, colW: 444 };
  // times within the scene: the threshold descends over POUR, then iteration 2 starts at ITER0
  const POUR = [6.2, 8.8], ITER0 = 11.2, SLOW = 5, D_SLOW = 0.3, D_FAST = 0.1;
  const ITER_END = ITER0 + (SLOW - 1) * D_SLOW + (SD.tr.length - SLOW) * D_FAST; // the rounded allocation appears

  function solverState(u) {
    const { items, tr, disp, line } = SD;
    const first = tr[0];
    if (u < POUR[1]) {
      // water-filling: lambda decreases from the value at which the first item enters to the one that meets the budget
      const e = ease(prog(u, POUR[0], POUR[1]));
      const sl = lerp(Math.sqrt(first.lam0), Math.sqrt(first.lam), e);
      const lam = sl * sl;
      const b = first.rt.map((r, i) => clamp(Math.sqrt(Math.max(0, r) * items[i].tau / lam) - items[i].tau, 0, items[i].bmax));
      return { rt: disp(first.rt), b, line: line(lam), iter: 1 };
    }
    let t0 = ITER0;
    for (let k = 1; k < tr.length; k++) {
      const d = k < SLOW ? D_SLOW : D_FAST;
      if (u < t0) return { rt: disp(tr[k - 1].rt), b: tr[k - 1].b, line: line(tr[k - 1].lam), iter: k };
      if (u < t0 + d) {
        const x = ease(prog(u, t0, t0 + d * 0.7));
        const A = disp(tr[k - 1].rt), Bd = disp(tr[k].rt), la = line(tr[k - 1].lam), lb = line(tr[k].lam);
        return { rt: A.map((v0, i) => lerp(v0, Bd[i], x)), b: tr[k - 1].b.map((v0, i) => lerp(v0, tr[k].b[i], x)), line: [lerp(la[0], lb[0], x), lerp(la[1], lb[1], x)], iter: k + 1 };
      }
      t0 += d;
    }
    const last = tr[tr.length - 1];
    return { rt: disp(last.rt), b: SD.final, line: line(last.lam), iter: tr.length }; // rounded down to whole tokens
  }

  function sceneSolver(ctx, t) {
    const u = t - SOL;
    if (u < 0 || u > 15.5) return;
    const a = prog(u, 0.2, 0.8) * (1 - prog(u, 14.8, 15.4));
    if (a <= 0) return;
    const { items } = SD;
    const s = solverState(u);

    eq(ctx, IMG.eq.objective, W / 2, 196, 0.38, a);
    caption(ctx, 'Lembas maximizes the relevance-weighted token value of frames and subtitles under a shared token budget B.', fadeIO(u, 0.3, 0.9, 4.6, 5.0));
    caption(ctx, 'Water-filling: an item receives tokens only if its relevance exceeds a common threshold λτ.\nThe threshold is lowered until the allocation meets the budget B.', fadeIO(u, 5.0, 5.5, 10.0, 10.4));
    caption(ctx, 'Similar items discount each other’s relevance, so Lembas iterates water-filling on the discounted relevance.', fadeIO(u, 10.4, 10.9, 14.7, 15.1));
    const lineOn = prog(u, 5.1, 5.6); // the threshold appears, and bars below it turn pale
    const it = prog(u, 10.4, 11.0); // iterative water-filling begins

    ctx.save();
    ctx.globalAlpha = a;
    const sw = SL.w / NF, R = SL.x + SL.w;
    label(ctx, 'RELEVANCE  ·  √ SCALE', SL.x, SL.rel[0].y - 16);
    // key of the relevance lanes: the threshold, then the outline of the relevance before the discount
    const ky = SL.rel[0].y - 16;
    let kx = SL.x + measure(ctx, 'RELEVANCE  ·  √ SCALE', LABEL) + 48;
    if (lineOn > 0) {
      ctx.globalAlpha = a * lineOn;
      ctx.fillStyle = C.ink; ctx.fillRect(kx, ky - 8, 20, 3);
      kx += 30 + label(ctx, 'THRESHOLD λτ', kx + 30, ky) + 40;
    }
    if (it > 0) {
      ctx.globalAlpha = a * it * 0.8;
      ctx.strokeStyle = C.blue; ctx.lineWidth = 1.5;
      rrect(ctx, kx + 2, ky - 15, 16, 16, 3); ctx.stroke();
      ctx.globalAlpha = a * it;
      label(ctx, 'BEFORE THE REDUNDANCY DISCOUNT', kx + 30, ky);
    }
    ctx.globalAlpha = a;
    label(ctx, 'FRAMES', R, SL.rel[0].y - 16, { align: 'right' });
    label(ctx, 'SUBTITLES', R, SL.rel[1].y - 12, { align: 'right' });
    label(ctx, 'TOKENS ALLOCATED', SL.x, SL.tok[0].y - 16);
    label(ctx, 'FRAMES  ·  MAX 256', R, SL.tok[0].y - 16, { align: 'right' });
    label(ctx, 'SUBTITLES  ·  MAX 40', R, SL.tok[1].y - 12, { align: 'right' });
    ctx.fillStyle = C.line;
    [...SL.rel, ...SL.tok].forEach(ln => ctx.fillRect(SL.x, ln.y + ln.h, SL.w, 2));

    items.forEach((it, i) => {
      const rl = SL.rel[it.mod], tl = SL.tok[it.mod];
      const x = SL.x + it.slot * sw + 3, w = it.span * sw - 6;
      const rise = easeOut(prog(u, 0.5 + it.slot * 0.02, 1.1 + it.slot * 0.02));
      const col = it.mod ? C.orange : C.blue;
      const ro = sq(it.r) * rl.h * rise, rf = sq(s.rt[i]) * rl.h * rise;
      const thr = sq(s.line[it.mod]) * rl.h;
      ctx.fillStyle = col;
      ctx.globalAlpha = a * lerp(0.85, 0.3, lineOn);
      rrect(ctx, x, rl.y + rl.h - rf, w, rf, [3, 3, 0, 0]); ctx.fill();
      const top = lineOn > 0 ? Math.max(0, rf - thr) : 0; // the part above the threshold becomes tokens
      if (top > 0.5) {
        ctx.globalAlpha = a * lineOn;
        rrect(ctx, x, rl.y + rl.h - rf, w, top, [3, 3, 0, 0]); ctx.fill();
      }
      if (ro - rf > 1.5) { // retrieval relevance before the redundancy discount
        ctx.globalAlpha = a * 0.6;
        ctx.strokeStyle = col; ctx.lineWidth = 1.5;
        rrect(ctx, x + 0.75, rl.y + rl.h - ro, w - 1.5, ro, [3, 3, 0, 0]); ctx.stroke();
      }
      const th = clamp(s.b[i] / it.bmax) * tl.h;
      if (th > 0.5 && lineOn > 0) {
        ctx.globalAlpha = a;
        rrect(ctx, x, tl.y + tl.h - th, w, th, [3, 3, 0, 0]); ctx.fill();
      }
    });
    // threshold lambda * tau of each lane
    if (lineOn > 0) {
      [0, 1].forEach(mod => {
        const rl = SL.rel[mod], y = rl.y + rl.h - sq(s.line[mod]) * rl.h;
        ctx.globalAlpha = a * lineOn;
        ctx.fillStyle = C.ink;
        ctx.fillRect(SL.x - 6, y - 1.5, SL.w + 12, 3);
        txt(ctx, 'λτ', SL.x - 16, y + 8, { font: 'Georgia, "Times New Roman", serif', style: 'italic', size: 26, align: 'right' });
      });
    }

    // right column: the two steps of the solver
    const cx = SL.col + SL.colW / 2, cr = SL.col + SL.colW;
    const wf = prog(u, 5.0, 5.6);
    if (wf > 0) {
      ctx.globalAlpha = a * wf;
      label(ctx, 'WATER-FILLING', SL.col, 436, { color: C.ink });
      eq(ctx, IMG.eq.waterfill, cx, 524, 0.42, 1);
      const used = s.b.reduce((x, y) => x + y, 0);
      label(ctx, 'TOKENS USED', SL.col, 622);
      label(ctx, `${fmtInt(used)} / ${fmtInt(SD.B)}`, cr, 622, { align: 'right', color: C.ink, ls: 1 });
      meter(ctx, SL.col, 636, SL.colW, used / SD.B, C.blue, 1);
    }
    if (it > 0) {
      ctx.globalAlpha = a * it;
      label(ctx, 'ITERATIVE WATER-FILLING', SL.col, 728, { color: C.ink });
      eq(ctx, IMG.eq.discount, cx, 796, 0.42, 1);
      label(ctx, 'ITERATION', SL.col, 880);
      label(ctx, `${s.iter} / ${SD.tr.length}`, cr, 880, { align: 'right', color: C.ink, ls: 1 });
      label(ctx, 'OBJECTIVE J', SL.col, 922);
      label(ctx, SD.J(s.b).toFixed(3), cr, 922, { align: 'right', color: C.ink, ls: 1 });
      // Algorithm 1 ends by rounding the token counts down, which lowers J and the tokens used slightly
      label(ctx, 'ROUNDED DOWN TO WHOLE TOKENS', SL.col, 964, { alpha: prog(u, ITER_END, ITER_END + 0.4) });
    }
    ctx.globalAlpha = a;
    label(ctx, 'SYNTHETIC EXAMPLE  ·  36 CANDIDATE FRAMES, 18 SUBTITLE SEGMENTS', SL.x, 1042, { size: 15, color: C.dim });
    ctx.restore();
  }

  // ---------- scene: multi-turn conversations ----------
  const ML = { x: 136, w: 1140, top: 500, base: 984, col: 1340, colW: 444 };
  const TURN_AT = [1.0, 3.8, 6.6, 9.4]; // start of each turn within the scene
  const CACHED = '#24507f'; // tokens already in the KV cache; new prefill is drawn in C.blue

  function mix(c1, c2, x) {
    const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const A = p(c1), Bc = p(c2);
    return `rgb(${A.map((v0, i) => Math.round(lerp(v0, Bc[i], x))).join(',')})`;
  }

  function sceneMultiTurn(ctx, t) {
    const v = t - MT;
    if (v < 0 || v > 12.9) return;
    const a = prog(v, 0.2, 0.8) * (1 - prog(v, 12.2, 12.8));
    if (a <= 0) return;
    const { N, BM, BT, TURNS, allocs, pre, pNow, naive, inc } = MTD;
    let k = -1;
    TURN_AT.forEach((s0, i) => { if (v >= s0) k = i; });
    const w = k >= 0 ? v - TURN_AT[k] : 0;
    const move = ease(prog(w, 0.2, 0.8)), grow = ease(prog(w, 0.7, 1.4));

    caption(ctx, 'Tokens that the VLM has processed (prefilled) at an earlier turn remain in its KV cache,\nso each turn prefills only the tokens that its allocation adds.', fadeIO(v, 0.3, 0.9, 6.2, 6.6));
    caption(ctx, 'The query is prefilled in any case, so its attention to the cached tokens\nrefines their relevance at no additional inference cost.', fadeIO(v, 6.6, 7.1, 12.1, 12.5));

    ctx.save();
    ctx.globalAlpha = a;
    // the query of the current turn
    const bw = 918, bh = 150, bx = (W - bw) / 2, by = 121;
    rrect(ctx, bx, by, bw, bh, 14);
    ctx.fillStyle = C.panel; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke();
    TURNS.forEach((T, i) => {
      const next = i + 1 < TURN_AT.length ? TURN_AT[i + 1] : 1e6;
      const qa = prog(v, TURN_AT[i], TURN_AT[i] + 0.35) * (1 - prog(v, next - 0.2, next));
      if (qa <= 0) return;
      label(ctx, `TURN ${i + 1} OF ${TURNS.length}`, bx + 36, by + 46, { alpha: qa, ls: 3 });
      txt(ctx, T.q, bx + 36, by + 108, { font: SERIF, size: 44, alpha: qa });
    });

    // tokens of each frame in the context: one stacked segment per turn that prefilled them
    const sw = ML.w / N, R = ML.x + ML.w, y = tok => ML.base - (tok / BM) * (ML.base - ML.top);
    label(ctx, 'TOKENS PER FRAME IN THE CONTEXT', ML.x, 436);
    let lx = R;
    const legend = (s, draw) => { lx -= measure(ctx, s, LABEL); label(ctx, s, lx, 436); lx -= 30; draw(lx); lx -= 28; };
    legend('ALLOCATED AT THIS TURN', x => { ctx.fillStyle = C.ink; ctx.fillRect(x, 428, 20, 3); });
    legend('NEW PREFILL', x => { ctx.fillStyle = C.blue; rrect(ctx, x + 2, 421, 16, 16, 3); ctx.fill(); });
    legend('IN THE KV CACHE', x => { ctx.fillStyle = CACHED; rrect(ctx, x + 2, 421, 16, 16, 3); ctx.fill(); });
    [0, 128, 256].forEach(tk => {
      ctx.fillStyle = C.line;
      ctx.fillRect(ML.x, y(tk), ML.w, tk ? 1 : 2);
      label(ctx, String(tk), ML.x - 14, y(tk) + 6, { size: 15, ls: 0, align: 'right' });
    });
    label(ctx, 'CANDIDATE FRAMES', ML.x, ML.base + 32);
    label(ctx, 'VIDEO TIME  →', R, ML.base + 32, { align: 'right' });
    for (let i = 0; i < N && k >= 0; i++) {
      const x = ML.x + i * sw + 6, bwid = sw - 12;
      let c = 0;
      for (let s0 = 0; s0 <= k; s0++) {
        const p = pre[s0][i] * (s0 === k ? grow : 1);
        if (p <= 0) continue;
        const y1 = y(c), y0 = y(c + p), gap = c > 0 && y1 - y0 > 5 ? 2 : 0;
        // the previous turn's prefill fades into the cache colour as the next turn begins
        ctx.fillStyle = s0 === k ? C.blue : s0 === k - 1 ? mix(C.blue, CACHED, prog(w, 0, 0.6)) : CACHED;
        rrect(ctx, x, y0, bwid, Math.max(1, y1 - y0 - gap), 2); ctx.fill();
        c += p;
      }
      // the allocation of this turn, moving from that of the previous turn
      const bt = lerp(k > 0 ? allocs[k - 1][i] : 0, allocs[k][i], move);
      if (bt > 1) { ctx.fillStyle = C.ink; ctx.fillRect(x - 3, y(bt) - 1.5, bwid + 6, 3); }
    }

    // right column: incremental allocation and the cumulative prefill
    const cx = ML.col + ML.colW / 2, cr = ML.col + ML.colW;
    label(ctx, 'INCREMENTAL ALLOCATION', ML.col, 436, { color: C.ink });
    eq(ctx, IMG.eq.incremental, cx, 548, 0.37, 1);
    let sx = ML.col; // symbols of the two equations
    [['b', 'ALLOCATED'], ['c', 'IN KV CACHE'], ['p', 'PREFILLED']].forEach(([sym, word]) => {
      sx += txt(ctx, sym, sx, 672, { font: 'Georgia, "Times New Roman", serif', style: 'italic', size: 25 }) + 10;
      sx += label(ctx, word, sx, 670, { size: 15, ls: 1 }) + 28;
    });
    const at = arr => (k < 0 ? 0 : lerp(k > 0 ? arr[k - 1] : 0, arr[k], grow));
    const pn = k < 0 ? 0 : pNow[k] * grow, max = naive[naive.length - 1];
    label(ctx, 'PREFILL AT THIS TURN', ML.col, 712);
    label(ctx, `${fmtInt(pn)} / ${BT}`, cr, 712, { align: 'right', color: C.ink, ls: 1 });
    meter(ctx, ML.col, 726, ML.colW, pn / BT, C.blue, 1);
    label(ctx, 'CUMULATIVE PREFILL', ML.col, 806, { color: C.ink });
    label(ctx, 'WITHOUT REUSE', ML.col, 850);
    label(ctx, fmtInt(at(naive)), cr, 850, { align: 'right', color: C.ink, ls: 1 });
    meter(ctx, ML.col, 864, ML.colW, at(naive) / max, C.mute, 1);
    label(ctx, 'INCREMENTAL ALLOCATION', ML.col, 922);
    label(ctx, fmtInt(at(inc)), cr, 922, { align: 'right', color: C.ink, ls: 1 });
    meter(ctx, ML.col, 936, ML.colW, at(inc) / max, C.blue, 1);
    label(ctx, 'SYNTHETIC EXAMPLE  ·  B = 900 TOKENS ALLOCATED AT EACH TURN', ML.x, 1046, { size: 15, color: C.dim });
    ctx.restore();
  }

  function sceneResults(ctx, t0) {
    const t = t0 - SHIFT; // times below are relative to a start at 21.6
    if (t < 21.6) return;
    const out = prog(t, 27.6, 28.2);
    txt(ctx, 'Results', W / 2, 330, { font: SERIF, size: 64, align: 'center', alpha: fadeIO(t, 21.7, 22.2, 27.6, 28.1) });
    const tiles = [
      ['0.1–7.2', 'pts higher accuracy than baselines', 'at comparable compute'],
      ['+8.1 pts', 'over Top-K on long videos', 'Video-MME long (30–60 min), with subtitles'],
      ['1.7–17.3×', 'less compute on multi-turn QA', 'in TFLOPs, at 0.3–1.5 pts higher accuracy'],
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
  }

  function chrome(ctx, t) {
    // opening title
    const ta = fadeIO(t, 0.2, 1.1, 3.0, 3.5);
    if (ta > 0) {
      const lift = (1 - easeOut(prog(t, 0.2, 1.4))) * 30;
      txt(ctx, 'Lembas', W / 2, 560 + lift, { font: SERIF, size: 200, align: 'center', alpha: ta });
      txt(ctx, 'Efficient video RAG via token allocation', W / 2, 650 + lift, { size: 36, color: C.mute, align: 'center', alpha: ta * easeOut(prog(t, 0.9, 1.8)) });
    }
    // persistent wordmark and chapter label
    const wa = fadeIO(t, 3.4, 4.0, 27.6 + SHIFT, 28.1 + SHIFT);
    if (wa > 0) {
      txt(ctx, 'Lembas', 96, 108, { font: SERIF, size: 52, alpha: wa });
      const chapters = [[3.6, 7.0, 'THE QUESTION'], [7.0, 13.6, 'BASELINE · TOP-K RAG'], [13.6, 21.6, 'LEMBAS · TOKEN ALLOCATION'], [SOL, MT, 'ITERATIVE WATER-FILLING'], [MT, RES, 'MULTI-TURN CONVERSATIONS'], [RES, RES + 6.5, 'RESULTS']];
      for (const [a, b, s] of chapters) {
        const ca = fadeIO(t, a, a + 0.4, b - 0.3, b) * wa;
        if (ca > 0) txt(ctx, s, 98, 146, { font: MONO, size: 18, color: C.mute, ls: 3, weight: 500, alpha: ca });
      }
    }
  }

  function draw(ctx, T) {
    const t = sceneTime(T);
    ctx.save();
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    chrome(ctx, t);
    drawChart(ctx, t);
    drawQuestion(ctx, t);
    sceneProblem(ctx, T);
    sceneTopK(ctx, t);
    sceneLembas(ctx, t);
    sceneSolver(ctx, t);
    sceneMultiTurn(ctx, t);
    sceneResults(ctx, t);
    ctx.restore();
  }

  global.LembasHero = { W, H, DURATION, load, draw, videoTime };
})(window);
