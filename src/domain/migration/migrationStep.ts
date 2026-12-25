/** When a statement of a migration runs. Things go away before what they depend on, and come after it. */
export const MIGRATION_PHASES = [
    'dropDependents',
    'dropForeignKeys',
    'releaseColumns',
    'dropKeys',
    'rename',
    'createTypes',
    'addColumns',
    'createTables',
    'addColumnsForNewTables',
    'changeColumns',
    'dropTables',
    'dropColumns',
    'dropTypes',
    'addKeys',
    'finishColumns',
    'addForeignKeys',
    'createDependents',
] as const;

export type MigrationPhase = (typeof MIGRATION_PHASES)[number];

export interface StepNote {
    /** `todo`: the user has to write this. `dataLoss`: it deletes rows or values. `check`: it can fail, or guesses. */
    level: 'todo' | 'dataLoss' | 'check';
    message: string;
}

export interface MigrationStep {
    phase: MigrationPhase;
    /** One statement with its semicolon. Empty when Shed could not write it. */
    sql: string;
    notes: StepNote[];
    /** Where its object is in the script. Objects are made in that order and dropped in the opposite one. */
    position?: number;
}

export const step = (phase: MigrationPhase, sql: string, ...notes: (StepNote | undefined)[]): MigrationStep => ({
    phase,
    sql,
    notes: notes.filter((note) => note !== undefined),
});

/** Puts the steps in the order they have to run in. */
export function sortSteps(steps: readonly MigrationStep[]): MigrationStep[] {
    return steps.toSorted((a, b) => {
        if (a.phase !== b.phase) return MIGRATION_PHASES.indexOf(a.phase) - MIGRATION_PHASES.indexOf(b.phase);
        const inScriptOrder = (a.position ?? 0) - (b.position ?? 0);
        return a.phase.startsWith('drop') ? -inScriptOrder : inScriptOrder;
    });
}

/** A change Shed cannot write, left to the user with what is known about it. */
export const todoStep = (phase: MigrationPhase, message: string): MigrationStep => step(phase, '', { level: 'todo', message });
