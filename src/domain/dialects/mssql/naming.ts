import type { NamingRules } from '../dialect';

/** Words SQL Server does not take as a name without quotes, of those a person would name a table or column. */
const RESERVED = new Set(
    ('add all alter and any as asc authorization backup begin between break browse bulk by cascade case check checkpoint close clustered coalesce collate column ' +
        'commit compute constraint contains continue convert create cross current current_date current_time current_timestamp current_user cursor database ' +
        'deallocate declare default delete deny desc disk distinct distributed double drop dump else end errlvl escape except exec execute exists exit external ' +
        'fetch file fillfactor for foreign freetext from full function goto grant group having holdlock identity if in index inner insert intersect into is join ' +
        'key kill left like lineno load merge national nocheck nonclustered not null nullif of off offsets on open option or order outer over percent pivot plan ' +
        'precision primary print proc procedure public raiserror read references replication restore restrict return revert revoke right rollback rowcount ' +
        'rowguidcol rule save schema select session_user set setuser shutdown some statistics system_user table tablesample then to top tran transaction ' +
        'trigger truncate union unique unpivot update use user values varying view waitfor when where while with within').split(' ')
);

export const naming: NamingRules = {
    defaultSchema: 'dbo',
    foldUnquoted: (name) => name,
    // Almost every SQL Server database compares names without case.
    keyOf: (name) => name.toLowerCase(),
    write: (name) => (/^[A-Za-z_][A-Za-z0-9_@$#]*$/.test(name) && !RESERVED.has(name.toLowerCase()) ? name : `[${name.replaceAll(']', ']]')}]`),
};
