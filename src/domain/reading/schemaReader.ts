import type { Dialect } from '../dialects/dialect';
import { findColumn, findTable, primaryKeyOf } from '../schema/queries';
import type { Problem, Schema } from '../schema/types';
import { readAlterTable } from './alterTableReader';
import { readCreateIndex } from './indexReader';
import { readObject } from './objectReader';
import type { ReadSource } from './readSource';
import { checkSchema } from './schemaChecks';
import { splitStatements, type SplitScript } from './statementSplitter';
import { readCreateTable } from './tableReader';

/**
 * Reads a schema script. It never refuses one: tables are read as far as they can be, and every other statement is kept
 * as an object. `problems` says what looks wrong, and where.
 */
export function readSchema(sql: string, dialect: Dialect): Schema {
    const source: ReadSource = { sql, dialect };
    const { statements, unclosed } = splitStatements(sql, dialect.lexicalRules);
    const schema: Schema = { tables: [], objects: [], problems: unclosedProblems(unclosed, sql), isUnfinished: unclosed !== undefined };

    for (const statement of statements) {
        if (statement.missingTerminator) {
            const message = statement.missingTerminator === ';' ? 'This statement needs a semicolon at its end.' : `This needs a line with only ${statement.missingTerminator} after it.`;
            schema.problems.push({ severity: 'error', message, range: { start: Math.max(statement.start, statement.end - 1), end: statement.end } });
        }

        const created = readCreateTable(statement, source);
        if (created) {
            schema.problems.push(...created.problems);
            if (findTable(schema, created.table.name.key)) {
                schema.problems.push({ severity: 'error', message: `The table ${created.table.name.sql} is created twice.`, range: created.table.range });
            } else {
                schema.tables.push(created.table);
            }
            continue;
        }

        const createdIndex = readCreateIndex(statement, source);
        const indexedTable = createdIndex && findTable(schema, createdIndex.table.key);
        if (indexedTable) {
            indexedTable.indexes.push(createdIndex.index);
            continue;
        }

        const alterProblems = readAlterTable(statement, schema.tables, source);
        if (alterProblems) {
            schema.problems.push(...alterProblems);
            continue;
        }
        schema.objects.push(readObject(statement, source, schema.tables.length === 0));
    }

    requirePrimaryKeyColumns(schema);
    schema.problems.push(...checkSchema(schema, dialect));
    schema.problems.sort((a, b) => a.range.start - b.range.start);
    return schema;
}

/** A column of the primary key refuses NULL, whether the script says so or not. */
function requirePrimaryKeyColumns(schema: Schema): void {
    for (const table of schema.tables) {
        for (const key of primaryKeyOf(table)?.columns ?? []) {
            const column = findColumn(table, key);
            if (column) column.isNullable = false;
        }
    }
}

function unclosedProblems(unclosed: SplitScript['unclosed'], sql: string): Problem[] {
    if (!unclosed) return [];
    const what = { quote: 'This quote is not closed.', comment: 'This comment is not closed.', block: 'This BEGIN block has no END.' }[unclosed.what];
    return [{ severity: 'error', message: what, range: { start: unclosed.start, end: Math.min(unclosed.start + 1, sql.length) } }];
}
