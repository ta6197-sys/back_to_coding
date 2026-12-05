const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);
const { storageRequest } = require('../src/database/storage.ts');
const {
  DailyPlanner,
  selectDailyItems,
  validateSettings,
  validateCurriculum,
  learningDate,
} = require('../src/core/daily-planner/index.ts');
const { summarizeRun } = require('../src/core/attempts/index.ts');
const { GithubSync } = require('../src/integrations/github/sync.ts');
const curriculum = require('../assets/lab/curriculum.json');
const script = path.resolve('assets/lab/storage.py');
const settings = { focus: 'io', completedConcepts: [], targetDifficulty: 5 };
const candidates = (count = 30) =>
  Array.from({ length: count }, (_, i) => ({
    problemId: 1000 + i,
    titleKo: `문제 ${i}`,
    level: (i % 7) + 1,
    tags: [{ key: 'implementation' }],
    isSolvable: true,
  }));
async function database(fn) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lab-stage2-'));
  const filename = path.join(root, 'learning.sqlite');
  const call = (action, data) => storageRequest('python', script, filename, action, data);
  try {
    return await fn(call, filename, root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

test('v1 migration preserves existing code snapshots and profile', async () =>
  database(async (call, filename) => {
    await execute(
      'python',
      [
        '-X',
        'utf8',
        '-c',
        `import runpy,sqlite3,sys; s=runpy.run_path(sys.argv[1]); db=sqlite3.connect(sys.argv[2]); db.executescript(s['SCHEMA']); db.execute("UPDATE users SET boj_handle='existing' WHERE id=1"); db.execute("INSERT INTO problems(source,external_id,title) VALUES('BOJ','1000','A+B')"); db.execute("INSERT INTO attempts(problem_id,code,duration_ms,local_result) VALUES(1,'old failed code',123,'failed')"); db.commit()`,
        script,
        filename,
      ],
      { windowsHide: true },
    );
    const status = await call('status');
    assert.equal(status.schemaVersion, 2);
    assert.equal(status.profile.boj_handle, 'existing');
    assert.equal((await call('attempt-get', { attemptId: 1 })).code, 'old failed code');
    assert.deepEqual(await call('learning-settings'), settings);
  }));

test('curriculum rejects missing prerequisites and cycles; date uses KST midnight', () => {
  validateCurriculum(curriculum);
  assert.throws(() => validateSettings({ ...settings, focus: 'sorting' }, curriculum), /선수/);
  assert.throws(
    () =>
      validateCurriculum([
        { id: 'a', prerequisites: ['b'] },
        { id: 'b', prerequisites: ['a'] },
      ]),
    /순환/,
  );
  assert.equal(learningDate(new Date('2026-12-05T15:00:00Z')), '2026-12-06');
});

test('daily plans exclude solved, closed and locked concepts, survive restart and carry over unfinished work', async () =>
  database(async (call) => {
    const problems = candidates();
    problems[2].isSolvable = false;
    problems[3].tags = [{ key: 'dp' }];
    await call('cache', { problems });
    await call('import', {
      repository: 'owner/repo',
      solutions: [{ problemId: 1000, title: 'existing', path: '백준/1000. a/a.py', sha: 'a' }],
    });
    const solved = await call('attempt', { problemId: 1001, code: 'print(1)', durationMs: 1, localResult: 'passed' });
    await call('confirm', { attemptId: solved.attemptId, verdict: 'AC', submissionId: '11111' });
    let refreshes = 0;
    const planner = new DailyPlanner(call, curriculum, async () => {
      refreshes++;
      throw new Error('offline');
    });
    const plan = await planner.generate('2026-12-06');
    assert.equal(plan.items.length, 10);
    const ids = plan.items.map((i) => i.problemId);
    assert.equal(new Set(ids).size, 10);
    assert.ok(ids.every((id) => ![1000, 1001, 1002, 1003].includes(id)));
    assert.deepEqual(
      (
        await new DailyPlanner(call, curriculum, async () => assert.fail('unexpected API')).generate('2026-12-06')
      ).items.map((i) => i.problemId),
      ids,
    );
    const local = await call('attempt', { problemId: ids[0], code: 'answer', durationMs: 1, localResult: 'passed' });
    assert.equal((await call('plan-get', { date: '2026-12-06' })).items.filter((i) => i.completed).length, 0);
    await call('confirm', { attemptId: local.attemptId, verdict: 'AC', submissionId: '22222' });
    assert.equal((await call('plan-get', { date: '2026-12-06' })).items.filter((i) => i.completed).length, 1);
    const next = await planner.generate('2026-12-07');
    assert.equal(next.items.length, 10);
    assert.deepEqual(
      next.items.slice(0, 9).map((i) => i.problemId),
      ids.slice(1),
    );
    assert.ok(!next.items.some((i) => i.problemId === ids[0]));
    assert.equal(refreshes, 0);
  }));

test('partial offline plans can be filled without replacing saved items; concurrent generation stays unique', async () =>
  database(async (call) => {
    await call('cache', { problems: candidates(4) });
    const planner = new DailyPlanner(call, curriculum, async () => {
      throw new Error('offline');
    });
    const partial = await planner.generate('2026-12-06');
    assert.equal(partial.items.length, 4);
    await call('cache', { problems: candidates(30) });
    const [a, b] = await Promise.all([planner.generate('2026-12-06'), planner.generate('2026-12-06')]);
    assert.equal(a.items.length, 10);
    assert.equal(b.items.length, 10);
    assert.deepEqual(
      a.items.slice(0, 4).map((i) => i.problemId),
      partial.items.map((i) => i.problemId),
    );
    assert.equal(new Set(b.items.map((i) => i.problemId)).size, 10);
  }));

test('each run preserves its failing or passing code and duplicate run IDs are idempotent', async () =>
  database(async (call) => {
    await call('cache', { problems: candidates(1) });
    const run = {
      number: '1000',
      code: 'wrong code',
      language: 'Python3',
      judgeId: 'run-one',
      durationMs: 10,
      results: [{ index: 0, result: '틀렸습니다', elapsed: 5, stdout: '0', stderr: '' }],
    };
    const first = await call('attempt', summarizeRun(run));
    assert.equal((await call('attempt', summarizeRun(run))).attemptId, first.attemptId);
    await call(
      'attempt',
      summarizeRun({
        ...run,
        code: 'correct code',
        judgeId: 'run-two',
        results: [{ ...run.results[0], result: '맞았습니다!!' }],
      }),
    );
    assert.equal((await call('attempt-list')).length, 2);
    assert.equal((await call('attempt-get', { attemptId: first.attemptId })).code, 'wrong code');
    assert.equal((await call('attempt-get', { attemptId: first.attemptId })).official_verdict, null);
  }));

test('Git sync uses only accepted code, avoids BaekjoonHub duplicates and retries a failed push without another commit', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lab-git-'));
  const bare = path.join(root, 'remote.git');
  const seed = path.join(root, 'seed');
  let failPush = false;
  let failClone = false;
  const git = async (args, cwd) => {
    if (args[0] === 'clone' && failClone) {
      failClone = false;
      await fs.mkdir(args[args.length - 1], { recursive: true });
      throw new Error('simulated clone failure');
    }
    if (args[0] === 'push' && failPush) {
      failPush = false;
      throw new Error('simulated network failure');
    }
    return (
      await execute('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
        cwd,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      })
    ).stdout;
  };
  try {
    await git(['init', '--bare', '--initial-branch=main', bare]);
    await git(['clone', bare, seed]);
    const folder = path.join(seed, '백준/Bronze/1000. A+B');
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'answer.py'), 'print(3)\n');
    await git(['add', '.'], seed);
    await git(['commit', '-m', 'existing BaekjoonHub answer'], seed);
    await git(['push', 'origin', 'HEAD'], seed);
    const sync = new GithubSync(path.join(root, 'managed'), git, () => bare);
    const accepted = { id: 1, problemId: 1000, language: 'Python3', code: 'print(3)', official_verdict: 'AC' };
    await assert.rejects(sync.sync('owner/repo', { ...accepted, official_verdict: 'WA' }), /정답/);
    failClone = true;
    await assert.rejects(sync.sync('owner/repo', accepted), /clone failure/);
    const duplicate = await sync.sync('owner/repo', accepted);
    assert.match(duplicate.message, /중복/);
    assert.equal((await git(['--git-dir', bare, 'rev-list', '--count', 'HEAD'])).trim(), '1');
    const next = { ...accepted, id: 2, problemId: 1001, code: 'print(4)' };
    failPush = true;
    await assert.rejects(sync.sync('owner/repo', next), /simulated/);
    await sync.sync('owner/repo', next);
    await sync.sync('owner/repo', next);
    assert.equal((await git(['--git-dir', bare, 'rev-list', '--count', 'HEAD'])).trim(), '2');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
