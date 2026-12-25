import type { LexicalRules } from '../dialect';

export const lexicalRules: LexicalRules = {
    nameQuotes: { '`': '`' },
    hasCustomQuotes: false,
    stringQuotes: ["'", '"'],
    hasHashComments: true,
    dashCommentNeedsSpace: true,
    hasNestedBlockComments: false,
    hasDollarQuotes: false,
    backslashEscapes: 'always',
    hasDelimiterCommand: true,
    routinesNeedBatchLine: false,
};
