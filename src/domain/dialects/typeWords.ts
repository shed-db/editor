import type { SqlWords } from '../schema/types';

/** A type cut into its name, its size, and what makes it an array: `timestamp(3) with time zone` is named `timestamp with time zone`. */
export function splitType(type: SqlWords): { name: SqlWords; size: SqlWords; suffix: SqlWords } {
    const arrayStart = type.indexOf('[');
    const base = arrayStart === -1 ? type : type.slice(0, arrayStart);
    const suffix = arrayStart === -1 ? [] : type.slice(arrayStart);
    const open = base.indexOf('(');
    if (open === -1) return { name: base, size: [], suffix };
    const close = base.lastIndexOf(')');
    const end = close === -1 ? base.length : close + 1;
    return { name: [...base.slice(0, open), ...base.slice(end)], size: base.slice(open, end), suffix };
}
