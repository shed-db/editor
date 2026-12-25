import { afterAll, beforeAll, beforeEach, describe } from 'vitest';
import { getDialect } from '../../src/domain/dialects';
import { splitStatements } from '../../src/domain/reading/statementSplitter';
import { MSSQL_SHOP } from '../samples';
import { connectLocalDb, type LocalDb } from './support/localDb';
import { testOffers, testScenarios, type Scenario, type TestDatabase } from './support/scenarios';

/** The tests make this database, empty it before every case, and drop it at the end. They touch no other. */
const DATABASE = 'shed_editor_test';

const SCENARIOS: Scenario[] = [
    { name: 'the whole sample from nothing', before: '', after: MSSQL_SHOP },
    {
        name: 'columns with keys, checks and defaults',
        before: 'CREATE TABLE teams (id int PRIMARY KEY); CREATE TABLE t (id int PRIMARY KEY);',
        after: `CREATE TABLE teams (id int PRIMARY KEY);
            CREATE TABLE t (id int PRIMARY KEY, code char(3) UNIQUE, age int DEFAULT 3 CHECK (age > 0), made datetime2 NOT NULL CONSTRAINT df_made DEFAULT SYSDATETIME(), team_id int REFERENCES teams (id) ON DELETE SET NULL, INDEX by_age NONCLUSTERED (age DESC));`,
    },
    {
        name: 'types, defaults and nulls under keys, checks and indexes',
        before: `CREATE TABLE a (id int NOT NULL PRIMARY KEY, code varchar(10) NOT NULL UNIQUE, n int DEFAULT 1, m int NOT NULL, CONSTRAINT m_n CHECK (m > n)); CREATE INDEX by_n ON a (n) INCLUDE (m) WHERE n > 5;
            CREATE TABLE b (id int PRIMARY KEY, a_id int CONSTRAINT b_a REFERENCES a (id), a_code varchar(10) FOREIGN KEY REFERENCES a (code));`,
        after: `CREATE TABLE a (id bigint NOT NULL PRIMARY KEY, code varchar(20) NOT NULL UNIQUE, n bigint DEFAULT 2, m int, CONSTRAINT m_n CHECK (m > n)); CREATE INDEX by_n ON a (n) INCLUDE (m) WHERE n > 5;
            CREATE TABLE b (id int PRIMARY KEY, a_id bigint CONSTRAINT b_a REFERENCES a (id), a_code varchar(20) FOREIGN KEY REFERENCES a (code));`,
        rows: { insert: "INSERT INTO a VALUES (1, 'x', 2, 3); INSERT INTO b VALUES (1, 1, 'x');", select: 'SELECT a.id, a.n, b.a_code FROM a JOIN b ON b.a_id = a.id', after: [{ id: 1, n: 2, a_code: 'x' }] },
    },
    {
        name: 'unnamed constraints that go away',
        before: 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE t (id int NOT NULL PRIMARY KEY, n int DEFAULT 5 CHECK (n > 0), m int UNIQUE, a_id int REFERENCES a, UNIQUE (n, m));',
        after: 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE t (id int NOT NULL, n int, m int, a_id int);',
    },
    {
        name: 'renamed table and column, with what hangs on them',
        before: `CREATE TABLE users (id int PRIMARY KEY, mail nvarchar(99), CONSTRAINT has_mail CHECK (mail <> '')); CREATE INDEX by_mail ON users (mail); CREATE TABLE orders (id int PRIMARY KEY, user_id int CONSTRAINT o_user REFERENCES users (id));`,
        after: `CREATE TABLE people (id int PRIMARY KEY, email nvarchar(99), CONSTRAINT has_mail CHECK (email <> '')); CREATE INDEX by_mail ON people (email); CREATE TABLE orders (id int PRIMARY KEY, user_id int CONSTRAINT o_user REFERENCES people (id));`,
        answers: { 'table users -> people': 'renamed', 'column people: mail -> email': 'renamed' },
    },
    {
        name: 'removed columns that keys and indexes use',
        before: 'CREATE TABLE t (id int PRIMARY KEY, a int DEFAULT 1 UNIQUE, b int, CONSTRAINT a_b CHECK (a > b)); CREATE INDEX t_ab ON t (a, b); CREATE INDEX t_b ON t (b);',
        after: 'CREATE TABLE t (id int PRIMARY KEY, b int); CREATE INDEX t_b ON t (b);',
    },
    {
        name: 'a column that starts to count, in a table with everything on it',
        before: `CREATE TABLE users (id int NOT NULL CONSTRAINT users_key PRIMARY KEY, name nvarchar(50) CONSTRAINT df_name DEFAULT 'x', n int CHECK (n > 0)); CREATE INDEX by_name ON users (name);
            CREATE TABLE posts (id int PRIMARY KEY, user_id int REFERENCES users (id));
            GO
            CREATE TRIGGER touch ON users AFTER INSERT AS BEGIN SET NOCOUNT ON; END;`,
        after: `CREATE TABLE users (id int IDENTITY(1,1) NOT NULL CONSTRAINT users_key PRIMARY KEY, name nvarchar(50) CONSTRAINT df_name DEFAULT 'x', n int CHECK (n > 0)); CREATE INDEX by_name ON users (name);
            CREATE TABLE posts (id int PRIMARY KEY, user_id int REFERENCES users (id));
            GO
            CREATE TRIGGER touch ON users AFTER INSERT AS BEGIN SET NOCOUNT ON; END;`,
        rows: { insert: "INSERT INTO users VALUES (41, 'Ann', 1); INSERT INTO posts VALUES (1, 41); ", select: "INSERT INTO users (name) VALUES ('Bob'); SELECT u.id, u.name, p.id AS post FROM users u LEFT JOIN posts p ON p.user_id = u.id ORDER BY u.id", after: [{ id: 41, name: 'Ann', post: 1 }, { id: 42, name: 'Bob', post: null }] },
    },
    {
        name: 'what SQL Server writes down in its own words',
        before: 'CREATE TABLE names (id int PRIMARY KEY, name nvarchar(20));',
        after: `CREATE TYPE short_name FROM nvarchar(9) NOT NULL;
            CREATE SEQUENCE s START WITH 5;
            CREATE TABLE names (id int PRIMARY KEY, name nvarchar(20));
            CREATE TABLE t (id int PRIMARY KEY NONCLUSTERED, a int, b nvarchar(9) DEFAULT N'q', c decimal(6, 2) DEFAULT 0, d bit NOT NULL DEFAULT 1, e datetime2(3) DEFAULT GETDATE(), f short_name NOT NULL, g varbinary(max),
                CONSTRAINT a_ok CHECK (a BETWEEN 1 AND 5 OR a IN (8, 9)), CONSTRAINT b_ok CHECK (b LIKE 'q%' AND lower(b) <> 'z' AND b != 'it''s'), CONSTRAINT t_a UNIQUE CLUSTERED (a) );
            GO
            CREATE OR ALTER PROCEDURE clear_names AS BEGIN DELETE FROM names WHERE id > 5; SELECT 1; END;`,
    },
    {
        name: 'computed columns, views, functions and another schema',
        before: 'CREATE TABLE t (a int, b int, c AS (a + b));',
        after: `CREATE SCHEMA billing;
            GO
            CREATE TABLE t (a int, b int, c AS (a * b) PERSISTED); CREATE TABLE billing.[Order Items] (id int PRIMARY KEY, [Group] int); CREATE INDEX [By group] ON billing.[Order Items] ([Group]);
            GO
            CREATE FUNCTION one() RETURNS int AS BEGIN RETURN 1; END;
            GO
            CREATE VIEW v AS SELECT a, c FROM t;`,
    },
];

