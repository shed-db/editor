import { createConnection, type Connection } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getDialect } from '../../src/domain/dialects';
import { draftMigration } from '../../src/domain/migration/migrationDraft';
import { hasOpenTodo } from '../../src/domain/migration/migrationScript';
import { readSchema } from '../../src/domain/reading/schemaReader';
import { MYSQL_SHOP } from '../samples';
import type { Scenario } from './scenarios';

/** The tests make this database, empty it before every case, and drop it at the end. They touch no other. */
const DATABASE = 'shed_editor_test';

const SCENARIOS: Scenario[] = [
    { name: 'the whole sample from nothing', before: '', after: MYSQL_SHOP },
    {
        name: 'columns in their place, with keys and checks',
        before: 'CREATE TABLE teams (id int PRIMARY KEY); CREATE TABLE t (id int NOT NULL AUTO_INCREMENT PRIMARY KEY, name varchar(20));',
        after: `CREATE TABLE teams (id int PRIMARY KEY);
            CREATE TABLE t (code char(3) NOT NULL, id int NOT NULL AUTO_INCREMENT PRIMARY KEY, age int UNIQUE, name varchar(20), team_id int, KEY by_team (team_id),
                CONSTRAINT t_team FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE SET NULL, CONSTRAINT grown CHECK (age > 17));`,
    },
    {
        name: 'types, defaults, nulls and comments',
        before: "CREATE TABLE t (id int PRIMARY KEY, a varchar(10) NOT NULL DEFAULT 'x', b int, c datetime);",
        after: "CREATE TABLE t (id bigint unsigned PRIMARY KEY, a varchar(30), b int NOT NULL DEFAULT 7 COMMENT 'seven', c datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);",
    },
    {
        name: 'unnamed constraints that go away',
        before: `CREATE TABLE a (id int PRIMARY KEY);
            CREATE TABLE t (id int PRIMARY KEY, n int CHECK (n > 0), m int UNIQUE, a_id int, KEY by_a (a_id), FOREIGN KEY (a_id) REFERENCES a (id), UNIQUE (n, m));`,
        after: 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE t (id int PRIMARY KEY, n int, m int, a_id int, KEY by_a (a_id));',
    },
    {
        name: 'renamed table and column, with what hangs on them',
        before: `CREATE TABLE users (id int PRIMARY KEY, mail varchar(99), age int, UNIQUE KEY by_mail (mail(20)));
            CREATE TABLE orders (id int PRIMARY KEY, user_id int, KEY by_user (user_id), CONSTRAINT o_user FOREIGN KEY (user_id) REFERENCES users (id));`,
        after: `CREATE TABLE people (id int PRIMARY KEY, email varchar(99), age int, UNIQUE KEY by_mail (email(20)));
            CREATE TABLE orders (id int PRIMARY KEY, user_id int, KEY by_user (user_id), CONSTRAINT o_user FOREIGN KEY (user_id) REFERENCES people (id));`,
        answers: { 'table users -> people': 'renamed', 'column people: mail -> email': 'renamed' },
    },
    {
        name: 'renamed columns that a check uses',
        before: 'CREATE TABLE t (id int PRIMARY KEY, low int, high bigint, CONSTRAINT in_order CHECK (low < high));',
        after: 'CREATE TABLE t (id int PRIMARY KEY, first int, last bigint, CONSTRAINT in_order CHECK (first < last));',
        answers: { 'column t: low -> first': 'renamed', 'column t: high -> last': 'renamed' },
    },
    {
        name: 'removed columns that keys use',
        before: 'CREATE TABLE t (id int PRIMARY KEY, a int UNIQUE, b int, KEY both_ab (a, b), KEY only_b (b));',
        after: 'CREATE TABLE t (id int PRIMARY KEY, b int, KEY only_b (b));',
    },
    {
        name: 'a counter that comes with its key',
        before: 'CREATE TABLE t (id int NOT NULL, n int);',
        after: 'CREATE TABLE t (id int NOT NULL AUTO_INCREMENT, n int, PRIMARY KEY (id));',
    },
    {
        name: 'views, triggers and table options',
        before: "CREATE TABLE t (id int PRIMARY KEY, n int) COMMENT='old'; CREATE VIEW v AS SELECT id, n FROM t;",
        after: `CREATE TABLE t (id int PRIMARY KEY, n int) COMMENT='new'; CREATE VIEW v AS SELECT id FROM t;
            CREATE TRIGGER t_n BEFORE INSERT ON t FOR EACH ROW BEGIN IF NEW.n IS NULL THEN SET NEW.n = 1; END IF; SET NEW.n = NEW.n + 1; END;`,
    },
];

