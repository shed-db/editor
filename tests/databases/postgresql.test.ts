import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getDialect } from '../../src/domain/dialects';
import { draftMigration } from '../../src/domain/migration/migrationDraft';
import { hasOpenTodo } from '../../src/domain/migration/migrationScript';
import { readSchema } from '../../src/domain/reading/schemaReader';
import { POSTGRESQL_SHOP } from '../samples';
import type { Scenario } from './scenarios';

const USERS = 'CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL);';

const SCENARIOS: Scenario[] = [
    { name: 'the whole sample from nothing', before: '', after: POSTGRESQL_SHOP },
    {
        name: 'columns with keys and checks',
        before: USERS,
        after: `CREATE TABLE teams (id int PRIMARY KEY);
            CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL UNIQUE, age int DEFAULT 3 CHECK (age > 0), team_id int REFERENCES teams ON DELETE SET NULL);`,
    },
    {
        name: 'types, defaults and nulls',
        before: "CREATE TABLE t (a text DEFAULT '1' NOT NULL, b varchar(10), c timestamp, d int);",
        after: 'CREATE TABLE t (a int DEFAULT 1, b varchar(20) NOT NULL, c timestamptz DEFAULT now(), d int);',
    },
    {
        name: 'unnamed constraints that go away',
        before: 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE t (id int PRIMARY KEY, n int CHECK (n > 0), m int UNIQUE, a_id int REFERENCES a, UNIQUE (n, m), CHECK (n < m));',
        after: 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE t (id int NOT NULL, n int, m int, a_id int);',
    },
    {
        name: 'renamed table and column, with what hangs on them',
        before: `CREATE TABLE users (id int PRIMARY KEY, mail text, age int, CONSTRAINT grown CHECK (age > 17)); CREATE INDEX by_mail ON users (lower(mail)) WHERE mail IS NOT NULL;
            CREATE TABLE orders (id int PRIMARY KEY, user_id int REFERENCES users (id));`,
        after: `CREATE TABLE people (id int PRIMARY KEY, email text, age int, CONSTRAINT grown CHECK (age > 17)); CREATE INDEX by_mail ON people (lower(email)) WHERE email IS NOT NULL;
            CREATE TABLE orders (id int PRIMARY KEY, user_id int REFERENCES people (id));`,
        answers: { 'table users -> people': 'renamed', 'column people: mail -> email': 'renamed' },
    },
    {
        name: 'removed columns that keys and indexes use',
        before: 'CREATE TABLE t (id int PRIMARY KEY, a int, b int, UNIQUE (a, b), CHECK (a > b)); CREATE INDEX t_expr ON t ((a + 1)); CREATE INDEX t_b ON t (b);',
        after: 'CREATE TABLE t (id int PRIMARY KEY, b int); CREATE INDEX t_b ON t (b);',
    },
    {
        name: 'tables that refer to each other in a circle',
        before: '',
        after: `CREATE TABLE a (id int PRIMARY KEY, b_id int); CREATE TABLE b (id int PRIMARY KEY, a_id int REFERENCES a);
            ALTER TABLE a ADD CONSTRAINT a_b FOREIGN KEY (b_id) REFERENCES b (id) DEFERRABLE INITIALLY DEFERRED;`,
    },
    {
        name: 'views, functions and triggers',
        before: `${USERS} CREATE VIEW v AS SELECT id, email FROM users;`,
        after: `CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email varchar(200) NOT NULL);
            CREATE VIEW v AS SELECT email FROM users;
            CREATE FUNCTION touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.email := lower(NEW.email); RETURN NEW; END; $$;
            CREATE TRIGGER lower_email BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION touch();
            COMMENT ON TABLE users IS 'people';`,
    },
    {
        name: 'enum values',
        before: "CREATE TYPE mood AS ENUM ('ok'); CREATE TABLE t (m mood);",
        after: "CREATE TYPE mood AS ENUM ('bad', 'ok', 'good'); CREATE TABLE t (m mood);",
        isDownOpen: true,
    },
    {
        name: 'a column that views use, one through the other',
        before: 'CREATE TABLE t (a int, b int); CREATE VIEW v AS SELECT a FROM t; CREATE VIEW w AS SELECT a FROM v;',
        after: 'CREATE TABLE t (a bigint); CREATE VIEW v AS SELECT a FROM t; CREATE VIEW w AS SELECT a FROM v;',
    },
    {
        name: 'views that change together',
        before: 'CREATE TABLE t (a int, b int); CREATE VIEW v AS SELECT a FROM t; CREATE VIEW w AS SELECT a FROM v;',
        after: 'CREATE TABLE t (a int, b int); CREATE VIEW v AS SELECT a, b FROM t; CREATE VIEW w AS SELECT b FROM v;',
    },
    {
        name: 'new tables that refer to new columns, and the other way round',
        before: 'CREATE TABLE a (n int); CREATE TABLE z (n int);',
        after: 'CREATE TABLE a (n int, id int UNIQUE); CREATE TABLE b (id int PRIMARY KEY, a_id int REFERENCES a (id)); CREATE TABLE z (n int, b_id int REFERENCES b); ALTER TABLE b ADD COLUMN late int;',
    },
    {
        name: 'a function that a default and a trigger use',
        before: `CREATE FUNCTION one() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$; CREATE TABLE t (n int DEFAULT one());
            CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$; CREATE TRIGGER g BEFORE INSERT ON t FOR EACH ROW EXECUTE FUNCTION f();`,
        after: `CREATE FUNCTION one() RETURNS int LANGUAGE sql AS $$ SELECT 2 $$; CREATE TABLE t (n int DEFAULT one());
            CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.n := 5; RETURN NEW; END; $$; CREATE TRIGGER g BEFORE INSERT ON t FOR EACH ROW EXECUTE FUNCTION f();`,
    },
    {
        name: 'another schema and quoted names',
        before: '',
        after: 'CREATE SCHEMA billing; CREATE TABLE billing."Invoices" (id int PRIMARY KEY, "Order" int); CREATE INDEX "By order" ON billing."Invoices" ("Order");',
    },
];

