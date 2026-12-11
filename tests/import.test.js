import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseExerciseXlsx, parseExerciseDocx, parseRosterXlsx, parseExerciseParagraphs,
  parseTfAnswer, parseShortAnswer, parseExerciseSheets, parseRosterSheets,
} from '../public/lib/importer.js';
import { readXlsx, writeXlsx } from '../public/lib/xlsx.js';

const T = new URL('../public/templates/', import.meta.url);
const read = (f) => readFileSync(new URL(f, T));

test('file mẫu Excel đọc đủ 7 câu, không lỗi', async () => {
  const r = await parseExerciseXlsx(read('mau_de_bai_tap.xlsx'));
  assert.deepEqual(r.errors, []);
  assert.equal(r.questions.length, 7);
  assert.equal(r.meta.subject_name, 'Địa lí');
  assert.equal(r.meta.grade, 8);
  assert.deepEqual(r.questions.map((q) => q.type), ['mcq', 'true_false', 'short', 'mcq', 'mcq', 'short', 'essay']);
  assert.deepEqual(r.questions[1].answer, [true, false, true, true]);
  assert.equal(r.questions[1].options[0], 'Mạng lưới sông ngòi dày đặc'); // đã bỏ "a) "
});

test('file mẫu Word đọc đủ 7 câu, có ảnh, bỏ phần hướng dẫn', async () => {
  const r = await parseExerciseDocx(read('mau_de_bai_tap.docx'));
  assert.deepEqual(r.errors, []);
  assert.equal(r.questions.length, 7);
  assert.equal(r.questions[3].images.length, 1);
  assert.equal(r.questions[3].images[0].mime, 'image/png');
  assert.deepEqual(r.questions[3].options, ['Biển Đông', 'Vịnh Thái Lan', 'Biển Java', 'Biển Hoa Đông']);
  assert.ok(!r.questions[6].answer.guide.includes('HƯỚNG DẪN'));
  assert.equal(r.meta.title, 'Ôn tập khí hậu Việt Nam');
});

test('file mẫu danh sách lớp', async () => {
  const r = await parseRosterXlsx(read('mau_danh_sach_lop.xlsx'));
  assert.equal(r.rows.length, 3);
  assert.equal(r.rows[0].class_name, '8/6');
});

test('Excel báo lỗi đúng dòng', () => {
  const book = {
    sheetNames: ['CauHoi'],
    sheets: {
      CauHoi: [
        ['STT', 'Loại', 'Nội dung', 'A', 'B', 'C', 'D', 'Đáp án'],
        [1, 'TN', 'Câu tốt', 'x', 'y', 'z', 't', 'C'],
        [2, 'XYZ', 'Sai loại', '', '', '', '', ''],
        [3, 'TN', 'Thiếu đáp án', 'x', 'y', '', '', ''],
        [],
        [5, 'DS', 'Đ/S thiếu', 'a', 'b', 'c', 'd', 'Đ,S'],
        [6, 'TN', 'Đáp án E không có', 'x', 'y', 'z', 't', 'E'],
      ],
    },
  };
  const r = parseExerciseSheets(book);
  assert.equal(r.questions.length, 1);
  assert.deepEqual(r.errors.map((e) => e.where), ['Dòng 3', 'Dòng 4', 'Dòng 6', 'Dòng 7']);
  assert.match(r.errors[0].message, /Loại câu/);
});

test('Excel thiếu cột báo lỗi rõ', () => {
  const r = parseExerciseSheets({ sheetNames: ['Sheet1'], sheets: { Sheet1: [['a', 'b'], ['1', '2']] } });
  assert.equal(r.questions.length, 0);
  assert.match(r.errors[0].message, /Không tìm thấy bảng câu hỏi/);
});

test('đáp án Đúng/Sai nhiều cách viết', () => {
  const want = [true, false, true, true];
  for (const s of ['Đ,S,Đ,Đ', 'Đ S Đ Đ', 'ĐSĐĐ', 'Đúng, Sai, Đúng, Đúng', 'a-Đ; b-S; c-Đ; d-Đ', 'T F T T', 'd,s,d,d']) {
    assert.deepEqual(parseTfAnswer(s), want, s);
  }
  assert.equal(parseTfAnswer('Đ,S,Đ'), null);
  assert.deepEqual(parseShortAnswer('3,14 ~0,01'), { accepted: ['3,14'], tolerance: 0.01 });
});

