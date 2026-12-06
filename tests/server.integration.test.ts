import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseUrlForServer = path.join(rootDir, 'server.ts');
const tsxLoader = path.join(rootDir, 'node_modules', 'tsx', 'dist', 'loader.mjs');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-server-integration-'));
const dataDir = path.join(tempDir, '.zero_data');
let serverProcess: ChildProcess | null = null;
let baseUrl = '';
let apiToken = '';
let serverOutput = '';

async function findAvailablePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not allocate an integration test port.');
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  return address.port;
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (serverProcess?.exitCode !== null && serverProcess?.exitCode !== undefined) {
      throw new Error(`ZERO integration server exited early with code ${serverProcess.exitCode}.`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`ZERO integration server did not become ready within 20 seconds.\n${serverOutput}`);
}

function launchServer(port: number): ChildProcess {
  serverOutput = '';
  const child = spawn(process.execPath, ['--import', pathToFileURL(tsxLoader).href, baseUrlForServer], {
    cwd: tempDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      ZERO_DESKTOP: '1',
      UNLID_BASE_URL: 'https://api.unlid.ai/v1',
      UNLID_MODEL: 'glm-5.3-flash-uncensored',
      ZERO_API_PORT: String(port)
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  child.stdout?.on('data', (data: Buffer) => { serverOutput += data.toString(); });
  child.stderr?.on('data', (data: Buffer) => { serverOutput += data.toString(); });
  return child;
}

async function stopServer(): Promise<void> {
  const child = serverProcess;
  if (!child) return;
  child.kill();
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(200) });
      await new Promise((resolve) => setTimeout(resolve, 50));
    } catch {
      break;
    }
  }
  let stillServing = false;
  try {
    await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(200) });
    stillServing = true;
  } catch {
    // The listener has stopped accepting requests.
  }
  if (stillServing) throw new Error('ZERO integration server process did not stop.');
  serverProcess = null;
}

async function apiRequest(route: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Zero-Core-Token', apiToken);
  return fetch(`${baseUrl}${route}`, { ...init, headers });
}

async function readPersistedStore(): Promise<Record<string, any>> {
  const storePath = path.join(dataDir, 'zero_store.json');
  let lastError: unknown;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      return JSON.parse(fs.readFileSync(storePath, 'utf8'));
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw lastError;
}

