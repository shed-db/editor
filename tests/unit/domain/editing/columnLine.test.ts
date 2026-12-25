import { describe, expect, it } from 'vitest';
import { getDialect } from '../../../../src/domain/dialects';
import { addColumnLine } from '../../../../src/domain/editing/columnLine';
import { applyEdits } from '../../../../src/domain/editing/schemaEdit';
import { readSchema } from '../../../../src/domain/reading/schemaReader';

const dialect = getDialect('postgresql');

/** The script after the button on this line was used, with `|` where the cursor is then. */
function addOnLine(sql: string, number: number): string | undefined {
    const lines = sql.split('\n');
    const start = lines.slice(0, number - 1).join('\n').length + (number > 1 ? 1 : 0);
    const edit = addColumnLine(sql, readSchema(sql, dialect), { start, end: start + lines[number - 1].length });
    if (!edit) return undefined;
    const changed = applyEdits(sql, edit.edits);
    return `${changed.slice(0, edit.select.start)}|${changed.slice(edit.select.end)}`;
}

describe('a line for a new column', () => {
    const TABLE = 'CREATE TABLE t (\n    a int, -- first\n    b int\n);';

    it('comes between two columns with a comma after it', () => {
        expect(addOnLine(TABLE, 2)).toBe('CREATE TABLE t (\n    a int, -- first\n    |,\n    b int\n);');
    });

    it('comes after the last column, which gets the comma', () => {
        expect(addOnLine(TABLE, 3)).toBe('CREATE TABLE t (\n    a int, -- first\n    b int,\n    |\n);');
    });

    it('comes inside a table that has nothing yet', () => {
        expect(addOnLine('CREATE TABLE t ();', 1)).toBe('CREATE TABLE t (\n    |\n);');
        expect(addOnLine('CREATE TABLE t (\n);', 1)).toBe('CREATE TABLE t (\n    |\n);');
    });

    it('goes to the line that is waiting for a column already', () => {
        const between = 'CREATE TABLE t (\n    a int, -- first\n    |,\n    b int\n);';
        const last = 'CREATE TABLE t (\n    a int,\n    |\n);';
        for (const expected of [between, last]) expect(addOnLine(expected.replace('|', ''), 2)).toBe(expected);
    });

    it('writes no second comma when the user did', () => {
        expect(addOnLine('CREATE TABLE t (\n    a int,\n);', 2)).toBe('CREATE TABLE t (\n    a int,\n    |\n);');
        expect(addOnLine('CREATE TABLE t (\n    a int,\n\n    b int\n);', 2)).toBe('CREATE TABLE t (\n    a int,\n    |,\n\n    b int\n);');
    });

    it('stays on the line when the whole table is on it', () => {
        expect(addOnLine('CREATE TABLE t (a int, b int);', 1)).toBe('CREATE TABLE t (a int, b int, |);');
    });

    it('is not offered on another line', () => {
        const sql = `${TABLE}\n\nCREATE TABLE u (\n    a int,\n    UNIQUE (a)\n);\nCREATE INDEX i ON u (a);`;
        for (const line of [1, 4, 5, 6, 8, 9, 10]) expect(addOnLine(sql, line)).toBeUndefined();
    });
});

it.each([
    ['CREATE TABLE t (a int, );', 1],
    ['CREATE TABLE t (a int, , b int);', 1],
    ['CREATE TABLE t (a numeric(1, 2), b int CHECK (b IN (1, 2)));', 0],
])('tells of a comma that nothing follows: %s', (sql, count) => {
    expect(readSchema(sql, dialect).problems.filter(({ message }) => message.includes('comma'))).toHaveLength(count);
});
