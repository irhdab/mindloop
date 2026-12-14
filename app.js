/* loop: one text box, a mind map that grows in place. Uses the model when a server is up, otherwise a local structurer. */

const DX = 240;
const VGAP = 46;

const state = {
  nodes: new Map(),
  seq: 1,
  view: { x: 0, y: 0, s: 1 },
  pinMode: false,
  busy: false,
  engine: 'local',
  scheme: 'hierarchy',
  selected: null,
  turn: 0,
};

const el = {
  canvas: document.getElementById('canvas'),
  world: document.getElementById('world'),
  edges: document.getElementById('edges'),
  nodes: document.getElementById('nodes'),
  log: document.getElementById('log'),
  input: document.getElementById('input'),
  send: document.getElementById('send'),
  status: document.getElementById('status'),
  engine: document.getElementById('engine'),
  empty: document.getElementById('empty'),
  emptyText: document.getElementById('empty-text'),
  statNodes: document.getElementById('stat-nodes'),
  attach: document.getElementById('attach'),
  file: document.getElementById('file'),
  fileNote: document.getElementById('file-note'),
  source: document.getElementById('source'),
  sourceTitle: document.getElementById('source-title'),
  sourceList: document.getElementById('source-list'),
  sourceClose: document.getElementById('source-close'),
};

const SCHEME_HINT = {
  hierarchy: '대주제, 소주제, 개념어로 나눠 정리한다.',
  concept: '개념어 사이의 상하, 반의, 유사 관계를 그린다.',
  compare: '대상과 비교 축으로 나눠 정리한다.',
};

/* initial state */

function seed() {
  state.nodes.clear();
  state.seq = 1;
  state.nodes.set('root', {
    id: 'root', label: '생각', parent: null, kind: 'root',
    x: 0, y: 0, tx: 0, ty: 0, pinned: false, el: null,
  });
  el.nodes.innerHTML = '';
  el.edges.innerHTML = '';
  state.nodes.get('root').el = makeNodeEl(state.nodes.get('root'));
  el.log.innerHTML = '';
  el.empty.classList.remove('hide');
  updateStat();
  layout();
  if (typeof syncSchemeButtons === 'function') syncSchemeButtons();
}

/* node DOM */

function makeNodeEl(n) {
  const d = document.createElement('div');
  d.className = 'node';
  d.dataset.id = n.id;
  d.textContent = n.label;
  d.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.pinMode) {
      n.pinned = !n.pinned;
      if (n.pinned) { n.px = n.x; n.py = n.y; }
      paint(n);
      layout();
      return;
    }
    selectNode(n);
  });
  el.nodes.appendChild(d);
  return d;
}

function nodeRole(n) {
  if (n.role) return n.role;
  if (state.scheme === 'hierarchy' && n.depth >= 1) {
    return n.depth === 1 ? '대주제' : n.depth === 2 ? '소주제' : '개념어';
  }
  return '';
}

function paint(n) {
  if (!n.el) return;
  n.el.textContent = '';
  const role = nodeRole(n);
  if (role) {
    const s = document.createElement('span');
    s.className = 'role';
    s.textContent = role;
    n.el.appendChild(s);
  }
  n.el.appendChild(document.createTextNode(n.label));
  if (n.sources && n.sources.length) {
    const dot = document.createElement('span');
    dot.className = 'src';
    dot.title = '출처 ' + n.sources.length + '개';
    n.el.appendChild(dot);
  }
  n.el.className = 'node depth-' + Math.min(n.depth || 0, 4) +
    (n.pinned ? ' pinned' : '') + (state.selected === n.id ? ' selected' : '');
}

