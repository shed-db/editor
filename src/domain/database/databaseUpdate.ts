import { summarizeChanges, type ChangeSummary } from '../comparison/changeSummary';
import type { Rename, RenameAnswers, RenameQuestion } from '../comparison/renames';
import { compareSchemas, findDifferences } from '../comparison/schemaComparison';
import { matchSchemas } from '../comparison/schemaMatch';
import type { DatabaseCatalog, Dialect } from '../dialects/dialect';
import { writeChanges, type DraftedScript } from '../migration/migrationDraft';
import type { Schema } from '../schema/types';
import { itemsOnlyIn, keepOneSided, type OneSidedItem } from './oneSidedItems';
import { findRowChecks, type RowCheck } from './rowChecks';
import { alignSchemas, withoutAdditions, type KnownSpelling } from './schemaAlignment';

export interface DatabaseUpdateOptions {
    known?: KnownSpelling;
    /** What was renamed in the script since a database could have been made from it. */
    renames?: readonly Rename[];
    /** What the user said about the other names that look like one thing. */
    answers?: RenameAnswers;
    /** The ids of what only the database has and the user wants gone. The rest of it stays. */
    dropped?: ReadonlySet<string>;
}

/** What it takes to make a database what a script says. */
export interface DatabaseUpdate {
    /** Was it renamed, or removed and added? Until all of them have an answer, the script takes the second for the ones that do not. */
    questions: RenameQuestion[];
    summary: ChangeSummary[];
    script: DraftedScript;
    /** What to ask the rows before the script runs. */
    rowChecks: RowCheck[];
    onlyInDatabase: OneSidedItem[];
    /** What the script has that cannot be read back from a database, so nothing can be said about it. */
    notCompared: string[];
}

export function planDatabaseUpdate(
    database: Schema,
    script: Schema,
    dialect: Dialect,
    catalog: DatabaseCatalog,
    { known, renames = [], answers = {}, dropped = new Set() }: DatabaseUpdateOptions = {}
): DatabaseUpdate {
    const aligned = alignSchemas(database, script, dialect, catalog, known);
    const { match: whole, questions } = matchSchemas(aligned.database, aligned.script, answers, renames);
    const match = withoutAdditions(matchSchemas(aligned.database, keepOneSided(whole, dropped), answers, renames).match, 'before', catalog);
    const differences = findDifferences(match, dialect);
    return {
        questions,
        summary: summarizeChanges(differences),
        script: writeChanges(compareSchemas(match, dialect), dialect),
        rowChecks: findRowChecks(differences, match, dialect, catalog.rowRules),
        onlyInDatabase: itemsOnlyIn(whole, 'database'),
        notCompared: aligned.notCompared,
    };
}
