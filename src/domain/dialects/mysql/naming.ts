import type { NamingRules } from '../dialect';

/** Words MySQL does not take as a name without quotes, of those a person would name a table or column. */
const RESERVED = new Set(
    ('add all alter analyze and as asc before between both by call cascade case change character check collate column condition constraint continue convert create ' +
        'cross current_date current_time current_timestamp current_user cursor database databases default delayed delete desc describe distinct div drop dual each ' +
        'else elseif empty exists exit explain false fetch for force foreign from fulltext function generated get grant group grouping groups having if ignore in ' +
        'index infile inner inout insert interval into is iterate join key keys kill lag lead leading leave left like limit linear lines load lock loop match ' +
        'maxvalue mod natural not null of on optimize option optionally or order out outer over partition primary procedure purge range rank read reads recursive ' +
        'references regexp release rename repeat replace require resignal restrict return revoke right rlike row rows schema schemas select sensitive separator set ' +
        'show signal spatial sql ssl starting stored straight_join system table terminated then to trailing trigger true undo union unique unlock unsigned update ' +
        'usage use using values virtual when where while window with write xor zerofill').split(' ')
);

export const naming: NamingRules = {
    foldUnquoted: (name) => name,
    // Columns never differ by case alone, and tables that do are not portable between servers.
    keyOf: (name) => name.toLowerCase(),
    write: (name) => (/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name) && !RESERVED.has(name.toLowerCase()) ? name : `\`${name.replaceAll('`', '``')}\``),
};
