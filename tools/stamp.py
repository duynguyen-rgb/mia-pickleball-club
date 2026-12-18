#!/usr/bin/env python3
"""Chạy trước mỗi lần đẩy: đóng dấu phiên bản mới vào mọi trang (PB_BUILD + ?v= của file trong assets/) và version.txt,
để máy người dùng tự tải bản mới ngay (xem đoạn "Tự cập nhật" đầu mỗi trang)."""
import re, glob, time, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
V = time.strftime('%Y%m%d%H%M')
for f in glob.glob('*.html') + ['pb.js']:  # pb.js: cầu nối tạm cho trang cũ, xoá sau khoảng 1 tuần
    if not os.path.exists(f): continue
    s = open(f, encoding='utf-8').read()
    s = re.sub(r"window\.PB_BUILD = '\d{12}'", "window.PB_BUILD = '%s'" % V, s)
    s = re.sub(r'(assets/[\w./-]+\.(?:js|css))\?v=\d{12}', r'\1?v=' + V, s)
    open(f, 'w', encoding='utf-8').write(s)
open('version.txt', 'w').write(V + '\n')
print('phiên bản', V)