function selectNode(n) {
  if (state.selected === n.id) { closeSource(); return; }
  state.selected = n.id;
  for (const other of state.nodes.values()) paint(other);
  el.source.hidden = false;
  el.sourceTitle.textContent = n.label;
  el.sourceList.textContent = '';
  const list = n.sources && n.sources.length ? n.sources : [];
  if (!list.length) {
    const d = document.createElement('div');
    d.className = 'src-text';
    d.textContent = '이 노드에는 아직 출처가 없다.';
    el.sourceList.appendChild(d);
  }
  for (const s of list) {
    const item = document.createElement('div');
    item.className = 'src-item';
    const w = document.createElement('div');
    w.className = 'src-where';
    w.textContent = s.where || '';
    const t = document.createElement('div');
    t.className = 'src-text';
    t.textContent = s.text || '';
    item.appendChild(w);
    item.appendChild(t);
    el.sourceList.appendChild(item);
  }
}

function closeSource() {
  state.selected = null;
  el.source.hidden = true;
  for (const n of state.nodes.values()) paint(n);
}

function pulse(n) {
  if (!n || !n.el) return;
  n.el.classList.add('fresh');
  setTimeout(() => n.el && n.el.classList.remove('fresh'), 400);
}

/* layout: tidy tree, split left and right */

function childrenOf(id) {
  const out = [];
  for (const n of state.nodes.values()) if (n.parent === id) out.push(n);
  return out;
}

function layout() {
  const kids = new Map();
  for (const n of state.nodes.values()) {
    if (!kids.has(n.parent)) kids.set(n.parent, []);
    kids.get(n.parent).push(n);
  }
  const root = state.nodes.get('root');
  const d1 = kids.get('root') || [];
  const right = [], left = [];
  d1.forEach((n, i) => (i % 2 === 0 ? right : left).push(n));

  const place = (n, depth, side, cur, seen) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    n.depth = depth;
    const cs = (kids.get(n.id) || []).filter((c) => !seen.has(c.id));
    if (!cs.length) {
      n.tx = side * depth * DX;
      n.ty = cur.y;
      cur.y += VGAP;
      return;
    }
    const start = cur.y;
    for (const c of cs) place(c, depth + 1, side, cur, seen);
    const end = cur.y - VGAP;
    n.tx = side * depth * DX;
    n.ty = (start + end) / 2;
  };

  const seen = new Set(['root']);
  const curR = { y: 0 };
  for (const n of right) place(n, 1, 1, curR, seen);
  const curL = { y: 0 };
  for (const n of left) place(n, 1, -1, curL, seen);

  root.tx = 0;
  const anchors = (kids.get('root') || []).map((n) => n.ty);
  root.ty = anchors.length ? anchors.reduce((a, b) => a + b, 0) / anchors.length : 0;
  root.depth = 0;

  // Spread the edges leaving the root so they do not pile up on one point.
  const top = kids.get('root') || [];
  const mid = (top.length - 1) / 2;
  top.forEach((n, i) => { n.oe = Math.max(-14, Math.min(14, (i - mid) * 4)); });

  for (const n of state.nodes.values()) {
    if (n.pinned && typeof n.px === 'number') { n.tx = n.px; n.ty = n.py; }
    paint(n);
  }
  if (!state.fitted && state.nodes.size > 1) { state.fitted = true; requestAnimationFrame(fit); }
  startTween();
  updateStat();
}

/* animation */

let raf = null;

function startTween() {
  if (raf) return;
  raf = requestAnimationFrame(tick);
}

function tick() {
  let moving = false;
  for (const n of state.nodes.values()) {
    const dx = n.tx - n.x;
    const dy = n.ty - n.y;
    if (Math.abs(dx) > 0.4 || Math.abs(dy) > 0.4) {
      n.x += dx * 0.18;
      n.y += dy * 0.18;
      moving = true;
    } else {
      n.x = n.tx;
      n.y = n.ty;
    }
    if (n.el) {
      n.el.style.transform =
        `translate(-50%,-50%) translate(${n.x.toFixed(1)}px,${n.y.toFixed(1)}px)`;
    }
  }
  drawEdges();
  raf = moving ? requestAnimationFrame(tick) : null;
}

