import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { parseArchive } from './archive';

const execute = promisify(execFile);
export interface AcceptedAttempt {
  id: number;
  problemId: number | string;
  code: string;
  language: string;
  official_verdict: string | null;
}
export type GitCommand = (args: string[], cwd?: string) => Promise<string>;
const defaultGit: GitCommand = async (args, cwd) => {
  const result = await execute('git', args, {
    cwd,
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  return result.stdout;
};
const normalized = (code: string) => code.replace(/\r\n/g, '\n').trimEnd();

export class GithubSync {
  private running = false;

  constructor(
    private root: string,
    private git: GitCommand = defaultGit,
    private remoteUrl?: (repository: string) => string,
  ) {}

  async sync(repository: string, attempt: AcceptedAttempt) {
    if (this.running) throw new Error('다른 GitHub 동기화가 진행 중입니다.');
    if (attempt.official_verdict !== 'AC') throw new Error('공식 정답으로 확인한 풀이만 동기화할 수 있습니다.');
    if (!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error('저장소 형식 오류');
    const extensions: Record<string, string> = {
      Python: 'py',
      Python3: 'py',
      'C++14': 'cpp',
      'C++17': 'cpp',
      Java11: 'java',
      'node.js': 'js',
    };
    const extension = extensions[attempt.language];
    const id = String(attempt.problemId);
    if (!extension || !/^\d+$/.test(id)) throw new Error('지원하지 않는 언어 또는 문제 번호');
    this.running = true;
    try {
      const directory = path.join(this.root, createHash('sha256').update(repository).digest('hex').slice(0, 20));
      const url = this.remoteUrl ? this.remoteUrl(repository) : `https://github.com/${repository}.git`;
      await fs.mkdir(this.root, { recursive: true });
      let exists = true;
      try {
        await fs.access(path.join(directory, '.git'));
      } catch {
        exists = false;
      }
      if (!exists) {
        const temporary = `${directory}.clone-${randomUUID()}`;
        try {
          await this.git(['clone', '--', url, temporary]);
          await fs.rename(temporary, directory);
        } catch (error) {
          const resolved = path.resolve(temporary);
          if (resolved.startsWith(`${path.resolve(this.root)}${path.sep}`))
            await fs.rm(resolved, { recursive: true, force: true });
          throw error;
        }
      }
      if ((await this.git(['remote', 'get-url', 'origin'], directory)).trim() !== url)
        throw new Error('저장소 원격 주소가 변경되었습니다.');
      // This dedicated clone is managed only by the app; never reset user work.
      const dirty = (await this.git(['status', '--porcelain'], directory)).trim();
      if (dirty) throw new Error('동기화 복제본에 미커밋 변경이 있습니다. 로컬 학습 기록은 유지됩니다.');
      await this.git(['fetch', 'origin'], directory);
      let hasHead = true;
      try {
        await this.git(['rev-parse', '--verify', 'HEAD'], directory);
      } catch {
        hasHead = false;
      }
      if (hasHead) await this.git(['merge', '--ff-only', '@{upstream}'], directory);
      if (hasHead) {
        const tree = await this.git(['ls-tree', '-r', '-z', 'HEAD'], directory);
        const entries = tree.split('\0').flatMap((line) => {
          const match = line.match(/^100644 blob ([a-f0-9]+)\t([\s\S]+)$/);
          return match ? [{ sha: match[1], path: match[2], type: 'blob' }] : [];
        });
        for (const solution of parseArchive(entries).filter((p) => p.problemId === Number(id))) {
          const content = await this.git(['show', `HEAD:${solution.path}`], directory);
          if (normalized(content) === normalized(attempt.code)) {
            const head = (await this.git(['rev-parse', 'HEAD'], directory)).trim();
            const upstream = (await this.git(['rev-parse', '@{upstream}'], directory)).trim();
            if (head !== upstream) await this.git(['push', 'origin', 'HEAD'], directory);
            return {
              commitSha: (await this.git(['rev-parse', 'HEAD'], directory)).trim(),
              message: '같은 정답 코드가 이미 저장되어 있습니다. 중복 커밋하지 않았습니다.',
            };
          }
        }
      }
      const relative = `백준/MyCodingLab/${id}. 풀이/${id}.${extension}`;
      await this.git(['var', 'GIT_AUTHOR_IDENT'], directory);
      await this.git(['var', 'GIT_COMMITTER_IDENT'], directory);
      const filename = path.join(directory, relative);
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, attempt.code, 'utf8');
      await this.git(['add', '--', relative], directory);
      await this.git(['commit', '-m', `Solve BOJ ${id} (confirmed AC)`], directory);
      // A failed push leaves this local commit intact. A retry detects it above
      // and pushes the same commit instead of creating another one.
      await this.git(['push', 'origin', 'HEAD'], directory);
      return { commitSha: (await this.git(['rev-parse', 'HEAD'], directory)).trim(), message: '정답 코드 동기화 완료' };
    } finally {
      this.running = false;
    }
  }
}
