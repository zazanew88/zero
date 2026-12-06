import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from '../server/store';

test('channel queue, deduplication history, and session config survive store reload', (t) => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-store-test-'));
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));

  const first = createStoreManager(baseDir);
  first.store.channels.telegram.push({
    id: 'tg-test',
    label: 'Test bot',
    botToken: 'test-token',
    botUsername: '',
    botName: '',
    allowedChatIds: '',
    autoReply: true,
    defaultAgent: 'auto',
    pollingActive: false,
    pollingOffset: 42,
    webhookSecret: 'webhook-secret',
    lastSyncAt: null,
    lastError: null,
    createdAt: new Date(0).toISOString()
  });
  first.store.inboundQueue.push({
    id: 'telegram:tg-test:41',
    channel: 'telegram',
    sessionId: 'tg-test',
    peerId: '1001',
    peerName: 'Test user',
    payload: { text: 'persist me' },
    receivedAt: new Date(0).toISOString(),
    attempts: 2,
    lastError: 'temporary failure'
  });
  first.store.processedInboundIds.push('telegram:tg-test:40');
  assert.equal(first.saveStore(), true);

  const plainStore = fs.readFileSync(path.join(baseDir, '.zero_data', 'zero_store.json'), 'utf8');
  const protectedSecrets = fs.readFileSync(path.join(baseDir, '.zero_data', 'channel_secrets.bin'), 'utf8');
  assert.equal(plainStore.includes('test-token'), false);
  assert.equal(plainStore.includes('webhook-secret'), false);
  assert.equal(protectedSecrets.includes('test-token'), false);
  assert.equal(protectedSecrets.includes('webhook-secret'), false);

  const reloaded = createStoreManager(baseDir);
  assert.equal(reloaded.store.channels.telegram[0]?.pollingOffset, 42);
  assert.equal(reloaded.store.channels.telegram[0]?.botToken, 'test-token');
  assert.equal(reloaded.store.channels.telegram[0]?.webhookSecret, 'webhook-secret');
  assert.deepEqual(reloaded.store.inboundQueue[0], first.store.inboundQueue[0]);
  assert.deepEqual(reloaded.store.processedInboundIds, ['telegram:tg-test:40']);
});

test('corrupt existing store fails closed without replacing the original file', (t) => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-corrupt-store-test-'));
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));
  const dataDir = path.join(baseDir, '.zero_data');
  const storePath = path.join(dataDir, 'zero_store.json');
  fs.mkdirSync(dataDir, { recursive: true });
  const originalContents = '{"channels":';
  fs.writeFileSync(storePath, originalContents);

  assert.throws(() => createStoreManager(baseDir), /existing file was preserved/);
  assert.equal(fs.readFileSync(storePath, 'utf8'), originalContents);
});

test('store restores the latest atomic backup when the primary file is missing', (t) => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-store-backup-test-'));
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));
  const dataDir = path.join(baseDir, '.zero_data');
  const backupPath = path.join(dataDir, 'zero_store.json.bak.123.456.abcde');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(backupPath, JSON.stringify({
    channels: { telegram: [{ id: 'tg-recovered', label: 'Recovered session' }], whatsapp: [] },
    inboundQueue: [],
    failedInboundEvents: [],
    processedInboundIds: []
  }));

  const recovered = createStoreManager(baseDir);
  assert.equal(recovered.store.channels.telegram[0]?.id, 'tg-recovered');
  assert.equal(fs.existsSync(path.join(dataDir, 'zero_store.json')), true);
  assert.equal(fs.existsSync(backupPath), false);
});
