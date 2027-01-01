/* Bài thử tự chốt buổi cuối ngày (autoCloseSessions): dựng lại phần chốt định hạng của bài 05, rồi thử hẹn giờ tự chốt.
 * Chạy: node tests/server/06-tu-chot.test.js */
/* Bài thử tính điểm theo bộ đáp số của đặc tả MIA Rating v1.0 (mục 7), sai số cho phép ±0,01.
 * Kiểm cả 2 bản công thức: máy chủ (apps-script/Code.gs) và trang web (assets/js/pb-core.js) phải ra cùng số.
 * Bậc dùng đúng như đặc tả: A = 1100, B = 1000, C = 900 (đặt qua tab config, không đổi mặc định của CLB).
 * Chạy: node tests/server/05-tinh-diem.test.js */
const path = require('path');
const { post, ctx, sheets, mkSheet, ok } = require('./harness')();
const PB = require(path.join(__dirname, '../../assets/js/pb-core.js'));
const near = (a, b, tol = 0.01) => typeof a === 'number' && Math.abs(a - b) <= tol;
const f2 = (x) => (typeof x === 'number' ? x.toFixed(2) : String(x));

/* ---------- 7.1 Kiểm tra tỷ số: 2 bản phải giống nhau và đúng đặc tả ---------- */
const good = [[11, 9], [11, 0], [9, 11], [12, 10], [14, 12], [15, 13]];
const bad = [[11, 10], [12, 11], [13, 10], [10, 8], [11, -1], [-1, 11], [11.5, 9], ['', 11], [null, 11], ['a', 11]];
good.forEach(([a, b]) => ok(ctx.validScore_(a, b) === true && PB.validScore(a, b) === true, `7.1 ${a}-${b} hợp lệ ở cả máy chủ và trang`));
bad.forEach(([a, b]) => ok(ctx.validScore_(a, b) === false && PB.validScore(a, b) === false, `7.1 ${a}-${b} bị chặn ở cả máy chủ và trang`));

/* ---------- Đối chiếu công thức E và Lõi giữa máy chủ và trang (2.000 trận ngẫu nhiên) ---------- */
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
let maxDiff = 0;
for (let i = 0; i < 2000; i++) {
  const ra = 600 + rnd() * 700, rb = 600 + rnd() * 700, C = 0.2 + rnd() * 0.8;
  const w = 11 + Math.floor(rnd() * 4), l = w === 11 ? Math.floor(rnd() * 10) : w - 2;
  const [sa, sb] = rnd() < 0.5 ? [w, l] : [l, w];
  maxDiff = Math.max(maxDiff, Math.abs(ctx.E_(ra, rb) - PB.E(ra, rb)), Math.abs(ctx.core_(ra, rb, sa, sb, C) - PB.core(ra, rb, sa, sb, C)));
}
ok(maxDiff < 1e-12, 'E và Lõi: máy chủ và trang ra cùng số trên 2.000 trận ngẫu nhiên (lệch lớn nhất ' + maxDiff + ')');

/* ---------- 7.2 Biến động khi chơi thật (C = 0,72, mỗi đội 2 người cùng điểm) ---------- */
const delta = (ra, rb, sa, sb, K, C) => { let d = ctx.core_(ra, rb, sa, sb, C); if (sa > sb && d < 0) d = 0; if (sb > sa && d > 0) d = 0; return K * d; };
[[925, 1100, 11, 8, 12, 7.35], [1100, 925, 9, 11, 12, -7.00], [1100, 925, 11, 3, 12, 3.02], [1100, 925, 11, 9, 12, 0.20],
 [925, 1100, 9, 11, 12, -0.20], [1000, 1000, 11, 7, 12, 4.33], [1000, 1000, 12, 10, 12, 3.55], [1000, 1000, 11, 0, 12, 9.00], [1000, 1000, 11, 7, 24, 8.67]]
  .forEach(([ra, rb, sa, sb, K, want]) => { const got = delta(ra, rb, sa, sb, K, 0.72); ok(near(got, want), `7.2 ${ra} gặp ${rb}, ${sa}-${sb}, K=${K}: ${f2(got)} (đáp số ${want})`); });

