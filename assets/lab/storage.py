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
    elif action == 'ensure-problem':
        db.execute("INSERT OR IGNORE INTO problems(source,external_id,title) VALUES('BOJ',?,?)",(str(data['problemId']),data['title']))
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
        if data.get('runId'):
            existing = db.execute('SELECT id FROM attempts WHERE run_id=?',(data['runId'],)).fetchone()
            if existing:
                return {'attemptId':existing[0]}
        problem_id = db.execute("SELECT id FROM problems WHERE source='BOJ' AND external_id=?",
                                (str(data['problemId']),)).fetchone()
        if problem_id is None:
            raise ValueError('Cache the problem before saving an attempt')
        cursor = db.execute("""INSERT INTO attempts(problem_id,code,duration_ms,local_result,language,run_id,case_results)
            VALUES(?,?,?,?,?,?,?)""", (problem_id[0], data['code'], data['durationMs'], data['localResult'],
                data.get('language', 'Python'), data.get('runId'), json.dumps(data.get('caseResults', []))))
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
    elif action in STAGE2_ACTIONS:
        return stage2(db, action, data)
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
        db.execute('BEGIN IMMEDIATE')
        version = db.execute('PRAGMA user_version').fetchone()[0]
        if version > 2:
            raise ValueError('Database version is newer than this application')
        if version == 0:
            for statement in SCHEMA.split(';'):
                if statement.strip():
                    db.execute(statement)
        if version < 2:
            migrate_v2(db)
        return dispatch(db, action, data)


STAGE2_ACTIONS = {'learning-settings', 'learning-settings-save', 'snapshot', 'plan-get', 'plan-append', 'attempt-list', 'attempt-get', 'sync-record'}


def migrate_v2(db):
    migration = """
    ALTER TABLE attempts ADD COLUMN run_id TEXT;
    ALTER TABLE attempts ADD COLUMN case_results TEXT NOT NULL DEFAULT '[]';
    CREATE UNIQUE INDEX attempts_run ON attempts(run_id);
    CREATE TABLE learning_settings(id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
    INSERT INTO learning_settings VALUES(1,'{"focus":"io","completedConcepts":[],"targetDifficulty":5}');
    CREATE TABLE concepts(id TEXT PRIMARY KEY, name TEXT NOT NULL, level INTEGER NOT NULL, metadata TEXT NOT NULL);
    CREATE TABLE concept_dependencies(concept_id TEXT REFERENCES concepts(id), prerequisite_id TEXT REFERENCES concepts(id), PRIMARY KEY(concept_id,prerequisite_id), CHECK(concept_id!=prerequisite_id));
    CREATE TABLE daily_plans(id INTEGER PRIMARY KEY, date TEXT NOT NULL UNIQUE);
    CREATE TABLE daily_plan_items(plan_id INTEGER NOT NULL REFERENCES daily_plans(id), problem_id INTEGER NOT NULL REFERENCES problems(id), position INTEGER NOT NULL, reason TEXT NOT NULL, category TEXT NOT NULL, PRIMARY KEY(plan_id,problem_id), UNIQUE(plan_id,position));
    CREATE TABLE github_sync(attempt_id INTEGER PRIMARY KEY REFERENCES attempts(id), status TEXT NOT NULL CHECK(status IN ('synced','error')), commit_sha TEXT, message TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    PRAGMA user_version=2;
    """
    for statement in migration.split(';'):
        if statement.strip():
            db.execute(statement)
    curriculum = json.loads(Path(__file__).with_name('curriculum.json').read_text(encoding='utf-8'))
    for concept in curriculum:
        db.execute('INSERT INTO concepts VALUES(?,?,?,?)', (concept['id'],concept['name'],concept['level'],json.dumps(concept)))
    for concept in curriculum:
        for prerequisite in concept['prerequisites']:
            db.execute('INSERT INTO concept_dependencies VALUES(?,?)', (concept['id'],prerequisite))


def solved_ids(db):
    return {r[0] for r in db.execute("SELECT problem_id FROM imported_solutions UNION SELECT problem_id FROM attempts WHERE official_verdict='AC'")}


