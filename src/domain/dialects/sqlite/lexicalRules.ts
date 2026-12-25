import type { LexicalRules } from '../dialect';

export const lexicalRules: LexicalRules = {
    nameQuotes: { '"': '"', '`': '`', '[': ']' },
    hasCustomQuotes: false,
    stringQuotes: ["'"],
    hasHashComments: false,
    dashCommentNeedsSpace: false,
    hasNestedBlockComments: false,
    hasDollarQuotes: false,
    backslashEscapes: 'never',
    hasDelimiterCommand: false,
    routinesNeedBatchLine: false,
};