const RESET = `
    DECLARE @sql nvarchar(max) = N'';
    SELECT @sql += N'ALTER TABLE ' + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id)) + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';' FROM sys.foreign_keys;
    SELECT @sql += N'DROP ' + CASE type WHEN 'V' THEN N'VIEW ' WHEN 'P' THEN N'PROCEDURE ' WHEN 'U' THEN N'TABLE ' ELSE N'FUNCTION ' END + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) + N';'
        FROM sys.objects WHERE type IN ('V', 'P', 'U', 'FN', 'IF', 'TF') ORDER BY CASE type WHEN 'V' THEN 1 WHEN 'U' THEN 2 ELSE 3 END;
    SELECT @sql += N'DROP SEQUENCE ' + QUOTENAME(name) + N';' FROM sys.sequences;
    SELECT @sql += N'DROP TYPE ' + QUOTENAME(name) + N';' FROM sys.types WHERE is_user_defined = 1;
    SELECT @sql += N'DROP SCHEMA ' + QUOTENAME(name) + N';' FROM sys.schemas WHERE name = 'billing';
    EXEC (@sql);`;

/** Everything that matters here, with columns by name: SQL Server can only add one at the end. Names it made up itself are left out.
 * Sorting long texts asks for more memory than a LocalDB has on a busy computer, and then waits for it: the option at the end sets a limit. */
