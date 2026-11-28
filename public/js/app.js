import { LINES, STATIONS, lineById } from './stations.js';
import { CATEGORIES } from './schema.js';
import { createMap } from './map.js';
import { connectSource } from './store-api.js';

const $ = (sel) => document.querySelector(sel);
const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) node.append(c);
  return node;
};
const codeBadge = (code) => {
  const line = lineById(code.replace(/\d.*$/, ''));
  const span = h('span', { className: 'code', textContent: code });
  span.style.setProperty('--c', line.color);
  span.style.setProperty('--t', line.text);
  return span;
};
const mapsUrl = (station, name) => {
  const where = station.endsWith('站') ? station : `${station}站`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} 捷運${where}`)}`;
};
const norm = (s) => s.replace(/臺/g, '台').replace(/\s+/g, '').toLowerCase();

const state = { source: null, counts: {}, station: null, line: '' };
const isDesktop = window.matchMedia('(min-width: 1024px)');

// ---- 提示訊息 ----
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---- 地圖 ----
const map = createMap($('#map'), { onSelect: (name) => selectStation(name) });

$('#zoom-in').addEventListener('click', () => map.zoomIn());
$('#zoom-out').addEventListener('click', () => map.zoomOut());
$('#zoom-fit').addEventListener('click', () => map.fitAll());

// ---- 路線分頁 ----
const tabs = $('.line-tabs');
for (const line of LINES) {
  const btn = h('button', { type: 'button', className: 'tab', title: line.name },
    h('span', { className: 'sw' }), line.name);
  btn.dataset.line = line.id;
  btn.setAttribute('aria-pressed', 'false');
  btn.style.setProperty('--c', line.color);
  tabs.append(btn);
}
tabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  state.line = btn.dataset.line;
  for (const b of tabs.querySelectorAll('.tab')) b.setAttribute('aria-pressed', String(b === btn));
  map.setLine(state.line);
  renderList();
});

// ---- 車站清單：選了路線就列該線全部車站，否則列有記錄的車站 ----
function renderList() {
  const list = $('#list');
  list.replaceChildren();
  let items;
  if (state.line) {
    const line = lineById(state.line);
    $('#list-title').textContent = `${line.name}（${line.stations.length} 站）`;
    items = line.stations.map(([code, name]) => ({ name, codes: [code] }));
  } else {
    $('#list-title').textContent = '有記錄的車站';
    items = Object.keys(state.counts)
      .filter((n) => STATIONS.has(n))
      .sort((a, b) => state.counts[b] - state.counts[a])
      .map((name) => ({ name, codes: STATIONS.get(name).codes }));
    if (!items.length) {
      list.append(h('li', { className: 'list-empty', textContent: '還沒有任何記錄。點路線圖上的車站，新增第一家店吧！' }));
      return;
    }
  }
  for (const { name, codes } of items) {
    const n = state.counts[name] || 0;
    const btn = h('button', { type: 'button', className: 'chip' },
      ...codes.map(codeBadge),
      h('span', { className: 'name', textContent: name }),
      n ? h('span', { className: 'count', textContent: String(n) }) : null);
    btn.dataset.name = name;
    if (name === state.station) btn.setAttribute('aria-current', 'true');
    list.append(h('li', {}, btn));
  }
}
$('#list').addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (btn) selectStation(btn.dataset.name, { pan: true });
});

// ---- 搜尋 ----
const search = $('#search');
const results = $('#search-results');
let active = -1;
const allStations = [...STATIONS.values()];

function closeResults() {
  results.hidden = true;
  search.setAttribute('aria-expanded', 'false');
  active = -1;
}
function renderResults() {
  const q = norm(search.value);
  results.replaceChildren();
  if (!q) return closeResults();
  const hits = allStations
    .filter((s) => norm(s.name).includes(q) || s.codes.some((c) => c.toLowerCase() === q))
    .sort((a, b) => norm(a.name).indexOf(q) - norm(b.name).indexOf(q) || a.name.length - b.name.length)
    .slice(0, 8);
  if (!hits.length) {
    results.append(h('li', { className: 'none', textContent: '找不到這個車站' }));
  }
  hits.forEach((s, i) => {
    const li = h('li', { id: `opt-${i}`, role: 'option' }, ...s.codes.map(codeBadge), h('span', { textContent: s.name }));
    li.dataset.name = s.name;
    li.setAttribute('aria-selected', 'false');
    results.append(li);
  });
  results.hidden = false;
  search.setAttribute('aria-expanded', 'true');
  active = -1;
}
function pick(name) {
  search.value = '';
  closeResults();
  search.blur();
  selectStation(name, { pan: true });
}
search.addEventListener('input', renderResults);
search.addEventListener('keydown', (e) => {
  const opts = [...results.querySelectorAll('[role="option"]')];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!opts.length) return;
    e.preventDefault();
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
    opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
    search.setAttribute('aria-activedescendant', opts[active].id);
  } else if (e.key === 'Enter') {
    const target = opts[Math.max(active, 0)];
    if (target) pick(target.dataset.name);
  } else if (e.key === 'Escape') {
    closeResults();
  }
});
results.addEventListener('click', (e) => {
  const li = e.target.closest('[role="option"]');
  if (li) pick(li.dataset.name);
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search')) closeResults();
});

// ---- 車站面板 ----
const panel = $('#panel');
const form = $('#add-form');
for (const c of CATEGORIES) $('#f-category').append(h('option', { value: c, textContent: c }));

