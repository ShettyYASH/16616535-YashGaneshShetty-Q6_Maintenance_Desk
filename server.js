import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/http.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '0.0.0.0';
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'maintenance.db');

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Invalid PORT: ${process.env.PORT}`);
  process.exit(1);
}

const app = createApp({ dbPath });

try {
  const address = await app.listen(port, host);
  console.log('Unit-2 Maintenance Desk');
  console.log(`  URL        http://localhost:${address.port}`);
  console.log(`  LAN bind   ${address.host}:${address.port}`);
  console.log(`  Database   ${dbPath}`);
  console.log(`  Clock      ${app.clock.mode} (${app.service.nowIso()})`);
  console.log('  Demo PINs  Arun 1111 | Priya 2222 | Mohan 3333 | Plant Manager 4444');
} catch (error) {
  console.error('Failed to start server:', error.message);
  await app.close();
  process.exit(1);
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received — closing server and database.`);
  await app.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
