/* Bài thử phía trang: gọi máy chủ khi mạng chậm / mất mạng (assets/js/pb-core.js).
 * Đọc: hết hạn chờ hoặc mất mạng thì tự thử lại đúng 1 lần. Ghi: không tự thử lại, báo "có thể máy chủ vẫn đã nhận".
 * Chạy: node tests/web/01-goi-may-chu.test.js */
const path = require('path');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const PB = require(path.join(__dirname, '../../assets/js/pb-core.js'));
PB.session = () => ({ nick: 'Tôm', token: 't' }); PB.clearSession = () => {}; PB.gate = () => {};
PB.NET.readMs = 50; PB.NET.writeMs = 80;

/* fetch giả: mỗi lần gọi lấy kịch bản kế tiếp. 'treo' = không trả lời tới khi bị huỷ, 'rớt' = mất mạng, object = trả JSON */
let plan = [], calls = 0;
globalThis.fetch = (url, opts) => {
  calls++; const step = plan.shift();
  return new Promise((resolve, reject) => {
    if (step === 'treo') { opts.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); }); return; }
    if (step === 'rớt') return reject(new TypeError('Failed to fetch'));
    if (step === 'html') return resolve({ status: 502, json: () => Promise.reject(new SyntaxError('Unexpected token <')) });
    resolve({ status: 200, json: () => Promise.resolve(step) });
  });
};
const run = async (p, fn) => { plan = p; calls = 0; try { return { r: await fn() }; } catch (e) { return { e }; } };

(async () => {
  let x = await run(['treo', { ok: true, members: [] }], () => PB.fetchAll());
  ok(x.r && x.r.ok && calls === 2, 'Đọc dữ liệu: lần 1 treo quá hạn, tự thử lại và lấy được');
  x = await run(['rớt', 'rớt'], () => PB.fetchAll());
  ok(x.e && x.e.net && calls === 2 && /Không kết nối được máy chủ\. Kiểm tra mạng/.test(x.e.message), 'Đọc dữ liệu: mất mạng 2 lần thì báo rõ, chỉ thử lại 1 lần: ' + (x.e && x.e.message));
  x = await run(['treo', 'treo'], () => PB.fetchAll());
  ok(x.e && /Mạng chậm/.test(x.e.message) && calls === 2, 'Đọc dữ liệu: treo 2 lần thì báo mạng chậm');
  x = await run([{ ok: false, error: 'Lỗi máy chủ' }], () => PB.fetchAll());
  ok(x.e && !x.e.net && calls === 1 && x.e.message === 'Lỗi máy chủ', 'Đọc dữ liệu: máy chủ báo lỗi thì không thử lại, giữ nguyên lời báo');
  x = await run(['html'], () => PB.post({ action: 'going', going: true }));
  ok(x.e && /mã 502/.test(x.e.message) && calls === 1, 'Máy chủ trả trang lỗi thay vì dữ liệu: báo rõ mã lỗi');

  x = await run(['treo', { ok: true }], () => PB.post({ action: 'save_matches' }));
  ok(x.e && calls === 1 && /máy chủ vẫn đã nhận/.test(x.e.message), 'Ghi: quá hạn thì KHÔNG tự gửi lại (tránh ghi 2 lần), báo có thể đã nhận: ' + (x.e && x.e.message));
  x = await run(['rớt', { ok: true }], () => PB.post({ action: 'close_session' }));
  ok(x.e && calls === 1, 'Ghi: mất mạng cũng không tự gửi lại');
  x = await run([{ ok: true, saved: 2 }], () => PB.post({ action: 'save_matches' }));
  ok(x.r && x.r.saved === 2, 'Ghi: mạng tốt thì chạy như cũ');
  x = await run(['rớt', { ok: true, members: [] }], () => PB.post({ action: 'members_public', token: '' }));
  ok(x.r && x.r.ok && calls === 2, 'Lệnh chỉ đọc gửi bằng POST (danh sách chọn tên) vẫn được thử lại 1 lần');
})();
