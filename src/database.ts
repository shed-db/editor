/** The way into the module for what is done with a real database: reading its schema, updating it, and following it. It draws nothing. */

import { planDatabaseUpdate, type DatabaseUpdate, type DatabaseUpdateOptions } from './domain/database/databaseUpdate';
import { schemasIn } from './domain/database/schemaAlignment';
import { followDatabase, type FollowedScript, type FollowingOptions } from './domain/database/scriptFollowing';
import { getDialect, type DialectId } from './domain/dialects';
import type { Rename } from './domain/comparison/renames';
import type { RunQuery } from './domain/dialects/dialect';
import { draftMigration } from './domain/migration/migrationDraft';
import { readSchema } from './domain/reading/schemaReader';
import { splitStatements } from './domain/reading/statementSplitter';
import type { TextRange } from './domain/schema/types';

/** Every schema goes in and comes out as a script. */
export interface DatabaseTools {
    /** False when each change to the structure stays, also when a later one fails. */
    hasTransactionalDdl: boolean;
    /** Runs before a script in its transaction, so that two of them cannot run at once. */
    lockSql?: string;
    /** Writes what is in the database as a script. `script` is the one it will be compared with: the schemas that names are read too. */
    readScript(query: RunQuery, script: string): Promise<string>;
    /** What it takes to make the database what the script says. */
    planUpdate(database: string, script: string, options?: DatabaseUpdateOptions): DatabaseUpdate;
    /** The script, changed into one that makes what the database has. */
    follow(script: string, database: string, options?: FollowingOptions): FollowedScript;
}

/** Undefined for a database Shed can write SQL for, but not connect to. */
export function databaseTools(dialectId: DialectId): DatabaseTools | undefined {
    const dialect = getDialect(dialectId);
    const { catalog } = dialect;
    if (!catalog) return undefined;
    return {
        hasTransactionalDdl: catalog.hasTransactionalDdl,
        lockSql: catalog.lockSql,
        readScript: (query, script) => catalog.readScript(query, schemasIn(readSchema(script, dialect))),
        planUpdate: (database, script, options) => planDatabaseUpdate(readSchema(database, dialect), readSchema(script, dialect), dialect, catalog, options),
        follow: (script, database, options) => followDatabase(script, readSchema(database, dialect), dialect, catalog, options),
    };
}

/** The scripts that lead from one version of a schema to the next, and back. */
export function writeMigration(before: string, after: string, dialectId: DialectId, renames: readonly Rename[]): { upSql: string; downSql: string } {
    const dialect = getDialect(dialectId);
    const { up, down } = draftMigration(readSchema(before, dialect), readSchema(after, dialect), {}, dialect, renames);
    return { upSql: up.sql, downSql: down.sql };
}

/** One statement of a script without what ends it, and where it is in the script. */
export interface ScriptStatement extends TextRange {
    sql: string;
}

/** The statements of a script one by one, as a database takes them. */
export const statementsOf = (sql: string, dialect: DialectId): ScriptStatement[] =>
    splitStatements(sql, getDialect(dialect).lexicalRules).statements.map((statement) => ({ sql: statement.sql, start: statement.start, end: statement.end }));

export { combineRenames } from './domain/comparison/combinedRenames';
export { hasOpenTodo } from './domain/migration/migrationScript';
export type { ChangeSummary } from './domain/comparison/changeSummary';
export type { Rename, RenameAnswer, RenameAnswers, RenameQuestion } from './domain/comparison/renames';
export type { DatabaseUpdate, DatabaseUpdateOptions } from './domain/database/databaseUpdate';
export type { OneSidedItem } from './domain/database/oneSidedItems';
export type { RowCheck } from './domain/database/rowChecks';
export type { KnownSpelling } from './domain/database/schemaAlignment';
export type { FollowedScript, FollowingOptions } from './domain/database/scriptFollowing';
export type { RunQuery } from './domain/dialects/dialect';
export type { StepNote } from './domain/migration/migrationStep';
