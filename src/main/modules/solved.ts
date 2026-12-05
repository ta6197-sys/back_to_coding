import { type BrowserWindow } from 'electron';
import { ipc } from '@/main/utils';
import { ProblemManager } from '../../core/problem-manager';

export class SolvedAPI {
  constructor(private mainWindow: BrowserWindow, private client: ProblemManager) {}

  build() {
    const trusted = (event: Electron.IpcMainInvokeEvent) => {
      if (event.sender !== this.mainWindow.webContents || event.senderFrame !== this.mainWindow.webContents.mainFrame) {
        throw new Error('Unauthorized sender');
      }
    };
    ipc.handle('get-solved-tier', async (event, { data: { problemId } }) => {
      trusted(event);
      if (!/^\d+$/.test(problemId)) throw new Error('문제 번호 형식 오류');
      try {
        const item = (await this.client.search(problemId)).find(p => p.problemId === Number(problemId));
        if (item) return { data: { title: item.titleKo, level: item.level, tierBase64: '' } };
      } catch { /* Metadata is optional; the official BOJ page still works. */ }
      return { data: { title: `백준 ${problemId}`, level: 0, tierBase64: '' } };
    });
    ipc.handle('search-problem', async (event, { data: { query } }) => {
      trusted(event);
      return { data: await this.client.search(query) };
    });
    ipc.handle('create-random-problem', async (event, { data: { baekjoonId, tierRange } }) => {
      trusted(event);
      if (!Array.isArray(tierRange) || tierRange.length !== 2 || !tierRange.every(n => Number.isInteger(n) && n >= 1 && n <= 30)) {
        throw new Error('난이도 범위 오류');
      }
      if (baekjoonId && !/^[A-Za-z0-9_]{1,64}$/.test(baekjoonId)) throw new Error('계정 형식 오류');
      const query = `*${tierRange.join('..')} ${baekjoonId ? `!@${baekjoonId} ` : ''}%ko solvablein:boj`;
      const items = await this.client.search(query, 'random');
      return { data: items[0] || null };
    });
  }
}
