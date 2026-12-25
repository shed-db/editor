import type { Dialect } from '../dialect';
import { catalog } from './catalog';
import { grammar } from './grammar';
import { lexicalRules } from './lexicalRules';
import { migrationWriter } from './migrationWriter';
import { naming } from './naming';
import { vocabulary } from './vocabulary';

export const mysql: Dialect = {
    id: 'mysql',
    label: 'MySQL',
    lexicalRules,
    naming,
    endStatement: (sql) => `${sql};`,
    grammar,
    migrationWriter,
    needsRebuild: () => false,
    newIdColumn: 'id bigint AUTO_INCREMENT PRIMARY KEY',
    vocabulary,
    catalog,
};