/* ---------- 7.3 Ghi thử 8 người 12 trận: chạy trọn đường chốt ghi thử trên Sheet giả ---------- */
const tiers = { An: 'A', 'Bình': 'A', 'Cường': 'B', 'Dũng': 'B', Em: 'B', Giang: 'C', Hoa: 'C', Khoa: 'C' };
const trial = [['An', 'Giang', 'Bình', 'Hoa', 11, 6], ['Cường', 'Dũng', 'Em', 'Khoa', 11, 9], ['An', 'Khoa', 'Cường', 'Em', 8, 11],
  ['Bình', 'Dũng', 'Giang', 'Hoa', 11, 4], ['An', 'Em', 'Bình', 'Giang', 12, 10], ['Cường', 'Hoa', 'Dũng', 'Khoa', 11, 7],
  ['An', 'Bình', 'Cường', 'Dũng', 11, 5], ['Em', 'Giang', 'Hoa', 'Khoa', 9, 11], ['Bình', 'Cường', 'An', 'Hoa', 11, 8],
  ['Dũng', 'Giang', 'Em', 'Khoa', 13, 11], ['An', 'Dũng', 'Bình', 'Em', 11, 9], ['Cường', 'Giang', 'Hoa', 'Khoa', 11, 3]];
const want73 = { An: 1111.1, 'Bình': 1096.1, 'Cường': 1022.1, 'Dũng': 1004.9, Em: 988.5, Giang: 904.0, Hoa: 892.7, Khoa: 880.7 };

sheets.members = mkSheet([['member_id', 'nickname', 'full_name', 'tier', 'photo_url', 'joined_date', 'active', 'note', 'gender'],
  ...Object.keys(tiers).map((n, i) => ['M' + String(i + 1).padStart(3, '0'), n, '', tiers[n], '', '', true, '', ''])]);
sheets.config = mkSheet([['key', 'value'], ['official_start', '2027-01-04'], ['tier_a_start', 1100], ['tier_b_start', 1000], ['tier_c_start', 900]]);
sheets.sessions = mkSheet([['session_id', 'date', 'start_time', 'end_time', 'phase', 'courts', 'status', 'closed_at', 'note'], ['2026-12-18', '', '', '', 'trial', '', 'open', '', '']]);
sheets.ratings = mkSheet([['session_id', 'nickname', 'phase', 'rating_before', 'rating_after', 'delta', 'games_total', 'wins_total', 'partners_total', 'season', 'season_rating', 'computed_at']]);
const mrow = (id, sid, k, m) => [id, sid, k, 1, m[0], m[1], m[2], m[3], m[4], m[5], 'played', 'x', '', 'OK', ''];
sheets.matches = mkSheet([sheets.matches.rows[0], ...trial.map((m, k) => mrow('t' + (k + 1), '2026-12-18', k + 1, m))]);

const admin = post({ action: 'set_pin', nickname: 'An', pin: '1234' }); post({ action: 'claim_admin', token: admin.token, admin_pin: '9999' });
const dry = post({ action: 'close_trial', token: admin.token, dry_run: true });
ok(dry.ok && near(dry.C, 1.0), '7.3 hệ số C = 1,00 (chạm biên trên, đúng cảnh báo đặc tả): ' + f2(dry.C));
ok(dry.c_at_bound === true, '7.3 báo C chạm biên để admin xem lại trước khi khoá');
Object.keys(want73).forEach((p) => { const x = (dry.players || []).find((y) => y.nickname === p); ok(x && near(x.start, want73[p], 0.06) && x.games === 6, `7.3 ${p}: ${x && f2(x.start)} (đáp số ${want73[p]}), ${x && x.games} trận`); });

