import type { TextRange } from '../schema/types';
import type { Token } from './tokenizer';

/** Walks over the tokens of a statement. Asking for something that is not there gives undefined or false and moves nothing. */
export class TokenCursor {
    private position = 0;

    constructor(readonly tokens: readonly Token[]) {}

    get isAtEnd(): boolean {
        return this.position >= this.tokens.length;
    }

    peek(offset = 0): Token | undefined {
        return this.tokens[this.position + offset];
    }

    next(): Token | undefined {
        return this.tokens[this.position++];
    }

    isWord(...words: string[]): boolean {
        const token = this.peek();
        return token?.kind === 'word' && words.includes(token.value);
    }

    isSymbol(symbol: string): boolean {
        const token = this.peek();
        return token?.kind === 'symbol' && token.value === symbol;
    }

    /** Takes these words when all of them come next, in this order. */
    takeWords(...words: string[]): boolean {
        const areNext = words.every((word, offset) => {
            const token = this.peek(offset);
            return token?.kind === 'word' && token.value === word;
        });
        if (areNext) this.position += words.length;
        return areNext;
    }

    /** Takes the next word when it is one of these, and says which. */
    takeAnyWord(...words: string[]): string | undefined {
        return this.isWord(...words) ? this.next()!.value : undefined;
    }

    takeSymbol(symbol: string): boolean {
        if (!this.isSymbol(symbol)) return false;
        this.position++;
        return true;
    }

    /** Takes tokens until one outside parentheses matches, or to the end. */
    takeUntil(isEnd: (token: Token) => boolean): Token[] {
        const taken: Token[] = [];
        let depth = 0;
        for (let token = this.peek(); token; token = this.peek()) {
            if (depth === 0 && isEnd(token)) break;
            if (token.kind === 'symbol' && token.value === '(') depth++;
            if (token.kind === 'symbol' && token.value === ')') depth = Math.max(0, depth - 1);
            taken.push(token);
            this.position++;
        }
        return taken;
    }

    /** Takes `( ... )` and gives what is between. An unclosed one runs to the end, and `isClosed` says so. */
    takeParentheses(): { inner: Token[]; range: TextRange; isClosed: boolean } | undefined {
        const open = this.peek();
        if (!open || !this.takeSymbol('(')) return undefined;
        const inner = this.takeUntil((token) => token.kind === 'symbol' && token.value === ')');
        const close = this.peek();
        const isClosed = this.takeSymbol(')');
        return { inner, isClosed, range: { start: open.end, end: isClosed ? close!.start : (inner.at(-1)?.end ?? open.end) } };
    }

    takeRest(): Token[] {
        const rest = this.tokens.slice(this.position);
        this.position = this.tokens.length;
        return rest;
    }
}

/** Cuts tokens at the commas that are not inside parentheses. Empty pieces are left out. */
export function splitAtCommas(tokens: readonly Token[]): Token[][] {
    const cursor = new TokenCursor(tokens);
    const pieces: Token[][] = [];
    while (!cursor.isAtEnd) {
        const piece = cursor.takeUntil((token) => token.kind === 'symbol' && token.value === ',');
        if (piece.length > 0) pieces.push(piece);
        cursor.takeSymbol(',');
    }
    return pieces;
}

export const rangeOf = (tokens: readonly Token[]): TextRange => ({ start: tokens[0]?.start ?? 0, end: tokens.at(-1)?.end ?? 0 });
