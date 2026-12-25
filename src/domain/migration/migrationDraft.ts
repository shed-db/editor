import { confirmedRenames, type Rename } from '../comparison/confirmedRenames';
import { compareSchemas } from '../comparison/schemaComparison';
import { invertMatch, matchSchemas, type SchemaMatch } from '../comparison/schemaMatch';
import type { RenameAnswers, RenameQuestion } from '../comparison/renames';
import type { ChangeKind, ChangeOf, SchemaChange } from '../comparison/changes';
import type { Dialect } from '../dialects/dialect';
import type { Schema } from '../schema/types';
import { composeScript } from './migrationScript';
import { sortSteps, type MigrationStep } from './migrationStep';

export interface MigrationDraft {
    /** What only the user can tell: was it renamed, or removed and added? */
    questions: RenameQuestion[];
    /** The questions that were answered with yes. */
    renames: Rename[];
    up: DraftedScript;
    down: DraftedScript;
}

export interface DraftedScript {
    steps: MigrationStep[];
    sql: string;
}

/** Drafts the migration from one version of a schema to the next, and the one back. */
export function draftMigration(before: Schema, after: Schema, answers: RenameAnswers, dialect: Dialect): MigrationDraft {
    const { match, questions } = matchSchemas(before, after, answers);
    return { questions, renames: confirmedRenames(match), up: draftScript(match, dialect), down: draftScript(invertMatch(match), dialect) };
}

function draftScript(match: SchemaMatch, dialect: Dialect): DraftedScript {
    const steps = sortSteps(compareSchemas(match, dialect).flatMap((change) => writeChange(change, dialect)));
    return { steps, sql: composeScript(steps) };
}

function writeChange<Kind extends ChangeKind>(change: ChangeOf<Kind> & SchemaChange, dialect: Dialect): MigrationStep[] {
    const write = dialect.migrationWriter[change.kind] as (change: SchemaChange) => MigrationStep[];
    return write(change);
}
