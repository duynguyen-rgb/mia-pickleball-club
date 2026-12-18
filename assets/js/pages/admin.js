/* Dữ liệu thật: đọc/ghi Google Sheet qua PB (assets/js). Nháp lưu trên máy, tự lưu lên hệ thống sau mỗi lần sửa. */
let M = null, loadErr = '';
let NAMES = [], MEMBERS = {};                    // tên: [bậc, điểm, số trận đã có trước buổi này]
let PIN = PB.adminView() ? 'session' : (PB.ls.get('pb_admin_pin') || '');
let SESSION = null, SID = '', KEY = '', S = null, choices = [];
let sync = { st: 'idle', msg: '' }, saveTimer = 0, saving = null;

const TIER = { A: 1050, B: 1000, C: 900, D: 800, E: 700 };
const W_PT = 40, W_PH = 8, W_OT = 6, W_OH = 1, W_BAL = 1 / 25;
const { $, esc } = PB.ui;
const store = PB.ls;
const pad = PB.pad;
const DOW_LONG = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffle(a, r) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const pk = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
const phaseOf = (sid) => M.P.phaseOf(sid);

/* ---- các buổi admin chọn được: buổi đang làm (tới 2 giờ sau giờ kết thúc) + 4 buổi trước ---- */
function sessionChoices() {
  const cur = PB.nextSession(M.P, new Date(), 2), out = [cur.date];
  const d = new Date(cur.date);
  while (out.length < 5) { d.setDate(d.getDate() - 1); if (M.P.days.includes(d.getDay())) out.push(new Date(d)); }
  Object.values(M.sessions).filter((s) => s.status !== 'closed' && s.matches.length && s.sid < PB.sidOf(out[out.length - 1])).forEach((s) => out.push(s.date));
  return out;
}

/* ---- dựng trạng thái 1 buổi từ máy chủ ---- */
function fromServer(sid) {
  const s = M.sessions[sid];
  const going = s ? Object.entries(s.attendance).filter(([, v]) => v === 'going' || v === 'present').map(([n]) => n) : [];
  const ms = s ? s.matches : [];
  const present = NAMES.filter((n) => going.includes(n) || ms.some((m) => [...m.A, ...m.B].includes(n)));
  const str = (v) => (v === null || v === undefined ? '' : String(v));
  const byCourt = ms.some((m) => m.court);
  const st = { mode: ms.length ? (byCourt ? 'trial' : 'real') : (phaseOf(sid) === 'trial' ? 'trial' : 'real'), present, removed: [], courts: 0, nRounds: 6, rounds: [], real: [], closed: !!s && s.status === 'closed', dirty: false };
  if (byCourt) {
    const g = {};
    ms.forEach((m) => { (g[m.round] ||= []).push({ court: m.court, A: m.A.slice(), B: m.B.slice(), sa: str(m.sa), sb: str(m.sb) }); });
    st.rounds = Object.keys(g).map(Number).sort((a, b) => a - b).map((no, i) => {
      const matches = g[no].sort((a, b) => a.court - b.court), inR = new Set(matches.flatMap((m) => [...m.A, ...m.B]));
      return { no: i + 1, matches, sitting: present.filter((p) => !inR.has(p)), edited: true };
    });
    st.nRounds = Math.max(st.nRounds, st.rounds.length);
  } else st.real = ms.map((m) => ({ A: m.A.slice(), B: m.B.slice(), sa: str(m.sa), sb: str(m.sb) }));
  return st;
}
function pickSession(date) {
  SESSION = date; SID = PB.sidOf(date); KEY = 'pb_admin_' + SID.replace(/-/g, '');
  const before = M.matches.filter((m) => m.played && m.sid < SID && M.sessions[m.sid].status === 'closed');
  MEMBERS = {};
  NAMES.forEach((n) => { MEMBERS[n] = [M.byName[n].tier, M.players[n].exact, 0]; });
  before.forEach((m) => [...m.A, ...m.B].forEach((p) => { if (MEMBERS[p]) MEMBERS[p][2]++; }));
  const srv = fromServer(SID);
  let local = null;
  try { local = JSON.parse(store.get(KEY)); } catch (e) {}
  if (local && local.dirty && !srv.closed) S = local;
  else if (local && !srv.closed && !srv.rounds.length && !srv.real.length) {
    S = local; S.closed = false;
    srv.present.forEach((n) => { if (!S.present.includes(n) && !(S.removed || []).includes(n)) S.present.push(n); });
  } else {
    S = srv;
    if (local && !srv.closed) srv.present = Array.from(new Set([...srv.present.filter((n) => !(local.removed || []).includes(n)), ...(local.present || [])]));
    if (local) { S.courts = local.courts || 0; S.nRounds = Math.max(S.nRounds, local.nRounds || 6); }
  }
  S.present = (S.present || []).filter((n) => MEMBERS[n]);
  S.removed = S.removed || [];
  store.set(KEY, JSON.stringify(S));
  sync = { st: S.dirty ? 'pending' : 'idle', msg: '' };
}

