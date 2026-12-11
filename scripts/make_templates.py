"""Tạo các file mẫu trong public/templates/ (chạy: python3 scripts/make_templates.py)."""
import io
import os
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from docx import Document
from docx.shared import Pt, Cm, RGBColor

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "templates")
os.makedirs(OUT, exist_ok=True)
HEAD_FILL = PatternFill("solid", fgColor="DCE6FF")
BOLD = Font(bold=True)

QUESTIONS = [
    (1, "TN", "Nước ta nằm trong đới khí hậu nào?", "Nhiệt đới gió mùa ẩm", "Ôn đới hải dương", "Cận nhiệt khô", "Hàn đới", "A",
     "Việt Nam nằm trong vùng nội chí tuyến, chịu ảnh hưởng của gió mùa."),
    (2, "DS", "Cho các nhận định về sông ngòi Việt Nam:", "a) Mạng lưới sông ngòi dày đặc", "b) Phần lớn là sông lớn, dài",
     "c) Chế độ nước theo mùa", "d) Hướng chảy chính là tây bắc – đông nam và vòng cung", "Đ,S,Đ,Đ",
     "Phần lớn sông nước ta là sông nhỏ, ngắn và dốc."),
    (3, "TLN", "Phần đất liền nước ta có diện tích khoảng bao nhiêu nghìn km²?", "", "", "", "", "331 | 331,2",
     "Diện tích phần đất liền khoảng 331 212 km²."),
    (4, "TN", "Giá trị của $\\frac{1}{2} + \\frac{1}{3}$ bằng", "$\\frac{2}{5}$", "$\\frac{5}{6}$", "$\\frac{1}{6}$", "$\\frac{2}{6}$", "B",
     "Quy đồng: $\\frac{3}{6} + \\frac{2}{6} = \\frac{5}{6}$."),
    (5, "TN", "Chất nào sau đây là nước?", "$\\ce{H2O}$", "$\\ce{CO2}$", "$\\ce{NaCl}$", "$\\ce{O2}$", "A", ""),
    (6, "TLN", "Tính $2^3 + \\sqrt{16}$", "", "", "", "", "12", ""),
    (7, "TL", "Trình bày đặc điểm khí hậu nhiệt đới gió mùa ẩm của nước ta.", "", "", "", "",
     "Nêu được: nhiệt độ cao, lượng mưa lớn, độ ẩm cao, gió mùa thay đổi theo mùa.", ""),
]


def style_header(ws, ncols):
    for c in range(1, ncols + 1):
        cell = ws.cell(row=1, column=c)
        cell.font = BOLD
        cell.fill = HEAD_FILL
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    ws.freeze_panes = "A2"


