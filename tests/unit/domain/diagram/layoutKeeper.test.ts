import { describe, expect, it } from 'vitest';
import { arrangeTables, findFreePosition, middleOf } from '../../../../src/domain/diagram/autoLayout';
import { buildDiagram } from '../../../../src/domain/diagram/diagramBuilder';
import { keepLayout } from '../../../../src/domain/diagram/layoutKeeper';
import { TABLE_WIDTH, tableHeight } from '../../../../src/domain/diagram/tableSize';
import { getDialect } from '../../../../src/domain/dialects';
import { readSchema } from '../../../../src/domain/reading/schemaReader';
import { POSTGRESQL_SHOP } from '../../../samples';

const read = (sql: string) => readSchema(sql, getDialect('postgresql'));

describe('layout', () => {
    it('puts a table to the right of the ones it refers to, and none on top of another', () => {
        const diagram = buildDiagram(read(POSTGRESQL_SHOP));
        const layout = arrangeTables(diagram);
        for (const { from, to } of diagram.relations) expect(layout[from.tableId].x).toBeGreaterThan(layout[to.tableId].x);
        for (const a of diagram.tables) {
            for (const b of diagram.tables.filter((other) => other !== a)) {
                const isApart = Math.abs(layout[a.id].x - layout[b.id].x) >= TABLE_WIDTH || layout[a.id].y + tableHeight(a) <= layout[b.id].y || layout[b.id].y + tableHeight(b) <= layout[a.id].y;
                expect(isApart).toBe(true);
            }
        }
    });

    it('arranges tables that refer to each other in a circle', () => {
        const layout = arrangeTables(buildDiagram(read('CREATE TABLE a (id int PRIMARY KEY, b_id int); CREATE TABLE b (id int PRIMARY KEY REFERENCES a); ALTER TABLE a ADD FOREIGN KEY (b_id) REFERENCES b;')));
        expect(Object.keys(layout).sort()).toEqual(['a', 'b']);
    });

    it('leaves a table where it is while its name is typed over, and gives a new one a free place', () => {
        const before = read('CREATE TABLE users (id int, email text);');
        const after = read('CREATE TABLE peopl (id int, email text); CREATE TABLE pets (tag int);');
        const layout = keepLayout({ users: { x: 700, y: 50 } }, before, after);
        expect(layout.peopl).toEqual({ x: 700, y: 50 });
        expect(layout.pets).not.toEqual(layout.peopl);
        expect(Object.keys(layout).sort()).toEqual(['peopl', 'pets']);
    });

    it('puts a new table in the middle of the view, or as close to it as there is room', () => {
        const [before, after] = [read('CREATE TABLE a (id int);'), read('CREATE TABLE a (id int); CREATE TABLE b (id int);')];
        const height = tableHeight(buildDiagram(before).tables[0]);
        const newPlace = (center: { x: number; y: number }) => keepLayout({ a: { x: 0, y: 0 } }, before, after, center);

        expect(newPlace({ x: 3000, y: -2000 })).toEqual({ a: { x: 0, y: 0 }, b: { x: 3000 - TABLE_WIDTH / 2, y: -2000 - height / 2 } });
        // The middle of the view is on the lower half of `a`, so just under it is closest.
        expect(newPlace({ x: TABLE_WIDTH / 2, y: height / 2 + 10 }).b).toEqual({ x: 0, y: height + 40 });
    });

    it('puts the first tables of an empty schema in the middle of the view', () => {
        const schema = read('CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (a_id int REFERENCES a);');
        const layout = keepLayout({}, read(''), schema, { x: 1000, y: 500 });
        expect(middleOf(buildDiagram(schema).tables.map((table) => ({ table, position: layout[table.id] })))).toEqual({ x: 1000, y: 500 });
    });

    it('finds a free place among many tables quickly, and never on top of one', () => {
        const { tables } = buildDiagram(read(Array.from({ length: 300 }, (_, i) => `CREATE TABLE t${i} (id int, a int);`).join('\n')));
        const [center, placed] = [{ x: 0, y: 0 }, [] as { table: (typeof tables)[number]; position: { x: number; y: number } }[]];
        const start = performance.now();
        for (const table of tables) placed.push({ table, position: findFreePosition(table, placed, center) });
        expect(performance.now() - start).toBeLessThan(3000);
        const isOverlapping = placed.some((a, i) => placed.slice(i + 1).some((b) => Math.abs(a.position.x - b.position.x) < TABLE_WIDTH && Math.abs(a.position.y - b.position.y) < tableHeight(a.table)));
        expect(isOverlapping).toBe(false);
    });

    it('moves the tables under one that grew down, and leaves the others alone', () => {
        const others = 'CREATE TABLE b (id int); CREATE TABLE c (id int); CREATE TABLE beside (id int);';
        const layout = { a: { x: 0, y: 0 }, b: { x: 20, y: 110 }, c: { x: 0, y: 220 }, beside: { x: 400, y: 110 } };
        const grown = keepLayout(layout, read(`CREATE TABLE a (id int); ${others}`), read(`CREATE TABLE a (id int, x int, y int); ${others}`));
        expect(grown).toEqual({ a: { x: 0, y: 0 }, b: { x: 20, y: 190 }, c: { x: 0, y: 324 }, beside: { x: 400, y: 110 } });
    });
});
