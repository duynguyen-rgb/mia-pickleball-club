/**
 * MIA Pickleball Club — cổng đọc/ghi giữa web pick.mia.vn và Google Sheet "MIA Pickleball Club - Database".
 *
 * CÀI / CẬP NHẬT: mở Sheet → Tiện ích mở rộng → Apps Script → dán toàn bộ file này → Lưu →
 *   Triển khai → Quản lý các tùy chọn triển khai → sửa (bút chì) → Phiên bản mới → Triển khai. Địa chỉ web app giữ nguyên.
 * Thuộc tính tập lệnh (không để trong mã): ADMIN_PIN (mã quản trị gốc), TOKEN_SECRET (tự tạo lần đầu).
 *
 * GET  ?action=all&token=…      toàn bộ dữ liệu web cần (thành viên, buổi, đăng ký, trận, điểm, tham số, ghép sẵn)
 * GET  ?action=photos&token=…   ảnh đại diện tải lên
 * POST (JSON trong thân, dạng text/plain để trình duyệt không phải hỏi trước), theo "action":
 *   ai cũng gọi được : members_public, join_request, set_pin, login, claim_admin
 *   thành viên       : going, rename_me, change_pin, set_photo (ảnh của mình)
 *   admin            : members_private, upsert_member, delete_member, set_admin, reset_pin, set_photo (ảnh người khác),
 *                      join_decide, save_matches, save_pool, close_session, reopen_session, close_trial, check_pin
 *
 * MỤC LỤC: 1 Cấu hình · 2 Vào/ra & quyền · 3 Đọc Sheet · 4 Bộ nhớ đệm · 5 Buổi, đăng ký, trận · 6 Chốt buổi & tính điểm ·
 *          7 Thành viên · 8 Xin vào CLB · 9 Ghép sẵn · 10 Chốt ghi thử · 11 Đăng nhập · 12 Thông tin cá nhân
 */

/* ---------- 1. Cấu hình: múi giờ, cột của từng tab ---------- */
const TZ = 'Asia/Ho_Chi_Minh';
const COLS = {
  members: ['member_id', 'nickname', 'full_name', 'tier', 'photo_url', 'joined_date', 'active', 'note', 'gender'],
  sessions: ['session_id', 'date', 'start_time', 'end_time', 'phase', 'courts', 'status', 'closed_at', 'note'],
  attendance: ['session_id', 'nickname', 'status', 'source', 'updated_at'],
  matches: ['match_id', 'session_id', 'round_no', 'court_no', 'a1', 'a2', 'b1', 'b2', 'score_a', 'score_b', 'status', 'entered_by', 'updated_at'],
  ratings: ['session_id', 'nickname', 'phase', 'rating_before', 'rating_after', 'delta', 'games_total', 'wins_total', 'partners_total', 'season', 'season_rating', 'computed_at'],
  pool: ['pool_id', 'a1', 'a2', 'b1', 'b2', 'created_at', 'note']
};

/* ---------- 2. Vào / ra và quyền ---------- */
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'all';
  try {
    if (action === 'all') { verifyToken_(e.parameter.token); return json_(readAll_()); }
    if (action === 'photos') { verifyToken_(e.parameter.token); return json_(photos_()); }
    if (action === 'feed') { verifyToken_(e.parameter.token); return json_(feed_()); }
    return json_({ ok: false, error: 'Không có thao tác ' + action });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: 'Dữ liệu gửi lên không đọc được' }); }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, error: 'Hệ thống đang bận, thử lại sau vài giây' });
  try {
    let out;
    switch (body.action) {
      case 'members_public': out = membersPublic_(body); break;
      case 'join_request': out = joinRequest_(body); break;
      case 'join_decide': out = joinDecide_(body, requirePin_(body)); break;
      case 'set_photo': { const u = verifyToken_(body.token), other = String(body.nickname || '').trim();
        if (other && other !== u.nick) { requirePin_(body); out = setPhoto_(body, { nick: other }); } else out = setPhoto_(body, u); } break;   // admin đổi ảnh hộ
      case 'delete_member': requirePin_(body); out = deleteMember_(body); break;
      case 'rename_me': out = renameMe_(body, verifyToken_(body.token)); break;
      case 'change_pin': out = changePin_(body, verifyToken_(body.token)); break;
      case 'set_pin': out = setPin_(body); break;
      case 'login': out = login_(body); break;
      case 'claim_admin': out = claimAdmin_(body); break;
      case 'reset_pin': requirePin_(body); out = resetPin_(body); break;
      case 'set_admin': requirePin_(body); out = setAdmin_(body); break;
      case 'going': out = going_(body, verifyToken_(body.token)); break;
      case 'save_matches': out = saveMatches_(body, body.token ? verifyToken_(body.token) : requirePin_(body)); break;   // thành viên đã đăng nhập cũng lưu được; chỉ nhập, không sửa: web chặn
      case 'close_session': requirePin_(body); out = closeSession_(body.session_id); break;
      case 'reopen_session': requirePin_(body); out = reopenSession_(body.session_id); break;
      case 'check_pin': requirePin_(body); out = { ok: true }; break;
      case 'upsert_member': requirePin_(body); out = upsertMember_(body); break;
      case 'members_private': requirePin_(body); out = membersPrivate_(); break;
      case 'save_pool': requirePin_(body); out = savePool_(body); break;
      case 'close_trial': requirePin_(body); out = closeTrial_(body); break;
      case 'media_ticket': out = mediaTicket_(body, verifyToken_(body.token)); break;
      case 'post_create': out = postCreate_(body, verifyToken_(body.token)); break;
      case 'post_like': out = postLike_(body, verifyToken_(body.token)); break;
      case 'post_delete': out = postDelete_(body, verifyToken_(body.token)); break;
      case 'comment_add': out = commentAdd_(body, verifyToken_(body.token)); break;
      case 'comment_delete': out = commentDelete_(body, verifyToken_(body.token)); break;
      default: out = { ok: false, error: 'Không có thao tác ' + body.action };
    }
    CacheService.getScriptCache().removeAll(['all', 'all_n', 'act']);
    return json_(out);
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* Quyền admin: người đăng nhập có cờ admin, hoặc mã quản trị gốc ADMIN_PIN (dùng khi khôi phục). Trả về người thao tác. */
function requirePin_(body) {
  if (body.token) {
    const u = verifyToken_(body.token);
    if (u.admin) return u;
    if (!body.pin) throw new Error('Chỉ admin mới làm được việc này');
  }
  adminPinOk_(body.pin);
  return { nick: 'admin', admin: true, master: true };
}
/* mã quản trị: sai 5 lần thì khoá 10 phút (chống dò mã) */
function adminPinOk_(input) {
  const pin = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  if (!pin) throw new Error('Chưa đặt ADMIN_PIN trong thuộc tính tập lệnh');
  const cache = CacheService.getScriptCache(), fails = +(cache.get('fail_adminpin') || 0);
  if (fails >= 5) throw new Error('Sai mã quản trị quá 5 lần. Thử lại sau 10 phút');
  if (String(input || '') !== String(pin)) { cache.put('fail_adminpin', String(fails + 1), 600); throw new Error('Sai mã quản trị'); }
  cache.remove('fail_adminpin');
}

/* ---------- 3. Đọc Sheet ---------- */
function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Không thấy tab ' + name);
  return sh;
}

function fmt_(v, kind) {
  if (v instanceof Date) {
    if (kind === 'time') return Utilities.formatDate(v, TZ, 'HH:mm');
    if (kind === 'date') return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
    return Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v;
}

function rows_(name, extra) {
  const cols = COLS[name].concat(extra || []);
  const sh = sheet_(name), last = sh.getLastRow();
  if (last < 2) return [];
  const vals = sh.getRange(2, 1, last - 1, cols.length).getValues();
  return vals.filter((r) => r.some((c) => c !== '' && c !== null && c !== false)).map((r) => {
    const o = {};
    cols.forEach((c, i) => {
      const kind = /_time$/.test(c) ? 'time' : (c === 'date' || c === 'joined_date') ? 'date' : 'datetime';
      o[c] = fmt_(r[i], kind);
    });
    return o;
  });
}

function config_() {
  const sh = sheet_('config'), last = sh.getLastRow();
  const out = {};
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 2).getValues().forEach(([k, v]) => { if (k) out[k] = String(v); });
  return out;
}