const SNAPSHOT = `
    SELECT 'column' AS kind, CONCAT(OBJECT_SCHEMA_NAME(c.object_id), '.', OBJECT_NAME(c.object_id), '.', c.name) AS name,
        CONCAT_WS('|', TYPE_NAME(c.user_type_id), c.max_length, c.precision, c.scale, c.is_nullable, c.is_identity, k.definition, k.is_persisted, d.definition, IIF(d.is_system_named = 1, '', d.name)) AS definition
        FROM sys.columns c JOIN sys.objects o ON o.object_id = c.object_id AND o.type IN ('U', 'V') LEFT JOIN sys.default_constraints d ON d.object_id = c.default_object_id
        LEFT JOIN sys.computed_columns k ON k.object_id = c.object_id AND k.column_id = c.column_id
    UNION ALL SELECT 'index', CONCAT(OBJECT_NAME(i.object_id), '.', IIF(k.is_system_named = 1, '', i.name)), CONCAT_WS('|', i.type_desc COLLATE DATABASE_DEFAULT, i.is_unique, i.is_primary_key, i.is_unique_constraint, i.filter_definition,
        (SELECT STRING_AGG(CONCAT(COL_NAME(x.object_id, x.column_id), x.is_descending_key, x.is_included_column), ',') WITHIN GROUP (ORDER BY x.index_column_id) FROM sys.index_columns x WHERE x.object_id = i.object_id AND x.index_id = i.index_id))
        FROM sys.indexes i JOIN sys.objects o ON o.object_id = i.object_id AND o.type = 'U' LEFT JOIN sys.key_constraints k ON k.parent_object_id = i.object_id AND k.unique_index_id = i.index_id WHERE i.type > 0
    UNION ALL SELECT 'foreign key', CONCAT(OBJECT_NAME(f.parent_object_id), '.', IIF(f.is_system_named = 1, '', f.name)), CONCAT_WS('|', OBJECT_NAME(f.referenced_object_id), f.delete_referential_action_desc COLLATE DATABASE_DEFAULT, f.update_referential_action_desc COLLATE DATABASE_DEFAULT,
        (SELECT STRING_AGG(CONCAT(COL_NAME(x.parent_object_id, x.parent_column_id), '>', COL_NAME(x.referenced_object_id, x.referenced_column_id)), ',') FROM sys.foreign_key_columns x WHERE x.constraint_object_id = f.object_id)) FROM sys.foreign_keys f
    UNION ALL SELECT 'check', CONCAT(OBJECT_NAME(parent_object_id), '.', IIF(is_system_named = 1, '', name)), definition FROM sys.check_constraints
    UNION ALL SELECT 'module', OBJECT_NAME(object_id), definition FROM sys.sql_modules
    UNION ALL SELECT 'schema', name, '' FROM sys.schemas WHERE name = 'billing'
    ORDER BY 1, 2, 3 OPTION (MAX_GRANT_PERCENT = 1)`;

const instance = process.env.SHED_TEST_LOCALDB;

describe.skipIf(!instance)('drafted migrations on SQL Server', () => {
    let connection: LocalDb;
    const { lexicalRules } = getDialect('mssql');
    const database: TestDatabase = {
        reset: async () => void (await connection.execute([RESET])),
        run: async (sql) => void (await connection.execute(splitStatements(sql, lexicalRules).statements.map((statement) => statement.sql))),
        query: (sql) => connection.execute([sql]),
        queryValues: (sql) => connection.queryValues(sql),
    };

    beforeAll(async () => {
        connection = connectLocalDb(instance!);
        await connection.execute([`IF DB_ID('${DATABASE}') IS NOT NULL DROP DATABASE ${DATABASE}`, `CREATE DATABASE ${DATABASE}`, `USE ${DATABASE}`]);
    });
    beforeEach(() => database.reset());
    afterAll(async () => {
        await connection.execute(['USE master', `ALTER DATABASE ${DATABASE} SET SINGLE_USER WITH ROLLBACK IMMEDIATE`, `DROP DATABASE ${DATABASE}`]);
        connection.close();
    });

    testScenarios('mssql', SCENARIOS, SNAPSHOT, () => database);
    testOffers('mssql', () => database);
});