def plan_get(db, date):
    plan = db.execute('SELECT id,date FROM daily_plans WHERE date=?', (date,)).fetchone()
    if not plan:
        return {'date': date, 'items': []}
    solved = solved_ids(db)
    items = []
    for row in db.execute("""SELECT i.*,p.external_id,p.title,p.difficulty FROM daily_plan_items i JOIN problems p ON p.id=i.problem_id
        WHERE i.plan_id=? ORDER BY i.position""", (plan['id'],)):
        item = dict(row)
        item['problemId'] = int(item['external_id'])
        item['completed'] = item['problem_id'] in solved
        items.append(item)
    return {'date': date, 'items': items}


def stage2(db, action, data):
    if action == 'learning-settings':
        return json.loads(db.execute('SELECT value FROM learning_settings WHERE id=1').fetchone()[0])
    if action == 'learning-settings-save':
        db.execute('UPDATE learning_settings SET value=? WHERE id=1', (json.dumps(data),))
        return data
    if action == 'snapshot':
        solved = solved_ids(db)
        problems = []
        for row in db.execute("SELECT * FROM problems WHERE source='BOJ'"):
            p = dict(row)
            p['problemId'] = int(p['external_id'])
            p['metadata'] = json.loads(p['metadata'])
            p['solved'] = p['id'] in solved
            problems.append(p)
        previous = db.execute('SELECT date FROM daily_plans WHERE date<? ORDER BY date DESC LIMIT 1', (data['date'],)).fetchone()
        return {'problems': problems, 'settings': stage2(db,'learning-settings',{}),
                'carryover': [i for i in plan_get(db,previous['date'])['items'] if not i['completed']] if previous else []}
    if action == 'plan-get':
        return plan_get(db, data['date'])
    if action == 'plan-append':
        db.execute('INSERT OR IGNORE INTO daily_plans(date) VALUES(?)',(data['date'],))
        plan_id = db.execute('SELECT id FROM daily_plans WHERE date=?',(data['date'],)).fetchone()[0]
        existing = {r[0] for r in db.execute('SELECT problem_id FROM daily_plan_items WHERE plan_id=?',(plan_id,))}
        solved = solved_ids(db)
        for item in data['items']:
            if len(existing) >= 10:
                break
            row = db.execute("SELECT id FROM problems WHERE source='BOJ' AND external_id=?",(str(item['problemId']),)).fetchone()
            if row is None or row[0] in existing or row[0] in solved:
                continue
            db.execute('INSERT INTO daily_plan_items VALUES(?,?,?,?,?)',(plan_id,row[0],len(existing),item['reason'],item['category']))
            existing.add(row[0])
        return plan_get(db,data['date'])
    if action == 'attempt-list':
        return [dict(r) for r in db.execute("""SELECT a.id,p.external_id AS problemId,p.title,a.language,a.duration_ms,a.local_result,a.official_verdict,a.submission_id,a.created_at,s.status AS sync_status,s.message AS sync_message
            FROM attempts a JOIN problems p ON p.id=a.problem_id LEFT JOIN github_sync s ON s.attempt_id=a.id ORDER BY a.id DESC LIMIT 50""")]
    if action == 'attempt-get':
        row = db.execute("""SELECT a.*,p.external_id AS problemId,p.title FROM attempts a JOIN problems p ON p.id=a.problem_id WHERE a.id=?""",(data['attemptId'],)).fetchone()
        if row is None:
            raise ValueError('Attempt not found')
        return dict(row)
    if action == 'sync-record':
        db.execute("""INSERT INTO github_sync(attempt_id,status,commit_sha,message) VALUES(?,?,?,?)
            ON CONFLICT(attempt_id) DO UPDATE SET status=excluded.status,commit_sha=excluded.commit_sha,message=excluded.message,updated_at=CURRENT_TIMESTAMP""",
            (data['attemptId'],data['status'],data.get('commitSha'),data['message']))
        return {'status':data['status']}
    raise ValueError('Unsupported action')


if __name__ == '__main__':
    try:
        payload = json.load(sys.stdin)
        result = request(sys.argv[1], payload['action'], payload.get('data', {}))
        print(json.dumps({'ok': True, 'data': result}, ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({'ok': False, 'error': str(exc)}, ensure_ascii=True))
        sys.exit(1)
