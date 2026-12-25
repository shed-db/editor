import { summarizeChanges, type ChangeSummary } from '../comparison/changeSummary';
import type { Rename, RenameAnswers, RenameQuestion } from '../comparison/renames';
import { confirmedRenames } from '../comparison/confirmedRenames';
import { findDifferences } from '../comparison/schemaComparison';
import { invertMatch, matchSchemas } from '../comparison/schemaMatch';
import type { DatabaseCatalog, Dialect } from '../dialects/dialect';
import { updateScript } from '../editing/scriptUpdate';
import { readSchema } from '../reading/schemaReader';
import type { Schema } from '../schema/types';
import { itemsOnlyIn, keepOneSided, type OneSidedItem } from './oneSidedItems';
import { alignSchemas, withoutAdditions, type KnownSpelling } from './schemaAlignment';

export interface FollowingOptions {
    known?: KnownSpelling;
    answers?: RenameAnswers;
    /** The ids of what only one of the two has and the user wants left as it is in the script. */
    leftOut?: ReadonlySet<string>;
}

/** A script changed into one that makes what a database has. */
export interface FollowedScript {
    /** Was it renamed, or removed and added? */
    questions: RenameQuestion[];
    /** The questions that were answered with yes. */
    renames: Rename[];
    summary: ChangeSummary[];
    /** What the two already say alike stays as the user wrote it. */
    sql: string;
    oneSided: OneSidedItem[];
    /** What the database has that did not get into the script. Empty, unless Shed cannot write it. */
    remaining: ChangeSummary[];
}

export function followDatabase(script: string, database: Schema, dialect: Dialect, catalog: DatabaseCatalog, { known, answers = {}, leftOut = new Set() }: FollowingOptions = {}): FollowedScript {
    const compare = (schema: Schema) => {
        const aligned = alignSchemas(database, schema, dialect, catalog, known);
        const { match, questions } = matchSchemas(aligned.script, aligned.database, answers);
        const [onlyInScript, onlyInDatabase] = [itemsOnlyIn(match, 'script'), itemsOnlyIn(invertMatch(match), 'database')];
        const removed = new Set(onlyInScript.filter(({ id }) => !leftOut.has(id)).map(({ id }) => id));
        const target = withoutItems(keepOneSided(match, removed), new Set(onlyInDatabase.filter(({ id }) => leftOut.has(id)).map(({ id }) => id)));
        return { questions, renames: confirmedRenames(match), oneSided: [...onlyInDatabase, ...onlyInScript], changes: findDifferences(withoutAdditions(matchSchemas(aligned.script, target, answers).match, 'after', catalog), dialect) };
    };

    const { questions, renames, oneSided, changes } = compare(readSchema(script, dialect));
    const sql = updateScript(script, dialect, (schema) => compare(schema).changes);
    return {
        questions,
        renames,
        summary: summarizeChanges(changes),
        sql,
        oneSided,
        remaining: summarizeChanges(compare(readSchema(sql, dialect)).changes),
    };
}

function withoutItems(schema: Schema, ids: ReadonlySet<string>): Schema {
    const gone = new Set(schema.tables.filter(({ name }) => ids.has(`table ${name.key}`)).map(({ name }) => name.key));
    return {
        ...schema,
        tables: schema.tables.filter(({ name }) => !gone.has(name.key)),
        objects: schema.objects.filter(({ key, onTableKey }) => !ids.has(key) && !gone.has(onTableKey ?? '')),
    };
}
