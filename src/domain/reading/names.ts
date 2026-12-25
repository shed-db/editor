import type { NamingRules } from '../dialects/dialect';
import type { Identifier, QualifiedName, SqlWords } from '../schema/types';
import type { TokenCursor } from './tokenCursor';
import type { Token } from './tokenizer';

/** Reading names, and bringing SQL to the words it is compared by. */

const SIMPLE_NAME = /^[a-z_][a-z0-9_$]*$/;

/** A name as it appears among `SqlWords`. */
export const nameWord = (key: string): string => (SIMPLE_NAME.test(key) ? key : `"${key}"`);

export const isName = (token: Token | undefined): token is Token => token?.kind === 'word' || token?.kind === 'quotedName';

export function toIdentifier(token: Token, naming: NamingRules): Identifier {
    const name = token.kind === 'quotedName' ? token.value : naming.foldUnquoted(token.text);
    return { name, key: naming.keyOf(name), sql: token.text };
}

export function takeIdentifier(cursor: TokenCursor, naming: NamingRules): Identifier | undefined {
    return isName(cursor.peek()) ? toIdentifier(cursor.next()!, naming) : undefined;
}

/** Takes `name` or `schema.name`. */
export function takeQualifiedName(cursor: TokenCursor, naming: NamingRules): QualifiedName | undefined {
    const parts: Identifier[] = [];
    for (let part = takeIdentifier(cursor, naming); part; part = cursor.takeSymbol('.') ? takeIdentifier(cursor, naming) : undefined) parts.push(part);
    const last = parts.at(-1);
    if (!last) return undefined;

    const schema = parts.at(-2);
    const isDefaultSchema = !schema || schema.key === naming.defaultSchema;
    return {
        name: last.name,
        key: isDefaultSchema ? last.key : `${schema.key}.${last.key}`,
        sql: parts.map((part) => part.sql).join('.'),
        schemaName: isDefaultSchema ? undefined : schema.name,
    };
}

export function toSqlWords(tokens: readonly Token[], naming: NamingRules): SqlWords {
    return tokens.map((token) => {
        if (token.kind === 'word') return token.text.toLowerCase();
        return token.kind === 'quotedName' ? nameWord(naming.keyOf(token.value)) : token.text;
    });
}
