import type { LexicalRules } from '../dialect';

export const lexicalRules: LexicalRules = {
    nameQuotes: { '"': '"' },
    hasCustomQuotes: true,
    stringQuotes: ["'"],
    hasHashComments: false,
    dashCommentNeedsSpace: false,
    hasNestedBlockComments: false,
    hasDollarQuotes: false,
    backslashEscapes: 'never',
    hasDelimiterCommand: false,
    batchLine: '/',
    routinesNeedBatchLine: true,
};
