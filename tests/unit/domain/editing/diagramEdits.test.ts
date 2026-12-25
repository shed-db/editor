import { describe, expect, it } from 'vitest';
import { getDialect } from '../../../../src/domain/dialects';
import { addColumn, addForeignKey, addTable } from '../../../../src/domain/editing/diagramEdits';
import { applyEdits, type SchemaEdit } from '../../../../src/domain/editing/schemaEdit';
import { readSchema } from '../../../../src/domain/reading/schemaReader';

const dialect = getDialect('postgresql');
const read = (sql: string) => readSchema(sql, dialect);

function result(sql: string, edit: SchemaEdit | undefined) {
    const text = applyEdits(sql, edit!.edits);
    return { text, selected: text.slice(edit!.select.start, edit!.select.end) };
}

describe('edits made on the diagram', () => {
    const add = (sql: string) => result(sql, addColumn(sql, read(sql), 't', 'age int NOT NULL', dialect));

    it.each([
        ['after the last column', 'CREATE TABLE t (\n  id int\n);', 'CREATE TABLE t (\n  id int,\n  age int NOT NULL\n);'],
        ['before the keys', 'CREATE TABLE t (\n  id int,\n  PRIMARY KEY (id)\n);', 'CREATE TABLE t (\n  id int,\n  age int NOT NULL,\n  PRIMARY KEY (id)\n);'],
        ['leaving comments on their lines', 'CREATE TABLE t (\n  id int -- the id\n);', 'CREATE TABLE t (\n  id int, -- the id\n  age int NOT NULL\n);'],
        ['leaving comments after a comma', 'CREATE TABLE t (\n  id int, -- the id\n  UNIQUE (id)\n);', 'CREATE TABLE t (\n  id int, -- the id\n  age int NOT NULL,\n  UNIQUE (id)\n);'],
        ['on one line', 'CREATE TABLE t (id int, UNIQUE (id));', 'CREATE TABLE t (id int, age int NOT NULL, UNIQUE (id));'],
        ['where the parenthesis closes on the line', 'CREATE TABLE t (\n  id int);', 'CREATE TABLE t (\n  id int,\n  age int NOT NULL);'],
        ['in an empty table', 'CREATE TABLE t ();', 'CREATE TABLE t (\n    age int NOT NULL\n);'],
    ])('adds a column %s', (_, sql, expected) => {
        expect(add(sql)).toEqual({ text: expected, selected: 'age int NOT NULL' });
        expect(read(expected).problems).toEqual([]);
    });

    it('quotes a name only when it has to', () => {
        const sql = 'CREATE TABLE t (id int);';
        expect(result(sql, addColumn(sql, read(sql), 't', 'order int', dialect)).selected).toBe('"order" int');
        expect(result(sql, addColumn(sql, read(sql), 't', '"My name"  text', dialect)).selected).toBe('"My name" text');
        expect(addColumn(sql, read(sql), 't', 'nameonly', dialect)).toBeUndefined();
    });

    it('adds a table with a free name, and selects the name', () => {
        const sql = 'CREATE TABLE new_table (id int)';
        const { text, selected } = result(sql, addTable(sql, read(sql), dialect));
        expect(selected).toBe('new_table_2');
        expect(read(text).tables.map((table) => table.name.key)).toEqual(['new_table', 'new_table_2']);
        expect(read(text).problems).toEqual([]);
    });

    it('writes a foreign key in the table, or after it when the other table is created later', () => {
        const sql = 'CREATE TABLE a (\n  id int PRIMARY KEY,\n  b_id int\n);\nCREATE TABLE b (\n  id int PRIMARY KEY,\n  a_id int\n);\n';
        const connect = (from: string, column: string, to: string) =>
            result(sql, addForeignKey(sql, read(sql), { from: { tableId: from, columnKey: column }, to: { tableId: to, columnKey: 'id' } }, dialect));
        expect(connect('b', 'a_id', 'a').text).toContain('  a_id int,\n  FOREIGN KEY (a_id) REFERENCES a (id)\n);');
        expect(connect('a', 'b_id', 'b').text).toBe(`${sql}\nALTER TABLE a ADD FOREIGN KEY (b_id) REFERENCES b (id);\n`);
    });
});
