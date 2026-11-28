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
    async counts() {
      return rows.reduce((acc, r) => ({ ...acc, [r.station]: (acc[r.station] || 0) + 1 }), {});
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
