import { createConnection, type Connection } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe } from 'vitest';
import { MYSQL_SHOP } from '../samples';
import { testOffers, testScenarios, type Scenario, type TestDatabase } from './support/scenarios';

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
        name: 'the type of both ends of a foreign key',
        before: 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE t (id int PRIMARY KEY, a_id int, KEY by_a (a_id), CONSTRAINT t_a FOREIGN KEY (a_id) REFERENCES a (id));',
        after: 'CREATE TABLE a (id bigint PRIMARY KEY); CREATE TABLE t (id int PRIMARY KEY, a_id bigint, KEY by_a (a_id), CONSTRAINT t_a FOREIGN KEY (a_id) REFERENCES a (id));',
    },
    {
        name: 'a counter that comes with its key',
        before: 'CREATE TABLE t (id int NOT NULL, n int);',
        after: 'CREATE TABLE t (id int NOT NULL AUTO_INCREMENT, n int, PRIMARY KEY (id));',
    },
    {
        name: 'what MySQL writes down in its own words',
        before: 'CREATE TABLE names (id int PRIMARY KEY, name varchar(20));',
        after: `CREATE TABLE names (id int PRIMARY KEY, name varchar(20));
            CREATE TABLE t (id int PRIMARY KEY, a int, b varchar(9) DEFAULT 'q', c decimal(6, 2) DEFAULT 0, d tinyint(1) NOT NULL DEFAULT 1, e datetime DEFAULT now(), n_id int, \`Order\` int,
                twice int AS (a * 2) STORED, CONSTRAINT a_ok CHECK (a BETWEEN 1 AND 5 OR a IN (8, 9)), CONSTRAINT b_ok CHECK (b LIKE 'q%' AND lower(b) <> 'z' AND b != 'it''s'),
                CONSTRAINT t_n FOREIGN KEY (n_id) REFERENCES names (id)) ENGINE=InnoDB;
            CREATE UNIQUE INDEX t_b ON t (b);
            CREATE VIEW v AS SELECT t.a, n.name AS label FROM t INNER JOIN names n ON n.id = t.a WHERE t.a > 1 ORDER BY n.name ASC;
            CREATE FUNCTION add_up(a int, b int) RETURNS int DETERMINISTIC RETURN a + b;
            CREATE PROCEDURE clear_names() BEGIN DELETE FROM names WHERE id > 5; SELECT 1; END;`,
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
    let connection: Connection;
    const database: TestDatabase = {
        reset: async () => void (await connection.query(`DROP DATABASE IF EXISTS ${DATABASE}; CREATE DATABASE ${DATABASE}; USE ${DATABASE};`)),
        run: async (sql) => void (sql.trim() !== '' && (await connection.query(sql))),
        query: async (sql) => (await connection.query(sql))[0] as unknown[],
        queryValues: async (sql) => (await connection.query({ sql, rowsAsArray: true }))[0] as unknown[][],
    };

    beforeAll(async () => {
        connection = await createConnection({ uri: process.env.SHED_TEST_MYSQL_URL, multipleStatements: true });
    });
    beforeEach(() => database.reset());
    afterAll(async () => {
        await connection.query(`DROP DATABASE IF EXISTS ${DATABASE}`);
        await connection.end();
    });

    testScenarios('mysql', SCENARIOS, SNAPSHOT, () => database);
    testOffers('mysql', () => database);
});
