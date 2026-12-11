// Đọc file Word .docx: lấy từng đoạn văn (kể cả số thứ tự tự động) và ảnh.
import { readZip, decodeXml, attr } from './zip.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

function toRoman(n) {
  const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
  return s;
}

function toLetters(n) {
  let s = '';
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function formatNum(n, fmt) {
  switch (fmt) {
    case 'upperLetter': return toLetters(n);
    case 'lowerLetter': return toLetters(n).toLowerCase();
    case 'upperRoman': return toRoman(n);
    case 'lowerRoman': return toRoman(n).toLowerCase();
    case 'bullet': return '';
    case 'none': return '';
    default: return String(n);
  }
}

async function loadNumbering(zip) {
  const xml = await zip.text('word/numbering.xml');
  const abstract = {};
  const nums = {};
  if (!xml) return { abstract, nums };
  for (const am of xml.matchAll(/<w:abstractNum\b([^>]*)>([\s\S]*?)<\/w:abstractNum>/g)) {
    const id = attr(' ' + am[1], 'w:abstractNumId');
    const levels = {};
    for (const lm of am[2].matchAll(/<w:lvl\b([^>]*)>([\s\S]*?)<\/w:lvl>/g)) {
      const il = Number(attr(' ' + lm[1], 'w:ilvl'));
      const body = lm[2];
      const start = /<w:start\b[^>]*w:val="(\d+)"/.exec(body);
      const fmt = /<w:numFmt\b[^>]*w:val="([^"]+)"/.exec(body);
      const text = /<w:lvlText\b[^>]*w:val="([^"]*)"/.exec(body);
      levels[il] = { start: start ? Number(start[1]) : 1, fmt: fmt ? fmt[1] : 'decimal', text: text ? decodeXml(text[1]) : '' };
    }
    abstract[id] = levels;
  }
  for (const nm of xml.matchAll(/<w:num\b([^>]*)>([\s\S]*?)<\/w:num>/g)) {
    const id = attr(' ' + nm[1], 'w:numId');
    const a = /<w:abstractNumId\b[^>]*w:val="(\d+)"/.exec(nm[2]);
    const overrides = {};
    for (const om of nm[2].matchAll(/<w:lvlOverride\b([^>]*)>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const s = /<w:startOverride\b[^>]*w:val="(\d+)"/.exec(om[2]);
      if (s) overrides[Number(attr(' ' + om[1], 'w:ilvl'))] = Number(s[1]);
    }
    nums[id] = { abstractId: a ? a[1] : null, overrides };
  }
  return { abstract, nums };
}

// Trả về { paragraphs: [{ text, images: [{ name, mime, data }], hasEquation }], warnings }
export async function readDocx(bytes) {
  const zip = await readZip(bytes);
  const doc = await zip.text('word/document.xml');
  if (!doc) throw new Error('Không phải file Word .docx (nếu là .doc cũ, hãy mở bằng Word và Lưu thành .docx)');
  const relsXml = (await zip.text('word/_rels/document.xml.rels')) || '';
  const rels = {};
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id')] = attr(m[0], 'Target');
  const numbering = await loadNumbering(zip);
  // Đánh số khai báo trong kiểu đoạn (style), ví dụ "List Number"
  const styleNum = {};
  const stylesXml = (await zip.text('word/styles.xml')) || '';
  for (const sm of stylesXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const np = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(sm[2]);
    if (np) styleNum[attr(' ' + sm[1], 'w:styleId')] = np[1];
  }
  const counters = {};
  const warnings = [];
  const imageCache = new Map();

  async function image(rid) {
    const target = rels[rid];
    if (!target) return null;
    const path = target.startsWith('/') ? target.slice(1) : 'word/' + target.replace(/^\.\//, '');
    if (imageCache.has(path)) return imageCache.get(path);
    const ext = (path.split('.').pop() || '').toLowerCase();
    const mime = MIME[ext];
    let img = null;
    if (!mime) {
      warnings.push(`Có ảnh định dạng .${ext} không hỗ trợ (hãy chèn ảnh PNG hoặc JPG)`);
    } else {
      const data = await zip.get(path);
      if (data) img = { name: path.split('/').pop(), mime, data };
    }
    imageCache.set(path, img);
    return img;
  }

  const body = (/<w:body>([\s\S]*)<\/w:body>/.exec(doc) || [, doc])[1];
  const paragraphs = [];
  for (const pm of body.matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const inner = pm[1] || '';
    let prefix = '';
    let numXml = (/<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(inner) || [])[1];
    const pStyle = (/<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(inner) || [])[1];
    if (pStyle && styleNum[pStyle]) {
      const s = styleNum[pStyle];
      numXml = numXml ? (/<w:numId\b/.test(numXml) ? numXml : numXml + s) : s;
    }
    if (numXml && !/w:numId\b[^>]*w:val="0"/.test(numXml)) {
      const numId = (/<w:numId\b[^>]*w:val="(\d+)"/.exec(numXml) || [])[1];
      const ilvl = Number((/<w:ilvl\b[^>]*w:val="(\d+)"/.exec(numXml) || [, 0])[1]);
      const num = numbering.nums[numId];
      const levels = num && numbering.abstract[num.abstractId];
      if (levels && levels[ilvl]) {
        const key = num.abstractId;
        const c = (counters[key] ||= {});
        for (let l = 0; l <= ilvl; l++) {
          if (c[l] === undefined) c[l] = (num.overrides[l] ?? levels[l]?.start ?? 1) - 1;
        }
        c[ilvl] += 1;
        for (const l of Object.keys(c)) if (Number(l) > ilvl) delete c[l];
        const lv = levels[ilvl];
        prefix = lv.text.replace(/%(\d)/g, (_, d) => {
          const L = Number(d) - 1;
          return formatNum(c[L] ?? 1, levels[L]?.fmt || 'decimal');
        });
        if (prefix && lv.fmt !== 'bullet') prefix += ' ';
        else if (lv.fmt === 'bullet') prefix = '';
      }
    }
    let text = '';
    const images = [];
    const hasEquation = /<m:oMath\b/.test(inner);
    const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<a:blip\b[^>]*?r:embed="([^"]+)"|<v:imagedata\b[^>]*?r:id="([^"]+)"|<w:sym\b[^>]*?w:char="([0-9A-Fa-f]+)"/g;
    for (const m of inner.matchAll(re)) {
      if (m[1] !== undefined) text += decodeXml(m[1]);
      else if (m[0].startsWith('<w:tab')) text += '\t';
      else if (m[0].startsWith('<w:br')) text += '\n';
      else if (m[2] || m[3]) {
        const img = await image(m[2] || m[3]);
        if (img) images.push(img);
      } else if (m[4]) {
        const code = parseInt(m[4], 16);
        text += String.fromCharCode(code >= 0xf000 ? code - 0xf000 : code);
      }
    }
    paragraphs.push({ text: (prefix + text).replace(/ /g, ' '), images, hasEquation });
  }
  return { paragraphs, warnings };
}
