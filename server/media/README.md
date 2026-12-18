# pickmedia — dịch vụ nhận ảnh / video của MIA Pickleball Club

Chạy trên máy chủ riêng ở `media.pick.mia.vn`. Web `pick.mia.vn` (GitHub Pages) tải tệp thẳng lên đây; đường dẫn tệp được ghi vào Google Sheet qua Apps Script.
Máy chủ này **tách hẳn** khỏi ONE / Odoo và mạng nội bộ.

## Cách chạy
1. Thành viên đã đăng nhập xin **vé tải lên** từ Apps Script (hạn vài phút, có chữ ký HMAC bằng `PICK_SECRET`).
2. Trình duyệt `POST /upload` (multipart: `ticket`, `file`). Dịch vụ kiểm vé, loại tệp, dung lượng, số lần tải.
3. Ảnh: xoay đúng chiều, bỏ dữ liệu vị trí, lưu bản 1600px và bản nhỏ 480px (JPG). Video: từ chối nếu dài quá `MAX_VIDEO_SEC`, nén về H.264 tối đa 1280px, cắt ảnh bìa.
4. Tệp nằm ở `MEDIA_DIR/<buổi>/<tên ngẫu nhiên>.jpg|mp4` (+ `_t.jpg`). Nginx phát ở `/media/…`.
5. Xoá: `POST /delete` với vé `del` do Apps Script cấp (Apps Script quyết ai được xoá).

Ai có đường dẫn tệp thì xem được (tên tệp ngẫu nhiên 24 ký tự, không liệt kê thư mục). Danh sách đường dẫn chỉ trả cho người đã đăng nhập web.

## IT cài đặt (Ubuntu 22.04 / 24.04)
```bash
sudo apt update && sudo apt install -y nginx ffmpeg certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
sudo useradd --system --home /srv/pickmedia --shell /usr/sbin/nologin pickmedia
sudo mkdir -p /srv/pickmedia/app /srv/pickmedia/media && sudo chown -R pickmedia: /srv/pickmedia

# chép 3 tệp server.js, package.json, package-lock.json vào /srv/pickmedia/app rồi:
cd /srv/pickmedia/app && sudo -u pickmedia npm ci --omit=dev
sudo -u pickmedia cp .env.example .env && sudo chmod 600 .env     # điền PICK_SECRET: openssl rand -hex 32

sudo cp pickmedia.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now pickmedia
sudo cp nginx.conf.example /etc/nginx/sites-available/media.pick.mia.vn
sudo ln -s /etc/nginx/sites-available/media.pick.mia.vn /etc/nginx/sites-enabled/
sudo certbot --nginx -d media.pick.mia.vn && sudo nginx -t && sudo systemctl reload nginx
curl https://media.pick.mia.vn/health        # phải ra {"ok":true}
```
Tường lửa: chỉ mở 80, 443; SSH chỉ cho IP văn phòng / VPN, đăng nhập bằng khoá.
Sao lưu `/srv/pickmedia/media` hằng ngày, cảnh báo khi ổ cứng quá 80%.

`PICK_SECRET` chỉ nằm trong `.env` trên máy chủ và trong phần cài đặt của Apps Script (`PICK_MEDIA_SECRET`). Không gửi qua chat nhóm, không đưa lên Git.

## Cập nhật bản mới
Chép `server.js` (và `package*.json` nếu đổi) vào `/srv/pickmedia/app`, chạy `npm ci --omit=dev` nếu đổi thư viện, rồi `sudo systemctl restart pickmedia`.
Xem nhật ký: `journalctl -u pickmedia -f`.
