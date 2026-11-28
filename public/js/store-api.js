// 店家資料來源：有後端就走 API，偵測不到（例如 GitHub Pages）就改用瀏覽器 localStorage。
// 兩種來源介面相同：list(station)、counts(category)、create(store)、update(id, patch)、remove(id)。
import { parseStore, withDefaults } from './schema.js';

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
    counts: (category = '') => request(`stores/counts${category ? `?category=${encodeURIComponent(category)}` : ''}`),
    create: (store) => request('stores', { method: 'POST', body: JSON.stringify(store) }),
    update: (id, patch) => request(`stores/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    remove: (id) => request(`stores/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}

const KEY = 'eatingmap.stores.v1';

function localSource() {
  const load = () => {
    try {
      const rows = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(rows) ? rows.map(withDefaults) : [];
    } catch {
      return [];
    }
  };
  const save = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));
  const isDup = (rows, s, exceptId) => rows.some((r) => r.id !== exceptId && r.station === s.station
    && r.name.toLowerCase() === s.name.toLowerCase());
  const now = () => new Date().toISOString();

  return {
    mode: 'local',
    async list(station) {
      return load().filter((r) => r.station === station).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    async counts(category = '') {
      const out = {};
      for (const r of load()) {
        if (category && r.category !== category) continue;
        out[r.station] = (out[r.station] || 0) + 1;
      }
      return out;
    },
    async create(input) {
      const store = parseStore(input);
      const rows = load();
      if (isDup(rows, store)) throw new Error('這一站已經有同名店家');
      const row = { id: crypto.randomUUID(), ...store, createdAt: now() };
      rows.push(row);
      save(rows);
      return row;
    },
    async update(id, patch) {
      const rows = load();
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) throw new Error('找不到這家店');
      const store = parseStore({ ...rows[i], ...patch, station: rows[i].station });
      if (isDup(rows, store, id)) throw new Error('這一站已經有同名店家');
      rows[i] = { ...rows[i], ...store, updatedAt: now() };
      save(rows);
      return rows[i];
    },
    async remove(id) {
      save(load().filter((r) => r.id !== id));
      return null;
    },
    exportJson() {
      return JSON.stringify({ app: 'eatingMap', version: 2, stores: load() }, null, 2);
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
          const store = parseStore(item || {});
          if (isDup(rows, store)) throw new Error('dup');
          rows.push({ id: crypto.randomUUID(), ...store, createdAt: typeof item.createdAt === 'string' ? item.createdAt : now() });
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
