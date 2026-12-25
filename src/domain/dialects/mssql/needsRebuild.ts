import type { SchemaChange } from '../../comparison/changes';
import { hasSameWords } from '../../comparison/sameWords';
import type { Column } from '../../schema/types';

export const identityOf = (column: Column) => column.attributes.find(([word]) => word === 'identity');

/** Whether a column counts, and how it is worked out, is fixed once it is made. */
export const needsRebuild = (change: SchemaChange): boolean =>
    change.kind === 'columnChanged' && (!hasSameWords(identityOf(change.from), identityOf(change.to)) || !hasSameWords(change.from.generated, change.to.generated));
