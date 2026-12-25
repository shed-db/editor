import { expect, it } from 'vitest';
import { getDialect, listDialects } from '../../../../src/domain/dialects';
import { addInsert } from '../../../../src/domain/editing/insertTemplate';
import { applyEdits } from '../../../../src/domain/editing/schemaEdit';
import { readSchema } from '../../../../src/domain/reading/schemaReader';

const COUNTERS: Record<string, string> = {
    postgresql: 'id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY',
    mysql: 'id int AUTO_INCREMENT PRIMARY KEY',
    sqlite: 'id integer PRIMARY KEY AUTOINCREMENT',
    mssql: 'id int IDENTITY PRIMARY KEY',
    oracle: 'id number GENERATED ALWAYS AS IDENTITY PRIMARY KEY',
};

it.each(listDialects().map(({ id }) => id))('writes an INSERT for the columns that do not fill themselves: %s', (id) => {
    const dialect = getDialect(id);
    const [table] = readSchema(`CREATE TABLE users (${COUNTERS[id]}, email varchar(100) NOT NULL, note varchar(10));`, dialect).tables;
    expect(applyEdits('DELETE FROM users', addInsert('DELETE FROM users', table, dialect).edits)).toBe("DELETE FROM users;\n\nINSERT INTO users (email, note) VALUES\n    ('', NULL);\n");
});
