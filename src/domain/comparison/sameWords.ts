import type { SqlWords } from '../schema/types';

/** True when two pieces of SQL say the same, however they are written. */
export const hasSameWords = (a: SqlWords | undefined, b: SqlWords | undefined): boolean =>
    a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((word, index) => word === b[index]));
