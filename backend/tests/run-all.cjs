const { spawn, spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readdirSync, readFileSync } = require('node:fs');
const { createServer } = require('node:net');
const { join, relative, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const backend = join(__dirname, '..');
const root = join(backend, '..');
const artifacts = join(root, 'quality-artifacts', 'pruebas-definitivas');
const host = '127.0.0.1';
const user = 'cbc_test';
const names = { SCHEDULE: 'schedule_tests', APPOINTMENT_MAIL: 'appointment_mail_tests_cbc', GEOLOCATION: 'geolocation_tests', PASSWORD: 'password_change_tests_cbc' };
const windows = process.platform === 'win32';
const localEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:PG|SMTP_|.*TEST_DATABASE_URL$|DATABASE_URL$)/i.test(key)));
Object.assign(localEnv, { NODE_ENV: 'test', MAIL_ENABLED: 'false', CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' });

function command(program, args, options = {}) {
  const result = spawnSync(program, args, { cwd: root, env: localEnv, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} terminó con ${result.status ?? result.signal}`);
}

async function freePort() {
  const sockets = createServer();
  return new Promise((done, fail) => {
    sockets.once('error', fail);
    sockets.listen(0, host, () => {
      const { port } = sockets.address();
      sockets.close(error => error ? fail(error) : done(port));
    });
  });
}

async function ready(child, check, attempts) {
  for (let i = 0; i < attempts && child.exitCode === null && child.signalCode === null; i++) {
    if (await check()) return;
    await wait(250);
  }
  throw new Error('No se inició el servicio aislado de pruebas');
}

async function main() {
  const files = readdirSync(__dirname).filter(file => file.endsWith('.test.cjs')).sort();
  const requested = process.argv.slice(2);
  if (requested.some(file => !files.includes(file))) throw new Error('Indica nombres de archivos .test.cjs del directorio backend/tests.');
  const tests = (requested.length ? [...new Set(requested)] : files).map(file => resolve(__dirname, file));
  const found = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' });
  const pgBin = process.env.CBC_PG_BIN || found.stdout?.trim() || (windows ? 'C:/Program Files/PostgreSQL/17/bin' : '');
  if (!pgBin) throw new Error('Configura CBC_PG_BIN con el directorio de los binarios PostgreSQL.');
  const pg = name => join(pgBin, windows ? `${name}.exe` : name);
  mkdirSync(artifacts, { recursive: true });
  const folder = mkdtempSync(join(artifacts, 'postgres-'));
  const data = relative(root, join(folder, 'pg'));
  const dbPort = await freePort();
  let webPort = await freePort();
  while (webPort === dbPort) webPort = await freePort();
  const frontend = `http://${host}:${webPort}`;
  const connect = ['-h', host, '-p', String(dbPort), '-U', user];
  const url = name => `postgresql://${user}@${host}:${dbPort}/${name}`;
  command(pg('initdb'), ['-D', data, '-U', user, '--auth=trust', '--encoding=UTF8', '--locale=C']);
  const db = spawn(pg('postgres'), ['-D', data, '-h', host, '-p', String(dbPort)], { cwd: root, env: localEnv, stdio: 'ignore' });
  const preview = spawn(process.execPath, [join(root, 'Frontend', 'tests', 'serve-preview.mjs')], {
    cwd: root, env: { ...localEnv, CBC_PREVIEW_PORT: String(webPort) }, stdio: 'inherit',
  });
  const killPreview = () => {
    if (preview.exitCode !== null || preview.signalCode !== null) return;
    // Windows does not forward SIGTERM to grandchildren.
    if (windows && preview.pid) spawnSync('taskkill.exe', ['/PID', String(preview.pid), '/T', '/F'], { stdio: 'ignore' });
    else preview.kill();
  };
  try {
    await ready(db, () => spawnSync(pg('pg_isready'), connect, { stdio: 'ignore', env: localEnv }).status === 0, 80);
    for (const name of Object.values(names)) {
      command(pg('createdb'), [...connect, '-w', name]);
      if (name !== names.GEOLOCATION) command(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
        cwd: backend, env: { ...localEnv, DATABASE_URL: url(name) },
      });
    }
    await ready(preview, () => fetch(frontend, { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false), 1200);
    const env = { ...localEnv, DATABASE_URL: url(names.SCHEDULE), PSQL_PATH: pg('psql') };
    for (const [name, database] of Object.entries(names)) env[`${name}_TEST_DATABASE_URL`] = url(database);
    for (const name of ['CALENDAR_TEST_FRONTEND_URL', 'PASSWORD_TEST_FRONTEND_URL', 'WEEK_SETTINGS_FRONTEND_URL']) env[name] = frontend;
    const report = process.env.CBC_BACKEND_REPORT ? resolve(process.env.CBC_BACKEND_REPORT) : join(folder, 'backend.ndjson');
    command(process.execPath, ['--test', '--test-concurrency=2', '--test-reporter=tap', '--test-reporter-destination=stdout',
      '--test-reporter=./tests/report.cjs', `--test-reporter-destination=${report}`, ...tests], { cwd: backend, env });
    const completed = readFileSync(report, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    if (!completed.length || completed.some(test => test.status !== 'aprobada')) {
      throw new Error(`La batería requiere casos aprobados y ninguna omisión. Consulta ${report}`);
    }
  } finally {
    killPreview();
    if (db.exitCode === null && db.signalCode === null) spawnSync(pg('pg_ctl'), ['-D', data, '-w', '-m', 'fast', 'stop'], { cwd: root, env: localEnv, stdio: 'ignore' });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
