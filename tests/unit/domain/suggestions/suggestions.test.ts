import { describe, expect, it } from 'vitest';
import { getDialect, listDialects, type DialectId } from '../../../../src/domain/dialects';
import { readSchema } from '../../../../src/domain/reading/schemaReader';
import { suggest, suggestOtherTypes } from '../../../../src/domain/suggestions/suggestions';
import { listOffers } from '../../../support/offers';

const USERS = 'CREATE TABLE users (id bigint PRIMARY KEY, email text);\n';

/** `|` is the cursor. */
function suggestIn(text: string, dialectId: DialectId = 'postgresql') {
    const position = text.indexOf('|');
    const sql = text.replace('|', '');
    const dialect = getDialect(dialectId);
    const suggestions = suggest(sql, position, readSchema(sql, dialect), dialect);
    /** The text after taking the suggestion with this label, with what is selected then between brackets. */
    const take = (label: string) => {
        const { range, insert, select } = suggestions!.items.find((item) => item.label === label)!;
        return `${sql.slice(0, range.start)}${insert.slice(0, select.start)}[${insert.slice(select.start, select.end)}]${insert.slice(select.end)}${sql.slice(range.end)}`;
    };
    return { suggestions, labels: suggestions?.items.map(({ label }) => label), take };
}

const labelsIn = (text: string, dialectId?: DialectId) => suggestIn(text, dialectId).labels;

describe('types', () => {
    it('come after the name of a column, the most used first, then the ones of the user', () => {
        const labels = labelsIn("CREATE TYPE mood AS ENUM ('ok');\nCREATE TABLE t (id int, feeling |);")!;
        expect(labels[0]).toBe('bigint');
        expect(labels.indexOf('mood')).toBe(getDialect('postgresql').vocabulary.commonTypes.length);
        expect(labels).toContain('interval');
    });

    it('are narrowed down by what is written, in any part of the name', () => {
        expect(labelsIn('CREATE TABLE t (at time|)')).toEqual([]);
        expect(labelsIn('CREATE TABLE t (at times|)')).toEqual(['timestamptz', 'timestamp']);
        expect(labelsIn('CREATE TABLE t (n ser|)')).toEqual(['serial', 'bigserial']);
        expect(labelsIn('CREATE TABLE t (n double |)')?.[0]).toBe('double precision');
    });

    it('are left alone when one is written, also in another spelling, so that Enter makes a new line', () => {
        for (const type of ['text', 'int', 'integer', 'varchar', 'double precision', 'timestamptz']) expect(labelsIn(`CREATE TABLE t (a ${type}|`)).toEqual([]);
    });

    it('take the place of the whole word and its size, and the size is what the user changes', () => {
        expect(suggestIn('CREATE TABLE t (a varch|)').take('varchar(255)')).toBe('CREATE TABLE t (a varchar([255]))');
        expect(suggestIn('CREATE TABLE t (a va|char(20), b int)').take('varchar(255)')).toBe('CREATE TABLE t (a varchar([255]), b int)');
        expect(suggestIn('CREATE TABLE t (a |\n    b int)').take('text')).toBe('CREATE TABLE t (a text[]\n    b int)');
    });

    it('come after ALTER TABLE ... ADD too', () => {
        expect(labelsIn(`${USERS}ALTER TABLE users ADD COLUMN age |;`)?.[0]).toBe('bigint');
        expect(labelsIn(`${USERS}ALTER TABLE users ADD age int, points |`, 'mssql')?.[0]).toBe('bigint');
    });

    it('can replace a type that is selected, whole, and nothing else', () => {
        const dialect = getDialect('postgresql');
        const sql = 'CREATE TABLE t (\n    a varchar(20) NOT NULL,\n    b double precision\n    c int\n)';
        const select = (text: string) => suggestOtherTypes(sql, { start: sql.indexOf(text), end: sql.indexOf(text) + text.length }, readSchema(sql, dialect), dialect);
        const replaced = (text: string) => {
            const { range } = select(text)!.items[0];
            return sql.slice(range.start, range.end);
        };
        expect(replaced('varchar')).toBe('varchar(20)');
        expect(replaced('varchar(20)')).toBe('varchar(20)');
        expect(replaced('double')).toBe('double precision');
        expect(select('NOT NULL')).toBeUndefined();
        expect(select('a varchar')).toBeUndefined();
    });
});

