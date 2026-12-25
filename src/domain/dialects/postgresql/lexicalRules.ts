import type { LexicalRules } from '../dialect';

export const lexicalRules: LexicalRules = {
    nameQuotes: { '"': '"' },
    hasCustomQuotes: false,
    stringQuotes: ["'"],
    hasHashComments: false,
    dashCommentNeedsSpace: false,
    hasNestedBlockComments: true,
    hasDollarQuotes: true,
    backslashEscapes: 'afterE',
    hasDelimiterCommand: false,
    routinesNeedBatchLine: false,
};
