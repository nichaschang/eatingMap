import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { connectMongo } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const {
  MONGO_URL = 'mongodb://localhost:27017',
  DB_NAME = 'eatingmap',
  PORT = '3000',
  PUBLIC_DIR = path.resolve(here, '../../public'),
} = process.env;

const repo = await connectMongo(MONGO_URL, DB_NAME);
const app = createApp({ repo, publicDir: PUBLIC_DIR });
const server = app.listen(Number(PORT), () => console.log(`eatingMap 已啟動：http://localhost:${PORT}`));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => repo.client.close().then(() => process.exit(0)));
  });
}