test('Word: dấu * đánh dấu đáp án, tự nhận loại câu, tự luận có ý a) b)', () => {
  const P = (t) => ({ text: t, images: [] });
  const r = parseExerciseParagraphs([
    P('Môn: Toán | Bài: Phân số | Khối: 6'),
    P('Câu 1. Số nào lớn nhất?'),
    P('A. 1'), P('*B. 3'), P('C. 2'),
    P('Câu 2: Cho các ý:'), P('a) x'), P('b) y'), P('c) z'), P('d) t'), P('Đáp án: S, S, Đ, Đ'),
    P('Câu 3 [TL]. Giải bài toán:'), P('a) Tính tổng'), P('b) Tính hiệu'), P('Gợi ý chấm: mỗi ý 1 điểm'),
    P('Câu 4 (TLN). Kết quả 1,5 + 1,5 = ?'), P('Đáp án: 3'),
    P('Câu 5 [TN]. Chọn đáp án'), P('A. một B. hai'), P('C. ba D. bốn'), P('Đáp án: D'), P('Giải thích: vì vậy'), P('dòng giải thích 2'),
  ]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.meta.subject_name, 'Toán');
  assert.equal(r.questions[0].type, 'mcq');
  assert.equal(r.questions[0].answer, 1);
  assert.equal(r.questions[1].type, 'true_false');
  assert.equal(r.questions[2].type, 'essay');
  assert.match(r.questions[2].content, /a\) Tính tổng/);
  assert.equal(r.questions[3].type, 'short');
  assert.deepEqual(r.questions[4].options, ['một', 'hai', 'ba', 'bốn']);
  assert.equal(r.questions[4].explanation, 'vì vậy\ndòng giải thích 2');
});

test('Word dùng đánh số tự động A. B. C. D. vẫn đọc được', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'docx-'));
  const out = join(dir, 'auto.docx');
  execFileSync('python3', ['-c', `
from docx import Document
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
d = Document()
d.add_paragraph('Câu 1 [TN]. Thủ đô của Việt Nam?')
numbering = d.part.numbering_part.numbering_definitions._numbering
abs_ = OxmlElement('w:abstractNum'); abs_.set(qn('w:abstractNumId'), '90')
lvl = OxmlElement('w:lvl'); lvl.set(qn('w:ilvl'), '0')
for tag, val in [('w:start','1'),('w:numFmt','upperLetter'),('w:lvlText','%1.')]:
    e = OxmlElement(tag); e.set(qn('w:val'), val); lvl.append(e)
abs_.append(lvl); numbering.insert(0, abs_)
num = OxmlElement('w:num'); num.set(qn('w:numId'), '90')
a = OxmlElement('w:abstractNumId'); a.set(qn('w:val'), '90'); num.append(a); numbering.append(num)
for t in ['Huế','Hà Nội','Đà Nẵng','TP.HCM']:
    p = d.add_paragraph(t)
    pPr = p._p.get_or_add_pPr(); np_ = OxmlElement('w:numPr')
    il = OxmlElement('w:ilvl'); il.set(qn('w:val'),'0'); ni = OxmlElement('w:numId'); ni.set(qn('w:val'),'90')
    np_.append(il); np_.append(ni); pPr.append(np_)
d.add_paragraph('Đáp án: B')
d.save(${JSON.stringify(out)})
`]);
  const r = await parseExerciseDocx(readFileSync(out));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.questions[0].options, ['Huế', 'Hà Nội', 'Đà Nẵng', 'TP.HCM']);
  assert.equal(r.questions[0].answer, 1);
});

test('ghi Excel rồi đọc lại giữ nguyên tiếng Việt và số', async () => {
  const bytes = writeXlsx([{ name: 'Bảng điểm 8/6', rows: [['Họ và tên', 'Điểm'], ['Nguyễn Văn Ấn <&>', 8.25], ['Trần Bình', '']] }]);
  const book = await readXlsx(bytes);
  const rows = book.sheets[book.sheetNames[0]];
  assert.equal(book.sheetNames[0], 'Bảng điểm 8-6');
  assert.deepEqual(rows[1], ['Nguyễn Văn Ấn <&>', '8.25']);
  // file hợp lệ để openpyxl mở được
  const dir = mkdtempSync(join(tmpdir(), 'xlsx-'));
  writeFileSync(join(dir, 'a.xlsx'), bytes);
  const outp = execFileSync('python3', ['-c', `import openpyxl;wb=openpyxl.load_workbook(${JSON.stringify(join(dir, 'a.xlsx'))});ws=wb.active;print(ws['A2'].value, ws['B2'].value)`]).toString().trim();
  assert.equal(outp, 'Nguyễn Văn Ấn <&> 8.25');
});

test('danh sách lớp: Excel đổi 8/6 thành ngày -> sửa lại, Gmail sai báo lỗi', () => {
  const r = parseRosterSheets({
    sheetNames: ['DS'],
    sheets: { DS: [['STT', 'Lớp', 'Họ và tên', 'Gmail'], ['1', '45814', 'An', 'AN@Gmail.com'], ['2', '9/1', 'Bình', 'binh@'], ['3', '9/1', 'Cường', 'an@gmail.com']] },
  });
  assert.equal(r.rows[0].class_name, '6/6'); // 45814 = 6/6/2025
  assert.equal(r.rows[0].email, 'an@gmail.com');
  assert.equal(r.errors.length, 1);
  assert.ok(r.warnings.some((w) => w.includes('bị lặp')));
  assert.ok(r.warnings.some((w) => w.includes('ngày tháng')));
});