function drawEdges() {
  for (const n of state.nodes.values()) {
    if (!n.parent) continue;
    const p = state.nodes.get(n.parent);
    if (!p) continue;
    if (!n.edge) {
      n.edge = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      n.edge.setAttribute('class', 'edge-d' + Math.min(n.depth || 1, 1));
      el.edges.appendChild(n.edge);
    }
    const sy = p.y + (n.oe || 0);
    const mid = (p.x + n.x) / 2;
    n.edge.setAttribute('d',
      `M ${p.x.toFixed(1)} ${sy.toFixed(1)} C ${mid.toFixed(1)} ${sy.toFixed(1)}, ${mid.toFixed(1)} ${n.y.toFixed(1)}, ${n.x.toFixed(1)} ${n.y.toFixed(1)}`);
  }
  for (const [id, n] of state.nodes) {
    if (!n.parent && n.edge) { n.edge.remove(); n.edge = null; }
    void id;
  }
}

/* view: pan and zoom */

function applyView() {
  el.world.style.transform =
    `translate(${state.view.x}px, ${state.view.y}px) scale(${state.view.s})`;
}

function bbox() {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of state.nodes.values()) {
    const w = n.el ? n.el.offsetWidth : 140;
    const h = n.el ? n.el.offsetHeight : 32;
    minX = Math.min(minX, n.tx - w / 2);
    maxX = Math.max(maxX, n.tx + w / 2);
    minY = Math.min(minY, n.ty - h / 2);
    maxY = Math.max(maxY, n.ty + h / 2);
  }
  return { minX, maxX, minY, maxY };
}

function fitTo(cap, soft) {
  const rect = el.canvas.getBoundingClientRect();
  if (!state.nodes.size) return;
  const b = bbox();
  const pad = 84;
  const s = Math.min(
    (rect.width - pad * 2) / Math.max(b.maxX - b.minX, 1),
    (rect.height - pad * 2) / Math.max(b.maxY - b.minY, 1),
    cap
  );
  const ns = Math.max(0.32, soft ? Math.min(state.view.s, s) : s);
  state.view.s = ns;
  state.view.x = rect.width / 2 - ((b.minX + b.maxX) / 2) * ns;
  state.view.y = rect.height / 2 - ((b.minY + b.maxY) / 2) * ns;
  applyView();
}

function fit() { fitTo(1.5, false); }

function fitSoft() { fitTo(1.15, true); }

let drag = null;

el.canvas.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.node') || e.target.closest('#tools')) return;
  if (state.selected) closeSource();
  drag = { x: e.clientX, y: e.clientY, vx: state.view.x, vy: state.view.y };
  el.canvas.classList.add('dragging');
  el.canvas.setPointerCapture(e.pointerId);
});

el.canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  state.view.x = drag.vx + (e.clientX - drag.x);
  state.view.y = drag.vy + (e.clientY - drag.y);
  applyView();
});

el.canvas.addEventListener('pointerup', () => {
  drag = null;
  el.canvas.classList.remove('dragging');
});

el.canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const rect = el.canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const old = state.view.s;
  const s = Math.min(2.4, Math.max(0.28, old * Math.exp(-e.deltaY * 0.0015)));
  state.view.x = mx - ((mx - state.view.x) * s) / old;
  state.view.y = my - ((my - state.view.y) * s) / old;
  state.view.s = s;
  applyView();
}, { passive: false });

el.canvas.addEventListener('dblclick', (e) => {
  if (e.target.closest('.node')) return;
  fit();
});

document.querySelectorAll('#schemes button').forEach((b) => {
  b.addEventListener('click', () => {
    const next = b.dataset.scheme;
    if (next === state.scheme) return;
    if (state.nodes.size > 1) {
      const ok = confirm('정리 방식을 바꾸면 지도가 새로 시작된다. 계속할까?');
      if (!ok) return;
    }
    state.scheme = next;
    syncSchemeButtons();
    seed();
    state.fitted = false;
    try { localStorage.removeItem('loop:map'); } catch {}
  });
});

