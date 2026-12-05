export interface ProblemSummary {
  problemId: number;
  titleKo: string;
  level: number;
  cached?: boolean;
}

interface CachedRow { external_id: string; title: string; difficulty: number | null }

export class ProblemManager {
  constructor(
    private online: (query: string, sort?: 'id' | 'random') => Promise<ProblemSummary[]>,
    private store: (action: string, data?: unknown) => Promise<unknown>,
  ) {}

  async cached(query: string): Promise<ProblemSummary[]> {
    const rows = await this.store('search', { query }) as CachedRow[];
    return rows.map(row => ({ problemId: Number(row.external_id), titleKo: row.title, level: row.difficulty || 0, cached: true }));
  }

  async search(query: string, sort: 'id' | 'random' = 'id'): Promise<ProblemSummary[]> {
    try {
      const problems = await this.online(query, sort);
      await this.store('cache', { problems });
      return problems;
    } catch (error) {
      // Cached text searches are useful offline; never replace random filters
      // with an unrelated cached recommendation.
      if (sort === 'random') throw error;
      const problems = await this.cached(query);
      if (problems.length === 0) throw error;
      return problems;
    }
  }
}
