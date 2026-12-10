import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.CBC_PREVIEW_PORT ?? 4322);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Puerto de pruebas inválido');
const out = fileURLToPath(new URL(`../../quality-artifacts/pruebas-definitivas/preview-${port}`, import.meta.url));
const env = { ...process.env, NODE_ENV: 'production', ASTRO_TELEMETRY_DISABLED: '1', PUBLIC_API_URL: `http://127.0.0.1:${port}/api` };
const astro = 'node_modules/astro/astro.js';
const result = spawnSync(process.execPath, [astro, 'build', '--outDir', out], { cwd, env, stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

const server = spawn(process.execPath, [astro, 'preview', '--outDir', out, '--host', '127.0.0.1', '--port', String(port)], { cwd, env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill());
server.on('error', error => { throw error; });
server.on('exit', (status, signal) => { process.exitCode = status ?? (signal ? 0 : 1); });