/* Không phụ thuộc thứ tự nhập trận; điều kiện cân bằng của từng người bằng 0 */
const asM = (arr) => arr.map((m) => ({ A: [m[0], m[1]], B: [m[2], m[3]], sa: m[4], sb: m[5] }));
const prior = Object.fromEntries(Object.keys(tiers).map((p) => [p, { A: 1100, B: 1000, C: 900 }[tiers[p]]]));
const r1 = ctx.calibrate_(asM(trial), prior, 0.2, 1.0, 0.05);
let worst = 0;
for (let t = 0; t < 5; t++) {
  const sh = trial.slice(); for (let i = sh.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [sh[i], sh[j]] = [sh[j], sh[i]]; }
  const r2 = ctx.calibrate_(asM(sh), prior, 0.2, 1.0, 0.05);
  Object.keys(prior).forEach((p) => { worst = Math.max(worst, Math.abs(r1.R[p] - r2.R[p])); });
}
ok(worst < 1e-6, '7.3 đảo thứ tự 12 trận 5 lần vẫn ra cùng điểm (lệch lớn nhất ' + worst.toExponential(1) + ')');
const g = Object.fromEntries(Object.keys(prior).map((p) => [p, 0]));
asM(trial).forEach((m) => { const d = ctx.core_((r1.R[m.A[0]] + r1.R[m.A[1]]) / 2, (r1.R[m.B[0]] + r1.R[m.B[1]]) / 2, m.sa, m.sb, r1.C); m.A.forEach((p) => { g[p] += d; }); m.B.forEach((p) => { g[p] -= d; }); });
const bal = Math.max(...Object.keys(prior).map((p) => Math.abs(g[p] - 0.05 * (r1.R[p] - prior[p]))));
ok(bal < 1e-4, '7.3 điều kiện cân bằng của từng người bằng 0 (lệch lớn nhất ' + bal.toExponential(1) + ')');

const closed = post({ action: 'close_trial', token: admin.token, force: true });
const cfg = Object.fromEntries(sheets.config.rows.slice(1).map((r) => [r[0], r[1]]));
ok(closed.ok && near(+cfg.c_coef, 1.0) && cfg.trial_closed_at, 'Chốt ghi thử: ghi C vào config và đánh dấu đã chốt');
ok(sheets.ratings.rows.filter((r) => r[2] === 'trial').length === 8, 'Chốt ghi thử: ghi điểm khởi đầu 8 người vào tab ratings');
ok(/đã chốt/.test(post({ action: 'close_trial', token: admin.token, force: true }).error || ''), 'Chốt ghi thử lần 2 bị chặn');


/* ---------- Tự chốt buổi lúc 23:30 ngày 06/01 ---------- */
const RealDate = Date;
const fakeNow = new RealDate('2027-01-06T16:30:00Z');   // 23:30 giờ Việt Nam
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fakeNow.getTime()); } static now() { return fakeNow.getTime(); } }
ctx.Date = FakeDate;
const S = (id) => sheets.sessions.rows.find((r) => r[0] === id);
const planned = (id, sid, k, m) => [id, sid, k, 1, m[0], m[1], m[2], m[3], '', '', 'planned', 'x', '', '', ''];
sheets.sessions.rows.push(['2027-01-04', '', '', '', 'official', '', 'open', '', ''], ['2027-01-05', '', '', '', 'official', '', 'open', '', ''],
  ['2027-01-06', '', '', '', 'official', '', 'open', '', ''], ['2027-01-08', '', '', '', 'official', '', 'open', '', '']);
