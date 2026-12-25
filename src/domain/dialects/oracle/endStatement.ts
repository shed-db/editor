/** A routine holds its last semicolon itself, and is run by the line after it. */
export const endStatement = (sql: string): string => (sql.endsWith(';') ? `${sql}\n/` : `${sql};`);
