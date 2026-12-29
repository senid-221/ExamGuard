import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/identity.ts', import.meta.url), 'utf8');

test('SDMS reference-photo decryption trims the encryption key like the upload path', () => {
  const decryptFunction = source.match(/function decryptPhoto\(row: any\): Buffer \{[\s\S]*?\n\}/)?.[0];
  assert.ok(decryptFunction, 'decryptPhoto must exist');
  assert.match(decryptFunction, /process\.env\.IDENTITY_ENCRYPTION_KEY\.trim\(\)/);
  assert.match(decryptFunction, /\^\[a-fA-F0-9\]\{64\}\$/);
  assert.match(decryptFunction, /Buffer\.from\(key, 'hex'\)/);
});
