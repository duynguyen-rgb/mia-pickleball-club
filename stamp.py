#!/usr/bin/env python3
"""Chạy trước mỗi lần đẩy: đóng dấu phiên bản mới vào mọi trang + version.txt để máy người dùng tự cập nhật ngay."""
import re, glob, time
V = time.strftime('%Y%m%d%H%M')
for f in glob.glob('*.html'):
    s = open(f, encoding='utf-8').read()
    s = re.sub(r"window\.PB_BUILD = '\d{12}'", "window.PB_BUILD = '%s'" % V, s)
    s = re.sub(r'pb\.js\?v=\d{12}', 'pb.js?v=' + V, s)
    open(f, 'w', encoding='utf-8').write(s)
open('version.txt', 'w').write(V + '\n')
print('phiên bản', V)
