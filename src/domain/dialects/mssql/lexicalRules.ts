import type { LexicalRules } from '../dialect';

export const lexicalRules: LexicalRules = {
    nameQuotes: { '[': ']', '"': '"' },
    hasCustomQuotes: false,
    stringQuotes: ["'"],
    hasHashComments: false,
    dashCommentNeedsSpace: false,
    hasNestedBlockComments: true,
    hasDollarQuotes: false,
    backslashEscapes: 'never',
    hasDelimiterCommand: false,
    batchLine: 'GO',
    routinesNeedBatchLine: false,
};
