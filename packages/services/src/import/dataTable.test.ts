import { describe, expect, it } from 'vitest';
import { DataTableError, importDataTable, parseDataTable, parseDelimited } from './dataTable';

describe('data tables (roadmap 16)', () => {
  it('parses CSV with quotes, numbers and empty cells', () => {
    const t = parseDataTable('year,units,label\n2020,10,"Hello, world"\n2021,,"say ""hi"""\r\n2022,3.5e1,\n', 'sales.csv');
    expect(t.columns).toEqual(['year', 'units', 'label']);
    expect(t.rows).toEqual([[2020, 10, 'Hello, world'], [2021, null, 'say "hi"'], [2022, 35, null]]);
  });

  it('keeps newlines inside quotes and drops blank lines', () => {
    expect(parseDelimited('a,b\n"x\ny",2\n\n', ',')).toEqual([['a', 'b'], ['x\ny', '2']]);
  });

  it('parses TSV by name or by tabs, and semicolons', () => {
    expect(parseDataTable('a\tb\n1\t2', 'x.tsv').rows).toEqual([[1, 2]]);
    expect(parseDataTable('a\tb\n1\t2').rows).toEqual([[1, 2]]);
    expect(parseDataTable('a;b\n1;2', 'x.txt').rows).toEqual([[1, 2]]);
  });

  it('names blank and repeated columns', () => {
    expect(parseDataTable(',a,a\n1,2,3', 'x.csv').columns).toEqual(['Column 1', 'a', 'a 2']);
  });

  it('parses the three JSON shapes', () => {
    expect(parseDataTable('[{"x":1,"y":"a"},{"x":2,"z":true}]', 'd.json')).toEqual({ columns: ['x', 'y', 'z'], rows: [[1, 'a', null], [2, null, 1]] });
    expect(parseDataTable('[["x","y"],[1,2]]')).toEqual({ columns: ['x', 'y'], rows: [[1, 2]] });
    expect(parseDataTable('{"x":[1,2],"y":[3]}')).toEqual({ columns: ['x', 'y'], rows: [[1, 3], [2, null]] });
  });

  it('refuses what is not a table', () => {
    expect(() => parseDataTable('{nope', 'a.json')).toThrow(DataTableError);
    expect(() => parseDataTable('[]', 'a.json')).toThrow(/empty/);
    expect(() => parseDataTable('', 'a.csv')).toThrow(/no rows/);
  });

  it('makes a Library data asset named after the file', () => {
    const a = importDataTable('t,v\n0,1', 'dir/My Data.csv', { id: 'd1' });
    expect(a).toEqual({ id: 'd1', kind: 'data', name: 'My Data', columns: ['t', 'v'], rows: [[0, 1]], fileName: 'My Data.csv' });
  });
});