/* ---- lưu: nháp trên máy ngay, lên hệ thống sau 1,5 giây ---- */
const save = () => {
  S.dirty = true; store.set(KEY, JSON.stringify(S));
  sync = { st: 'pending', msg: '' }; showSync();
  clearTimeout(saveTimer); saveTimer = setTimeout(pushNow, 1500);
};
function payload() {
  const row = (m, round, court) => {
    const ok = check(m.sa, m.sb).s === 'ok';
    return { round_no: round, court_no: court, a1: m.A[0], a2: m.A[1], b1: m.B[0], b2: m.B[1], score_a: ok ? +m.sa : '', score_b: ok ? +m.sb : '', status: ok ? 'played' : 'planned' };
  };
  const matches = S.mode === 'trial' ? S.rounds.flatMap((r) => r.matches.map((m) => row(m, r.no, m.court))) : S.real.map((m, i) => row(m, i + 1, ''));
  return { action: 'save_matches', pin: PIN, session: { session_id: SID, phase: phaseOf(SID), courts: courts() || '' }, matches };
}
async function pushNow() {
  clearTimeout(saveTimer);
  if (!S || S.closed || !S.dirty) return true;
  if (saving) { await saving.catch(() => {}); if (!S.dirty) return true; }
  if (allMatches().some((m) => check(m.sa, m.sb).s === 'bad')) { sync = { st: 'blocked', msg: 'Còn trận sai luật nên chưa lưu lên hệ thống' }; showSync(); return false; }
  sync = { st: 'saving', msg: '' }; showSync();
  const snap = JSON.stringify(S), body = payload();
  saving = PB.post(body);
  try {
    await saving;
    if (JSON.stringify(S) === snap) { S.dirty = false; store.set(KEY, JSON.stringify(S)); }
    sync = { st: S.dirty ? 'pending' : 'saved', msg: '' }; showSync();
    if (S.dirty) saveTimer = setTimeout(pushNow, 800);
    return !S.dirty;
  } catch (e) {
    const msg = String(e.message || e);
    if (/PIN/.test(msg)) { PIN = ''; store.set('pb_admin_pin', null); }
    sync = { st: 'error', msg }; showSync();
    if (!PIN) askPin();
    return false;
  } finally { saving = null; }
}
function showSync() {
  const el = $('#sync'); if (!el) return;
  const t = { idle: '', pending: 'Có thay đổi, sắp lưu…', saving: 'Đang lưu lên hệ thống…', saved: '✓ Đã lưu lên hệ thống', blocked: sync.msg, error: 'Chưa lưu được: ' + sync.msg }[sync.st] || '';
  el.textContent = t;
  el.style.color = sync.st === 'saved' ? 'var(--ok)' : sync.st === 'error' || sync.st === 'blocked' ? 'var(--bad)' : 'var(--sub)';
  if (sync.st === 'error') el.innerHTML = esc(t) + ' · <button type="button" id="retry" style="border:0;background:none;color:inherit;text-decoration:underline;font:inherit;padding:4px">thử lại</button>';
  const rb = $('#retry'); if (rb) rb.onclick = () => { S.dirty = true; pushNow(); };
}
addEventListener('beforeunload', (e) => { if (S && S.dirty && sync.st !== 'blocked') { pushNow(); e.preventDefault(); e.returnValue = ''; } });

/* ---- mã PIN admin (lưu trên máy này) ---- */
function askPin(first) {
  openSheet(`<h2>Mã PIN admin</h2><p>${first ? 'Trang này chỉ dành cho admin CLB.' : 'Mã PIN đã đổi hoặc chưa nhập.'} Nhập một lần, máy này sẽ nhớ.</p>
    <input class="sc" id="pinIn" type="password" inputmode="numeric" autocomplete="off" aria-label="Mã PIN admin" style="width:100%;height:52px;font-size:24px;letter-spacing:.3em;text-align:center;margin-bottom:8px">
    <div class="err" id="pinErr" style="text-align:center"></div>
    <button class="primary" id="pinGo" type="button">Vào trang admin</button>
    <a class="backlink" href="buoi.html" style="display:block;text-align:center;margin-top:12px">‹ Về trang thành viên</a>`, true);
  const inp = $('#pinIn'), go = $('#pinGo'), er = $('#pinErr');
  inp.focus();
  const run = async () => {
    if (!inp.value.trim()) return;
    go.disabled = true; go.textContent = 'Đang kiểm tra…'; er.textContent = '';
    try {
      await PB.post({ action: 'check_pin', pin: inp.value.trim() });
      PIN = inp.value.trim(); store.set('pb_admin_pin', PIN);
      closeSheet(true); render(); if (S && S.dirty) pushNow();
    } catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = 'Vào trang admin'; }
  };
  go.onclick = run; inp.onkeydown = (e) => { if (e.key === 'Enter') run(); };
}

const autoCourts = () => Math.min(3, Math.floor(S.present.length / 4));
const courts = () => Math.min(S.courts || autoCourts(), Math.floor(S.present.length / 4));

/* ---- luật tỷ số ---- */
function check(sa, sb) {
  if (sa === '' && sb === '') return { s: 'todo' };
  if (sa === '' || sb === '') return { s: 'todo' };
  const a = +sa, b = +sb;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return { s: 'bad', why: 'điểm phải là số' };
  if (a === b) return { s: 'bad', why: 'không có hòa' };
  const w = Math.max(a, b), l = Math.min(a, b);
  if (w < 11) return { s: 'bad', why: 'chưa đội nào chạm 11' };
  if (w === 11 && l > 9) return { s: 'bad', why: `${w}–${l} chưa hợp lệ, phải hơn 2 điểm` };
  if (w > 11 && w - l !== 2) return { s: 'bad', why: `${w}–${l} sai: quá 11 thì phải cách đúng 2 điểm` };
  return { s: 'ok' };
}

