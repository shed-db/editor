import { describe, expect, it } from 'vitest';
import { combineRenames } from '../../../src/domain/comparison/combinedRenames';
import type { Rename, RenameAnswers } from '../../../src/domain/comparison/renames';
import { planDatabaseUpdate, type DatabaseUpdateOptions } from '../../../src/domain/database/databaseUpdate';
import { followDatabase } from '../../../src/domain/database/scriptFollowing';
import { getDialect } from '../../../src/domain/dialects';
import { readSchema } from '../../../src/domain/reading/schemaReader';

const dialect = getDialect('postgresql');
const catalog = dialect.catalog!;
const read = (sql: string) => readSchema(sql, dialect);
const plan = (database: string, script: string, options?: DatabaseUpdateOptions) => planDatabaseUpdate(read(database), read(script), dialect, catalog, options);

describe('updating a database', () => {
    const USERS = 'CREATE TABLE users (id integer NOT NULL, email text);';

    it('leaves what only the database has alone, until it is told to drop it', () => {
        const database = `${USERS} CREATE TABLE logs (id integer); CREATE TRIGGER t BEFORE INSERT ON logs EXECUTE FUNCTION f(); CREATE VIEW v AS SELECT id FROM logs;`;
        const { script, onlyInDatabase } = plan(database, USERS);
        expect(script.sql).toBe('');
        expect(onlyInDatabase.map(({ id, what, name }) => [id, what, name])).toEqual([
            ['table logs', 'table', 'logs'],
            ['view v', 'view', 'v'],
        ]);
        const dropped = plan(database, USERS, { dropped: new Set(['table logs', 'view v']) });
        expect(dropped.script.steps.map(({ sql }) => sql)).toEqual(['DROP VIEW v;', 'DROP TRIGGER t ON logs;', 'DROP TABLE logs;']);
        expect(dropped.rowChecks.map(({ sql, describe }) => [sql, describe(2)])).toEqual([['SELECT COUNT(*) FROM logs', '2 rows of logs will be deleted with the table.']]);
    });

    it('makes a view that only the database has again when a table it uses changes', () => {
        const { script } = plan('CREATE TABLE users (id integer); CREATE VIEW v AS SELECT id FROM users;', 'CREATE TABLE users (id bigint);');
        expect(script.steps.map(({ sql }) => sql)).toEqual(['DROP VIEW v;', 'ALTER TABLE users ALTER COLUMN id TYPE bigint USING id::bigint;', 'CREATE VIEW v AS SELECT id FROM users;']);
    });

    it('knows what was renamed from the migrations before, and asks about the rest', () => {
        const script = 'CREATE TABLE people (id integer NOT NULL, mail text);';
        const renames: Rename[] = [
            { kind: 'table', table: 'people', from: 'users', to: 'people' },
            { kind: 'column', table: 'people', from: 'email', to: 'mail' },
        ];
        const known = plan(USERS, script, { renames });
        expect(known.questions).toEqual([]);
        expect(known.script.steps.map(({ sql }) => sql)).toEqual(['ALTER TABLE users RENAME TO people;', 'ALTER TABLE people RENAME COLUMN email TO mail;']);
        expect(plan(USERS, script).questions.map(({ id }) => id)).toEqual(['table users -> people', 'column people: email -> mail']);
    });

    it('compares a view with how the database wrote it down the last time', () => {
        const written = `${USERS} CREATE VIEW v AS SELECT count(*) AS n FROM users WHERE email LIKE 'a%';`;
        const printed = `${USERS} CREATE VIEW v AS SELECT count(1) AS n FROM users WHERE (email ~~ 'a%'::text);`;
        expect(plan(printed, written).summary).toHaveLength(1);
        expect(plan(printed, written, { known: { written, printed } }).summary).toEqual([]);
        expect(plan(printed, written.replace('a%', 'b%'), { known: { written, printed } }).summary).toHaveLength(1);
        expect(plan(printed.replace('a%', 'b%'), written, { known: { written, printed } }).summary).toHaveLength(1);
    });

    it('asks the rows what stands in the way, by the names they have now', () => {
        const { rowChecks } = plan(
            'CREATE TABLE a (id integer PRIMARY KEY); CREATE TABLE t (id integer, old varchar(9), a_id integer, gone text, n text);',
            'CREATE TABLE a (id integer PRIMARY KEY); CREATE TABLE t (id integer NOT NULL, name varchar(5) UNIQUE, a_id integer REFERENCES a, n integer, must integer NOT NULL, CHECK (id > 0));',
            { renames: [{ kind: 'column', table: 't', from: 'old', to: 'name' }] }
        );
        expect(rowChecks.map(({ sql, ifFound, describe }) => `${ifFound}: ${sql} -- ${describe(1)}`)).toMatchInlineSnapshot(`
          [
            "blocks: SELECT COUNT(*) FROM t WHERE id IS NULL -- 1 row has no value in t.id, which will refuse NULL.",
            "blocks: SELECT COUNT(*) FROM t WHERE old IS NOT NULL AND char_length(old::text) > 5 -- The value of t.name is longer than 5 in 1 row.",
            "blocks: SELECT COUNT(*) FROM t WHERE n IS NOT NULL AND NOT pg_input_is_valid(n::text, 'integer') -- The value of t.n does not become integer in 1 row.",
            "blocks: SELECT COUNT(*) FROM t -- t.must refuses NULL and has no default, and there is 1 row without a value for it.",
            "warns: SELECT COUNT(*) FROM t WHERE gone IS NOT NULL -- 1 row of t will lose the value in gone.",
            "blocks: SELECT COUNT(*) FROM (SELECT 1 AS one FROM t WHERE old IS NOT NULL GROUP BY old HAVING COUNT(*) > 1) repeated -- 1 value of t (name) is there more than once, and will have to be unique.",
            "blocks: SELECT COUNT(*) FROM t child WHERE child.a_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM a parent WHERE parent.id = child.a_id) -- 1 row of t (a_id) points at a row that is not in a.",
            "blocks: SELECT COUNT(*) FROM t WHERE NOT (id > 0) -- 1 row of t does not pass the check id > 0.",
          ]
        `);
    });
});