test('HTTP server enforces Core auth and durably accepts authenticated channel webhooks', async (t) => {
  const port = await findAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  fs.mkdirSync(path.join(tempDir, 'dist'), { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(tempDir, 'dist', 'index.html'), '<!doctype html><html></html>');
  fs.writeFileSync(path.join(tempDir, 'package.json'), JSON.stringify({ version: 'test' }));
  const legacyEnvSecrets = {
    FREELLMAPI_API_KEY: 'legacy-provider-api-key',
    TELEGRAM_BOT_TOKEN: '987654321:ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234567890',
    TELEGRAM_WEBHOOK_SECRET: 'legacy-telegram-secret',
    WHATSAPP_ACCESS_TOKEN: 'legacy-whatsapp-access-token',
    WHATSAPP_VERIFY_TOKEN: 'legacy-whatsapp-verify-token',
    WHATSAPP_APP_SECRET: 'legacy-whatsapp-app-secret'
  };
  fs.writeFileSync(path.join(tempDir, '.env'), Object.entries(legacyEnvSecrets)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n'));
  fs.writeFileSync(path.join(dataDir, 'zero_store.json'), JSON.stringify({
    channels: {
      telegram: [{ id: 'tg-with-deadletter', label: 'Dead-letter session', autoReply: false }],
      whatsapp: []
    },
    inboundQueue: [{
      id: 'telegram:tg-with-deadletter:queued-before-start',
      channel: 'telegram',
      sessionId: 'tg-with-deadletter',
      peerId: '42',
      peerName: 'Integration',
      payload: { text: 'event recovered after Core startup' },
      receivedAt: new Date(0).toISOString(),
      attempts: 0,
      lastError: null
    }],
    failedInboundEvents: [
      {
        id: 'telegram:tg-with-deadletter:failed-1',
        channel: 'telegram',
        sessionId: 'tg-with-deadletter',
        peerId: '42',
        peerName: 'Integration',
        payload: { text: 'failed event that must not disappear' },
        receivedAt: new Date(0).toISOString(),
        attempts: 8,
        lastError: 'provider unavailable'
      },
      {
        id: 'telegram:tg-with-deadletter:failed-retry',
        channel: 'telegram',
        sessionId: 'tg-with-deadletter',
        peerId: '42',
        peerName: 'Integration',
        payload: { text: 'failed event to retry' },
        receivedAt: new Date(0).toISOString(),
        attempts: 8,
        lastError: 'temporary outage'
      }
    ],
    processedInboundIds: []
  }));

  serverProcess = launchServer(port);

  t.after(async () => {
    await stopServer();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  await waitForServer();
  apiToken = fs.readFileSync(path.join(dataDir, 'core_api_token'), 'utf8').trim();
  assert.match(apiToken, /^[a-f0-9]{64}$/);

  const healthResponse = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthResponse.status, 200);
  assert.equal((await healthResponse.json() as { coreApiAuthEnabled: boolean }).coreApiAuthEnabled, true);
  assert.equal((await fetch(`${baseUrl}/api/channels/status`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/system/voice/events`)).status, 401);

  const providerConfigResponse = await apiRequest('/api/ai/providers');
  assert.equal(providerConfigResponse.status, 200);
  const providerConfigData = await providerConfigResponse.json() as {
    config: {
      mode: string;
      unlidBaseUrl: string;
      unlidModel: string;
    };
    hasFreeLlmApiKey: boolean;
  };
  assert.equal(providerConfigData.config.mode, 'unlid');
  assert.equal(providerConfigData.config.unlidBaseUrl, 'https://api.unlid.ai/v1');
  assert.equal(providerConfigData.config.unlidModel, 'glm-5.3-flash-uncensored');
  assert.equal(providerConfigData.hasFreeLlmApiKey, true);

  const saveUnlidKey = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'unlid', apiKey: 'integration-unlid-key' })
  });
  assert.equal(saveUnlidKey.status, 200);
  const savedUnlidKeyData = await saveUnlidKey.json() as { configured: boolean };
  assert.equal(savedUnlidKeyData.configured, true);
  const providerStatusResponse = await apiRequest('/api/ai/providers');
  const providerStatusText = await providerStatusResponse.text();
  assert.equal(providerStatusResponse.status, 200);
  assert.doesNotMatch(providerStatusText, /integration-unlid-key/);
  assert.equal((JSON.parse(providerStatusText) as { hasUnlidKey: boolean }).hasUnlidKey, true);

  const saveProviderConfig = await apiRequest('/api/ai/providers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      unlidModel: 'integration-model',
      topModels: { coding: { freellmapi: 'integration-subagent-model' } }
    })
  });
  assert.equal(saveProviderConfig.status, 200);
  const savedProviderConfigText = await saveProviderConfig.text();
  assert.doesNotMatch(savedProviderConfigText, /integration-unlid-key/);
  const savedProviderConfigData = JSON.parse(savedProviderConfigText) as {
    config: {
      unlidModel: string;
      topModels: Record<string, { freellmapi: string }>;
    };
  };
  assert.equal(savedProviderConfigData.config.unlidModel, 'integration-model');
  assert.equal(savedProviderConfigData.config.topModels.coding.freellmapi, 'integration-subagent-model');
  const persistedProviderConfig = JSON.parse(fs.readFileSync(path.join(dataDir, 'provider_config.json'), 'utf8')) as {
    unlidModel: string;
    topModels: Record<string, { freellmapi: string }>;
  };
  assert.equal(persistedProviderConfig.unlidModel, 'integration-model');
  assert.equal(persistedProviderConfig.topModels.coding.freellmapi, 'integration-subagent-model');

  const voiceWake = await apiRequest('/api/system/voice/wake', { method: 'POST' });
  assert.equal(voiceWake.status, 200);
  const activeVoiceStatus = await apiRequest('/api/system/voice/status');
  assert.equal((await activeVoiceStatus.json() as { listeningActive: boolean }).listeningActive, true);
  const voiceEvents = await apiRequest('/api/system/voice/events?after=0');
  assert.equal(voiceEvents.status, 200);
  const voiceEventData = await voiceEvents.json() as {
    events: Array<{ type: string; text: string }>;
  };
  assert.deepEqual(voiceEventData.events.map(({ type }) => type), ['wake']);
  assert.match(voiceEventData.events[0].text, /ZERO ONLINE/);
  const voiceDeactivate = await apiRequest('/api/system/voice/deactivate', { method: 'POST' });
  assert.equal(voiceDeactivate.status, 200);
  const inactiveVoiceStatus = await apiRequest('/api/system/voice/status');
  assert.equal((await inactiveVoiceStatus.json() as { listeningActive: boolean }).listeningActive, false);
  const localVoiceCommand = await apiRequest('/api/system/voice/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId: 'local-command-test', message: 'ZERO, terbang ke kiri' })
  });
  assert.equal(localVoiceCommand.status, 200);
  assert.deepEqual(await localVoiceCommand.json(), {
    success: true,
    text: 'Baik, ZERO meluncur ke sisi kiri layar.',
    command: 'fly_left',
    local: true
  });

  const telegramToken = '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234567890';
  const telegramSecret = 'integration-telegram-secret';
  const telegramCreate = await apiRequest('/api/channels/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      channel: 'telegram',
      label: 'Integration Telegram',
      botToken: telegramToken,
      webhookSecret: telegramSecret,
      allowedChatIds: '42',
      autoReply: false
    })
  });
  assert.equal(telegramCreate.status, 200);
  const telegramSession = (await telegramCreate.json() as { session: { id: string; configured: boolean } }).session;
  assert.equal(telegramSession.configured, true);

  const telegramUpdate = JSON.stringify({
    update_id: 781,
    message: { chat: { id: 42 }, from: { first_name: 'Integration' }, text: 'persist this update' }
  });
  const telegramPath = `/api/channels/telegram/webhook/${telegramSession.id}`;
  const invalidTelegramWebhook = await apiRequest(telegramPath, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': 'incorrect-secret'
    },
    body: telegramUpdate
  });
  assert.equal(invalidTelegramWebhook.status, 403);

  const telegramHeaders = {
    'Content-Type': 'application/json',
    'X-Telegram-Bot-Api-Secret-Token': telegramSecret
  };
  const acceptedTelegramWebhook = await apiRequest(telegramPath, {
    method: 'POST',
    headers: telegramHeaders,
    body: telegramUpdate
  });
  assert.equal(acceptedTelegramWebhook.status, 200);
  const duplicateTelegramWebhook = await apiRequest(telegramPath, {
    method: 'POST',
    headers: telegramHeaders,
    body: telegramUpdate
  });
  assert.equal(duplicateTelegramWebhook.status, 200);

  const waAppSecret = 'integration-whatsapp-app-secret';
  const waVerifyToken = 'integration-wa-verify-token';
  const waCreate = await apiRequest('/api/channels/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      channel: 'whatsapp',
      label: 'Integration WhatsApp',
      phoneNumberId: '123456789012345',
      accessToken: 'integration-access-token',
      verifyToken: waVerifyToken,
      appSecret: waAppSecret,
      allowedNumbers: '15551234567',
      autoReply: false
    })
  });
  assert.equal(waCreate.status, 200);
  const waSession = (await waCreate.json() as { session: { id: string } }).session;
  const verifyUrl = new URL(`${baseUrl}/api/channels/whatsapp/webhook/${waSession.id}`);
  verifyUrl.search = new URLSearchParams({
    'hub.mode': 'subscribe',
    'hub.verify_token': waVerifyToken,
    'hub.challenge': 'challenge-ok'
  }).toString();
  const verifiedWebhook = await apiRequest(`${verifyUrl.pathname}${verifyUrl.search}`);
  assert.equal(verifiedWebhook.status, 200);
  assert.equal(await verifiedWebhook.text(), 'challenge-ok');

  const waPayload = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        value: {
          metadata: { phone_number_id: '123456789012345' },
          contacts: [{ wa_id: '15551234567', profile: { name: 'Integration' } }],
          messages: [{ id: 'wamid.integration.1', from: '15551234567', type: 'text', text: { body: 'persist this message' } }]
        }
      }]
    }]
  });
  const waSignature = `sha256=${crypto.createHmac('sha256', waAppSecret).update(waPayload).digest('hex')}`;
  const invalidWaWebhook = await apiRequest('/api/channels/whatsapp/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=invalid' },
    body: waPayload
  });
  assert.equal(invalidWaWebhook.status, 403);

  const acceptedWaWebhook = await apiRequest('/api/channels/whatsapp/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': waSignature },
    body: waPayload
  });
  assert.equal(acceptedWaWebhook.status, 200);
  const unknownWaPayload = waPayload.replace('123456789012345', '999999999999999');
  const unknownWaSignature = `sha256=${crypto.createHmac('sha256', waAppSecret).update(unknownWaPayload).digest('hex')}`;
  const unknownWaSession = await apiRequest('/api/channels/whatsapp/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': unknownWaSignature },
    body: unknownWaPayload
  });
  assert.equal(unknownWaSession.status, 404);

  const expectedProcessedIds = [
    'telegram:tg-with-deadletter:queued-before-start',
    `telegram:${telegramSession.id}:781`,
    `whatsapp:${waSession.id}:wamid.integration.1`
  ];
  const deadline = Date.now() + 5000;
  let persistedStore = await readPersistedStore();
  while (Date.now() < deadline && expectedProcessedIds.some((id) => !persistedStore.processedInboundIds.includes(id))) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    persistedStore = await readPersistedStore();
  }
  for (const id of expectedProcessedIds) {
    assert.ok(persistedStore.processedInboundIds.includes(id), `expected durable processing record ${id}`);
  }

  const retryResponse = await apiRequest('/api/channels/queue/retry-failed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'telegram:tg-with-deadletter:failed-retry' })
  });
  assert.equal(retryResponse.status, 200);
  const retryDeadline = Date.now() + 5000;
  while (Date.now() < retryDeadline) {
    persistedStore = await readPersistedStore();
    if (persistedStore.processedInboundIds.includes('telegram:tg-with-deadletter:failed-retry')) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(persistedStore.processedInboundIds.includes('telegram:tg-with-deadletter:failed-retry'));
  assert.equal(persistedStore.failedInboundEvents.some((event: { id: string }) =>
    event.id === 'telegram:tg-with-deadletter:failed-retry'), false);
  expectedProcessedIds.push('telegram:tg-with-deadletter:failed-retry');

  const storeJson = fs.readFileSync(path.join(dataDir, 'zero_store.json'), 'utf8');
  assert.equal(storeJson.includes(telegramToken), false);
  assert.equal(storeJson.includes(telegramSecret), false);
  assert.equal(storeJson.includes(waAppSecret), false);
  for (const secret of Object.values(legacyEnvSecrets)) {
    assert.equal(storeJson.includes(secret), false);
  }
  const migratedEnv = fs.readFileSync(path.join(tempDir, '.env'), 'utf8');
  for (const [key, secret] of Object.entries(legacyEnvSecrets)) {
    assert.equal(migratedEnv.includes(key), false);
    assert.equal(migratedEnv.includes(secret), false);
  }
  assert.equal(fs.existsSync(path.join(dataDir, 'channel_secrets.bin')), true);

  const processedCountBeforeRestart = persistedStore.processedInboundIds.length;
  await stopServer();
  serverProcess = launchServer(port);
  await waitForServer();
  assert.equal(fs.readFileSync(path.join(dataDir, 'core_api_token'), 'utf8').trim(), apiToken);
  persistedStore = await readPersistedStore();
  for (const id of expectedProcessedIds) {
    assert.ok(persistedStore.processedInboundIds.includes(id), `expected ${id} to survive Core restart`);
  }
  const duplicateAfterRestart = await apiRequest(telegramPath, {
    method: 'POST',
    headers: telegramHeaders,
    body: telegramUpdate
  });
  assert.equal(duplicateAfterRestart.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 100));
  persistedStore = await readPersistedStore();
  assert.equal(persistedStore.processedInboundIds.length, processedCountBeforeRestart);
  assert.equal(persistedStore.inboundQueue.length, 0);

  const telegramDelete = await apiRequest(`/api/channels/sessions/telegram/${telegramSession.id}`, { method: 'DELETE' });
  assert.equal(telegramDelete.status, 200);

  const protectedDelete = await apiRequest('/api/channels/sessions/telegram/tg-with-deadletter', { method: 'DELETE' });
  assert.equal(protectedDelete.status, 409);
  assert.deepEqual(await protectedDelete.json(), {
    error: 'Session memiliki event antrean atau dead-letter yang belum diselesaikan.',
    queuedEvents: 0,
    failedEvents: 1
  });
  const confirmedDelete = await apiRequest('/api/channels/sessions/telegram/tg-with-deadletter', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ discardQueuedEvents: true })
  });
  assert.equal(confirmedDelete.status, 200);
  persistedStore = await readPersistedStore();
  assert.equal(persistedStore.failedInboundEvents.some((event: { id: string }) =>
    event.id === 'telegram:tg-with-deadletter:failed-1'), false);

  // Test per-provider and aggregate AI connection test endpoints
  // 1. Unlid was configured with a dummy key above, so it should report auth_failed with guidance
  const unlidAuthFailTest = await apiRequest('/api/ai/providers/test/unlid');
  assert.equal(unlidAuthFailTest.status, 200);
  const unlidAuthFailJson = await unlidAuthFailTest.json();
  assert.equal(unlidAuthFailJson.provider, 'unlid');
  assert.equal(unlidAuthFailJson.status, 'auth_failed');
  assert.ok(unlidAuthFailJson.guidance.includes('Unlid'));

  // 2. Clear Unlid key and verify it reports missing_key
  const clearUnlidKey = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'unlid', clear: true })
  });
  assert.equal(clearUnlidKey.status, 200);

  const unlidMissingTest = await apiRequest('/api/ai/providers/test/unlid');
  assert.equal(unlidMissingTest.status, 200);
  const unlidMissingJson = await unlidMissingTest.json();
  assert.equal(unlidMissingJson.provider, 'unlid');
  assert.equal(unlidMissingJson.status, 'missing_key');

  // 3. Gemini key was never configured, so it reports missing_key
  const geminiTest = await apiRequest('/api/ai/providers/test/gemini');
  assert.equal(geminiTest.status, 200);
  const geminiJson = await geminiTest.json();
  assert.equal(geminiJson.provider, 'gemini');
  assert.equal(geminiJson.status, 'missing_key');
  assert.ok(geminiJson.guidance.includes('Gemini'));

  // 4. FreeLLMAPI per-provider test returns valid test result with guidance
  const freeLlmTest = await apiRequest('/api/ai/providers/test/freellmapi');
  assert.equal(freeLlmTest.status, 200);
  const freeLlmJson = await freeLlmTest.json();
  assert.equal(freeLlmJson.provider, 'freellmapi');
  assert.ok(['missing_key', 'offline', 'auth_failed', 'online'].includes(freeLlmJson.status));
  assert.ok(freeLlmJson.guidance.length > 0);

  // 5. Invalid provider parameter returns 400 with Indonesian error
  const invalidProviderTest = await apiRequest('/api/ai/providers/test/unknown-provider');
  assert.equal(invalidProviderTest.status, 400);
  const invalidJson = await invalidProviderTest.json();
  assert.ok(invalidJson.error.includes('unlid, gemini, atau freellmapi'));

  // 6. Test all providers aggregate endpoint returns all three
  const allProvidersTest = await apiRequest('/api/ai/providers/test');
  assert.equal(allProvidersTest.status, 200);
  const allJson = await allProvidersTest.json();
  assert.ok(allJson.unlid && allJson.gemini && allJson.freellmapi);
  assert.equal(allJson.unlid.status, 'missing_key');
  assert.equal(allJson.gemini.status, 'missing_key');

  // 7. Verify no secret leak in test responses
  const serialized = JSON.stringify(allJson);
  assert.equal(serialized.includes('secret'), false);
  assert.equal(serialized.includes('integration-unlid-key'), false);
});
