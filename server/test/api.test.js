import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { DuplicateError } from '../src/db.js';

// 記憶體版 repo，介面與 connectMongo 回傳的相同。
function memoryRepo() {
  const rows = [];
  let seq = 0;
  return {
    async ping() {},
    async list(station) { return rows.filter((r) => r.station === station); },
    async counts(category) {
      return rows
        .filter((r) => !category || r.category === category)
        .reduce((acc, r) => ({ ...acc, [r.station]: (acc[r.station] || 0) + 1 }), {});
    },
    async get(id) { return rows.find((r) => r.id === id) || null; },
    async update(id, store) {
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) return null;
      if (rows.some((r) => r.id !== id && r.station === store.station && r.nameKey === store.nameKey)) throw new DuplicateError();
      rows[i] = { ...rows[i], ...store };
      return rows[i];
    },
    async create(store) {
      if (rows.some((r) => r.station === store.station && r.nameKey === store.nameKey)) throw new DuplicateError();
      const row = { id: String(++seq), ...store, createdAt: new Date() };
      rows.push(row);
      return row;
    },
    async remove(id) {
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) return false;
      rows.splice(i, 1);
      return true;
    },
  };
}

let server;
let base;
before(async () => {
  server = createApp({ repo: memoryRepo() }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

const post = (body) => fetch(`${base}/stores`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

test('新增後可以查到，轉乘站共用同一份清單', async () => {
  const res = await post({ station: '台北車站', name: '  牛肉麵   老店 ', category: '麵食', note: '' });
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(created.name, '牛肉麵 老店');

  const list = await (await fetch(`${base}/stores?station=${encodeURIComponent('台北車站')}`)).json();
  assert.deepEqual(list.map((s) => s.name), ['牛肉麵 老店']);

  const counts = await (await fetch(`${base}/stores/counts`)).json();
  assert.equal(counts['台北車站'], 1);
});

test('同站同名（不分大小寫）回 409', async () => {
  await post({ station: '西門', name: 'Ice Monster' });
  const res = await post({ station: '西門', name: 'ice monster' });
  assert.equal(res.status, 409);
});

test('驗證：不存在的站、空店名、太長、類型錯誤都回 400', async () => {
  for (const body of [
    { station: '不存在站', name: 'A' },
    { station: '中山', name: '   ' },
    { station: '中山', name: 'x'.repeat(41) },
    { station: '中山', name: 'A', category: '駭客' },
    { station: '中山', name: 'A', note: 'x'.repeat(201) },
  ]) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok((await res.json()).error);
  }
});

test('壞掉的 JSON 回 400，太大的 body 回 413', async () => {
  assert.equal((await post('{bad')).status, 400);
  assert.equal((await post({ station: '中山', name: 'A', note: 'x'.repeat(20000) })).status, 413);
});

test('查詢缺少 station 參數不會讓伺服器掛掉', async () => {
  const res = await fetch(`${base}/stores`);
  assert.equal(res.status, 400);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

test('含 HTML 的店名原樣存成文字（由前端用 textContent 顯示）', async () => {
  const name = '<img src=x onerror=alert(1)>';
  const res = await post({ station: '公館', name });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).name, name);
});

test('刪除：存在回 204，不存在回 404', async () => {
  const { id } = await (await post({ station: '大安', name: '豆花' })).json();
  assert.equal((await fetch(`${base}/stores/${id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(`${base}/stores/${id}`, { method: 'DELETE' })).status, 404);
});

test('回應帶安全標頭', async () => {
  const res = await fetch(`${base}/health`);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-powered-by'), null);
});

const patch = (id, body) => fetch(`${base}/stores/${id}`, {
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

test('新欄位：預設去過、未評分；去過才保留日期', async () => {
  const a = await (await post({ station: '劍潭', name: '大餅包小餅' })).json();
  assert.equal(a.status, 'visited');
  assert.equal(a.rating, 0);
  assert.equal(a.price, 0);
  const b = await (await post({ station: '劍潭', name: '豪大雞排', status: 'want', visitedOn: '2026-01-02', rating: 4, price: 1 })).json();
  assert.equal(b.status, 'want');
  assert.equal(b.visitedOn, '');
  assert.equal(b.rating, 4);
});

test('新欄位驗證：評分、價位、狀態、日期不合規回 400', async () => {
  for (const extra of [{ rating: 6 }, { rating: 2.5 }, { price: 5 }, { price: -1 }, { status: 'maybe' }, { visitedOn: '2026-02-30' }, { visitedOn: 'yesterday' }]) {
    const res = await post({ station: '圓山', name: `X${JSON.stringify(extra)}`.slice(0, 30), ...extra });
    assert.equal(res.status, 400, JSON.stringify(extra));
  }
});

test('PATCH 部分更新：只改給的欄位，車站不能改', async () => {
  const { id } = await (await post({ station: '東門', name: '小籠包', category: '小吃', note: '排隊' })).json();
  const res = await patch(id, { rating: 5, price: 2, station: '西門', visitedOn: '2026-11-01' });
  assert.equal(res.status, 200);
  const row = await res.json();
  assert.equal(row.station, '東門');
  assert.equal(row.note, '排隊');
  assert.equal(row.rating, 5);
  assert.equal(row.visitedOn, '2026-11-01');
});

test('PATCH：改成同站已有的店名回 409，不存在回 404，壞資料回 400', async () => {
  await post({ station: '古亭', name: '甲店' });
  const { id } = await (await post({ station: '古亭', name: '乙店' })).json();
  assert.equal((await patch(id, { name: '甲店' })).status, 409);
  assert.equal((await patch(id, { name: '' })).status, 400);
  assert.equal((await patch('nope', { name: 'A' })).status, 404);
});

test('依類型統計：只算符合類型的店，未知類型視同全部', async () => {
  await post({ station: '永春', name: '麵1', category: '麵食' });
  await post({ station: '永春', name: '飯1', category: '飯類' });
  const noodles = await (await fetch(`${base}/stores/counts?category=${encodeURIComponent('麵食')}`)).json();
  assert.equal(noodles['永春'], 1);
  assert.equal(noodles['公館'], undefined);
  const all = await (await fetch(`${base}/stores/counts?category=x`)).json();
  assert.equal(all['永春'], 2);
});