/* ---------- 4. Bộ nhớ đệm ---------- */
/* Bộ nhớ đệm cho dữ liệu lớn: mỗi mục của CacheService tối đa 100KB, nên chia thành mảnh 30.000 ký tự
   (tiếng Việt tối đa 3 byte/ký tự → dưới 90KB/mảnh). Thiếu mảnh nào thì coi như không có đệm. */
function cacheGetBig_(key) {
  const c = CacheService.getScriptCache(), n = +(c.get(key + '_n') || 0);
  if (!n) return null;
  const keys = Array.from({ length: n }, (_, i) => key + '_' + i), got = c.getAll(keys);
  if (keys.some((k) => got[k] == null)) return null;
  return keys.map((k) => got[k]).join('');
}
function cachePutBig_(key, text, sec) {
  const SIZE = 30000, parts = {};
  let i = 0;
  for (let p = 0; p < text.length; p += SIZE) parts[key + '_' + (i++)] = text.slice(p, p + SIZE);
  if (i > 30) return;
  parts[key + '_n'] = String(i);
  try { CacheService.getScriptCache().putAll(parts, sec); } catch (e) {}
}
/* Danh sách thành viên đang chơi, đệm 2 phút: kiểm đăng nhập ở mọi lần gọi không phải đọc lại tab members.
   Mọi thao tác ghi (doPost) đều xoá đệm này. */
function activeSet_() {
  const c = CacheService.getScriptCache(), hit = c.get('act');
  if (hit) return JSON.parse(hit);
  const list = rows_('members').filter((m) => m.nickname && m.active !== false).map((m) => String(m.nickname).trim());
  c.put('act', JSON.stringify(list), 120);
  return list;
}
function readAll_() {
  const cache = CacheService.getScriptCache();
  const hit = cacheGetBig_('all');
  if (hit) return JSON.parse(hit);
  const members = rows_('members').map((m) => ({
    nickname: m.nickname, full_name: m.full_name || '', gender: m.gender || '', tier: m.tier, photo_url: m.photo_url, active: m.active !== false, joined_date: m.joined_date
  }));
  const data = {
    ok: true,
    generated_at: fmt_(new Date()),
    config: config_(),
    members,
    sessions: rows_('sessions'),
    attendance: rows_('attendance'),
    matches: rows_('matches', ['check', 'winner']),
    ratings: rows_('ratings'),
    pool: SpreadsheetApp.getActive().getSheetByName('pool') ? rows_('pool') : []
  };
  const text = JSON.stringify(data);
  cachePutBig_('all', text, 60);
  return data;
}

/* ---------- 5. Buổi, đăng ký đi, lưu trận ---------- */
function now_() { return new Date(); }

/* Ghi thử không giới hạn thời gian: chưa hoàn thành ghi thử thì mọi buổi là ghi thử.
 * Chơi thật bắt đầu từ ngày sau hôm hoàn thành, và không sớm hơn official_start. */
function phaseFor_(sessionId) {
  const cfg = config_(), closed = String(cfg.trial_closed_at || '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(closed)) return 'trial';
  let start = cfg.official_start || '2027-01-04';
  const d = new Date(closed.slice(0, 10) + 'T12:00:00+07:00'); d.setDate(d.getDate() + 1);
  const next = Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  if (next > start) start = next;
  return sessionId >= start ? 'official' : 'trial';
}

function ensureSession_(sid, patch) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(sid || ''))) throw new Error('session_id phải có dạng 2026-12-16');
  const sh = sheet_('sessions');
  const list = rows_('sessions');
  const i = list.findIndex((s) => s.session_id === sid);
  const cfg = config_();
  const base = i >= 0 ? list[i] : {
    session_id: sid, date: sid, start_time: cfg.schedule_start || '18:00', end_time: cfg.schedule_end || '20:00',
    phase: phaseFor_(sid), courts: '', status: 'open', closed_at: '', note: ''
  };
  const s = Object.assign({}, base, patch || {});
  const row = COLS.sessions.map((c) => (s[c] === undefined ? '' : s[c]));
  row[0] = "'" + sid;                      // giữ session_id là chữ
  if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  return s;
}

function going_(b, u) {
  const sid = String(b.session_id || ''), nick = String(b.nickname || '').trim();
  if (nick !== u.nick && !u.admin) throw new Error('Chỉ được đăng ký cho chính mình');
  const names = rows_('members').map((m) => m.nickname);
  if (!names.includes(nick)) throw new Error('Tên chưa có trong danh sách thành viên');
  const s = ensureSession_(sid);
  if (s.status === 'closed') throw new Error('Buổi này đã chốt');
  const sh = sheet_('attendance');
  const list = rows_('attendance');
  const i = list.findIndex((a) => a.session_id === sid && a.nickname === nick);
  const row = ["'" + sid, nick, b.going ? 'going' : 'absent', 'self', now_()];
  if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  return { ok: true };
}

function validScore_(a, b) {
  if (a === '' || b === '' || a === null || b === null) return false;
  a = Number(a); b = Number(b);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return false;
  const w = Math.max(a, b), l = Math.min(a, b);
  if (w < 11) return false;
  return w === 11 ? l <= 9 : w - l === 2;
}

