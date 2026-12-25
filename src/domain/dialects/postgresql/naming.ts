import type { NamingRules } from '../dialect';

/** Words PostgreSQL does not take as a name without quotes, of those a person would name a table or column. */
const RESERVED = new Set(
    ('all analyse analyze and any array as asc authorization between binary both case cast check collate column concurrently constraint create cross current_date ' +
        'current_role current_time current_timestamp current_user default deferrable desc distinct do else end except false fetch for foreign freeze from full grant ' +
        'group having ilike in initially inner intersect into is isnull join lateral leading left like limit localtime localtimestamp natural not notnull null offset ' +
        'on only or order outer overlaps placing primary references returning right select session_user similar some symmetric table then to trailing true union ' +
        'unique user using variadic verbose when where window with').split(' ')
);

export const naming: NamingRules = {
    defaultSchema: 'public',
    foldUnquoted: (name) => name.toLowerCase(),
    keyOf: (name) => name,
    write: (name) => (/^[a-z_][a-z0-9_$]*$/.test(name) && !RESERVED.has(name) ? name : `"${name.replaceAll('"', '""')}"`),
};
