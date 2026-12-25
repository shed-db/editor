import type { Dialect, DialectId } from './dialect';
import { mysql } from './mysql';
import { postgresql } from './postgresql';

/** The databases the editor knows. A new one is a folder like the others and a line here. */
const DIALECTS: Record<DialectId, Dialect> = { postgresql, mysql };

export const getDialect = (id: DialectId): Dialect => DIALECTS[id];

export const listDialects = (): Dialect[] => Object.values(DIALECTS);

export type { Dialect, DialectId } from './dialect';
