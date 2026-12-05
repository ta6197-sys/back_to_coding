export interface ArchiveEntry { path: string; type: string; sha: string }

// BaekjoonHub directories contain Unicode spaces between the ID and title.
// Only accepted-code archives inside the Baekjoon root are imported.
export function parseArchive(entries: ArchiveEntry[]) {
  const extensions = /\.(py|cpp|cc|c|java|js|ts|rs|go|kt|swift|rb|cs)$/i;
  return entries.flatMap((entry) => {
    if (entry.type !== 'blob' || !extensions.test(entry.path)) return [];
    const parts = entry.path.split('/');
    const root = parts.findIndex((part) => part === '백준' || part.toLowerCase() === 'baekjoon');
    if (root < 0) return [];
    const folder = parts.slice(root + 1, -1).find((part) => /^\d+\./.test(part));
    const match = folder?.match(/^(\d+)\.[\s\u2000-\u200b]*(.+)$/u);
    if (!match || Number(match[1]) < 1) return [];
    return [{ problemId: Number(match[1]), title: match[2], path: entry.path, sha: entry.sha }];
  });
}

export async function fetchArchive(repository: string, request: typeof fetch = fetch) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('owner/repository 형식으로 입력하세요.');
  const get = async (path: string) => {
    const response = await request(`https://api.github.com/repos/${repository}${path}`, {
      headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`GitHub 조회 실패 (${response.status})`);
    return response.json();
  };
  const metadata = await get('');
  const tree = await get(`/git/trees/${encodeURIComponent(metadata.default_branch)}?recursive=1`);
  if (tree.truncated) throw new Error('저장소 트리가 잘렸습니다. 부분 이력을 저장하지 않았습니다.');
  if (!Array.isArray(tree.tree)) throw new Error('GitHub 응답 형식 오류');
  return parseArchive(tree.tree);
}
