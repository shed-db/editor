import type { NamingRules } from '../dialect';

/** Words Oracle does not take as a name without quotes. */
const RESERVED = new Set(
    ('access add all alter and any as asc audit between by char check cluster column column_value comment compress connect create current date decimal default ' +
        'delete desc distinct drop else exclusive exists file float for from grant group having identified immediate in increment index initial insert integer ' +
        'intersect into is level like lock long maxextents minus mlslabel mode modify nested_table_id noaudit nocompress not nowait null number of offline on ' +
        'online option or order pctfree prior public raw rename resource revoke row rowid rownum rows select session set share size smallint start successful ' +
        'synonym sysdate table then to trigger uid union unique update user validate values varchar varchar2 view whenever where with').split(' ')
);

export const naming: NamingRules = {
    foldUnquoted: (name) => name.toUpperCase(),
    // Two names that differ by case alone can live side by side when both are quoted. Nobody does that on purpose.
    keyOf: (name) => name.toLowerCase(),
    write: (name) => (/^[A-Z][A-Z0-9_$#]*$/.test(name) && !RESERVED.has(name.toLowerCase()) ? name.toLowerCase() : `"${name}"`),
};
