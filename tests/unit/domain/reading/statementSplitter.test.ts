import { describe, expect, it } from 'vitest';
import { getDialect, type DialectId } from '../../../../src/domain/dialects';
import { splitStatements } from '../../../../src/domain/reading/statementSplitter';

const split = (sql: string, dialect: DialectId = 'postgresql') => splitStatements(sql, getDialect(dialect).lexicalRules);
const texts = (sql: string, dialect?: DialectId) => split(sql, dialect).statements.map((statement) => statement.sql);

describe('splitStatements', () => {
    it('ends a statement at a semicolon, not at one in a string, a comment or a quoted name', () => {
        expect(texts(`SELECT ';' AS "a;b" /* ; */ -- ;\n; SELECT 2`)).toEqual([`SELECT ';' AS "a;b"`, 'SELECT 2']);
    });

    it('reads dollar quotes in PostgreSQL', () => {
        const body = 'CREATE FUNCTION f() RETURNS int LANGUAGE sql AS $body$ SELECT 1; SELECT $$x;$$; $body$';
        expect(texts(`${body}; SELECT 2;`)).toEqual([body, 'SELECT 2']);
    });

    it('takes a backslash as an escape in E strings only', () => {
        expect(texts(`SELECT 'a\\'; SELECT E'b\\'; c'; SELECT 3`)).toEqual([`SELECT 'a\\'`, `SELECT E'b\\'; c'`, 'SELECT 3']);
    });

    it('keeps the BEGIN ... END body of a routine together', () => {
        const trigger = 'CREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW BEGIN IF NEW.x THEN SET NEW.y = CASE WHEN 1 THEN 2 END; END IF; SET NEW.z = 1; END';
        expect(texts(`${trigger}; SELECT 2;`, 'mysql')).toEqual([trigger, 'SELECT 2']);
    });

    it('follows DELIMITER in MySQL', () => {
        const sql = 'DELIMITER //\nCREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END//\nDELIMITER ;\nSELECT 3;';
        expect(texts(sql, 'mysql')).toEqual(['CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END', 'SELECT 3']);
    });

    it('does not let a statement that is still being typed swallow the ones below it', () => {
        const { statements } = split('CREATE TABLE a (\n  id int\n\nCREATE TABLE b (id int);');
        expect(statements.map(({ sql, isMissingTerminator }) => [sql, isMissingTerminator])).toEqual([
            ['CREATE TABLE a (\n  id int', true],
            ['CREATE TABLE b (id int)', false],
        ]);
    });

    it('says what is left open', () => {
        expect(split("SELECT 'abc").unclosed).toEqual({ start: 7, what: 'quote' });
        expect(split('SELECT 1 /* abc').unclosed).toEqual({ start: 9, what: 'comment' });
        // The quote after `a` is missing. The text ends in the last quote, but that is not the one to point at.
        expect(split("SELECT 'a;\nSELECT 'b';").unclosed).toEqual({ start: 7, what: 'quote' });
    });
});
