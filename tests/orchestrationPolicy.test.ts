import test from 'node:test';
import assert from 'node:assert/strict';
import { isActionableTaskRequest, parseDelegationPlan } from '../server/orchestrationPolicy';

test('conversation-like questions stay on the FreeLLMAPI conversation route', () => {
  assert.equal(isActionableTaskRequest('Apa kabar?'), false);
  assert.equal(isActionableTaskRequest('Apa itu machine learning?'), false);
  assert.equal(isActionableTaskRequest('Apa yang selanjutnya dilakukan?'), false);
});

test('explicit actions and explicitly forced task routes are tasks', () => {
  assert.equal(isActionableTaskRequest('Perbaiki error koneksi pada aplikasi'), true);
  assert.equal(isActionableTaskRequest('Please check the server logs'), true);
  assert.equal(isActionableTaskRequest('apa kabar?', { forcedAgent: true }), true);
});

test('delegation plan validates worker roles, categories, count, and audit criteria', () => {
  const plan = parseDelegationPlan(JSON.stringify({
    tasks: [{ task: 'Tinjau perubahan', category: 'coding', agent: 'DeepAI Code' }],
    auditCriteria: ['Perubahan sesuai permintaan']
  }));
  assert.equal(plan.tasks[0].agent, 'DeepAI Code');
  assert.equal(plan.auditCriteria.length, 1);
});

test('delegation plan rejects invalid providers, empty tasks, and excessive workers', () => {
  assert.throws(() => parseDelegationPlan(JSON.stringify({
    tasks: [{ task: 'Call another provider', category: 'general', agent: 'Unlid' }],
    auditCriteria: ['Done']
  })), /tidak valid/);
  assert.throws(() => parseDelegationPlan(JSON.stringify({ tasks: [], auditCriteria: ['Done'] })), /1 sampai 4/);
  assert.throws(() => parseDelegationPlan(JSON.stringify({
    tasks: Array.from({ length: 5 }, () => ({ task: 'Task', category: 'general', agent: 'ZERO Core' })),
    auditCriteria: ['Done']
  })), /1 sampai 4/);
});
