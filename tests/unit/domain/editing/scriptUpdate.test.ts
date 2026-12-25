import { describe, expect, it } from 'vitest';
import { summarizeChanges } from '../../../../src/domain/comparison/changeSummary';
import { findDifferences } from '../../../../src/domain/comparison/schemaComparison';
import { matchSchemas } from '../../../../src/domain/comparison/schemaMatch';
import { getDialect } from '../../../../src/domain/dialects';
import { updateScript } from '../../../../src/domain/editing/scriptUpdate';
import { readSchema } from '../../../../src/domain/reading/schemaReader';

const dialect = getDialect('postgresql');
const read = (sql: string) => readSchema(sql, dialect);

/** Changes `sql` into what `target` says, and checks that nothing is left to change. */
function follow(sql: string, target: string): string {
    const findChanges = (from: ReturnType<typeof read>) => findDifferences(matchSchemas(from, read(target), {}).match, dialect);
    const text = updateScript(sql, dialect, findChanges);
    expect(summarizeChanges(findChanges(read(text)))).toEqual([]);
    expect(read(text).problems).toEqual([]);
    return text;
}

const SCRIPT = `-- People
CREATE TABLE users (
    id int PRIMARY KEY, -- the id
    email text NOT NULL UNIQUE, -- to log in
    age int CHECK (age > 0)
);

-- What they write
CREATE TABLE posts (
    id int PRIMARY KEY,
    user_id int REFERENCES users (id),
    title text
);
CREATE INDEX posts_title ON posts (title);
ALTER TABLE posts ADD CONSTRAINT title_ok CHECK (title <> '');

-- Who wrote
CREATE VIEW writers AS SELECT user_id FROM posts;
`;

describe('a script that follows another one', () => {
    it('stays as it is when there is nothing to change', () => {
        expect(follow(SCRIPT, SCRIPT)).toBe(SCRIPT);
    });

    it.each([
        ['adds a column', "    age int CHECK (age > 0)\n);", "    age int CHECK (age > 0),\n    name text\n);"],
        ['removes the last column', ', -- to log in\n    age int CHECK (age > 0)\n);', ' -- to log in\n);'],
        ['removes a column in the middle', '    email text NOT NULL UNIQUE, -- to log in\n', ''],
        ['changes a column and keeps what is written on it', 'email text NOT NULL UNIQUE', 'email varchar(50) NOT NULL UNIQUE'],
        ['removes what is written on a column', 'email text NOT NULL UNIQUE', 'email text NOT NULL'],
        ['changes a check', 'CHECK (age > 0)\n);', '\n);'],
        ['removes a statement', "CREATE INDEX posts_title ON posts (title);\n", ''],
        ['removes a statement that adds to a table', "ALTER TABLE posts ADD CONSTRAINT title_ok CHECK (title <> '');\n\n", ''],
        ['changes a view', 'SELECT user_id FROM posts', 'SELECT user_id, title FROM posts'],
        ['removes a view with its comment', '-- Who wrote\nCREATE VIEW writers AS SELECT user_id FROM posts;\n', ''],
    ])('%s', (_, from, to) => {
        const target = SCRIPT.replace(from, to);
        expect(target).not.toBe(SCRIPT);
        expect(follow(SCRIPT, target).replace(/[ \t]+$/gm, '')).toBe(target.replace(/[ \t]+$/gm, ''));
    });

    it('removes a table with the statements that add to it', () => {
        const users = SCRIPT.slice(0, SCRIPT.indexOf('-- What they write'));
        expect(follow(SCRIPT, users)).toBe(users);
    });

    it('adds tables, indexes and views at the end', () => {
        const users = SCRIPT.slice(0, SCRIPT.indexOf('-- What they write'));
        const text = follow(users, SCRIPT);
        expect(text.startsWith(users)).toBe(true);
        expect(text).toContain('CREATE INDEX posts_title ON posts (title);');
    });

    it('renames a table and a column wherever they are used', () => {
        const people = SCRIPT.replaceAll('users', 'people').replace(/\bid int PRIMARY KEY, -- the id/, 'nr int PRIMARY KEY, -- the id').replace('people (id)', 'people (nr)');
        expect(follow(SCRIPT, people)).toBe(people);
        const headed = SCRIPT.replace(/\btitle\b/g, 'heading');
        expect(follow(SCRIPT, headed)).toBe(headed);
    });

    it('adds a column where the other script has it', () => {
        const sql = 'CREATE TABLE t (\n    a int, -- first\n    c text\n);\n';
        expect(follow(sql, 'CREATE TABLE t (z date, a int, b real, c text);')).toBe('CREATE TABLE t (\n    z date,\n    a int, -- first\n    b real,\n    c text\n);\n');
    });
});
