import { describe, expect, it } from 'vitest';
import { getDialect, type DialectId } from '../../../../src/domain/dialects';
import { readSchema } from '../../../../src/domain/reading/schemaReader';
import { MSSQL_SHOP, MYSQL_SHOP, ORACLE_SHOP, POSTGRESQL_SHOP, SQLITE_SHOP } from '../../../samples';

const read = (sql: string, dialect: DialectId = 'postgresql') => readSchema(sql, getDialect(dialect));
const messages = (sql: string, dialect?: DialectId) => read(sql, dialect).problems.map((problem) => problem.message);

describe('readSchema', () => {
    it('reads columns with everything that is said about them', () => {
        const [table] = read(`CREATE TABLE public.items (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            "Label" varchar(20) COLLATE "C" NOT NULL DEFAULT 'none',
            price numeric(10, 2) CHECK (price > 0),
            made_at timestamp(3) with time zone DEFAULT now(),
            tags text[]
        );`).tables;
        expect(table.name).toMatchObject({ key: 'items', sql: 'public.items' });
        expect(table.columns.map((column) => [column.name, column.typeSql, column.isNullable, column.defaultSql])).toEqual([
            ['id', 'bigint', false, undefined],
            ['Label', 'varchar(20)', false, "'none'"],
            ['price', 'numeric(10, 2)', true, undefined],
            ['made_at', 'timestamp(3) with time zone', true, 'now()'],
            ['tags', 'text[]', true, undefined],
        ]);
        expect(table.constraints.map((constraint) => constraint.definitionSql)).toEqual(['PRIMARY KEY (id)', 'CHECK (price > 0)']);
    });

    it('reads keys on a column, in the table and in a statement of their own the same way', () => {
        const users = 'CREATE TABLE users (id int PRIMARY KEY);\n';
        const written = [
            'CREATE TABLE a (user_id int REFERENCES users (id) ON DELETE CASCADE);',
            'CREATE TABLE a (user_id int, FOREIGN KEY (user_id) REFERENCES users ON DELETE CASCADE);',
            'CREATE TABLE a (user_id int);\nALTER TABLE ONLY public.a ADD CONSTRAINT fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;',
        ];
        for (const sql of written) {
            const table = read(users + sql).tables[1];
            expect(table.constraints).toHaveLength(1);
            expect(table.constraints[0]).toMatchObject({ kind: 'foreignKey', columns: ['user_id'], references: { table: { key: 'users' }, onDelete: 'CASCADE' } });
        }
    });

    it('reads the MySQL way of writing a table', () => {
        const [, table] = read(
            `CREATE TABLE users (id int unsigned AUTO_INCREMENT PRIMARY KEY);
             CREATE TABLE \`posts\` (
                \`id\` int(11) unsigned NOT NULL AUTO_INCREMENT COMMENT 'the, id',
                \`title\` varchar(200) CHARACTER SET utf8mb4 NOT NULL,
                \`changed\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (\`id\`),
                UNIQUE KEY \`uq_title\` (\`title\`(50)),
                KEY \`ix_changed\` (\`changed\`) USING BTREE,
                FULLTEXT KEY ft (title)
             ) ENGINE=InnoDB AUTO_INCREMENT=42 COMMENT='all posts';`,
            'mysql'
        ).tables;
        expect(table.columns.map((column) => [column.name, column.type.join(' '), column.isNullable])).toEqual([
            ['id', 'int unsigned', false],
            ['title', 'varchar ( 200 )', false],
            ['changed', 'datetime', true],
        ]);
        expect(table.constraints.map((constraint) => [constraint.kind, constraint.name?.name])).toEqual([['primaryKey', undefined], ['unique', 'uq_title']]);
        expect(table.indexes.map((index) => [index.kind, index.name?.name, index.columns])).toEqual([['plain', 'ix_changed', ['changed']], ['fulltext', 'ft', ['title']]]);
        expect(table.options).toEqual(['engine', 'innodb', 'comment', "'all posts'"]);
    });

    it('takes `key` as a column name where the database does', () => {
        expect(read('CREATE TABLE settings (key text, value text);').tables[0].columns.map((column) => column.name)).toEqual(['key', 'value']);
    });

    /** The SQL the first editor refused or changed without saying so. */
    const USERS = 'CREATE TABLE users (id bigint PRIMARY KEY, email text, deleted_at timestamptz);\n';
    it.each([
        ['an enum', "CREATE TYPE status AS ENUM ('a', 'b');", 'type status'],
        ['a function', 'CREATE FUNCTION f(a int) RETURNS int LANGUAGE sql AS $$ SELECT 1; $$;', 'function f (a int)'],
        ['a view', 'CREATE OR REPLACE VIEW v AS SELECT id FROM users;', 'view v'],
        ['an extension', 'CREATE EXTENSION IF NOT EXISTS citext;', 'extension citext'],
        ['a second schema', 'CREATE SCHEMA billing;', 'schema billing'],
        ['a comment', "COMMENT ON TABLE users IS 'people';", 'comment table users'],
        ['row level security', 'ALTER TABLE users ENABLE ROW LEVEL SECURITY;', 'statement alter table users enable row level security'],
        ['a policy', 'CREATE POLICY own ON users USING (true);', 'policy own on users'],
        ['a partition', 'CREATE TABLE logs_2026 PARTITION OF logs DEFAULT;', 'table logs_2026'],
    ])('keeps %s, with nothing to complain about', (_, sql, key) => {
        const schema = read(USERS + sql);
        expect(schema.tables).toHaveLength(1);
        expect(schema.objects.map((object) => [object.key, `${object.sql};`])).toEqual([[key, sql]]);
        expect(schema.problems).toEqual([]);
    });

    it.each([
        ['a partial index', 'CREATE INDEX i ON users (email) WHERE deleted_at IS NULL;'],
        ['an expression index', 'CREATE UNIQUE INDEX i ON users (lower(email));'],
        ['a GIN index', 'CREATE INDEX i ON users USING gin (email gin_trgm_ops);'],
    ])('keeps %s as it is written', (_, sql) => {
        const { tables, problems } = read(USERS + sql);
        expect(`${tables[0].indexes[0].definitionSql};`).toBe(sql);
        expect(problems).toEqual([]);
    });

    it('reads generated columns, partitioned tables, other schemas and added columns', () => {
        const { tables, problems } = read(`
            CREATE TABLE t (a int, b int GENERATED ALWAYS AS (a * 2) STORED);
            CREATE TABLE logs (id bigint, at date) PARTITION BY RANGE (at);
            CREATE TABLE billing.invoices (id bigint);
            ALTER TABLE t ADD COLUMN c int;`);
        expect(tables.map((table) => table.name.key)).toEqual(['t', 'logs', 'billing.invoices']);
        expect(tables[0].columns.map((column) => column.name)).toEqual(['a', 'b', 'c']);
        expect(tables[0].columns[1].generated?.join(' ')).toBe('generated always as ( a * 2 ) stored');
        expect(problems).toEqual([]);
    });

    it('says what looks wrong and still reads the rest', () => {
        expect(messages('CREATE TABLE a (id int, id text, user_id int REFERENCES users, FOREIGN KEY (nope) REFERENCES a (id));')).toEqual([
            'a has two columns named id.',
            'There is no table users in this schema.',
            'a has no column "nope".',
        ]);
        expect(messages('CREATE TABLE users (id int PRIMARY KEY); CREATE TABLE a (user_id int REFERENCES users (id));', 'mysql')).toEqual([
            expect.stringContaining('MySQL before version 9 ignores REFERENCES'),
        ]);
    });

    it('reads the names and columns only SQLite allows', () => {
        const { tables, problems } = read('CREATE TABLE [Order Items] (a, `b` PRIMARY KEY, "c d" VARYING CHARACTER(9) COLLATE NOCASE UNIQUE) STRICT, WITHOUT ROWID;', 'sqlite');
        expect(problems).toEqual([]);
        expect(tables[0].name.key).toBe('order items');
        expect(tables[0].columns.map(({ name, typeSql }) => [name, typeSql])).toEqual([['a', ''], ['b', ''], ['c d', 'VARYING CHARACTER(9)']]);
        expect(tables[0].constraints.map(({ kind, columns }) => [kind, columns])).toEqual([['primaryKey', ['b']], ['unique', ['c d']]]);
    });

    it('reads a script that SQL Server wrote like one a person did', () => {
        const generated = `CREATE TABLE [dbo].[orders](
                [id] [bigint] IDENTITY(1,1) NOT NULL,
                [name] [nvarchar](50) NULL,
                [user_id] [int] NULL,
             CONSTRAINT [orders_key] PRIMARY KEY CLUSTERED ([id] ASC) ON [PRIMARY]
            ) ON [PRIMARY]
            GO
            ALTER TABLE [dbo].[orders] ADD  CONSTRAINT [df_name]  DEFAULT ('x') FOR [name]
            GO
            ALTER TABLE [dbo].[orders]  WITH CHECK ADD  CONSTRAINT [o_user] FOREIGN KEY([user_id]) REFERENCES [dbo].[users] ([id])
            GO
            ALTER TABLE [dbo].[orders] CHECK CONSTRAINT [o_user]
            GO`;
        const byHand = "CREATE TABLE orders (id bigint IDENTITY CONSTRAINT orders_key PRIMARY KEY, name nvarchar(50) CONSTRAINT df_name DEFAULT ('x'), user_id int CONSTRAINT o_user FOREIGN KEY REFERENCES users (id));";
        const users = 'CREATE TABLE users (id int PRIMARY KEY);\n';
        const summary = (sql: string) => {
            const { tables, problems } = read(users + sql, 'mssql');
            const [, { columns, constraints }] = tables;
            return [
                problems,
                columns.map(({ key, type, isNullable, default: value, defaultName, attributes }) => [key, type, isNullable, value, defaultName?.key, attributes]),
                constraints.map(({ kind, name, columns: keys, options, references }) => [kind, name?.key, keys, options, references?.table.key]),
            ];
        };
        expect(summary(generated)).toEqual(summary(byHand));
    });

    it('asks for the line after a routine that Oracle needs', () => {
        expect(messages('CREATE PROCEDURE p IS BEGIN NULL; END;\nCREATE TABLE a (id NUMBER);', 'oracle')).toEqual([expect.stringContaining('/')]);
        expect(messages('CREATE PROCEDURE p IS BEGIN NULL; END;\n/\nCREATE TABLE a (id NUMBER);', 'oracle')).toEqual([]);
    });

    it.each([
        ['postgresql', POSTGRESQL_SHOP],
        ['mysql', MYSQL_SHOP],
        ['sqlite', SQLITE_SHOP],
        ['mssql', MSSQL_SHOP],
        ['oracle', ORACLE_SHOP],
    ] as const)('reads the %s sample without problems, and never fails on a script that is half typed', (dialect, sample) => {
        expect(read(sample, dialect).problems).toEqual([]);
        for (let length = 0; length < sample.length; length += 3) expect(() => read(sample.slice(0, length), dialect)).not.toThrow();
    });
});