function syncSchemeButtons() {
  document.querySelectorAll('#schemes button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.scheme === state.scheme));
  });
  if (el.emptyText) {
    el.emptyText.innerHTML = '오른쪽에 무엇이든 적어.<br />' +
      (SCHEME_HINT[state.scheme] || SCHEME_HINT.hierarchy);
  }
}

document.querySelectorAll('#tools button').forEach((b) => {
  b.addEventListener('click', () => {
    const act = b.dataset.act;
    if (act === 'fit') fit();
    if (act === 'reset') {
      seed();
      state.fitted = false;
      try { localStorage.removeItem('loop:map'); } catch {}
    }
    if (act === 'pin') {
      state.pinMode = !state.pinMode;
      b.setAttribute('aria-pressed', String(state.pinMode));
    }
  });
});

function saveState() {
  try {
    localStorage.setItem('loop:map', JSON.stringify({
      seq: state.seq,
      scheme: state.scheme,
      nodes: [...state.nodes.values()].map((n) => ({
        id: n.id, label: n.label, parent: n.parent, role: n.role || '', kind: n.kind, sources: n.sources || [],
      })),
    }));
  } catch {}
}

function restoreState() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem('loop:map') || 'null'); } catch {}
  if (!data || !Array.isArray(data.nodes) || data.nodes.length < 2) return false;
  state.nodes.clear();
  el.nodes.innerHTML = '';
  el.edges.innerHTML = '';
  if (['hierarchy', 'concept', 'compare'].includes(data.scheme)) state.scheme = data.scheme;
  syncSchemeButtons();
  for (const n of data.nodes) {
    const node = {
      id: n.id, label: n.label, parent: n.parent || null, role: n.role || '', kind: n.kind || 'idea',
      x: 0, y: 0, tx: 0, ty: 0, pinned: false, el: null,
      sources: Array.isArray(n.sources) ? n.sources : [],
    };
    node.el = makeNodeEl(node);
    state.nodes.set(node.id, node);
  }
  if (!state.nodes.has('root')) return false;
  state.seq = Number(data.seq) || state.nodes.size;
  el.empty.classList.add('hide');
  layout();
  requestAnimationFrame(fit);
  return true;
}

/* applying changes */

function tokensOf(label) {
  return new Set(keys(String(label)));
}

// Verbs already present in the root label are not turned into nodes.
const META = new Set(['비교', '정리', '요약', '분석', '생각', '아이디어', '논의', '검토']);