describe('following a database', () => {
    it('leaves out what the user does not want', () => {
        const script = 'CREATE TABLE a (id int);\nCREATE TABLE mine (id int, x text);\n';
        const database = read('CREATE TABLE a (id integer, n text); CREATE TABLE theirs (y date);');
        const all = followDatabase(script, database, dialect, catalog);
        expect(all.oneSided.map(({ id, isIn }) => [id, isIn])).toEqual([['table theirs', 'database'], ['table mine', 'script']]);
        expect(all.sql).toBe('CREATE TABLE a (id int, n text);\n\nCREATE TABLE theirs (y date);\n');
        const some = followDatabase(script, database, dialect, catalog, { leftOut: new Set(['table theirs', 'table mine']) });
        expect(some.sql).toBe('CREATE TABLE a (id int, n text);\nCREATE TABLE mine (id int, x text);\n');
        expect(some.remaining).toEqual([]);
    });

    it('takes over what the user says was renamed', () => {
        const follow = (answers: RenameAnswers) => followDatabase('CREATE TABLE a (id int, mail text);\n', read('CREATE TABLE a (id integer, email text);'), dialect, catalog, { answers });
        const id = 'column a: mail -> email';
        expect(follow({}).questions).toMatchObject([{ id, answer: undefined }]);
        expect(follow({}).renames).toEqual([]);
        const { questions, renames, sql } = follow({ [id]: 'renamed' });
        expect(questions).toMatchObject([{ id, answer: 'renamed' }]);
        expect(renames).toEqual([{ kind: 'column', table: 'a', from: 'mail', to: 'email' }]);
        expect(sql).toBe('CREATE TABLE a (id int, email text);\n');
    });
});

describe('the renames of more than one migration', () => {
    const table = (from: string, to: string): Rename => ({ kind: 'table', table: to, from, to });
    const column = (of: string, from: string, to: string): Rename => ({ kind: 'column', table: of, from, to });

    it('lead from every earlier name to the one it has now', () => {
        expect(combineRenames([[table('a', 'b'), column('b', 'x', 'y')], [table('b', 'c')], [column('c', 'y', 'z')]])).toEqual([
            table('a', 'c'),
            column('c', 'x', 'z'),
            table('b', 'c'),
            column('c', 'y', 'z'),
        ]);
    });

    it('are none when a name comes back', () => {
        expect(combineRenames([[table('a', 'b')], [table('b', 'a')]])).toEqual([table('b', 'a')]);
    });
});
