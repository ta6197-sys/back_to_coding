import { spawn } from 'node:child_process';

export function storageRequest<T>(python: string, script: string, database: string, action: string, data: unknown = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ['-I', '-X', 'utf8', script, database], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let error = '';
    const timer = setTimeout(() => child.kill(), 15000);
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.length > 4 * 1024 * 1024) child.kill();
    });
    child.stderr.on('data', (chunk) => { error = (error + chunk).slice(-2000); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.stdin.on('error', () => { /* close reports process failures */ });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const response = JSON.parse(output);
        if (code !== 0 || !response.ok) throw new Error(response.error || error || 'Storage failed');
        resolve(response.data as T);
      } catch (err) { reject(err); }
    });
    child.stdin.end(JSON.stringify({ action, data }));
  });
}