function subsetOf(a, b) {
  if (!a.size || !b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

// Label containment decides the parent.
// An existing concept is not duplicated; a narrower or wider concept hangs under it.
// (If "car" exists and "car accident" arrives, it becomes a child, not a sibling.)
function resolveParent(label, proposed) {
  const nk = tokensOf(label);
  if (!nk.size) return { parent: proposed, merge: null };
  for (const n of state.nodes.values()) {
    const ek = tokensOf(n.label);
    if (!ek.size) continue;
    if (subsetOf(nk, ek) && subsetOf(ek, nk)) {
      if (n.parent === proposed) return { parent: null, merge: { id: n.id, text: label } };
      continue;
    }
    if (n.id === 'root') continue;
    if (subsetOf(ek, nk) || subsetOf(nk, ek)) return { parent: n.id, merge: null };
  }
  return { parent: proposed, merge: null };
}

function attachSource(node, src) {
  if (!node || !src) return;
  if (!node.sources) node.sources = [];
  if (node.sources.some((s) => s.where === src.where)) return;
  if (node.sources.length >= 6) return;
  node.sources.push({ kind: src.kind || 'chat', where: src.where || '', text: src.text || '' });
}

function applyDelta(delta, src) {
  const touched = [];
  const autoMerges = [];
  if (delta.root_label) {
    const r = state.nodes.get('root');
    if (r) { r.label = String(delta.root_label).slice(0, 40); touched.push(r); }
  }
  for (const a of delta.added || []) {
    if (!a || !a.id || !a.label) continue;
    if (state.nodes.has(a.id)) continue;
    if (META.has(String(a.label).trim())) continue;
    const res = resolveParent(a.label, state.nodes.has(a.parent_id) ? a.parent_id : 'root');
    if (res.merge) { autoMerges.push(res.merge); attachSource(state.nodes.get(res.merge.id), src); continue; }
    const parent = res.parent;
    const n = {
      id: a.id,
      label: String(a.label).slice(0, 40),
      parent,
      role: a.role || '',
      kind: a.kind === 'question' || a.kind === 'todo' ? a.kind : 'idea',
      x: state.nodes.get(parent) ? state.nodes.get(parent).x : 0,
      y: state.nodes.get(parent) ? state.nodes.get(parent).y : 0,
      tx: 0, ty: 0, pinned: false, el: null, sources: [],
    };
    attachSource(n, src);
    n.el = makeNodeEl(n);
    state.nodes.set(n.id, n);
    touched.push(n);
    const m = /^n(\d+)$/.exec(a.id);
    if (m) state.seq = Math.max(state.seq, Number(m[1]) + 1);
  }

  // moved is ignored. It stops the model from expressing "A is a B" as a parent move
  // and shaking the map. Structure only changes through additions and merges.

  for (const id of delta.removed || []) {
    const n = state.nodes.get(id);
    if (!n || n.id === 'root') continue;
    for (const c of childrenOf(id)) c.parent = n.parent || 'root';
    if (n.el) n.el.remove();
    if (n.edge) n.edge.remove();
    state.nodes.delete(id);
  }

  if (autoMerges.length) delta.merges = (delta.merges || []).concat(autoMerges);

  for (const g of delta.merges || []) {
    const node = state.nodes.get(g.id);
    if (node) { attachSource(node, src); pulse(node); }
  }

  for (const n of touched) pulse(n);
  el.empty.classList.add('hide');
  layout();
  saveState();
  if (touched.length) setTimeout(fitSoft, 60);
}

function updateStat() {
  el.statNodes.textContent = String(state.nodes.size);
}

/* local structurer */

const STOP = new Set(('그리고 그래서 하지만 그러나 또한 그게 이거 저거 그것 이것 저것 대한 위한 있는 없는 한다 했다 좀 더 제일 가장 매우 정말 진짜 같은 우리 내가 네가 것 수 때 등 및 그 이 저 왜 뭐 어떻게 무엇 대해 통해 정도 부분 경우 이제 그냥 계속 다시 그리고 또 혹시 일단 먼저 나는 너는 제가').split(' '));

const PARTICLES = ['으로서', '으로써', '에서는', '에게서', '이라고', '라는', '에서', '에게', '에는', '에도', '부터', '까지', '보다', '처럼', '만큼', '조차', '마저', '밖에', '이나', '라도', '과', '와', '은', '는', '이', '가', '을', '를', '에', '의', '도', '로', '만', '랑', '나', '께'];

function strip(token) {
  let t = token;
  for (let i = 0; i < 2; i++) {
    const p = PARTICLES.find((x) => t.length > x.length + 1 && t.endsWith(x));
    if (!p) break;
    t = t.slice(0, -p.length);
  }
  return t;
}

function keys(text) {
  const out = [];
  const raw = String(text).toLowerCase().replace(/[^0-9a-z가-힣\s]/g, ' ').split(/\s+/);
  for (const w of raw) {
    if (!w) continue;
    if (/^[0-9]+$/.test(w)) continue;
    const t = strip(w);
    if (t.length < 2) continue;
    if (STOP.has(t)) continue;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

function splitUnits(text) {
  return String(text)
    .split(/[\n。！？!?]+|(?<=[.])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

const NOUNISH = (t) => !/(는데|려면|되면|하면|하는|쓰는|모이는데|없다|있다|한다|한다)$/.test(t) && !/[는면데고지서야까]$/.test(t);

function labelOf(unit) {
  const toks = keys(unit);
  if (!toks.length) return unit.slice(0, 12);
  const picked = toks.filter(NOUNISH);
  const use = (picked.length ? picked : toks).slice(0, 2);
  let l = use.join(' ');
  if (l.length > 18) l = l.slice(0, 18);
  return l;
}

function kindOf(unit) {
  if (/[?？]|인가|일까|할까/.test(unit)) return 'question';
  if (/해야|할 것|체크|준비|마감|까지/.test(unit)) return 'todo';
  return 'idea';
}

function localStructure(text, snapshot) {
  const units = splitUnits(text);
  const nodes = snapshot.nodes.map((n) => ({ ...n }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const held = byId.get('root');
  let seq = snapshot.seq || 1;
  const added = [];
  const merges = [];
  let rootLabel = null;

  // When the map is empty and the root still holds the placeholder label, the first
  // sentence becomes the topic. Input after that becomes nodes.
  if (nodes.length === 1 && held && held.label === '생각' && units.length) {
    rootLabel = labelOf(units[0]);
    units.shift();
  }

  for (const u of units) {
    const toks = keys(u);
    if (!toks.length) continue;
    const label = labelOf(u);

    let best = null;
    let bestScore = 0;
    for (const n of nodes) {
      if (n.id === 'root') continue;
      if (n.label === label) { best = { exact: n }; break; }
      const t = keys(n.label);
      if (!t.length) continue;
      const shared = toks.filter((x) => t.includes(x)).length;
      const score = shared / Math.min(toks.length, 4);
      if (score > bestScore) { bestScore = score; best = { node: n, score }; }
    }
    if (best && best.exact) { merges.push({ id: best.exact.id, text: label }); continue; }
    if (label === (rootLabel || held.label)) continue;
    const node = {
      id: 'n' + seq++,
      label,
      parent_id: bestScore >= 0.34 && best.node ? best.node.id : 'root',
      kind: kindOf(u),
    };
    nodes.push({ ...node, parent: node.parent_id });
    byId.set(node.id, node);
    added.push(node);
  }

  const parts = [];
  if (added.length) parts.push(`${added.length}개 추가`);
  if (merges.length) parts.push(`${merges.length}개 기존 노드에 합침`);
  const notes = rootLabel ? `주제: ${rootLabel}` : '변경 없음';
  return {
    engine: 'local',
    notes,
    root_label: rootLabel,
    added, moved: [], removed: [], merges,
  };
}

/* model call */

function snapshot() {
  return {
    root_id: 'root',
    seq: state.seq,
    scheme: state.scheme,
    nodes: [...state.nodes.values()].map((n) => ({
      id: n.id, label: n.label, parent: n.parent || 'root', role: n.role || '', kind: n.kind || 'idea',
    })),
  };
}

async function askServer(text) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    const r = await fetch('/api/structure', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, map: snapshot(), scheme: state.scheme }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error('status ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/* conversation flow */

function pushUser(text) {
  const d = document.createElement('div');
  d.className = 'msg-user';
  d.textContent = text;
  el.log.appendChild(d);
  el.log.scrollTop = el.log.scrollHeight;
}

function pushSys(delta) {
  const d = document.createElement('div');
  d.className = 'msg-sys';
  const parts = [];
  if (delta.added && delta.added.length) {
    const names = delta.added.map((a) => a.label).slice(0, 3).join(', ');
    const more = delta.added.length > 3 ? ' 외 ' + (delta.added.length - 3) : '';
    parts.push(`${delta.added.length}개 추가: ${names}${more}`);
  }
  if (delta.moved && delta.moved.length) parts.push(`${delta.moved.length}개 이동`);
  if (delta.merges && delta.merges.length) parts.push(`${delta.merges.length}개 흡수`);
  if (delta.removed && delta.removed.length) parts.push(`${delta.removed.length}개 삭제`);
  d.innerHTML = '';
  const b = document.createElement('b');
  b.textContent = parts.join(', ') || '변경 없음';
  d.appendChild(b);
  if (delta.notes && delta.notes !== parts.join(', ') && delta.notes !== '변경 없음') {
    const s = document.createElement('span');
    s.className = 'chg';
    s.textContent = '  ' + String(delta.notes).slice(0, 200);
    d.appendChild(s);
  }
  el.log.appendChild(d);
  el.log.scrollTop = el.log.scrollHeight;
}

async function runStructure(text, src) {
  let delta;
  try {
    if (state.engine !== 'local') delta = await askServer(text);
    else delta = localStructure(text, snapshot());
  } catch (err) {
    el.status.textContent = '서버 실패, 로컬로';
    delta = localStructure(text, snapshot());
  }

  // If the model left root_label empty on the first input, replace the placeholder
  // with the real topic.
  const rootNode = state.nodes.get('root');
  if (rootNode && rootNode.label === '생각' && state.nodes.size === 1 && !delta.root_label) {
    const guess = labelOf(text);
    if (guess) delta.root_label = guess;
  }

  applyDelta(delta, src);
  return delta;
}

async function send(text) {
  const t = text.trim();
  if (!t || state.busy) return;
  state.busy = true;
  el.send.disabled = true;
  el.input.value = '';
  pushUser(t);
  el.status.textContent = '구조화 중';
  state.turn += 1;
  const src = { kind: 'chat', where: '대화 ' + state.turn, text: t.slice(0, 300) };
  const delta = await runStructure(t, src);
  pushSys(delta);
  el.status.textContent = '';
  state.busy = false;
  el.send.disabled = false;
}

/* files */

function pushSysText(text) {
  const d = document.createElement('div');
  d.className = 'msg-sys';
  const b = document.createElement('b');
  b.textContent = text;
  d.appendChild(b);
  el.log.appendChild(d);
  el.log.scrollTop = el.log.scrollHeight;
}

function chunkText(text, maxLen = 2200) {
  const paras = String(text).split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  let buf = [];
  let len = 0;
  let start = 0;
  paras.forEach((p, i) => {
    if (buf.length && len + p.length > maxLen) {
      chunks.push({ loc: '문단 ' + (start + 1) + '~' + i, text: buf.join('\n\n') });
      buf = [];
      len = 0;
      start = i;
    }
    if (p.length > maxLen) {
      for (let k = 0; k < p.length; k += maxLen) {
        chunks.push({ loc: '문단 ' + (i + 1), text: p.slice(k, k + maxLen) });
      }
      return;
    }
    buf.push(p);
    len += p.length;
  });
  if (buf.length) {
    chunks.push({ loc: '문단 ' + (start + 1) + '~' + paras.length, text: buf.join('\n\n') });
  }
  return chunks;
}

async function pdfPieces(file) {
  if (!window.pdfjsLib) throw new Error('pdf.js를 불러오지 못했다');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  const doc = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const pieces = [];
  const maxPage = Math.min(doc.numPages, 6);
  for (let i = 1; i <= maxPage; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const text = tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    for (const c of chunkText(text)) pieces.push({ loc: 'p.' + i + ' ' + c.loc, text: c.text });
  }
  return pieces.slice(0, 6);
}

async function processFile(file) {
  if (!file || state.busy) return;
  state.busy = true;
  el.send.disabled = true;
  el.fileNote.textContent = file.name;
  el.status.textContent = '읽는 중';
  let pieces = [];
  const name = file.name;
  try {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') {
      pieces = await pdfPieces(file);
    } else {
      const r = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'x-filename': encodeURIComponent(name), 'content-type': 'application/octet-stream' },
        body: await file.arrayBuffer(),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || ('http ' + r.status));
      }
      const j = await r.json();
      pieces = chunkText(j.text || '');
    }
  } catch (err) {
    pushSysText('파일을 읽지 못했다. ' + String(err.message || err));
    el.fileNote.textContent = '';
    el.status.textContent = '';
    state.busy = false;
    el.send.disabled = false;
    return;
  }

  if (!pieces.length) {
    pushSysText('파일에서 읽을 텍스트가 없다.');
    el.fileNote.textContent = '';
    el.status.textContent = '';
    state.busy = false;
    el.send.disabled = false;
    return;
  }

  let added = 0;
  let merged = 0;
  for (let i = 0; i < pieces.length; i++) {
    el.status.textContent = '반영 중 ' + (i + 1) + '/' + pieces.length;
    const p = pieces[i];
    const delta = await runStructure(p.text, { kind: 'file', where: name + ' ' + p.loc, text: p.text.slice(0, 300) });
    added += (delta.added || []).length;
    merged += (delta.merges || []).length;
  }
  pushSysText(name + ': ' + added + '개 추가, ' + merged + '개 흡수');
  el.fileNote.textContent = '';
  el.status.textContent = '';
  state.busy = false;
  el.send.disabled = false;
}

document.getElementById('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  send(el.input.value);
});

el.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send(el.input.value);
  }
});

el.attach.addEventListener('click', () => el.file.click());
el.file.addEventListener('change', async () => {
  const files = [...el.file.files];
  el.file.value = '';
  for (const f of files) await processFile(f);
});
el.sourceClose.addEventListener('click', closeSource);

el.canvas.addEventListener('dragover', (e) => { e.preventDefault(); });
el.canvas.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) processFile(f);
});

