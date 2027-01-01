/* Bài thử Bảng tin (bài đăng, tim, bình luận, vé tải tệp). Chạy: node tests/server/07-bang-tin.test.js */
const crypto = require('crypto');
const { post, ctx, sheets, props, ok } = require('./harness')();
const get = (q) => JSON.parse(ctx.doGet({ parameter: q }).t);
// Utilities đủ cho phần ký vé (harness chung chưa có)
ctx.Utilities.newBlob = (s) => ({ getBytes: () => [...Buffer.from(String(s), 'utf8')] });
ctx.Utilities.computeHmacSha256Signature = (v, k) => [...crypto.createHmac('sha256', Buffer.from(k)).update(Buffer.from(v)).digest()];
ctx.Utilities.base64EncodeWebSafe = (s) => Buffer.from(typeof s === 'string' ? s : Buffer.from(s)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const tA = post({ action: 'set_pin', nickname: 'Tôm', pin: '1234' }).token; post({ action: 'claim_admin', token: tA, admin_pin: '9999' });
const tB = post({ action: 'set_pin', nickname: 'Kem', pin: '1234' }).token;
sheets.sessions.rows.push(['2027-01-04', '', '', '', 'official', '', 'open', '', '']);
// chưa bật: ẩn, không tạo tab
const off = get({ action: 'feed', token: tB });
ok(off.ok && off.host === '' && off.posts.length === 0 && !sheets.posts, 'Chưa có media_host: bảng tin trả rỗng, không tạo tab');
ok(/chưa được bật/.test(post({ action: 'media_ticket', token: tB, session_id: '2027-01-04' }).error || ''), 'Chưa bật thì không cấp vé tải tệp');
sheets.config.rows.push(['media_host', 'https://media.pick.mia.vn/']);
ok(/chưa được bật/.test(post({ action: 'media_ticket', token: tB, session_id: '2027-01-04' }).error || ''), 'Có media_host mà thiếu khoá bí mật: không cấp vé');
props.PICK_MEDIA_SECRET = 'khoa-thu';
const tk = post({ action: 'media_ticket', token: tB, session_id: '2027-01-04' });
const [p64, mac] = String(tk.ticket || '').split('.');
const payload = JSON.parse(Buffer.from(p64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
ok(tk.ok && payload.act === 'up' && payload.nick === 'Kem' && payload.sid === '2027-01-04' && mac === crypto.createHmac('sha256', 'khoa-thu').update(JSON.stringify(payload)).digest('hex'), 'Vé tải tệp ký đúng (HMAC), ghi người và buổi');
ok(/Không có buổi/.test(post({ action: 'media_ticket', token: tB, session_id: '2027-02-30' }).error || ''), 'Buổi không có thật thì không cấp vé');
ok(!post({ action: 'media_ticket', session_id: '2027-01-04' }).ok, 'Chưa đăng nhập thì không cấp vé');
// đăng bài
const P = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const c1 = post({ action: 'post_create', token: tB, session_id: '2027-01-04', caption: ' Tối nay vui ', items: [{ path: '2027-01-04/' + P + '.jpg' }, { path: '2027-01-04/' + P.replace(/a/g, 'b') + '.mp4', dur: 12.4 }] });
ok(c1.ok && c1.post.by === 'Kem' && c1.post.caption === 'Tối nay vui' && c1.post.items[1].kind === 'video' && c1.post.items[1].dur === 12 && c1.post.items[0].url === 'https://media.pick.mia.vn/media/2027-01-04/' + P + '.jpg', 'Đăng bài 2 tệp: đúng người, chú thích, video, đường dẫn');
ok(/không hợp lệ/.test(post({ action: 'post_create', token: tB, session_id: '2027-01-04', items: [{ path: '2027-01-05/' + P + '.jpg' }] }).error || ''), 'Tệp khác ngày buổi thì chặn');
ok(/không hợp lệ/.test(post({ action: 'post_create', token: tB, session_id: '2027-01-04', items: [{ path: '../x.jpg' }] }).error || ''), 'Đường dẫn lạ thì chặn');
ok(/1 đến 10/.test(post({ action: 'post_create', token: tB, session_id: '2027-01-04', items: [] }).error || ''), 'Bài không có tệp thì chặn');
const id = c1.post.id;
// tim, bình luận
post({ action: 'post_like', token: tB, post_id: id, on: true }); post({ action: 'post_like', token: tA, post_id: id, on: true }); post({ action: 'post_like', token: tB, post_id: id, on: true });
let f = get({ action: 'feed', token: tA }).posts[0];
ok(f.likes.length === 2, 'Tim 2 người, bấm lại không nhân đôi: ' + f.likes.join(','));
post({ action: 'post_like', token: tB, post_id: id, on: false });
ok(get({ action: 'feed', token: tA }).posts[0].likes.join() === 'Tôm', 'Bỏ tim');
const cm1 = post({ action: 'comment_add', token: tB, post_id: id, text: '  Đẹp quá  ' });
const cm2 = post({ action: 'comment_add', token: tA, post_id: id, text: 'x'.repeat(400) });
ok(cm1.ok && cm1.comment.text === 'Đẹp quá' && cm2.comment.text.length === 300, 'Bình luận: cắt khoảng trắng, tối đa 300 ký tự');
ok(/trống/.test(post({ action: 'comment_add', token: tB, post_id: id, text: '   ' }).error || ''), 'Bình luận trống thì chặn');
ok(/người viết hoặc admin/.test(post({ action: 'comment_delete', token: tB, comment_id: cm2.comment.id }).error || ''), 'Không xoá được bình luận người khác');
ok(post({ action: 'comment_delete', token: tA, comment_id: cm1.comment.id }).ok && get({ action: 'feed', token: tA }).posts[0].comments.length === 1, 'Admin xoá được bình luận người khác');
// xoá bài
const c2 = post({ action: 'post_create', token: tA, session_id: '2027-01-04', items: [{ path: '2027-01-04/' + P.replace(/a/g, 'c') + '.jpg' }] });
ok(/người đăng hoặc admin/.test(post({ action: 'post_delete', token: tB, post_id: c2.post.id }).error || ''), 'Thành viên không xoá được bài người khác');
const d1 = post({ action: 'post_delete', token: tB, post_id: id });
ok(d1.ok && d1.tickets.length === 2 && !get({ action: 'feed', token: tA }).posts.some((p) => p.id === id), 'Người đăng xoá bài của mình, nhận 2 vé xoá tệp');
ok(!sheets.likes.rows.slice(1).some((r) => r[0] === id) && !sheets.comments.rows.slice(1).some((r) => r[1] === id), 'Xoá bài dọn luôn tim và bình luận của bài');
ok(!get({ action: 'feed' }).ok, 'Chưa đăng nhập thì không xem được bảng tin');
