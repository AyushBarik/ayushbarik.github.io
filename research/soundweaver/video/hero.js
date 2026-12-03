/* SoundWeaver overview animation.
 *
 * A deterministic canvas scene: draw(ctx, t) paints the frame at time t (seconds), so the same
 * code previews live in render.html and renders to research/soundweaver/media/soundweaver-overview.mp4
 * through render.mjs. The scenes follow the abstract of the paper: the cost of diffusion sampling,
 * the idea (compose a prior from cached audio and warm-start from it), how the prior is composed,
 * how the warm-start step is selected, and the results.
 *
 * What is real and what is illustrative:
 * - The spectrogram is the one in Fig. 3 of the paper; fading noise into it stands for denoising.
 * - The latencies and the results are from Table 1 and Section 5 of the paper.
 * - The noise schedule, the cache of the composition graph and the reward estimates of the Skip
 *   Gater are synthetic (../sw-core.js, the same code as the demos of the page). The edge rule,
 *   the transition penalty and the dynamic program are those of Eqs. 2-5.
 * The equations are KaTeX images written by formulas.mjs.
 */
(function (global) {
  const W = 1920, H = 1080;
  const K = global.SWCore;
  // scene starts (seconds)
  const T_DIFF = 3.6, T_IDEA = 15.6, T_ACG = 33.1, T_GATE = 84.1, T_RES = 122.7, DURATION = 133.2;
  const CHAPTERS = [[T_DIFF, T_IDEA, 'TEXT-TO-AUDIO DIFFUSION'], [T_IDEA, T_ACG, 'THE IDEA · WARM-STARTING FROM CACHED AUDIO'], [T_ACG, T_GATE, 'COMPOSING THE PRIOR · ACOUSTIC COMPOSITION GRAPH'],
    [T_GATE, T_RES, 'HOW MANY STEPS TO SKIP · SKIP GATER'], [T_RES, DURATION, 'RESULTS']];

  const C = {
    bg: '#0b0e14', panel: '#131822', line: '#262d3b', ink: '#eef1f5', mute: '#8b94a5', dim: '#4b5363',
    purple: '#a56bf0', low: '#241d38', green: '#22b07f', orange: '#e8702a',
  };
  const SERIF = '"Instrument Serif", Georgia, serif';
  const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';
  const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const PROMPT = '“90s jazz with violin”';

  // ---------- helpers ----------
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const easeOut = x => 1 - Math.pow(1 - x, 3);
  const lerp = (a, b, x) => a + (b - a) * x;
  const fadeIO = (t, a, b, c, d) => Math.min(prog(t, a, b), 1 - prog(t, c, d));
  const span = (t, a, b) => fadeIO(t, a, a + 0.6, b - 0.5, b); // visible from a to b
  function mix(c1, c2, x) {
    const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const a = p(c1), b = p(c2);
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * x)).join(',')})`;
  }

  function font(o) { return `${o.style || ''} ${o.weight || 400} ${o.size || 28}px ${o.font || SANS}`; }
  function txt(ctx, s, x, y, o = {}) {
    ctx.save();
    ctx.globalAlpha *= o.alpha == null ? 1 : o.alpha;
    ctx.font = font(o);
    ctx.fillStyle = o.color || C.ink;
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'alphabetic';
    if (o.ls) ctx.letterSpacing = o.ls + 'px';
    ctx.fillText(s, x, y);
    const w = ctx.measureText(s).width;
    ctx.restore();
    return w;
  }
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  const LABEL = { font: MONO, size: 17, color: C.mute, ls: 2, weight: 500 };
  const label = (ctx, s, x, y, o = {}) => txt(ctx, s, x, y, Object.assign({}, LABEL, o));
  const note = (ctx, lines, x, y, alpha = 1) => lines.forEach((ln, i) => txt(ctx, ln, x, y + i * 36, { size: 25, color: C.mute, alpha }));
  const CAP_Y = 250;
  // a caption of one or two lines, visible from a to b on the scene clock
  function caption(ctx, u, a, b, s) {
    const al = span(u, a, b);
    if (al > 0) s.split('\n').forEach((ln, i) => txt(ctx, ln, W / 2, CAP_Y + i * 44, { size: 30, color: C.ink, align: 'center', alpha: al * 0.86 }));
  }
  function meter(ctx, x, y, w, frac, col) {
    ctx.fillStyle = C.line;
    rrect(ctx, x, y, w, 8, 4); ctx.fill();
    if (frac > 0) { ctx.fillStyle = col; rrect(ctx, x, y, Math.max(8, w * clamp(frac)), 8, 4); ctx.fill(); }
  }
  function arrowHead(ctx, x, y, ang, col, s = 9) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-s * 1.3, -s * 0.75); ctx.lineTo(-s * 1.3, s * 0.75); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function arrow(ctx, x1, y1, x2, y2, col, alpha = 1, lw = 2.5) {
    if (alpha <= 0) return;
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.strokeStyle = col; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - 8 * Math.cos(ang), y2 - 8 * Math.sin(ang)); ctx.stroke();
    arrowHead(ctx, x2, y2, ang, col);
    ctx.restore();
  }
  // a small label on a filled pill, centered at (x, y)
  function pill(ctx, s, x, y, col, alpha = 1) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = font({ font: MONO, size: 18, weight: 500 });
    const w = ctx.measureText(s).width + 22;
    ctx.fillStyle = C.bg; rrect(ctx, x - w / 2, y - 15, w, 30, 15); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
    txt(ctx, s, x, y + 6, { font: MONO, size: 18, weight: 500, color: col, align: 'center' });
    ctx.restore();
  }

  // ---------- assets ----------
  const IMG = { eq: {} };
  const EQS = ['objective', 'reward'];
  function load(base) {
    const one = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
    return Promise.all([
      one(`${base}/spectrogram.jpg`).then(im => (IMG.spec = im)),
      one(`${base}/noise.jpg`).then(im => (IMG.noise = im)),
      ...EQS.map(k => one(`${base}/eq-${k}.png`).then(im => (IMG.eq[k] = im))),
    ]);
  }
  // an equation image typeset at 80 px (formulas.mjs), drawn centered and scaled to fit maxW
  function eq(ctx, img, cx, cy, maxW, maxScale, alpha) {
    if (alpha <= 0 || !img) return;
    const s = Math.min(maxScale, maxW / img.width), w = img.width * s, h = img.height * s;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    ctx.restore();
  }

  // ---------- shared pieces ----------
  // 50 sampling steps: skipped steps are outlined, the steps that are run fill in green
  const SCHED = K.schedule();
  const NSTEP = SCHED.length;
  function stepBar(ctx, x, y, w, h, skip, runP, col = C.green) {
    const g = 4, cw = (w - (NSTEP - 1) * g) / NSTEP;
    const done = skip + runP * (NSTEP - skip);
    for (let i = 0; i < NSTEP; i++) {
      const cx = x + i * (cw + g);
      rrect(ctx, cx, y, cw, h, 3);
      if (i < skip) { ctx.strokeStyle = C.dim; ctx.lineWidth = 1.5; ctx.stroke(); }
      else { ctx.fillStyle = i < done ? col : C.line; ctx.fill(); }
    }
  }
  // a generated clip: the spectrogram under a layer of noise of strength n in [0, 1]
  function audioPanel(ctx, x, y, w, h, n, alpha = 1) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    rrect(ctx, x, y, w, h, 10); ctx.clip();
    ctx.drawImage(IMG.spec, x, y, w, h);
    if (n > 0) { ctx.globalAlpha *= clamp(n); ctx.drawImage(IMG.noise, x, y, w, h); }
    ctx.restore();
  }
  // a prior: five segments of cached audio, drawn as tiles; n is the strength of the noise over it
  function tiles(ctx, x, y, w, h, alpha, n = 0, letters = null) {
    const g = 6, bw = (w - 4 * g) / 5;
    ctx.save();
    ctx.globalAlpha *= alpha;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = C.purple; rrect(ctx, x + i * (bw + g), y, bw, h, 8); ctx.fill();
      if (letters) txt(ctx, letters[i], x + i * (bw + g) + 14, y + h / 2 + 8, { font: MONO, size: 20, weight: 500, color: C.bg });
    }
    if (n > 0) { rrect(ctx, x, y, w, h, 8); ctx.clip(); ctx.globalAlpha *= n; ctx.drawImage(IMG.noise, x, y, w, Math.max(h, w * 0.55)); }
    ctx.restore();
  }
  // the diffusion model regenerating audio from a noised prior: tiles under noise turn into the
  // spectrogram as the remaining steps run (runP in [0, 1]); nz is the noise put on the prior
  function regenPanel(ctx, x, y, w, h, nz, runP, letters) {
    const rev = ease(runP);
    ctx.fillStyle = C.panel; rrect(ctx, x, y, w, h, 10); ctx.fill();
    if (rev < 1) tiles(ctx, x + 16, y + 16, w - 32, h - 32, 1 - rev, 0, letters);
    if (rev > 0) audioPanel(ctx, x, y, w, h, 0, rev);
    const n = nz * (1 - runP);
    if (n > 0) { ctx.save(); rrect(ctx, x, y, w, h, 10); ctx.clip(); ctx.globalAlpha *= n; ctx.drawImage(IMG.noise, x, y, w, h); ctx.restore(); }
  }

  // ---------- scene 1: the cost of diffusion sampling ----------
  function sceneDiffusion(ctx, t) {
    if (t < T_DIFF || t > T_IDEA) return;
    const u = t - T_DIFF, out = 1 - prog(u, 11.4, 11.9);
    caption(ctx, u, 0.3, 6.2, 'A text-to-audio diffusion model generates a clip by denoising Gaussian noise over tens of sampling steps.\nEach step is one evaluation of the denoising network (an NFE), so the number of NFEs sets the latency.');
    caption(ctx, u, 6.5, 11.6, 'Existing acceleration methods primarily optimize each generation independently, even when audio that already exists\n(earlier generations, or a library of recordings) contains acoustic structure that could be reused.');
    ctx.save();
    ctx.globalAlpha = out;
    const pa = easeOut(prog(u, 0.3, 0.9));
    label(ctx, 'PROMPT', 136, 420, { alpha: pa });
    txt(ctx, PROMPT, 136, 486, { font: SERIF, size: 58, alpha: pa });
    const p = prog(u, 1.6, 5.6), steps = Math.round(p * NSTEP);
    const px = 760, pw = 1024, py = 380, ph = 468;
    const va = easeOut(prog(u, 0.8, 1.5));
    audioPanel(ctx, px, py, pw, ph, 1 - Math.pow(p, 1.6), va);
    ctx.globalAlpha = out * va;
    label(ctx, p <= 0 ? 'GAUSSIAN NOISE' : p < 1 ? 'DENOISING' : 'GENERATED AUDIO (SHOWN AS A SPECTROGRAM)', px, py + ph + 34);
    label(ctx, `SAMPLING STEP ${steps} OF ${NSTEP}`, px + pw, py + ph + 34, { align: 'right', color: C.ink });
    stepBar(ctx, px, py + ph + 52, pw, 22, 0, p);
    label(ctx, 'NETWORK EVALUATIONS (NFEs)', 136, 640);
    txt(ctx, String(steps), 136, 760, { size: 124, weight: 600, ls: -3 });
    const la = easeOut(prog(u, 5.8, 6.4));
    label(ctx, 'LATENCY OF 50 STEPS ON AN NVIDIA A100', 136, 838, { alpha: la });
    txt(ctx, '3.95 s', 136, 886, { size: 34, weight: 600, alpha: la });
    txt(ctx, 'AudioLDM 2', 262, 886, { size: 28, color: C.mute, alpha: la });
    txt(ctx, '14.66 s', 136, 934, { size: 34, weight: 600, alpha: la });
    txt(ctx, 'Stable Audio Open', 278, 934, { size: 28, color: C.mute, alpha: la });
    ctx.restore();
  }

  // ---------- scene 2: the idea ----------
  const ID = { cx: 136, cy: 560, tw: 70, th: 34, g: 6, rg: 14, picks: [[0, 1], [0, 2], [2, 3], [2, 4], [0, 5]], px: 800, pw: 464, ph: 60, ox: 1340, ow: 444, oh: 250 };
  function sceneIdea(ctx, t) {
    if (t < T_IDEA || t > T_ACG) return;
    const u = t - T_IDEA, out = 1 - prog(u, 16.9, 17.4), skipN = GT.skip; // the step count of the Skip Gater scene
    caption(ctx, u, 0.3, 6.2, 'SoundWeaver does not start from pure noise. It keeps a cache of audios (recordings or earlier generations)\nand, for each prompt, composes segments of them into a prior: an approximation of the requested audio.');
    caption(ctx, u, 6.4, 11.4, 'The prior is noised to an intermediate level, and the diffusion model denoises from there.\nThe sampling steps before that level are skipped.');
    caption(ctx, u, 11.6, 17.1, 'The model is not retrained. It regenerates the audio from the noised prior,\nso the prior itself is not the output.');
    ctx.save();
    ctx.globalAlpha = out;
    const pa = easeOut(prog(u, 0.3, 0.9));
    label(ctx, 'PROMPT', 136, 420, { alpha: pa });
    txt(ctx, PROMPT, 136, 476, { font: SERIF, size: 50, alpha: pa });
    // cache: each row is a cached audio, each tile one of its segments
    label(ctx, 'CACHE OF AUDIOS, EACH CUT INTO SEGMENTS', ID.cx, ID.cy - 18, { alpha: easeOut(prog(u, 0.7, 1.3)) });
    const picked = (r, c) => ID.picks.findIndex(p => p[0] === r && p[1] === c);
    const tileX = c => ID.cx + c * (ID.tw + ID.g), tileY = r => ID.cy + r * (ID.th + ID.rg);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) {
      const a = easeOut(prog(u, 0.7 + r * 0.12 + c * 0.03, 1.2 + r * 0.12 + c * 0.03));
      const i = picked(r, c), hi = i < 0 ? 0 : ease(prog(u, 1.8 + i * 0.12, 2.3 + i * 0.12));
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.fillStyle = mix(C.low, C.purple, lerp(0.22, 1, hi)); rrect(ctx, tileX(c), tileY(r), ID.tw, ID.th, 6); ctx.fill();
      ctx.restore();
    }
    txt(ctx, '⋮', ID.cx + 3.5 * (ID.tw + ID.g) - 9, tileY(4) + 22, { size: 30, color: C.dim, alpha: easeOut(prog(u, 1.2, 1.8)) });
    // the picked segments form the prior
    const g = 6, bw = (ID.pw - 4 * g) / 5;
    label(ctx, 'PRIOR: SEGMENTS RELEVANT TO THE PROMPT', ID.px, ID.cy - 18, { alpha: easeOut(prog(u, 2.4, 3.0)) });
    ID.picks.forEach(([r, c], i) => {
      const f = ease(prog(u, 2.5 + i * 0.12, 3.4 + i * 0.12));
      if (f <= 0) return;
      ctx.save();
      ctx.globalAlpha *= clamp(f * 3);
      ctx.fillStyle = C.purple;
      rrect(ctx, lerp(tileX(c), ID.px + i * (bw + g), f), lerp(tileY(r), ID.cy, f), lerp(ID.tw, bw, f), lerp(ID.th, ID.ph, f), 8); ctx.fill();
      ctx.restore();
    });
    // noised prior
    const na = easeOut(prog(u, 6.5, 7.1)), ny = ID.cy + 150;
    arrow(ctx, ID.px + ID.pw / 2, ID.cy + ID.ph + 14, ID.px + ID.pw / 2, ny - 40, C.dim, na);
    label(ctx, 'NOISED TO AN INTERMEDIATE LEVEL', ID.px, ny - 18, { alpha: na });
    tiles(ctx, ID.px, ny, ID.pw, ID.ph, na, 0.68 * ease(prog(u, 6.9, 7.9)));
    // the model regenerates the audio from the noised prior
    const oa = easeOut(prog(u, 8.0, 8.6)), runP = prog(u, 10.0, 13.4);
    arrow(ctx, ID.px + ID.pw + 14, ny + ID.ph / 2, ID.ox - 12, ny + ID.ph / 2, C.dim, oa);
    ctx.save();
    ctx.globalAlpha *= oa;
    label(ctx, runP >= 1 ? 'GENERATED AUDIO' : runP > 0 ? 'DIFFUSION MODEL · DENOISING' : 'DIFFUSION MODEL', ID.ox, ID.cy - 18);
    regenPanel(ctx, ID.ox, ID.cy, ID.ow, ID.oh, 0.68, runP, null);
    ctx.restore();
    // the cost of the two ways of sampling
    const ba = easeOut(prog(u, 8.4, 9.0)), bx = 420, bw2 = 1180;
    ctx.save();
    ctx.globalAlpha *= ba;
    label(ctx, 'FROM PURE NOISE', 136, 898);
    ctx.save(); ctx.globalAlpha *= 0.4; stepBar(ctx, bx, 880, bw2, 22, 0, 1, C.mute); ctx.restore();
    label(ctx, `${NSTEP} NFEs`, 1784, 898, { align: 'right' });
    label(ctx, 'WARM START', 136, 954, { color: C.ink });
    stepBar(ctx, bx, 936, bw2, 22, skipN, runP);
    label(ctx, `${NSTEP - skipN} NFEs`, 1784, 954, { align: 'right', color: C.ink });
    ctx.restore();
    label(ctx, 'ILLUSTRATION  ·  THE NUMBER OF SKIPPED STEPS IS SELECTED FOR EACH REQUEST', 136, 1046, { size: 15, color: C.mute });
    ctx.restore();
  }

  // ---------- scene 3: Acoustic Composition Graph ----------
  const AD = (() => {
    const cache = K.makeCache(274), rho = K.relevance(cache, 45);
    const res = K.search(cache, rho, 0.25, 1, 5), single = K.bestSingle(cache, rho, 5);
    const sw = res.omega.findIndex(w => w !== 0); // the first transition to another audio
    const u = res.path[sw], up = cache.next[u], taken = res.path[sw + 1];
    const out = []; // transitions to other audios admitted after u
    res.inc.forEach((list, v) => list.forEach(([a, w]) => { if (a === u && w !== 0) out.push([v, w]); }));
    // an admitted switch that the path does not take, and its penalty. Among those with a penalty
    // below -3, the one whose label is clear of the other labels of the scene (Audio 3, segment 5).
    let rej = null;
    out.forEach(([v, w]) => { if (!res.path.includes(v) && w < -3 && (!rej || w > rej[1])) rej = [v, w]; });
    return { cache, rho, res, single, u, up, out, rej, sw };
  })();
  const G = { lab: 136, x0: 262, cw: 112, gx: 14, y0: 372, rh: 62, gy: 18, col: 1180, colW: 604 };
  G.w = 7 * G.cw + 6 * G.gx;
  const LETTER = 'ABCDE';
  const nodeX = s => G.x0 + s.pos * (G.cw + G.gx), nodeY = s => G.y0 + s.audio * (G.rh + G.gy);
  const PRIOR = { y: 912, h: 60, g: 6 };
  PRIOR.w = (G.w - 4 * PRIOR.g) / 5;
  const fmtW = w => 'ω = ' + (Math.abs(w) >= 10 ? w.toFixed(0) : w.toFixed(2)).replace('-', '−');

  // a transition from segment a to segment b of another audio; returns the point for its label
  function crossCurve(ctx, a, b, col, lw, alpha, dash) {
    const x1 = nodeX(a) + G.cw, y1 = nodeY(a) + G.rh / 2, x2 = nodeX(b), y2 = nodeY(b) + G.rh / 2;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.strokeStyle = col; ctx.lineWidth = lw;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    let mid;
    if (x2 > x1 + 8) {
      const k = Math.max(30, (x2 - x1) * 0.45);
      ctx.moveTo(x1, y1); ctx.bezierCurveTo(x1 + k, y1, x2 - k, y2, x2 - 8, y2); ctx.stroke();
      ctx.setLineDash([]);
      arrowHead(ctx, x2 - 1, y2, 0, col);
      mid = [(x1 + x2) / 2, (y1 + y2) / 2];
    } else {
      // the target lies at an earlier position: leave through the top or bottom edge
      const sg = y2 < y1 ? -1 : 1;
      const ax = nodeX(a) + G.cw * 0.62, ay = y1 + sg * G.rh / 2, bx = nodeX(b) + G.cw * 0.62, by = y2 - sg * G.rh / 2;
      const k = Math.max(G.gy * 0.9, Math.abs(by - ay) * 0.6);
      ctx.moveTo(ax, ay); ctx.bezierCurveTo(ax, ay + sg * k, bx, by - sg * k, bx, by - sg * 8); ctx.stroke();
      ctx.setLineDash([]);
      arrowHead(ctx, bx, by - sg, sg * Math.PI / 2, col);
      mid = [(ax + bx) / 2, (ay + by) / 2];
    }
    ctx.restore();
    return mid;
  }

  function sceneACG(ctx, t) {
    if (t < T_ACG || t > T_GATE) return;
    const u = t - T_ACG, out = 1 - prog(u, 50.4, 50.9);
    const { cache, rho, res, single } = AD, segs = cache.seg;
    // beats: relevance (a), why joins are constrained (b1), codec tokens (b2), the graph and the
    // continuation (c1), switches (c2), the penalty (d1), the path search (d2), the prior (d3)
    const B1 = 6.6, B2 = 11.0, C1 = 18.2, C2 = 24.4, D1 = 31.4, D2 = 37.8, D3 = 44.0;
    caption(ctx, u, 0.2, B1, 'A cached audio is rarely relevant to a prompt from start to end, so SoundWeaver cuts each cached audio into segments\nand scores every segment against the prompt. Brighter segments are more relevant.');
    caption(ctx, u, B1 + 0.2, B2, 'Segments of different audios cannot be joined arbitrarily:\nthe prior would contain acoustic discontinuities.');
    caption(ctx, u, B2 + 0.2, C1, 'A neural audio codec (EnCodec) encodes each frame of audio (about 13 ms) as a sequence of discrete tokens,\nordered from coarse to fine. Frames with the same first token are acoustically similar at the coarsest level.');
    caption(ctx, u, C1 + 0.2, C2, 'The segments are the nodes of the Acoustic Composition Graph, and a prior is a path through the graph.\nAfter a segment u, a path can continue to u⁺, the segment that follows u in the same audio.');
    caption(ctx, u, C2 + 0.2, D1, 'A path can also switch to a segment of another audio whose first frame has the same first token as the first frame of u⁺.\nSuch a segment begins like the natural continuation of u. These transitions are the edges of the graph.');
    caption(ctx, u, D1 + 0.2, D2, 'Each switch has a penalty ω ≤ 0. It is more negative the more the end of u differs\nfrom the audio that precedes the new segment in its source.');
    caption(ctx, u, D2 + 0.2, D3, 'Dynamic programming finds the path of n segments that maximizes a weighted sum of relevance and penalties.\nThe number of segments n is set by the requested duration.');
    caption(ctx, u, D3 + 0.2, 50.6, 'The segments of the path form the prior. Here it is more relevant to the prompt\nthan the best run of consecutive segments of any single cached audio.');

    const tokA = fadeIO(u, B2 + 0.8, B2 + 1.4, D2 - 0.3, D2 + 0.2);   // first-codebook tokens
    const focus = fadeIO(u, C1 + 0.5, C1 + 1.1, D2 - 0.3, D2 + 0.2);  // beats c and d1 dim the segments they do not use
    const upA = focus * easeOut(prog(u, C1 + 1.4, C1 + 1.9));
    const matchA = focus * easeOut(prog(u, C2 + 0.6, C2 + 1.2));
    const edgeA = focus * easeOut(prog(u, C2 + 1.6, C2 + 2.3));
    const penA = easeOut(prog(u, D1 + 0.6, D1 + 1.2));                 // beat d1 singles out two switches
    const want = segs[AD.up].tok[0];
    const targets = new Set(AD.out.map(e => e[0]));
    const stepP = i => easeOut(prog(u, D2 + 0.8 + i * 0.5, D2 + 1.3 + i * 0.5)); // path segment i appears
    const pathA = prog(u, D2 + 0.3, D2 + 0.9);
    const fly = i => ease(prog(u, D3 + 0.6 + i * 0.1, D3 + 1.3 + i * 0.1));
    const onPath = new Set(res.path);
    const taken = res.path[AD.sw + 1], rejId = AD.rej ? AD.rej[0] : -1;
    const cellCol = v => mix(C.low, C.purple, clamp((rho[v] - 0.08) / 0.64));

    ctx.save();
    ctx.globalAlpha = out;
    label(ctx, 'SEGMENTS OF EACH CACHED AUDIO, IN TIME ORDER  →', G.x0, G.y0 - 18, { alpha: easeOut(prog(u, 0.4, 1.0)) });
    for (let a = 0; a < cache.K; a++) label(ctx, `AUDIO ${a + 1}`, G.lab, G.y0 + a * (G.rh + G.gy) + G.rh / 2 + 6, { alpha: easeOut(prog(u, 0.4 + a * 0.1, 0.9 + a * 0.1)) });
    segs.forEach(s => {
      const a = easeOut(prog(u, 0.4 + s.audio * 0.1 + s.pos * 0.03, 1.0 + s.audio * 0.1 + s.pos * 0.03));
      if (a <= 0) return;
      const x = nodeX(s), y = nodeY(s), r = clamp((rho[s.id] - 0.08) / 0.64);
      const used = s.id === AD.u || s.id === AD.up || targets.has(s.id);
      const keep = s.id === rejId ? penA : 0; // the switch that the path does not take stays visible
      const dimmed = Math.max(used ? 0 : focus * 0.72, onPath.has(s.id) ? 0 : pathA * 0.5 * (1 - keep));
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.save();
      ctx.globalAlpha *= 1 - dimmed;
      ctx.fillStyle = cellCol(s.id); rrect(ctx, x, y, G.cw, G.rh, 8); ctx.fill();
      ctx.restore();
      // the text of a bright segment is dark; when the segment is dimmed it turns light so that it stays legible
      const dark = r > 0.6, lit = clamp(dimmed * 2.4), ta = 1 - dimmed * 0.55;
      const ink = dark ? mix(C.bg, C.ink, lit) : C.ink;
      txt(ctx, rho[s.id].toFixed(2), x + G.cw - 12, y + G.rh / 2 + 7, { size: 20, align: 'right', color: ink, weight: dark && lit < 0.5 ? 600 : 400, alpha: ta });
      const hit = targets.has(s.id) && matchA > 0.5, isUp = s.id === AD.up && upA > 0.5;
      if (tokA > 0) txt(ctx, String(s.tok[0]), x + 12, y + G.rh / 2 + 8, { font: MONO, size: 23, weight: 600, color: dark ? mix(C.bg, C.ink, lit) : hit ? C.orange : isUp ? C.ink : '#c9cfdb', alpha: tokA * ta });
      if (targets.has(s.id) && matchA > 0) { ctx.globalAlpha *= matchA * (1 - 0.6 * penA * (s.id === taken || s.id === rejId ? 0 : 1)); ctx.strokeStyle = C.orange; ctx.lineWidth = 2.5; rrect(ctx, x, y, G.cw, G.rh, 8); ctx.stroke(); }
      ctx.restore();
    });
    // u and u+
    if (focus > 0) {
      [[AD.u, 'u', focus], [AD.up, 'u⁺', upA]].forEach(([v, name, a]) => {
        const s = segs[v];
        ctx.save();
        ctx.globalAlpha *= a;
        ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; rrect(ctx, nodeX(s), nodeY(s), G.cw, G.rh, 8); ctx.stroke();
        ctx.fillStyle = C.ink; rrect(ctx, nodeX(s) + G.cw / 2 - 22, nodeY(s) - 15, 44, 26, 13); ctx.fill();
        txt(ctx, name, nodeX(s) + G.cw / 2, nodeY(s) + 5, { size: 20, weight: 600, color: C.bg, align: 'center' });
        ctx.restore();
      });
      const a = segs[AD.u], b = segs[AD.up];
      arrow(ctx, nodeX(a) + G.cw + 1, nodeY(a) + G.rh / 2, nodeX(b) - 1, nodeY(b) + G.rh / 2, C.ink, upA, 2.5);
    }
    if (edgeA > 0) targets.forEach(v => { if (v !== taken && v !== rejId) crossCurve(ctx, segs[AD.u], segs[v], C.orange, 1.5, edgeA * 0.5 * (1 - 0.6 * penA)); });
    // the two switches of beat d1: a small penalty and a large one
    const labels = [];
    const tw = Math.max(edgeA, 0) * (1 - pathA);
    if (tw > 0) {
      const m = crossCurve(ctx, segs[AD.u], segs[taken], C.orange, lerp(1.5, 3.5, penA), tw * lerp(0.5, 1, penA));
      if (penA > 0) labels.push([fmtW(res.omega[AD.sw]), m, C.orange, tw * penA]);
    }

    // the path found by the dynamic program
    res.path.forEach((v, i) => {
      const a = stepP(i), s = segs[v];
      if (a <= 0) return;
      if (i) {
        const p = segs[res.path[i - 1]];
        if (res.omega[i - 1] === 0) arrow(ctx, nodeX(p) + G.cw + 1, nodeY(p) + G.rh / 2, nodeX(s) - 1, nodeY(s) + G.rh / 2, C.ink, a, 3);
        else {
          crossCurve(ctx, p, s, C.bg, 8, a);
          labels.push([fmtW(res.omega[i - 1]), crossCurve(ctx, p, s, C.orange, 3.5, a), C.orange, a]);
        }
      }
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.strokeStyle = C.ink; ctx.lineWidth = 3; rrect(ctx, nodeX(s), nodeY(s), G.cw, G.rh, 8); ctx.stroke();
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(nodeX(s) + 22, nodeY(s) + G.rh / 2, 14, 0, Math.PI * 2); ctx.fill();
      txt(ctx, LETTER[i], nodeX(s) + 22, nodeY(s) + G.rh / 2 + 7, { font: MONO, size: 19, weight: 500, color: C.bg, align: 'center' });
      ctx.restore();
    });
    // an admitted switch with a large penalty; the path does not take it
    if (AD.rej && penA > 0) {
      const v = segs[rejId], gone = pathA; // orange while it is a candidate, grey and dashed once the path is found
      const m = crossCurve(ctx, segs[AD.u], v, C.orange, 3, penA * (1 - gone) * (edgeA > 0 ? 1 : 0));
      m[0] += 10; // clear of the switch that the path takes
      if (edgeA > 0 && penA < 1) crossCurve(ctx, segs[AD.u], v, C.orange, 1.5, edgeA * 0.5 * (1 - penA));
      if (gone > 0) {
        crossCurve(ctx, segs[AD.u], v, C.mute, 2, gone, [6, 5]);
        ctx.save();
        ctx.globalAlpha *= gone;
        ctx.strokeStyle = C.mute; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); rrect(ctx, nodeX(v), nodeY(v), G.cw, G.rh, 8); ctx.stroke();
        ctx.restore();
      }
      labels.push([fmtW(AD.rej[1]), m, gone > 0.5 ? C.mute : C.orange, penA]);
    }
    labels.forEach(([s, m, col, a]) => pill(ctx, s, m[0], m[1], col, a));
    // legend of the two kinds of switch, once the path is drawn
    const lg = easeOut(prog(u, D2 + 3.4, D2 + 4.0)), ly = 866;
    if (lg > 0) {
      ctx.save();
      ctx.globalAlpha *= lg;
      ctx.strokeStyle = C.orange; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(G.x0, ly - 6); ctx.lineTo(G.x0 + 44, ly - 6); ctx.stroke();
      label(ctx, 'SWITCH ON THE PATH, WITH ITS PENALTY', G.x0 + 58, ly, { size: 15 });
      ctx.strokeStyle = C.mute; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.moveTo(G.x0 + 470, ly - 6); ctx.lineTo(G.x0 + 514, ly - 6); ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, 'ADMITTED SWITCH, NOT TAKEN', G.x0 + 528, ly, { size: 15 });
      ctx.restore();
    }
    // the segments of the path form the prior
    const pa = easeOut(prog(u, D3 + 0.4, D3 + 0.9));
    label(ctx, 'COMPOSED PRIOR', G.x0, PRIOR.y - 14, { alpha: pa });
    res.path.forEach((v, i) => {
      const f = fly(i), s = segs[v];
      if (f <= 0) return;
      const x = lerp(nodeX(s), G.x0 + i * (PRIOR.w + PRIOR.g), f), y = lerp(nodeY(s), PRIOR.y, f);
      const w = lerp(G.cw, PRIOR.w, f), h = lerp(G.rh, PRIOR.h, f);
      ctx.save();
      ctx.globalAlpha *= clamp(f * 3);
      ctx.fillStyle = C.purple; rrect(ctx, x, y, w, h, 8); ctx.fill();
      const la = f >= 1 ? prog(u, D3 + 1.3 + i * 0.1, D3 + 1.6 + i * 0.1) : 0; // the source of the segment, once it has landed
      txt(ctx, LETTER[i], x + 14, lerp(y + h / 2 + 7, y + 24, la), { font: MONO, size: lerp(20, 16, la), weight: 500, color: C.bg });
      if (la > 0) txt(ctx, `Audio ${s.audio + 1} · seg. ${s.pos + 1}`, x + 14, y + 47, { size: 19, color: C.bg, weight: 500, alpha: la });
      if (i && res.omega[i - 1] !== 0 && f >= 1) { ctx.fillStyle = C.orange; ctx.fillRect(x - PRIOR.g + 1, y, 4, h); }
      ctx.restore();
    });

    // right column
    const cx = G.col, cw = G.colW, cr = cx + cw;
    const ra1 = span(u, 0.6, B1);
    if (ra1 > 0) {
      ctx.save();
      ctx.globalAlpha *= ra1;
      label(ctx, 'PROMPT', cx, 404);
      txt(ctx, PROMPT, cx, 456, { font: SERIF, size: 46 });
      label(ctx, 'ρ: PROMPT-ALIGNMENT SCORE OF A SEGMENT', cx, 540, { color: C.ink });
      const gr = ctx.createLinearGradient(cx, 0, cx + 360, 0);
      gr.addColorStop(0, C.low); gr.addColorStop(1, C.purple);
      ctx.fillStyle = gr; rrect(ctx, cx, 560, 360, 22, 6); ctx.fill();
      label(ctx, 'LOW', cx, 612);
      label(ctx, 'HIGH', cx + 360, 612, { align: 'right' });
      note(ctx, ['ρ is computed by a text–audio encoder (FLAM).'], cx, 680);
      ctx.restore();
    }
    const ra2 = span(u, B2 + 0.8, C1);
    if (ra2 > 0) {
      ctx.save();
      ctx.globalAlpha *= ra2;
      label(ctx, 'CODEC TOKENS', cx, 404, { color: C.ink });
      note(ctx, ['The digit in each segment is the first token', 'of the segment’s first frame.', '', 'Segments with the same digit begin', 'in a similar acoustic state.'], cx, 452);
      note(ctx, ['In the paper a segment is 150 frames (2 s).'], cx, 676, 0.8);
      ctx.restore();
    }
    const ra3 = span(u, C1 + 0.6, D1);
    if (ra3 > 0) {
      ctx.save();
      ctx.globalAlpha *= ra3;
      label(ctx, 'TRANSITIONS ADMITTED AFTER u', cx, 404, { color: C.ink });
      note(ctx, ['Continuation: the next segment u⁺.'], cx, 452);
      note(ctx, [`u⁺ begins with token ${want}.`], cx, 524, upA);
      ctx.save(); ctx.globalAlpha *= matchA;
      ctx.strokeStyle = C.orange; ctx.lineWidth = 2.5; rrect(ctx, cx, 574, 44, 30, 6); ctx.stroke();
      ctx.restore();
      note(ctx, [`Switch: a segment of another audio that`, `begins with token ${want}.`], cx + 62, 596, matchA);
      note(ctx, ['A switch can land at any position', 'of the other audio.'], cx, 700, edgeA);
      ctx.restore();
    }
    const ra3b = span(u, D1 + 0.6, D2);
    if (ra3b > 0) {
      ctx.save();
      ctx.globalAlpha *= ra3b;
      label(ctx, 'PENALTY OF A SWITCH', cx, 404, { color: C.ink });
      note(ctx, ['ω is minus the scaled squared distance between', 'the codec latents of two frames: the last frame', 'of u, and the last frame before the new segment', 'in its source audio.'], cx, 452);
      note(ctx, ['Near 0: u ends like the audio that the new', 'segment followed in its source.', 'Very negative: a boundary artifact is likely.'], cx, 632, penA);
      ctx.restore();
    }
    const ra4 = easeOut(prog(u, D2 + 0.4, D2 + 1.0));
    if (ra4 > 0) {
      ctx.save();
      ctx.globalAlpha *= ra4;
      label(ctx, 'PATH OBJECTIVE  ·  ρ: RELEVANCE, ω: SWITCH PENALTY', cx, 404, { color: C.ink });
      eq(ctx, IMG.eq.objective, cx + cw / 2, 540, cw, 0.4, 1);
      note(ctx, ['α weighs the penalties against relevance.'], cx, 676, 0.8);
      const ma = easeOut(prog(u, D3 + 1.6, D3 + 2.2));
      ctx.globalAlpha *= ma;
      const sv = single.sumRho / single.len, av = res.sumRho / res.path.length;
      label(ctx, 'MEAN PROMPT ALIGNMENT OF THE PRIOR', cx, 756, { color: C.ink });
      label(ctx, 'BEST 5 CONSECUTIVE SEGMENTS OF ONE AUDIO', cx, 808);
      label(ctx, sv.toFixed(3), cr, 808, { align: 'right', color: C.ink, ls: 1 });
      meter(ctx, cx, 822, cw, sv / 0.72, C.mute);
      label(ctx, 'COMPOSED PATH', cx, 876);
      label(ctx, av.toFixed(3), cr, 876, { align: 'right', color: C.ink, ls: 1 });
      meter(ctx, cx, 890, cw, av / 0.72, C.purple);
      ctx.restore();
    }
    label(ctx, 'SYNTHETIC EXAMPLE  ·  6 AUDIOS OF 7 SEGMENTS  ·  VALUES ARE NOT FROM REAL AUDIO  ·  THE FIRST SEGMENT OF AN AUDIO IS NOT A SWITCH TARGET', 136, 1046, { size: 15, color: C.mute });
    ctx.restore();
  }

  // ---------- scene 4: Skip Gater ----------
  const GT = (() => {
    const N = 8, lo = -3.4, hi = 1.0, pick = 5;
    const est = [0.22, 0.34, 0.47, 0.58, 0.69, 0.80, 0.61, 0.33]; // illustrative reward estimates
    const upd = [0.20, 0.33, 0.49, 0.61, 0.70, 0.84, 0.57, 0.30]; // and the estimates after an update
    const arms = est.map((r, k) => { const l = lo + (k / (N - 1)) * (hi - lo); return { l, r, r2: upd[k], skip: K.shallowest(SCHED, Math.pow(10, l)) }; });
    return { arms, pick, lo, hi, skip: arms[pick].skip };
  })();
  function sceneGater(ctx, t) {
    if (t < T_GATE || t > T_RES) return;
    // beats: the trade-off (a1, a1b), context and arms (a2), the reward (a3), the choice (a4),
    // denoising from the chosen step (b), learning (c)
    const u = t - T_GATE, out = 1 - prog(u, 38.0, 38.5), A1b = 5.8, A2 = 10.4, A3 = 16.2, A4 = 21.8, B = 27.4, Cc = 32.4;
    caption(ctx, u, 0.2, A1b, 'How many steps to skip is a trade-off. Starting from a less noised prior skips more steps,\nbut the model can then revise less of the prior.');
    caption(ctx, u, A1b + 0.2, A2, 'The right level depends on how close the prior is to the requested audio,\nwhich differs from request to request.');
    caption(ctx, u, A2 + 0.2, A3, 'The Skip Gater selects the level for each request. It is a contextual bandit: it observes features of the request,\nthe context, and chooses one of a fixed set of candidate warm-start steps, the arms.');
    caption(ctx, u, A3 + 0.2, A4, 'The reward of an arm combines the serving benefit of skipping, such as fewer latency-SLO violations,\nwith the quality of the output. The weight β sets the trade-off between the two.');
    caption(ctx, u, A4 + 0.2, B, 'The gater estimates the reward of every arm in the current context and, for a user-facing request,\nchooses the arm with the highest posterior-mean estimate. Thompson sampling is used for exploration.');
    caption(ctx, u, B + 0.2, Cc, 'The diffusion model then denoises the noised prior from the chosen step\nand runs only the remaining steps.');
    caption(ctx, u, Cc + 0.2, 38.2, 'The gater updates its estimates asynchronously from logged outcomes,\nso learning adds no latency to generation.');
    const letters = LETTER.split('');
    ctx.save();
    ctx.globalAlpha = out;

    // beat a1: the trade-off, shown by moving the warm-start step
    const a1 = span(u, 0.5, A2);
    if (a1 > 0) {
      const sw = u < 5 ? lerp(8, 40, ease(prog(u, 1.6, 4.0))) : lerp(40, 24, ease(prog(u, 6.4, 8.2)));
      const skip = Math.round(sw), few = 1 - prog(sw, 14, 34);
      const bx = 260, bw = 1400, px = 660, pw = 600;
      ctx.save();
      ctx.globalAlpha *= a1;
      label(ctx, 'COMPOSED PRIOR, NOISED TO THE WARM-START LEVEL', px + pw / 2, 404, { align: 'center' });
      tiles(ctx, px, 424, pw, 64, 1, lerp(0.88, 0.22, sw / NSTEP * 1.15), letters);
      label(ctx, `${skip} STEPS SKIPPED`, bx, 596, { color: C.ink });
      label(ctx, `${NSTEP - skip} STEPS RUN`, bx + bw, 596, { align: 'right', color: C.ink });
      stepBar(ctx, bx, 614, bw, 28, skip, 1);
      const cg = 4, cw = (bw - (NSTEP - 1) * cg) / NSTEP, mx = bx + skip * (cw + cg) - cg / 2;
      ctx.strokeStyle = C.green; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(mx, 500); ctx.lineTo(mx, 660); ctx.stroke();
      label(ctx, 'WARM START', mx, 690, { align: 'center', color: C.green });
      ctx.save();
      ctx.globalAlpha *= lerp(0.35, 1, few);
      label(ctx, 'MORE NOISE ON THE PRIOR', bx, 790, { color: C.ink });
      note(ctx, ['Few steps are skipped.', 'The model can revise more of the prior.'], bx, 834);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha *= lerp(0.35, 1, 1 - few);
      label(ctx, 'LESS NOISE ON THE PRIOR', bx + bw, 790, { align: 'right', color: C.ink });
      ['Many steps are skipped.', 'The model can revise less of the prior.'].forEach((ln, i) => txt(ctx, ln, bx + bw, 834 + i * 36, { size: 25, color: C.mute, align: 'right' }));
      ctx.restore();
      ctx.restore();
    }

    // beats a2 to c: the gater
    const v = u - A2, ga = prog(u, A2 + 0.1, A2 + 0.5);
    if (ga > 0) {
      ctx.save();
      ctx.globalAlpha *= ga;
      const c1 = easeOut(prog(v, 0.3, 0.9));
      label(ctx, 'COMPOSED PRIOR', 136, 404, { alpha: c1 });
      tiles(ctx, 136, 420, 440, 52, c1, 0, letters);
      label(ctx, 'CONTEXT OF THE REQUEST', 136, 536, { alpha: c1 });
      ['PROMPT EMBEDDING', 'PRIOR EMBEDDING', 'DENOISING BUDGET (SAMPLING STEPS)', 'SERVING STATE (E.G. LOAD)'].forEach((s2, i) => {
        const a = easeOut(prog(v, 0.6 + i * 0.2, 1.1 + i * 0.2)), x = 136, y = 554 + i * 58;
        ctx.save();
        ctx.globalAlpha *= a;
        ctx.fillStyle = C.panel; rrect(ctx, x, y, 440, 46, 8); ctx.fill();
        ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; ctx.stroke();
        label(ctx, s2, x + 18, y + 29, { color: C.ink });
        ctx.restore();
      });
      // arms: candidates first, then their estimated rewards, then the choice
      const ax0 = 720, ax1 = 1160, base = 760, top = 470;
      const aa = easeOut(prog(v, 1.8, 2.4));
      arrow(ctx, 590, 600, 652, 600, C.dim, aa);
      ctx.save();
      ctx.globalAlpha *= aa;
      label(ctx, 'ARMS: CANDIDATE WARM-START STEPS', ax0 - 44, 404);
      label(ctx, 'ESTIMATED REWARD OF EACH ARM IN THIS CONTEXT', ax0 - 44, 432, { size: 15, alpha: easeOut(prog(u, A4 + 0.4, A4 + 1.0)) });
      ctx.strokeStyle = C.line; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ax0 - 44, base); ctx.lineTo(ax1 + 44, base); ctx.stroke();
      label(ctx, 'FEW STEPS SKIPPED', ax0 - 44, base + 34);
      label(ctx, 'MANY STEPS SKIPPED', ax1 + 44, base + 34, { align: 'right' });
      ctx.restore();
      const sel = easeOut(prog(u, A4 + 2.6, A4 + 3.2)), learn = ease(prog(u, Cc + 1.2, Cc + 2.6));
      GT.arms.forEach((arm, k) => {
        const a = easeOut(prog(v, 2.2 + k * 0.12, 2.8 + k * 0.12));
        if (a <= 0) return;
        const grow = easeOut(prog(u, A4 + 0.6 + k * 0.12, A4 + 1.4 + k * 0.12));
        const x = lerp(ax0, ax1, (arm.l - GT.lo) / (GT.hi - GT.lo)), y = base - grow * lerp(arm.r, arm.r2, learn) * (base - top);
        const me = k === GT.pick, col = me ? mix(C.mute, C.green, sel) : C.mute;
        ctx.save();
        ctx.globalAlpha *= a * (me ? 1 : lerp(1, 0.45, sel * (1 - learn)));
        ctx.strokeStyle = col; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        if (me && sel > 0) label(ctx, 'CHOSEN', x, y - 24, { align: 'center', color: C.green, alpha: sel });
      });
      label(ctx, 'ESTIMATES UPDATED FROM LOGGED OUTCOMES', ax0 - 44, base + 66, { size: 15, color: C.ink, alpha: easeOut(prog(u, Cc + 1.0, Cc + 1.6)) });
      // reward
      const ox = 1300, ow = 484;
      const ra = easeOut(prog(u, A3 + 0.4, A3 + 1.0));
      ctx.save();
      ctx.globalAlpha *= ra;
      label(ctx, 'REWARD OF ARM k IN CONTEXT x', ox, 404, { color: C.ink });
      eq(ctx, IMG.eq.reward, ox + ow / 2, 500, ow, 0.5, 1);
      ctx.restore();
      // steps
      const sa = easeOut(prog(u, A4 + 3.2, A4 + 3.8)), runP = prog(u, B + 1.4, B + 3.8);
      ctx.save();
      ctx.globalAlpha *= sa;
      label(ctx, `WARM START AT STEP ${GT.skip + 1}  ·  ${GT.skip} OF ${NSTEP} STEPS SKIPPED`, 136, 874);
      label(ctx, `${NSTEP - GT.skip} STEPS RUN`, 1204, 874, { align: 'right', color: C.ink });
      stepBar(ctx, 136, 892, 1068, 24, GT.skip, runP);
      ctx.restore();
      // output
      const oa = easeOut(prog(u, B + 0.2, B + 0.8));
      const oy = 656, oh = 260;
      const nz = 0.7 * ease(prog(u, B + 0.2, B + 1.0));
      ctx.save();
      ctx.globalAlpha *= oa;
      label(ctx, runP >= 0.9 ? 'GENERATED AUDIO' : runP > 0 ? 'DENOISING FROM THE CHOSEN STEP' : 'PRIOR, NOISED TO THE CHOSEN STEP', ox, oy - 16);
      regenPanel(ctx, ox, oy, ow, oh, nz, runP, letters);
      ctx.restore();
      ctx.restore();
    }
    label(ctx, 'ILLUSTRATIVE REWARD ESTIMATES AND NOISE SCHEDULE', 136, 1046, { size: 15, color: C.mute });
    ctx.restore();
  }

  // ---------- scene 5: results ----------
  function sceneResults(ctx, t) {
    if (t < T_RES) return;
    const u = t - T_RES;
    txt(ctx, 'Results', W / 2, 322, { font: SERIF, size: 64, align: 'center', alpha: easeOut(prog(u, 0.1, 0.6)) });
    const tiles3 = [
      ['1.48–3.74×', 'lower latency than sampling from noise', ['for example 14.66 s → 3.92 s', 'on Stable Audio Open']],
      ['35.0 → 27.5', 'Fréchet distance (FD), lower is better', ['sampling from noise → SoundWeaver', 'Stable Audio Open, cache of real audio']],
      ['~0.1 s', 'overhead per request', ['composing the prior', 'and selecting the warm-start step']],
    ];
    const tw = 560, g = 34, x0 = (W - (3 * tw + 2 * g)) / 2, y0 = 410;
    tiles3.forEach(([big, l1, l2], i) => {
      const a = easeOut(prog(u, 0.4 + i * 0.45, 1.0 + i * 0.45));
      if (a <= 0) return;
      const x = x0 + i * (tw + g) + tw / 2, y = y0 + (1 - a) * 30;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = C.purple;
      rrect(ctx, x - 28, y, 56, 6, 3); ctx.fill();
      ctx.restore();
      txt(ctx, big, x, y + 124, { size: 92, weight: 600, alpha: a, ls: -2, align: 'center' });
      txt(ctx, l1, x, y + 192, { size: 30, color: C.ink, alpha: a, align: 'center' });
      l2.forEach((ln, j) => txt(ctx, ln, x, y + 236 + j * 36, { size: 25, color: C.mute, alpha: a, align: 'center' }));
    });
    const fa = easeOut(prog(u, 2.2, 2.8));
    txt(ctx, 'FD measures how far the distribution of generated audio is from that of reference audio.', W / 2, 800, { size: 26, color: C.mute, align: 'center', alpha: fa });
    txt(ctx, 'Evaluated on two diffusion backbones (AudioLDM 2 and Stable Audio Open) with 50 sampling steps and a 1K-clip cache.', W / 2, 846, { size: 26, color: C.mute, align: 'center', alpha: fa });
  }

  function chrome(ctx, t) {
    const ta = fadeIO(t, 0.2, 1.1, 3.0, 3.5);
    if (ta > 0) {
      const lift = (1 - easeOut(prog(t, 0.2, 1.4))) * 30;
      txt(ctx, 'SoundWeaver', W / 2, 560 + lift, { font: SERIF, size: 190, align: 'center', alpha: ta });
      txt(ctx, 'Faster text-to-audio diffusion by warm-starting from cached audio', W / 2, 650 + lift, { size: 36, color: C.mute, align: 'center', alpha: ta * easeOut(prog(t, 0.6, 1.4)) });
    }
    const wa = prog(t, 3.4, 4.0);
    if (wa > 0) {
      txt(ctx, 'SoundWeaver', 96, 108, { font: SERIF, size: 52, alpha: wa });
      for (const [a, b, s] of CHAPTERS) {
        const ca = (b >= DURATION ? prog(t, a, a + 0.4) : fadeIO(t, a, a + 0.4, b - 0.3, b)) * wa;
        if (ca > 0) txt(ctx, s, 98, 146, { font: MONO, size: 18, color: C.mute, ls: 3, weight: 500, alpha: ca });
      }
    }
  }

  function draw(ctx, t) {
    ctx.save();
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    chrome(ctx, t);
    sceneDiffusion(ctx, t);
    sceneIdea(ctx, t);
    sceneACG(ctx, t);
    sceneGater(ctx, t);
    sceneResults(ctx, t);
    ctx.restore();
  }

  global.SWHero = { W, H, DURATION, CHAPTERS, load, draw, POSTER: T_ACG + 49.6 };
})(window);
