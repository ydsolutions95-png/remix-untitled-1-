import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp } from '../server';
import {
  decryptBackupPayload,
  encryptBackupPayload,
  signAuthToken,
  verifyAdminBootPasscode,
  verifyAuthToken,
} from '../src/security/serverSecurity';
import { canAccessTab, hasPermission } from '../src/utils/rbac';

test('signAuthToken and verifyAuthToken sign, validate, and reject tampered tokens using AUTH_TOKEN_SECRET', () => {
  const prev = process.env.AUTH_TOKEN_SECRET;
  process.env.AUTH_TOKEN_SECRET = 'test_auth_token_secret_at_least_32_chars_long';

  const token = signAuthToken({ uid: 'user_1', orgId: 'farmer_trust_main', role: 'SYSTEM_ADMIN' }, 120);
  const claims = verifyAuthToken(token);
  assert.equal(claims.uid, 'user_1');
  assert.equal(claims.orgId, 'farmer_trust_main');
  assert.equal(claims.role, 'SYSTEM_ADMIN');

  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.throws(() => verifyAuthToken(tampered), /signature|format/i);

  if (prev === undefined) delete process.env.AUTH_TOKEN_SECRET;
  else process.env.AUTH_TOKEN_SECRET = prev;
});

test('verifyAdminBootPasscode uses timing-safe validation against ADMIN_BOOT_PASSCODE', () => {
  const prev = process.env.ADMIN_BOOT_PASSCODE;
  delete process.env.ADMIN_BOOT_PASSCODE;
  assert.equal(verifyAdminBootPasscode('anything'), false);

  process.env.ADMIN_BOOT_PASSCODE = 'SuperSecureBoot#2026';
  assert.equal(verifyAdminBootPasscode('SuperSecureBoot#2026'), true);
  assert.equal(verifyAdminBootPasscode('wrong-passcode'), false);
  assert.equal(verifyAdminBootPasscode(''), false);

  if (prev === undefined) delete process.env.ADMIN_BOOT_PASSCODE;
  else process.env.ADMIN_BOOT_PASSCODE = prev;
});

test('encryptBackupPayload and decryptBackupPayload round-trip JSON and reject tampered ciphertext via BACKUP_ENCRYPTION_KEY', () => {
  const prev = process.env.BACKUP_ENCRYPTION_KEY;
  process.env.BACKUP_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  const original = JSON.stringify({ orgId: 'farmer_trust_main', totalInvoices: 12, netPayable: 500000 });
  const encryptedJson = encryptBackupPayload(original);
  const parsedEnvelope = JSON.parse(encryptedJson) as { alg: string; ciphertext: string };
  assert.equal(parsedEnvelope.alg, 'aes-256-gcm');
  assert.ok(!encryptedJson.includes('farmer_trust_main'));

  const decrypted = decryptBackupPayload(encryptedJson);
  assert.equal(decrypted, original);

  const corrupted = JSON.stringify({
    ...JSON.parse(encryptedJson),
    ciphertext: Buffer.from('corrupted-data').toString('base64'),
  });
  assert.throws(() => decryptBackupPayload(corrupted));

  if (prev === undefined) delete process.env.BACKUP_ENCRYPTION_KEY;
  else process.env.BACKUP_ENCRYPTION_KEY = prev;
});

test('RBAC hasPermission and canAccessTab enforce administrative and AI assistant access boundaries', () => {
  assert.equal(hasPermission('SYSTEM_ADMIN', 'manage'), true);
  assert.equal(hasPermission('AGENCY_MANAGER', 'hard_delete'), false);
  assert.equal(hasPermission('SALES_CLERK', 'create'), true);
  assert.equal(hasPermission('SALES_CLERK', 'post'), false);
  assert.equal(hasPermission('READ_ONLY', 'create'), false);

  // Admin & sensitive tabs
  for (const tab of ['settings', 'users-rbac', 'backup', 'recycle-bin'] as const) {
    assert.equal(canAccessTab('SYSTEM_ADMIN', tab), true);
    assert.equal(canAccessTab('AGENCY_MANAGER', tab), true);
    assert.equal(canAccessTab('AUDITOR', tab), true);
    assert.equal(canAccessTab('SALES_CLERK', tab), false);
    assert.equal(canAccessTab('ACCOUNTANT', tab), false);
    assert.equal(canAccessTab('READ_ONLY', tab), false);
  }

  // AI assistant access
  assert.equal(canAccessTab('SYSTEM_ADMIN', 'ai-assistant'), true);
  assert.equal(canAccessTab('ACCOUNTANT', 'ai-assistant'), true);
  assert.equal(canAccessTab('SALES_CLERK', 'ai-assistant'), true);
  assert.equal(canAccessTab('AUDITOR', 'ai-assistant'), true);
  assert.equal(canAccessTab('READ_ONLY', 'ai-assistant'), false);
});

test('Express API serves health check and rejects unauthenticated requests to protected routes', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; app: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.app, 'FARMER TRUST ERP');

    const erpRes = await fetch(`${baseUrl}/api/erp/invoices`);
    assert.equal(erpRes.status, 401);

    const aiRes = await fetch(`${baseUrl}/api/ai/assistant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'test' }),
    });
    assert.equal(aiRes.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

