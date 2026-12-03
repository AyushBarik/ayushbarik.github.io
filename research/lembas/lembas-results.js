/* Lembas project page: results charts. Numbers are from Tables 1-3 of the paper (arXiv v2) and the solver table in its supplement. */
(() => {
  'use strict';
  const { $, S, svgIn, text, css, showTip, hideTip, redraws, seg } = window.LB;

  // Table 1: [TFLOPs, accuracy] for MLVU and LVB; [TFLOPs, overall, short, medium, long] for Video-MME
  const T1 = {
    qwen: [
      { n: 'Uniform sampling', mlvu: [215, 73.4], lvb: [229, 65.1], vmme: [224, 72.9, 83.6, 73.0, 62.0] },
      { n: 'Top-K', mlvu: [218, 75.9], lvb: [232, 64.0], vmme: [230, 73.1, 82.4, 73.4, 63.6] },
      { n: 'Q-Frame', v: "ICCV'25", mlvu: [209, 74.7], lvb: [225, 65.7], vmme: [218, 71.1, 80.1, 70.3, 63.0] },
      { n: 'QuoTA', v: "AAAI'26", mlvu: [781, 77.2], lvb: [676, 66.6], vmme: [647, 74.4, 83.2, 74.4, 65.4] },
      { n: 'FOCUS', v: "ICLR'26", mlvu: [211, 71.7], lvb: [226, 64.0], vmme: [224, 70.1, 79.1, 69.4, 61.8] },
      { n: 'AdaAlloc', v: "NeurIPS'26", mlvu: [203, 73.2], lvb: [222, 65.1], vmme: [225, 71.0, 82.8, 69.4, 60.7] },
      { n: 'Lembas', me: true, mlvu: [230, 78.1], lvb: [234, 66.6], vmme: [232, 77.3, 83.6, 76.8, 71.7] },
      { n: 'VideoRAG', v: "KDD'26", graph: true, mlvu: [211, 73.8], lvb: [207, 61.9], vmme: [220, 72.3, 81.0, 74.0, 61.8] },
      { n: 'VideoRAG + Lembas', graph: true, me: true, mlvu: [208, 74.2], lvb: [200, 61.2], vmme: [217, 74.5, 80.5, 74.9, 68.0] },
    ],
    intern: [
      { n: 'Uniform sampling', mlvu: [143, 69.9], lvb: [143, 62.0], vmme: [141, 65.6, 79.8, 63.8, 53.2] },
      { n: 'Top-K', mlvu: [145, 72.5], lvb: [146, 60.4], vmme: [145, 68.6, 78.0, 69.1, 58.7] },
      { n: 'Q-Frame', v: "ICCV'25", mlvu: [146, 71.1], lvb: [146, 63.1], vmme: [142, 66.0, 76.7, 64.6, 56.9] },
      { n: 'QuoTA', v: "AAAI'26", mlvu: [708, 71.3], lvb: [583, 62.5], vmme: [551, 64.9, 74.7, 64.6, 55.4] },
      { n: 'FOCUS', v: "ICLR'26", mlvu: [142, 69.5], lvb: [143, 58.8], vmme: [140, 66.4, 75.9, 65.9, 57.4] },
      { n: 'AdaAlloc', v: "NeurIPS'26", mlvu: [140, 69.6], lvb: [143, 61.3], vmme: [139, 65.7, 76.3, 66.4, 54.2] },
      { n: 'Lembas', me: true, mlvu: [152, 73.0], lvb: [152, 63.2], vmme: [150, 72.1, 79.0, 70.8, 66.4] },
    ],
  };
  const BENCH = { mlvu: 'MLVU', lvb: 'LongVideoBench', vmme: 'Video-MME' };
  const BACK = { qwen: 'Qwen3-VL-8B', intern: 'InternVL3.5-4B' };
  const st = { bk: 'qwen', bench: 'vmme' };

  const W0 = box => box.clientWidth;

  /* ---------- accuracy + compute rows ---------- */
  function drawMain() {
    const box = $('#res-chart');
    const W = W0(box);
    const rows = T1[st.bk].filter(r => !r.graph).sort((a, b) => b[st.bench][1] - a[st.bench][1]);
    const graph = T1[st.bk].filter(r => r.graph);
    const all = rows.concat(graph);
    const narrow = W < 600;
    const lw = narrow ? 112 : 170, cw = narrow ? 62 : 190, gap = narrow ? 8 : 22;
    const pw = W - lw - cw - gap * 2;
    const rh = 30, top = 26, sepH = graph.length ? 30 : 0;
    const H = top + all.length * rh + sepH + 8;
    const accs = all.map(r => r[st.bench][1]);
    const lo = Math.floor(Math.min(...accs) - 1), hi = Math.ceil(Math.max(...accs) + (narrow ? 3 : 1));
    const x = a => lw + gap + ((a - lo) / (hi - lo)) * pw;
    const maxT = 800;
    const xt = t => W - cw + (t / maxT) * (cw - (narrow ? 30 : 44));
    const svg = svgIn(box, W, H);
    svg.setAttribute('aria-label', `${BENCH[st.bench]} accuracy and TFLOPs per method, ${BACK[st.bk]}`);
    text(svg, lw + gap, 12, narrow ? 'Acc. (%)' : 'Accuracy (%)', 'lane');
    text(svg, W - cw, 12, 'TFLOPs', 'lane');
    const step = pw < 220 ? (hi - lo > 8 ? 4 : 3) : hi - lo > 10 ? 4 : 2;
    for (let a = Math.ceil(lo / step) * step; a <= hi; a += step) {
      S('line', { x1: x(a), x2: x(a), y1: top - 4, y2: H - 6, stroke: css('--line') }, svg);
      text(svg, x(a), H + 8, String(a), 'ax', { 'text-anchor': 'middle' });
    }
    svg.setAttribute('height', H + 14);
    svg.setAttribute('viewBox', `0 0 ${W} ${H + 14}`);
    const topK = all.find(r => r.n === 'Top-K')[st.bench][1];
    all.forEach((r, k) => {
      const y = top + k * rh + (r.graph ? sepH : 0) + rh / 2;
      const [tf, acc] = r[st.bench];
      if (r.graph && r === graph[0]) {
        S('line', { x1: 0, x2: W, y1: y - rh / 2 - sepH / 2, y2: y - rh / 2 - sepH / 2, stroke: css('--line') }, svg);
        text(svg, 0, y - rh / 2 - 6, 'Graph-based RAG', 'lane');
      }
      text(svg, 0, y + 4, r.n, 'lab', r.me ? { 'font-weight': 700 } : {});
      if (r.v && !narrow) text(svg, lw - 4, y + 4, r.v, 'ax', { 'text-anchor': 'end' });
      S('line', { x1: lw + gap, x2: lw + gap + pw, y1: y, y2: y, stroke: css('--line'), 'stroke-width': 1 }, svg);
      S('circle', { cx: x(acc), cy: y, r: r.me ? 6.5 : 5, fill: r.me ? css('--frame') : css('--base'), stroke: '#fff', 'stroke-width': 2 }, svg);
      if (r.me) text(svg, x(acc) + 11, y + 4, acc.toFixed(1), 'lab', { 'font-weight': 700 });
      S('rect', { x: W - cw, y: y - 3, width: Math.max(4, xt(tf) - (W - cw)), height: 6, rx: 3, fill: r.me ? css('--frame') : css('--base') }, svg);
      text(svg, xt(tf) + 6, y + 4, String(tf), 'ax');
      const hit = S('rect', { x: 0, y: y - rh / 2, width: W, height: rh, fill: 'transparent' }, svg);
      hit.addEventListener('pointermove', ev => showTip(`<b>${r.n}</b>${r.v ? ` <span class="k">${r.v}</span>` : ''}<br><span class="k">accuracy</span> ${acc.toFixed(1)}%${r.n !== 'Top-K' && !r.graph ? ` <span class="k">(${acc - topK >= 0 ? '+' : ''}${(acc - topK).toFixed(1)} vs Top-K)</span>` : ''}<br><span class="k">compute</span> ${tf} TFLOPs`, ev));
      hit.addEventListener('pointerleave', hideTip);
    });
    $('#res-title').textContent = `${BENCH[st.bench]} accuracy and compute`;
    $('#res-sub').textContent = BACK[st.bk] + (st.bench === 'vmme' ? ' · with subtitles' : ' · without subtitles');
  }

  /* ---------- by video length ---------- */
  function drawLen() {
    const box = $('#len-chart');
    const W = W0(box);
    const tk = T1[st.bk].find(r => r.n === 'Top-K').vmme, lb = T1[st.bk].find(r => r.n === 'Lembas').vmme;
    const cats = [['Short', 2], ['Medium', 3], ['Long', 4]];
    const lw = 70, rh = 44, top = 8, H = top + cats.length * rh + 22;
    const lo = 55, hi = 86;
    const x = a => lw + ((a - lo) / (hi - lo)) * (W - lw - 50);
    const svg = svgIn(box, W, H);
    svg.setAttribute('aria-label', 'Video-MME accuracy by video length, Top-K versus Lembas');
    [55, 60, 65, 70, 75, 80, 85].forEach(a => {
      S('line', { x1: x(a), x2: x(a), y1: top, y2: H - 20, stroke: css('--line') }, svg);
      text(svg, x(a), H - 4, String(a), 'ax', { 'text-anchor': 'middle' });
    });
    cats.forEach(([n, k], i) => {
      const y = top + i * rh + rh / 2;
      const a = tk[k], b = lb[k];
      text(svg, 0, y + 4, n, 'lab');
      S('line', { x1: x(a), x2: x(b), y1: y, y2: y, stroke: css('--axis'), 'stroke-width': 2 }, svg);
      S('circle', { cx: x(a), cy: y, r: 5, fill: css('--base'), stroke: '#fff', 'stroke-width': 2 }, svg);
      S('circle', { cx: x(b), cy: y, r: 6, fill: css('--frame'), stroke: '#fff', 'stroke-width': 2 }, svg);
      text(svg, x(Math.max(a, b)) + 11, y + 4, `${b - a >= 0 ? '+' : ''}${(b - a).toFixed(1)}`, 'lab', { 'font-weight': 700 });
      const hit = S('rect', { x: 0, y: y - rh / 2, width: W, height: rh, fill: 'transparent' }, svg);
      hit.addEventListener('pointermove', ev => showTip(`<b>${n} videos</b><br><span class="k">Top-K</span> ${a.toFixed(1)}%<br><span class="k">Lembas</span> ${b.toFixed(1)}%`, ev));
      hit.addEventListener('pointerleave', hideTip);
    });
  }

  /* ---------- ablations (Table 2) ---------- */
  function drawAbl() {
    const box = $('#abl-chart');
    const W = W0(box);
    const rows = [['Lembas (full)', 77.3, 232], ['w/o diversity term', 76.6, 226], ['w/o water-filling', 76.1, 229], ['w/o text allocation', 73.7, 226]];
    const lw = Math.min(150, W * 0.42), rh = 33, top = 8, H = top + rows.length * rh + 22;
    const lo = 72, hi = 78.5;
    const x = a => lw + ((a - lo) / (hi - lo)) * (W - lw - 48);
    const svg = svgIn(box, W, H);
    svg.setAttribute('aria-label', 'Ablations on Video-MME overall accuracy');
    [72, 74, 76, 78].forEach(a => {
      S('line', { x1: x(a), x2: x(a), y1: top, y2: H - 20, stroke: css('--line') }, svg);
      text(svg, x(a), H - 4, String(a), 'ax', { 'text-anchor': 'middle' });
    });
    rows.forEach(([n, a, tf], i) => {
      const y = top + i * rh + rh / 2, me = i === 0;
      text(svg, 0, y + 4, n, 'lab', me ? { 'font-weight': 700 } : {});
      if (!me) S('line', { x1: x(a), x2: x(rows[0][1]), y1: y, y2: y, stroke: css('--axis'), 'stroke-width': 2 }, svg);
      S('circle', { cx: x(a), cy: y, r: me ? 6 : 5, fill: me ? css('--frame') : css('--base'), stroke: '#fff', 'stroke-width': 2 }, svg);
      text(svg, me ? x(a) + 11 : x(a) - 9, y + 4, me ? a.toFixed(1) : `−${(rows[0][1] - a).toFixed(1)}`, 'lab', { 'text-anchor': me ? 'start' : 'end', 'font-weight': me ? 700 : 400 });
      const hit = S('rect', { x: 0, y: y - rh / 2, width: W, height: rh, fill: 'transparent' }, svg);
      hit.addEventListener('pointermove', ev => showTip(`<b>${n}</b><br><span class="k">accuracy</span> ${a.toFixed(1)}%<br><span class="k">compute</span> ${tf} TFLOPs`, ev));
      hit.addEventListener('pointerleave', hideTip);
    });
  }

  /* ---------- multi-turn (Table 3) ---------- */
  function drawMTTable() {
    const box = $('#mt-table');
    const rows = [['Lembas', 275, 58.5, true], ['w/o attention refinement', 315, 57.4], ['w/o incremental allocation', 687, 59.1]];
    box.innerHTML = `<table class="lb-table"><thead><tr><th>Variant</th><th>TFLOPs</th><th></th><th>Accuracy</th></tr></thead><tbody>${rows.map(([n, tf, a, me]) =>
      `<tr${me ? ' class="me"' : ''}><td>${n}</td><td>${tf}</td><td style="width:30%"><span style="display:block;height:6px;border-radius:3px;width:${(tf / 700) * 100}%;background:var(${me ? '--frame' : '--base'})"></span></td><td>${a.toFixed(1)}</td></tr>`).join('')}</tbody></table>`;
  }

  /* ---------- solver speed (Table 5) ---------- */
  const NFR = [30, 60, 120, 240, 420, 1800, 3600];
  const SOLV = [
    { n: 'Gurobi', t: [0.038, 0.031, 0.089, 0.199, 0.557, 3.013, 5.029] },
    { n: 'SCIP', t: [1.943, 3.989, 9.655, 23.927, 51.662, null, null] },
    { n: 'CVXPY', t: [0.010, 0.013, 0.039, 0.040, 0.080, 0.763, 1.794] },
    { n: 'Lembas', me: true, t: [0.006, 0.007, 0.009, 0.031, 0.025, 0.132, 0.256] },
  ];
  function drawSolver() {
    const box = $('#solver-chart');
    const W = W0(box), H = 220;
    const m = { l: 44, r: 58, t: 10, b: 40 };
    const x = f => m.l + ((Math.log10(f) - Math.log10(30)) / (Math.log10(3600) - Math.log10(30))) * (W - m.l - m.r);
    const y = s => m.t + (1 - (Math.log10(s) + 3) / 5) * (H - m.t - m.b); // 0.001 .. 100 s
    const svg = svgIn(box, W, H);
    svg.setAttribute('aria-label', 'Solve time against number of candidate frames, log-log');
    [0.001, 0.01, 0.1, 1, 10, 100].forEach(s => {
      S('line', { x1: m.l, x2: W - m.r, y1: y(s), y2: y(s), stroke: css('--line') }, svg);
      text(svg, m.l - 6, y(s) + 4, s >= 1 ? String(s) : String(s).replace('0.', '.'), 'ax', { 'text-anchor': 'end' });
    });
    [30, 120, 420, 1800, 3600].forEach(f => text(svg, x(f), H - m.b + 16, f.toLocaleString('en-US'), 'ax', { 'text-anchor': 'middle' }));
    text(svg, m.l + (W - m.l - m.r) / 2, H - 2, 'candidate frames (log scale)', 'ax', { 'text-anchor': 'middle' });
    SOLV.forEach(s => {
      const pts = s.t.map((t, i) => (t == null ? null : [x(NFR[i]), y(t)])).filter(Boolean);
      S('path', { d: pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(''), fill: 'none', stroke: s.me ? css('--frame') : css('--base'), 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
      const last = pts[pts.length - 1];
      text(svg, last[0] + 6, last[1] + 4, s.n === 'SCIP' ? 'SCIP ✕' : s.n, 'lab', s.me ? { 'font-weight': 700, fill: css('--ink') } : {});
    });
    const cross = S('g', { style: 'display:none' }, svg);
    const vl = S('line', { y1: m.t, y2: H - m.b, stroke: css('--ink'), opacity: 0.4 }, cross);
    const hit = S('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' }, svg);
    hit.addEventListener('pointermove', ev => {
      const r = svg.getBoundingClientRect(), px = ev.clientX - r.left;
      let k = 0;
      NFR.forEach((f, i) => { if (Math.abs(x(f) - px) < Math.abs(x(NFR[k]) - px)) k = i; });
      cross.style.display = ''; vl.setAttribute('x1', x(NFR[k])); vl.setAttribute('x2', x(NFR[k]));
      showTip(`<b>${NFR[k].toLocaleString('en-US')} frames</b><br>${SOLV.map(s => `<span class="k">${s.n}</span> ${s.t[k] == null ? '&gt;600 s' : s.t[k] + ' s'}`).join('<br>')}`, ev);
    });
    hit.addEventListener('pointerleave', () => { cross.style.display = 'none'; hideTip(); });
  }

  /* ---------- full table ---------- */
  function drawTable() {
    const best = (rows, key, idx) => Math.max(...rows.map(r => r[key][idx]));
    const cell = (r, rows, key, idx, d = 1) => {
      const v = r[key][idx];
      return `<td${idx > 0 && v === best(rows, key, idx) ? ' class="best"' : ''}>${idx === 0 ? v : v.toFixed(d)}</td>`;
    };
    let h = '<table class="lb-table"><thead><tr><th rowspan="2">Method</th><th colspan="2">MLVU</th><th colspan="2">LongVideoBench</th><th colspan="5">Video-MME (w/ subtitles)</th></tr>' +
      '<tr><th>TFLOPs</th><th>Acc.</th><th>TFLOPs</th><th>Acc.</th><th>TFLOPs</th><th>Overall</th><th>Short</th><th>Medium</th><th>Long</th></tr></thead><tbody>';
    Object.entries(T1).forEach(([bk, rows]) => {
      h += `<tr class="grp"><td colspan="10">${BACK[bk]}</td></tr>`;
      const emb = rows.filter(r => !r.graph);
      rows.forEach(r => {
        const pool = r.graph ? rows.filter(x => x.graph) : emb;
        h += `<tr${r.me ? ' class="me"' : ''}><td>${r.n}${r.v ? ` <span class="lb-dim">${r.v}</span>` : ''}</td>` +
          cell(r, pool, 'mlvu', 0) + cell(r, pool, 'mlvu', 1) + cell(r, pool, 'lvb', 0) + cell(r, pool, 'lvb', 1) +
          [0, 1, 2, 3, 4].map(i => cell(r, pool, 'vmme', i)).join('') + '</tr>';
      });
    });
    $('#res-table').innerHTML = h + '</tbody></table>';
  }

  function drawAll() { drawMain(); drawLen(); drawAbl(); drawSolver(); }
  if ($('#res-chart')) {
    st.bk = seg($('#res-backbone'), 'v', v => { st.bk = v; drawMain(); drawLen(); }) || 'qwen';
    st.bench = seg($('#res-bench'), 'v', v => { st.bench = v; drawMain(); }) || 'vmme';
    drawAll();
    drawMTTable();
    drawTable();
    redraws.push(drawAll);
  }
})();
