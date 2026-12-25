import type { DatabaseCatalog } from '../dialects/dialect';
import type { SchemaObject, SqlWords } from '../schema/types';
import { expressionForm, joinOperators, sortLists } from './expressionForm';

/** Says how an object is made and not what it is. */
const HOW_IT_IS_MADE: SqlWords[] = [['or', 'replace'], ['or', 'alter'], ['if', 'not', 'exists']];

/** Changes nothing about a query: it is so anyway. */
const SAID_ANYWAY = new Set(['asc', 'inner', 'outer']);

/** The parts of these can be written in any order. */
const HAS_NO_ORDER = new Set(['function', 'procedure', 'sequence']);

const WORD_ALIASES: Record<string, string> = { int: 'integer', int4: 'integer', int8: 'bigint', int2: 'smallint', bool: 'boolean', varchar: 'character varying', decimal: 'numeric', timestamptz: 'timestamp with time zone' };

/** An object in the form it is compared in when nothing is known about how the database wrote it down. */
export function plainObject(object: SchemaObject, catalog: DatabaseCatalog): SchemaObject {
    const words = catalog.plainExpression(joinOperators(HOW_IT_IS_MADE.reduce<SqlWords>(without, object.words)));
    const plain = sortLists(expressionForm(withoutQualifiers(words).filter((word) => !SAID_ANYWAY.has(word)).map(textInDollars)));
    const renamed = withoutSameAlias(plain).map((word) => WORD_ALIASES[word] ?? word);
    return { ...object, key: plainKey(object), words: HAS_NO_ORDER.has(object.kind) ? renamed.toSorted() : renamed };
}

/** The key holds the types of the parameters of a function, which have more than one name. */
const plainKey = ({ key }: SchemaObject): string => key.split(' ').map((word) => WORD_ALIASES[word] ?? word).join(' ');

function without(words: SqlWords, phrase: SqlWords): SqlWords {
    const at = words.findIndex((_, index) => phrase.every((word, offset) => words[index + offset] === word));
    return at === -1 ? words : words.toSpliced(at, phrase.length);
}

/** `users.email` as `email`. */
const withoutQualifiers = (words: SqlWords): SqlWords => words.filter((word, index) => word !== '.' && words[index + 1] !== '.');

/** `email AS email` as `email`. */
const withoutSameAlias = (words: SqlWords): string[] =>
    words.filter((word, index) => !(word === 'as' && words[index - 1] === words[index + 1]) && !(words[index - 1] === 'as' && words[index - 2] === word));

/** `$body$ ... $body$` and `$$ ... $$` as the text they hold. */
const textInDollars = (word: string): string => {
    const tag = /^\$\w*\$/.exec(word)?.[0];
    return tag ? `'${word.slice(tag.length, -tag.length).trim()}'` : word;
};
