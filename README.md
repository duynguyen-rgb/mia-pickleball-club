# MIA Pickleball Club — pick.mia.vn

Web nội bộ của CLB Pickleball MIA.vn: đăng ký đi đánh, ghép trận, nhập tỷ số, xếp hạng theo luật MIA Rating v1.0.
Web tĩnh trên GitHub Pages, dữ liệu ở Google Sheet "MIA Pickleball Club - Database", đọc/ghi qua Apps Script.

## Cấu trúc

```
index.html        Trang chủ: buổi tới, đăng ký đi, đường đua ghi thử / top 3
ghithu.html       Ghi thử: Hôm nay · Lịch trận (ghép sẵn) · Tiến độ hoàn thành
xephang.html      Xếp hạng (sau khi hoàn thành ghi thử)
buoi.html         Lịch sử từng buổi
thanhvien.html    Thành viên: danh sách, hồ sơ; admin thêm / sửa / cho nghỉ / cho quay lại
luat.html         Luật chơi và cách tính điểm
admin.html        Chơi thật: trận gợi ý, nhập tỷ số, thêm trận tự chọn, chốt / mở lại buổi (cùng bố cục với Ghi thử)

assets/app.css    Bộ màu chung (đổi màu ở đây) và phần giao diện giống nhau giữa các trang. Nạp TRƯỚC <style> của trang.
assets/match.css  Giao diện chung của 2 trang nhập trận (ghithu.html, admin.html), thay cho <style> riêng.
assets/pb.css     Giao diện các phần dùng chung trong assets/js. Nạp SAU <style> của trang.
assets/js/pb-core.js   Luật tính điểm, ngày, dựng mô hình dữ liệu, menu dưới, tải / gửi lên Apps Script
assets/js/pb-ui.js     Hàm giao diện dùng chung (PB.ui: $, esc, toast, avatar…) và hộp xác nhận PB.ask()
assets/js/pb-auth.js   Đăng nhập, trang chọn tên + xin vào CLB, Thông tin của tôi, thanh báo cho admin
assets/js/pb-match.js  Phần dùng chung của 2 trang nhập trận: kiểm tỷ số, tự lưu, điểm danh, hộp nhập tỷ số, xin quyền admin
assets/js/pages/       Code riêng của từng trang, trùng tên trang (index.js cho index.html…)
assets/logo-chu.svg

apps-script/Code.gs    Cổng đọc/ghi Google Sheet (dán vào Apps Script của Sheet). Mục lục ở đầu file.
tests/                 Bài thử: server/ (Apps Script, Sheet giả), web/ (code dùng chung của trang); chạy bằng tests/run.sh
tools/stamp.py         Đóng dấu phiên bản trước mỗi lần đẩy
version.txt, CNAME
```

Mỗi trang nạp theo thứ tự: `app.css` → `<style>` riêng của trang → `pb.css`; rồi `pb-core.js` → `pb-ui.js` → `pb-auth.js` → `assets/js/pages/<trang>.js`.
Mọi hàm dùng chung nằm trong `window.PB`; trang chỉ giữ phần riêng của mình.
Màu: dùng biến trong `app.css` (`var(--lime)`, `var(--sub)`…), không viết mã màu cứng vào CSS của trang. Ngoại lệ có chủ đích: `pb.css` (hộp thoại, màn chọn tên luôn nền tối kể cả khi trang Xếp hạng bật giao diện sáng) và bảng màu ảnh đại diện / pháo hoa trong JS.

## Quy trình sửa

1. Sửa code, chạy thử trên bản demo, CEO duyệt.
2. `python3 tools/stamp.py` — đóng dấu phiên bản mới vào mọi trang và `version.txt`.
   Trình duyệt đang mở web sẽ tự tải bản mới trong vòng 2 phút (đoạn "Tự cập nhật" đầu mỗi trang).
3. `git push` — trên máy làm việc có hook chạy toàn bộ bài thử trước, không đạt thì không cho đẩy.

## Apps Script

Mở Sheet → Tiện ích mở rộng → Apps Script → dán `apps-script/Code.gs` → Lưu → Triển khai → Quản lý các tùy chọn triển khai →
sửa → Phiên bản mới → Triển khai. Địa chỉ web app giữ nguyên, không phải sửa web.

Thuộc tính tập lệnh (Cài đặt dự án → Thuộc tính tập lệnh), không bao giờ để trong mã:
- `ADMIN_PIN`: mã quản trị gốc, dùng để nhận quyền admin lần đầu hoặc khôi phục.
- `TOKEN_SECRET`: tự tạo lần đầu, dùng ký phiên đăng nhập. Đổi giá trị này thì mọi máy phải đăng nhập lại.

Tab của Sheet: `members`, `sessions`, `attendance`, `matches`, `ratings`, `pool`, `config`, `auth` (mã đã băm), `photos`, `join_requests`.

## Bài thử

Chạy tất cả: `bash tests/run.sh` (dữ liệu giả, không cần mạng).
- `tests/server/`: Apps Script chạy trong Node với Sheet giả. `05-tinh-diem` kiểm thuật toán theo **bộ đáp số mục 7 của đặc tả MIA Rating v1.0** (tỷ số, biến động, chốt ghi thử, chơi thật, sửa trận, điểm mùa) và đối chiếu công thức giữa máy chủ và trang. Sửa luật tính điểm mà bài này lỗi thì dừng lại hỏi CEO.
- `tests/web/`: code dùng chung của trang (hạn chờ mạng, thử lại khi đọc, không tự gửi lại khi ghi).
- Giao diện: chạy bằng trình duyệt tự động trên bản demo có dữ liệu giả gồm họ tên thật nên **để ngoài kho** (kho này công khai).
