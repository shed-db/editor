import type { ObjectDropper } from '../dialects/dialect';
import type { SchemaObject } from '../schema/types';
import { step, todoStep, type MigrationPhase, type MigrationStep } from './migrationStep';
import type { MigrationWriter } from './migrationWriter';

/** Tables are built on these, so they come first and go last. */
const NEEDED_BY_TABLES = new Set(['type', 'domain', 'extension', 'schema', 'sequence', 'collation']);

/** These hold no data, so a changed one can be dropped and made again. */
const SAFE_TO_MAKE_AGAIN = new Set(['view', 'materialized view', 'function', 'procedure', 'package', 'package body', 'type body', 'synonym', 'aggregate', 'trigger', 'event trigger', 'policy', 'event']);

const createPhase = (object: SchemaObject) =>
    NEEDED_BY_TABLES.has(object.kind) || (object.kind === 'function' && object.isBeforeTables) ? 'createTypes' : 'createDependents';

export const createObject = (object: SchemaObject, endObject = (sql: string) => `${sql};`): MigrationStep => ({ ...step(createPhase(object), endObject(object.sql)), position: object.range.start });

/** Steps for views, types, functions and whatever else is not a table. */
export function createObjectSteps(dropObject: ObjectDropper, endObject: (sql: string) => string): Pick<MigrationWriter, 'objectAdded' | 'objectRemoved' | 'objectChanged'> {
    const drop = (phase: MigrationPhase, object: SchemaObject): MigrationStep => ({ ...step(phase, dropObject(object)), position: object.range.start });
    return {
        objectAdded: ({ object }) => [createObject(object, endObject)],

        objectRemoved: ({ object }) => {
            if (SAFE_TO_MAKE_AGAIN.has(object.kind)) return [drop('dropDependents', object)];
            if (NEEDED_BY_TABLES.has(object.kind)) return [drop('dropTypes', object)];
            if (object.kind === 'comment') return [step('dropDependents', `COMMENT ON ${object.nameSql} IS NULL;`)];
            return [todoStep('dropDependents', `Write what undoes this statement, which is no longer in the schema:\n${object.sql}`)];
        },

        objectChanged: ({ from, to }) => {
            if (to.isReplaceable) return [createObject(to, endObject)];
            if (SAFE_TO_MAKE_AGAIN.has(to.kind)) return [drop('dropDependents', from), createObject(to, endObject)];
            return [todoStep(createPhase(to), `Shed cannot change the ${to.kind} ${to.nameSql} for you.\nBefore: ${from.sql}\nNow: ${to.sql}`)];
        },
    };
}
