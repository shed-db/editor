import type { LexicalRules } from '../dialect';

export const lexicalRules: LexicalRules = {
    nameQuote: '"',
    stringQuotes: ["'"],
    hasHashComments: false,
    dashCommentNeedsSpace: false,
    hasNestedBlockComments: true,
    hasDollarQuotes: true,
    backslashEscapes: 'afterE',
    hasDelimiterCommand: false,
};