function saveMatches_(b, u) {
  const sess = b.session || {};
  const sid = String(sess.session_id || '');
  const cur = rows_('sessions').find((s) => s.session_id === sid);
  if (cur && cur.status === 'closed') throw new Error('Buổi đã chốt. Mở lại trước khi sửa');
  if ((sess.phase || phaseFor_(sid)) === 'trial' && config_().trial_closed_at) throw new Error('Ghi thử đã chốt. Không sửa trận ghi thử được nữa');
  ensureSession_(sid, { phase: sess.phase || phaseFor_(sid), courts: sess.courts || '' });

  const names = rows_('members').map((m) => m.nickname);
  const prev = {}; rows_('matches').filter((m) => m.session_id === sid).forEach((m) => { prev[m.match_id] = m; });
  const incoming = (b.matches || []).map((m, k) => {
    const four = [m.a1, m.a2, m.b1, m.b2].map((x) => String(x || '').trim());
    if (four.some((x) => !names.includes(x))) throw new Error('Trận ' + (k + 1) + ': có tên chưa có trong danh sách thành viên');
    if (new Set(four).size < 4) throw new Error('Trận ' + (k + 1) + ': một người bị xếp 2 lần');
    const scored = m.score_a !== '' && m.score_a !== null && m.score_a !== undefined;
    if (scored && !validScore_(m.score_a, m.score_b)) throw new Error('Trận ' + (k + 1) + ': tỷ số sai luật');
    const id = m.match_id || (sid + '-R' + String(m.round_no || 0).padStart(2, '0') + 'C' + (m.court_no || 0) + '-' + (k + 1));
    const sa = scored ? Number(m.score_a) : '', sb = scored ? Number(m.score_b) : '';
    /* trận không đổi gì thì giữ người nhập và giờ nhập cũ: biết ai đã nhập trận nào */
    const old = prev[id], same = old && [old.a1, old.a2, old.b1, old.b2].join('|') === four.join('|') && String(old.score_a) === String(sa) && String(old.score_b) === String(sb);
    return ["'" + id, "'" + sid, m.round_no || '', m.court_no || '', four[0], four[1], four[2], four[3],
      sa, sb, m.status || (scored ? 'played' : 'planned'), same ? old.entered_by : (u && u.nick) || 'admin', same && old.updated_at ? new Date(old.updated_at) : now_()];
  });

  const sh = sheet_('matches');
  /* merge: chỉ thay các trận được gửi lên (và xoá các mã trong remove), giữ nguyên trận khác của buổi */
  const touched = {}; incoming.forEach((r) => { touched[String(r[0]).replace(/^'/, '')] = 1; }); (b.remove || []).forEach((id) => { touched[String(id)] = 1; });
  const keep = rows_('matches').filter((m) => (b.merge ? !(m.session_id === sid && touched[m.match_id]) : m.session_id !== sid)).map((m) =>
    COLS.matches.map((c, i) => (i < 2 ? "'" + m[c] : (c === 'updated_at' && m[c] ? new Date(m[c]) : m[c]))));
  const all = keep.concat(incoming);
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, COLS.matches.length).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, COLS.matches.length).setValues(all);
  return { ok: true, saved: incoming.length };
}

/* ---------- 6. Chốt buổi và tính điểm (luật MIA Rating v1.0) ---------- */
function E_(ra, rb) { return 1 / (1 + Math.pow(10, (rb - ra) / 400)); }
function core_(ra, rb, sa, sb, C) {
  const e = E_(ra, rb), w = sa > sb ? 1 : 0;
  return 0.5 * (w - e) + (sa / (sa + sb) - (0.5 + C * (e - 0.5)));
}
function seasonOf_(sid) { const m = Number(sid.slice(5, 7)); return sid.slice(0, 4) + '-Q' + Math.ceil(m / 3); }

function closeSession_(sid) {
  sid = String(sid || '');
  const sessions = rows_('sessions');
  const s = sessions.find((x) => x.session_id === sid);
  if (!s) throw new Error('Không có buổi ' + sid);
  if (s.phase !== 'official') throw new Error('Buổi ghi thử không cần chốt. Đủ điều kiện thì hoàn thành giai đoạn ghi thử');
  const matches = rows_('matches', ['check', 'winner']).filter((m) => m.session_id === sid && m.status === 'played');
  const bad = matches.filter((m) => m.check !== 'OK');
  if (bad.length) throw new Error('Còn ' + bad.length + ' trận chưa hợp lệ. Sửa xong rồi chốt');
  if (!matches.length) throw new Error('Buổi chưa có trận nào có tỷ số');

  if (s.phase === 'official') {
    const later = sessions.filter((x) => x.phase === 'official' && x.status === 'closed' && x.session_id > sid);
    if (later.length) throw new Error('Đã có buổi sau được chốt. Không chốt lùi được');
    writeRatings_(sid, matches);
  }
  ensureSession_(sid, { status: 'closed', closed_at: now_() });
  return { ok: true, session_id: sid, matches: matches.length };
}

function writeRatings_(sid, matches) {
  const cfg = config_();
  const C = parseFloat(cfg.c_coef);
  if (!(C > 0)) throw new Error('Chưa có hệ số C (config c_coef). Phải xong ghi thử mới tính điểm chơi thật');
  const K_STD = +cfg.k_std || 12, K_NEW = +cfg.k_new || 24, N_NEW = +cfg.n_new || 10;
  const TIER = { A: +cfg.tier_a_start || 1050, B: +cfg.tier_b_start || 1000, C: +cfg.tier_c_start || 900, D: +cfg.tier_d_start || 800, E: +cfg.tier_e_start || 700 };
  const tierOf = {}; rows_('members').forEach((m) => { tierOf[m.nickname] = m.tier; });

  const sh = sheet_('ratings');
  const old = rows_('ratings').filter((r) => r.session_id !== sid);
  const R = {}, G = {}, W = {}, P = {};
  old.forEach((r) => { R[r.nickname] = +r.rating_after; G[r.nickname] = +r.games_total || 0; W[r.nickname] = +r.wins_total || 0; P[r.nickname] = +r.partners_total || 0; });
  const get = (p) => (R[p] !== undefined ? R[p] : TIER[tierOf[p]] || 1000);

  matches.sort((a, b) => (a.round_no - b.round_no) || (a.court_no - b.court_no));
  const before = {}, wins = {}, played = {};
  matches.forEach((m) => {
    const A = [m.a1, m.a2], B = [m.b1, m.b2], sa = +m.score_a, sb = +m.score_b;
    [...A, ...B].forEach((p) => { if (before[p] === undefined) before[p] = get(p); });
    const ra = (get(A[0]) + get(A[1])) / 2, rb = (get(B[0]) + get(B[1])) / 2;
    let d = core_(ra, rb, sa, sb, C);
    if (sa > sb && d < 0) d = 0;
    if (sb > sa && d > 0) d = 0;
    const ch = {};
    A.forEach((p) => { ch[p] = ((G[p] || 0) < N_NEW ? K_NEW : K_STD) * d; });
    B.forEach((p) => { ch[p] = -((G[p] || 0) < N_NEW ? K_NEW : K_STD) * d; });
    Object.keys(ch).forEach((p) => { R[p] = get(p) + ch[p]; G[p] = (G[p] || 0) + 1; played[p] = true; });
    A.forEach((p) => { if (sa > sb) W[p] = (W[p] || 0) + 1; });
    B.forEach((p) => { if (sb > sa) W[p] = (W[p] || 0) + 1; });
  });

  const stamp = now_(), season = seasonOf_(sid);
  const fresh = Object.keys(played).map((p) => ["'" + sid, p, 'official', before[p], R[p], R[p] - before[p], G[p], W[p] || 0, P[p] || '', season, '', stamp]);
  const keep = old.map((r) => COLS.ratings.map((c, i) => (i === 0 || c === 'season' ? "'" + r[c] : (c === 'computed_at' && r[c] ? new Date(r[c]) : r[c]))));
  const all = keep.concat(fresh);
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, COLS.ratings.length).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, COLS.ratings.length).setValues(all);
}

/* ---------- 6b. Tự chốt buổi cuối ngày (hẹn giờ khoảng 23:00–24:00 mỗi tối) ----------
 * Chốt theo thứ tự ngày mọi buổi chơi thật chưa chốt, tới hết hôm nay, có ít nhất 1 trận có tỷ số.
 * Buổi còn trận sai luật thì dừng (không chốt buổi đó và các buổi sau), để admin sửa rồi chốt tay.
 * Trận đã ghép mà chưa có tỷ số bị bỏ trước khi chốt.
 * Cài hẹn giờ bằng tay trong trình soạn Apps Script: Trình kích hoạt › Thêm trình kích hoạt › hàm autoCloseSessions,
 * nguồn Theo thời gian, Bộ hẹn giờ theo ngày, 11 giờ tối đến nửa đêm. Không tạo hẹn giờ bằng code để khỏi phải xin thêm quyền. */
function dropPlanned_(sid) {
  const sh = sheet_('matches'), last = sh.getLastRow();
  if (last < 2) return 0;
  const iSid = COLS.matches.indexOf('session_id'), iSt = COLS.matches.indexOf('status');
  const vals = sh.getRange(2, 1, last - 1, COLS.matches.length).getValues();
  let n = 0;
  for (let r = vals.length - 1; r >= 0; r--) {
    if (String(vals[r][iSid]) === sid && String(vals[r][iSt]) !== 'played') { sh.deleteRow(r + 2); n++; }
  }
  return n;
}
function autoCloseSessions() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) { console.log('Tự chốt: hệ thống đang bận, bỏ qua lần này'); return []; }
  const log = [];
  try {
    const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    const open = rows_('sessions').filter((x) => x.phase === 'official' && x.status !== 'closed' && x.session_id <= today).map((x) => x.session_id).sort();
    for (const sid of open) {
      const played = rows_('matches', ['check', 'winner']).filter((m) => m.session_id === sid && m.status === 'played');
      if (!played.length) continue;   // buổi không có trận có tỷ số: không chốt, không chặn buổi sau
      if (played.some((m) => m.check !== 'OK')) { log.push(sid + ': còn trận sai luật, chưa chốt'); break; }
      const dropped = dropPlanned_(sid);
      closeSession_(sid);
      log.push(sid + ': đã tự chốt ' + played.length + ' trận' + (dropped ? ', bỏ ' + dropped + ' trận chưa đánh' : ''));
    }
  } catch (e) { log.push('Lỗi: ' + (e.message || e)); }
  finally { lock.releaseLock(); }
  console.log(log.join('\n') || 'Tự chốt: không có buổi nào cần chốt');
  return log;
}
function reopenSession_(sid) {
  sid = String(sid || '');
  const sessions = rows_('sessions');
  const s = sessions.find((x) => x.session_id === sid);
  if (!s) throw new Error('Không có buổi ' + sid);
  const later = sessions.filter((x) => x.status === 'closed' && x.session_id > sid && x.phase === s.phase);
  if (later.length) throw new Error('Chỉ mở lại được buổi chốt gần nhất');
  if (s.phase === 'trial' && config_().trial_closed_at) throw new Error('Ghi thử đã chốt. Không mở lại buổi ghi thử được nữa');
  if (s.phase === 'official') {
    const sh = sheet_('ratings');
    const keep = rows_('ratings').filter((r) => r.session_id !== sid)
      .map((r) => COLS.ratings.map((c, i) => (i === 0 || c === 'season' ? "'" + r[c] : (c === 'computed_at' && r[c] ? new Date(r[c]) : r[c]))));
    const last = sh.getLastRow();
    if (last >= 2) sh.getRange(2, 1, last - 1, COLS.ratings.length).clearContent();
    if (keep.length) sh.getRange(2, 1, keep.length, COLS.ratings.length).setValues(keep);
  }
  ensureSession_(sid, { status: 'open', closed_at: '' });
  return { ok: true };
}

