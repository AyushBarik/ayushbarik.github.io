/* Lembas project page: allocation playground (Algorithm 1) and multi-turn reuse demo. */
(() => {
  'use strict';
  const { $, $$, S, svgIn, text, css, showTip, hideTip, redraws, mulberry32, seg, reduceMotion } = window.LB;

  const TAU_F = 38, TAU_T = 13.6;
  const v = (b, tau) => b / (b + tau);

  /* ---------- solver: iterative water-filling (Algorithm 1 in the paper) ---------- */
  // items: [{mod: 0 frame | 1 subtitle, r, tau, bmax}], Smat: similarity (same modality only, beta-scaled for subtitles)
  function prep(items, beta) {
    const sum = [0, 0];
    items.forEach(it => (sum[it.mod] += it.r));
    return items.map(it => (sum[it.mod] > 0 ? it.r / sum[it.mod] : 0) * (it.mod ? beta : 1));
  }

  function solve(items, Sbase, B, eta, beta, L) {
    const n = items.length;
    const rbar = prep(items, beta);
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
      for (let i = 0; i < n; i++) zbar[i] = (1 - g) * zbar[i] + g * v(bstar[i], items[i].tau);
      b = zbar.map((z, i) => (items[i].tau * z) / (1 - z));
      trace.push({ rt, lam: hi, lam0, b: b.slice() });
    }
    return { b: b.map(Math.floor), trace, rbar };
  }

  function objective(items, Sbase, b, eta, beta) {
    const rbar = prep(items, beta);
    const z = b.map((x, i) => v(x, items[i].tau));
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

  /* ---------- toy video ---------- */
  const NF = 36, NS = 18, DIM = 12, BMAX_F = 256, BMAX_T = 40;

  function makeVideo(seed) {
    const rnd = mulberry32(seed);
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const unit = a => { const n = Math.hypot(...a) || 1; return a.map(x => x / n); };
    const vec = () => Array.from({ length: DIM }, gauss);
    // scenes: consecutive frames that look alike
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
    const Sbase = items.map(a => items.map(c => (a.mod === c.mod ? Math.max(0, a.emb.reduce((t, x, d) => t + x * c.emb[d], 0)) : 0)));
    return { items, Sbase };
  }

  // Top-K: most relevant frames at full tokens, plus their aligned subtitles, while they fit
  function topK(items, B) {
    const b = new Array(items.length).fill(0);
    let used = 0;
    const frames = items.map((it, i) => i).filter(i => !items[i].mod).sort((a, c) => items[c].r - items[a].r);
    for (const i of frames) {
      const si = NF + Math.floor(items[i].slot / 2);
      const cost = BMAX_F + (b[si] ? 0 : BMAX_T);
      if (used + cost > B) continue;
      b[i] = BMAX_F; b[si] = BMAX_T; used += cost;
    }
    return b;
  }
  function uniform(items, B) {
    for (let K = NF; K >= 1; K--) {
      const b = new Array(items.length).fill(0);
      let used = 0;
      for (let k = 0; k < K; k++) {
        const i = Math.min(NF - 1, Math.floor(((k + 0.5) * NF) / K));
        const si = NF + Math.floor(i / 2);
        used += BMAX_F + (b[si] ? 0 : BMAX_T);
        b[i] = BMAX_F; b[si] = BMAX_T;
      }
      if (used <= B) return b;
    }
    return new Array(items.length).fill(0);
  }

  window.LBPlay = { solve, objective, makeVideo, topK, uniform };

  /* ---------- playground ---------- */
  const box = $('#play-chart');
  if (box) {
    const st = { seed: 3, method: 'lembas', B: 1400, eta: 0.006, beta: 0.5 };
    let vid = makeVideo(st.seed);
    let view = null; // what is on screen: {rt (display units), b, lam, showLine}
    let anim = null;
    const ui = {};

    const fmtInt = n => Math.round(n).toLocaleString('en-US');
    const out = (id, s) => { $(id).textContent = s; };

    function compute(method) {
      const { items, Sbase } = vid;
      if (method === 'topk') return { b: topK(items, st.B) };
      if (method === 'uniform') return { b: uniform(items, st.B) };
      return solve(items, Sbase, st.B, st.eta, st.beta, method === 'wf' ? 1 : 20);
    }

    // relevance after discount, converted back to the bar scale of each lane
    function toDisplay(rt) {
      const { items } = vid;
      const sum = [0, 0];
      items.forEach(it => (sum[it.mod] += it.r));
      return rt.map((r, i) => {
        const w = items[i].mod ? st.beta : 1;
        return w > 0 ? Math.max(0, (r / w) * sum[items[i].mod]) : 0;
      });
    }
    function lineDisplay(lam) {
      const { items } = vid;
      const sum = [0, 0];
      items.forEach(it => (sum[it.mod] += it.r));
      return [lam * TAU_F * sum[0], st.beta > 0 ? (lam * TAU_T * sum[1]) / st.beta : Infinity];
    }

    function layout() {
      const W = box.clientWidth;
      const H = 380;
      const svg = svgIn(box, W, H);
      const sw = W / NF;
      const L = {
        rel: [{ y: 22, h: 78 }, { y: 120, h: 44 }],
        tok: [{ y: 214, h: 96 }, { y: 330, h: 44 }],
      };
      text(svg, 0, 10, 'Relevance  ·  drag to edit', 'lane');
      text(svg, 0, 196, 'Tokens allocated', 'lane');
      const laneName = ['frames', 'subtitles'];
      const g = { relOut: [], relFill: [], tok: [] };
      [0, 1].forEach(mod => {
        [L.rel[mod], L.tok[mod]].forEach(ln => {
          S('line', { x1: 0, x2: W, y1: ln.y + ln.h + 0.5, y2: ln.y + ln.h + 0.5, stroke: css('--axis') }, svg);
        });
        text(svg, W, L.rel[mod].y - 4, laneName[mod], 'lane', { 'text-anchor': 'end' });
        text(svg, W, L.tok[mod].y - 4, `${laneName[mod]} · max ${mod ? BMAX_T : BMAX_F}`, 'lane', { 'text-anchor': 'end' });
      });
      vid.items.forEach((it, i) => {
        const x = it.slot * sw + 1, w = it.span * sw - 2;
        const col = css(it.mod ? '--text' : '--frame');
        g.relFill[i] = S('rect', { x, width: Math.max(1, w), y: 0, height: 0, fill: col, opacity: 0.8, rx: 2 }, svg);
        g.relOut[i] = S('rect', { x: x + 0.5, width: Math.max(1, w - 1), y: 0, height: 0, fill: 'none', stroke: col, 'stroke-width': 1, opacity: 0.55, rx: 2 }, svg);
        g.tok[i] = S('rect', { x, width: Math.max(1, w), y: 0, height: 0, fill: col, rx: 2 }, svg);
      });
      g.lines = [0, 1].map(mod => {
        const gg = S('g', {}, svg);
        const ln = S('line', { x1: 0, x2: W, stroke: css('--ink'), 'stroke-width': 1.5 }, gg);
        const lb = text(gg, 4, 0, 'λτ', 'ax', { fill: css('--ink') });
        return { gg, ln, lb };
      });
      g.iter = text(svg, 132, 196, '', 'lane', { fill: css('--frame') });

      // interaction: hover columns, drag to paint relevance
      const hit = S('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' }, svg);
      const itemAt = (px, py) => {
        const slot = Math.max(0, Math.min(NF - 1, Math.floor(px / sw)));
        if (py >= L.rel[1].y - 8 && py < 190) return NF + Math.floor(slot / 2);
        if (py >= L.tok[1].y - 8) return NF + Math.floor(slot / 2);
        return slot;
      };
      let painting = false;
      const local = ev => { const r = svg.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
      const paint = ev => {
        const [px, py] = local(ev);
        const mod = py >= L.rel[1].y - 8 ? 1 : 0;
        const ln = L.rel[mod];
        const slot = Math.max(0, Math.min(NF - 1, Math.floor(px / sw)));
        const i = mod ? NF + Math.floor(slot / 2) : slot;
        vid.items[i].r = Math.max(0.02, Math.min(1, (ln.y + ln.h - py) / ln.h));
        update(false);
      };
      hit.addEventListener('pointerdown', ev => {
        const [, py] = local(ev);
        if (py > 190) return;
        painting = true; hit.setPointerCapture(ev.pointerId); hideTip(); paint(ev);
      });
      hit.addEventListener('pointermove', ev => {
        if (painting) return paint(ev);
        const [px, py] = local(ev);
        const i = itemAt(px, py);
        const it = vid.items[i];
        const b = view ? view.b[i] : 0;
        const name = it.mod ? `Subtitle ${i - NF + 1}` : `Frame ${i + 1}`;
        const disc = view && view.rt ? `<br><span class="k">after redundancy discount</span> ${view.rt[i].toFixed(2)}` : '';
        showTip(`<b>${name}</b> <span class="k">· scene ${it.scene + 1}</span><br><span class="k">relevance</span> ${it.r.toFixed(2)}${disc}<br><span class="k">tokens</span> ${Math.round(b)} / ${it.bmax}`, ev);
      });
      hit.addEventListener('pointerup', () => { if (painting) { painting = false; update(true); } });
      hit.addEventListener('pointerleave', hideTip);
      ui.g = g; ui.L = L;
    }

    function paintView(vw, iterLabel) {
      const { g, L } = ui;
      vid.items.forEach((it, i) => {
        const rl = L.rel[it.mod], tl = L.tok[it.mod];
        const ro = Math.min(1, it.r) * rl.h;
        g.relOut[i].setAttribute('y', rl.y + rl.h - ro); g.relOut[i].setAttribute('height', ro);
        const rf = Math.min(1, vw.rt ? vw.rt[i] : it.r) * rl.h;
        g.relFill[i].setAttribute('y', rl.y + rl.h - rf); g.relFill[i].setAttribute('height', Math.max(0, rf));
        const th = Math.min(1, vw.b[i] / it.bmax) * tl.h;
        g.tok[i].setAttribute('y', tl.y + tl.h - th); g.tok[i].setAttribute('height', Math.max(0, th));
      });
      [0, 1].forEach(mod => {
        const ln = g.lines[mod];
        if (!vw.lines || !isFinite(vw.lines[mod])) { ln.gg.style.display = 'none'; return; }
        ln.gg.style.display = '';
        const rl = L.rel[mod];
        const y = rl.y + rl.h - Math.min(1.08, vw.lines[mod]) * rl.h;
        ln.ln.setAttribute('y1', y); ln.ln.setAttribute('y2', y);
        ln.lb.setAttribute('y', y - 4);
      });
      g.iter.textContent = iterLabel || '';
    }

    function stats(b) {
      const { items, Sbase } = vid;
      const used = b.reduce((a, c) => a + c, 0);
      const fr = b.slice(0, NF).filter(x => x > 0).length, su = b.slice(NF).filter(x => x > 0).length;
      $('#play-stats').innerHTML =
        `<dt>Tokens used</dt><dd>${fmtInt(used)} / ${fmtInt(st.B)}</dd>` +
        `<dt>Frames with tokens</dt><dd>${fr} of ${NF}</dd>` +
        `<dt>Subtitles with tokens</dt><dd>${su} of ${NS}</dd>` +
        `<dt>Objective J</dt><dd>${objective(items, Sbase, b, st.eta, st.beta).toFixed(3)}</dd>`;
      const names = { topk: 'Top-K', uniform: 'Uniform', wf: 'Water-filling', lembas: 'Lembas' };
      const Js = Object.keys(names).map(k => [k, objective(items, Sbase, compute(k).b, st.eta, st.beta)]);
      const max = Math.max(...Js.map(x => x[1]), 1e-9);
      $('#play-compare').innerHTML = Js.map(([k, J]) =>
        `<div class="lb-cmp-row${k === st.method ? ' me' : ''}"><span>${names[k]}</span><span class="track"><b style="width:${Math.max(0, (J / max) * 100)}%"></b></span><span>${J.toFixed(3)}</span></div>`).join('');
    }

    function update(animate) {
      if (anim) cancelAnimationFrame(anim);
      const res = compute(st.method);
      const final = res.trace
        ? { rt: toDisplay(res.trace[res.trace.length - 1].rt), b: res.b, lines: lineDisplay(res.trace[res.trace.length - 1].lam) }
        : { rt: null, b: res.b, lines: null };
      stats(res.b);
      if (!animate || reduceMotion) {
        view = final;
        paintView(final, res.trace && res.trace.length > 1 ? `iteration ${res.trace.length} / ${res.trace.length}` : '');
        return;
      }
      const from = view || { b: new Array(vid.items.length).fill(0), rt: null };
      const t0 = performance.now();
      if (!res.trace) {
        const step = now => {
          const p = Math.min(1, (now - t0) / 450), e = 1 - Math.pow(1 - p, 3);
          const vw = { rt: null, lines: null, b: final.b.map((x, i) => from.b[i] + (x - from.b[i]) * e) };
          paintView(vw); view = vw;
          if (p < 1) anim = requestAnimationFrame(step); else view = final;
        };
        anim = requestAnimationFrame(step);
        return;
      }
      // pour: lower the water level from the top to the first iteration's level
      const tr = res.trace, POUR = 900, ITER = 80;
      const first = tr[0];
      const items = vid.items;
      const step = now => {
        const el = now - t0;
        let vw, label;
        if (el < POUR) {
          const p = el / POUR, e = 1 - Math.pow(1 - p, 2);
          const lam = Math.exp(Math.log(first.lam0) + (Math.log(first.lam) - Math.log(first.lam0)) * e);
          const b = first.rt.map((r, i) => Math.min(items[i].bmax, Math.max(0, Math.sqrt(Math.max(0, r) * items[i].tau / lam) - items[i].tau)));
          vw = { rt: toDisplay(first.rt), b, lines: lineDisplay(lam) };
          label = 'pouring: lowering λ';
        } else {
          const k = Math.min(tr.length - 1, Math.floor((el - POUR) / ITER));
          vw = { rt: toDisplay(tr[k].rt), b: tr[k].b, lines: lineDisplay(tr[k].lam) };
          label = tr.length > 1 ? `iteration ${k + 1} / ${tr.length}` : '';
          if (k === tr.length - 1) { view = final; paintView(final, label); return; }
        }
        view = vw; paintView(vw, label);
        anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    }

    function syncOutputs() {
      out('#play-B-out', fmtInt(st.B));
      out('#play-eta-out', st.eta.toFixed(3));
      out('#play-beta-out', st.beta.toFixed(2));
    }

    st.method = seg($('#play-method'), 'm', m => { st.method = m; update(true); }) || 'lembas';
    [['#play-B', 'B'], ['#play-eta', 'eta'], ['#play-beta', 'beta']].forEach(([id, k]) => {
      const el = $(id);
      st[k] = +el.value;
      el.addEventListener('input', () => { st[k] = +el.value; syncOutputs(); update(false); });
      el.addEventListener('change', () => update(true));
    });
    $('#play-replay').addEventListener('click', () => { view = null; update(true); });
    $('#play-new').addEventListener('click', () => { st.seed += 1; vid = makeVideo(st.seed); view = null; layout(); update(true); });
    syncOutputs();
    layout();
    update(false);
    redraws.push(() => { layout(); update(false); });

    // play the pour once, when the playground first scrolls into view
    if ('IntersectionObserver' in window && !reduceMotion) {
      const io = new IntersectionObserver(es => {
        if (es.some(e => e.isIntersecting)) { io.disconnect(); view = null; update(true); }
      }, { threshold: 0.4 });
      io.observe(box);
    }
  }

  /* ---------- multi-turn ---------- */
  const mtBox = $('#mt-chart');
  if (mtBox) {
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
    const Sb = emb.map(a => emb.map(c => Math.max(0, a.reduce((t, x, d) => t + x * c[d], 0))));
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
    let turn = 0, playing = null;

    const chat = $('#mt-chat');
    chat.innerHTML = TURNS.map((T, i) => `<li data-t="${i}"><b>Turn ${i + 1}</b>${T.q}</li>`).join('');
    const turnsSeg = $('#mt-turns');
    turnsSeg.innerHTML = TURNS.map((_, i) => `<button type="button" data-t="${i}" aria-pressed="${i === 0}">Turn ${i + 1}</button>`).join('');

    function drawMT() {
      const W = mtBox.clientWidth, H = 200;
      const m = { t: 10, b: 24, l: 34 };
      const ih = H - m.t - m.b, sw = (W - m.l) / N;
      const y = tok => m.t + ih - (tok / BM) * ih;
      const svg = svgIn(mtBox, W, H);
      svg.setAttribute('aria-label', `Tokens per frame at turn ${turn + 1}`);
      [0, 128, 256].forEach(tk => {
        S('line', { x1: m.l, x2: W, y1: y(tk), y2: y(tk), stroke: css(tk ? '--line' : '--axis') }, svg);
        text(svg, m.l - 6, y(tk) + 4, String(tk), 'ax', { 'text-anchor': 'end' });
      });
      text(svg, m.l, H - 6, 'frames over time →', 'ax');
      const b = allocs[turn], prev = cache[turn];
      for (let i = 0; i < N; i++) {
        const x = m.l + i * sw + 1, w = Math.max(1, sw - 2);
        const reused = Math.min(b[i], prev[i]), fresh = Math.max(0, b[i] - prev[i]);
        if (prev[i] > b[i]) S('rect', { x: x + 0.75, y: y(prev[i]), width: Math.max(1, w - 1.5), height: y(b[i]) - y(prev[i]), fill: 'none', stroke: css('--axis'), 'stroke-width': 1.5, rx: 2 }, svg);
        if (reused > 0) S('rect', { x, y: y(reused), width: w, height: y(0) - y(reused), fill: css('--frame-2'), rx: 2 }, svg);
        if (fresh > 0) S('rect', { x, y: y(reused + fresh), width: w, height: Math.max(0, y(reused) - y(reused + fresh) - (reused > 0 ? 2 : 0)), fill: css('--frame'), rx: 2 }, svg);
        const hit = S('rect', { x: m.l + i * sw, y: m.t, width: sw, height: ih, fill: 'transparent' }, svg);
        hit.addEventListener('pointermove', ev => showTip(`<b>Frame ${i + 1}</b><br><span class="k">tokens this turn</span> ${b[i]}<br><span class="k">reused from cache</span> ${reused}<br><span class="k">new prefill</span> ${fresh}<br><span class="k">in cache before</span> ${prev[i]}`, ev));
        hit.addEventListener('pointerleave', hideTip);
      }
      // totals so far
      let naive = 0, inc = 0;
      for (let t = 0; t <= turn; t++) {
        naive += allocs[t].reduce((a, c) => a + c, 0);
        inc += allocs[t].reduce((a, c, i) => a + Math.max(0, c - cache[t][i]), 0);
      }
      const max = allocs.reduce((a, bb) => a + bb.reduce((x, y2) => x + y2, 0), 0);
      const pNow = b.reduce((a, c, i) => a + Math.max(0, c - prev[i]), 0);
      $('#mt-totals').innerHTML =
        `<div class="lb-total"><span>Prefill this turn</span><span class="track"><b style="width:${(pNow / BT) * 100}%;background:var(--frame)"></b></span><span>${pNow} / ${BT}</span></div>` +
        `<div class="lb-total"><span>Total, re-prefill each turn</span><span class="track"><b style="width:${(naive / max) * 100}%;background:var(--base)"></b></span><span>${naive.toLocaleString('en-US')}</span></div>` +
        `<div class="lb-total"><span><b>Total, Lembas incremental</b></span><span class="track"><b style="width:${(inc / max) * 100}%;background:var(--frame)"></b></span><span><b>${inc.toLocaleString('en-US')}</b></span></div>`;
      $$('li', chat).forEach((li, i) => { li.classList.toggle('on', i === turn); li.classList.toggle('future', i > turn); });
      $$('button', turnsSeg).forEach((bt, i) => bt.setAttribute('aria-pressed', String(i === turn)));
    }
    const go = t => { turn = t; drawMT(); };
    seg(turnsSeg, 't', t => { stop(); go(+t); });
    chat.addEventListener('click', e => { const li = e.target.closest('li'); if (li) { stop(); go(+li.dataset.t); } });
    const playBtn = $('#mt-play');
    function stop() { if (playing) { clearInterval(playing); playing = null; playBtn.textContent = 'Play conversation'; } }
    playBtn.addEventListener('click', () => {
      if (playing) return stop();
      go(0);
      playBtn.textContent = 'Stop';
      playing = setInterval(() => { if (turn >= TURNS.length - 1) return stop(); go(turn + 1); }, 1800);
    });
    drawMT();
    redraws.push(drawMT);
  }
})();
