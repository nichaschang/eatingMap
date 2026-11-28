// 自繪捷運路線示意圖：SVG 繪製＋拖曳、雙指縮放、滾輪縮放。
import { LINES, STATIONS } from './stations.js';

const NS = 'http://www.w3.org/2000/svg';
const U = 48; // 一格的像素
const PAD = 90;

const el = (tag, attrs = {}, parent) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
};

const px = (s) => [s.x * U, s.y * U];

const LABEL = {
  r: { dx: 12, dy: 4, anchor: 'start' },
  l: { dx: -12, dy: 4, anchor: 'end' },
  t: { dx: 0, dy: -12, anchor: 'middle' },
  b: { dx: 0, dy: 20, anchor: 'middle' },
  tr: { dx: 9, dy: -9, anchor: 'start' },
  tl: { dx: -9, dy: -9, anchor: 'end' },
  br: { dx: 9, dy: 19, anchor: 'start' },
  bl: { dx: -9, dy: 19, anchor: 'end' },
};

export function createMap(svg, { onSelect }) {
  const all = [...STATIONS.values()];
  const xs = all.map((s) => s.x * U);
  const ys = all.map((s) => s.y * U);
  const world = {
    x: Math.min(...xs) - PAD,
    y: Math.min(...ys) - PAD,
    w: Math.max(...xs) - Math.min(...xs) + PAD * 2,
    h: Math.max(...ys) - Math.min(...ys) + PAD * 2,
  };
  let view = { ...world };

  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', '捷運路線示意圖，可拖曳與縮放，點車站查看美食');
  const root = el('g', {}, svg);
  const linesLayer = el('g', { class: 'lines' }, root);
  const stationLayer = el('g', { class: 'stations' }, root);

  // 路線
  const lineGroups = new Map();
  for (const line of LINES) {
    const g = el('g', { class: 'line', 'data-line': line.id }, linesLayer);
    for (const path of line.paths) {
      const pts = path.map((n) => px(STATIONS.get(n)).join(',')).join(' ');
      el('polyline', { points: pts, stroke: line.color, class: 'line-path' }, g);
    }
    // 端點標上路線代號
    const degree = {};
    for (const p of line.paths) p.forEach((n, i) => { degree[n] = (degree[n] || 0) + (i === 0 || i === p.length - 1 ? 1 : 2); });
    // 只標主線與較長支線的端點；新北投、小碧潭這種一站支線不標
    const ends = line.paths.filter((p) => p.length > 2)
      .flatMap((p) => [[p[0], p[1]], [p[p.length - 1], p[p.length - 2]]]);
    for (const [name, nextName] of ends) {
      const s = STATIONS.get(name);
      if (degree[name] !== 1 || s.lines.length > 1) continue;
      const [x, y] = px(s);
      const [nx, ny] = px(STATIONS.get(nextName));
      const len = Math.hypot(x - nx, y - ny) || 1;
      const bx = x + ((x - nx) / len) * 30 - 13;
      const by = y + ((y - ny) / len) * 30 - 9;
      const tag = el('g', { class: 'line-tag', 'aria-hidden': 'true' }, g);
      el('rect', { x: bx, y: by, width: 26, height: 18, rx: 5, fill: line.color }, tag);
      const t = el('text', { x: bx + 13, y: by + 13, 'text-anchor': 'middle', fill: line.text }, tag);
      t.textContent = line.id;
    }
    lineGroups.set(line.id, g);
  }

  // 車站
  const nodes = new Map();
  for (const s of all) {
    const [x, y] = px(s);
    const g = el('g', {
      class: `station${s.lines.length > 1 ? ' transfer' : ''}`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${s.name}（${s.codes.join('、')}）`,
      'data-name': s.name,
    }, stationLayer);
    el('circle', { cx: x, cy: y, r: 18, class: 'hit' }, g);
    el('circle', { cx: x, cy: y, r: 13, class: 'ring' }, g);
    if (s.lines.length > 1) {
      el('circle', { cx: x, cy: y, r: 8, class: 'dot' }, g);
    } else {
      const color = LINES.find((l) => l.id === s.lines[0]).color;
      el('circle', { cx: x, cy: y, r: 6, class: 'dot', stroke: color }, g);
    }
    const lab = LABEL[s.label];
    const text = el('text', { x: x + lab.dx, y: y + lab.dy, 'text-anchor': lab.anchor, class: 'label' }, g);
    text.textContent = s.name;
    // 店家數徽章放在與站名相反的那一側，避免蓋到字
    const [bx, by] = { r: [-10, -10], tr: [-10, -10], br: [-10, -10], l: [10, -10], tl: [10, -10], bl: [10, -10], t: [10, 10], b: [10, -10] }[s.label];
    const badge = el('g', { class: 'badge', transform: `translate(${x + bx} ${y + by})` }, g);
    el('circle', { r: 8 }, badge);
    el('text', { y: 3.5, 'text-anchor': 'middle' }, badge);
    nodes.set(s.name, { g, badge, s });
  }

  // ---- 視窗（viewBox）控制 ----
  const apply = () => {
    if (![view.x, view.y, view.w, view.h].every(Number.isFinite)) return;
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  };
  const aspect = () => (svg.clientWidth && svg.clientHeight ? svg.clientWidth / svg.clientHeight : 1);
  const minW = U * 5;
  const maxW = () => Math.max(world.w, world.h * aspect()) * 1.1;

  function clamp() {
    view.w = Math.min(Math.max(view.w, minW), maxW());
    view.h = view.w / aspect();
    // 至少留一部分地圖在畫面內
    const cx = view.x + view.w / 2;
    const cy = view.y + view.h / 2;
    const nx = Math.min(Math.max(cx, world.x), world.x + world.w);
    const ny = Math.min(Math.max(cy, world.y), world.y + world.h);
    view.x = nx - view.w / 2;
    view.y = ny - view.h / 2;
    apply();
  }

  function zoomAt(factor, fx = view.x + view.w / 2, fy = view.y + view.h / 2) {
    const w = Math.min(Math.max(view.w * factor, minW), maxW());
    const k = w / view.w;
    view = { x: fx - (fx - view.x) * k, y: fy - (fy - view.y) * k, w, h: w / aspect() };
    clamp();
  }

  function fitAll() {
    const a = aspect();
    const w = Math.max(world.w, world.h * a);
    view = { x: world.x + world.w / 2 - w / 2, y: world.y + world.h / 2 - w / a / 2, w, h: w / a };
    apply();
  }

  // fy：車站要放在地圖高度的哪個比例（0 = 頂端，0.5 = 正中）
  function centerOn(name, width, fy = 0.5) {
    const s = STATIONS.get(name);
    if (!s) return;
    const [x, y] = px(s);
    const w = width ?? Math.min(view.w, U * 10);
    const h = w / aspect();
    view = { x: x - w / 2, y: y - h * fy, w, h };
    apply();
  }

  const toWorld = (clientX, clientY) => {
    const r = svg.getBoundingClientRect();
    return [view.x + ((clientX - r.left) / r.width) * view.w, view.y + ((clientY - r.top) / r.height) * view.h];
  };

  // 拖曳與雙指縮放
  const pointers = new Map();
  let moved = 0;
  let pinch = null;

  svg.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) moved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), w: view.w };
    }
  });

  svg.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, cur);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const [fx, fy] = toWorld((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoomAt((pinch.w * (pinch.dist / Math.max(dist, 1))) / view.w, fx, fy);
      moved = Infinity;
      return;
    }
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6) {
      if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);
      const r = svg.getBoundingClientRect();
      view.x -= (dx / r.width) * view.w;
      view.y -= (dy / r.height) * view.h;
      clamp();
      svg.classList.add('dragging');
    }
  });

  const release = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) svg.classList.remove('dragging');
  };
  svg.addEventListener('pointerup', release);
  svg.addEventListener('pointercancel', release);

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [fx, fy] = toWorld(e.clientX, e.clientY);
    zoomAt(Math.exp(e.deltaY * 0.0015), fx, fy);
  }, { passive: false });

  // 點選車站（拖曳時不觸發）
  svg.addEventListener('click', (e) => {
    if (moved > 6) return;
    const g = e.target.closest('.station');
    if (g) onSelect(g.dataset.name);
  });
  svg.addEventListener('keydown', (e) => {
    const g = e.target.closest('.station');
    if (g && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onSelect(g.dataset.name);
    }
  });

  new ResizeObserver(() => clamp()).observe(svg);

  return {
    fitAll,
    centerOn,
    zoomIn: () => zoomAt(1 / 1.4),
    zoomOut: () => zoomAt(1.4),
    setSelected(name) {
      for (const { g, s } of nodes.values()) g.classList.toggle('selected', s.name === name);
    },
    setFiltering(on) {
      svg.classList.toggle('filtering', on);
    },
    setLine(id) {
      svg.classList.toggle('focus-line', Boolean(id));
      for (const [lid, g] of lineGroups) g.classList.toggle('active', lid === id);
      for (const { g, s } of nodes.values()) g.classList.toggle('on-line', Boolean(id) && s.lines.includes(id));
    },
    setCounts(counts) {
      for (const { g, badge, s } of nodes.values()) {
        const n = counts[s.name] || 0;
        g.classList.toggle('has-stores', n > 0);
        badge.querySelector('text').textContent = n > 99 ? '99+' : String(n);
      }
    },
  };
}