/* ---------- 7. Thành viên ---------- */
function upsertMember_(b) {
  const nick = String(b.nickname || '').trim();
  if (!nick || nick.length > 30) throw new Error('Tên phải có từ 1 đến 30 ký tự');
  if (!['A', 'B', 'C', 'D', 'E'].includes(b.tier)) throw new Error('Bậc phải là A, B, C, D hoặc E');
  if (b.gender !== undefined && !['Nam', 'Nữ', ''].includes(b.gender)) throw new Error('Giới tính phải là Nam hoặc Nữ');
  if (b.full_name !== undefined && String(b.full_name).length > 60) throw new Error('Tên đầy đủ tối đa 60 ký tự');
  const sh = sheet_('members');
  const last = Math.max(sh.getLastRow(), 1);
  const vals = last >= 2 ? sh.getRange(2, 1, last - 1, COLS.members.length).getValues() : [];
  let idx = vals.findIndex((r) => String(r[1]).trim() === nick);
  const active = b.active === undefined ? true : !!b.active;
  if (idx < 0 && b.only_add) idx = vals.findIndex((r) => String(r[1]).trim().toLowerCase() === nick.toLowerCase());
  if (idx >= 0 && b.only_add) throw new Error('Đã có thành viên tên ' + String(vals[idx][1]).trim() + (vals[idx][6] === false ? ' (đang nghỉ, cho quay lại ở mục Đã nghỉ cuối trang Thành viên)' : ''));
  if (idx >= 0) {
    const r = vals[idx];
    r[3] = b.tier; r[6] = active;
    if (b.gender !== undefined) r[8] = b.gender;
    if (b.full_name !== undefined) r[2] = String(b.full_name || '');
    sh.getRange(idx + 2, 1, 1, r.length).setValues([r]);
    return { ok: true, updated: nick };
  }
  if (b.only_update) throw new Error('Không có thành viên ' + nick);
  const used = vals.map((r) => String(r[0])).filter((x) => /^M\d+$/.test(x)).map((x) => +x.slice(1));
  const id = 'M' + String((used.length ? Math.max.apply(null, used) : 0) + 1).padStart(3, '0');
  let row = vals.findIndex((r) => !String(r[1]).trim() && !String(r[0]).trim());
  row = row >= 0 ? row + 2 : last + 1;
  sh.getRange(row, 1, 1, COLS.members.length).setValues([[id, nick, String(b.full_name || ''), b.tier, '', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), active, '', String(b.gender || '')]]);
  return { ok: true, added: nick, member_id: id };
}

/* Thông tin riêng cho admin: họ tên, giới tính, đã có mã chưa, có phải admin; kèm các yêu cầu xin vào đang chờ. */
function membersPrivate_() {
  const au = authMap_();
  return {
    ok: true,
    members: rows_('members').filter((m) => m.nickname).map((m) => ({ nickname: m.nickname, full_name: m.full_name, gender: m.gender, has_pin: !!(au[m.nickname] && au[m.nickname].pin_hash), is_admin: !!(au[m.nickname] && au[m.nickname].admin) })),
    requests: joinRows_().filter((r) => r.status === 'pending').map((r) => ({ request_id: r.request_id, nickname: r.nickname, full_name: r.full_name, gender: r.gender, created_at: r.created_at }))
  };
}
/* Xoá hẳn thành viên thêm nhầm: chỉ khi chưa có trận, chưa có điểm. Đã có lịch sử thì dùng "cho nghỉ". */
function dropRows_(sh, nCols, keepFn) {
  const last = sh.getLastRow(); if (last < 2) return;
  const vals = sh.getRange(2, 1, last - 1, nCols).getValues(), keep = vals.filter(keepFn);
  if (keep.length === vals.length) return;
  sh.getRange(2, 1, last - 1, nCols).clearContent();
  if (keep.length) sh.getRange(2, 1, keep.length, nCols).setValues(keep);
}
function deleteMember_(b) {
  const nick = String(b.nickname || '').trim();
  const row = memberRow_(nick); if (!row) throw new Error('Không có thành viên ' + nick);
  if (rows_('matches').some((m) => [m.a1, m.a2, m.b1, m.b2].includes(nick)) || rows_('ratings').some((r) => r.nickname === nick))
    throw new Error(nick + ' đã có trận hoặc điểm. Không xoá được, hãy dùng "cho nghỉ"');
  sheet_('members').getRange(row, 1, 1, COLS.members.length).setValues([['', '', '', '', '', '', false, '', '']]);
  dropRows_(sheet_('attendance'), COLS.attendance.length, (r) => String(r[1]).trim() !== nick);
  const ss = SpreadsheetApp.getActive();
  if (ss.getSheetByName('pool')) dropRows_(ss.getSheetByName('pool'), COLS.pool.length, (r) => ![r[1], r[2], r[3], r[4]].map((x) => String(x).trim()).includes(nick));
  dropRows_(authSheet_(), AUTH_COLS.length, (r) => String(r[0]).trim() !== nick);
  dropRows_(photoSheet_(), PHOTO_COLS.length, (r) => String(r[0]).trim() !== nick);
  CacheService.getScriptCache().remove('auth');
  return { ok: true, deleted: nick };
}

