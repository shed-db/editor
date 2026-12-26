import { MSSQL, MySQL, PLSQL, PostgreSQL, SQLDialect, SQLite } from '@codemirror/lang-sql';
import { tagHighlighter, tags } from '@lezer/highlight';
import type { DialectId } from '../../domain/dialects';

/** Words that mean something somewhere in SQL, but in a schema are nearly always the name of a column. */
const MOSTLY_NAMES = new Set(
    (
        'action body catalog class content cost count data day duration event file hour id instance label length level link location member message ' +
        'method minute mode module month name names number owner parameter password path period position program quote rank result role second section ' +
        'session size source state statistics style subject system token user version year zone'
    ).split(' ')
);

const withoutNames = ({ spec }: SQLDialect): SQLDialect =>
    SQLDialect.define({ ...spec, keywords: spec.keywords?.split(' ').filter((word) => !MOSTLY_NAMES.has(word)).join(' ') });

export const SQL_LANGUAGES: Record<DialectId, SQLDialect> = {
    postgresql: withoutNames(PostgreSQL),
    mysql: withoutNames(MySQL),
    sqlite: withoutNames(SQLite),
    mssql: withoutNames(MSSQL),
    oracle: withoutNames(PLSQL),
};

/** The class each kind of word gets. The colors of the classes are in `editor.css`. */
export const sqlHighlighter = tagHighlighter([
    { tag: [tags.keyword, tags.null], class: 'sql-keyword' },
    { tag: [tags.typeName, tags.standard(tags.name)], class: 'sql-type' },
    { tag: [tags.string, tags.special(tags.string)], class: 'sql-string' },
    { tag: [tags.number, tags.bool], class: 'sql-number' },
    { tag: tags.comment, class: 'sql-comment' },
]);
