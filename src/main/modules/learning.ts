import { app, ipcMain, safeStorage, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { storageRequest } from '../../database/storage';
import { fetchArchive } from '../../integrations/github/archive';
import { SolvedClient } from '../../integrations/solved-ac/client';
import { ProblemManager } from '../../core/problem-manager';
import {
  DailyPlanner,
  learningDate,
  validateSettings,
  type Concept,
  type LearningSettings,
} from '../../core/daily-planner';
import { summarizeRun, type RunRecord } from '../../core/attempts';
import { GithubSync, type AcceptedAttempt } from '../../integrations/github/sync';

export function registerLearning(window: BrowserWindow) {
  const python = process.env.CODING_LAB_PYTHON || 'python';
  const assets = app.isPackaged ? path.join(process.resourcesPath, 'assets') : path.join(app.getAppPath(), 'assets');
  const database = path.join(app.getPath('userData'), 'my-coding-lab', 'learning.sqlite');
  const store = <T>(action: string, data: unknown = {}) =>
    storageRequest<T>(python, path.join(assets, 'lab', 'storage.py'), database, action, data);
  const solved = new SolvedClient(process.env.SOLVED_AC_CLIENT_ID || '', process.env.SOLVED_AC_CLIENT_SECRET || '');
  const problems = new ProblemManager((query, sort) => solved.search(query, sort), store);
  const curriculum = JSON.parse(fs.readFileSync(path.join(assets, 'lab', 'curriculum.json'), 'utf8')) as Concept[];
  const planner = new DailyPlanner(store, curriculum, (query) => problems.search(query, 'random'));
  const synchronizer = new GithubSync(path.join(path.dirname(database), 'github'));
  const secretFile = path.join(path.dirname(database), 'solved-credentials.enc');
  if (!solved.isConfigured() && fs.existsSync(secretFile) && safeStorage.isEncryptionAvailable()) {
    try {
      const credentials = JSON.parse(safeStorage.decryptString(fs.readFileSync(secretFile)));
      if (typeof credentials.clientId === 'string' && typeof credentials.clientSecret === 'string') {
        solved.configure(credentials.clientId, credentials.clientSecret);
      }
    } catch {
      /* A moved or damaged encrypted file must not prevent startup. */
    }
  }
  let busy = false;
  ipcMain.removeHandler('lab:request');
  ipcMain.handle('lab:request', async (event, action: unknown, input: unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
      throw new Error('Unauthorized sender');
    if (busy) throw new Error('이전 작업이 진행 중입니다.');
    const data = input as Record<string, unknown> | undefined;
    const text = (key: string, max = 100) => {
      const value = data?.[key];
      if (typeof value !== 'string' || value.length > max) throw new Error(`Invalid ${key}`);
      return value;
    };
    busy = true;
    try {
      if (action === 'workspace:get')
        return {
          status: { ...(await store<Record<string, unknown>>('status')), apiConfigured: solved.isConfigured() },
          plan: await store('plan-get', { date: learningDate() }),
          concepts: curriculum,
          settings: await store('learning-settings'),
          attempts: await store('attempt-list'),
        };
      if (action === 'daily-plan:get') return await store('plan-get', { date: learningDate() });
      if (action === 'daily-plan:generate') return await planner.generate();
      if (action === 'curriculum:get') return { concepts: curriculum, settings: await store('learning-settings') };
      if (action === 'curriculum:configure')
        return await store('learning-settings-save', validateSettings(input as LearningSettings, curriculum));
      if (action === 'attempt:list') return await store('attempt-list');
      if (action === 'attempt:get' || action === 'github:sync' || action === 'attempt:confirm-verdict') {
        const attemptId = data?.attemptId;
        if (!Number.isSafeInteger(attemptId) || (attemptId as number) <= 0) throw new Error('풀이 기록 ID 오류');
        if (action === 'attempt:get') return await store('attempt-get', { attemptId });
        if (action === 'attempt:confirm-verdict') {
          const verdict = text('verdict', 3);
          const submissionId = text('submissionId', 30);
          if (!['AC', 'WA', 'TLE', 'MLE', 'RE', 'CE'].includes(verdict) || !/^\d+$/.test(submissionId))
            throw new Error('공식 제출 번호와 판정을 확인하세요.');
          await store('confirm', { attemptId, verdict, submissionId });
          return await store('attempt-list');
        }
        const attempt = await store<AcceptedAttempt>('attempt-get', { attemptId });
        const profile = await store<{ profile: { github_repository: string } }>('status');
        try {
          const result = await synchronizer.sync(profile.profile.github_repository, attempt);
          await store('sync-record', { attemptId, status: 'synced', ...result });
          return result;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await store('sync-record', { attemptId, status: 'error', message: message.slice(0, 1000) });
          throw error;
        }
      }
      if (action === 'status')
        return { ...(await store<Record<string, unknown>>('status')), apiConfigured: solved.isConfigured() };
      if (action === 'configure-api') {
        const clientId = text('clientId', 300).trim();
        const clientSecret = text('clientSecret', 1000).trim();
        if (!clientId || !clientSecret) throw new Error('앱 ID와 Secret을 모두 입력하세요.');
        if (!safeStorage.isEncryptionAvailable())
          throw new Error('운영체제 보안 저장소를 사용할 수 없습니다. 환경변수를 사용하세요.');
        fs.mkdirSync(path.dirname(secretFile), { recursive: true });
        const encrypted = safeStorage.encryptString(JSON.stringify({ clientId, clientSecret }));
        fs.writeFileSync(`${secretFile}.tmp`, encrypted);
        fs.renameSync(`${secretFile}.tmp`, secretFile);
        solved.configure(clientId, clientSecret);
        return { apiConfigured: true };
      }
      if (action === 'initialize') {
        const bojHandle = text('bojHandle', 64);
        const githubRepository = text('githubRepository');
        if (!/^[A-Za-z0-9_]{1,64}$/.test(bojHandle) || !/^[\w.-]+\/[\w.-]+$/.test(githubRepository))
          throw new Error('계정 또는 저장소 형식을 확인하세요.');
        return await store('initialize', { bojHandle, githubRepository, goal: text('goal', 300) });
      }
      if (action === 'import') {
        const status = await store<{ profile: { github_repository: string } }>('status');
        const repository = status.profile.github_repository;
        const solutions = await fetchArchive(repository);
        return await store('import', { repository, solutions });
      }
      if (action === 'search') {
        return await problems.search(text('query', 70));
      }
      if (action === 'search-cache') return await problems.cached(text('query', 70));
      if (action === 'python-check')
        return await new Promise((resolve, reject) => {
          execFile(
            python,
            ['-I', '-X', 'utf8', '-c', 'import sys; a,b=map(int,sys.stdin.readline().split()); print(a+b)'],
            { timeout: 5000, windowsHide: true, maxBuffer: 65536 },
            (error, stdout) => {
              if (error) reject(error);
              else if (stdout.trim() !== '3') reject(new Error('Python 출력 불일치'));
              else resolve({ ok: true, output: stdout.trim() });
            },
          ).stdin?.end('1 2\n');
        });
      throw new Error('Unsupported learning action');
    } finally {
      busy = false;
    }
  });
  return {
    problems,
    recordRun: async (run: RunRecord) => {
      const attempt = summarizeRun(run);
      await store('ensure-problem', { problemId: attempt.problemId, title: `백준 ${attempt.problemId}` });
      await store('attempt', attempt);
    },
  };
}
