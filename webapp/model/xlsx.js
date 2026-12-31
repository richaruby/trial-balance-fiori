sap.ui.define([], () => {
  'use strict';

  // Small Excel writer: one sheet, real numbers, total formulas. No outside library.
  const enc = new TextEncoder();
  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };

  function zip(files) {
    const parts = [], dir = [];
    let at = 0;
    for (const [name, text] of files) {
      const n = enc.encode(name), b = enc.encode(text);
      const common = new DataView(new ArrayBuffer(26));
      common.setUint16(0, 20, true); common.setUint16(2, 0x800, true); common.setUint16(8, 0x21, true); // 1 Jan 1980
      common.setUint32(10, crc(b), true); common.setUint32(14, b.length, true); common.setUint32(18, b.length, true); common.setUint16(22, n.length, true);
      const c = new Uint8Array(common.buffer);
      parts.push(Uint8Array.of(80, 75, 3, 4), c, n, b);
      const tail = new DataView(new ArrayBuffer(14));
      tail.setUint32(10, at, true);
      dir.push(Uint8Array.of(80, 75, 1, 2, 20, 0), c, new Uint8Array(tail.buffer).slice(0, 14), n);
      at += 4 + 26 + n.length + b.length;
    }
    const size = dir.reduce((s, x) => s + x.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, at, true);
    const all = [...parts, ...dir, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
    let p = 0;
    for (const x of all) { out.set(x, p); p += x.length; }
    return out;
  }

  const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);

  // info: [[label, value]], head: [text], rows: [[text|number]], sums: [[text|number]] with the currency in column C
  // A cell can also be { pct: number or null, f: optional formula with # for the row number }
  function workbook({ sheet, title, info, head, rows, sums }) {
    const xml = [];
    let r = 0;
    const row = (cells, style, force) => {
      r++;
      xml.push(`<row r="${r}">${cells.map((v, i) => {
        if (v && typeof v === 'object') return v.pct === null && !v.f ? `<c r="${col(i)}${r}" s="${force ? 8 : 7}"/>`
          : `<c r="${col(i)}${r}" s="${force ? 8 : 7}">${v.f ? `<f>${esc(v.f.replace(/#/g, r))}</f>` : ''}${v.pct === null ? '' : `<v>${v.pct}</v>`}</c>`;
        if (v === '' || v === undefined || v === null) return `<c r="${col(i)}${r}" s="${typeof v === 'number' ? style[1] : style[0]}"/>`;
        if (typeof v === 'number') return `<c r="${col(i)}${r}" s="${style[1]}">${force ? `<f>${force(col(i))}</f>` : ''}<v>${v}</v></c>`;
        return `<c r="${col(i)}${r}" s="${i > 2 && style[2] !== undefined ? style[2] : style[0]}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('')}</row>`);
    };
    row([title], [1]);
    for (const line of info) row(line, [0]);
    r++;
    row(head, [2, 2, 6]);
    const h = r, first = r + 1;
    for (const x of rows) row(x, [0, 3]);
    const last = r;
    if (rows.length) for (const s of sums) row(s, [4, 5], c => sums.length > 1
      ? `SUMIF($C$${first}:$C$${last},"${esc(s[2]).replace(/&quot;/g, '')}",${c}${first}:${c}${last})` : `SUM(${c}${first}:${c}${last})`);
    const name = sheet.replace(/[[\]:*?/\\']/g, ' ').slice(0, 31);
    const lastCol = col(head.length - 1);
    const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = 'http://schemas.openxmlformats.org';
    const font = (b, sz) => `<font>${b ? '<b/>' : ''}<sz val="${sz}"/><name val="Calibri"/></font>`;
    const xf = (num, f, fill, border, right) => `<xf numFmtId="${num}" fontId="${f}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${right ? ' applyAlignment="1"><alignment horizontal="right"/></xf>' : '/>'}`;
    return zip([
      ['[Content_Types].xml', `${X}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ['_rels/.rels', `${X}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${X}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${X}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00;\\-#,##0.00;0.00"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><fonts count="3">${font(0, 11)}${font(1, 14)}${font(1, 11)}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEBF5FF"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="9">${xf(0, 0, 0, 0)}${xf(0, 1, 0, 0)}${xf(0, 2, 2, 0)}${xf(164, 0, 0, 0)}${xf(0, 2, 0, 1)}${xf(164, 2, 0, 1)}${xf(0, 2, 2, 0, true)}${xf(165, 0, 0, 0)}${xf(165, 2, 0, 1)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ['xl/worksheets/sheet1.xml', `${X}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${h}" topLeftCell="A${h + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="2" width="42" customWidth="1"/><col min="3" max="3" width="10" customWidth="1"/><col min="4" max="${head.length}" width="19" customWidth="1"/></cols><sheetData>${xml.join('')}</sheetData>${rows.length ? `<autoFilter ref="A${h}:${lastCol}${last}"/>` : ''}</worksheet>`],
    ]);
  }

  return { workbook };
});