/* ---------- 8. Xin vào CLB: người mới gửi ở trang chọn tên, admin duyệt ở thanh báo trên cùng ---------- */
const JOIN_COLS = ['request_id', 'nickname', 'full_name', 'gender', 'status', 'device', 'created_at', 'handled_by', 'handled_at', 'tier'];
function joinSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('join_requests');
  if (!sh) { sh = ss.insertSheet('join_requests'); sh.getRange(1, 1, 1, JOIN_COLS.length).setValues([JOIN_COLS]); sh.setFrozenRows(1); }
  return sh;
}
/* đọc yêu cầu; chưa có tab thì coi như rỗng (không tạo tab khi chỉ đọc) */
function joinRows_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('join_requests');
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, JOIN_COLS.length).getValues().map((r, i) => {
    const o = { row: i + 2 }; JOIN_COLS.forEach((c, k) => { o[c] = r[k] instanceof Date ? fmt_(r[k]) : String(r[k]).trim(); }); return o;
  }).filter((o) => o.request_id);
}
function joinRequest_(b) {
  const nick = String(b.nickname || '').trim().replace(/\s+/g, ' ');
  if (!nick) throw new Error('Nhập biệt danh');
  if (nick.length > 20) throw new Error('Biệt danh tối đa 20 ký tự');
  if (/[~|,;<>"'`\\]/.test(nick)) throw new Error('Biệt danh không dùng các ký tự ~ | , ; < > " \' ` \\');
  const full = String(b.full_name || '').trim().replace(/\s+/g, ' ');
  if (full.length < 4 || full.length > 60) throw new Error('Nhập họ tên đầy đủ (4 đến 60 ký tự)');
  if (/[<>"`\\]/.test(full)) throw new Error('Họ tên có ký tự không hợp lệ');
  if (!['Nam', 'Nữ'].includes(b.gender)) throw new Error('Chọn giới tính');
  const dev = String(b.device || '');
  if (!/^[a-z0-9]{8,40}$/i.test(dev)) throw new Error('Máy này chưa gửi được. Tải lại trang rồi thử lại');
  const low = nick.toLowerCase();
  if (rows_('members').some((m) => String(m.nickname).trim().toLowerCase() === low))
    throw new Error('Biệt danh này đã có trong CLB. Nếu là bạn thì chọn tên đó ở danh sách, nếu không thì chọn biệt danh khác');
  const pend = joinRows_().filter((r) => r.status === 'pending');
  const mine = pend.find((r) => r.device === dev);
  if (mine) throw new Error('Máy này đã gửi yêu cầu cho ' + mine.nickname + ', đang chờ admin duyệt');
  if (pend.some((r) => r.nickname.toLowerCase() === low)) throw new Error('Biệt danh này đang chờ admin duyệt. Chọn biệt danh khác');
  if (pend.length >= 15) throw new Error('Đang có nhiều yêu cầu chờ duyệt. Nhờ admin CLB duyệt bớt rồi gửi lại');
  const now = new Date(), id = 'J' + Utilities.formatDate(now, TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10);
  joinSheet_().appendRow([id, nick, full, b.gender, 'pending', dev, Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm'), '', '', '']);
  return { ok: true, nickname: nick };
}
function joinDecide_(b, u) {
  const r = joinRows_().find((x) => x.request_id === String(b.request_id || ''));
  if (!r) throw new Error('Không thấy yêu cầu này');
  if (r.status !== 'pending') throw new Error('Yêu cầu của ' + r.nickname + ' đã được xử lý rồi');
  let added = null;
  if (b.approve) {
    if (!['A', 'B', 'C', 'D', 'E'].includes(b.tier)) throw new Error('Chọn bậc cho ' + r.nickname);
    if (rows_('members').some((m) => String(m.nickname).trim().toLowerCase() === r.nickname.toLowerCase()))
      throw new Error('Đã có thành viên tên ' + r.nickname + '. Bỏ yêu cầu này hoặc nhờ người đó đổi biệt danh');
    added = upsertMember_({ nickname: r.nickname, full_name: r.full_name, gender: r.gender, tier: b.tier });
  }
  joinSheet_().getRange(r.row, 5, 1, 1).setValue(b.approve ? 'approved' : 'rejected');
  joinSheet_().getRange(r.row, 8, 1, 3).setValues([[u.nick, Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), b.approve ? b.tier : '']]);
  return { ok: true, nickname: r.nickname, approved: !!b.approve, member_id: added && added.member_id };
}
/* ---------- 9. Ngân hàng trận ghép sẵn (ghi thử) ---------- */
function poolSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('pool');
  if (!sh) { sh = ss.insertSheet('pool'); sh.getRange(1, 1, 1, COLS.pool.length).setValues([COLS.pool]); sh.setFrozenRows(1); }
  return sh;
}
function savePool_(b) {
  if (config_().trial_closed_at) throw new Error('Ghi thử đã chốt');
  const names = rows_('members').filter((m) => m.active !== false).map((m) => m.nickname);
  const items = (b.pool || []).map((x, k) => {
    const four = [x.a1, x.a2, x.b1, x.b2].map((v) => String(v || '').trim());
    if (four.some((v) => !names.includes(v))) throw new Error('Trận ghép sẵn ' + (k + 1) + ': có tên không còn trong danh sách thành viên');
    if (new Set(four).size < 4) throw new Error('Trận ghép sẵn ' + (k + 1) + ': một người bị xếp 2 lần');
    if (!/^[A-Za-z0-9-]{1,30}$/.test(String(x.pool_id || ''))) throw new Error('Mã trận ghép sẵn không hợp lệ');
    return ["'" + x.pool_id, four[0], four[1], four[2], four[3], now_(), String(x.note || '')];
  });
  const sh = poolSheet_(), last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, COLS.pool.length).clearContent();
  if (items.length) sh.getRange(2, 1, items.length, COLS.pool.length).setValues(items);
  return { ok: true, saved: items.length };
}

/* ---------- 10. Chốt ghi thử: giải điểm khởi đầu + hệ số C (đặc tả mục 4) ---------- */
function setConfig_(key, val) {
  const sh = sheet_('config'), last = sh.getLastRow();
  const keys = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map((r) => String(r[0])) : [];
  const i = keys.indexOf(key);
  if (i >= 0) sh.getRange(i + 2, 2).setValue(val);
  else sh.getRange(last + 1, 1, 1, 2).setValues([[key, val]]);
}
function calibrate_(matches, prior, cMin, cMax, prior_w) {
  const R = Object.assign({}, prior);
  let C = 0.5, rounds = 0;
  for (let outer = 0; outer < 8; outer++) {
    for (let it = 0; it < 400; it++) {
      const g = {};
      Object.keys(R).forEach((p) => { g[p] = 0; });
      matches.forEach((m) => {
        const ra = (R[m.A[0]] + R[m.A[1]]) / 2, rb = (R[m.B[0]] + R[m.B[1]]) / 2, d = core_(ra, rb, m.sa, m.sb, C);
        m.A.forEach((p) => { g[p] += d; }); m.B.forEach((p) => { g[p] -= d; });
      });
      let mx = 0;
      Object.keys(R).forEach((p) => { const step = 4 * (g[p] - prior_w * (R[p] - prior[p])); R[p] += step; mx = Math.max(mx, Math.abs(step)); });
      rounds++;
      if (mx < 1e-4) break;
    }
    let num = 0, den = 0;
    matches.forEach((m) => {
      const e = E_((R[m.A[0]] + R[m.A[1]]) / 2, (R[m.B[0]] + R[m.B[1]]) / 2), sp = m.sa / (m.sa + m.sb);
      num += (sp - 0.5) * (e - 0.5); den += (e - 0.5) * (e - 0.5);
    });
    C = den > 0 ? Math.min(cMax, Math.max(cMin, num / den)) : 0.5;
  }
  return { R, C, rounds };
}
function closeTrial_(b) {
  const cfg = config_();
  if (cfg.trial_closed_at && !b.dry_run) throw new Error('Ghi thử đã chốt lúc ' + cfg.trial_closed_at);
  if (rows_('ratings').some((r) => r.phase === 'official')) throw new Error('Đã có điểm chơi thật. Không chốt lại ghi thử được');
  const everyone = rows_('members').filter((m) => m.nickname), members = everyone.filter((m) => m.active !== false);
  const TIER = { A: +cfg.tier_a_start || 1050, B: +cfg.tier_b_start || 1000, C: +cfg.tier_c_start || 900, D: +cfg.tier_d_start || 800, E: +cfg.tier_e_start || 700 };
  /* điểm bậc lấy cho mọi người có tên, kể cả đã nghỉ: trận họ đã đánh vẫn tính đúng cho người cùng trận */
  const prior = {}; members.forEach((m) => { prior[m.nickname] = TIER[m.tier] || 1000; });
  const tierAll = {}; everyone.forEach((m) => { tierAll[m.nickname] = TIER[m.tier] || 1000; });
  const sessions = rows_('sessions');
  const trialSids = sessions.filter((s) => (s.phase || phaseFor_(s.session_id)) === 'trial').map((s) => s.session_id);
  const ms = rows_('matches', ['check', 'winner']).filter((m) => trialSids.includes(m.session_id) && m.status === 'played' && m.check === 'OK')
    .map((m) => ({ sid: m.session_id, A: [m.a1, m.a2], B: [m.b1, m.b2], sa: +m.score_a, sb: +m.score_b }));
  ms.forEach((m) => [...m.A, ...m.B].forEach((p) => { if (prior[p] === undefined) prior[p] = tierAll[p] || 1000; }));
  const n = Object.keys(prior).length;
  const target = Math.max(+cfg.trial_target_matches || 50, 2 * members.length);
  const minM = +cfg.trial_min_matches_member || 8, minP = +cfg.trial_min_partners || 4, share = +cfg.trial_member_share || 0.8;
  const G = {}, W = {}, PT = {};
  ms.forEach((m) => {
    [[m.A, m.sa > m.sb], [m.B, m.sb > m.sa]].forEach(([t, win]) => t.forEach((p, i) => {
      G[p] = (G[p] || 0) + 1; if (win) W[p] = (W[p] || 0) + 1; (PT[p] = PT[p] || {})[t[1 - i]] = 1;
    }));
  });
  const okCount = members.filter((m) => (G[m.nickname] || 0) >= minM && Object.keys(PT[m.nickname] || {}).length >= minP).length;
  const need = Math.ceil(share * members.length);
  const problems = [];
  if (ms.length < target) problems.push('Mới có ' + ms.length + '/' + target + ' trận hợp lệ');
  if (okCount < need) problems.push('Mới có ' + okCount + '/' + need + ' người đủ ' + minM + ' trận và ' + minP + ' đồng đội');
  if (!ms.length) throw new Error('Chưa có trận ghi thử hợp lệ nào');
  const res = calibrate_(ms, prior, +cfg.c_min || 0.2, +cfg.c_max || 1.0, +cfg.prior_weight || 0.05);
  const atBound = res.C <= (+cfg.c_min || 0.2) + 1e-9 || res.C >= (+cfg.c_max || 1.0) - 1e-9;
  const players = Object.keys(prior).map((p) => ({ nickname: p, prior: prior[p], start: res.R[p], games: G[p] || 0, wins: W[p] || 0, partners: Object.keys(PT[p] || {}).length }))
    .sort((a, b) => b.start - a.start);
  const out = { ok: true, dry_run: !!b.dry_run, matches: ms.length, target, ok_members: okCount, need_members: need, C: res.C, c_at_bound: atBound, problems, players };
  if (b.dry_run) return out;
  if (problems.length && !b.force) throw new Error('Chưa đủ điều kiện: ' + problems.join('; '));
  const lastSid = ms.map((m) => m.sid).sort().pop();
  const stamp = now_();
  const sh = sheet_('ratings');
  const keep = rows_('ratings').filter((r) => r.phase !== 'trial')
    .map((r) => COLS.ratings.map((c, i) => (i === 0 || c === 'season' ? "'" + r[c] : (c === 'computed_at' && r[c] ? new Date(r[c]) : r[c]))));
  const fresh = players.map((p) => ["'" + lastSid, p.nickname, 'trial', p.prior, p.start, p.start - p.prior, p.games, p.wins, p.partners, '', '', stamp]);
  const all = fresh.concat(keep);
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, COLS.ratings.length).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, COLS.ratings.length).setValues(all);
  setConfig_('c_coef', res.C);
  setConfig_('trial_closed_at', "'" + Utilities.formatDate(stamp, TZ, "yyyy-MM-dd HH:mm"));
  const today = Utilities.formatDate(stamp, TZ, 'yyyy-MM-dd');
  sessions.filter((s) => trialSids.includes(s.session_id) && s.status !== 'closed').forEach((s) => {
    if (s.session_id > today) ensureSession_(s.session_id, { phase: phaseFor_(s.session_id) });   // buổi đăng ký trước cho ngày sau: chuyển sang chơi thật
    else ensureSession_(s.session_id, { status: 'closed', closed_at: stamp });
  });
  return out;
}

