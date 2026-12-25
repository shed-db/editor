import type { LexicalRules } from '../dialect';

export const lexicalRules: LexicalRules = {
    nameQuote: '`',
    stringQuotes: ["'", '"'],
    hasHashComments: true,
    dashCommentNeedsSpace: true,
    hasNestedBlockComments: false,
    hasDollarQuotes: false,
    backslashEscapes: 'always',
    hasDelimiterCommand: true,
};
