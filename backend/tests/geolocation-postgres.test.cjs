require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PrismaClient } = require('@prisma/client');
const databaseUrl = process.env.GEOLOCATION_TEST_DATABASE_URL;

test('PostgreSQL: migración conserva históricos, Prisma guarda y actualiza coordenadas y CHECK rechaza pares inválidos', { skip: !databaseUrl }, async () => {
  const url = new URL(databaseUrl);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname), 'Usa PostgreSQL local para esta prueba');
  const schema = `geolocation_test_${process.pid}_${Date.now()}`;
  url.searchParams.set('schema', schema);
  const client = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const rollback = new Error('ROLLBACK_GEOLOCATION_TEST');
  try {
    await assert.rejects(client.$transaction(async tx => {
      await tx.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      await tx.$executeRawUnsafe('CREATE TABLE "LugarTrabajo" ("id" SERIAL PRIMARY KEY, "nombre_barberia" TEXT, "direccion" TEXT)');
      await tx.$executeRawUnsafe(`INSERT INTO "LugarTrabajo" ("nombre_barberia", "direccion") VALUES ('Histórico', 'Centro 1')`);
      const migration = readFileSync('prisma/migrations/20261127220000_workplace_geolocation/migration.sql', 'utf8');
      for (const statement of migration.split(';').filter(value => value.trim())) await tx.$executeRawUnsafe(statement);
      const old = await tx.lugarTrabajo.findFirst();
      assert.equal(old.nombre_barberia, 'Histórico'); assert.equal(old.latitud, null); assert.equal(old.longitud, null);
      const place = await tx.lugarTrabajo.create({ data: { nombre_barberia: 'Club prueba', direccion: 'Centro 2', latitud: -36.827, longitud: -73.0498 } });
      assert.equal(place.latitud, -36.827); assert.equal(place.longitud, -73.0498);
      await tx.lugarTrabajo.update({ where: { id: place.id }, data: { latitud: -36.83, longitud: -73.05 } });
      assert.equal((await tx.lugarTrabajo.findUnique({ where: { id: place.id } })).latitud, -36.83);
      for (const invalid of ['91, 0', '0, 181', 'NULL, 0', "'NaN'::float8, 0"]) {
        await tx.$executeRawUnsafe('SAVEPOINT invalid_coordinates');
        await assert.rejects(tx.$executeRawUnsafe(`INSERT INTO "LugarTrabajo" ("latitud", "longitud") VALUES (${invalid})`));
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT invalid_coordinates');
      }
      throw rollback;
    }, { timeout: 20000 }), error => error === rollback);
  } finally { await client.$disconnect(); }
});