/* ---------- 11. Đăng nhập từng thành viên: mã riêng 4–6 số, chỉ lưu bản băm ---------- */
const AUTH_COLS = ['nickname', 'pin_hash', 'salt', 'is_admin', 'pin_set_at', 'last_login'];
function authSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('auth');
  if (!sh) { sh = ss.insertSheet('auth'); sh.getRange(1, 1, 1, AUTH_COLS.length).setValues([AUTH_COLS]); sh.setFrozenRows(1); }
  return sh;
}
function authMap_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('auth');
  if (hit) return JSON.parse(hit);
  const sh = authSheet_(), last = sh.getLastRow(), out = {};
  if (last >= 2) sh.getRange(2, 1, last - 1, AUTH_COLS.length).getValues().forEach((r, i) => {
    const n = String(r[0] || '').trim(); if (!n) return;
    out[n] = { row: i + 2, pin_hash: String(r[1] || ''), salt: String(r[2] || ''), admin: r[3] === true || String(r[3]).toUpperCase() === 'TRUE', ver: String(r[4] || '') };
  });
  cache.put('auth', JSON.stringify(out), 300);
  return out;
}
function authWrite_(nick, patch) {
  const sh = authSheet_(), map = authMap_(), cur = map[nick];
  const row = cur ? cur.row : Math.max(sh.getLastRow(), 1) + 1;
  const old = cur ? sh.getRange(row, 1, 1, AUTH_COLS.length).getValues()[0] : [nick, '', '', false, '', ''];
  const v = AUTH_COLS.map((c, i) => (patch[c] !== undefined ? patch[c] : old[i]));
  v[0] = nick; v[4] = "'" + String(v[4]).replace(/^'/, '');
  sh.getRange(row, 1, 1, AUTH_COLS.length).setValues([v]);
  CacheService.getScriptCache().remove('auth');
}
function hashPin_(pin, salt) {
  let h = salt + '|' + pin;
  for (let i = 0; i < 300; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8));
  return h;
}
function secret_() {
  const p = PropertiesService.getScriptProperties();
  let s = p.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('TOKEN_SECRET', s); }
  return s;
}
function sign_(payload) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret_())).replace(/=+$/, ''); }
function makeToken_(nick, ver) {
  const exp = Date.now() + 30 * 864e5, payload = [encodeURIComponent(nick), exp, ver].join('.');
  return { token: payload + '.' + sign_(payload), exp };
}
function verifyToken_(tok) {
  const parts = String(tok || '').split('.');
  if (parts.length !== 4) throw new Error('AUTH: Cần đăng nhập');
  const payload = parts.slice(0, 3).join('.');
  if (sign_(payload) !== parts[3]) throw new Error('AUTH: Phiên đăng nhập không hợp lệ');
  if (+parts[1] < Date.now()) throw new Error('AUTH: Hết hạn đăng nhập, mời đăng nhập lại');
  const nick = decodeURIComponent(parts[0]), a = authMap_()[nick];
  if (!a || !a.pin_hash || a.ver !== parts[2]) throw new Error('AUTH: Mã đã được đặt lại, mời đăng nhập lại');
  if (!activeSet_().includes(nick)) throw new Error('AUTH: ' + nick + ' đang ở trạng thái nghỉ CLB. Nhờ admin cho quay lại');
  return { nick, admin: a.admin };
}
function activeMember_(nick) {
  const m = rows_('members').find((x) => x.nickname === nick && x.active !== false);
  if (!m) throw new Error('Không có thành viên ' + nick);
  return m;
}
/* Trang chọn tên: ai cũng gọi được, nên chỉ trả biệt danh + bậc + đã có mã chưa.
   Yêu cầu xin vào CLB: chỉ trả về yêu cầu gần nhất của chính máy đang hỏi (theo mã máy), không lộ người khác. */
function membersPublic_(b) {
  const au = authMap_(), dev = String((b && b.device) || '');
  let mine = null;
  if (/^[a-z0-9]{8,40}$/i.test(dev)) { const r = joinRows_().filter((x) => x.device === dev).pop(); if (r) mine = { nickname: r.nickname, status: r.status }; }
  return { ok: true, members: rows_('members').filter((m) => m.nickname && m.active !== false).map((m) => ({ nickname: m.nickname, tier: m.tier, has_pin: !!(au[m.nickname] && au[m.nickname].pin_hash) })), mine };
}

