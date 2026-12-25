import type { RenameAnswers } from '../../src/domain/comparison/renames';

/** A change to a schema. Every one is run on a real database: up from `before`, and back down again. */
export interface Scenario {
    name: string;
    before: string;
    after: string;
    answers?: RenameAnswers;
    /** Set when the way back has a part only the user can write. */
    isDownOpen?: boolean;
}
