import { LINES, STATIONS, lineById } from './stations.js';
import { CATEGORIES, PRICE_LABELS, PRICE_HINTS, STATUS } from './schema.js';
import { createMap } from './map.js';
import { connectSource } from './store-api.js';

const $ = (sel) => document.querySelector(sel);
const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null && c !== false) node.append(c);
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
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const state = {
  source: null,
  counts: {},
  station: null,
  line: '',
  category: '',
  showAll: false, // 篩選類型時，面板是否顯示這站全部店家
  editing: null, // 正在編輯的店家
};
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

// ---- 深淺色 ----
const THEMES = [
  { id: '', icon: '◐', label: '跟隨系統' },
  { id: 'light', icon: '☀', label: '淺色' },
  { id: 'dark', icon: '☾', label: '深色' },
];
const themeBtn = $('#theme-btn');
function applyTheme(id) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  if (t.id) document.documentElement.dataset.theme = t.id;
  else delete document.documentElement.dataset.theme;
  themeBtn.firstElementChild.textContent = t.icon;
  themeBtn.setAttribute('aria-label', `切換深淺色：目前${t.label}`);
  themeBtn.title = `深淺色：${t.label}`;
  try {
    if (t.id) localStorage.setItem('eatingmap.theme', t.id);
    else localStorage.removeItem('eatingmap.theme');
  } catch { /* 無法儲存就算了 */ }
}
themeBtn.addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme || '';
  const next = THEMES[(THEMES.findIndex((x) => x.id === cur) + 1) % THEMES.length];
  applyTheme(next.id);
  toast(`深淺色：${next.label}`);
});
applyTheme(document.documentElement.dataset.theme || '');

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

// ---- 類型篩選 ----
const cats = $('.cat-tabs');
for (const c of CATEGORIES) {
  const btn = h('button', { type: 'button', className: 'cat', textContent: c });
  btn.dataset.cat = c;
  btn.setAttribute('aria-pressed', 'false');
  cats.append(btn);
}
cats.addEventListener('click', async (e) => {
  const btn = e.target.closest('.cat');
  if (!btn) return;
  state.category = btn.dataset.cat;
  state.showAll = false;
  for (const b of cats.querySelectorAll('.cat')) b.setAttribute('aria-pressed', String(b === btn));
  map.setFiltering(Boolean(state.category));
  await refreshCounts();
  if (state.station) await renderStores();
});

