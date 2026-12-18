# MIA Pickleball Club — pick.mia.vn

Web nội bộ của CLB Pickleball MIA.vn: đăng ký đi đánh, ghép trận, nhập tỷ số, xếp hạng theo luật MIA Rating v1.0.
Web tĩnh trên GitHub Pages, dữ liệu ở Google Sheet "MIA Pickleball Club - Database", đọc/ghi qua Apps Script.

## Cấu trúc

```
index.html        Trang chủ: buổi tới, báo đi / nghỉ, đường đua định hạng hoặc bục top 3, vua thắng 5 buổi gần nhất
ghithu.html       Định hạng: Hôm nay · Lịch trận (ghép sẵn) · Tiến độ hoàn thành
xephang.html      Xếp hạng: bục top 3 + các hạng tiếp theo, bảng Trình độ / Mùa
buoi.html         Buổi chơi: buổi kế tiếp (báo đi / nghỉ), lịch sử từng buổi
thanhvien.html    Thành viên: danh sách, hồ sơ; admin thêm / sửa / cho nghỉ / cho quay lại
luat.html         Luật chơi và cách tính điểm
admin.html        Chơi thật: trận gợi ý, nhập tỷ số, thêm trận tự chọn, chốt / mở lại buổi (cùng bố cục với Định hạng)

assets/app.css         Giao diện dùng chung mọi trang: bộ màu (đổi màu ở đây), thanh trên cùng, menu dưới, thông báo,
                       bố cục máy tính, phần do assets/js dựng (chọn tên, hồ sơ, hộp xác nhận, tấm trượt), bục top 3, tiện ích nhỏ
assets/css/<trang>.css Giao diện riêng từng trang (index.css cho index.html…); match.css dùng chung cho ghithu.html và admin.html
assets/js/pb-core.js   Luật tính điểm, ngày, dựng mô hình dữ liệu, menu dưới, tải / gửi lên Apps Script
assets/js/pb-ui.js     Giao diện dùng chung (PB.ui): $, esc, toast, avatar, tên thứ, thanh trên cùng, bục top 3, pháo hoa,
                       tấm trượt, hộp xác nhận PB.ask(); đăng ký đi / nghỉ (PB.attend) dùng chung Trang chủ và Buổi chơi
assets/js/pb-auth.js   Đăng nhập, trang chọn tên + xin vào CLB, Thông tin của tôi, thanh báo cho admin
assets/js/pb-match.js  Phần dùng chung của 2 trang nhập trận: kiểm tỷ số, tự lưu, tự tải lại, điểm danh, hộp nhập tỷ số, xin quyền admin
assets/js/pages/       Code riêng của từng trang, trùng tên trang (index.js cho index.html…)
assets/logo-chu.svg
pb.js                  Cầu nối tạm cho trang cũ còn trong bộ nhớ trình duyệt, xoá sau khoảng 25/12/2026

apps-script/Code.gs    Cổng đọc/ghi Google Sheet (dán vào Apps Script của Sheet). Mục lục ở đầu file.
tests/                 Bài thử: server/ (Apps Script, Sheet giả), web/ (code dùng chung của trang); chạy bằng tests/run.sh
tools/stamp.py         Đóng dấu phiên bản trước mỗi lần đẩy
version.txt, CNAME
```

Mỗi trang nạp theo thứ tự: `app.css` → `css/<trang>.css`; rồi `pb-core.js` → `pb-ui.js` → `pb-auth.js` (→ `pb-match.js` ở 2 trang nhập trận) → `assets/js/pages/<trang>.js`.
Mọi hàm dùng chung nằm trong `window.PB`; trang chỉ giữ phần riêng của mình. Thứ gì dùng ở từ 2 trang trở lên thì đưa vào file dùng chung.

Quy ước:
- Màu: dùng biến trong `app.css` (`var(--lime)`, `var(--sub)`…), không viết mã màu cứng vào CSS của trang. Ngoại lệ có chủ đích: bảng màu ảnh đại diện / pháo hoa / bục top 3.
- Không viết `style=""` thẳng trong code trang, trừ giá trị tính lúc chạy (độ rộng thanh, màu theo điểm…). Kiểu lặp lại thì dùng tiện ích nhỏ trong `app.css` (`m0`, `mt8`, `tc`, `c-sub`…) hoặc thêm lớp vào CSS của trang.
- Ảnh đại diện luôn vẽ bằng `PB.ui.avatar(M, tên)`: ảnh lỗi tự hiện chữ viết tắt.
- Thanh trên cùng luôn là `PB.ui.TOPBAR` (hoặc cùng HTML đó ở trang tĩnh); `pb-auth.js` gắn nút tài khoản vào `.pbTop`.
- Tên thứ trong tuần lấy từ `PB.ui.DOW` / `PB.ui.DOW_LONG` ("Thứ Hai"…).

