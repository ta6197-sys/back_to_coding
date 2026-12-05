import { app, ipcMain, safeStorage, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { storageRequest } from '../../database/storage';
import { fetchArchive } from '../../integrations/github/archive';
import { SolvedClient } from '../../integrations/solved-ac/client';
import { ProblemManager } from '../../core/problem-manager';

export function registerLearning(window: BrowserWindow) {
  const python = process.env.CODING_LAB_PYTHON || 'python';
  const assets = app.isPackaged ? path.join(process.resourcesPath, 'assets') : path.join(app.getAppPath(), 'assets');
  const database = path.join(app.getPath('userData'), 'my-coding-lab', 'learning.sqlite');
  const store = <T>(action: string, data: unknown = {}) => storageRequest<T>(python, path.join(assets, 'lab', 'storage.py'), database, action, data);
  const solved = new SolvedClient(process.env.SOLVED_AC_CLIENT_ID || '', process.env.SOLVED_AC_CLIENT_SECRET || '');
  const problems = new ProblemManager((query, sort) => solved.search(query, sort), store);
  const secretFile = path.join(path.dirname(database), 'solved-credentials.enc');
  if (!solved.isConfigured() && fs.existsSync(secretFile) && safeStorage.isEncryptionAvailable()) {
    try {
      const credentials = JSON.parse(safeStorage.decryptString(fs.readFileSync(secretFile)));
      if (typeof credentials.clientId === 'string' && typeof credentials.clientSecret === 'string') {
        solved.configure(credentials.clientId, credentials.clientSecret);
      }
    } catch { /* A moved or damaged encrypted file must not prevent startup. */ }
  }
  let busy = false;
  ipcMain.removeHandler('lab:request');
  ipcMain.handle('lab:request', async (event, action: unknown, input: unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Unauthorized sender');
    if (busy) throw new Error('이전 작업이 진행 중입니다.');
    const data = input as Record<string, unknown> | undefined;
    const text = (key: string, max = 100) => {
      const value = data?.[key];
      if (typeof value !== 'string' || value.length > max) throw new Error(`Invalid ${key}`);
      return value;
    };
    busy = true;
    try {
      if (action === 'status') return { ...await store<Record<string, unknown>>('status'), apiConfigured: solved.isConfigured() };
      if (action === 'configure-api') {
        const clientId = text('clientId', 300).trim();
        const clientSecret = text('clientSecret', 1000).trim();
        if (!clientId || !clientSecret) throw new Error('앱 ID와 Secret을 모두 입력하세요.');
        if (!safeStorage.isEncryptionAvailable()) throw new Error('운영체제 보안 저장소를 사용할 수 없습니다. 환경변수를 사용하세요.');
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
        if (!/^[A-Za-z0-9_]{1,64}$/.test(bojHandle) || !/^[\w.-]+\/[\w.-]+$/.test(githubRepository)) throw new Error('계정 또는 저장소 형식을 확인하세요.');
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
      if (action === 'python-check') return await new Promise((resolve, reject) => {
        execFile(python, ['-I', '-X', 'utf8', '-c', 'import sys; a,b=map(int,sys.stdin.readline().split()); print(a+b)'],
          { timeout: 5000, windowsHide: true, maxBuffer: 65536 }, (error, stdout) => {
            if (error) reject(error);
            else if (stdout.trim() !== '3') reject(new Error('Python 출력 불일치'));
            else resolve({ ok: true, output: stdout.trim() });
          }).stdin?.end('1 2\n');
      });
      throw new Error('Unsupported learning action');
    } finally { busy = false; }
  });
  return problems;
}