// ---- 車站清單：選了路線就列該線全部車站，否則列有記錄的車站 ----
function renderList() {
  const list = $('#list');
  list.replaceChildren();
  const catText = state.category ? `「${state.category}」` : '記錄';
  let items;
  if (state.line) {
    const line = lineById(state.line);
    $('#list-title').textContent = `${line.name}（${line.stations.length} 站）`;
    items = line.stations.map(([code, name]) => ({ name, codes: [code] }));
  } else {
    $('#list-title').textContent = `有${catText}的車站`;
    items = Object.keys(state.counts)
      .filter((n) => STATIONS.has(n))
      .sort((a, b) => state.counts[b] - state.counts[a])
      .map((name) => ({ name, codes: STATIONS.get(name).codes }));
    if (!items.length) {
      const msg = state.category
        ? `還沒有${catText}的店。`
        : '還沒有任何記錄。點路線圖上的車站，新增第一家店吧！';
      list.append(h('li', { className: 'list-empty', textContent: msg }));
      return;
    }
  }
  for (const { name, codes } of items) {
    const n = state.counts[name] || 0;
    const btn = h('button', { type: 'button', className: `chip${state.category && !n ? ' dim' : ''}` },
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

// ---- 表單：類型、價位、評分、狀態 ----
const panel = $('#panel');
const form = $('#add-form');
for (const c of CATEGORIES) $('#f-category').append(h('option', { value: c, textContent: c }));
PRICE_LABELS.forEach((label, i) => {
  if (i) $('#f-price').append(h('option', { value: String(i), textContent: `${label}　${PRICE_HINTS[i]}` }));
});

const ratingInput = $('#f-rating');
const starBox = $('.stars');
for (let i = 1; i <= 5; i += 1) {
  const b = h('button', { type: 'button', className: 'star', textContent: '★' });
  b.dataset.value = String(i);
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', `${i} 顆星`);
  starBox.append(b);
}
starBox.append(h('span', { className: 'star-text', id: 'star-text' }));
function setRating(n) {
  ratingInput.value = String(n);
  for (const b of starBox.querySelectorAll('.star')) {
    const v = Number(b.dataset.value);
    b.classList.toggle('on', v <= n);
    b.setAttribute('aria-checked', String(v === n));
    b.tabIndex = v === Math.max(n, 1) ? 0 : -1;
  }
  $('#star-text').textContent = n ? `${n} 顆星` : '未評分';
}
starBox.addEventListener('click', (e) => {
  const b = e.target.closest('.star');
  if (!b) return;
  const v = Number(b.dataset.value);
  setRating(Number(ratingInput.value) === v ? 0 : v); // 再按一次同一顆就清除
});
starBox.addEventListener('keydown', (e) => {
  const cur = Number(ratingInput.value);
  let next = null;
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(5, cur + 1);
  if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(0, cur - 1);
  if (next === null) return;
  e.preventDefault();
  setRating(next);
  starBox.querySelector(`.star[data-value="${Math.max(next, 1)}"]`).focus();
});

const visitedInput = $('#f-visited');
visitedInput.max = today();
function syncStatus() {
  const visited = form.elements.status.value === 'visited';
  visitedInput.disabled = !visited;
  visitedInput.classList.toggle('muted', !visited);
}
form.addEventListener('change', (e) => {
  if (e.target.name === 'status') syncStatus();
});

function resetForm() {
  state.editing = null;
  form.reset();
  setRating(0);
  syncStatus();
  $('#form-title').textContent = '新增店家';
  $('#submit-btn').textContent = '新增店家';
  $('#cancel-edit').hidden = true;
  form.classList.remove('editing');
  $('#form-msg').textContent = '';
}

function startEdit(row) {
  state.editing = row;
  form.elements.name.value = row.name;
  form.elements.category.value = row.category || '';
  form.elements.price.value = String(row.price || 0);
  form.elements.note.value = row.note || '';
  form.elements.status.value = row.status || 'visited';
  visitedInput.value = row.visitedOn || '';
  setRating(row.rating || 0);
  syncStatus();
  $('#form-title').textContent = `編輯「${row.name}」`;
  $('#submit-btn').textContent = '儲存修改';
  $('#cancel-edit').hidden = false;
  form.classList.add('editing');
  $('#form-msg').textContent = '';
  $('.panel-body').scrollTo({ top: 0, behavior: 'smooth' });
  form.elements.name.focus({ preventScroll: true });
}
$('#cancel-edit').addEventListener('click', resetForm);

// ---- 車站面板 ----
async function selectStation(name, { pan = false } = {}) {
  const s = STATIONS.get(name);
  if (!s) return;
  if (state.station !== name) {
    state.showAll = false;
    resetForm();
  }
  state.station = name;
  map.setSelected(name);
  $('#panel-title').textContent = s.name;
  $('#panel-codes').replaceChildren(...s.codes.map(codeBadge));
  $('#panel-empty').hidden = true;
  form.hidden = false;
  panel.classList.add('open');
  // 先加上底部留白，頁面才有空間往上捲
  document.body.classList.add('sheet-open');
  if (isDesktop.matches) {
    if (pan) map.centerOn(name);
  } else {
    revealAboveSheet(name);
  }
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
  resetForm();
  map.setSelected(null);
}
$('#panel-close').addEventListener('click', closePanel);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && panel.classList.contains('open') && !e.target.closest('.search')) closePanel();
});