function checkPinFormat_(pin) { if (!/^\d{4,6}$/.test(String(pin || ''))) throw new Error('Mã phải gồm 4 đến 6 chữ số'); }
function setPin_(b) {
  const nick = String(b.nickname || '').trim();
  activeMember_(nick); checkPinFormat_(b.pin);
  const cur = authMap_()[nick];
  if (cur && cur.pin_hash) throw new Error('Tên này đã có mã. Quên mã thì nhờ admin đặt lại');
  const salt = Utilities.getUuid(), ver = String(Date.now());
  authWrite_(nick, { pin_hash: hashPin_(String(b.pin), salt), salt, pin_set_at: ver, last_login: now_() });
  const t = makeToken_(nick, ver);
  return { ok: true, nickname: nick, is_admin: !!(cur && cur.admin), token: t.token, exp: t.exp };
}
function login_(b) {
  const nick = String(b.nickname || '').trim(), cache = CacheService.getScriptCache(), key = 'fail_' + nick;
  const fails = +(cache.get(key) || 0);
  if (fails >= 5) throw new Error('Sai mã quá 5 lần. Thử lại sau 10 phút');
  activeMember_(nick);
  const a = authMap_()[nick];
  if (!a || !a.pin_hash) throw new Error('Tên này chưa có mã. Đặt mã mới để vào');
  if (hashPin_(String(b.pin || ''), a.salt) !== a.pin_hash) {
    cache.put(key, String(fails + 1), 600);
    throw new Error('Sai mã' + (fails + 1 >= 3 ? ` (còn ${5 - fails - 1} lần thử)` : ''));
  }
  cache.remove(key);
  authWrite_(nick, { last_login: now_() });
  const t = makeToken_(nick, a.ver);
  return { ok: true, nickname: nick, is_admin: a.admin, token: t.token, exp: t.exp };
}
function claimAdmin_(b) {
  const u = verifyToken_(b.token);
  adminPinOk_(b.admin_pin);
  authWrite_(u.nick, { is_admin: true });
  return { ok: true, nickname: u.nick, is_admin: true };
}
function resetPin_(b) {
  const nick = String(b.nickname || '').trim();
  activeMember_(nick);
  authWrite_(nick, { pin_hash: '', salt: '', pin_set_at: String(Date.now()) });
  return { ok: true, reset: nick };
}
function setAdmin_(b) {
  const nick = String(b.nickname || '').trim();
  activeMember_(nick);
  authWrite_(nick, { is_admin: !!b.is_admin });
  return { ok: true, nickname: nick, is_admin: !!b.is_admin };
}

/* ---------- 12. Thông tin cá nhân: ảnh đại diện, đổi biệt danh, đổi mã ----------
 * Ảnh lưu ở tab photos (ảnh vuông nhỏ dạng data URL, ≤ 45.000 ký tự), members.photo_url ghi "p:<phiên bản>"
 * để máy khách biết khi nào cần tải lại ảnh. Tên đầy đủ, giới tính, bậc: chỉ admin sửa. */
