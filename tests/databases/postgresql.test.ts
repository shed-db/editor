import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe } from 'vitest';
import { POSTGRESQL_SHOP } from '../samples';
import { testOffers, testScenarios, type Scenario, type TestDatabase } from './support/scenarios';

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
        name: 'what PostgreSQL writes down in its own words',
        before: 'CREATE TABLE names (id int PRIMARY KEY, name text);',
        after: `CREATE TABLE names (id int PRIMARY KEY, name text);
            CREATE TABLE t (id serial PRIMARY KEY, a int CHECK (a BETWEEN 1 AND 5 OR a IN (8, 9)), b varchar(9) DEFAULT 'q' CHECK (b LIKE 'q%' AND lower(b) <> 'z'), c numeric DEFAULT -1.50, d jsonb DEFAULT '{}'::jsonb, e text COLLATE "C");
            CREATE INDEX t_ab ON t USING btree (a DESC, lower(b)) WHERE a > 3 AND b IS NOT NULL;
            CREATE VIEW v AS SELECT t.a, n.name AS label FROM t INNER JOIN names n ON n.id = t.a WHERE t.a > 1 ORDER BY n.name ASC;
            CREATE FUNCTION add_up(a int, b integer DEFAULT 2) RETURNS int AS $$ SELECT a + b $$ LANGUAGE sql IMMUTABLE;
            CREATE TABLE filled (id int) WITH (fillfactor = 70);
            CREATE SEQUENCE s START WITH 5;
            CREATE DOMAIN positive AS int CHECK (VALUE > 0);
            ALTER TABLE t ENABLE ROW LEVEL SECURITY;
            CREATE POLICY own ON t FOR SELECT USING (a = 1);`,
        isDownOpen: true,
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
    let server: PGlite;
    const database: TestDatabase = {
        reset: async () => void (await server.exec('DROP SCHEMA IF EXISTS billing CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;')),
        run: async (sql) => void (await server.exec(sql)),
        query: async (sql) => (await server.query(sql)).rows,
        queryValues: async (sql) => (await server.query<unknown[]>(sql, [], { rowMode: 'array' })).rows,
    };

    beforeAll(async () => {
        server = await PGlite.create();
    });
    beforeEach(() => database.reset());
    afterAll(() => server.close());

    testScenarios('postgresql', SCENARIOS, SNAPSHOT, () => database);
    testOffers('postgresql', () => database);
});
