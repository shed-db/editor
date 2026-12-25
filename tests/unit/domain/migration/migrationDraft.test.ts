import { describe, expect, it } from 'vitest';
import { answersFor } from '../../../../src/domain/comparison/confirmedRenames';
import type { RenameAnswers } from '../../../../src/domain/comparison/renames';
import { getDialect, type DialectId } from '../../../../src/domain/dialects';
import { draftMigration } from '../../../../src/domain/migration/migrationDraft';
import { hasOpenTodo } from '../../../../src/domain/migration/migrationScript';
import { readSchema } from '../../../../src/domain/reading/schemaReader';

function draft(before: string, after: string, { dialect: id = 'postgresql', answers = {} }: { dialect?: DialectId; answers?: RenameAnswers } = {}) {
    const dialect = getDialect(id);
    return draftMigration(readSchema(before, dialect), readSchema(after, dialect), answers, dialect);
}

const statements = (script: { steps: { sql: string }[] }) => script.steps.map((step) => step.sql).filter((sql) => sql !== '');

describe('draftMigration', () => {
    it('has nothing to do when only the writing changed', () => {
        const { up, down } = draft(
            'CREATE TABLE users (id int4 PRIMARY KEY, email varchar(20) NOT NULL, UNIQUE (email));',
            `-- people
             create table "users" (
                 id    integer,           -- the id
                 email character varying ( 20 ) UNIQUE NOT NULL,
                 PRIMARY KEY (id)
             );`
        );
        expect([up.sql, down.sql]).toEqual(['', '']);
    });

    it('writes new tables and columns with the text of the user', () => {
        const users = 'CREATE TABLE users (id int PRIMARY KEY);';
        const { up, down } = draft(users, `CREATE TABLE users (id int PRIMARY KEY, Age int CHECK (age > 0));\nCREATE TABLE  pets (id   int);`);
        expect(statements(up)).toEqual(['ALTER TABLE users ADD COLUMN Age int CHECK (age > 0);', 'CREATE TABLE  pets (id   int);']);
        expect(statements(down)).toEqual(['DROP TABLE pets;', 'ALTER TABLE users DROP COLUMN Age;']);
        expect(down.sql).toContain('-- DATA LOSS: Deletes pets and every row in it.');
    });

    it('finds the answers again that led to a saved migration', () => {
        const [before, after] = ['CREATE TABLE a (id int, mail text, n int);', 'CREATE TABLE b (id int, email text, n int);'];
        const [from, to] = [before, after].map((sql) => readSchema(sql, getDialect('postgresql')));
        const answers: RenameAnswers = { 'table a -> b': 'renamed', 'column b: mail -> email': 'renamed' };
        const { renames, up } = draft(before, after, { answers });
        expect(renames).toEqual([{ kind: 'table', table: 'b', from: 'a', to: 'b' }, { kind: 'column', table: 'b', from: 'mail', to: 'email' }]);
        expect(answersFor(renames, from, to)).toEqual(answers);
        expect(draft(before, after, { answers: answersFor(renames, from, to) }).up.sql).toBe(up.sql);
        expect(answersFor([], from, to)).toEqual({ 'table a -> b': 'replaced' });
    });

    describe('renames', () => {
        const before = 'CREATE TABLE users (id int PRIMARY KEY, mail text UNIQUE);';
        const after = 'CREATE TABLE users (id int PRIMARY KEY, email text UNIQUE);';
        const id = 'column users: mail -> email';

        it('asks, and leaves the script open until there is an answer', () => {
            const { questions, up } = draft(before, after);
            expect(questions).toEqual([{ id, kind: 'column', tableName: 'users', fromName: 'mail', toName: 'email', answer: undefined }]);
            expect(statements(up)).toEqual([]);
            expect(hasOpenTodo(up.sql)).toBe(true);
        });

        it('renames both ways when it was a rename, and leaves the keys on the column alone', () => {
            const { up, down } = draft(before, after, { answers: { [id]: 'renamed' } });
            expect(statements(up)).toEqual(['ALTER TABLE users RENAME COLUMN mail TO email;']);
            expect(statements(down)).toEqual(['ALTER TABLE users RENAME COLUMN email TO mail;']);
        });

        it('removes and adds when it was not', () => {
            const { up } = draft(before, after, { answers: { [id]: 'replaced' } });
            expect(statements(up)).toEqual(['ALTER TABLE users ADD COLUMN email text UNIQUE;', 'ALTER TABLE users DROP COLUMN mail;']);
        });

        it('follows a renamed table through the foreign keys that point at it', () => {
            const orders = (table: string) => `CREATE TABLE ${table} (id int PRIMARY KEY, name text);\nCREATE TABLE orders (user_id int REFERENCES ${table});`;
            const { up } = draft(orders('users'), orders('people'), { answers: { 'table users -> people': 'renamed' } });
            expect(statements(up)).toEqual(['ALTER TABLE users RENAME TO people;']);
        });
    });

    it('takes a default off while the type of its column changes', () => {
        const { up } = draft("CREATE TABLE t (n text DEFAULT '1');", 'CREATE TABLE t (n int NOT NULL DEFAULT 1);');
        expect(statements(up)).toEqual([
            'ALTER TABLE t ALTER COLUMN n DROP DEFAULT;',
            'ALTER TABLE t ALTER COLUMN n TYPE int USING n::int;',
            'ALTER TABLE t ALTER COLUMN n SET DEFAULT 1;',
            'ALTER TABLE t ALTER COLUMN n SET NOT NULL;',
        ]);
    });

    it('adds enum values, and leaves removing one to the user', () => {
        const { up, down } = draft("CREATE TYPE s AS ENUM ('a', 'c');", "CREATE TYPE s AS ENUM ('a', 'b', 'c');");
        expect(statements(up)).toEqual(["ALTER TYPE s ADD VALUE 'b' AFTER 'a';"]);
        expect(statements(down)).toEqual([]);
        expect(hasOpenTodo(down.sql)).toBe(true);
    });

    it('says so when it cannot write a change', () => {
        const { up } = draft('CREATE TABLE t (id int);', 'CREATE TABLE t (id int GENERATED ALWAYS AS IDENTITY);');
        expect(up.sql).toBe('-- TODO: Shed cannot make this change to t.id for you.\n--   Before: id int\n--   Now: id int GENERATED ALWAYS AS IDENTITY\n');
    });

    it('drops a view before the tables change and makes it again after', () => {
        const { up } = draft('CREATE TABLE t (a int, b int); CREATE VIEW v AS SELECT a, b FROM t;', 'CREATE TABLE t (a int); CREATE VIEW v AS SELECT a FROM t;');
        expect(statements(up)).toEqual(['DROP VIEW v;', 'ALTER TABLE t DROP COLUMN b;', 'CREATE VIEW v AS SELECT a FROM t;']);
    });

    it('writes MySQL its own way', () => {
        const { up } = draft(
            'CREATE TABLE a (id int PRIMARY KEY);\nCREATE TABLE t (id int NOT NULL AUTO_INCREMENT PRIMARY KEY, n varchar(10), a_id int, KEY ix_n (n), CONSTRAINT fk FOREIGN KEY (a_id) REFERENCES a (id));',
            'CREATE TABLE a (id int PRIMARY KEY);\nCREATE TABLE t (id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY, added date, n varchar(20) NOT NULL, a_id int, UNIQUE KEY uq_n (n));',
            { dialect: 'mysql' }
        );
        expect(statements(up)).toEqual([
            'ALTER TABLE t DROP FOREIGN KEY fk;',
            'ALTER TABLE t DROP INDEX ix_n;',
            'ALTER TABLE t ADD COLUMN added date AFTER id;',
            'ALTER TABLE t MODIFY COLUMN id bigint NOT NULL AUTO_INCREMENT;',
            'ALTER TABLE t MODIFY COLUMN n varchar(20) NOT NULL;',
            'ALTER TABLE t ADD UNIQUE KEY uq_n (n);',
        ]);
    });

    it('warns about rows only where there can be some', () => {
        const users = 'CREATE TABLE users (id int);';
        const index = 'CREATE UNIQUE INDEX by_id ON users (id);';
        expect(draft('', `${users} ${index}`).up.sql).not.toContain('CHECK:');
        expect(draft(users, `${users} ${index}`).up.sql).toContain('-- CHECK: Fails when rows in the table have the same values.');
    });

    it('makes a SQLite table again for what SQLite cannot change, and for nothing else', () => {
        const before = 'CREATE TABLE "my notes" (id INTEGER PRIMARY KEY, text TEXT, old INT);\nCREATE INDEX by_text ON "my notes" (text);';
        const added = before.replace('old INT', 'old INT, added INT DEFAULT 0');
        expect(statements(draft(before, added, { dialect: 'sqlite' }).up)).toEqual(['ALTER TABLE "my notes" ADD COLUMN added INT DEFAULT 0;']);

        const { up } = draft(before, before.replace('text TEXT, old INT', 'text TEXT NOT NULL'), { dialect: 'sqlite' });
        expect(statements(up)).toEqual([
            'CREATE TABLE "my notes__new" (id INTEGER PRIMARY KEY, text TEXT NOT NULL);',
            'INSERT INTO "my notes__new" (id, text)\nSELECT id, text FROM "my notes";',
            'PRAGMA legacy_alter_table = ON;',
            'DROP TABLE "my notes";',
            'ALTER TABLE "my notes__new" RENAME TO "my notes";',
            'PRAGMA legacy_alter_table = OFF;',
            'CREATE INDEX by_text ON "my notes" (text);',
        ]);
        expect(up.sql).toContain('-- DATA LOSS: Deletes the values in "my notes".old.');
        expect(up.sql).toContain('-- CHECK: Fails when a row has no value for text.');
    });

    it('takes off what stands on a SQL Server column while the column changes', () => {
        const { up } = draft(
            'CREATE TABLE t (id int NOT NULL CONSTRAINT t_key PRIMARY KEY, n int CONSTRAINT df_n DEFAULT 1); CREATE INDEX by_n ON t (n);',
            'CREATE TABLE t (id bigint NOT NULL CONSTRAINT t_key PRIMARY KEY, n bigint CONSTRAINT df_n DEFAULT 1); CREATE INDEX by_n ON t (n);',
            { dialect: 'mssql' }
        );
        expect(statements(up)).toEqual([
            'ALTER TABLE t DROP CONSTRAINT t_key;',
            'DROP INDEX by_n ON t;',
            'ALTER TABLE t ALTER COLUMN id bigint NOT NULL;',
            'ALTER TABLE t DROP CONSTRAINT df_n;',
            'ALTER TABLE t ALTER COLUMN n bigint NULL;',
            'ALTER TABLE t ADD CONSTRAINT df_n DEFAULT 1 FOR n;',
            'ALTER TABLE t ADD CONSTRAINT t_key PRIMARY KEY (id);',
            'CREATE INDEX by_n ON t (n);',
        ]);
    });

    describe('Oracle', () => {
        it('has nothing to do when only the writing changed', () => {
            const { up } = draft(
                'CREATE TABLE a (n INT, m DECIMAL(5,0), s VARCHAR(10), PRIMARY KEY (n) ENABLE);',
                'create table "A" (N number(38) not null, m number(5), s varchar2(10 byte), primary key ("N"));',
                { dialect: 'oracle' }
            );
            expect(up.sql).toBe('');
        });

        it('changes only what differs about a column, with the foreign keys off that hold its type', () => {
            const { up, down } = draft(
                'CREATE TABLE a (id NUMBER(10) PRIMARY KEY, code VARCHAR2(10) UNIQUE, n INTEGER DEFAULT 1);\nCREATE TABLE b (id NUMBER GENERATED ALWAYS AS IDENTITY, a_id NUMBER(10), CONSTRAINT b_a FOREIGN KEY (a_id) REFERENCES a (id));',
                'CREATE TABLE a (id NUMBER(19) PRIMARY KEY, code VARCHAR2(10) NOT NULL, n NUMBER(38), made DATE DEFAULT SYSDATE);\nCREATE TABLE b (id NUMBER NOT NULL, a_id NUMBER(19), CONSTRAINT b_a FOREIGN KEY (a_id) REFERENCES a (id));',
                { dialect: 'oracle' }
            );
            expect(statements(up)).toEqual([
                'ALTER TABLE b DROP CONSTRAINT b_a;',
                'ALTER TABLE a DROP UNIQUE (code);',
                'ALTER TABLE a ADD made DATE DEFAULT SYSDATE;',
                'ALTER TABLE a MODIFY (id NUMBER(19));',
                'ALTER TABLE a MODIFY (code NOT NULL);',
                'ALTER TABLE a MODIFY (n DEFAULT NULL);',
                'ALTER TABLE b MODIFY (id DROP IDENTITY);',
                'ALTER TABLE b MODIFY (a_id NUMBER(19));',
                'ALTER TABLE b ADD CONSTRAINT b_a FOREIGN KEY (a_id) REFERENCES a (id);',
            ]);
            // Oracle cannot make a column count that is already there.
            expect(hasOpenTodo(down.sql)).toBe(true);
        });

        it('ends a routine with the line that runs it', () => {
            const routine = 'CREATE OR REPLACE PROCEDURE p IS\nBEGIN\n    NULL;\nEND;';
            const { up, down } = draft('', `${routine}\n/\nCREATE SEQUENCE s;`, { dialect: 'oracle' });
            expect(statements(up)).toEqual(['CREATE SEQUENCE s;', `${routine}\n/`]);
            expect(statements(down)).toEqual(['DROP PROCEDURE p;', 'DROP SEQUENCE s;']);
        });
    });
});