function starsText(n) {
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

function storeItem(r, station) {
  const link = h('a', { href: mapsUrl(station, r.name), target: '_blank', rel: 'noopener noreferrer', textContent: r.name });
  const visited = r.status !== 'want';
  const status = h('span', {
    className: `pill ${visited ? 'visited' : 'want'}`,
    textContent: visited ? `${STATUS.visited}${r.visitedOn ? ` ${r.visitedOn.replace(/-/g, '/')}` : ''}` : STATUS.want,
  });
  const meta = h('div', { className: 'meta' },
    status,
    r.rating ? h('span', { className: 'rating', textContent: starsText(r.rating), title: `${r.rating} 顆星` }) : null,
    r.price ? h('span', { className: 'price', textContent: PRICE_LABELS[r.price], title: PRICE_HINTS[r.price] }) : null,
    r.category ? h('span', { className: 'cat-tag', textContent: r.category }) : null);
  const edit = h('button', { type: 'button', className: 'act', textContent: '編輯' });
  edit.setAttribute('aria-label', `編輯 ${r.name}`);
  edit.addEventListener('click', () => startEdit(r));
  const del = h('button', { type: 'button', className: 'act del', textContent: '刪除' });
  del.setAttribute('aria-label', `刪除 ${r.name}`);
  del.addEventListener('click', () => removeStore(r, del));
  const li = h('li', { className: `store${state.editing?.id === r.id ? ' is-editing' : ''}` },
    h('div', { className: 'store-main' }, link, meta, r.note ? h('p', { className: 'note', textContent: r.note }) : null),
    h('div', { className: 'store-acts' }, edit, del));
  return li;
}

async function renderStores() {
  const station = state.station;
  const list = $('#stores');
  const note = $('#filter-note');
  let rows;
  try {
    rows = await state.source.list(station);
  } catch (err) {
    list.replaceChildren(h('li', { className: 'empty', textContent: err.message }));
    return;
  }
  if (station !== state.station) return; // 使用者已經換站
  list.replaceChildren();
  note.replaceChildren();
  note.hidden = true;

  let shown = rows;
  if (state.category && !state.showAll) {
    shown = rows.filter((r) => r.category === state.category);
    if (shown.length !== rows.length) {
      const toggle = h('button', { type: 'button', className: 'link-btn', textContent: `顯示這站全部 ${rows.length} 家` });
      toggle.addEventListener('click', () => { state.showAll = true; renderStores(); });
      note.append(h('span', { textContent: `只顯示「${state.category}」${shown.length} 家・` }), toggle);
      note.hidden = false;
    }
  } else if (state.category && state.showAll) {
    const toggle = h('button', { type: 'button', className: 'link-btn', textContent: `只看「${state.category}」` });
    toggle.addEventListener('click', () => { state.showAll = false; renderStores(); });
    note.append(h('span', { textContent: `顯示全部 ${rows.length} 家・` }), toggle);
    note.hidden = false;
  }

  if (!shown.length) {
    list.append(h('li', { className: 'empty', textContent: rows.length ? '這站沒有符合類型的店。' : '這站還沒有記錄，新增第一家吧。' }));
    return;
  }
  for (const r of shown) list.append(storeItem(r, station));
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
    if (state.editing?.id === row.id) resetForm();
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
  const submit = $('#submit-btn');
  const data = Object.fromEntries(new FormData(form));
  data.rating = Number(data.rating) || 0;
  data.price = Number(data.price) || 0;
  if (!data.visitedOn) data.visitedOn = '';
  if (!data.name.trim()) {
    msg.textContent = '請輸入店名';
    form.elements.name.focus();
    return;
  }
  submit.disabled = true;
  try {
    if (state.editing) {
      const row = await state.source.update(state.editing.id, data);
      toast(`已更新「${row.name}」`);
    } else {
      const row = await state.source.create({ ...data, station: state.station });
      toast(`已新增「${row.name}」`);
    }
    resetForm();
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
    state.counts = await state.source.counts(state.category);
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
  const a = h('a', { href: URL.createObjectURL(blob), download: `eatingmap-${today()}.json` });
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
  resetForm();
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