const PHOTO_COLS = ['nickname', 'data', 'updated_at'];
function photoSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('photos');
  if (!sh) { sh = ss.insertSheet('photos'); sh.getRange(1, 1, 1, PHOTO_COLS.length).setValues([PHOTO_COLS]); sh.setFrozenRows(1); }
  return sh;
}
function photos_() {
  const sh = photoSheet_(), last = sh.getLastRow(), out = {};
  if (last >= 2) sh.getRange(2, 1, last - 1, 3).getValues().forEach((r) => {
    const n = String(r[0] || '').trim(); if (n && r[1]) out[n] = { v: 'p:' + String(r[2] || '').replace(/^'/, ''), data: String(r[1]) };
  });
  return { ok: true, photos: out };
}
function memberRow_(nick) {
  const sh = sheet_('members'), last = sh.getLastRow(), col = COLS.members.indexOf('nickname') + 1;
  if (last < 2) return 0;
  const i = sh.getRange(2, col, last - 1, 1).getValues().findIndex((r) => String(r[0]).trim() === nick);
  return i < 0 ? 0 : i + 2;
}
function setPhoto_(b, u) {
  const data = String(b.data || '');
  if (data && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) throw new Error('Ảnh không hợp lệ');
  if (data.length > 45000) throw new Error('Ảnh quá lớn, chọn ảnh khác');
  const row = memberRow_(u.nick); if (!row) throw new Error('Không có thành viên ' + u.nick);
  const sh = photoSheet_(), last = sh.getLastRow();
  const names = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map((r) => String(r[0]).trim()) : [];
  const i = names.indexOf(u.nick), ver = String(Date.now());
  if (data) {
    const r = i >= 0 ? i + 2 : Math.max(last, 1) + 1;
    sh.getRange(r, 1, 1, 3).setValues([[u.nick, data, "'" + ver]]);
  } else if (i >= 0) sh.deleteRow(i + 2);
  sheet_('members').getRange(row, COLS.members.indexOf('photo_url') + 1).setValue(data ? 'p:' + ver : '');
  return { ok: true, nickname: u.nick, v: data ? 'p:' + ver : '' };
}
/* Đổi biệt danh: biệt danh là khoá nối mọi tab, nên đổi đồng loạt ở mọi cột chứa tên người. */
const NAME_COLS = { members: ['nickname'], matches: ['a1', 'a2', 'b1', 'b2', 'entered_by'], attendance: ['nickname'], ratings: ['nickname'], pool: ['a1', 'a2', 'b1', 'b2'] };
function renameCol_(sh, col, from, to) {
  const last = sh.getLastRow(); if (last < 2) return 0;
  const rg = sh.getRange(2, col, last - 1, 1), v = rg.getValues();
  let n = 0;
  v.forEach((r) => { if (String(r[0]).trim() === from) { r[0] = to; n++; } });
  if (n) rg.setValues(v);
  return n;
}
function renameMe_(b, u) {
  const to = String(b.new_nickname || '').trim().replace(/\s+/g, ' ');
  if (!to) throw new Error('Biệt danh không được để trống');
  if (to.length > 20) throw new Error('Biệt danh tối đa 20 ký tự');
  if (/[~|,;<>"'`\\]/.test(to)) throw new Error('Biệt danh không dùng các ký tự ~ | , ; < > " \' ` \\');
  if (to === u.nick) return { ok: true, nickname: to, unchanged: true };
  const taken = rows_('members').some((m) => String(m.nickname).trim().toLowerCase() === to.toLowerCase() && String(m.nickname).trim() !== u.nick);
  if (taken) throw new Error('Biệt danh này đã có người dùng');
  if (!memberRow_(u.nick)) throw new Error('Không có thành viên ' + u.nick);
  const ss = SpreadsheetApp.getActive();
  Object.keys(NAME_COLS).forEach((tab) => {
    const sh = ss.getSheetByName(tab); if (!sh) return;
    NAME_COLS[tab].forEach((c) => renameCol_(sh, COLS[tab].indexOf(c) + 1, u.nick, to));
  });
  renameCol_(authSheet_(), 1, u.nick, to);
  renameCol_(photoSheet_(), 1, u.nick, to);
  [['posts', POST_COLS, 'nickname'], ['likes', LIKE_COLS, 'nickname'], ['comments', CMT_COLS, 'nickname']].forEach(([n, cols, c]) => {   // bài, tim, bình luận Bảng tin đi theo biệt danh mới
    const sh = ss.getSheetByName(n); if (sh) renameCol_(sh, cols.indexOf(c) + 1, u.nick, to);
  });
  CacheService.getScriptCache().remove('auth');
  const a = authMap_()[to], t = makeToken_(to, a.ver);
  return { ok: true, nickname: to, is_admin: a.admin, token: t.token, exp: t.exp };
}
function changePin_(b, u) {
  const cache = CacheService.getScriptCache(), key = 'fail_' + u.nick, fails = +(cache.get(key) || 0);
  if (fails >= 5) throw new Error('Sai mã quá 5 lần. Thử lại sau 10 phút');
  const a = authMap_()[u.nick];
  if (hashPin_(String(b.old_pin || ''), a.salt) !== a.pin_hash) { cache.put(key, String(fails + 1), 600); throw new Error('Mã cũ không đúng'); }
  checkPinFormat_(b.new_pin);
  cache.remove(key);
  const salt = Utilities.getUuid(), ver = String(Date.now());
  authWrite_(u.nick, { pin_hash: hashPin_(String(b.new_pin), salt), salt, pin_set_at: ver });
  const t = makeToken_(u.nick, ver);
  return { ok: true, nickname: u.nick, is_admin: a.admin, token: t.token, exp: t.exp };
}

/* ---------- Bảng tin: ảnh / video thành viên đăng ----------
 * Tệp nằm ở máy chủ riêng (mã ở server/media). Ở đây chỉ giữ danh sách bài (tab posts) lượt tim (tab likes), bình luận (tab comments),
 * và cấp vé có chữ ký để máy khách tải tệp thẳng lên máy chủ đó.
 * Bật tính năng: ghi config media_host = https://media.pick.mia.vn và Script property PICK_MEDIA_SECRET = đúng PICK_SECRET của máy chủ.
 * Chưa có media_host thì feed_ trả host rỗng, máy khách tự ẩn và không tab nào được tạo. */
const POST_COLS = ['post_id', 'session_id', 'nickname', 'created_at', 'caption', 'items'];
const LIKE_COLS = ['post_id', 'nickname'];
const CMT_COLS = ['comment_id', 'post_id', 'nickname', 'created_at', 'text'];
const MEDIA_PATH = /^(\d{4}-\d{2}-\d{2})\/([0-9a-f]{24})\.(jpg|mp4)$/;
function mediaHost_() { return String(config_().media_host || '').trim().replace(/\/+$/, ''); }
function feedSheet_(name, cols, make) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh && make) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, cols.length).setValues([cols]); sh.setFrozenRows(1); }
  return sh;
}
function feedRows_(name, cols) {
  const sh = feedSheet_(name, cols, false), last = sh ? sh.getLastRow() : 0;
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, cols.length).getValues();
}
function signTicket_(payload) {
  const key = PropertiesService.getScriptProperties().getProperty('PICK_MEDIA_SECRET');
  if (!key) throw new Error('Bảng tin chưa được bật');
  const json = JSON.stringify(payload);
  const mac = Utilities.computeHmacSha256Signature(Utilities.newBlob(json).getBytes(), Utilities.newBlob(key).getBytes());
  return Utilities.base64EncodeWebSafe(json, Utilities.Charset.UTF_8).replace(/=+$/, '') + '.' + mac.map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function feedItem_(host, it) {
  const url = host + '/media/' + it.path;
  return { kind: it.kind, path: it.path, url, thumb: url.replace(/\.(jpg|mp4)$/, '_t.jpg'), dur: it.dur || 0 };
}
function feedPost_(host, r, likes, comments) {
  let items = []; try { items = JSON.parse(r[5] || '[]'); } catch (e) {}
  return { id: String(r[0]), sid: String(r[1]), by: String(r[2]), at: +r[3] || 0, caption: String(r[4] || ''), items: items.map((it) => feedItem_(host, it)), likes: likes || [], comments: comments || [] };
}
function feed_() {
  const host = mediaHost_();
  if (!host) return { ok: true, host: '', posts: [] };
  const likes = {};
  feedRows_('likes', LIKE_COLS).forEach((r) => { const id = String(r[0]); (likes[id] = likes[id] || []).push(String(r[1])); });
  const cmts = {};
  feedRows_('comments', CMT_COLS).forEach((r) => { if (!r[0]) return; const id = String(r[1]); (cmts[id] = cmts[id] || []).push({ id: String(r[0]), by: String(r[2]), at: +r[3] || 0, text: String(r[4] || '') }); });
  Object.keys(cmts).forEach((k) => cmts[k].sort((a, b) => a.at - b.at));
  const posts = feedRows_('posts', POST_COLS).filter((r) => r[0]).map((r) => feedPost_(host, r, likes[String(r[0])], cmts[String(r[0])])).sort((a, b) => b.at - a.at).slice(0, 100);
  return { ok: true, host, posts };
}
/* buổi gắn bài phải có trong tab sessions */
function feedSid_(sid) {
  sid = String(sid || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sid) || !rows_('sessions').some((x) => fmt_(x.session_id, 'date') === sid)) throw new Error('Không có buổi ' + sid + ' để gắn bài');
  return sid;
}
function mediaTicket_(b, u) {
  if (!mediaHost_()) throw new Error('Bảng tin chưa được bật');
  const sid = feedSid_(b.session_id);
  return { ok: true, ticket: signTicket_({ act: 'up', nick: u.nick, sid, exp: Date.now() + 30 * 60000 }) };
}
function postCreate_(b, u) {
  const host = mediaHost_(); if (!host) throw new Error('Bảng tin chưa được bật');
  const sid = feedSid_(b.session_id), caption = String(b.caption || '').trim().slice(0, 200), raw = Array.isArray(b.items) ? b.items : [];
  if (!raw.length || raw.length > 10) throw new Error('Mỗi bài từ 1 đến 10 tệp');
  const items = raw.map((it) => {
    const path = String(it && it.path || ''), m = MEDIA_PATH.exec(path);
    if (!m || m[1] !== sid) throw new Error('Tệp không hợp lệ');
    return { kind: m[3] === 'mp4' ? 'video' : 'image', path, dur: m[3] === 'mp4' ? Math.max(0, Math.round(+it.dur || 0)) : 0 };
  });
  const at = Date.now(), id = 'P' + at.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  const row = [id, sid, u.nick, at, caption, JSON.stringify(items)];
  feedSheet_('posts', POST_COLS, true).appendRow(row);
  return { ok: true, post: feedPost_(host, row, [], []) };
}
function postLike_(b, u) {
  const id = String(b.post_id || '');
  if (!feedRows_('posts', POST_COLS).some((r) => String(r[0]) === id)) throw new Error('Bài này không còn');
  const sh = feedSheet_('likes', LIKE_COLS, true), i = feedRows_('likes', LIKE_COLS).findIndex((r) => String(r[0]) === id && String(r[1]) === u.nick);
  if (b.on && i < 0) sh.appendRow([id, u.nick]);
  if (!b.on && i >= 0) sh.deleteRow(i + 2);
  return { ok: true };
}
/* người đăng hoặc admin xoá bài; trả vé xoá từng tệp để máy khách báo máy chủ ảnh dọn tệp */
function postDelete_(b, u) {
  const id = String(b.post_id || ''), rows = feedRows_('posts', POST_COLS), i = rows.findIndex((r) => String(r[0]) === id);
  if (i < 0) return { ok: true, tickets: [] };
  if (String(rows[i][2]) !== u.nick && !u.admin) throw new Error('Chỉ người đăng hoặc admin xoá được bài này');
  let items = []; try { items = JSON.parse(rows[i][5] || '[]'); } catch (e) {}
  feedSheet_('posts', POST_COLS, false).deleteRow(i + 2);
  const lk = feedSheet_('likes', LIKE_COLS, false);
  if (lk) feedRows_('likes', LIKE_COLS).map((r, k) => (String(r[0]) === id ? k + 2 : 0)).filter(Boolean).reverse().forEach((r) => lk.deleteRow(r));
  const cm = feedSheet_('comments', CMT_COLS, false);
  if (cm) feedRows_('comments', CMT_COLS).map((r, k) => (String(r[1]) === id ? k + 2 : 0)).filter(Boolean).reverse().forEach((r) => cm.deleteRow(r));
  return { ok: true, tickets: items.map((it) => signTicket_({ act: 'del', path: it.path, exp: Date.now() + 10 * 60000 })) };
}
/* bình luận: thành viên đã đăng nhập viết (tối đa 300 ký tự); người viết hoặc admin xoá */
function commentAdd_(b, u) {
  const id = String(b.post_id || ''), text = String(b.text || '').trim().slice(0, 300);
  if (!text) throw new Error('Bình luận trống');
  if (!feedRows_('posts', POST_COLS).some((r) => String(r[0]) === id)) throw new Error('Bài này không còn');
  const at = Date.now(), cid = 'C' + at.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  feedSheet_('comments', CMT_COLS, true).appendRow([cid, id, u.nick, at, text]);
  return { ok: true, comment: { id: cid, by: u.nick, at, text } };
}
function commentDelete_(b, u) {
  const sh = feedSheet_('comments', CMT_COLS, false); if (!sh) return { ok: true };
  const rows = feedRows_('comments', CMT_COLS), i = rows.findIndex((r) => String(r[0]) === String(b.comment_id || ''));
  if (i < 0) return { ok: true };
  if (String(rows[i][2]) !== u.nick && !u.admin) throw new Error('Chỉ người viết hoặc admin xoá được bình luận này');
  sh.deleteRow(i + 2);
  return { ok: true };
}
