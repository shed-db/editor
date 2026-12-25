import { useCallback, useMemo, useState } from 'react';
import { answersFor, isSameRename } from '../domain/comparison/confirmedRenames';
import type { Rename, RenameAnswer, RenameAnswers, RenameQuestion } from '../domain/comparison/renames';
import type { Dialect } from '../domain/dialects';
import { draftMigration } from '../domain/migration/migrationDraft';
import { hasOpenTodo } from '../domain/migration/migrationScript';
import type { MigrationStep } from '../domain/migration/migrationStep';
import { readSchema } from '../domain/reading/schemaReader';
import type { Schema } from '../domain/schema/types';

/** Up takes the database to the new schema, Down takes it back. */
export type Direction = 'up' | 'down';

/** A migration as it was saved, to go on with it. */
export interface SavedMigration {
    upSql: string;
    downSql: string;
    renames: readonly Rename[];
}

export interface MigrationScriptState {
    /** The script to run: the draft, or what the user made of it. */
    sql: string;
    /** The steps of the draft, for what there is to say about them. */
    draftSteps: MigrationStep[];
    isEdited: boolean;
    /** The user edited an earlier draft, and the schema has changed since. */
    isOutdated: boolean;
    hasOpenTodo: boolean;
}

export interface MigrationDraftState {
    questions: RenameQuestion[];
    renames: Rename[];
    scripts: Record<Direction, MigrationScriptState>;
    answer(questionId: string, answer: RenameAnswer): void;
    /** Takes over what whoever wrote the new SQL says was renamed, so that it is not asked. */
    acceptRenames(renames: readonly Rename[]): void;
    edit(direction: Direction, sql: string): void;
    /** Gives up the user's version for the draft. */
    useDraft(direction: Direction): void;
    /** Keeps the user's version although there is a newer draft. */
    keepEdited(direction: Direction): void;
}

interface EditedScript {
    sql: string;
    /** The draft that was on screen when the user edited it, to tell when there is another. */
    basedOn: string;
}

interface UserInput {
    baselineSql: string;
    answers: RenameAnswers;
    known: readonly Rename[];
    edited: Partial<Record<Direction, EditedScript>>;
}

/**
 * Drafts the migration from the saved schema to the current one, again after every change. A script the user has edited is
 * theirs: a new draft never replaces it by itself. A saved script that is not what Shed would draft counts as edited.
 */
export function useMigrationDraft(dialect: Dialect, baselineSql: string, schema: Schema, saved?: SavedMigration): MigrationDraftState {
    const [input, setInput] = useState<UserInput>(() => (saved ? inputOf(saved, baselineSql, schema, dialect) : noInput(baselineSql)));
    // Answers and edits are about one migration, so they go when the next one starts.
    if (input.baselineSql !== baselineSql) setInput(noInput(baselineSql));

    const baseline = useMemo(() => readSchema(baselineSql, dialect), [baselineSql, dialect]);
    const draft = useMemo(() => draftMigration(baseline, schema, input.answers, dialect, input.known), [baseline, schema, input.answers, dialect, input.known]);
    const drafts = useMemo(() => ({ up: draft.up.sql, down: draft.down.sql }), [draft]);

    const setEdited = useCallback(
        (direction: Direction, edited: EditedScript | undefined) => setInput((previous) => ({ ...previous, edited: { ...previous.edited, [direction]: edited } })),
        []
    );

    const acceptRenames = useCallback((known: readonly Rename[]) => setInput((previous) => ({ ...previous, known: [...previous.known, ...known] })), []);

    const scriptOf = (direction: Direction): MigrationScriptState => {
        const edited = input.edited[direction];
        const sql = edited?.sql ?? drafts[direction];
        return {
            sql,
            draftSteps: draft[direction].steps,
            isEdited: edited !== undefined,
            isOutdated: edited !== undefined && edited.basedOn !== drafts[direction],
            hasOpenTodo: hasOpenTodo(sql),
        };
    };

    return {
        questions: draft.questions,
        renames: draft.renames,
        scripts: { up: scriptOf('up'), down: scriptOf('down') },
        answer: (questionId, answer) => setInput((previous) => ({ ...previous, answers: { ...previous.answers, [questionId]: answer } })),
        acceptRenames,
        edit: (direction, sql) => {
            if (sql === drafts[direction]) setEdited(direction, undefined);
            else setEdited(direction, { sql, basedOn: input.edited[direction]?.basedOn ?? drafts[direction] });
        },
        useDraft: (direction) => setEdited(direction, undefined),
        keepEdited: (direction) => setEdited(direction, { sql: scriptOf(direction).sql, basedOn: drafts[direction] }),
    };
}

const noInput = (baselineSql: string): UserInput => ({ baselineSql, answers: {}, known: [], edited: {} });

/** What the user must have said and written for this migration to be saved. */
function inputOf({ upSql, downSql, renames }: SavedMigration, baselineSql: string, schema: Schema, dialect: Dialect): UserInput {
    const baseline = readSchema(baselineSql, dialect);
    const answers = answersFor(renames, baseline, schema);
    // Who wrote the new SQL may have named a rename that Shed would not have asked about.
    const asked = draftMigration(baseline, schema, answers, dialect).renames;
    const known = renames.filter((rename) => !asked.some((other) => isSameRename(other, rename)));
    const { up, down } = draftMigration(baseline, schema, answers, dialect, known);
    const editedFrom = (draftSql: string, sql: string): EditedScript | undefined => (sql === draftSql ? undefined : { sql, basedOn: draftSql });
    return { baselineSql, answers, known, edited: { up: editedFrom(up.sql, upSql), down: editedFrom(down.sql, downSql) } };
}
