// Run with: node_modules/.bin/electron electron-smoke.cjs
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
process.env.CODING_LAB_SMOKE = '1';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'coding-lab-smoke-'));
app.setPath('userData', data);
// Synthetic, explicitly named candidates exist only in this temporary test DB.
execFileSync(
  process.env.CODING_LAB_PYTHON || 'python',
  ['-I', '-X', 'utf8', path.resolve('assets/lab/storage.py'), path.join(data, 'my-coding-lab', 'learning.sqlite')],
  {
    windowsHide: true,
    input: JSON.stringify({
      action: 'cache',
      data: {
        problems: Array.from({ length: 30 }, (_, i) => ({
          problemId: 1000 + i,
          titleKo: `통합 테스트 후보 ${1000 + i}`,
          level: 3,
          tags: [{ key: 'implementation' }],
          isSolvable: true,
        })),
      },
    }),
  },
);
const output = path.resolve('.cache/electron-smoke');
fs.mkdirSync(output, { recursive: true });
let finished = false;
const finish = (code, message) => {
  if (finished) return;
  finished = true;
  console.log(message);
  fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({ ok: code === 0, message }, null, 2));
  app.exit(code);
};
setTimeout(() => finish(1, 'Electron startup timed out'), 45000);
app.on('browser-window-created', (_event, window) => {
  window.webContents.once('did-finish-load', async () => {
    if (finished || !window.webContents.getURL().includes('index.html')) return;
    try {
      const result = await window.webContents.executeJavaScript(`(async () => {
        if (!window.electron?.learning) throw new Error('Preload API missing');
        const initial = await window.electron.learning.request('status');
        await window.electron.learning.request('initialize', { bojHandle: 'smoke_test', githubRepository: 'ta6197-sys/BaekjoonHub', goal: 'Python' });
        const python = await window.electron.learning.request('python-check');
        const saved = await window.electron.learning.request('status');
        if (saved.profile.boj_handle !== 'smoke_test' || python.output !== '3') throw new Error('IPC integration failed');
        const code = 'a,b=map(int,input().split());print(a+b)';
        await window.electron.ipcRenderer.invoke('save-code', { data: { number: '1000', language: 'Python3', code: 'print(0)' } });
        const judged = await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => { stop(); reject(new Error('Existing Python runner timed out')); }, 15000);
          const stop = window.electron.ipcRenderer.on('judge-result', message => {
            if (message.data.id !== 'smoke-judge') return;
            clearTimeout(timeout); stop(); resolve(message.data);
          });
          window.electron.ipcRenderer.sendMessage('judge-start', { data: { number: '1000', language: 'Python3', code, judgeId: 'smoke-judge', testCase: { inputs: ['1 2'], outputs: ['3'] } } });
        });
        if (judged.result !== '맞았습니다!!') throw new Error('Existing Python runner failed: ' + judged.result);
        const records = await window.electron.learning.request('attempt:list');
        if (records.length !== 1 || records[0].local_result !== 'passed' || records[0].official_verdict !== null) throw new Error('Run journal did not separate local result and official verdict');
        const snapshot = await window.electron.learning.request('attempt:get', { attemptId: records[0].id });
        if (snapshot.code !== code) throw new Error('Code snapshot was not preserved');
        const plan = await window.electron.learning.request('daily-plan:generate');
        if (plan.items.length !== 10 || plan.items.some(item => item.completed)) throw new Error('Daily plan generation failed');
        await window.electron.learning.request('attempt:confirm-verdict', { attemptId: records[0].id, submissionId: '900000001', verdict: 'AC' });
        const confirmedPlan = await window.electron.learning.request('daily-plan:get');
        if (confirmedPlan.items.filter(item => item.completed).length !== 1) throw new Error('Official confirmation did not update the daily plan');
        const repeated = await window.electron.learning.request('daily-plan:generate');
        if (JSON.stringify(repeated.items.map(item => item.problemId)) !== JSON.stringify(plan.items.map(item => item.problemId))) throw new Error('Daily plan changed on a second request');
        await window.electron.learning.request('configure-api', { clientId: 'smoke-app', clientSecret: 'smoke-secret' });
        if (!(await window.electron.learning.request('status')).apiConfigured) throw new Error('Encrypted credential settings failed');
        const button = [...document.querySelectorAll('button')].find(node => node.textContent.includes('My Coding Lab'));
        if (!button) throw new Error('Learning settings button missing');
        button.click();
        return { initial, saved, python, judged, plan, confirmedPlan };
      })()`);
      const waitFor = async (expression) => {
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
          if (await window.webContents.executeJavaScript(expression)) return;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        throw new Error('Rendered learning view did not become ready: ' + expression);
      };
      const ready = `Boolean(document.querySelector('[aria-label="My Coding Lab"][data-learning-ready="true"]'))`;
      await waitFor(ready);
      const validDashboard = await window.webContents.executeJavaScript(`(() => {
        const dialog = document.querySelector('[aria-label="My Coding Lab"]');
        const rect = dialog.getBoundingClientRect();
        const visible = document.elementFromPoint(rect.left + 40, rect.top + 40)?.closest('[aria-label="My Coding Lab"]');
        return Boolean(visible) && dialog.querySelectorAll('[data-plan-problem]').length === 10 && dialog.textContent.includes('1 / 10');
      })()`);
      if (!validDashboard) throw new Error('Dashboard is obscured or its saved plan did not render');
      fs.writeFileSync(path.join(output, 'window.png'), (await window.capturePage()).toPNG());
      await window.webContents.executeJavaScript(
        `[...document.querySelectorAll('nav[aria-label="학습 메뉴"] button')].find(node => node.textContent === '학습 트리').click()`,
      );
      await waitFor(ready + ` && document.querySelectorAll('[data-concept-id]').length === 15`);
      fs.writeFileSync(path.join(output, 'tree.png'), (await window.capturePage()).toPNG());
      await window.webContents.executeJavaScript(
        `[...document.querySelectorAll('nav[aria-label="학습 메뉴"] button')].find(node => node.textContent === '풀이 기록').click()`,
      );
      await waitFor(ready + ` && Boolean(document.querySelector('[data-attempt-id]'))`);
      await window.webContents.executeJavaScript(`document.querySelector('[data-attempt-id]').click()`);
      await waitFor(ready + ` && document.querySelector('[data-code-snapshot]')?.textContent.includes('print(a+b)')`);
      fs.writeFileSync(path.join(output, 'records.png'), (await window.capturePage()).toPNG());
      fs.writeFileSync(path.join(output, 'integration.json'), JSON.stringify(result, null, 2));
      finish(0, 'Electron renderer, preload, IPC, SQLite and Python smoke checks passed');
    } catch (error) {
      finish(1, error.stack || String(error));
    }
  });
});
process.on('uncaughtException', (error) => finish(1, error.stack || String(error)));
process.on('unhandledRejection', (error) => finish(1, String(error)));
require('./release/app/dist/main/main.js');