/* boot */

async function boot() {
  seed();
  try {
    const r = await fetch('/api/health');
    if (r.ok) {
      const h = await r.json();
      if (h.llm) {
        state.engine = 'llm';
        el.engine.textContent = h.model || 'llm';
        el.engine.classList.add('remote');
      } else {
        el.engine.textContent = 'local (키 없음)';
      }
    }
  } catch {
    el.engine.textContent = 'local (서버 없음)';
  }

  const params = new URLSearchParams(location.search);
  const demo = params.get('demo');
  if (!demo) restoreState();
  if (demo) {
    const useLlm = demo === 'llm' && state.engine === 'llm';
    if (!useLlm) {
      state.engine = 'local';
      el.engine.textContent = 'local (demo)';
      el.engine.classList.remove('remote');
    }
    const samples = useLlm
      ? [
        '학생회에 의견은 많은데 처리 구조가 없다. 건의가 어디로 가는지 아무도 모른다.',
        '선거 공약이 학기 중에 사라진다. 공약 진행 상황을 보여주는 대시보드가 필요하다.',
        '익명성이 보장되면 참여율이 올라갈까? 익명 참여와 실명 검증을 어떻게 같이 둘까.',
      ]
      : [
        '학생회에 의견은 많은데 처리 구조가 없다',
        '건의는 모이는데 어디로 가는지 아무도 모른다. 교무실과 학생회 사이 창구가 필요하다.',
        '선거 공약이 학기 중에 사라진다. 공약 진행 상황을 보여주는 대시보드가 필요하다.',
        '익명성이 보장되면 참여율이 올라갈까? 익명 참여와 실명 검증을 어떻게 같이 둘까.',
        '급식 만족도 조사를 매주 돌린다. 조사 결과가 반영되는지 아무도 모른다.',
        '참여율을 올리려면 마찰을 줄여야 한다. 이미 쓰는 카톡 채널에서 바로 의견을 받아야 한다.',
      ];
    for (const s of samples) {
      el.input.value = s;
      await send(s);
      await new Promise((res) => setTimeout(res, useLlm ? 600 : 260));
    }
    setTimeout(fit, 400);
  }
}

window.__mindloop = { state, send, localStructure, applyDelta, layout, snapshot, processFile, closeSource };

boot();
