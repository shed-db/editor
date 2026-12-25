import { describe, expect, it } from 'vitest';
import { arrangeTables } from '../../../../src/domain/diagram/autoLayout';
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

    it('moves the tables under one that grew down, and leaves the others alone', () => {
        const others = 'CREATE TABLE b (id int); CREATE TABLE c (id int); CREATE TABLE beside (id int);';
        const layout = { a: { x: 0, y: 0 }, b: { x: 20, y: 110 }, c: { x: 0, y: 220 }, beside: { x: 400, y: 110 } };
        const grown = keepLayout(layout, read(`CREATE TABLE a (id int); ${others}`), read(`CREATE TABLE a (id int, x int, y int); ${others}`));
        expect(grown).toEqual({ a: { x: 0, y: 0 }, b: { x: 20, y: 190 }, c: { x: 0, y: 324 }, beside: { x: 400, y: 110 } });
    });
});
