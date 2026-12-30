sap.ui.define(['./AppError'], (AppError) => {
  'use strict';

  const decode = s => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

  function attrs(tag) {
    const o = {};
    for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = decode(m[2] ?? m[3]);
    return o;
  }
  const local = n => (n || '').split('.').pop();

  // Small reader for OData V2 $metadata: only what this app needs.
  function parseMetadata(xml) {
    const types = {}, sets = {}, assoc = {};
    for (const m of xml.matchAll(/<EntityType\b([^>]*?)(?:\/>|>([\s\S]*?)<\/EntityType>)/g)) {
      const a = attrs(m[1]), body = m[2] || '';
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(body)?.[1] || '';
      types[a.Name] = {
        name: a.Name,
        keys: [...key.matchAll(/<PropertyRef\b([^>]*)>/g)].map(x => attrs(x[1]).Name),
        props: [...body.matchAll(/<Property\s([^>]*)>/g)].map(x => attrs(x[1])),
        navs: [...body.matchAll(/<NavigationProperty\s([^>]*)>/g)].map(x => attrs(x[1])),
      };
    }
    for (const m of xml.matchAll(/<Association\b([^>]*)>([\s\S]*?)<\/Association>/g)) {
      assoc[attrs(m[1]).Name] = [...m[2].matchAll(/<End\b([^>]*)>/g)].map(x => attrs(x[1]));
    }
    for (const m of xml.matchAll(/<EntitySet\b([^>]*)>/g)) {
      const a = attrs(m[1]);
      sets[a.Name] = local(a.EntityType);
    }
    if (!Object.keys(types).length) throw new AppError('METADATA', 'SAP sent $metadata that could not be read');
    for (const t of Object.values(types)) for (const n of t.navs) {
      n.target = local(assoc[local(n.Relationship)]?.find(e => e.Role === n.ToRole)?.Type);
    }
    return { types, sets };
  }

  return { parseMetadata };
});
