import type { Dialect } from '../dialect';
import { catalog } from './catalog';
import { grammar } from './grammar';
import { lexicalRules } from './lexicalRules';
import { migrationWriter } from './migrationWriter';
import { naming } from './naming';
import { vocabulary } from './vocabulary';

export const postgresql: Dialect = {
    id: 'postgresql',
    label: 'PostgreSQL',
    lexicalRules,
    naming,
    endStatement: (sql) => `${sql};`,
    grammar,
    migrationWriter,
    needsRebuild: () => false,
    newIdColumn: 'id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY',
    vocabulary,
    catalog,
};
