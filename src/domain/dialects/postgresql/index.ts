import type { Dialect } from '../dialect';
import { grammar } from './grammar';
import { lexicalRules } from './lexicalRules';
import { migrationWriter } from './migrationWriter';
import { naming } from './naming';

export const postgresql: Dialect = {
    id: 'postgresql',
    label: 'PostgreSQL',
    lexicalRules,
    naming,
    grammar,
    migrationWriter,
    newIdColumn: 'id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY',
};