def make_exercise_xlsx():
    wb = Workbook()
    ws = wb.active
    ws.title = "ThongTin"
    ws.append(["Thông tin", "Giá trị"])
    ws.append(["Môn học", "Địa lí"])
    ws.append(["Tên bài tập", "Ôn tập: Khí hậu và sông ngòi Việt Nam"])
    ws.append(["Bài học", "Bài 5 – Khí hậu Việt Nam"])
    ws.append(["Khối", 8])
    ws.append(["Mô tả", "Các em đọc kĩ đề trước khi làm."])
    style_header(ws, 2)
    ws.column_dimensions["A"].width = 16
    ws.column_dimensions["B"].width = 50

    q = wb.create_sheet("CauHoi")
    header = ["STT", "Loại", "Nội dung", "A", "B", "C", "D", "Đáp án", "Giải thích", "Ảnh"]
    q.append(header)
    for row in QUESTIONS:
        q.append([row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], ""])
    style_header(q, len(header))
    widths = [6, 8, 45, 22, 22, 22, 22, 18, 40, 14]
    for i, w in enumerate(widths):
        q.column_dimensions[chr(65 + i)].width = w
    for r in q.iter_rows(min_row=2):
        for cell in r:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.number_format = "@"

    h = wb.create_sheet("HuongDan")
    lines = [
        ["HƯỚNG DẪN SOẠN ĐỀ BẰNG EXCEL"],
        [""],
        ["1. Sheet ThongTin: điền Môn học, Tên bài tập, Bài học, Khối."],
        ["2. Sheet CauHoi: mỗi dòng là một câu hỏi. Có thể xóa các câu ví dụ và thêm câu mới."],
        ["3. Cột Loại:  TN = trắc nghiệm   |   DS = đúng/sai 4 ý   |   TLN = trả lời ngắn   |   TL = tự luận"],
        ["4. Cột Đáp án:"],
        ["   • TN: ghi chữ cái đáp án đúng, ví dụ B"],
        ["   • DS: ghi 4 giá trị theo thứ tự a, b, c, d, ví dụ Đ,S,Đ,Đ  (Đ = Đúng, S = Sai)"],
        ["   • TLN: ghi đáp án; nhiều đáp án chấp nhận thì ngăn bằng dấu |  ví dụ: 331 | 331,2"],
        ["     Cho phép sai số thì thêm ~ và sai số ở cuối, ví dụ: 3,14 ~0,01"],
        ["   • TL: ghi gợi ý chấm (học sinh không thấy khi làm bài). Cô chấm tay trên web."],
        ["5. Câu DS: cột A, B, C, D là 4 ý a), b), c), d)."],
        ["6. Công thức toán: gõ giữa hai dấu $, ví dụ $x^2 + \\frac{1}{2}$. Công thức hóa: $\\ce{H2SO4}$"],
        ["7. Ảnh / bản đồ: ghi tên file ảnh vào cột Ảnh (ví dụ ban-do.png), khi tải đề lên web thì chọn kèm các file ảnh đó."],
        ["8. Thang điểm 10, chia đều cho các câu. Câu DS được điểm theo số ý đúng."],
    ]
    for l in lines:
        h.append(l)
    h["A1"].font = Font(bold=True, size=14, color="1D4ED8")
    h.column_dimensions["A"].width = 110
    wb.active = 1
    wb.save(os.path.join(OUT, "mau_de_bai_tap.xlsx"))


def make_roster_xlsx():
    wb = Workbook()
    ws = wb.active
    ws.title = "DanhSach"
    ws.append(["Lớp", "Họ và tên", "Gmail"])
    rows = [
        ("8/6", "Nguyễn Văn An", "an.nguyen@gmail.com"),
        ("8/6", "Trần Thị Bình", "binh.tran@gmail.com"),
        ("9/1", "Lê Minh Cường", "cuong.le@gmail.com"),
    ]
    for r in rows:
        ws.append(list(r))
    style_header(ws, 3)
    for r in ws.iter_rows(min_row=2, max_row=500, max_col=1):
        for cell in r:
            cell.number_format = "@"  # để Excel không đổi 8/6 thành ngày tháng
    ws.column_dimensions["A"].width = 10
    ws.column_dimensions["B"].width = 30
    ws.column_dimensions["C"].width = 34
    wb.save(os.path.join(OUT, "mau_danh_sach_lop.xlsx"))


def sample_map_png():
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (480, 300), (219, 234, 254))
    d = ImageDraw.Draw(img)
    d.polygon([(200, 20), (260, 40), (250, 110), (290, 170), (300, 240), (240, 280), (220, 230), (250, 170), (210, 110)], fill=(134, 239, 172), outline=(22, 101, 52))
    d.text((320, 130), "Biển Đông", fill=(30, 64, 175))
    d.text((20, 20), "Hình minh họa", fill=(15, 23, 42))
    b = io.BytesIO()
    img.save(b, "PNG")
    b.seek(0)
    return b