async function selectStation(name, { pan = false } = {}) {
  const s = STATIONS.get(name);
  if (!s) return;
  state.station = name;
  map.setSelected(name);
  if (isDesktop.matches) {
    if (pan) map.centerOn(name);
  } else {
    revealAboveSheet(name);
  }
  $('#panel-title').textContent = s.name;
  $('#panel-codes').replaceChildren(...s.codes.map(codeBadge));
  $('#panel-empty').hidden = true;
  form.hidden = false;
  $('#form-msg').textContent = '';
  panel.classList.add('open');
  document.body.classList.add('sheet-open');
  for (const chip of document.querySelectorAll('.chip')) {
    chip.toggleAttribute('aria-current', chip.dataset.name === name);
  }
  await renderStores();
}

// 手機：底部面板會蓋住下半部，把地圖捲到頂端，並讓車站落在面板上方看得到的區域
function revealAboveSheet(name) {
  const card = document.querySelector('.map-card');
  const top = card.getBoundingClientRect().top + window.scrollY - 56 - 8;
  window.scrollTo({ top, behavior: 'smooth' });
  const visible = window.innerHeight * 0.38 - 56 - 8; // 面板最高占 62%
  const fy = Math.min(0.5, Math.max(0.15, visible / 2 / card.clientHeight));
  map.centerOn(name, 48 * 8, fy);
}

function closePanel() {
  panel.classList.remove('open');
  document.body.classList.remove('sheet-open');
  state.station = null;
  map.setSelected(null);
}
$('#panel-close').addEventListener('click', closePanel);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && panel.classList.contains('open') && !e.target.closest('.search')) closePanel();
});

async function renderStores() {
  const station = state.station;
  const list = $('#stores');
  let rows;
  try {
    rows = await state.source.list(station);
  } catch (err) {
    list.replaceChildren(h('li', { className: 'empty', textContent: err.message }));
    return;
  }
  if (station !== state.station) return; // 使用者已經換站
  list.replaceChildren();
  if (!rows.length) {
    list.append(h('li', { className: 'empty', textContent: '這站還沒有記錄，新增第一家吧。' }));
    return;
  }
  for (const r of rows) {
    // 一律用 textContent／屬性設定，不拼 HTML 字串
    const link = h('a', { href: mapsUrl(station, r.name), target: '_blank', rel: 'noopener noreferrer', textContent: r.name });
    const meta = h('div', { className: 'meta' },
      r.category ? h('span', { className: 'cat', textContent: r.category }) : null,
      r.note || '');
    const del = h('button', { type: 'button', className: 'del', textContent: '刪除' });
    del.setAttribute('aria-label', `刪除 ${r.name}`);
    del.addEventListener('click', () => removeStore(r, del));
    list.append(h('li', { className: 'store' }, link, del, (r.category || r.note) ? meta : null));
  }
}

// 刪除要按兩下確認（第一下變紅色「確定？」，3 秒內再按才刪）
async function removeStore(row, btn) {
  if (!btn.classList.contains('confirm')) {
    btn.classList.add('confirm');
    btn.textContent = '確定？';
    setTimeout(() => {
      btn.classList.remove('confirm');
      btn.textContent = '刪除';
    }, 3000);
    return;
  }
  try {
    await state.source.remove(row.id);
    toast(`已刪除「${row.name}」`);
    await refreshCounts();
    await renderStores();
  } catch (err) {
    toast(err.message);
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#form-msg');
  const submit = form.querySelector('button[type="submit"]');
  const data = Object.fromEntries(new FormData(form));
  if (!data.name.trim()) {
    msg.textContent = '請輸入店名';
    $('#f-name').focus();
    return;
  }
  submit.disabled = true;
  try {
    const row = await state.source.create({ ...data, station: state.station });
    form.reset();
    msg.textContent = '';
    toast(`已新增「${row.name}」`);
    await refreshCounts();
    await renderStores();
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    submit.disabled = false;
  }
});

async function refreshCounts() {
  try {
    state.counts = await state.source.counts();
  } catch {
    state.counts = {};
  }
  map.setCounts(state.counts);
  renderList();
}

// ---- 示範模式的匯出／匯入 ----
const menuBtn = $('#menu-btn');
const menu = $('#menu');
menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
  menuBtn.setAttribute('aria-expanded', String(!menu.hidden));
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#menu')) {
    menu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  }
});
$('#export-btn').addEventListener('click', () => {
  const blob = new Blob([state.source.exportJson()], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `eatingmap-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
  menu.hidden = true;
});
$('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  menu.hidden = true;
  if (!file) return;
  try {
    const { added, skipped } = state.source.importJson(await file.text());
    toast(`匯入 ${added} 筆${skipped ? `，略過 ${skipped} 筆（重複或格式不符）` : ''}`);
    await refreshCounts();
    if (state.station) await renderStores();
  } catch {
    toast('這不是 eatingMap 的備份檔');
  }
});

// ---- 啟動 ----
async function init() {
  if (isDesktop.matches) map.fitAll();
  else map.centerOn('台北車站', 48 * 9);
  state.source = await connectSource();
  if (state.source.mode === 'local') {
    const mode = $('#mode');
    mode.textContent = '示範模式';
    mode.title = '沒有連上伺服器，資料只存在這個瀏覽器裡，可從右上選單匯出備份';
    mode.hidden = false;
    menuBtn.hidden = false;
  }
  await refreshCounts();
}
init();
