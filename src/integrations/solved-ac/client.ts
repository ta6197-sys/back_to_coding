export class SolvedClient {
  private blockedUntil = 0;

  constructor(private clientId: string, private clientSecret: string, private request: typeof fetch = fetch) {}

  configure(clientId: string, clientSecret: string) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
  }

  isConfigured() { return Boolean(this.clientId && this.clientSecret); }

  private async get(path: string, params: Record<string, string> = {}): Promise<any> {
    if (!this.clientId || !this.clientSecret) throw new Error('SOLVED_AC_CLIENT_ID와 SOLVED_AC_CLIENT_SECRET 환경변수를 설정하세요.');
    if (Date.now() < this.blockedUntil) throw new Error('solved.ac 호출 제한 대기 중입니다.');
    const url = new URL(`https://solved.ac/api/v4${path}`);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
    const response = await this.request(url.toString(), {
      headers: { 'x-client-id': this.clientId, 'x-client-secret': this.clientSecret, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after')) || 30;
      this.blockedUntil = Date.now() + Math.min(86400, Math.max(1, seconds)) * 1000;
    }
    if (!response.ok) throw new Error(`solved.ac 조회 실패 (${response.status})`);
    return response.json();
  }

  async search(query: string, sort: 'id' | 'random' = 'id') {
    if (!query.trim() || query.length > 70) throw new Error('검색어를 1~70자로 입력하세요.');
    const data = await this.get('/problems', { q: `${query.trim()} in:boj`, page: '1', sort });
    if (!Array.isArray(data.problems) || data.diagnostics?.length) throw new Error('solved.ac 검색 응답 또는 검색식 오류');
    // v4 problemId is NOT a BOJ ID. Resolve the BOJ URL in the detail response.
    const result = [];
    for (const item of data.problems.slice(0, 10)) {
      if (!Number.isInteger(item.problemId) || typeof item.subId !== 'string') throw new Error('문제 식별자 오류');
      const detail = await this.get(`/problems/${item.problemId}`, { sub: item.subId });
      if (detail.problemId !== item.problemId || detail.subId !== item.subId) throw new Error('문제 상세 식별자 불일치');
      const link = detail.ojLinks?.find((value: any) => value.ojId === 'boj' && /^https:\/\/(?:www\.)?acmicpc\.net\/problem\/\d+$/.test(value.url));
      if (link) result.push({
        problemId: Number(link.url.split('/').pop()),
        titleKo: detail.titles?.find((title: any) => title.language === 'ko')?.title || detail.titles?.[0]?.title || '제목 없음',
        level: Number.isInteger(detail.level) ? detail.level as number : 0, tags: detail.tags || [], url: link.url,
        isSolvable: !detail.noRatingReasons?.includes('judgeOff'),
        solvedId: item.problemId, subId: item.subId,
      });
    }
    return result;
  }
}
