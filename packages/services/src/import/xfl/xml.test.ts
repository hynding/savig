import { describe, expect, it } from 'vitest';
import { child, children, num, parseXml, XmlError } from './xml';

describe('xfl xml reader', () => {
  it('reads elements, attributes, text, CDATA and entities', () => {
    const root = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
<!-- a comment --><DOMDocument width="550" name="a &amp; b &#65;&#x42;">
  <items><Item a='1'/><Item a="2">x &lt; y<![CDATA[<raw>]]></Item></items>
</DOMDocument>`);
    expect(root.name).toBe('DOMDocument');
    expect(root.attrs.name).toBe('a & b AB');
    expect(num(root, 'width', 0)).toBe(550);
    expect(num(root, 'height', 400)).toBe(400);
    const items = children(child(root, 'items'), 'Item');
    expect(items.map((i) => i.attrs.a)).toEqual(['1', '2']);
    expect(items[1].text).toBe('x < y<raw>');
  });
  it('refuses malformed documents and leaves unknown entities alone', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(XmlError);
    expect(() => parseXml('<a>')).toThrow(XmlError);
    expect(() => parseXml('<a/><b/>')).toThrow(XmlError);
    expect(parseXml('<a>&ext;</a>').text).toBe('&ext;');
    expect(() => parseXml('<a>'.repeat(300) + '</a>'.repeat(300))).toThrow(/too deep/);
  });
});
