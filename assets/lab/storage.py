"""One-request SQLite adapter; business logic remains in TypeScript.

Python is already required for learning. This avoids an Electron native ABI
dependency during bootstrap. stdin/stdout carry JSON; no HTTP server is used.
"""
import json
import sqlite3
import sys
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY CHECK(id=1), boj_handle TEXT NOT NULL DEFAULT '',
  github_repository TEXT NOT NULL DEFAULT '', goal TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO users(id) VALUES(1);
CREATE TABLE IF NOT EXISTS problems (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('BOJ','GENERATED')),
  external_id TEXT NOT NULL, title TEXT NOT NULL, difficulty INTEGER,
  metadata TEXT NOT NULL DEFAULT '{}', cached_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source,external_id)
);
CREATE TABLE IF NOT EXISTS imported_solutions (
  repository TEXT NOT NULL, path TEXT NOT NULL, blob_sha TEXT NOT NULL,
  problem_id INTEGER NOT NULL REFERENCES problems(id),
  imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(repository,path)
);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY, problem_id INTEGER NOT NULL REFERENCES problems(id),
  code TEXT NOT NULL, language TEXT NOT NULL DEFAULT 'Python',
  duration_ms INTEGER NOT NULL CHECK(duration_ms>=0),
  local_result TEXT NOT NULL CHECK(local_result IN ('not_run','passed','failed','error','timeout')),
  official_verdict TEXT CHECK(official_verdict IN ('AC','WA','TLE','MLE','RE','CE')),
  submission_id TEXT UNIQUE, verdict_source TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK((official_verdict IS NULL AND submission_id IS NULL AND verdict_source IS NULL)
     OR (official_verdict IS NOT NULL AND submission_id IS NOT NULL AND verdict_source='manual'))
);
CREATE INDEX IF NOT EXISTS attempts_problem ON attempts(problem_id,created_at);
PRAGMA user_version=1;
"""


def dispatch(db, action, data):
    if action == 'initialize':
        db.execute('UPDATE users SET boj_handle=?,github_repository=?,goal=? WHERE id=1',
                   (data['bojHandle'], data['githubRepository'], data.get('goal', '')))
    elif action == 'cache':
        for p in data['problems']:
            db.execute("""INSERT INTO problems(source,external_id,title,difficulty,metadata)
                VALUES('BOJ',?,?,?,?) ON CONFLICT(source,external_id) DO UPDATE SET
                title=excluded.title,difficulty=excluded.difficulty,metadata=excluded.metadata,
                cached_at=CURRENT_TIMESTAMP""",
                       (str(p['problemId']), p['titleKo'], p.get('level'), json.dumps(p)))
    elif action == 'import':
        for p in data['solutions']:
            db.execute("INSERT OR IGNORE INTO problems(source,external_id,title) VALUES('BOJ',?,?)",
                       (str(p['problemId']), p['title']))
            problem_id = db.execute("SELECT id FROM problems WHERE source='BOJ' AND external_id=?",
                                    (str(p['problemId']),)).fetchone()[0]
            db.execute("""INSERT INTO imported_solutions(repository,path,blob_sha,problem_id)
                VALUES(?,?,?,?) ON CONFLICT(repository,path) DO UPDATE SET
                blob_sha=excluded.blob_sha,problem_id=excluded.problem_id""",
                       (data['repository'], p['path'], p['sha'], problem_id))
    elif action == 'attempt':
        problem_id = db.execute("SELECT id FROM problems WHERE source='BOJ' AND external_id=?",
                                (str(data['problemId']),)).fetchone()
        if problem_id is None:
            raise ValueError('Cache the problem before saving an attempt')
        cursor = db.execute("""INSERT INTO attempts(problem_id,code,duration_ms,local_result)
            VALUES(?,?,?,?)""", (problem_id[0], data['code'], data['durationMs'], data['localResult']))
        return {'attemptId': cursor.lastrowid}
    elif action == 'confirm':
        if not str(data['submissionId']).isdigit():
            raise ValueError('A numeric BOJ submission ID is required')
        cursor = db.execute("""UPDATE attempts SET official_verdict=?,submission_id=?,verdict_source='manual'
            WHERE id=? AND official_verdict IS NULL""",
                            (data['verdict'], str(data['submissionId']), data['attemptId']))
        if cursor.rowcount != 1:
            raise ValueError('Attempt missing or already confirmed')
    elif action == 'search':
        return [dict(r) for r in db.execute("""SELECT * FROM problems WHERE source='BOJ'
            AND (external_id=? OR title LIKE ?) ORDER BY external_id LIMIT 50""",
                                           (data['query'], '%' + data['query'] + '%'))]
    elif action != 'status':
        raise ValueError('Unsupported storage action')
    return {
        'schemaVersion': db.execute('PRAGMA user_version').fetchone()[0],
        'profile': dict(db.execute('SELECT * FROM users WHERE id=1').fetchone()),
        'problemCount': db.execute('SELECT count(*) FROM problems').fetchone()[0],
        'importedProblemCount': db.execute('SELECT count(DISTINCT problem_id) FROM imported_solutions').fetchone()[0],
        'attemptCount': db.execute('SELECT count(*) FROM attempts').fetchone()[0],
    }


def request(filename, action, data):
    Path(filename).parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(filename, timeout=10) as db:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        version = db.execute('PRAGMA user_version').fetchone()[0]
        if version > 1:
            raise ValueError('Database version is newer than this application')
        if version == 0:
            db.executescript(SCHEMA)
        return dispatch(db, action, data)


if __name__ == '__main__':
    try:
        payload = json.load(sys.stdin)
        result = request(sys.argv[1], payload['action'], payload.get('data', {}))
        print(json.dumps({'ok': True, 'data': result}, ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({'ok': False, 'error': str(exc)}, ensure_ascii=True))
        sys.exit(1)