## Quy trình sửa

1. Sửa code, chạy thử trên bản demo, CEO duyệt.
2. `python3 tools/stamp.py` — đóng dấu phiên bản mới vào mọi trang và `version.txt`.
   Trình duyệt đang mở web sẽ tự tải bản mới trong vòng 2 phút (đoạn "Tự cập nhật" đầu mỗi trang).
3. `git push`. Bài thử chỉ chạy khi CEO yêu cầu, và luôn hỏi trước khi chạy nếu đụng tính điểm, chốt buổi hoặc Apps Script.

## Apps Script

Web app cài "chạy dưới tên người triển khai". Từ 18/12/2026 người triển khai là tài khoản riêng **info@mia.vn**
(chỉ được chia sẻ Sheet CLB, đã cấp quyền cho script). Ai triển khai bằng tài khoản khác thì web app chạy dưới tên tài khoản đó:
tài khoản đó phải có quyền sửa Sheet và đã chạy `doGet` một lần trong trình soạn thảo để cấp quyền, nếu không cả web báo lỗi.

**Cách chính: `clasp`** (công cụ dòng lệnh của Google), đăng nhập bằng info@mia.vn với 3 quyền tối thiểu
(sửa code Apps Script, tạo bản triển khai, cập nhật web app). Thư mục `clasp` và mã dự án để **ngoài kho** (kho công khai).

```
cp apps-script/Code.gs <thư mục clasp>/Mã.js        # tên file trên máy chủ là "Mã"
cd <thư mục clasp> && clasp push
clasp redeploy <mã triển khai trong assets/js/pb-core.js> -d "vNN - nội dung"   # tạo phiên bản mới, địa chỉ web app giữ nguyên
clasp pull   # khi cần kiểm bản đang chạy có khớp kho không (so mã băm Mã.js với apps-script/Code.gs)
```

**Cách dự phòng: trình duyệt.** Mở Apps Script bằng info@mia.vn (thêm `?authuser=info@mia.vn` vào đường dẫn nếu trình duyệt đăng nhập nhiều tài khoản)
→ dán `apps-script/Code.gs` → Lưu → Triển khai → Quản lý các tùy chọn triển khai → sửa → Phiên bản mới → Triển khai.

Thu hồi `clasp`: trang quản lý bảo mật của tài khoản info@mia.vn → bỏ quyền của "clasp", hoặc bỏ chia sẻ Sheet cho info@.

Thuộc tính tập lệnh (Cài đặt dự án → Thuộc tính tập lệnh), không bao giờ để trong mã:
- `ADMIN_PIN`: mã quản trị gốc, dùng để nhận quyền admin lần đầu hoặc khôi phục.
- `TOKEN_SECRET`: tự tạo lần đầu, dùng ký phiên đăng nhập. Đổi giá trị này thì mọi máy phải đăng nhập lại.

Tab của Sheet: `members`, `sessions`, `attendance`, `matches`, `ratings`, `pool`, `config`, `auth` (mã đã băm), `photos`, `join_requests`.

## Bài thử

Chạy tất cả: `bash tests/run.sh` (dữ liệu giả, không cần mạng).
- `tests/server/`: Apps Script chạy trong Node với Sheet giả. `05-tinh-diem` kiểm thuật toán theo **bộ đáp số mục 7 của đặc tả MIA Rating v1.0** (tỷ số, biến động, chốt định hạng, chơi thật, sửa trận, điểm mùa) và đối chiếu công thức giữa máy chủ và trang. Sửa luật tính điểm mà bài này lỗi thì dừng lại hỏi CEO.
- `tests/web/`: code dùng chung của trang (hạn chờ mạng, thử lại khi đọc, không tự gửi lại khi ghi).
- Giao diện: chạy bằng trình duyệt tự động trên bản demo có dữ liệu giả gồm họ tên thật nên **để ngoài kho** (kho này công khai).
