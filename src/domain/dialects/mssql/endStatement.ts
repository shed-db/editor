const NEEDS_OWN_BATCH = /^CREATE\s+(?:OR\s+ALTER\s+)?(?:VIEW|FUNCTION|PROC|PROCEDURE|TRIGGER|SCHEMA)\b/i;

/** A view, function, procedure, trigger or schema has to be the only thing in its batch. */
export const endStatement = (sql: string): string => (NEEDS_OWN_BATCH.test(sql) ? `GO\n${sql};\nGO` : `${sql};`);
