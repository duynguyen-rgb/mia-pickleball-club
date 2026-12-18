/* Cầu nối tạm (18/12/2026): trang cũ còn trong bộ nhớ trình duyệt vẫn gọi pb.js — nạp 3 file mới thay thế.
   Xoá file này khi mọi máy đã chạy bản mới (sau khoảng 1 tuần). */
document.write('<link rel="stylesheet" href="assets/app.css?v=202612181755">'
  + '<script src="assets/js/pb-core.js?v=202612181755"><\/script><script src="assets/js/pb-ui.js?v=202612181755"><\/script><script src="assets/js/pb-auth.js?v=202612181755"><\/script>');
