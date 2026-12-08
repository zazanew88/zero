import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn, ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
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

function launchServer(port: number, mockProviderBaseUrl?: string): ChildProcess {
  serverOutput = '';
  const child = spawn(process.execPath, ['--import', pathToFileURL(tsxLoader).href, baseUrlForServer], {
    cwd: tempDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      ZERO_DESKTOP: '1',
      UNLID_BASE_URL: mockProviderBaseUrl || 'https://api.unlid.ai/v1',
      FREELLMAPI_BASE_URL: mockProviderBaseUrl || 'http://localhost:3001/v1',
      UNLID_MODEL: 'glm-5.3-flash-uncensored',
      NVIDIA_API_KEY: '',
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
  let mockTaskMode = false;
  let mockRejectProviderAuth = false;
  let mockFailNextFreeRequest = false;
  let mockReturnToolCall = false;
  let rejectFreeKeyForRotation: string | null = null;
  let rejectFreeKeyStatus = 401;
  let freeTaskRequestCount = 0;
  const providerCalls: Array<{ provider: 'unlid' | 'freellmapi'; model: string; apiKey: string }> = [];
  const mockProvider = createServer((request, response) => {
    let requestBody = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => { requestBody += chunk; });
    request.on('end', () => {
      const payload = JSON.parse(requestBody) as { model?: string; messages?: Array<{ role?: string }> };
      const apiKey = request.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '';
      const isUnlid = apiKey.includes('integration-unlid-key');
      const provider = isUnlid ? 'unlid' : 'freellmapi';
      providerCalls.push({ provider, model: payload.model || '', apiKey });
      if (!isUnlid && apiKey === rejectFreeKeyForRotation) {
        rejectFreeKeyForRotation = null;
        response.writeHead(rejectFreeKeyStatus, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
          error: {
            message: rejectFreeKeyStatus === 429 ? 'quota exceeded' :
              rejectFreeKeyStatus === 403 ? 'model access denied' : 'invalid API key'
          }
        }));
        return;
      }
      if (!isUnlid && mockFailNextFreeRequest) {
        mockFailNextFreeRequest = false;
        response.writeHead(503, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: { message: 'mock FreeLLMAPI unavailable' } }));
        return;
      }
      if (mockRejectProviderAuth) {
        response.writeHead(401, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: { message: 'invalid integration test key' } }));
        return;
      }
      if (!isUnlid && mockReturnToolCall && !payload.messages?.some((message) => message.role === 'tool')) {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{
                id: 'integration-tool-call',
                type: 'function',
                function: { name: 'list_workspace_files', arguments: '{}' }
              }]
            }
          }]
        }));
        return;
      }
      let content: string;
      if (isUnlid) {
        content = JSON.stringify({
          tasks: [{ task: 'Periksa status server dan laporkan hasil terverifikasi.', category: 'system_ops', agent: 'ZERO Core' }],
          auditCriteria: ['Jawaban menyebut hasil yang benar-benar diverifikasi']
        });
      } else if (!mockTaskMode) {
        content = 'Halo! Saya siap membantu.';
      } else {
        const stage = freeTaskRequestCount++;
        content = stage === 0
          ? 'Periksa status server dan laporkan hasil terverifikasi.'
          : stage === 1
            ? 'Status server sudah diperiksa; endpoint merespons normal.'
            : 'Server merespons normal berdasarkan hasil worker yang tersedia.';
      }
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  await new Promise<void>((resolve, reject) => {
    mockProvider.once('error', reject);
    mockProvider.listen(0, '127.0.0.1', resolve);
  });
  const mockAddress = mockProvider.address();
  if (!mockAddress || typeof mockAddress === 'string') throw new Error('Could not start mock provider server.');
  const mockProviderBaseUrl = `http://127.0.0.1:${mockAddress.port}/v1`;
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

  serverProcess = launchServer(port, mockProviderBaseUrl);

  t.after(async () => {
    await stopServer();
    await new Promise<void>((resolve, reject) => {
      mockProvider.close((error) => error ? reject(error) : resolve());
    });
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
      autoRouting: boolean;
      freeLlmApiEnabled: boolean;
      unlidBaseUrl: string;
      unlidModel: string;
    };
    hasFreeLlmApiKey: boolean;
    hasNvidiaKey: boolean;
    keyCounts: { freellmapi: number };
  };
  assert.equal(providerConfigData.config.autoRouting, true);
  assert.equal(providerConfigData.config.freeLlmApiEnabled, true);
  assert.equal(providerConfigData.config.unlidBaseUrl, mockProviderBaseUrl);
  assert.equal(providerConfigData.config.unlidModel, 'glm-5.3-flash-uncensored');
  assert.equal(providerConfigData.hasFreeLlmApiKey, true);
  assert.equal(providerConfigData.hasNvidiaKey, false);

  const saveUnlidKey = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'unlid', apiKey: 'integration-unlid-key' })
  });
  assert.equal(saveUnlidKey.status, 200);
  const saveFreeKey = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'freellmapi', apiKey: 'integration-free-key' })
  });
  assert.equal(saveFreeKey.status, 200);
  const conversationResponse = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Halo, apa kabar?' })
  });
  assert.equal(conversationResponse.status, 200);
  assert.equal((await conversationResponse.json() as { provider: string }).provider, 'FreeLLMAPI Conversation');
  assert.equal(providerCalls.length, 1);
  assert.deepEqual(providerCalls.map((call) => call.provider), ['freellmapi']);

  const saveFreeKeyPool = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'freellmapi', apiKey: 'integration-free-bad-key\nintegration-free-key' })
  });
  assert.equal(saveFreeKeyPool.status, 200);
  assert.equal((await saveFreeKeyPool.json() as { keyCount: number }).keyCount, 2);
  const providerPoolResponse = await apiRequest('/api/ai/providers');
  const providerPoolText = await providerPoolResponse.text();
  assert.equal(providerPoolResponse.status, 200);
  assert.doesNotMatch(providerPoolText, /integration-free-(?:bad-)?key/);
  assert.equal((JSON.parse(providerPoolText) as { keyCounts: { freellmapi: number } }).keyCounts.freellmapi, 2);

  providerCalls.length = 0;
  rejectFreeKeyForRotation = 'integration-free-bad-key';
  const rotatedConversationResponse = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Halo, apa kabar?' })
  });
  assert.equal(rotatedConversationResponse.status, 200);
  assert.deepEqual(providerCalls.map((call) => call.apiKey), ['integration-free-bad-key', 'integration-free-key']);
  assert.doesNotMatch(await rotatedConversationResponse.text(), /integration-free-(?:bad-)?key/);

  const saveRemovableKeyPool = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'freellmapi',
      apiKey: 'integration-free-keep-first\nintegration-free-remove-this\nintegration-free-keep-last'
    })
  });
  assert.equal(saveRemovableKeyPool.status, 200);
  const invalidKeyRemoval = await apiRequest('/api/ai/providers/key/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'invalid-provider', index: 0 })
  });
  assert.equal(invalidKeyRemoval.status, 400);
  const invalidKeySlotRemoval = await apiRequest('/api/ai/providers/key/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'freellmapi', index: 3 })
  });
  assert.equal(invalidKeySlotRemoval.status, 400);

  const removeMiddleKey = await apiRequest('/api/ai/providers/key/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'freellmapi', index: 1 })
  });
  const removeMiddleKeyText = await removeMiddleKey.text();
  assert.equal(removeMiddleKey.status, 200);
  assert.deepEqual(JSON.parse(removeMiddleKeyText), {
    success: true,
    provider: 'freellmapi',
    configured: true,
    keyCount: 2,
    removedIndex: 1
  });
  assert.doesNotMatch(removeMiddleKeyText, /integration-free-/);
  const encryptedProviderKeyPool = fs.readFileSync(path.join(dataDir, 'provider_api_key.bin'), 'utf8');
  assert.doesNotMatch(encryptedProviderKeyPool, /integration-free-(?:keep-first|remove-this|keep-last)/);

  providerCalls.length = 0;
  rejectFreeKeyForRotation = 'integration-free-keep-first';
  const conversationAfterKeyRemoval = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Halo, apa kabar?' })
  });
  assert.equal(conversationAfterKeyRemoval.status, 200);
  assert.deepEqual(providerCalls.map((call) => call.apiKey), [
    'integration-free-keep-first',
    'integration-free-keep-last'
  ]);

  for (let remainingSlots = 1; remainingSlots >= 0; remainingSlots--) {
    const removeLastKey = await apiRequest('/api/ai/providers/key/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'freellmapi', index: 0 })
    });
    assert.equal(removeLastKey.status, 200);
    const removedPool = await removeLastKey.json() as { configured: boolean; keyCount: number };
    assert.equal(removedPool.keyCount, remainingSlots);
    assert.equal(removedPool.configured, remainingSlots > 0);
  }
  const emptyRemovedPool = await apiRequest('/api/ai/providers');
  const emptyRemovedPoolConfig = await emptyRemovedPool.json() as {
    hasFreeLlmApiKey: boolean;
    keyCounts: { freellmapi: number };
  };
  assert.equal(emptyRemovedPoolConfig.hasFreeLlmApiKey, false);
  assert.equal(emptyRemovedPoolConfig.keyCounts.freellmapi, 0);

  const saveRateLimitKeyPool = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'freellmapi', apiKey: 'integration-free-rate-key\nintegration-free-key' })
  });
  assert.equal(saveRateLimitKeyPool.status, 200);

  providerCalls.length = 0;
  rejectFreeKeyStatus = 429;
  rejectFreeKeyForRotation = 'integration-free-rate-key';
  const rateLimitedConversationResponse = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Halo, apa kabar?' })
  });
  assert.equal(rateLimitedConversationResponse.status, 200);
  assert.deepEqual(providerCalls.map((call) => call.apiKey), ['integration-free-rate-key', 'integration-free-key']);

  const saveToolKeyPool = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'freellmapi', apiKey: 'integration-free-tool-key\nintegration-free-tool-alt' })
  });
  assert.equal(saveToolKeyPool.status, 200);
  providerCalls.length = 0;
  mockReturnToolCall = true;
  rejectFreeKeyStatus = 429;
  rejectFreeKeyForRotation = 'integration-free-tool-alt';
  const toolRetryResponse = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Daftarkan file workspace yang tersedia.' })
  });
  mockReturnToolCall = false;
  assert.equal(toolRetryResponse.status, 200);
  const toolRetryResult = await toolRetryResponse.json() as {
    job: { steps: Array<{ type: string }> };
  };
  assert.deepEqual(providerCalls.map((call) => call.apiKey), [
    'integration-free-tool-key',
    'integration-free-tool-alt',
    'integration-free-tool-key'
  ]);
  assert.equal(toolRetryResult.job.steps.filter((step) => step.type === 'tool_call').length, 1);

  providerCalls.length = 0;
  mockTaskMode = true;
  mockFailNextFreeRequest = true;
  const failedTaskResponse = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Periksa status server dan laporkan hasil.' })
  });
  assert.equal(failedTaskResponse.status, 500);
  assert.equal(providerCalls.filter((call) => call.provider === 'freellmapi').length, 1);
  assert.equal(providerCalls.filter((call) => call.provider === 'unlid').length, 0);

  providerCalls.length = 0;
  freeTaskRequestCount = 0;
  const taskResponse = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Periksa status server dan laporkan hasil.' })
  });
  assert.equal(taskResponse.status, 200);
  const taskResult = await taskResponse.json() as {
    provider: string;
    job: { subtasks: Array<{ status: string }> };
  };
  assert.match(taskResult.provider, /Unlid task leader/);
  assert.equal(taskResult.job.subtasks.length, 1);
  assert.equal(taskResult.job.subtasks[0].status, 'completed');
  assert.equal(providerCalls.filter((call) => call.provider === 'unlid').length, 1);
  assert.equal(providerCalls.filter((call) => call.provider === 'freellmapi').length, 3);

  const disableFreeLlmApi = await apiRequest('/api/ai/providers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ freeLlmApiEnabled: false })
  });
  assert.equal(disableFreeLlmApi.status, 200);
  assert.equal((await disableFreeLlmApi.json() as { config: { freeLlmApiEnabled: boolean } }).config.freeLlmApiEnabled, false);
  assert.equal((JSON.parse(fs.readFileSync(path.join(dataDir, 'provider_config.json'), 'utf8')) as {
    freeLlmApiEnabled: boolean;
  }).freeLlmApiEnabled, false);

  providerCalls.length = 0;
  const missingNvidiaKeyResponse = await apiRequest('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Halo, apa kabar?' })
  });
  assert.equal(missingNvidiaKeyResponse.status, 500);
  assert.match((await missingNvidiaKeyResponse.json() as { error: string }).error, /FreeLLMAPI sedang OFF.*API key NVIDIA Build belum diatur/);
  assert.equal(providerCalls.length, 0, 'mode OFF must not call FreeLLMAPI or any external provider without an NVIDIA key');

  const enableFreeLlmApi = await apiRequest('/api/ai/providers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ freeLlmApiEnabled: true })
  });
  assert.equal(enableFreeLlmApi.status, 200);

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
      freeLlmApiEnabled: boolean;
      topModels: Record<string, { freellmapi: string }>;
    };
  };
  assert.equal(savedProviderConfigData.config.unlidModel, 'integration-model');
  assert.equal(savedProviderConfigData.config.freeLlmApiEnabled, true);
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
  mockRejectProviderAuth = true;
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

  // NVIDIA is configured independently and a missing key must not call the remote API.
  const nvidiaTest = await apiRequest('/api/ai/providers/test/nvidia');
  assert.equal(nvidiaTest.status, 200);
  const nvidiaJson = await nvidiaTest.json();
  assert.equal(nvidiaJson.provider, 'nvidia');
  assert.equal(nvidiaJson.status, 'missing_key');
  assert.equal(nvidiaJson.model, 'nvidia/nemotron-3.5-lightning-30b-a3b');

  const saveNvidiaKey = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'nvidia', apiKey: 'integration-nvidia-key' })
  });
  assert.equal(saveNvidiaKey.status, 200);
  assert.equal((await saveNvidiaKey.json()).provider, 'nvidia');
  const clearNvidiaKey = await apiRequest('/api/ai/providers/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'nvidia', clear: true })
  });
  assert.equal(clearNvidiaKey.status, 200);

  // Invalid provider parameter returns 400 with Indonesian error.
  const invalidProviderTest = await apiRequest('/api/ai/providers/test/unknown-provider');
  assert.equal(invalidProviderTest.status, 400);
  const invalidJson = await invalidProviderTest.json();
  assert.ok(invalidJson.error.includes('unlid, gemini, freellmapi, atau nvidia'));

  // Test all providers aggregate endpoint returns all four.
  const allProvidersTest = await apiRequest('/api/ai/providers/test');
  assert.equal(allProvidersTest.status, 200);
  const allJson = await allProvidersTest.json();
  assert.ok(allJson.unlid && allJson.gemini && allJson.freellmapi && allJson.nvidia);
  assert.equal(allJson.unlid.status, 'missing_key');
  assert.equal(allJson.gemini.status, 'missing_key');
  assert.equal(allJson.nvidia.status, 'missing_key');

  // 7. Verify no secret leak in test responses
  const serialized = JSON.stringify(allJson);
  assert.equal(serialized.includes('secret'), false);
  assert.equal(serialized.includes('integration-unlid-key'), false);
});
