import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildMigrationBundle } from '../../../scripts/build-migrations.mjs';

test('deployment migration bundle includes every migration exactly once in canonical order', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'examguard-migrations-'));
  try {
    const result = await buildMigrationBundle(temp);
    const sql = await readFile(result.outputPath, 'utf8');
    assert.equal(result.migrationCount, 42);
    assert.match(sql, /VERSION 041 \\| SOURCE: database\\/migrations\\/041_kiosk_device_acknowledgement_keys\\.sql/);
    assert.match(sql, /VERSION 042 \\| SOURCE: database\\/migrations\\/042_kiosk_protected_prepare_requests\\.sql/);
    assert.ok(sql.indexOf('VERSION 041') < sql.indexOf('VERSION 042'));
    assert.equal((sql.match(/CREATE TABLE IF NOT EXISTS public\\.kiosk_prepare_requests/g) ?? []).length, 1);
    assert.equal((sql.match(/ack_public_key_pem/g) ?? []).length, 3);
    assert.match(sql, /CREATE POLICY kiosk_prepare_institution_policy/);
    assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON public\\.kiosk_prepare_requests/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('migration source filenames are fully represented without duplicate execution versions', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../../database/migrations/migration-order.json', import.meta.url), 'utf8'));
  assert.equal(manifest.migrations.length, 42);
  assert.deepEqual(manifest.migrations.map((item, index) => item.version), manifest.migrations.map((_, index) => index + 1));
  assert.equal(new Set(manifest.migrations.map((item) => item.file)).size, manifest.migrations.length);
});