/* ---- ghép cặp (chuyển từ thuật toán đã thử: đều trận, tránh lặp đồng đội/đối thủ, cân bậc) ---- */
function* pairings(p) {
  if (!p.length) { yield []; return; }
  const a = p[0];
  for (let i = 1; i < p.length; i++) {
    const rest = p.slice(1, i).concat(p.slice(i + 1));
    for (const x of pairings(rest)) yield [[a, p[i]], ...x];
  }
}
function* matchings(pairs) {
  if (!pairs.length) { yield []; return; }
  const a = pairs[0];
  for (let i = 1; i < pairs.length; i++) {
    const rest = pairs.slice(1, i).concat(pairs.slice(i + 1));
    for (const x of matchings(rest)) yield [[a, pairs[i]], ...x];
  }
}
function plan(keep) {
  const r = rng(Date.now() & 0xffff);
  const tp = {}, to = {}, tn = {}, hn = {};
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  NAMES.forEach((n) => { hn[n] = MEMBERS[n][2]; });
  keep.forEach((rd) => rd.matches.forEach((m) => {
    inc(tp, pk(...m.A)); inc(tp, pk(...m.B));
    m.A.forEach((x) => m.B.forEach((y) => inc(to, pk(x, y))));
    [...m.A, ...m.B].forEach((p) => inc(tn, p));
  }));
  let order = shuffle(S.present, r);
  const nC = courts(), out = [];
  for (let k = keep.length; k < S.nRounds && nC > 0; k++) {
    const cand = order.slice().sort((a, b) => ((tn[a] || 0) - (tn[b] || 0)) || ((hn[a] + (tn[a] || 0)) - (hn[b] + (tn[b] || 0))) || (order.indexOf(a) - order.indexOf(b)));
    const playing = cand.slice(0, nC * 4), sitting = cand.slice(nC * 4);
    let best = null, bestC = Infinity;
    for (const pairs of pairings(playing)) {
      const pc = pairs.reduce((t, p) => t + W_PT * (tp[pk(...p)] || 0), 0);
      if (pc >= bestC) continue;
      for (const m of matchings(pairs)) {
        let c = pc;
        for (const [ta, tb] of m) {
          for (const x of ta) for (const y of tb) c += W_OT * (to[pk(x, y)] || 0);
          const sa = TIER[MEMBERS[ta[0]][0]] + TIER[MEMBERS[ta[1]][0]], sb = TIER[MEMBERS[tb[0]][0]] + TIER[MEMBERS[tb[1]][0]];
          c += W_BAL * Math.abs(sa - sb) / 2;
        }
        c += r() * 1e-6;
        if (c < bestC) { bestC = c; best = m; }
      }
    }
    const matches = best.map(([A, B], i) => {
      inc(tp, pk(...A)); inc(tp, pk(...B));
      A.forEach((x) => B.forEach((y) => inc(to, pk(x, y))));
      [...A, ...B].forEach((p) => inc(tn, p));
      return { court: i + 1, A, B, sa: '', sb: '' };
    });
    out.push({ no: k + 1, matches, sitting });
    order = sitting.concat(order.filter((p) => !sitting.includes(p)));
  }
  return out;
}

const fmt = (v) => PB.ui.signed(v, 1);

/* ---- danh sách trận theo chế độ ---- */
const allMatches = () => (S.mode === 'trial' ? S.rounds.flatMap((r) => r.matches) : S.real);