describe('what is said about a column', () => {
    it('comes after its type, and nothing is offered twice', () => {
        expect(labelsIn('CREATE TABLE t (a text |)')?.slice(0, 4)).toEqual(['NOT NULL', 'PRIMARY KEY', 'UNIQUE', 'DEFAULT']);
        expect(labelsIn('CREATE TABLE t (a text NOT NULL |)')?.slice(0, 3)).toEqual(['PRIMARY KEY', 'UNIQUE', 'DEFAULT']);
        expect(labelsIn('CREATE TABLE t (a int PRIMARY KEY |)')?.slice(0, 2)).toEqual(['DEFAULT', 'REFERENCES']);
    });

    it('goes on from the words that are there', () => {
        expect(suggestIn('CREATE TABLE t (a text NOT |)').labels).toEqual(['NOT NULL']);
        expect(suggestIn('CREATE TABLE t (a text NOT n|)').take('NOT NULL')).toBe('CREATE TABLE t (a text NOT NULL[])');
        expect(labelsIn('CREATE TABLE t (a text NOT NULL|)')).toEqual([]);
        expect(labelsIn('CREATE TABLE t (id integer PRIMARY KEY|)', 'sqlite')).toEqual([]);
        expect(labelsIn('CREATE TABLE t (id integer PRIMARY KEY |)', 'sqlite')).toEqual(['PRIMARY KEY AUTOINCREMENT']);
    });

    it('leaves the user alone where only they know what comes', () => {
        for (const text of ['a text DEFAULT |', "a text DEFAULT 'x|", 'a text CONSTRAINT |', 'a varchar(|', 'a int -- not |', 'a int /* not |']) expect(labelsIn(`CREATE TABLE t (${text}`)).toEqual([]);
        expect(labelsIn('CREATE TABLE |')).toEqual([]);
    });

    it('is written the way the user writes', () => {
        expect(suggestIn('create table t (a int |)').take('not null')).toBe('create table t (a int not null[])');
        expect(suggestIn('CREATE TABLE t (a int |)').take('CHECK ()')).toBe('CREATE TABLE t (a int CHECK ([]))');
        expect(suggestIn('CREATE TABLE t (a int |)').take('DEFAULT')).toBe('CREATE TABLE t (a int DEFAULT [])');
    });
});