/** Everything about the schema that matters here, with columns by name: PostgreSQL can only add one at the end. */
const SNAPSHOT = `
    SELECT 'column' AS kind, a.attrelid::regclass || '.' || a.attname AS name,
        concat_ws(' ', format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated, pg_get_expr(d.adbin, d.adrelid)) AS definition
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relkind IN ('r', 'p', 'v') AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    UNION ALL SELECT 'constraint', conrelid::regclass || '.' || CASE contype WHEN 'c' THEN '' ELSE contype::text END, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid <> 0 AND contype <> 'n' AND connamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
    UNION ALL SELECT 'index', '', regexp_replace(indexdef, 'INDEX \\S+_pkey', 'INDEX') FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
    UNION ALL SELECT 'enum', enumtypid::regtype::text, string_agg(enumlabel, ',' ORDER BY enumsortorder) FROM pg_enum GROUP BY enumtypid
    UNION ALL SELECT 'view', viewname, definition FROM pg_views WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
    UNION ALL SELECT 'trigger', tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal
    UNION ALL SELECT 'function', proname, prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    UNION ALL SELECT 'comment', objoid::regclass::text, description FROM pg_description WHERE classoid = 'pg_class'::regclass AND objoid >= 16384
    ORDER BY 1, 2, 3`;

describe('drafted migrations on PostgreSQL', () => {
    const dialect = getDialect('postgresql');
    let database: PGlite;

    beforeAll(async () => {
        database = await PGlite.create();
    });
    beforeEach(() => reset());
    afterAll(() => database.close());

    async function reset() {
        await database.exec('DROP SCHEMA IF EXISTS billing CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    }

    async function snapshot(): Promise<unknown[]> {
        return (await database.query(SNAPSHOT)).rows;
    }

    async function snapshotOf(sql: string): Promise<unknown[]> {
        await reset();
        await database.exec(sql);
        const rows = await snapshot();
        await reset();
        return rows;
    }

    it.each(SCENARIOS)('$name', async ({ before, after, answers = {}, isDownOpen = false }) => {
        const [expectedBefore, expectedAfter] = [await snapshotOf(before), await snapshotOf(after)];
        expect(expectedAfter).not.toEqual(expectedBefore);
        const { up, down, questions } = draftMigration(readSchema(before, dialect), readSchema(after, dialect), answers, dialect);
        expect(questions.filter((question) => !question.answer)).toEqual([]);
        expect([hasOpenTodo(up.sql), hasOpenTodo(down.sql)]).toEqual([false, isDownOpen]);

        await database.exec(before);
        await database.exec(up.sql);
        expect(await snapshot()).toEqual(expectedAfter);
        if (isDownOpen) return;
        await database.exec(down.sql);
        expect(await snapshot()).toEqual(expectedBefore);
    });
});
