// A small, strict XML reader for Animate's XFL documents (roadmap 18 .fla import). XFL is plain,
// well-formed XML; this reads elements, attributes, text and CDATA, skips comments, processing
// instructions and doctypes, and expands only the five predefined entities and numeric character
// references (no DTD entities, so no entity-expansion attacks). Pure TypeScript: the same code
// runs in the browser and in Node.

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Concatenated character data directly inside this element. */
  text: string;
}

export class XmlError extends Error {}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED[ref] ?? m;
  });
}

const MAX_DEPTH = 256;

/** Parse a document; returns its root element. Throws XmlError on malformed input. */
export function parseXml(src: string): XmlNode {
  let i = 0;
  const n = src.length;
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const fail = (msg: string): never => {
    throw new XmlError(`XML: ${msg} at offset ${i}`);
  };
  if (src.charCodeAt(0) === 0xfeff) i = 1;
  while (i < n) {
    const lt = src.indexOf('<', i);
    const textEnd = lt < 0 ? n : lt;
    if (textEnd > i) {
      const top = stack[stack.length - 1];
      if (top) top.text += decodeEntities(src.slice(i, textEnd));
      i = textEnd;
      continue;
    }
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end < 0) fail('unclosed comment');
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      if (end < 0) fail('unclosed CDATA');
      const top = stack[stack.length - 1];
      if (top) top.text += src.slice(i + 9, end);
      i = end + 3;
    } else if (src.startsWith('<?', i)) {
      const end = src.indexOf('?>', i + 2);
      if (end < 0) fail('unclosed processing instruction');
      i = end + 2;
    } else if (src.startsWith('<!', i)) {
      const end = src.indexOf('>', i + 2);
      if (end < 0) fail('unclosed declaration');
      i = end + 1;
    } else if (src[i + 1] === '/') {
      const end = src.indexOf('>', i + 2);
      if (end < 0) fail('unclosed end tag');
      const name = src.slice(i + 2, end).trim();
      const top = stack.pop();
      if (!top || top.name !== name) fail(`mismatched </${name}>`);
      i = end + 1;
    } else {
      i++;
      const nameMatch = /^[A-Za-z_:][\w:.-]*/.exec(src.slice(i, i + 200));
      if (!nameMatch) fail('bad tag name');
      const node: XmlNode = { name: nameMatch![0], attrs: {}, children: [], text: '' };
      i += node.name.length;
      for (;;) {
        while (i < n && /\s/.test(src[i])) i++;
        if (i >= n) fail('unclosed tag');
        if (src[i] === '/' && src[i + 1] === '>') {
          i += 2;
          attach(node, true);
          break;
        }
        if (src[i] === '>') {
          i++;
          attach(node, false);
          break;
        }
        const am = /^([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/.exec(src.slice(i, i + 100000));
        if (!am) fail(`bad attribute in <${node.name}>`);
        node.attrs[am![1]] = decodeEntities(am![3] ?? am![4] ?? '');
        i += am![0].length;
      }
    }
  }
  if (stack.length) fail(`unclosed <${stack[stack.length - 1].name}>`);
  if (!root) throw new XmlError('XML: no root element');
  return root;

  function attach(node: XmlNode, selfClosing: boolean): void {
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else if (root) fail('more than one root element');
    else root = node;
    if (!selfClosing) {
      if (stack.length >= MAX_DEPTH) fail('nesting too deep');
      stack.push(node);
    }
  }
}

/** First child element called `name`. */
export const child = (node: XmlNode | undefined, name: string): XmlNode | undefined => node?.children.find((c) => c.name === name);
/** Child elements called `name` (all children without a name). */
export const children = (node: XmlNode | undefined, name?: string): XmlNode[] => (node ? (name ? node.children.filter((c) => c.name === name) : node.children) : []);
/** A numeric attribute, or `fallback`. */
export function num(node: XmlNode | undefined, attr: string, fallback: number): number {
  const v = node?.attrs[attr];
  if (v === undefined || v === '') return fallback;
  const x = Number(v);
  return Number.isFinite(x) ? x : fallback;
}
