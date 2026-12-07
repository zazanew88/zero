import test from 'node:test';
import assert from 'node:assert/strict';
import { isActionableTaskRequest, parseDelegationPlan } from '../server/orchestrationPolicy';

test('ordinary conversation stays separate from task delegation', () => {
  assert.equal(isActionableTaskRequest('Halo, apa kabar?'), false);
  assert.equal(isActionableTaskRequest('Apa arti kata orkestrasi?'), false);
  assert.equal(isActionableTaskRequest('Tolong periksa error koneksi'), true);
});

test('Unlid may plan only existing ZERO agent roles and valid categories', () => {
  const plan = parseDelegationPlan(JSON.stringify({
    tasks: [
      { task: 'Periksa konfigurasi', category: 'system_ops', agent: 'ZERO Core' },
      { task: 'Validasi implementasi', category: 'coding', agent: 'DeepAI Code' }
    ],
    auditCriteria: ['Setiap perubahan memiliki bukti verifikasi']
  }));
  assert.equal(plan.tasks.length, 2);
  assert.ok(plan.tasks.every((task) => ['ZERO Core', 'Hermes Agent', 'DeepAI Code'].includes(task.agent)));
});

test('Unlid cannot route workers to another provider or create unbounded work', () => {
  const invalidProviderPlan = {
    tasks: [{ task: 'Gunakan Gemini', category: 'general', agent: 'Gemini' }],
    auditCriteria: ['Hasil tersedia']
  };
  assert.throws(() => parseDelegationPlan(JSON.stringify(invalidProviderPlan)), /tidak valid/);
  assert.throws(() => parseDelegationPlan('plain text without a plan'), /JSON yang valid/);
});