describe('tables and columns', () => {
    it('follow REFERENCES, with the column of the key when there is one', () => {
        expect(suggestIn(`${USERS}CREATE TABLE o (user_id bigint REFERENCES |)`).take('users (id)')).toBe(`${USERS}CREATE TABLE o (user_id bigint REFERENCES users (id)[])`);
        expect(suggestIn(`${USERS}CREATE TABLE o (user_id bigint REFERENCES us|(id))`).take('users')).toBe(`${USERS}CREATE TABLE o (user_id bigint REFERENCES users[](id))`);
        expect(labelsIn(`${USERS}CREATE TABLE o (user_id bigint, FOREIGN KEY (user_id) REFERENCES |)`)).toContain('users (id)');
        expect(labelsIn('CREATE TABLE auth.users (a int, b int, PRIMARY KEY (a, b)); CREATE TABLE o (a int REFERENCES auth.u|)')).toEqual(['auth.users']);
    });

    it('are the columns of the other table in what it refers to, and then what happens to the row', () => {
        expect(labelsIn(`${USERS}CREATE TABLE o (user_id bigint REFERENCES users (|)`)).toEqual(['id', 'email']);
        expect(labelsIn(`${USERS}CREATE TABLE o (user_id bigint REFERENCES users (id) |)`)?.slice(0, 2)).toEqual(['ON DELETE CASCADE', 'ON DELETE SET NULL']);
        expect(labelsIn(`${USERS}CREATE TABLE o (user_id bigint REFERENCES users (id) ON DELETE s|)`)).toEqual(['ON DELETE SET NULL']);
    });

    it('are the columns of the table itself in its keys and checks, each once', () => {
        const table = 'CREATE TABLE t (a int, b text, c date, ';
        expect(labelsIn(`${table}PRIMARY KEY (|)`)).toEqual(['a', 'b', 'c']);
        expect(labelsIn(`${table}UNIQUE (a, |)`)).toEqual(['b', 'c']);
        expect(labelsIn(`${table}CONSTRAINT x FOREIGN KEY (b|)`)).toEqual(['b']);
        expect(labelsIn(`${table}CHECK (a > 1 AND (|))`)).toEqual(['a', 'b', 'c']);
        expect(labelsIn(`${table}CHECK (a |))`)).toEqual([]);
        expect(labelsIn(`${table}KEY by_b (|)`, 'mysql')).toEqual(['a', 'b', 'c']);
    });

    it('are known in the statements around the tables', () => {
        expect(labelsIn(`${USERS}CREATE INDEX i ON |`)).toEqual(['users']);
        expect(labelsIn(`${USERS}CREATE INDEX i ON users (|)`)).toEqual(['id', 'email']);
        expect(labelsIn(`${USERS}CREATE UNIQUE INDEX i ON users USING btree (id, |)`)).toEqual(['email']);
        expect(labelsIn(`${USERS}ALTER TABLE |`)).toEqual(['users']);
        expect(labelsIn(`${USERS}INSERT INTO u|`)).toEqual(['users']);
        expect(labelsIn(`${USERS}INSERT INTO users (|)`)).toEqual(['id', 'email']);
        expect(labelsIn(`${USERS}INSERT INTO users (id) VALUES (|)`)).toBeUndefined();
    });
});

describe('keys between the columns', () => {
    it('are offered when the start of one is written, and not in the way of the name of a column', () => {
        expect(suggestIn('CREATE TABLE t (a int, |)').suggestions?.onlyWhenAsked).toBe(true);
        expect(suggestIn('CREATE TABLE t (a int, p|)').suggestions?.onlyWhenAsked).toBe(true);
        expect(labelsIn('CREATE TABLE t (a int, pr|)')).toEqual(['PRIMARY KEY ()']);
        expect(labelsIn('CREATE TABLE t (a int, price|)')).toEqual([]);
        expect(suggestIn('CREATE TABLE t (a int, FOREIGN |)').take('FOREIGN KEY ()')).toBe('CREATE TABLE t (a int, FOREIGN KEY ([]))');
    });

    it('go on after a name and after their columns', () => {
        expect(labelsIn('CREATE TABLE t (a int, CONSTRAINT one |)')).toEqual(['PRIMARY KEY ()', 'FOREIGN KEY ()', 'UNIQUE ()', 'CHECK ()']);
        expect(labelsIn('CREATE TABLE t (a int, FOREIGN KEY (a) |)')).toEqual(['REFERENCES']);
        expect(labelsIn('CREATE TABLE t (a int, CONSTRAINT |)')).toEqual([]);
        expect(labelsIn('CREATE TABLE t (a int, UNIQUE (a) |)')).toEqual([]);
    });
});

it('says nothing about other statements, where the words of SQL are all there is to offer', () => {
    for (const text of ['CRE|', 'CREATE VIEW v AS SELECT |', 'CREATE TABLE t (a int) |']) expect(suggestIn(text).suggestions).toBeUndefined();
});

describe.each(listDialects().map(({ id }) => id))('what is offered for %s', (id) => {
    const dialect = getDialect(id);

    it.each(listOffers(dialect))('is understood when it is there: $name', ({ script }) => {
        const { tables, problems } = readSchema(script, dialect);
        expect({ problems, unread: tables.flatMap(({ unreadParts }) => unreadParts) }).toEqual({ problems: [], unread: [] });
    });

    it('is read as the type it is', () => {
        for (const { sql } of [...dialect.vocabulary.commonTypes, ...dialect.vocabulary.otherTypes]) expect(readSchema(`CREATE TABLE t (b ${sql} NOT NULL);`, dialect).tables[0].columns[0].typeSql).toBe(sql);
    });
});
