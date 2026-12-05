// Run with: node_modules/.bin/electron electron-smoke.cjs
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'coding-lab-smoke-'));
app.setPath('userData', data);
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
        await window.electron.learning.request('configure-api', { clientId: 'smoke-app', clientSecret: 'smoke-secret' });
        if (!(await window.electron.learning.request('status')).apiConfigured) throw new Error('Encrypted credential settings failed');
        const button = [...document.querySelectorAll('button')].find(node => node.textContent.includes('My Coding Lab'));
        if (!button) throw new Error('Learning settings button missing');
        button.click();
        return { initial, saved, python, judged };
      })()`);
      await new Promise(resolve => setTimeout(resolve, 1000));
      const hasDialog = await window.webContents.executeJavaScript("Boolean(document.querySelector('[aria-label=\"학습 환경 설정\"]'))");
      if (!hasDialog) throw new Error('Learning settings did not render');
      fs.writeFileSync(path.join(output, 'window.png'), (await window.capturePage()).toPNG());
      fs.writeFileSync(path.join(output, 'integration.json'), JSON.stringify(result, null, 2));
      finish(0, 'Electron renderer, preload, IPC, SQLite and Python smoke checks passed');
    } catch (error) { finish(1, error.stack || String(error)); }
  });
});
process.on('uncaughtException', error => finish(1, error.stack || String(error)));
process.on('unhandledRejection', error => finish(1, String(error)));
require('./release/app/dist/main/main.js');
