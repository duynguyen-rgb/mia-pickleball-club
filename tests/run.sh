#!/bin/bash
# Chạy toàn bộ bài thử: tests/server (Apps Script trong Node, Sheet giả) và tests/web (code dùng chung của trang).
# Không cần mạng. Thoát mã 1 nếu có bài lỗi.
cd "$(dirname "$0")" || exit 1
bad=0
for f in server/*.test.js web/*.test.js; do
  out=$(node "$f" 2>&1); p=$(grep -c '^PASS' <<<"$out"); x=$(grep -c '^FAIL\|Error' <<<"$out")
  echo "$f: $p đạt, $x lỗi"; [ "$x" != 0 ] && { grep 'FAIL\|Error' <<<"$out"; bad=1; }
done
exit $bad