/* ---- vẽ ---- */
function teamLine(t, cls, ref, side) {
  const names = ref ? t.map((n, i) => `<button class="pn" type="button" data-pn="${ref}|${side}|${i}" aria-label="Đổi ${esc(n)}">${esc(n)}</button>`) : t.map(esc);
  return `<div class="${cls}">${names.join(' + ')}</div>`;
}
const unscored = (m) => m.sa === '' && m.sb === '';
function rowHtml(m, ref, label) {
  const editable = S.mode === 'trial' && !S.closed && ref.startsWith('t-');
  const c = check(m.sa, m.sb), aw = c.s === 'ok' && +m.sa > +m.sb, bw = c.s === 'ok' && +m.sb > +m.sa;
  const st = c.s === 'ok' ? 'Hợp lệ' : c.s === 'bad' ? 'Sai luật' : 'Chưa nhập';
  return `<div class="row ${c.s}" data-ref="${ref}">
    <div class="teams">${label ? `<div class="court">${label}</div>` : ''}${teamLine(m.A, 'a' + (aw ? ' win' : ''), editable && ref, 'A')}${teamLine(m.B, 'b' + (bw ? ' win' : ''), editable && ref, 'B')}</div>
    <input class="sc" inputmode="numeric" maxlength="2" aria-label="Điểm ${esc(m.A.join(' và '))}" value="${esc(m.sa)}" placeholder="–" data-side="sa" ${S.closed ? 'disabled' : ''}>
    <input class="sc" inputmode="numeric" maxlength="2" aria-label="Điểm ${esc(m.B.join(' và '))}" value="${esc(m.sb)}" placeholder="–" data-side="sb" ${S.closed ? 'disabled' : ''}>
    <span class="st">${st}</span>
    ${!S.closed && (S.mode === 'real' || editable) ? `<button class="del" type="button" data-del="${ref}" aria-label="Xoá trận">✕</button>` : ''}
  </div>`;
}
function render() {
  if (!M || !PIN || !S || !NAMES.length) {
    const msg = !M ? (loadErr ? 'Chưa tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.' : 'Đang tải dữ liệu…')
      : !NAMES.length ? 'Chưa có thành viên. Thêm danh sách vào tab members của Google Sheet trước.' : 'Nhập mã PIN admin để tiếp tục.';
    $('#app').innerHTML = `<div class="top"><a class="backlink" href="buoi.html">‹ Trang thành viên</a><span class="badge">ADMIN</span></div><div class="empty" style="margin:18px 16px">${msg}</div>`;
    $('#err').textContent = ''; $('#closeBtn').style.display = 'none';
    return;
  }
  $('#closeBtn').style.display = '';
  const nC = courts(), entered = allMatches().filter((m) => check(m.sa, m.sb).s === 'ok').length;
  const absentInPlan = S.mode === 'trial' && S.rounds.some((r) => r.matches.every((m) => m.sa === '' && m.sb === '') && r.matches.some((m) => [...m.A, ...m.B].some((p) => !S.present.includes(p))));
  const newcomers = S.mode === 'trial' && S.rounds.length && S.present.some((p) => !S.rounds.some((r) => r.sitting.includes(p) || r.matches.some((m) => [...m.A, ...m.B].includes(p))));
  const planWarn = S.mode === 'trial' && !S.closed ? planWarnings() : [];
  let body = '';
  if (S.mode === 'trial') {
    body = S.rounds.length
      ? S.rounds.map((r, ri) => `<div class="gt">Lượt ${r.no}${r.sitting.length ? ` · nghỉ: <span>${r.sitting.map(esc).join(', ')}</span>` : ''}</div>
          ${r.matches.map((m, mi) => rowHtml(m, `t-${ri}-${mi}`, `Sân ${m.court}`)).join('')}`).join('')
      : `<div class="empty">Chưa có lịch trận. Kiểm tra danh sách có mặt rồi bấm <b>Xếp trận</b>.</div>`;
  } else {
    body = (S.real.length
      ? S.real.map((m, i) => rowHtml(m, `r-${i}`, `Trận ${i + 1}`)).join('')
      : `<div class="empty">Chơi thật: thành viên tự chọn đồng đội. Đánh xong trận nào thì bấm <b>+ Thêm trận</b> để ghi.</div>`)
      + (S.closed ? '' : `<button class="addm" type="button" id="addBtn">+ Thêm trận</button>`);
  }
  $('#app').innerHTML = `
    <div class="top"><a class="backlink" href="buoi.html">‹ Trang thành viên</a><span class="badge">ADMIN</span></div>
    <header>
      <div><h1>${DOW_LONG[SESSION.getDay()]} ${pad(SESSION.getDate())}/${pad(SESSION.getMonth() + 1)}</h1>
        <div class="meta">${phaseOf(SID) === 'trial' ? 'Ghi thử' : 'Chơi thật'} · ${nC} sân · ${entered}/${allMatches().length} trận đã nhập${S.closed ? ' · <b style="color:var(--ok)">Đã chốt</b>' : ''}</div></div>
      ${S.mode === 'trial' && !S.closed ? `<button class="btn" type="button" id="planBtn">${S.rounds.length ? 'Xếp lại trận' : 'Xếp trận'}</button>` : ''}
    </header>
    <div class="opts" style="flex-wrap:wrap">Buổi <span class="grp">${choices.map((d) => `<button type="button" class="${PB.sidOf(d) === SID ? 'on' : ''}" data-day="${PB.sidOf(d)}">${DOW[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}</button>`).join('')}</span></div>
    <div class="meta" id="sync" style="margin:8px 16px 0;min-height:16px"></div>
    <div class="mode" role="group" aria-label="Cách nhập trận">
      <button type="button" aria-pressed="${S.mode === 'trial'}" data-mode="trial" ${S.closed ? 'disabled' : ''}>Máy xếp trận</button>
      <button type="button" aria-pressed="${S.mode === 'real'}" data-mode="real" ${S.closed ? 'disabled' : ''}>Tự chọn · ghi từng trận</button>
    </div>
    <div class="lbl"><span>Có mặt (<b>${S.present.length}</b>) · chạm để bỏ</span><span>${S.present.length < 4 ? 'Cần ít nhất 4 người' : ''}</span></div>
    <div class="people">
      ${NAMES.filter((n) => S.present.includes(n) || S._shown?.includes(n)).map((n) => `<button class="pchip${S.present.includes(n) ? '' : ' off'}" type="button" data-p="${esc(n)}" aria-pressed="${S.present.includes(n)}" ${S.closed ? 'disabled' : ''}>${esc(n)}</button>`).join('')}
      ${S.closed ? '' : '<button class="pchip add" type="button" id="addP">+ Thêm người</button>'}
    </div>
    ${S.mode === 'trial' && !S.closed ? `<div class="opts">Sân
      <span class="grp">${[0, 2, 3].map((c) => `<button type="button" class="${S.courts === c ? 'on' : ''}" data-c="${c}">${c ? c : 'Tự động'}</button>`).join('')}</span>
      Lượt <span class="grp">${[5, 6, 7, 8].map((c) => `<button type="button" class="${S.nRounds === c ? 'on' : ''}" data-r="${c}">${c}</button>`).join('')}</span></div>` : ''}
    ${planWarn.length ? `<div class="warn">${planWarn.map((w) => `• ${w}`).join('<br>')}</div>` : ''}
    ${absentInPlan || newcomers ? `<div class="warn">Danh sách có mặt đã đổi so với lịch trận. Bấm <b>Xếp lại trận</b>: các lượt đã nhập điểm được giữ nguyên.</div>` : ''}
    <div class="rounds${S.mode === 'real' ? ' real' : ''}">${body}</div>`;
  bind();
  dock();
  showSync();
}
function dock() {
  const list = allMatches(), bad = [], todo = [];
  list.forEach((m) => { const c = check(m.sa, m.sb); if (c.s === 'bad') bad.push([m, c]); if (c.s === 'todo') todo.push(m); });
  const ok = list.length - bad.length - todo.length;
  const err = $('#err'), btn = $('#closeBtn');
  err.className = 'err';
  if (S.closed) {
    err.className = 'err okmsg'; err.textContent = 'Buổi đã chốt. Bảng xếp hạng sẽ cập nhật theo buổi này.';
    btn.textContent = 'Mở lại để sửa'; btn.className = 'close reopen'; btn.disabled = false; return;
  }
  btn.className = 'close';
  if (bad.length) {
    const [m, c] = bad[0];
    const where = S.mode === 'trial' ? (() => { for (const r of S.rounds) { const i = r.matches.indexOf(m); if (i >= 0) return `Lượt ${r.no} · sân ${m.court}`; } })() : `Trận ${S.real.indexOf(m) + 1}`;
    err.textContent = `${where}: ${c.why}`;
  } else err.textContent = list.length ? '' : '';
  const parts = [];
  if (bad.length) parts.push(`${bad.length} trận sai`);
  if (todo.length) parts.push(`${todo.length} chưa nhập`);
  btn.textContent = parts.length ? `Chốt buổi · ${parts.join(', ')}` : ok ? `Chốt buổi · ${ok} trận` : 'Chốt buổi';
  btn.disabled = bad.length > 0 || ok === 0;
}
function refreshRow(el, m) {
  const c = check(m.sa, m.sb);
  el.classList.remove('ok', 'bad', 'todo'); el.classList.add(c.s);
  el.querySelector('.st').textContent = c.s === 'ok' ? 'Hợp lệ' : c.s === 'bad' ? 'Sai luật' : 'Chưa nhập';
  const aw = c.s === 'ok' && +m.sa > +m.sb, bw = c.s === 'ok' && +m.sb > +m.sa;
  el.querySelector('.teams .a').classList.toggle('win', aw);
  el.querySelector('.teams .b').classList.toggle('win', bw);
}
function matchOf(ref) {
  const [t, a, b] = ref.split('-');
  return t === 't' ? S.rounds[+a].matches[+b] : S.real[+a];
}
function bind() {
  document.querySelectorAll('.row').forEach((el) => {
    const m = matchOf(el.dataset.ref);
    el.querySelectorAll('input').forEach((inp) => {
      inp.oninput = () => {
        inp.value = inp.value.replace(/\D/g, '');
        m[inp.dataset.side] = inp.value; save(); refreshRow(el, m); dock();
        const meta = document.querySelector('.meta');
        if (meta) meta.innerHTML = meta.innerHTML.replace(/\d+\/\d+ trận đã nhập/, `${allMatches().filter((x) => check(x.sa, x.sb).s === 'ok').length}/${allMatches().length} trận đã nhập`);
        if (inp.dataset.side === 'sa' && inp.value.length === 2) inp.nextElementSibling.focus();
      };
    });
  });
  document.querySelectorAll('[data-p]').forEach((b) => {
    b.onclick = () => {
      const n = b.dataset.p;
      S._shown = Array.from(new Set([...(S._shown || []), ...S.present]));
      S.present = S.present.includes(n) ? S.present.filter((x) => x !== n) : [...S.present, n];
      S.removed = S.present.includes(n) ? (S.removed || []).filter((x) => x !== n) : Array.from(new Set([...(S.removed || []), n]));
      save(); render();
    };
  });
  document.querySelectorAll('[data-day]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.day === SID) return;
      if (S.dirty) { const ok = await pushNow(); if (!ok && !await PB.ask({ t: 'Buổi này chưa lưu lên hệ thống', d: 'Nháp vẫn giữ trên máy này. Vẫn chuyển buổi?', ok: 'Vẫn chuyển', danger: true })) return; }
      pickSession(choices.find((d) => PB.sidOf(d) === b.dataset.day)); render(); showSync();
    };
  });
  document.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { S.courts = +b.dataset.c; save(); render(); }; });
  document.querySelectorAll('[data-r]').forEach((b) => { b.onclick = () => { S.nRounds = +b.dataset.r; save(); render(); }; });
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.onclick = async () => {
      if (S.mode === b.dataset.mode) return;
      if (allMatches().some((m) => m.sa !== '' || m.sb !== '') && !await PB.ask({ t: 'Đổi giai đoạn?', d: 'Các trận đã nhập ở giai đoạn kia sẽ bị ẩn.', ok: 'Đổi giai đoạn', icon: 'swap' })) return;
      S.mode = b.dataset.mode; save(); render();
    };
  });
  document.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => delMatch(b.dataset.del); });
  document.querySelectorAll('[data-pn]').forEach((b) => { b.onclick = () => openSwap(b.dataset.pn); });
  const pb = $('#planBtn');
  if (pb) pb.onclick = () => {
    if (S.present.length < 4) return toast('Cần ít nhất 4 người có mặt');
    const keep = [];
    for (const r of S.rounds) { if (r.edited || r.matches.some((m) => m.sa !== '' || m.sb !== '')) keep.push(r); else break; }
    S.rounds = keep.concat(plan(keep)); save(); render();
    toast(keep.length ? `Giữ ${keep.length} lượt đã nhập, xếp lại phần còn lại` : `Đã xếp ${S.rounds.length} lượt cho ${S.present.length} người`);
  };
  const ab = $('#addBtn'); if (ab) ab.onclick = openAdd;
  const ap = $('#addP'); if (ap) ap.onclick = openAddPerson;
}


