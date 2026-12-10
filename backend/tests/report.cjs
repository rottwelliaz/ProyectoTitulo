const path = require('node:path');

const httpFiles = new Set(['access', 'password-policy', 'payment-proof-setting', 'professional-application-access']);

function classify(file, name) {
  const module = file?.replace(/\.test\.cjs$/, '');
  if (!module) return 'Configuración de la batería';
  const postgres = module.endsWith('-postgres') || /^(banking-privacy|appointment-notifications-timezone|block-duration-migration|password-change)$/.test(module);
  if (postgres) return /navegador/i.test(name) ? 'E2E con PostgreSQL' : 'Integración con PostgreSQL';

  const http = httpFiles.has(module) || /^(API|HTTP):/.test(name)
    || (module === 'security' && /rechaza algoritmo|límite concurrente|CORS permite/.test(name));
  return http ? 'API HTTP con datos simulados' : 'Unidad con dependencias controladas';
}

module.exports = async function* results(source) {
  for await (const event of source) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const test = event.data;
    if (test.details?.type === 'suite' && !test.skip && !test.todo) continue;

    const file = test.file ? path.relative(__dirname, test.file) : null;
    yield JSON.stringify({ file, line: test.line, name: test.name, kind: classify(file, test.name),
      status: test.skip ? 'omitida' : test.todo ? 'pendiente' : event.type === 'test:pass' ? 'aprobada' : 'fallida',
      durationMs: test.details?.duration_ms,
    }) + '\n';
  }
};

module.exports.classify = classify;
