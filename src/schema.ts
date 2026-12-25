/** The way into the module for code that draws nothing: what a script says, without React. */

import { getDialect, type DialectId } from './domain/dialects';
import { readSchema as readWithDialect } from './domain/reading/schemaReader';
import type { Schema } from './domain/schema/types';

export const readSchema = (sql: string, dialect: DialectId): Schema => readWithDialect(sql, getDialect(dialect));

export { listDialects, type DialectId } from './domain/dialects';
export type { Rename } from './domain/comparison/confirmedRenames';
export type { DiagramLayout } from './domain/diagram/types';
export { displayName, findTable, foreignKeysOf, primaryKeyOf, targetColumnsOf } from './domain/schema/queries';
export type { Column, Constraint, Index, Schema, SchemaObject, Table } from './domain/schema/types';
