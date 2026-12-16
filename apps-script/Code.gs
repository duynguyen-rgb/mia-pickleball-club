/**
 * MIA Pickleball Club — cổng đọc/ghi cho Google Sheet "MIA Pickleball Club - Database".
 * Cài: mở sheet → Tiện ích mở rộng → Apps Script → dán toàn bộ file này → Triển khai → Ứng dụng web.
 * Mã PIN admin KHÔNG để trong mã: đặt ở Cài đặt dự án → Thuộc tính tập lệnh → ADMIN_PIN.
 *
 * GET  ?action=all                → toàn bộ dữ liệu web cần (thành viên, buổi, điểm danh, trận, điểm, tham số)
 * POST {action:"going", session_id, nickname, going:true|false}          → thành viên bấm "Tôi đi"
 * POST {action:"save_matches", pin, session:{...}, matches:[...]}        → admin lưu lịch trận + tỷ số của 1 buổi
 * POST {action:"close_session", pin, session_id}                         → admin chốt buổi (chơi thật thì tính điểm)
 * POST {action:"reopen_session", pin, session_id}                        → admin mở lại buổi vừa chốt
 * POST gửi dạng text/plain (JSON trong thân) để trình duyệt không phải hỏi trước.
 */

const TZ = 'Asia/Ho_Chi_Minh';
const COLS = {
  members: ['member_id', 'nickname', 'full_name', 'tier', 'photo_url', 'joined_date', 'active', 'note'],
  sessions: ['session_id', 'date', 'start_time', 'end_time', 'phase', 'courts', 'status', 'closed_at', 'note'],
  attendance: ['session_id', 'nickname', 'status', 'source', 'updated_at'],
  matches: ['match_id', 'session_id', 'round_no', 'court_no', 'a1', 'a2', 'b1', 'b2', 'score_a', 'score_b', 'status', 'entered_by', 'updated_at'],
  ratings: ['session_id', 'nickname', 'phase', 'rating_before', 'rating_after', 'delta', 'games_total', 'wins_total', 'partners_total', 'season', 'season_rating', 'computed_at']
};

/* ---------- vào / ra ---------- */
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'all';
  try {
    if (action === 'all') return json_(readAll_());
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
      case 'going': out = going_(body); break;
      case 'save_matches': requirePin_(body); out = saveMatches_(body); break;
      case 'close_session': requirePin_(body); out = closeSession_(body.session_id); break;
      case 'reopen_session': requirePin_(body); out = reopenSession_(body.session_id); break;
      case 'check_pin': requirePin_(body); out = { ok: true }; break;
      default: out = { ok: false, error: 'Không có thao tác ' + body.action };
    }
    CacheService.getScriptCache().remove('all');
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

function requirePin_(body) {
  const pin = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  if (!pin) throw new Error('Chưa đặt ADMIN_PIN trong thuộc tính tập lệnh');
  if (String(body.pin || '') !== String(pin)) throw new Error('Sai mã PIN admin');
}

/* ---------- đọc sheet ---------- */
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

function readAll_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('all');
  if (hit) return JSON.parse(hit);
  const members = rows_('members').map((m) => ({
    nickname: m.nickname, tier: m.tier, photo_url: m.photo_url, active: m.active !== false, joined_date: m.joined_date
  }));
  const data = {
    ok: true,
    generated_at: fmt_(new Date()),
    config: config_(),
    members,
    sessions: rows_('sessions'),
    attendance: rows_('attendance'),
    matches: rows_('matches', ['check', 'winner']),
    ratings: rows_('ratings')
  };
  const text = JSON.stringify(data);
  if (text.length < 95000) cache.put('all', text, 60);
  return data;
}

/* ---------- ghi ---------- */
function now_() { return new Date(); }

function phaseFor_(sessionId) {
  const start = config_().official_start || '2027-01-04';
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

function going_(b) {
  const sid = String(b.session_id || ''), nick = String(b.nickname || '').trim();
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
  if (!Number.isInteger(a) || !Number.isInteger(b)) return false;
  const w = Math.max(a, b), l = Math.min(a, b);
  if (w < 11) return false;
  return w === 11 ? l <= 9 : w - l === 2;
}

function saveMatches_(b) {
  const sess = b.session || {};
  const sid = String(sess.session_id || '');
  const cur = rows_('sessions').find((s) => s.session_id === sid);
  if (cur && cur.status === 'closed') throw new Error('Buổi đã chốt. Mở lại trước khi sửa');
  ensureSession_(sid, { phase: sess.phase || phaseFor_(sid), courts: sess.courts || '' });

  const names = rows_('members').map((m) => m.nickname);
  const incoming = (b.matches || []).map((m, k) => {
    const four = [m.a1, m.a2, m.b1, m.b2].map((x) => String(x || '').trim());
    if (four.some((x) => !names.includes(x))) throw new Error('Trận ' + (k + 1) + ': có tên chưa có trong danh sách thành viên');
    if (new Set(four).size < 4) throw new Error('Trận ' + (k + 1) + ': một người bị xếp 2 lần');
    const scored = m.score_a !== '' && m.score_a !== null && m.score_a !== undefined;
    if (scored && !validScore_(m.score_a, m.score_b)) throw new Error('Trận ' + (k + 1) + ': tỷ số sai luật');
    const id = m.match_id || (sid + '-R' + String(m.round_no || 0).padStart(2, '0') + 'C' + (m.court_no || 0) + '-' + (k + 1));
    return ["'" + id, "'" + sid, m.round_no || '', m.court_no || '', four[0], four[1], four[2], four[3],
      scored ? Number(m.score_a) : '', scored ? Number(m.score_b) : '', m.status || (scored ? 'played' : 'planned'), 'admin', now_()];
  });

  const sh = sheet_('matches');
  const keep = rows_('matches').filter((m) => m.session_id !== sid).map((m) =>
    COLS.matches.map((c, i) => (i < 2 ? "'" + m[c] : (c === 'updated_at' && m[c] ? new Date(m[c]) : m[c]))));
  const all = keep.concat(incoming);
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, COLS.matches.length).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, COLS.matches.length).setValues(all);
  return { ok: true, saved: incoming.length };
}

/* ---------- chốt buổi và tính điểm (luật MIA Rating v1.0) ---------- */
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
  const TIER = { A: +cfg.tier_a_start || 1100, B: +cfg.tier_b_start || 1000, C: +cfg.tier_c_start || 900 };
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

function reopenSession_(sid) {
  sid = String(sid || '');
  const sessions = rows_('sessions');
  const s = sessions.find((x) => x.session_id === sid);
  if (!s) throw new Error('Không có buổi ' + sid);
  const later = sessions.filter((x) => x.status === 'closed' && x.session_id > sid && x.phase === s.phase);
  if (later.length) throw new Error('Chỉ mở lại được buổi chốt gần nhất');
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
