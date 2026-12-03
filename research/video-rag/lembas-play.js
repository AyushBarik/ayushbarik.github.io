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
    const Sbase = items.map(a => items.map(c => (a.mod === c.mod ? a.emb.reduce((t, x, d) => t + x * c.emb[d], 0) : 0)));
    return { items, Sbase };
  }

  // Top-K: the K most relevant frames at their full token count, plus their aligned subtitles
  function topK(items, B) {
    const b = new Array(items.length).fill(0);
    let used = 0;
    const frames = items.map((it, i) => i).filter(i => !items[i].mod).sort((a, c) => items[c].r - items[a].r);
    for (const i of frames) {
      const si = NF + Math.floor(items[i].slot / 2);
      const cost = BMAX_F + (b[si] ? 0 : BMAX_T);
      if (used + cost > B) break; // K is the largest prefix of the ranking that fits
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
    // target: the state the solver (or the running animation) reports; view: what is drawn, eased toward target.
    // A state is {rt: relevance after discount (bar units), b: tokens, lines: [frames, subtitles] threshold or null, label}.
    let target = null, view = null, script = null, raf = 0, lastT = 0, touched = false;
    const ui = {};

    const fmtInt = n => Math.round(n).toLocaleString('en-US');
    const out = (id, s) => { $(id).textContent = s; };
    // Relevance is drawn on a square-root scale. Since b = sqrt(tau / lambda) * (sqrt(r) - sqrt(lambda * tau)),
    // the height of a bar above the threshold lambda * tau is proportional to its token count (up to b_max).
    const sq = x => Math.sqrt(Math.max(0, Math.min(1, x)));

    function compute(method) {
      const { items, Sbase } = vid;
      if (method === 'topk') return { b: topK(items, st.B) };
      if (method === 'uniform') return { b: uniform(items, st.B) };
      return solve(items, Sbase, st.B, st.eta, st.beta, method === 'wf' ? 1 : 20);
    }

    // relevance after discount, converted back to the bar units of each lane
    function toDisplay(rt) {
      const { items } = vid;
      const sum = [0, 0];
      items.forEach(it => (sum[it.mod] += it.r));
      return rt.map((r, i) => {
        const w = items[i].mod ? st.beta : 1;
        return w > 0 ? Math.max(0, (r / w) * sum[items[i].mod]) : 0;
      });
    }
    // the threshold lambda * tau in the same units; null when no item of the lane can pass it
    function lineDisplay(lam) {
      const { items } = vid;
      const sum = [0, 0];
      items.forEach(it => (sum[it.mod] += it.r));
      return [lam * TAU_F * sum[0], st.beta > 0 ? (lam * TAU_T * sum[1]) / st.beta : null];
    }
    function finalState(res) {
      if (!res.trace) return { rt: vid.items.map(it => it.r), b: res.b, lines: null, label: '' };
      const n = res.trace.length, last = res.trace[n - 1];
      return { rt: toDisplay(last.rt), b: res.b, lines: lineDisplay(last.lam), label: n > 1 ? `iteration ${n} / ${n}` : '' };
    }

    function layout() {
      const W = box.clientWidth;
      const H = 408;
      const svg = svgIn(box, W, H);
      const sw = W / NF;
      const L = {
        rel: [{ y: 30, h: 92 }, { y: 150, h: 46 }],
        tok: [{ y: 240, h: 92 }, { y: 356, h: 44 }],
      };
      const relEnd = L.rel[1].y + L.rel[1].h + 12;
      text(svg, 0, 10, 'Relevance  ·  √ scale  ·  drag to edit', 'lane');
      text(svg, 0, 222, 'Tokens allocated', 'lane');
      const laneName = ['frames', 'subtitles'];
      const g = { relOut: [], relFill: [], relTop: [], tok: [] };
      [0, 1].forEach(mod => {
        [L.rel[mod], L.tok[mod]].forEach(ln => {
          S('line', { x1: 0, x2: W, y1: ln.y + ln.h + 0.5, y2: ln.y + ln.h + 0.5, stroke: css('--axis') }, svg);
        });
        text(svg, W, L.rel[mod].y - 4, laneName[mod], 'lane', { 'text-anchor': 'end' });
        text(svg, W, L.tok[mod].y - 4, `${laneName[mod]} · max ${mod ? BMAX_T : BMAX_F}`, 'lane', { 'text-anchor': 'end' });
      });
      vid.items.forEach((it, i) => {
        const x = it.slot * sw + 1, w = Math.max(1, it.span * sw - 2);
        const col = css(it.mod ? '--text' : '--frame');
        g.relFill[i] = S('rect', { x, width: w, y: 0, height: 0, fill: col, rx: 2 }, svg);
        g.relTop[i] = S('rect', { x, width: w, y: 0, height: 0, fill: col, opacity: 0.92, rx: 1 }, svg);
        g.relOut[i] = S('rect', { x: x + 0.5, width: Math.max(1, w - 1), y: 0, height: 0, fill: 'none', stroke: col, 'stroke-width': 1, opacity: 0.55, rx: 2 }, svg);
        g.tok[i] = S('rect', { x, width: w, y: 0, height: 0, fill: col, rx: 2 }, svg);
      });
      g.lines = [0, 1].map(() => {
        const gg = S('g', {}, svg);
        const ln = S('line', { x1: 0, x2: W, stroke: css('--ink'), 'stroke-width': 1.5 }, gg);
        const lb = text(gg, 5, 0, 'λτ', 'ax', { fill: css('--ink'), style: `paint-order:stroke;stroke:${css('--surface')};stroke-width:3.5px;stroke-linejoin:round;font-weight:600` });
        return { gg, ln, lb };
      });
      g.iter = text(svg, 132, 222, '', 'lane', { fill: css('--frame'), style: 'text-transform:none' });

      // interaction: hover columns; drag in the relevance lanes to edit relevance
      const hover = S('rect', { x: 0, y: relEnd, width: W, height: H - relEnd, fill: 'transparent' }, svg);
      const hit = S('rect', { x: 0, y: 0, width: W, height: relEnd, fill: 'transparent', style: 'touch-action:none;cursor:ns-resize' }, svg);
      const local = ev => { const r = svg.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
      const itemAt = (px, py) => {
        const slot = Math.max(0, Math.min(NF - 1, Math.floor(px / sw)));
        const sub = (py >= L.rel[1].y - 10 && py < relEnd) || py >= L.tok[1].y - 10;
        return sub ? NF + Math.floor(slot / 2) : slot;
      };
      const tipFor = ev => {
        const [px, py] = local(ev);
        const i = itemAt(px, py), it = vid.items[i], cur = target || view;
        const name = it.mod ? `Subtitle ${i - NF + 1}` : `Frame ${i + 1}`;
        const disc = cur && cur.lines ? `<br><span class="k">after redundancy discount</span> ${cur.rt[i].toFixed(2)}` : '';
        showTip(`<b>${name}</b> <span class="k">· scene ${it.scene + 1}</span><br><span class="k">relevance</span> ${it.r.toFixed(2)}${disc}<br><span class="k">tokens</span> ${Math.floor((cur ? cur.b[i] : 0) + 1e-9)} / ${it.bmax}`, ev);
      };
      let painting = false;
      const paint = ev => {
        const [px, py] = local(ev);
        const mod = py >= L.rel[1].y - 10 ? 1 : 0;
        const ln = L.rel[mod];
        const slot = Math.max(0, Math.min(NF - 1, Math.floor(px / sw)));
        const i = mod ? NF + Math.floor(slot / 2) : slot;
        const hgt = Math.max(0, Math.min(1, (ln.y + ln.h - py) / ln.h));
        vid.items[i].r = Math.max(0.02, hgt * hgt); // invert the square-root scale
        update('live');
      };
      hit.addEventListener('pointerdown', ev => { painting = true; touched = true; hit.setPointerCapture(ev.pointerId); hideTip(); paint(ev); });
      hit.addEventListener('pointermove', ev => (painting ? paint(ev) : tipFor(ev)));
      const endPaint = () => { painting = false; };
      hit.addEventListener('pointerup', endPaint);
      hit.addEventListener('pointercancel', endPaint);
      hit.addEventListener('pointerleave', hideTip);
      hover.addEventListener('pointermove', tipFor);
      hover.addEventListener('pointerleave', hideTip);
      ui.g = g; ui.L = L;
    }

    function paintView(vw) {
      const { g, L } = ui;
      vid.items.forEach((it, i) => {
        const rl = L.rel[it.mod], tl = L.tok[it.mod], base = rl.y + rl.h;
        const ro = sq(it.r) * rl.h;
        g.relOut[i].setAttribute('y', base - ro); g.relOut[i].setAttribute('height', ro);
        const rf = sq(vw.rt[i]) * rl.h;
        const thr = vw.lines && vw.lines[it.mod] != null ? sq(vw.lines[it.mod]) * rl.h : null;
        g.relFill[i].setAttribute('y', base - rf); g.relFill[i].setAttribute('height', rf);
        // with a threshold, the part of a bar below it is pale and the part above it, which becomes tokens, is solid
        g.relFill[i].setAttribute('opacity', thr == null ? 0.8 : 0.3);
        const top = thr == null ? 0 : Math.max(0, rf - thr);
        g.relTop[i].setAttribute('y', base - rf); g.relTop[i].setAttribute('height', top);
        const th = Math.min(1, vw.b[i] / it.bmax) * tl.h;
        g.tok[i].setAttribute('y', tl.y + tl.h - th); g.tok[i].setAttribute('height', Math.max(0, th));
      });
      [0, 1].forEach(mod => {
        const ln = g.lines[mod];
        if (!vw.lines || vw.lines[mod] == null) { ln.gg.style.display = 'none'; return; }
        ln.gg.style.display = '';
        const rl = L.rel[mod];
        const y = rl.y + rl.h - sq(vw.lines[mod]) * rl.h;
        ln.ln.setAttribute('y1', y); ln.ln.setAttribute('y2', y);
        ln.lb.setAttribute('y', y - 5);
      });
      g.iter.textContent = vw.label || '';
    }

    // the left column follows the state on screen (an iterate while the animation runs)
    function liveStats(s) {
      const { items, Sbase } = vid;
      const fl = s.b.map(x => Math.floor(x + 1e-9));
      const used = fl.reduce((a, c) => a + c, 0);
      const fr = fl.slice(0, NF).filter(x => x > 0).length, su = fl.slice(NF).filter(x => x > 0).length;
      $('#play-stats').innerHTML =
        `<dt>Tokens used</dt><dd>${fmtInt(used)} / ${fmtInt(st.B)}</dd>` +
        `<dt>Frames with tokens</dt><dd>${fr} of ${NF}</dd>` +
        `<dt>Subtitles with tokens</dt><dd>${su} of ${NS}</dd>` +
        `<dt>Objective J</dt><dd>${objective(items, Sbase, s.b, st.eta, st.beta).toFixed(3)}</dd>`;
    }
    // the right column compares the final allocation of every method
    function compare() {
      const { items, Sbase } = vid;
      const names = { topk: 'Top-K', uniform: 'Uniform', wf: 'Water-filling', lembas: 'Lembas' };
      const Js = Object.keys(names).map(k => [k, objective(items, Sbase, compute(k).b, st.eta, st.beta)]);
      const max = Math.max(...Js.map(x => x[1]), 1e-9);
      $('#play-compare').innerHTML = Js.map(([k, J]) =>
        `<div class="lb-cmp-row${k === st.method ? ' me' : ''}"><span>${names[k]}</span><span class="track"><b style="width:${Math.max(0, (J / max) * 100)}%"></b></span><span>${J.toFixed(3)}</span></div>`).join('');
    }

    // Scripted animation: lambda decreases until the water-filling allocation meets the budget,
    // then the Frank-Wolfe iterations follow. Returns a function of time that yields the state to show.
    function solverScript(res, skipPour) {
      const tr = res.trace, items = vid.items, first = tr[0];
      const POUR = skipPour ? 0 : 1100;
      const dur = k => (k < 5 ? 300 : 90);
      const end = [];
      tr.reduce((acc, _, k) => (end[k] = acc + dur(k)), POUR);
      const t0 = performance.now();
      const rt0 = toDisplay(first.rt);
      return now => {
        const el = now - t0;
        if (el < POUR) {
          const p = el / POUR, e = p * p * (3 - 2 * p);
          const sl = Math.sqrt(first.lam0) + (Math.sqrt(first.lam) - Math.sqrt(first.lam0)) * e; // even speed on the square-root scale
          const lam = sl * sl;
          const b = first.rt.map((r, i) => Math.min(items[i].bmax, Math.max(0, Math.sqrt(Math.max(0, r) * items[i].tau / lam) - items[i].tau)));
          return { s: { rt: rt0, b, lines: lineDisplay(lam), label: 'water-filling: decreasing λ' }, done: false };
        }
        let k = tr.findIndex((_, i) => el < end[i]);
        if (k < 0 || k === tr.length - 1) return { s: finalState(res), done: true };
        return { s: { rt: toDisplay(tr[k].rt), b: tr[k].b, lines: lineDisplay(tr[k].lam), label: `iteration ${k + 1} / ${tr.length}` }, done: false };
      };
    }

    const mixTo = (a, b, k) => a + (b - a) * k;
    function frame(now) {
      raf = 0;
      const dt = lastT ? Math.min(64, now - lastT) : 16;
      lastT = now;
      if (script) {
        const r = script(now);
        target = r.s;
        if (r.done) script = null;
        liveStats(target);
      }
      let far = false;
      if (!view || reduceMotion) view = { rt: target.rt.slice(), b: target.b.slice(), lines: target.lines && target.lines.slice(), label: target.label };
      else {
        const k = 1 - Math.exp(-dt / 55);
        for (let i = 0; i < target.b.length; i++) {
          view.rt[i] = mixTo(view.rt[i], target.rt[i], k);
          view.b[i] = mixTo(view.b[i], target.b[i], k);
          if (Math.abs(view.b[i] - target.b[i]) > 0.4 || Math.abs(view.rt[i] - target.rt[i]) > 0.002) far = true;
        }
        if (!target.lines) view.lines = null;
        else if (!view.lines) view.lines = target.lines.slice();
        else {
          view.lines = target.lines.map((x, m) => {
            const from = view.lines[m];
            if (x == null || from == null) return x;
            const y = mixTo(Math.min(from, 1.2), Math.min(x, 1.2), k);
            if (Math.abs(y - Math.min(x, 1.2)) > 0.002) far = true;
            return y;
          });
        }
        view.label = target.label;
        if (!far && !script) view = { rt: target.rt.slice(), b: target.b.slice(), lines: target.lines && target.lines.slice(), label: target.label };
      }
      paintView(view);
      if (script || far) raf = requestAnimationFrame(frame); else lastT = 0;
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

    // mode 'live': a slider or a relevance bar moved, so show the solution at once (eased, never replayed).
    // mode 'play': play the solver from an empty allocation. mode 'method': the method changed from `prev`.
    function update(mode, prev) {
      const res = compute(st.method);
      compare();
      script = null;
      if (res.trace && !reduceMotion) {
        if (mode === 'play') script = solverScript(res, false);
        else if (mode === 'method') {
          const fromSolver = prev === 'wf' || prev === 'lembas';
          if (st.method === 'lembas' && prev === 'wf') script = solverScript(res, true); // continue from iteration 1
          else if (!fromSolver) script = solverScript(res, false);
        }
      }
      if (!script) { target = finalState(res); liveStats(target); }
      kick();
    }

    function syncOutputs() {
      out('#play-B-out', fmtInt(st.B));
      out('#play-eta-out', st.eta.toFixed(3));
      out('#play-beta-out', st.beta.toFixed(2));
    }

    st.method = seg($('#play-method'), 'm', m => { const prev = st.method; st.method = m; touched = true; if (m !== prev) update('method', prev); }) || 'lembas';
    [['#play-B', 'B'], ['#play-eta', 'eta'], ['#play-beta', 'beta']].forEach(([id, k]) => {
      const el = $(id);
      st[k] = +el.value;
      el.addEventListener('input', () => { st[k] = +el.value; touched = true; syncOutputs(); update('live'); });
    });
    $('#play-replay').addEventListener('click', () => { touched = true; update('play'); });
    $('#play-new').addEventListener('click', () => { touched = true; st.seed += 1; vid = makeVideo(st.seed); layout(); update('play'); });
    syncOutputs();
    layout();
    update('live');
    redraws.push(() => { layout(); if (view) paintView(view); update('live'); });

    // play the solver once, when the playground first scrolls into view and has not been touched yet
    if ('IntersectionObserver' in window && !reduceMotion) {
      const io = new IntersectionObserver(es => {
        if (es.some(e => e.isIntersecting)) { io.disconnect(); if (!touched) update('play'); }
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
    let turn = 0, playing = null;

    const chat = $('#mt-chat');
    chat.innerHTML = TURNS.map((T, i) => `<li data-t="${i}"><b>Turn ${i + 1}</b>${T.q}</li>`).join('');
    const turnsSeg = $('#mt-turns');
    turnsSeg.innerHTML = TURNS.map((_, i) => `<button type="button" data-t="${i}" aria-pressed="${i === 0}">Turn ${i + 1}</button>`).join('');

    // pre[s][i]: tokens of frame i prefilled at turn s. They stay in the KV cache for every later turn.
    const pre = allocs.map((b, t) => b.map((x, i) => Math.max(0, x - cache[t][i])));
    let drawn = -1;

    function drawMT() {
      const W = mtBox.clientWidth, H = 210;
      const m = { t: 10, b: 24, l: 34 };
      const ih = H - m.t - m.b, sw = (W - m.l) / N;
      const y = tok => m.t + ih - (tok / BM) * ih;
      const svg = svgIn(mtBox, W, H);
      svg.setAttribute('aria-label', `Evidence tokens per frame in the context at turn ${turn + 1}`);
      [0, 128, 256].forEach(tk => {
        S('line', { x1: m.l, x2: W, y1: y(tk), y2: y(tk), stroke: css(tk ? '--line' : '--axis') }, svg);
        text(svg, m.l - 6, y(tk) + 4, String(tk), 'ax', { 'text-anchor': 'end' });
      });
      text(svg, m.l, H - 6, 'frames over time →', 'ax');
      const b = allocs[turn];
      const fresh = turn !== drawn; // animate the new prefill only when the turn changes
      for (let i = 0; i < N; i++) {
        const x = m.l + i * sw + 1, w = Math.max(1, sw - 2);
        // one segment per turn that prefilled tokens of this frame, stacked in the order they were appended
        let c = 0;
        const parts = [];
        for (let s = 0; s <= turn; s++) {
          const p = pre[s][i];
          if (p <= 0) continue;
          const y1 = y(c), y0 = y(c + p), gap = c > 0 && y1 - y0 > 3 ? 1.5 : 0;
          const r = S('rect', { x, y: y0, width: w, height: Math.max(0.5, y1 - y0 - gap), fill: css(s === turn ? '--frame' : '--frame-2'), rx: 1.5 }, svg);
          if (s === turn && fresh) r.setAttribute('class', 'lb-new');
          parts.push(`<br><span class="k">prefilled at turn ${s + 1}${s === turn ? ' (new)' : ''}</span> ${p}`);
          c += p;
        }
        // the allocation requested at this turn; tokens above it stay cached from earlier turns
        if (b[i] > 0) S('line', { x1: x - 0.5, x2: x + w + 0.5, y1: y(b[i]), y2: y(b[i]), stroke: css('--ink'), 'stroke-width': 1.5 }, svg);
        const hit = S('rect', { x: m.l + i * sw, y: m.t, width: sw, height: ih, fill: 'transparent' }, svg);
        hit.addEventListener('pointermove', ev => showTip(`<b>Frame ${i + 1}</b><br><span class="k">allocated at this turn</span> ${b[i]}${parts.join('')}<br><span class="k">in the context</span> ${c}`, ev));
        hit.addEventListener('pointerleave', hideTip);
      }
      drawn = turn;
      // cumulative prefill up to this turn, with and without KV-cache reuse
      let naive = 0, inc = 0;
      for (let t = 0; t <= turn; t++) {
        naive += allocs[t].reduce((a, c) => a + c, 0);
        inc += pre[t].reduce((a, c) => a + c, 0);
      }
      const max = allocs.reduce((a, bb) => a + bb.reduce((x, y2) => x + y2, 0), 0);
      const pNow = pre[turn].reduce((a, c) => a + c, 0);
      const fmt = n => n.toLocaleString('en-US');
      $('#mt-totals').innerHTML =
        `<div class="lb-total"><span>Prefill at this turn</span><span class="track"><b style="width:${(pNow / BT) * 100}%;background:var(--frame)"></b></span><span>${pNow} / ${BT}</span></div>` +
        `<div class="lb-total"><span>Cumulative prefill, without reuse</span><span class="track"><b style="width:${(naive / max) * 100}%;background:var(--base)"></b></span><span>${fmt(naive)}</span></div>` +
        `<div class="lb-total"><span><b>Cumulative prefill, incremental</b></span><span class="track"><b style="width:${(inc / max) * 100}%;background:var(--frame)"></b></span><span><b>${fmt(inc)}</b></span></div>`;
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
