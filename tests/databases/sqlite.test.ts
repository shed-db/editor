import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe } from 'vitest';
import { SQLITE_SHOP } from '../samples';
import { testOffers, testScenarios, type Scenario, type TestDatabase } from './support/scenarios';

const SCENARIOS: Scenario[] = [
    { name: 'the whole sample from nothing', before: '', after: SQLITE_SHOP },
    {
        name: 'columns that can be added in place',
        before: 'CREATE TABLE teams (id INTEGER PRIMARY KEY); CREATE TABLE t (id INTEGER PRIMARY KEY);',
        after: `CREATE TABLE teams (id INTEGER PRIMARY KEY);
            CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT 'x', n INT CHECK (n > 0), twice INT AS (n * 2), team_id INT REFERENCES teams ON DELETE SET NULL);`,
        rows: { insert: 'INSERT INTO t VALUES (7);', select: 'SELECT * FROM t', after: [{ id: 7, name: 'x', n: null, twice: null, team_id: null }] },
    },
    {
        name: 'columns that cannot',
        before: 'CREATE TABLE t (id INTEGER PRIMARY KEY);',
        after: 'CREATE TABLE t (id INTEGER PRIMARY KEY, code TEXT UNIQUE, made TEXT NOT NULL DEFAULT CURRENT_DATE, two INT AS (id * 2) STORED);',
        rows: { insert: 'INSERT INTO t VALUES (7);', select: 'SELECT id, code, two, made = CURRENT_DATE AS is_today FROM t', after: [{ id: 7, code: null, two: 14, is_today: 1 }] },
    },
    {
        name: 'a table that others refer to, made again with its indexes and triggers',
        before: `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, age TEXT); CREATE INDEX by_name ON users (name); CREATE VIEW v AS SELECT name FROM users;
            CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INT REFERENCES users (id) ON DELETE CASCADE);
            CREATE TRIGGER trim_name AFTER INSERT ON users BEGIN UPDATE users SET name = trim(name) WHERE id = NEW.id; END;`,
        after: `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, age INT CHECK (age > 0)); CREATE INDEX by_name ON users (name); CREATE VIEW v AS SELECT name FROM users;
            CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INT REFERENCES users (id) ON DELETE CASCADE);
            CREATE TRIGGER trim_name AFTER INSERT ON users BEGIN UPDATE users SET name = trim(name) WHERE id = NEW.id; END;`,
        rows: {
            insert: "INSERT INTO users VALUES (1, ' Ann ', '30'); INSERT INTO posts VALUES (5, 1);",
            select: 'SELECT u.name, u.age, p.id FROM users u JOIN posts p ON p.user_id = u.id',
            after: [{ name: 'Ann', age: 30, id: 5 }],
        },
    },
    {
        name: 'renamed table and column, with what hangs on them',
        before: 'CREATE TABLE users (id INTEGER PRIMARY KEY, mail TEXT CHECK (mail <> \'\')); CREATE INDEX by_mail ON users (mail); CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INT REFERENCES users (id));',
        after: 'CREATE TABLE people (id INTEGER PRIMARY KEY, email TEXT CHECK (email <> \'\')); CREATE INDEX by_mail ON people (email); CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INT REFERENCES people (id));',
        answers: { 'table users -> people': 'renamed', 'column people: mail -> email': 'renamed' },
        rows: { insert: "INSERT INTO users VALUES (1, 'a@b');", select: 'SELECT * FROM people', after: [{ id: 1, email: 'a@b' }] },
    },
    {
        name: 'renamed and changed at once',
        before: 'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, mail TEXT, old INT);',
        after: 'CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT, email TEXT NOT NULL);',
        answers: { 'table users -> people': 'renamed', 'column people: mail -> email': 'renamed' },
        rows: { insert: "INSERT INTO users VALUES (1, 'Ann', 'a@b', 3);", select: 'SELECT * FROM people', after: [{ id: 1, name: 'Ann', email: 'a@b' }] },
    },
    {
        name: 'keys, options and odd names',
        before: 'CREATE TABLE [Order Items] (a INT, "Group" TEXT, `c` REAL);',
        after: 'CREATE TABLE [Order Items] (a INT NOT NULL, "Group" TEXT, `c` REAL, PRIMARY KEY (a), UNIQUE ("Group", c)) STRICT, WITHOUT ROWID;',
    },
    {
        name: 'expressions and comments',
        before: 'CREATE TABLE t (id INTEGER PRIMARY KEY);',
        after: "CREATE TABLE t (id INTEGER PRIMARY KEY, a INT CHECK (a BETWEEN 1 AND 5 OR a IN (8, 9)) /* few */, b TEXT DEFAULT 'q' /* q; */); CREATE INDEX t_ab ON t (a DESC, lower(b)) WHERE a > 3;",
    },
    {
        name: 'columns without a type',
        before: 'CREATE TABLE t (a, b PRIMARY KEY);',
        after: 'CREATE TABLE t (a, b PRIMARY KEY, c NOT NULL DEFAULT 1);',
    },
];

/** SQLite keeps the text of a check only inside CREATE TABLE, so here the checks are counted. */
const SNAPSHOT = `
    WITH schema AS (SELECT * FROM sqlite_schema WHERE name <> 'sqlite_sequence')
    SELECT 'column' AS kind, m.name || '.' || c.name AS name, concat_ws('|', c.type, c."notnull", c.dflt_value, c.pk, c.hidden) AS definition FROM schema m, pragma_table_xinfo(m.name) c WHERE m.type IN ('table', 'view')
    UNION ALL SELECT 'index', m.name || '.' || CASE i.origin WHEN 'c' THEN i.name ELSE '' END, concat_ws('|', i."unique", i.origin, i.partial, (SELECT group_concat(coalesce(x.name, '?')) FROM pragma_index_info(i.name) x)) FROM schema m, pragma_index_list(m.name) i WHERE m.type = 'table'
    UNION ALL SELECT 'foreign key', m.name, concat_ws('|', f."from", f."table", f."to", f.on_delete, f.on_update) FROM schema m, pragma_foreign_key_list(m.name) f WHERE m.type = 'table'
    UNION ALL SELECT 'table', m.name, concat_ws('|', l.wr, l.strict, (length(m.sql) - length(replace(lower(m.sql), 'check', ''))) / 5) FROM schema m JOIN pragma_table_list l ON l.name = m.name WHERE m.type = 'table'
    UNION ALL SELECT type, name, sql FROM schema WHERE type IN ('view', 'trigger')
    ORDER BY 1, 2, 3`;

describe('drafted migrations on SQLite', () => {
    let connection: DatabaseSync;
    const database: TestDatabase = {
        reset: async () => {
            connection = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
        },
        run: async (sql) => connection.exec(sql),
        query: async (sql) => connection.prepare(sql).all().map((row) => ({ ...row })),
        queryValues: async (sql) => connection.prepare(sql).all().map((row) => Object.values(row)),
    };

    beforeEach(() => database.reset());
    testScenarios('sqlite', SCENARIOS, SNAPSHOT, () => database);
    testOffers('sqlite', () => database);
});
