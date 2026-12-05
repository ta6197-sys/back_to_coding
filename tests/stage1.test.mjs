import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { storageRequest } from '../src/database/storage.ts';
import { parseArchive, fetchArchive } from '../src/integrations/github/archive.ts';
import { SolvedClient } from '../src/integrations/solved-ac/client.ts';
import { ProblemManager } from '../src/core/problem-manager/index.ts';

test('online problem results are cached, and a later network failure can use the cache', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'coding-lab-cache-'));
  const db = path.join(directory, 'learning.sqlite');
  const store = (action, data) => storageRequest('python', path.resolve('assets/lab/storage.py'), db, action, data);
  let available = true;
  const manager = new ProblemManager(async () => {
    if (!available) throw new Error('offline');
    return [{ problemId: 1000, titleKo: 'A+B', level: 1 }];
  }, store);
  try {
    await manager.search('1000');
    available = false;
    assert.equal((await manager.search('1000'))[0].cached, true);
    await assert.rejects(manager.search('not-cached'), /offline/);
    await assert.rejects(manager.search('1000', 'random'), /offline/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('429 response applies Retry-After without repeatedly calling solved.ac', async () => {
  let calls = 0;
  const client = new SolvedClient('app', 'secret', async () => {
    calls++;
    return { ok: false, status: 429, headers: new Headers({ 'retry-after': '30' }) };
  });
  await assert.rejects(client.search('1000'), /429/);
  await assert.rejects(client.search('1000'), /대기/);
  assert.equal(calls, 1);
});

test('v4 uses BOJ detail URL instead of treating solved.ac ID as BOJ ID', async () => {
  const calls = [];
  const client = new SolvedClient('app', 'secret', async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => calls.length === 1
      ? { problems: [{ problemId: 999, subId: 'main' }] }
      : { problemId: 999, subId: 'main', level: 6, titles: [{ language: 'ko', title: '문제' }],
          ojLinks: [{ ojId: 'boj', url: 'https://www.acmicpc.net/problem/1000' }] } };
  });
  assert.equal((await client.search('1000'))[0].problemId, 1000);
  assert.equal(calls[0].options.headers['x-client-secret'], 'secret');
  assert.match(calls[0].url, /api\/v4\/problems/);
});

test('missing solved.ac credentials never sends a network request', async () => {
  await assert.rejects(new SolvedClient('', '', async () => assert.fail('unexpected network')).search('1000'), /CLIENT_ID/);
});

test('BaekjoonHub parsing excludes Programmers, README and unrelated numeric directories', () => {
  const paths = ['백준/Silver/10814.\u2005나이순\u2005정렬/Main.py', '프로그래머스/1/123. 제목/Main.py',
    '백준/Silver/10814. 나이순 정렬/README.md', 'other/123. test/Main.py'];
  const result = parseArchive(paths.map(p => ({ path: p, type: 'blob', sha: 'abc' })));
  assert.equal(result.length, 1);
  assert.equal(result[0].problemId, 10814);
});

test('truncated GitHub tree cannot silently create partial history', async () => {
  let calls = 0;
  await assert.rejects(fetchArchive('owner/repo', async () => ({ ok: true,
    json: async () => ++calls === 1 ? { default_branch: 'main' } : { truncated: true, tree: [] },
  })), /부분 이력/);
});

test('SQLite persists history, imports idempotently and separates local from official verdicts', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'coding-lab-'));
  const db = path.join(directory, 'learning.sqlite');
  const call = (action, data) => storageRequest('python', path.resolve('assets/lab/storage.py'), db, action, data);
  try {
    await call('initialize', { bojHandle: 'learner', githubRepository: 'owner/repo' });
    const solution = { problemId: 1000, title: 'A+B', path: '백준/Bronze/1000. A+B/Main.py', sha: 'abc' };
    await call('import', { repository: 'owner/repo', solutions: [solution] });
    await call('import', { repository: 'owner/repo', solutions: [solution] });
    const status = await call('status');
    assert.equal(status.importedProblemCount, 1);
    assert.equal(status.profile.boj_handle, 'learner');
    const attempt = await call('attempt', { problemId: 1000, code: 'print(3)', durationMs: 12, localResult: 'passed' });
    await assert.rejects(call('confirm', { attemptId: attempt.attemptId, verdict: 'AC', submissionId: '' }));
    await call('confirm', { attemptId: attempt.attemptId, verdict: 'AC', submissionId: '12345' });
    await assert.rejects(call('confirm', { attemptId: attempt.attemptId, verdict: 'WA', submissionId: '12346' }));
    await assert.rejects(call('attempt', { problemId: 1000, code: '', durationMs: -1, localResult: 'passed' }));
    assert.equal((await call('status')).attemptCount, 1);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
