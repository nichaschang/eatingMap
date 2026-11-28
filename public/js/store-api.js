// 店家資料來源：有後端就走 API，偵測不到（例如 GitHub Pages）就改用瀏覽器 localStorage。
import { CATEGORIES, LIMITS } from './schema.js';
import { STATION_NAMES } from './stations.js';

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

async function request(path, options = {}) {
  const res = await fetch(`api/${path}`, {
    ...options,
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '連線失敗，請稍後再試');
  return data;
}

function apiSource() {
  return {
    mode: 'api',
    list: (station) => request(`stores?station=${encodeURIComponent(station)}`),
    counts: () => request('stores/counts'),
    create: (store) => request('stores', { method: 'POST', body: JSON.stringify(store) }),
    remove: (id) => request(`stores/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}

const KEY = 'eatingmap.stores.v1';

function localSource() {
  const load = () => {
    try {
      const rows = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  };
  const save = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));

  // 與後端 parseStore 相同的規則。
  const parse = (input) => {
    const station = input.station;
    const name = clean(input.name);
    const category = clean(input.category);
    const note = clean(input.note);
    if (!STATION_NAMES.has(station)) throw new Error('找不到這個車站');
    if (!name) throw new Error('請輸入店名');
    if (name.length > LIMITS.name) throw new Error(`店名最多 ${LIMITS.name} 個字`);
    if (category && !CATEGORIES.includes(category)) throw new Error('類型不在選項內');
    if (note.length > LIMITS.note) throw new Error(`備註最多 ${LIMITS.note} 個字`);
    return { station, name, category, note };
  };
  const isDup = (rows, s) => rows.some((r) => r.station === s.station && r.name.toLowerCase() === s.name.toLowerCase());

  return {
    mode: 'local',
    async list(station) {
      return load().filter((r) => r.station === station).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    async counts() {
      const out = {};
      for (const r of load()) out[r.station] = (out[r.station] || 0) + 1;
      return out;
    },
    async create(input) {
      const store = parse(input);
      const rows = load();
      if (isDup(rows, store)) throw new Error('這一站已經有同名店家');
      const row = { id: crypto.randomUUID(), ...store, createdAt: new Date().toISOString() };
      rows.push(row);
      save(rows);
      return row;
    },
    async remove(id) {
      save(load().filter((r) => r.id !== id));
      return null;
    },
    exportJson() {
      return JSON.stringify({ app: 'eatingMap', version: 1, stores: load() }, null, 2);
    },
    // 匯入時逐筆驗證，略過不合規或重複的資料，回傳新增與略過筆數。
    importJson(text) {
      const data = JSON.parse(text);
      const incoming = Array.isArray(data) ? data : data?.stores;
      if (!Array.isArray(incoming)) throw new Error('檔案格式不對');
      const rows = load();
      let added = 0;
      let skipped = 0;
      for (const item of incoming) {
        try {
          const store = parse(item || {});
          if (isDup(rows, store)) throw new Error('dup');
          rows.push({ id: crypto.randomUUID(), ...store, createdAt: new Date().toISOString() });
          added += 1;
        } catch {
          skipped += 1;
        }
      }
      save(rows);
      return { added, skipped };
    },
  };
}

export async function connectSource() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch('api/health', { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(timer);
    const body = await res.json();
    if (res.ok && body.ok) return apiSource();
  } catch {
    // 沒有後端：改用示範模式
  }
  return localSource();
}