/* ---- sửa tay lịch đã xếp (chỉ trận chưa có tỷ số) ---- */
function planWarnings() {
  const out = [], cnt = {}, part = {};
  S.rounds.forEach((r) => {
    const seen = {};
    r.matches.forEach((m) => {
      [...m.A, ...m.B].forEach((p) => { cnt[p] = (cnt[p] || 0) + 1; seen[p] = (seen[p] || 0) + 1; });
      [m.A, m.B].forEach((t) => { const k = pk(...t); part[k] = (part[k] || 0) + 1; });
    });
    Object.entries(seen).filter(([, v]) => v > 1).forEach(([p]) => out.push(`Lượt ${r.no}: ${p} bị xếp 2 trận cùng lúc`));
  });
  S.rounds.forEach((r) => r.matches.forEach((m) => [...m.A, ...m.B].filter((p) => !S.present.includes(p)).forEach((p) => {
    if (unscored(m)) out.push(`Lượt ${r.no}: ${p} không có mặt nhưng vẫn trong lịch`);
  })));
  const vals = S.present.map((p) => [p, cnt[p] || 0]);
  if (S.rounds.length && vals.length) {
    const hi = Math.max(...vals.map((v) => v[1])), lo = Math.min(...vals.map((v) => v[1]));
    if (hi - lo > 1) out.push(`Số trận lệch: ${vals.filter((v) => v[1] === hi).map((v) => v[0]).join(', ')} ${hi} trận · ${vals.filter((v) => v[1] === lo).map((v) => v[0]).join(', ')} ${lo} trận`);
  }
  Object.entries(part).filter(([, v]) => v > 1).forEach(([k, v]) => out.push(`Lặp đồng đội: ${k.replace('|', ' + ')} (${v} lần)`));
  return Array.from(new Set(out)).slice(0, 5);
}
async function delMatch(ref) {
  const [t, a, b] = ref.split('-');
  if (t === 'r') { S.real.splice(+a, 1); save(); render(); return; }
  const r = S.rounds[+a], m = r.matches[+b];
  if (!unscored(m)) return toast('Trận đã có tỷ số. Xoá tỷ số trước nếu muốn xoá trận');
  if (!await PB.ask({ t: 'Xoá trận này?', d: `${m.A.join(' + ')} gặp ${m.B.join(' + ')}`, ok: 'Xoá trận', danger: true, icon: 'trash' })) return;
  r.matches.splice(+b, 1);
  [...m.A, ...m.B].filter((p) => S.present.includes(p)).forEach((p) => r.sitting.push(p));
  r.matches.forEach((x, i) => { x.court = i + 1; });
  r.edited = true;
  if (!r.matches.length) { S.rounds.splice(+a, 1); S.rounds.forEach((x, i) => { x.no = i + 1; }); }
  save(); render(); toast('Đã xoá trận, 4 người chuyển sang nghỉ lượt này');
}
function openSwap(key) {
  const [ref, side, idx] = key.split('|'), [, ri, mi] = ref.split('-');
  const r = S.rounds[+ri], m = r.matches[+mi], who = m[side][+idx];
  if (!unscored(m)) return toast('Trận đã có tỷ số. Xoá tỷ số trước khi đổi người');
  const mate = m[side][1 - idx], opp = side === 'A' ? m.B : m.A;
  const inRound = new Set(r.matches.flatMap((x) => [...x.A, ...x.B]));
  const resting = r.sitting.filter((p) => S.present.includes(p));
  const loose = S.present.filter((p) => !inRound.has(p) && !r.sitting.includes(p));
  const others = [];
  r.matches.forEach((x, xi) => { if (xi !== +mi && unscored(x)) [...x.A, ...x.B].forEach((p) => others.push([p, x.court])); });
  const btns = (list, kind) => list.map((p) => `<button type="button" data-pick="${kind}|${esc(Array.isArray(p) ? p[0] : p)}">${esc(Array.isArray(p) ? `${p[0]} · sân ${p[1]}` : p)}</button>`).join('');
  openSheet(`<h2>Đổi ${esc(who)}</h2><p>Lượt ${r.no} · Sân ${m.court} · cùng đội ${esc(mate)} · gặp ${opp.map(esc).join(' + ')}</p>
    <div class="opt">
      ${resting.length ? `<h4>Đang nghỉ lượt này · thay vào</h4><div class="pick">${btns(resting, 'in')}</div>` : ''}
      ${loose.length ? `<h4>Có mặt, chưa xếp lượt này · thay vào</h4><div class="pick">${btns(loose, 'in')}</div>` : ''}
      ${others.length ? `<h4>Đang đánh sân khác · hoán đổi 2 người</h4><div class="pick">${btns(others, 'swap')}</div>` : ''}
      ${!resting.length && !loose.length && !others.length ? '<p>Không còn ai để đổi trong lượt này.</p>' : ''}
    </div>
    <button class="danger" type="button" id="delThis">Xoá trận này</button>`);
  document.querySelectorAll('[data-pick]').forEach((b) => {
    b.onclick = () => {
      const [kind, p] = b.dataset.pick.split('|');
      if (kind === 'in') {
        m[side][+idx] = p;
        r.sitting = r.sitting.filter((x) => x !== p);
        if (S.present.includes(who)) r.sitting.push(who);
      } else {
        const x = r.matches.find((y) => y !== m && (y.A.includes(p) || y.B.includes(p)));
        const s2 = x.A.includes(p) ? 'A' : 'B';
        x[s2][x[s2].indexOf(p)] = who;
        m[side][+idx] = p;
      }
      r.edited = true; save(); closeSheet(); render(); toast(`Đã đổi ${who} → ${p}`);
    };
  });
  $('#delThis').onclick = () => { closeSheet(); delMatch(ref); };
}

