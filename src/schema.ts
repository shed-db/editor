/** The way into the module for code that draws nothing: what a script says, without React. */

import { summarizeChanges, type ChangeSummary } from './domain/comparison/changeSummary';
import type { Rename } from './domain/comparison/renames';
import { findDifferences } from './domain/comparison/schemaComparison';
import { matchSchemas } from './domain/comparison/schemaMatch';
import { getDialect, type DialectId } from './domain/dialects';
import { readSchema as readWithDialect } from './domain/reading/schemaReader';
import type { Schema } from './domain/schema/types';

export const readSchema = (sql: string, dialect: DialectId): Schema => readWithDialect(sql, getDialect(dialect));

/** What differs between two versions of a schema. `renames` says what is the same under another name. */
export function compareScripts(before: string, after: string, dialectId: DialectId, renames: readonly Rename[]): ChangeSummary[] {
    const dialect = getDialect(dialectId);
    return summarizeChanges(findDifferences(matchSchemas(readWithDialect(before, dialect), readWithDialect(after, dialect), {}, renames).match, dialect));
}

export { listDialects, type DialectId } from './domain/dialects';
export type { ChangeSummary } from './domain/comparison/changeSummary';
export type { Rename } from './domain/comparison/renames';
export { EMPTY_LAYOUT, type DiagramLayout } from './domain/diagram/types';
export { displayName, findColumn, findTable, foreignKeysOf, primaryKeyOf, targetColumnsOf } from './domain/schema/queries';
export type { Column, Constraint, Index, Schema, SchemaObject, Table } from './domain/schema/types';
