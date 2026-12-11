# 📚 Bài tập trực tuyến – THCS Phan Đình Phùng

Web app giao bài tập và **tự chấm điểm** cho học sinh. App chạy miễn phí trên Cloudflare (Workers + D1), học sinh đăng nhập bằng Gmail.

**Chức năng chính**

- Nhiều môn học, cô tự thêm/sửa (tên, màu, biểu tượng).
- 4 dạng câu: Trắc nghiệm · Đúng/Sai 4 ý · Trả lời ngắn · Tự luận (cô chấm tay).
- Nhập đề từ **Excel** hoặc **Word** theo mẫu. Có xem trước, báo lỗi đúng dòng/câu.
- Hiển thị ảnh, bản đồ, công thức toán (`$x^2$`) và công thức hóa (`$\ce{H2O}$`).
- Giao bài theo lớp: giờ mở/đóng, giới hạn số lần làm, trộn câu và trộn đáp án.
- Học sinh nộp bài là xem ngay điểm, đáp án và giải thích. Bài làm tự lưu nháp.
- Cô xem bảng điểm từng lớp, **xuất Excel**, xem phân tích câu sai nhiều và lịch sử từng học sinh.

---

## Cách đưa app lên mạng (làm một lần)

### Bước 1 – Tạo cơ sở dữ liệu D1

1. Đăng nhập **dash.cloudflare.com**.
2. Ở menu trái, chọn **Storage & Databases → D1 SQL Database → Create Database**.
3. Đặt tên **`bai-tap-db`** rồi bấm **Create**.
4. Sao chép dòng **Database ID** (dạng `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`).

Cô **không cần** tạo bảng. App tự tạo bảng ở lần chạy đầu tiên.

### Bước 2 – Sửa file `wrangler.toml`

Mở file `wrangler.toml` và sửa 3 chỗ:

| Dòng | Điền |
|---|---|
| `database_id = "DIEN_DATABASE_ID_VAO_DAY"` | Database ID ở Bước 1 |
| `GOOGLE_CLIENT_ID = "DIEN_CLIENT_ID_VAO_DAY..."` | Client ID tạo trong Google Cloud |
| `ADMIN_EMAIL = "gmail-cua-co@gmail.com"` | Gmail của cô (tài khoản giáo viên) |

> Nên để kho GitHub ở chế độ **Private**, vì file này có Gmail của cô.

### Bước 3 – Đưa mã lên GitHub

1. Trên **github.com**, bấm **New repository**, đặt tên ví dụ `bai-tap-app`, chọn **Private**, rồi bấm **Create**.
2. Bấm **uploading an existing file** và kéo thả **toàn bộ nội dung** thư mục `bai-tap-app`, gồm `public`, `worker`, `wrangler.toml`, `package.json`… Không kéo thư mục `node_modules` nếu có.
3. Bấm **Commit changes**.

### Bước 4 – Kết nối GitHub với Cloudflare

1. Trong Cloudflare, chọn **Workers & Pages → Create → Import a repository**.
2. Kết nối tài khoản GitHub và chọn kho `bai-tap-app`.
3. **Build command:** để trống. **Deploy command:** `npx wrangler deploy`
4. Bấm **Deploy**. Đợi 1–2 phút, Cloudflare sẽ cấp địa chỉ dạng `https://bai-tap-phan-dinh-phung.<ten-cua-co>.workers.dev`.

Từ giờ, mỗi lần sửa file trên GitHub, Cloudflare sẽ **tự cập nhật** web.

### Bước 5 – Khai báo địa chỉ web với Google

Trong **Google Cloud Console → Google Auth Platform**:

1. **Clients** → mở client của app → **Authorized JavaScript origins** → thêm địa chỉ `https://...workers.dev` ở Bước 4 → **Save**.
2. **Branding** → điền **Application home page** (chính địa chỉ đó) → **Save**.
3. **Audience** → bấm **Publish app** để mọi học sinh đăng nhập được.

Khi đang ở chế độ *Testing*, chỉ những Gmail có trong danh sách *Test users* mới đăng nhập được.

### Bước 6 – Bắt đầu dùng

1. Mở địa chỉ web và đăng nhập bằng Gmail đã điền ở `ADMIN_EMAIL`.
2. Vào **Lớp & học sinh → Tải danh sách lớp**. Dùng file mẫu `mau_danh_sach_lop.xlsx` (cột Lớp | Họ và tên | Gmail).
3. Vào **Bài tập → Tạo bài tập mới**, chọn file đề Excel/Word theo mẫu, xem trước rồi **Lưu**.
4. Mở bài tập, bấm **Giao bài**, chọn lớp, giờ mở/đóng và số lần làm.
5. Gửi địa chỉ web cho học sinh.

---

## Soạn đề

Các file mẫu nằm trong `public/templates/` (cũng tải được ngay trên web).

**Excel** (`mau_de_bai_tap.xlsx`): sheet *CauHoi*, mỗi dòng là một câu.

| Loại | Cột A–D | Cột Đáp án |
|---|---|---|
| `TN` trắc nghiệm | 4 phương án | `B` |
| `DS` đúng/sai | 4 ý a, b, c, d | `Đ,S,Đ,Đ` |
| `TLN` trả lời ngắn | — | `331 \| 331,2` (thêm `~0,5` nếu cho phép sai số) |
| `TL` tự luận | — | gợi ý chấm |

Cột **Ảnh** ghi tên file ảnh. Khi tải đề lên, cô chọn file Excel **cùng với** các file ảnh.

**Word** (`mau_de_bai_tap.docx`):

```
Câu 1 [TN]. Nội dung câu hỏi
A. ...   B. ...   C. ...   D. ...
Đáp án: B
Giải thích: ...
```

- Ảnh chèn ngay dưới câu hỏi.
- Dòng kẻ `-----` đánh dấu hết đề.
- Công thức gõ giữa `$...$`. Không dùng công cụ Equation của Word.

**Thang điểm:** 10 điểm chia đều cho các câu. Câu Đúng/Sai được điểm theo số ý đúng (đúng 3/4 ý được 3/4 số điểm của câu).

---

## Ghi chú kỹ thuật

- Ảnh lưu thẳng trong D1, không cần bật R2. Muốn dùng R2 thì làm theo phần cuối `wrangler.toml`.
- Mọi kiểm tra quan trọng đều chạy ở máy chủ: đề gửi cho học sinh **không chứa đáp án**, và máy chủ kiểm tra hạn nộp, số lượt làm, quyền xem bài. Bài đang làm dở khi hết hạn sẽ tự nộp phần đã lưu.
- Chạy thử trên máy: `npm install`, rồi `npx wrangler dev`, mở `http://localhost:8787`. Nhớ thêm địa chỉ này vào *Authorized JavaScript origins*.
- Kiểm thử: `npm test` (chấm điểm, nhập file, phân quyền, luồng làm bài).

### Cấu trúc thư mục

```
worker/        Máy chủ (Cloudflare Worker): API, đăng nhập Google, chấm điểm
public/        Giao diện web (HTML/CSS/JS, không cần build)
  lib/         Đọc Excel/Word, quy tắc câu hỏi (dùng chung với máy chủ)
  templates/   File mẫu đề và danh sách lớp
migrations/    Cấu trúc CSDL (để tham khảo)
tests/         Kiểm thử tự động
```
