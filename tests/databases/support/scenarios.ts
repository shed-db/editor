import { describe, expect, it } from 'vitest';
import type { RenameAnswers } from '../../../src/domain/comparison/renames';
import { planDatabaseUpdate } from '../../../src/domain/database/databaseUpdate';
import { schemasIn } from '../../../src/domain/database/schemaAlignment';
import { followDatabase, type FollowedScript } from '../../../src/domain/database/scriptFollowing';
import { getDialect, type DialectId } from '../../../src/domain/dialects';
import { draftMigration } from '../../../src/domain/migration/migrationDraft';
import { hasOpenTodo } from '../../../src/domain/migration/migrationScript';
import { readSchema } from '../../../src/domain/reading/schemaReader';
import { listOffers } from '../../support/offers';

/** A change to a schema. Every one is run on a real database: up from `before`, and back down again. */
export interface Scenario {
    name: string;
    before: string;
    after: string;
    answers?: RenameAnswers;
    /** Rows that are there when the migration runs, and that have to be there after it, as this query shows them. */
    rows?: { insert: string; select: string; after: unknown };
    /** Set when the way back has a part only the user can write. */
    isDownOpen?: boolean;
}

export interface TestDatabase {
    /** Makes the database empty. */
    reset(): Promise<void>;
    run(sql: string): Promise<void>;
    /** Gives the rows as objects. */
    query(sql: string): Promise<unknown[]>;
    /** Gives the rows as lists of values. */
    queryValues(sql: string): Promise<unknown[][]>;
}

/**
 * Checks each scenario against the database itself: after the drafted script, the database has to be the same as one that was
 * made with the new schema from the start. `snapshot` is the query that says what there is.
 */
export function testScenarios(dialectId: DialectId, scenarios: readonly Scenario[], snapshot: string, getDatabase: () => TestDatabase): void {
    const dialect = getDialect(dialectId);

    async function snapshotOf(sql: string): Promise<unknown[]> {
        const database = getDatabase();
        await database.reset();
        await database.run(sql);
        const rows = await database.query(snapshot);
        await database.reset();
        return rows;
    }

    it.each(scenarios)('$name', async ({ before, after, answers = {}, rows, isDownOpen = false }) => {
        const database = getDatabase();
        const [expectedBefore, expectedAfter] = [await snapshotOf(before), await snapshotOf(after)];
        expect(expectedAfter).not.toEqual(expectedBefore);
        const { up, down, questions } = draftMigration(readSchema(before, dialect), readSchema(after, dialect), answers, dialect);
        expect(questions.filter((question) => !question.answer)).toEqual([]);
        expect([hasOpenTodo(up.sql), hasOpenTodo(down.sql)]).toEqual([false, isDownOpen]);

        await database.run(before);
        if (rows) await database.run(rows.insert);
        await database.run(up.sql);
        expect(await database.query(snapshot)).toEqual(expectedAfter);
        if (rows) expect(await database.query(rows.select)).toEqual(rows.after);
        if (isDownOpen) return;
        await database.run(down.sql);
        expect(await database.query(snapshot)).toEqual(expectedBefore);
    });

    describe('with a real database', () => {
        const catalog = dialect.catalog!;

        /** Makes the database what the script says, and gives its schema as it is read back. */
        async function readBack(sql: string) {
            const database = getDatabase();
            await database.reset();
            await database.run(sql);
            return readSchema(await catalog.readScript(database.queryValues, schemasIn(readSchema(sql, dialect))), dialect);
        }

        const written = [...new Set(scenarios.flatMap(({ before, after }) => [before, after]))].filter((sql) => sql !== '');

        it.each(written)('reads back %s', async (sql) => {
            const database = getDatabase();
            await database.run(sql);
            const expected = await database.query(snapshot);
            const schema = readSchema(sql, dialect);
            const printed = await catalog.readScript(database.queryValues, schemasIn(schema));

            const { summary, questions, notCompared } = planDatabaseUpdate(readSchema(printed, dialect), schema, dialect, catalog);
            expect({ summary, questions, notCompared, printed }).toEqual({ summary: [], questions: [], notCompared: [], printed });

            await database.reset();
            await database.run(printed);
            expect(await database.query(snapshot)).toEqual(expected);
        });

        it.each(scenarios)('updates it: $name', async ({ before, after, answers, rows }) => {
            const database = getDatabase();
            const expected = await snapshotOf(after);
            const current = await readBack(before);
            if (rows) await database.run(rows.insert);

            const plan = (dropped?: ReadonlySet<string>) => planDatabaseUpdate(current, readSchema(after, dialect), dialect, catalog, { answers, dropped });
            const { script, questions, rowChecks } = plan(new Set(plan().onlyInDatabase.map(({ id }) => id)));
            expect([questions.filter((question) => !question.answer), hasOpenTodo(script.sql)]).toEqual([[], false]);
            for (const { sql, ifFound, describe } of rowChecks) {
                const [[found]] = await database.queryValues(sql);
                expect(ifFound === 'blocks' && Number(found) > 0 ? describe(Number(found)) : '').toBe('');
            }
            await database.run(script.sql);
            expect(await database.query(snapshot)).toEqual(expected);
            if (rows) expect(await database.query(rows.select)).toEqual(rows.after);
        });

        const directions = scenarios.flatMap(({ name, before, after, answers }) => [
            { name, script: before, target: after, answers: answers ?? {} },
            { name: `${name}, the other way`, script: after, target: before, answers: {} },
        ]);

        it.each(directions)('makes a script follow it: $name', async ({ script, target, answers }) => {
            const expected = await snapshotOf(target);
            const database = await readBack(target);
            const follow = (known: RenameAnswers): FollowedScript => {
                const followed = followDatabase(script, database, dialect, catalog, { answers: known });
                const open = followed.questions.find((question) => !question.answer);
                return open ? follow({ ...known, [open.id]: 'renamed' }) : followed;
            };
            const { sql, remaining } = follow(answers);
            expect({ remaining, sql }).toEqual({ remaining: [], sql });
            expect(await snapshotOf(sql)).toEqual(expected);
        });
    });
}

/** Checks that the database takes everything the editor offers while the user types. */
export function testOffers(dialectId: DialectId, getDatabase: () => TestDatabase): void {
    it.each(listOffers(getDialect(dialectId)))('takes what the editor offers: $name', ({ script }) => getDatabase().run(script));
}