const SNAPSHOT = `
    SELECT 'column' AS kind, CONCAT(table_name, '.', ordinal_position, '.', column_name) AS name, CONCAT_WS('|', column_type, is_nullable, column_default, extra, column_comment, generation_expression) AS definition
        FROM information_schema.columns WHERE table_schema = DATABASE()
    UNION ALL SELECT 'index', CONCAT(table_name, '.', index_name), CONCAT_WS('|', non_unique, index_type, GROUP_CONCAT(CONCAT_WS(':', column_name, sub_part) ORDER BY seq_in_index))
        FROM information_schema.statistics WHERE table_schema = DATABASE() GROUP BY table_name, index_name, non_unique, index_type
    UNION ALL SELECT 'foreign key', CONCAT(k.table_name, '.', k.constraint_name), CONCAT_WS('|', GROUP_CONCAT(CONCAT(k.column_name, '>', k.referenced_table_name, '.', k.referenced_column_name) ORDER BY k.ordinal_position), r.delete_rule, r.update_rule)
        FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.constraint_schema = k.table_schema AND r.constraint_name = k.constraint_name AND r.table_name = k.table_name
        WHERE k.table_schema = DATABASE() GROUP BY k.table_name, k.constraint_name, r.delete_rule, r.update_rule
    UNION ALL SELECT 'check', constraint_name, check_clause FROM information_schema.check_constraints WHERE constraint_schema = DATABASE()
    UNION ALL SELECT 'table', table_name, CONCAT_WS('|', table_type, engine, table_comment) FROM information_schema.tables WHERE table_schema = DATABASE()
    UNION ALL SELECT 'view', table_name, view_definition FROM information_schema.views WHERE table_schema = DATABASE()
    UNION ALL SELECT 'trigger', trigger_name, action_statement FROM information_schema.triggers WHERE trigger_schema = DATABASE()
    ORDER BY 1, 2`;

describe.skipIf(!process.env.SHED_TEST_MYSQL_URL)('drafted migrations on MySQL', () => {
    const dialect = getDialect('mysql');
    let database: Connection;

    beforeAll(async () => {
        database = await createConnection({ uri: process.env.SHED_TEST_MYSQL_URL, multipleStatements: true });
    });
    beforeEach(() => reset());
    afterAll(async () => {
        await database.query(`DROP DATABASE IF EXISTS ${DATABASE}`);
        await database.end();
    });

    async function reset() {
        await database.query(`DROP DATABASE IF EXISTS ${DATABASE}; CREATE DATABASE ${DATABASE}; USE ${DATABASE};`);
    }

    async function run(sql: string) {
        if (sql.trim() !== '') await database.query(sql);
    }

    async function snapshot(): Promise<unknown> {
        return (await database.query(SNAPSHOT))[0];
    }

    async function snapshotOf(sql: string): Promise<unknown> {
        await reset();
        await run(sql);
        const rows = await snapshot();
        await reset();
        return rows;
    }

    it.each(SCENARIOS)('$name', async ({ before, after, answers = {} }) => {
        const [expectedBefore, expectedAfter] = [await snapshotOf(before), await snapshotOf(after)];
        expect(expectedAfter).not.toEqual(expectedBefore);
        const { up, down, questions } = draftMigration(readSchema(before, dialect), readSchema(after, dialect), answers, dialect);
        expect(questions.filter((question) => !question.answer)).toEqual([]);
        expect([hasOpenTodo(up.sql), hasOpenTodo(down.sql)]).toEqual([false, false]);

        await run(before);
        await run(up.sql);
        expect(await snapshot()).toEqual(expectedAfter);
        await run(down.sql);
        expect(await snapshot()).toEqual(expectedBefore);
    });
});
