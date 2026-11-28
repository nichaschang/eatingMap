import express from 'express';
import { assertStation, parseStore } from './validate.js';

const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function createApp({ repo, publicDir }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });

  const api = express.Router();
  api.use(express.json({ limit: '10kb' }));

  api.get('/health', async (req, res) => {
    await repo.ping();
    res.json({ ok: true });
  });

  api.get('/stores/counts', async (req, res) => {
    res.json(await repo.counts());
  });

  api.get('/stores', async (req, res) => {
    const station = assertStation(req.query.station);
    res.json(await repo.list(station));
  });

  api.post('/stores', async (req, res) => {
    const store = parseStore(req.body);
    res.status(201).json(await repo.create(store));
  });

  api.delete('/stores/:id', async (req, res) => {
    const ok = await repo.remove(req.params.id);
    if (!ok) return res.status(404).json({ error: '找不到這家店' });
    res.status(204).end();
  });

  api.use((req, res) => res.status(404).json({ error: '沒有這個 API' }));

  // Express 5 會把 async 錯誤送到這裡。
  api.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: '資料太大' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: '資料格式錯誤' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: '伺服器暫時無法處理，請稍後再試' });
  });

  app.use('/api', api);
  if (publicDir) app.use(express.static(publicDir));
  return app;
}
