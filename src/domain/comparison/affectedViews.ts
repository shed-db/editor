import { nameWord } from '../reading/names';
import type { SchemaObject } from '../schema/types';
import { hasSameWords } from './sameWords';
import type { SchemaMatch, TableMatch } from './schemaMatch';

/**
 * The views that stay as they are but use a table whose columns change, or a view that is itself made again. A database
 * can refuse to change a column for as long as a view uses it. A view counts when it names the table: which of its columns
 * it uses cannot be told from the text for certain.
 */
export function findAffectedViews(match: SchemaMatch): SchemaObject[] {
    const old = new Map(match.before.objects.map((object) => [object.key, object]));
    const touched = new Set(match.tables.filter(hasChangedColumns).flatMap(({ before, after }) => [nameWord(before.name.name), nameWord(after.name.name)]));

    return match.after.objects.filter((object) => {
        const same = old.get(object.key);
        if (object.kind !== 'view' || !same) return false;
        const isUnchanged = hasSameWords(same.words, object.words);
        const isAffected = isUnchanged && object.words.some((word) => touched.has(word));
        // The views that use this one come after it in the script.
        if (isAffected || !isUnchanged) touched.add(nameWord(object.label));
        return isAffected;
    });
}

const hasChangedColumns = ({ columns, removedColumns }: TableMatch) =>
    removedColumns.length > 0 || columns.some(({ before, after }) => !hasSameWords(before.type, after.type));
