import type { Dialect, DialectId } from './dialect';
import { mssql } from './mssql';
import { mysql } from './mysql';
import { oracle } from './oracle';
import { postgresql } from './postgresql';
import { sqlite } from './sqlite';

/** The databases the editor knows. A new one is a folder like the others and a line here. */
const DIALECTS: Record<DialectId, Dialect> = { postgresql, mysql, sqlite, mssql, oracle };

export const getDialect = (id: DialectId): Dialect => DIALECTS[id];

export const listDialects = (): Dialect[] => Object.values(DIALECTS);

export type { Dialect, DialectId } from './dialect';