/* ---- bảng trượt ---- */
let locked = false;
function openSheet(html, lock) { locked = !!lock; $('#sheet').innerHTML = '<div class="grab"></div>' + html; $('#shade').classList.add('open'); }
function closeSheet(force) { if (locked && force !== true) return; locked = false; $('#shade').classList.remove('open'); }
$('#shade').onclick = (e) => { if (e.target.id === 'shade') closeSheet(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

function openAddPerson() {
  const rest = NAMES.filter((n) => !S.present.includes(n));
  openSheet(`<h2>Thêm người có mặt</h2><p>Người đến mà chưa bấm "Tôi đi".</p>
    <div class="pick">${rest.length ? rest.map((n) => `<button type="button" data-add="${esc(n)}">${esc(n)}</button>`).join('') : '<span style="color:var(--sub)">Cả CLB đã có mặt.</span>'}</div>`);
  document.querySelectorAll('[data-add]').forEach((b) => {
    b.onclick = () => { S.present.push(b.dataset.add); S._shown = Array.from(new Set([...(S._shown || []), b.dataset.add])); save(); closeSheet(); render(); };
  });
}

function openAdd() {
  const sel = { A: [], B: [] };
  const draw = () => {
    const full = sel.A.length === 2 && sel.B.length === 2;
    openSheet(`<h2>Thêm trận</h2><p>Chạm 2 người đội A rồi 2 người đội B, sau đó nhập tỷ số.</p>
      <div class="slots"><div class="slot${sel.A.length < 2 ? ' on' : ''}"><small>ĐỘI A</small><div>${sel.A.map(esc).join(' + ') || '—'}</div></div>
        <div class="slot${sel.A.length === 2 && sel.B.length < 2 ? ' on' : ''}"><small>ĐỘI B</small><div>${sel.B.map(esc).join(' + ') || '—'}</div></div></div>
      <div class="pick">${S.present.map((n) => `<button type="button" data-s="${esc(n)}" class="${sel.A.includes(n) ? 'A' : sel.B.includes(n) ? 'B' : ''}">${esc(n)}</button>`).join('')}</div>
      <div class="scorebox"><input class="sc" id="sA" inputmode="numeric" maxlength="2" placeholder="A" aria-label="Điểm đội A" ${full ? '' : 'disabled'}><b>–</b><input class="sc" id="sB" inputmode="numeric" maxlength="2" placeholder="B" aria-label="Điểm đội B" ${full ? '' : 'disabled'}></div>
      <div class="err" id="sErr" style="text-align:center"></div>
      <button class="primary" id="saveM" type="button" disabled>Lưu trận</button>`);
    document.querySelectorAll('[data-s]').forEach((b) => {
      b.onclick = () => {
        const n = b.dataset.s;
        if (sel.A.includes(n)) sel.A = sel.A.filter((x) => x !== n);
        else if (sel.B.includes(n)) sel.B = sel.B.filter((x) => x !== n);
        else if (sel.A.length < 2) sel.A.push(n);
        else if (sel.B.length < 2) sel.B.push(n);
        draw();
      };
    });
    const sA = $('#sA'), sB = $('#sB'), sv = $('#saveM'), se = $('#sErr');
    const upd = () => {
      sA.value = sA.value.replace(/\D/g, ''); sB.value = sB.value.replace(/\D/g, '');
      const c = check(sA.value, sB.value);
      sv.disabled = c.s !== 'ok'; se.textContent = c.s === 'bad' ? c.why : '';
    };
    sA.oninput = upd; sB.oninput = upd;
    sv.onclick = () => { S.real.push({ A: sel.A, B: sel.B, sa: sA.value, sb: sB.value }); save(); closeSheet(); render(); toast('Đã ghi trận'); };
    if (full) sA.focus();
  };
  draw();
}

$('#closeBtn').onclick = async () => {
  const btn = $('#closeBtn');
  if (S.closed) {
    if (!await PB.ask({ t: 'Mở lại buổi này để sửa?', d: phaseOf(SID) === 'official' ? 'Điểm của buổi sẽ bị gỡ, chốt lại sẽ tính lại.' : '', ok: 'Mở lại', icon: 'edit' })) return;
    btn.disabled = true; btn.textContent = 'Đang mở lại…';
    try { await PB.post({ action: 'reopen_session', pin: PIN, session_id: SID }); S.closed = false; S.dirty = false; store.set(KEY, JSON.stringify(S)); toast('Đã mở lại buổi'); reload(); }
    catch (e) { toast('Chưa mở lại được: ' + (e.message || e)); render(); }
    return;
  }
  const list = allMatches(), done = list.filter((m) => check(m.sa, m.sb).s === 'ok'), todo = list.length - done.length;
  if (todo && !await PB.ask({ t: 'Chốt buổi?', d: `${todo} trận chưa nhập sẽ được tính là không đánh.`, ok: 'Chốt buổi', icon: 'check' })) return;
  btn.disabled = true; btn.textContent = 'Đang lưu và chốt…';
  S.dirty = true;
  const ok = await pushNow();
  if (!ok) { toast('Chưa lưu được nên chưa chốt. ' + (sync.msg || '')); render(); return; }
  try {
    await PB.post({ action: 'close_session', pin: PIN, session_id: SID });
  } catch (e) { toast('Chưa chốt được: ' + (e.message || e)); render(); return; }
  S.closed = true; S.dirty = false; store.set(KEY, JSON.stringify(S));
  PB.load((m) => { if (!m) return; M = m; NAMES = M.names; render(); }, () => {}).then(() => {
    if (phaseOf(SID) === 'trial') {
      const T = M.trial, per = {};
      done.forEach((m) => [...m.A, ...m.B].forEach((p) => { per[p] = (per[p] || 0) + 1; }));
      openSheet(`<h2>Đã chốt buổi ghi thử</h2><p>Ghi thử chưa tính điểm từng trận. Điểm khởi đầu tính một lần khi kết thúc ghi thử.</p>
        <div class="big3"><div><b>${done.length}</b><small>trận buổi này</small></div><div><b>${T.matches}</b><small>tổng trận ghi thử</small></div><div><b>${Math.max(0, T.target - T.matches)}</b><small>còn thiếu tới ${T.target}</small></div></div>
        <div class="bar"><span style="width:${Math.min(100, T.matches / T.target * 100)}%"></span></div>
        <div class="sum">${Object.entries(per).sort((a, b) => b[1] - a[1]).map(([n, c]) => `<div class="srow"><span class="n">${esc(n)}<small>tổng ghi thử: ${M.players[n] ? M.players[n].trialGames : c} trận · ${M.players[n] ? M.players[n].trialPartners : '–'} đồng đội</small></span><span class="d">${c} trận</span></div>`).join('')}</div>
        <button class="primary" type="button" onclick="closeSheet()">Xong</button>`);
    } else {
      const rows = Object.values(M.rowsBySid[SID] || {}).sort((a, b) => b.delta - a.delta);
      openSheet(`<h2>Đã chốt buổi</h2><p>Điểm trình độ sau buổi, máy chủ tính theo luật MIA Rating.</p>
        <div class="sum">${rows.map((r, i) => `<div class="srow"><span class="n">${i === 0 ? '⭐ ' : ''}${esc(r.name)}<small>${Math.round(r.before)} → ${Math.round(r.after)}</small></span><span class="d" style="color:${r.delta > 0.05 ? 'var(--ok)' : r.delta < -0.05 ? 'var(--bad)' : 'var(--sub)'}">${fmt(r.delta)}</span></div>`).join('')}</div>
        <button class="primary" type="button" onclick="closeSheet()">Xong</button>`);
    }
  });
};

function toast(msg) { PB.ui.toast(msg, 1800); }
function reload() { PB.load((m) => { M = m; loadErr = ''; NAMES = M.names; if (!choices.length) choices = sessionChoices(); if (SID) pickSession(SESSION); render(); showSync(); }, (e) => { toast('Chưa tải được: ' + (e.message || e)); }); }
let first = true;
render();
PB.load((m) => {
  M = m; loadErr = ''; NAMES = M.names;
  if (S && S.dirty) { render(); showSync(); return; }   // đang sửa dở: giữ nguyên, không đè
  choices = sessionChoices();
  const want = SID ? choices.find((d) => PB.sidOf(d) === SID) || SESSION : choices[0];
  if (NAMES.length) pickSession(want);
  render(); showSync();
  if (first && !PIN && NAMES.length) { first = false; askPin(true); }
}, (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang dùng bản lưu trên máy'); });
