import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({
 ...config, workers:1,
 testMatch:/(?:audit-20261127-(?:core|extra-.*|recheck)|booking-direct-flow|geolocation|navigation|password-recovery|professional-panel|reviews|users-availability|messages-layout|notifications|public-security)\.spec\.ts/,
 projects:[{name:'firefox',use:{browserName:'firefox'}}],
 grep:[/geometry (1366|390)/,/sidebar reachable (1366|390)/,/axe (original \/login|light \/resena|dark \/perfil-profesional)/,/theme live cycle/,/theme preference survives/,/review stars keyboard/,/modal keyboard/,/map keyboard/,/Invitado:/,/^(cliente|barbero|admin): .* (permitida|denegada)/,/Login .*retorno/,/404 personalizada/,/selección libre:/,/cancelación .*light, bloque de 30/,/servicios completos/,/vistas diaria, semanal/,/perfil, fotografía y lugar/,/reseña 390px/,/confirmación positiva/,/respuesta negativa/,/perfil público muestra promedio/,/no solicita ubicación/,/denied: mapa manual/,/API nativa/,/crear establecimiento/,/restablecimiento 390px/,/login enlaza recuperación/,/admin light: cancelar/,/solicitante envía/,/registro .*8 caracteres/,/mensajes integrados 390x844/,/avisos original a 320px/,/tema abierto cambia/,/mobile modal/,/reduced motion/,/recheck/,/recovery must not submit/],
 grepInvert:[],
 outputDir:path.join(out,'firefox-results'),
 reporter:[['line'],['json',{outputFile:path.join(out,'firefox-results.json')}],['html',{outputFolder:path.join(out,'firefox-report'),open:'never'}]],
});
