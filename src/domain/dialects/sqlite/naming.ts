import type { NamingRules } from '../dialect';

/** Words SQLite does not take as a name without quotes. */
const RESERVED = new Set(
    ('add all alter and as autoincrement between case check collate commit constraint create default deferrable delete distinct drop else escape except exists ' +
        'foreign from group having if in index insert intersect into is isnull join limit not nothing notnull null on or order primary references returning ' +
        'select set table then to transaction union unique update using values when where').split(' ')
);

export const naming: NamingRules = {
    defaultSchema: 'main',
    foldUnquoted: (name) => name,
    keyOf: (name) => name.toLowerCase(),
    write: (name) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !RESERVED.has(name.toLowerCase()) ? name : `"${name.replaceAll('"', '""')}"`),
};
