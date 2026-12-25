/** Writes CREATE TABLE and what follows it, from what the catalog of a database says about each table. */

export interface CatalogTable {
    /** As SQL. */
    name: string;
    items: string[];
    /** What follows the closing parenthesis. */
    options?: string;
    foreignKeys: { target: string; definition: string }[];
}

/** The tables in an order they can be made in. A foreign key to a table that comes later becomes a statement of its own at the end. */
export function writeTables(tables: readonly CatalogTable[]): string[] {
    const ordered: CatalogTable[] = [];
    const visit = (table: CatalogTable, path: readonly CatalogTable[]) => {
        if (ordered.includes(table) || path.includes(table)) return;
        for (const { target } of table.foreignKeys) {
            const other = tables.find(({ name }) => name === target);
            if (other) visit(other, [...path, table]);
        }
        ordered.push(table);
    };
    tables.forEach((table) => visit(table, []));

    const isLater = (table: CatalogTable, target: string) => ordered.findIndex(({ name }) => name === target) > ordered.indexOf(table);
    const creates = ordered.map((table) => {
        const items = [...table.items, ...table.foreignKeys.filter(({ target }) => !isLater(table, target)).map(({ definition }) => definition)];
        return `CREATE TABLE ${table.name} (\n    ${items.join(',\n    ')}\n)${table.options ? ` ${table.options}` : ''}`;
    });
    const later = ordered.flatMap((table) =>
        table.foreignKeys.filter(({ target }) => isLater(table, target)).map(({ definition }) => `ALTER TABLE ${table.name} ADD ${definition}`)
    );
    return [...creates, ...later];
}
