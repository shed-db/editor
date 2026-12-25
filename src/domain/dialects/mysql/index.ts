import type { Dialect } from '../dialect';
import { grammar } from './grammar';
import { lexicalRules } from './lexicalRules';
import { migrationWriter } from './migrationWriter';
import { naming } from './naming';

export const mysql: Dialect = {
    id: 'mysql',
    label: 'MySQL',
    lexicalRules,
    naming,
    grammar,
    migrationWriter,
    newIdColumn: 'id bigint AUTO_INCREMENT PRIMARY KEY',
};
