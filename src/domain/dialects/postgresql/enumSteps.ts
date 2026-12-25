import { step, type MigrationStep } from '../../migration/migrationStep';
import type { SchemaObject } from '../../schema/types';

/** The labels of `CREATE TYPE x AS ENUM ('a', 'b')`, or undefined for another kind of type. */
function enumLabels(object: SchemaObject): string[] | undefined {
    const start = object.words.indexOf('enum');
    return start === -1 ? undefined : object.words.slice(start + 1).filter((word) => word.startsWith("'"));
}

/**
 * The steps that add labels to an enum. Undefined when that is not all that changed: PostgreSQL cannot remove or move a
 * label, so the user has to decide what happens to the rows that have it.
 */
export function addEnumLabels(from: SchemaObject, to: SchemaObject): MigrationStep[] | undefined {
    const before = enumLabels(from);
    const after = enumLabels(to);
    if (!before || !after) return undefined;
    const isKept = (label: string) => before.includes(label);
    if (after.filter(isKept).join() !== before.join()) return undefined;

    return after.flatMap((label, index) => {
        if (isKept(label)) return [];
        const place = index > 0 ? ` AFTER ${after[index - 1]}` : before.length > 0 ? ` BEFORE ${before[0]}` : '';
        return [
            step('createTypes', `ALTER TYPE ${to.nameSql} ADD VALUE ${label}${place};`, {
                level: 'check',
                message: 'The new value can be used only after this statement is committed.',
            }),
        ];
    });
}
