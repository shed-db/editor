import type { SqlWords } from '../schema/types';

/**
 * One form for an expression, whoever wrote it. A database does not keep what was typed: `price >= 0` comes back as
 * `(price >= (0)::numeric)`, `[price]>=(0)` or `` (`price` >= 0) ``. What only some databases do is taken out by their catalog first.
 */
export function expressionForm(words: SqlWords): SqlWords {
    return flatten(simplify(groupWords(expandBetween(joinOperators(words)))));
}

/** The tokenizer cuts operators into single characters. */
const OPERATORS = ['!~~*', '!~~', '~~*', '<=>', '->>', '#>>', '!~*', '~~', '<=', '>=', '<>', '!=', '||', '::', '->', '#>', '@>', '<@', '&&', '!~', '~*'];

const OPERATOR_ALIASES: Record<string, string[]> = { '!=': ['<>'], '~~': ['like'], '!~~': ['not', 'like'], '~~*': ['ilike'], '!~~*': ['not', 'ilike'] };

const CLOCKS = new Set(['now', 'current_timestamp']);

export function joinOperators(words: SqlWords): string[] {
    const joined: string[] = [];
    for (let at = 0; at < words.length; ) {
        if (CLOCKS.has(words[at]) && words[at + 1] === '(' && words[at + 2] === ')') {
            joined.push('current_timestamp');
            at += 3;
            continue;
        }
        const operator = OPERATORS.find((candidate) => [...candidate].every((character, index) => words[at + index] === character));
        joined.push(...(operator ? (OPERATOR_ALIASES[operator] ?? [operator]) : [words[at]]));
        at += operator?.length ?? 1;
    }
    return joined;
}

/** How tightly an operator holds what is next to it. A word that is none holds nothing, and ends the expression beside it. */
const STRENGTH: Record<string, number> = {
    or: 1,
    and: 2,
    not: 3,
    ...Object.fromEntries(['=', '<', '>', '<=', '>=', '<>', '<=>', 'is', 'in', 'like', 'ilike', 'between', '~', '!~', '~*', '!~*', '@>', '<@', '&&'].map((word) => [word, 4])),
    ...Object.fromEntries(['||', '->', '->>', '#>', '#>>', '&', '|', '#'].map((word) => [word, 5])),
    '+': 6,
    '-': 6,
    '*': 7,
    '/': 7,
    '%': 7,
    '^': 8,
    '::': 9,
    '.': 9,
};

/** Words between expressions. A parenthesis after one is a group, and not the arguments of a function with that name. */
const SEPARATORS = new Set([',', 'case', 'when', 'then', 'else', 'end', 'select', 'distinct', 'from', 'where', 'on', 'having', 'by', 'join', 'as', 'using', 'default', 'return', 'check', 'union', 'all', 'limit']);

const TIGHTEST = 10;

/** Two of these in a row mean the same in any grouping. */
const IS_ASSOCIATIVE = new Set([1, 2]);

type Node = string | Node[];

/** Puts every pair of parentheses into a list of its own. One that is never closed runs to the end. */
function groupWords(words: SqlWords): Node[] {
    const root: Node[] = [];
    const open = [root];
    for (const word of words) {
        if (word === '(') {
            const group: Node[] = [];
            open.at(-1)!.push(group);
            open.push(group);
        } else if (word === ')' && open.length > 1) open.pop();
        else open.at(-1)!.push(word);
    }
    return root;
}

/** Takes out the parentheses that change nothing. */
function simplify(nodes: Node[]): Node[] {
    const simple: Node[] = [];
    nodes.forEach((node, index) => {
        if (typeof node === 'string') {
            simple.push(node);
            return;
        }
        const inner = simplify(node);
        const before = nodes[index - 1];
        if (isCalled(before) || !holdsWithout(inner, before, nodes[index + 1])) simple.push(inner);
        else simple.push(...inner);
    });
    return simple;
}

