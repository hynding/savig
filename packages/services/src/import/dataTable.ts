// Data tables (roadmap 16, spec 2026-12-14-data-drivers): CSV, TSV or JSON into a `DataAsset`.
// The first CSV/TSV row names the columns. JSON may be a list of records ([{ "year": 2020, … }]),
// a list of rows whose first row is the header, or an object of columns ({ "year": [2020, …] }).
// Numeric cells become numbers and empty cells null; everything is capped (DATA_LIMITS).
import { DATA_LIMITS, cellNumber, newId, type DataAsset } from '@savig/engine';

export class DataTableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataTableError';
  }
}

/** Largest file read, in characters. */
export const MAX_DATA_TEXT = 8 * 1024 * 1024;

type Cell = number | string | null;

function cell(raw: unknown): Cell {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  const s = (typeof raw === 'string' ? raw : JSON.stringify(raw)).trim().slice(0, DATA_LIMITS.cell);
  if (s === '') return null;
  const n = cellNumber(s);
  return n ?? s;
}

/** Column names: blanks become "Column N", repeats get " 2", " 3"… */
function columnNames(raw: unknown[]): string[] {
  const seen = new Set<string>();
  return raw.slice(0, DATA_LIMITS.columns).map((r, i) => {
    let base = (r === null || r === undefined ? '' : String(r)).trim().slice(0, 200) || `Column ${i + 1}`;
    if (seen.has(base)) {
      let n = 2;
      while (seen.has(`${base} ${n}`)) n++;
      base = `${base} ${n}`;
    }
    seen.add(base);
    return base;
  });
}

/** RFC 4180-style delimited text: quoted fields may hold the delimiter, quotes ("") and newlines. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      if (ch === '\r' && src[i + 1] === '\n') i++;
      if (rows.length > DATA_LIMITS.rows) break;
    } else field += ch;
    i++;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

function fromRows(header: unknown[], body: unknown[][]): { columns: string[]; rows: Cell[][] } {
  const columns = columnNames(header);
  if (columns.length === 0) throw new DataTableError('The table has no columns.');
  const rows = body.slice(0, DATA_LIMITS.rows).map((r) => columns.map((_, i) => cell(r[i])));
  return { columns, rows };
}

function fromJson(data: unknown): { columns: string[]; rows: Cell[][] } {
  if (Array.isArray(data)) {
    if (data.length === 0) throw new DataTableError('The JSON list is empty.');
    if (Array.isArray(data[0])) return fromRows(data[0], data.slice(1).filter(Array.isArray) as unknown[][]);
    const records = data.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r));
    if (records.length === 0) throw new DataTableError('The JSON list holds neither records nor rows.');
    const keys: string[] = [];
    for (const r of records.slice(0, DATA_LIMITS.rows)) {
      for (const k of Object.keys(r)) if (!keys.includes(k) && keys.length < DATA_LIMITS.columns) keys.push(k);
    }
    return fromRows(keys, records.map((r) => keys.map((k) => r[k])));
  }
  if (data && typeof data === 'object') {
    const entries = Object.entries(data as Record<string, unknown>).filter(([, v]) => Array.isArray(v)) as [string, unknown[]][];
    if (entries.length === 0) throw new DataTableError('The JSON object has no column lists.');
    const n = Math.min(DATA_LIMITS.rows, Math.max(...entries.map(([, v]) => v.length)));
    const body: unknown[][] = [];
    for (let i = 0; i < n; i++) body.push(entries.map(([, v]) => v[i]));
    return fromRows(entries.map(([k]) => k), body);
  }
  throw new DataTableError('The JSON is not a table.');
}

/** Parse a data file into columns and rows. The format comes from the file name (.csv, .tsv,
 *  .json), else from the text: JSON when it starts with [ or {, TSV when the first line has tabs. */
export function parseDataTable(text: string, fileName = ''): { columns: string[]; rows: Cell[][] } {
  if (text.length > MAX_DATA_TEXT) throw new DataTableError(`The file is larger than ${MAX_DATA_TEXT / (1024 * 1024)} MB.`);
  const ext = /\.([a-z]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  const trimmed = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).trimStart();
  if (ext === 'json' || (!ext && /^[[{]/.test(trimmed))) {
    let data: unknown;
    try {
      data = JSON.parse(trimmed);
    } catch {
      throw new DataTableError('The file is not valid JSON.');
    }
    return fromJson(data);
  }
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = ext === 'tsv' || ext === 'tab' || (ext !== 'csv' && firstLine.includes('\t')) ? '\t' : ext !== 'csv' && !firstLine.includes(',') && firstLine.includes(';') ? ';' : ',';
  const rows = parseDelimited(text, delimiter);
  if (rows.length === 0) throw new DataTableError('The file has no rows.');
  return fromRows(rows[0], rows.slice(1));
}

/** A data file as a Library data table. */
export function importDataTable(text: string, fileName: string, opts: { id?: string; name?: string } = {}): DataAsset {
  const { columns, rows } = parseDataTable(text, fileName);
  const base = fileName.replace(/^.*[\\/]/, '');
  return {
    id: opts.id ?? newId(),
    kind: 'data',
    name: opts.name ?? (base.replace(/\.[a-z]+$/i, '') || 'Data'),
    columns,
    rows,
    ...(base ? { fileName: base } : {}),
  };
}
