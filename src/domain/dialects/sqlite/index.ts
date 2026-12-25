import type { Dialect } from '../dialect';
import { catalog } from './catalog';
import { grammar } from './grammar';
import { lexicalRules } from './lexicalRules';
import { migrationWriter } from './migrationWriter';
import { naming } from './naming';
import { needsRebuild } from './needsRebuild';
import { vocabulary } from './vocabulary';

export const sqlite: Dialect = {
    id: 'sqlite',
    label: 'SQLite',
    lexicalRules,
    naming,
    endStatement: (sql) => `${sql};`,
    grammar,
    migrationWriter,
    needsRebuild,
    newIdColumn: 'id INTEGER PRIMARY KEY AUTOINCREMENT',
    vocabulary,
    catalog,
};