const isCalled = (before: Node | undefined): boolean =>
    before !== undefined && (typeof before !== 'string' || before === 'in' || !(before in STRENGTH || SEPARATORS.has(before) || /^\W$/.test(before)));

function holdsWithout(inner: Node[], before: Node | undefined, after: Node | undefined): boolean {
    if (inner.length === 0 || inner.includes(',')) return false;
    const strengthOf = (node: Node | undefined) => (typeof node === 'string' ? (STRENGTH[node] ?? 0) : 0);
    const own = Math.min(TIGHTEST, ...inner.map((node) => strengthOf(node) || TIGHTEST));
    const [left, right] = [strengthOf(before), strengthOf(after)];
    return (own > left || (own === left && IS_ASSOCIATIVE.has(own))) && own >= right;
}

const flatten = (nodes: Node[]): string[] => nodes.flatMap((node) => (typeof node === 'string' ? plainNumber(node) : ['(', ...flatten(node), ')']));

/** `'-1'` and `0.00` are the numbers -1 and 0 to a database that keeps its defaults as text. */
function plainNumber(word: string): string[] {
    const [, sign, digits] = /^'?([+-]?)(\d+(?:\.\d+)?)'?$/.exec(word) ?? [];
    if (digits === undefined || digits.length > 15) return [word];
    return [...(sign === '-' ? ['-'] : []), String(Number(digits))];
}

/** `x BETWEEN 1 AND 5` as the two comparisons it stands for. */
function expandBetween(words: string[]): string[] {
    const at = words.indexOf('between');
    if (at < 1 || words[at - 1] === 'not') return words;
    const start = startOfOperand(words, at);
    const and = indexAtDepth(words, at + 1, (word) => word === 'and');
    const end = indexAtDepth(words, and + 1, (word) => word === 'and' || word === 'or' || word === ')' || SEPARATORS.has(word));
    if (and === words.length) return words;
    const operand = words.slice(start, at);
    const [low, high] = [words.slice(at + 1, and), words.slice(and + 1, end)];
    return expandBetween([...words.slice(0, start), '(', ...operand, '>=', ...low, 'and', ...operand, '<=', ...high, ')', ...words.slice(end)]);
}

/** Where the operand starts that ends before `end`: a name, or a group with the function it is given to. */
function startOfOperand(words: readonly string[], end: number): number {
    let start = end - 1;
    if (words[start] === ')') {
        for (let depth = 1; depth > 0 && start > 0; ) {
            start--;
            if (words[start] === ')') depth++;
            if (words[start] === '(') depth--;
        }
        if (start > 0 && isCalled(words[start - 1])) start--;
    }
    while (start > 1 && words[start - 1] === '.') start -= 2;
    return start;
}

/** The first word from `start` on that fits and is not inside parentheses. The length when there is none. */
export function indexAtDepth(words: readonly string[], start: number, fits: (word: string) => boolean): number {
    let depth = 0;
    for (let at = start; at < words.length; at++) {
        if (depth === 0 && fits(words[at])) return at;
        if (words[at] === '(') depth++;
        if (words[at] === ')') depth--;
        if (depth < 0) return at;
    }
    return words.length;
}

/** `x IN ('a', 'b')` with its values in one order, since some databases turn them around. */
export function sortLists(words: SqlWords): string[] {
    const sorted = [...words];
    for (let at = 0; at < sorted.length; at++) {
        if (sorted[at] !== 'in' || sorted[at + 1] !== '(') continue;
        const end = indexAtDepth(sorted, at + 2, () => false);
        const values = sorted.slice(at + 2, end);
        if (values.some((value, index) => (value === ',') !== (index % 2 === 1))) continue;
        const ordered = values.filter((value) => value !== ',').sort().flatMap((value, index) => (index === 0 ? [value] : [',', value]));
        sorted.splice(at + 2, values.length, ...ordered);
    }
    return sorted;
}