sheets.matches.rows.push(
  mrow('a1', '2027-01-04', 1, ['An', 'Hoa', 'Bình', 'Khoa', 11, 7]), mrow('a2', '2027-01-04', 2, ['Cường', 'Giang', 'Dũng', 'Em', 9, 11]),
  planned('a3', '2027-01-04', 3, ['An', 'Bình', 'Giang', 'Hoa']),
  planned('b1', '2027-01-05', 1, ['An', 'Hoa', 'Bình', 'Khoa']),
  mrow('c1', '2027-01-06', 1, ['An', 'Bình', 'Giang', 'Hoa', 11, 9]), mrow('c2', '2027-01-06', 2, ['Cường', 'Dũng', 'Em', 'Khoa', 11, 10]),
  mrow('d1', '2027-01-08', 1, ['An', 'Bình', 'Giang', 'Hoa', 11, 3]));
sheets.matches.rows.find((r) => r[0] === 'c2')[13] = 'Thắng phải cách 2 điểm';   // trận sai luật
const log1 = ctx.autoCloseSessions();
const ids = () => sheets.matches.rows.slice(1).map((r) => r[0]);
const rat = (sid) => sheets.ratings.rows.slice(1).filter((r) => r[0] === sid && r[2] === 'official');
ok(S('2027-01-04')[6] === 'closed' && rat('2027-01-04').length === 8, 'Tự chốt buổi 04/01 (2 trận hợp lệ), ghi điểm 8 người: ' + log1.join(' | '));
ok(!ids().includes('a3') && ids().includes('a1') && ids().includes('a2'), 'Bỏ trận đã ghép mà chưa đánh của buổi được chốt, giữ trận đã đánh');
ok(S('2027-01-05')[6] !== 'closed' && ids().includes('b1'), 'Buổi 05/01 không có trận có tỷ số: không chốt, không đụng trận chờ');
ok(S('2027-01-06')[6] !== 'closed' && rat('2027-01-06').length === 0 && /sai luật/.test(log1.join(' ')), 'Buổi 06/01 còn trận sai luật: không chốt, có ghi lý do');
ok(S('2027-01-08')[6] !== 'closed', 'Buổi sau hôm nay (08/01) không bị chốt');
// điểm tự chốt = điểm chốt tay: tính lại bằng tay theo công thức core_ với K 24 (mọi người dưới 10 trận)
const startR = {}; sheets.ratings.rows.slice(1).filter((r) => r[2] === 'trial').forEach((r) => { startR[r[1]] = +r[4]; });
const C = +Object.fromEntries(sheets.config.rows.slice(1).map((r) => [r[0], r[1]])).c_coef;
const RA = Object.assign({}, startR);
[['An', 'Hoa', 'Bình', 'Khoa', 11, 7], ['Cường', 'Giang', 'Dũng', 'Em', 9, 11]].forEach((m) => {
  let d = ctx.core_((RA[m[0]] + RA[m[1]]) / 2, (RA[m[2]] + RA[m[3]]) / 2, m[4], m[5], C);
  if (m[4] > m[5] && d < 0) d = 0; if (m[5] > m[4] && d > 0) d = 0;
  [m[0], m[1]].forEach((p) => { RA[p] += 24 * d; }); [m[2], m[3]].forEach((p) => { RA[p] -= 24 * d; });
});
const worstAuto = Math.max(...rat('2027-01-04').map((r) => Math.abs(+r[4] - RA[r[1]])));
ok(worstAuto < 0.01, 'Điểm tự chốt khớp công thức chốt tay (lệch lớn nhất ' + worstAuto.toFixed(4) + ')');
// sửa trận sai luật rồi chạy lại: chốt tiếp 06/01
sheets.matches.rows.find((r) => r[0] === 'c2')[13] = 'OK';
const log2 = ctx.autoCloseSessions();
ok(S('2027-01-06')[6] === 'closed' && rat('2027-01-06').length > 0, 'Sửa xong, lần tự chốt sau chốt tiếp buổi 06/01: ' + log2.join(' | '));
ok(ctx.autoCloseSessions().length === 0, 'Chạy lại lần nữa: không còn buổi nào cần chốt');
ctx.Date = RealDate;