def make_exercise_docx():
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = "Times New Roman"
    st.font.size = Pt(13)

    def p(text, bold=False, color=None, italic=False):
        para = doc.add_paragraph()
        run = para.add_run(text)
        run.bold = bold
        run.italic = italic
        if color:
            run.font.color.rgb = RGBColor.from_string(color)
        return para

    p("Môn: Địa lí | Tên bài tập: Ôn tập khí hậu Việt Nam | Bài: Bài 5 – Khí hậu Việt Nam | Khối: 8", bold=True)
    p("")
    p("Câu 1 [TN]. Nước ta nằm trong đới khí hậu nào?")
    p("A. Nhiệt đới gió mùa ẩm")
    p("B. Ôn đới hải dương")
    p("C. Cận nhiệt khô")
    p("D. Hàn đới")
    p("Đáp án: A")
    p("Giải thích: Việt Nam nằm trong vùng nội chí tuyến, chịu ảnh hưởng của gió mùa.")
    p("")
    p("Câu 2 [DS]. Cho các nhận định về sông ngòi Việt Nam:")
    p("a) Mạng lưới sông ngòi dày đặc")
    p("b) Phần lớn là sông lớn, dài")
    p("c) Chế độ nước theo mùa")
    p("d) Hướng chảy chính là tây bắc – đông nam và vòng cung")
    p("Đáp án: Đ, S, Đ, Đ")
    p("")
    p("Câu 3 [TLN]. Phần đất liền nước ta có diện tích khoảng bao nhiêu nghìn km²?")
    p("Đáp án: 331 | 331,2")
    p("")
    p("Câu 4 [TN]. Quan sát hình bên dưới, vùng biển được ghi tên là")
    doc.add_picture(sample_map_png(), width=Cm(8))
    p("A. Biển Đông      B. Vịnh Thái Lan      C. Biển Java      D. Biển Hoa Đông")
    p("Đáp án: A")
    p("")
    p("Câu 5 [TN]. Giá trị của $\\frac{1}{2} + \\frac{1}{3}$ bằng")
    p("A. $\\frac{2}{5}$")
    p("B. $\\frac{5}{6}$")
    p("C. $\\frac{1}{6}$")
    p("D. $\\frac{2}{6}$")
    p("Đáp án: B")
    p("")
    p("Câu 6 [TN]. Chất nào sau đây là nước?")
    p("A. $\\ce{H2O}$     B. $\\ce{CO2}$     C. $\\ce{NaCl}$     D. $\\ce{O2}$")
    p("Đáp án: A")
    p("")
    p("Câu 7 [TL]. Trình bày đặc điểm khí hậu nhiệt đới gió mùa ẩm của nước ta.")
    p("Gợi ý chấm: Nêu được nhiệt độ cao, lượng mưa lớn, độ ẩm cao, gió mùa thay đổi theo mùa.")
    p("")
    p("———————— HƯỚNG DẪN (có thể xóa phần này) ————————", bold=True, color="1D4ED8")
    for line in [
        "• Mỗi câu bắt đầu bằng: Câu 1 [TN].   Loại: [TN] trắc nghiệm, [DS] đúng/sai, [TLN] trả lời ngắn, [TL] tự luận.",
        "• Phương án trắc nghiệm: A. B. C. D. — mỗi phương án một dòng, hoặc cùng một dòng cách nhau bằng khoảng trắng.",
        "• Câu đúng/sai: 4 ý a) b) c) d); dòng Đáp án ghi Đ hoặc S theo thứ tự, ví dụ Đ, S, Đ, Đ.",
        "• Trả lời ngắn: nhiều đáp án chấp nhận thì ngăn bằng dấu |   Cho phép sai số: thêm ~0,5 ở cuối.",
        "• Tự luận: dòng Gợi ý chấm (học sinh không thấy). Cô chấm tay trên web.",
        "• Giải thích: học sinh thấy sau khi nộp bài.",
        "• Ảnh, bản đồ: chèn ảnh (PNG/JPG) ngay dưới câu hỏi.",
        "• Công thức toán gõ giữa hai dấu $, ví dụ $x^2$ ; hóa học: $\\ce{H2SO4}$. Không dùng công cụ Equation của Word.",
        "• Nên gõ trực tiếp chữ A. B. C. D. thay vì dùng đánh số tự động.",
    ]:
        p(line, italic=True)
    doc.save(os.path.join(OUT, "mau_de_bai_tap.docx"))


if __name__ == "__main__":
    make_exercise_xlsx()
    make_roster_xlsx()
    make_exercise_docx()
    print("Đã tạo:", sorted(os.listdir(OUT)))
