/* MIA Pickleball Club — pb-match: phần dùng chung của 2 trang nhập trận (Định hạng: ghithu.html, Chơi thật: admin.html).
 * Kiểm tỷ số, trạng thái buổi đang nhập (lưu nháp trên máy), tự lưu lên hệ thống, điểm danh, hộp nhập / sửa tỷ số,
 * tấm trượt, xin quyền admin. Sửa ở đây là cả 2 trang ăn theo.
 * Nạp sau pb-core.js, pb-ui.js, pb-auth.js; trước script của trang. Trang cần có #app, #shade > #sheet, #toast. */
(function (root) {
  const PB = root.PB, { $, esc } = PB.ui, store = PB.ls;

  /* ---------- tỷ số: lý do sai viết cho người nhập đọc ---------- */
  function check(sa, sb) {
    if (sa === '' || sb === '') return { s: 'todo' };
    const a = +sa, b = +sb;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return { s: 'bad', why: 'điểm phải là số' };
    if (a === b) return { s: 'bad', why: 'không có hòa' };
    const w = Math.max(a, b), l = Math.min(a, b);
    if (w < 11) return { s: 'bad', why: 'chưa đội nào chạm 11' };
    if (w === 11 && l > 9) return { s: 'bad', why: `${w}–${l}: phải hơn 2 điểm` };
    if (w > 11 && w - l !== 2) return { s: 'bad', why: `${w}–${l}: quá 11 thì phải cách đúng 2 điểm` };
    return { s: 'ok' };
  }
  const sigOf = (m) => [m.A.join('+'), m.B.join('+'), m.sa, m.sb].join('|');
  const pk = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  const dm = (sid) => sid.slice(8, 10) + '/' + sid.slice(5, 7);
  const { DOW, DOW_LONG } = PB.ui, { goingOf } = PB.attend;

  /* ---------- trạng thái buổi đang nhập (T) ----------
   * T.done: trận đã có tỷ số (gồm cả trận vừa nhập chưa lưu lên), T.live: trận đang đánh (chỉ trên máy này),
   * T.present: người có mặt, T.base: chữ ký từng trận đã lưu lên hệ thống (để chỉ gửi trận vừa đổi). */
  function loadState(M, sid, key, closed) {
    const s = M.sessions[sid];
    const srv = (s ? s.matches : []).map((m) => ({ id: m.id, A: m.A.slice(), B: m.B.slice(), sa: m.sa === null ? '' : String(m.sa), sb: m.sb === null ? '' : String(m.sb) }));
    const going = goingOf(s);
    let local = null;
    try { local = JSON.parse(store.get(key)); } catch (e) {}
    const T = { key, closed: !!closed, present: [], live: [], done: srv, dirty: false, base: Object.fromEntries(srv.map((m) => [m.id, sigOf(m)])) };
    if (local) {
      T.present = local.present || [];
      T.order = local.order || [];
      if (local.dirty && !T.closed) { T.done = local.done; T.dirty = true; T.base = local.base || {}; }
    }
    const played = new Set(T.done.flatMap((m) => [...m.A, ...m.B]));
    T.present = M.names.filter((n) => T.present.includes(n) || (!local && going.includes(n)) || played.has(n) || (local && going.includes(n) && !(local.removed || []).includes(n)));
    T.removed = (local && local.removed) || [];
    if (!T.order) T.order = [];
    persist(T);
    return T;
  }
  const persist = (T) => store.set(T.key, JSON.stringify(T));

  /* ---------- tự lưu lên hệ thống ----------
   * Nháp lưu trên máy ngay; lên hệ thống sau 1,5 giây. Chỉ gửi trận vừa thêm / sửa / xoá nên nhiều admin nhập cùng lúc không ghi đè nhau.
   * o: { state(): T, sid(): mã buổi, phase: 'trial' | 'official', saved(): tải lại sau khi lưu xong, lostAdmin(): mất quyền admin } */
  function saver(o) {
    let timer = 0, saving = null, sync = { st: 'idle', msg: '' };
    function show() {
      const el = $('#sync'); if (!el) return;
      const t = sync.st === 'error' ? 'Chưa lưu được lên hệ thống: ' + sync.msg : '';   // chỉ báo khi lỗi
      el.textContent = t;
      el.style.color = sync.st === 'saved' ? 'var(--ok)' : sync.st === 'error' ? 'var(--bad)' : 'var(--sub)';
      if (sync.st === 'error') {
        el.innerHTML = esc(t) + ' · <button type="button" id="retry" style="border:0;background:none;color:inherit;text-decoration:underline;font:inherit;padding:4px">thử lại</button>';
        $('#retry').onclick = () => { o.state().dirty = true; push(); };
      }
    }
    function queue() {
      const T = o.state();
      T.dirty = true; persist(T); sync = { st: 'pending', msg: '' }; show();
      clearTimeout(timer); timer = setTimeout(push, 1500);
    }
    async function push() {
      clearTimeout(timer);
      let T = o.state();
      if (!T || !T.dirty) return true;
      if (saving) { await saving.catch(() => {}); T = o.state(); if (!T.dirty) return true; }
      sync = { st: 'saving', msg: '' }; show();
      const snap = JSON.stringify(T.done), sid = o.sid();
      const base = T.base || {}, sent = T.done.map((m, i) => ({ m, i })).filter((x) => base[x.m.id] !== sigOf(x.m));
      const gone = Object.keys(base).filter((id) => !T.done.some((m) => m.id === id));
      const body = { action: 'save_matches', merge: true, remove: gone, session: { session_id: sid, phase: o.phase, courts: '' },
        matches: sent.map(({ m, i }) => ({ match_id: m.id, round_no: i + 1, court_no: '', a1: m.A[0], a2: m.A[1], b1: m.B[0], b2: m.B[1],
          score_a: check(m.sa, m.sb).s === 'ok' ? +m.sa : '', score_b: check(m.sa, m.sb).s === 'ok' ? +m.sb : '', status: check(m.sa, m.sb).s === 'ok' ? 'played' : 'planned' })) };
      saving = PB.post(body);
      try {
        await saving;
        T.base = T.base || {}; sent.forEach(({ m }) => { T.base[m.id] = sigOf(JSON.parse(snap).find((x) => x.id === m.id) || m); }); gone.forEach((id) => { delete T.base[id]; });
        if (JSON.stringify(T.done) === snap) { T.dirty = false; persist(T); o.saved(); } else persist(T);
        sync = { st: T.dirty ? 'pending' : 'saved', msg: '' }; show();
        if (T.dirty) timer = setTimeout(push, 800);
        return !T.dirty;
      } catch (e) {
        const msg = String(e.message || e);
        if (/admin/i.test(msg)) o.lostAdmin();
        sync = { st: 'error', msg }; show();
        return false;
      } finally { saving = null; }
    }
    addEventListener('beforeunload', (e) => { const T = o.state(); if (T && T.dirty) { push(); e.preventDefault(); e.returnValue = ''; } });
    return { queue, push, show, get msg() { return sync.msg; } };
  }

  /* ---------- điểm danh: chạm tên bật / tắt; admin chạm = đăng ký hộ, lưu lên để mọi máy cùng thấy ---------- */
  /* danh sách có mặt: mặc định hiện hết tên để chạm bật / tắt; chạm dòng tiêu đề để thu gọn */
  let presOpen = true;
  function presenceHtml(M, T) {
    const present = new Set(T.present);
    return `<button class="lbl prestog" type="button" id="presTog" aria-expanded="${presOpen}"><span>Có mặt (<b>${T.present.length}</b>) · ${presOpen ? 'chạm tên để bật/tắt' : 'chạm để xem danh sách'}</span><span class="chev">${presOpen ? '▴' : '▾'}</span></button>
    ${presOpen ? `<div class="people p0">${M.names.map((n) => `<button class="pchip${present.has(n) ? '' : ' off'}" type="button" data-p="${esc(n)}" aria-pressed="${present.has(n)}" ${T.closed ? 'disabled' : ''}>${esc(n)}</button>`).join('')}</div>` : ''}`;
  }
  /* ---------- tránh vẽ lại thừa ----------
   * Admin vừa điểm danh thì hoãn tự cập nhật 15 giây (hold). Dữ liệu mới về mà phần đang hiện không đổi thì khỏi vẽ lại:
   * viewSig gom dữ liệu máy chủ (bỏ giờ tạo và dòng điểm danh của buổi đang xem, vì phần đó đã nằm trong T) + trạng thái buổi T + vài lựa chọn của trang. */
  let holdUntil = 0;
  const hold = (ms) => { holdUntil = Math.max(holdUntil, Date.now() + (ms || 15000)); };
  /* JSON với khoá xếp theo thứ tự chữ cái: hai trạng thái giống nhau luôn ra cùng một chuỗi dù khoá được thêm theo thứ tự khác */
  const stable = (v) => (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined && typeof v[k] !== 'function').map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
    : JSON.stringify(v === undefined ? null : v));
  function viewSig(M, sid, T, extra) {
    const r = Object.assign({}, (M && M.raw) || {});
    delete r.generated_at;
    if (Array.isArray(r.attendance)) r.attendance = r.attendance.filter((a) => String(a.session_id) !== String(sid));
    return stable([r, sid, T, extra || []]);
  }

  function bindPresence(M, T, sid, isAdm, after, toast) {
    const tg = $('#presTog'); if (tg) tg.onclick = () => { presOpen = !presOpen; after(); };
    document.querySelectorAll('[data-p]').forEach((b) => {
      b.onclick = () => {
        const n = b.dataset.p;
        if (T.live.some((m) => [...m.A, ...m.B].includes(n))) return toast(`${n} đang ở trên sân`);
        T.present = T.present.includes(n) ? T.present.filter((x) => x !== n) : M.names.filter((x) => x === n || T.present.includes(x));
        T.removed = T.present.includes(n) ? T.removed.filter((x) => x !== n) : Array.from(new Set([...T.removed, n]));
        hold(); persist(T); after();
        /* admin điểm danh hộ mọi người; thành viên chạm tên mình = báo đi / nghỉ. Đều lưu lên để mọi máy cùng thấy. Chạm tên người khác: chỉ đổi trên máy này */
        if (!T.closed && (isAdm || (PB.session() && n === PB.me()))) PB.post({ action: 'going', session_id: sid, nickname: n, going: T.present.includes(n) }).catch((e) => toast('Chưa lưu được điểm danh: ' + (e.message || e)));
      };
    });
  }

  /* ---------- tấm trượt ---------- */
  let locked = false;
  function openSheet(html, lock) { locked = !!lock; $('#sheet').innerHTML = '<div class="grab"></div>' + html; $('#shade').classList.add('open'); }
  function closeSheet(force) { if (locked && force !== true) return; locked = false; const sh = $('#shade'); if (sh) sh.classList.remove('open'); }   // trang không có tấm trượt (Trang chủ) bấm Esc thì bỏ qua
  const shade = $('#shade');
  if (shade) shade.onclick = (e) => { if (e.target.id === 'shade') closeSheet(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

  /* ---------- hộp nhập / sửa tỷ số ----------
   * o: { title, intro (HTML), teams: true để hiện 2 ô đội, sa, sb, saveText, onSave(sa, sb), delText, onDelete() } */
  function scoreSheet(o) {
    const m = o.match;
    openSheet(`<h2>${o.title}</h2><p>${o.intro}</p>
    ${o.teams ? `<div class="slots"><div class="slot"><small>ĐỘI A</small><div>${m.A.map(esc).join(' + ')}</div></div><div class="slot"><small>ĐỘI B</small><div>${m.B.map(esc).join(' + ')}</div></div></div>` : ''}
    <div class="scorebox"><input class="sc" id="eA" inputmode="numeric" maxlength="2" ${o.sa !== undefined ? `value="${esc(o.sa)}"` : 'placeholder="A"'} aria-label="Điểm đội A"><b>–</b><input class="sc" id="eB" inputmode="numeric" maxlength="2" ${o.sb !== undefined ? `value="${esc(o.sb)}"` : 'placeholder="B"'} aria-label="Điểm đội B"></div>
    <div class="err tc" id="eErr"></div>
    <button class="primary" id="eSave" type="button"${o.sa === undefined ? ' disabled' : ''}>${o.saveText}</button>
    ${o.onDelete ? `<button class="danger" id="eDel" type="button">${o.delText}</button>` : ''}`);
    const a = $('#eA'), b = $('#eB'), sv = $('#eSave'), er = $('#eErr');
    const upd = () => { a.value = a.value.replace(/\D/g, ''); b.value = b.value.replace(/\D/g, ''); const c = check(a.value, b.value); sv.disabled = c.s !== 'ok'; er.textContent = c.s === 'bad' ? c.why : ''; if (o.sa === undefined && a.value.length === 2 && document.activeElement === a) b.focus(); };
    a.oninput = upd; b.oninput = upd;
    if (o.sa === undefined) a.focus(); else upd();
    sv.onclick = () => o.onSave(a.value, b.value);
    if (o.onDelete) $('#eDel').onclick = o.onDelete;
  }

  /* ---------- nhập tỷ số ngay trên dòng trận (ô điểm 2 đội + nút Lưu) ----------
   * Dòng trận: <div class="row {rowState}" data-open="{id}"> … {scoreCells} </div>; draft giữ tỷ số đang gõ dở theo mã trận,
   * dùng chung giữa các tab nên chuyển tab không mất. bindScoreRows gắn sự kiện cho mọi dòng trong `list`. */
  const draftOf = (draft, m) => draft[m.id] || { sa: '', sb: '' };
  const rowState = (draft, m) => { const d = draftOf(draft, m); return check(d.sa, d.sb).s; };
  function scoreCells(draft, m) {
    const d = draftOf(draft, m), ok = check(d.sa, d.sb).s === 'ok';
    return `<input class="sc" inputmode="numeric" maxlength="2" placeholder="–" aria-label="Điểm ${esc(m.A.join(' và '))}" value="${esc(d.sa)}" data-side="sa">
        <input class="sc" inputmode="numeric" maxlength="2" placeholder="–" aria-label="Điểm ${esc(m.B.join(' và '))}" value="${esc(d.sb)}" data-side="sb">
        <button class="go" type="button" data-ok="${esc(m.id)}" ${ok ? '' : 'disabled style="opacity:.35"'}>Lưu</button>`;
  }
  function bindScoreRows(list, draft, errEl, label, save) {
    const byId = new Map(list.map((m) => [m.id, m]));
    document.querySelectorAll('[data-open]').forEach((el) => {
      const m = byId.get(el.dataset.open); if (!m) return;
      el.querySelectorAll('input').forEach((inp) => {
        inp.oninput = () => {
          inp.value = inp.value.replace(/\D/g, '');
          const d = (draft[m.id] ||= { sa: '', sb: '' }); d[inp.dataset.side] = inp.value;
          const c = check(d.sa, d.sb), ok = el.querySelector('[data-ok]');
          el.classList.remove('ok', 'bad', 'todo'); el.classList.add(c.s);
          ok.disabled = c.s !== 'ok'; ok.style.opacity = c.s === 'ok' ? '' : '.35';
          const er = errEl(); if (er) er.textContent = c.s === 'bad' ? `${label(m)}: ${c.why}` : '';
          if (inp.dataset.side === 'sa' && inp.value.length === 2) inp.nextElementSibling.focus();
        };
        inp.onkeydown = (e) => { if (e.key === 'Enter') el.querySelector('[data-ok]').click(); };
      });
    });
    document.querySelectorAll('[data-ok]').forEach((b) => {
      const m = byId.get(b.dataset.ok); if (!m) return;
      b.onclick = () => { const d = draft[m.id]; if (!d || check(d.sa, d.sb).s !== 'ok') return; save(m, d.sa, d.sb); };
    });
  }

  /* ---------- chưa phải admin: báo, và cho nhận quyền admin bằng mã quản trị (chỉ admin CLB biết) ---------- */
  function askAdmin(me, granted, what) {
    if (PB.memberView() && (PB.session() || {}).admin) { PB.ui.toast('Đang xem như thành viên. Vào hồ sơ, chọn giao diện Admin để làm việc này', 2200); return; }
    openSheet(`<h2>Cần quyền admin</h2><p>${what} chỉ admin CLB làm được. Nếu bạn là admin, nhập <b>mã quản trị</b> một lần để nhận quyền cho tài khoản <b>${esc(me)}</b>.</p>
    <input class="sc" id="pinIn" type="password" inputmode="numeric" autocomplete="off" aria-label="Mã quản trị" style="width:100%;height:52px;font-size:24px;letter-spacing:.3em;text-align:center;margin-bottom:8px">
    <div class="err tc" id="pinErr"></div>
    <button class="primary" id="pinGo" type="button">Nhận quyền admin</button>
    <button class="ghost" id="pinNo" type="button" style="width:100%;margin-top:8px;height:44px">Để sau, chỉ xem</button>`);
    const inp = $('#pinIn'), go = $('#pinGo'), er = $('#pinErr');
    inp.focus();
    $('#pinNo').onclick = () => closeSheet(true);
    const run = async () => {
      if (!inp.value.trim()) return;
      go.disabled = true; go.textContent = 'Đang kiểm tra…'; er.textContent = '';
      try {
        await PB.post({ action: 'claim_admin', admin_pin: inp.value.trim() });
        PB.setAdmin(true); closeSheet(true); granted();
      } catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = 'Nhận quyền admin'; }
    };
    go.onclick = run; inp.onkeydown = (e) => { if (e.key === 'Enter') run(); };
  }

  /* ---------- nhật ký: ai nhập trận, lúc nào (chỉ admin thấy) ---------- */
  function whoLog(M, id, isAdm) {
    if (!isAdm) return '';
    const x = M.matches.find((y) => y.id === id); if (!x || !x.by) return '';
    const t = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(x.at || '');
    return `<small class="wholog">${esc(x.by)} nhập${t ? ' · ' + t[1] + ' ' + x.at.slice(8, 10) + '/' + x.at.slice(5, 7) : ''}</small>`;
  }

  /* ---------- số ngẫu nhiên có hạt giống, tổ hợp ---------- */
  function rand(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function combos(arr, k) { const out = []; const go = (s, acc) => { if (acc.length === k) { out.push(acc.slice()); return; } for (let i = s; i < arr.length; i++) { acc.push(arr[i]); go(i + 1, acc); acc.pop(); } }; go(0, []); return out; }
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

  /* ---------- trận gợi ý của chơi thật (trang Chơi thật + Trang chủ lúc đang đánh) ----------
   * Trọng số: chia đều số trận trong buổi > không lặp đồng đội > không lặp đối thủ > hai đội ngang điểm > cân nam nữ. */
  const W_CNT = 25, W_PT = 40, W_OT = 6, W_GAP = 0.4, W_SEX = 30;
  /* Ghép n trận cho người có mặt, tính tiếp từ các trận đã đánh trong buổi. Không có số ngẫu nhiên: cùng dữ liệu thì mọi máy ra cùng lịch. */
  function suggest(M, SID, present, done, n) {
    const ratingOf = (p) => (M.players[p] ? M.players[p].exact : 1000), teamPts = (t) => (ratingOf(t[0]) + ratingOf(t[1])) / 2;
    const genderOf = (p) => (M.byName[p] && M.byName[p].gender) || '';
    const people = present.filter((p) => M.byName[p]);
    if (people.length < 4) return [];
    const cnt = {}, pc = {}, opp = {}, seen = {};
    people.forEach((p) => { cnt[p] = 0; });
    const add = (A, B) => {
      [...A, ...B].forEach((p) => { if (cnt[p] !== undefined) cnt[p]++; });
      pc[pk(...A)] = (pc[pk(...A)] || 0) + 1; pc[pk(...B)] = (pc[pk(...B)] || 0) + 1;
      A.forEach((x) => B.forEach((y) => { opp[pk(x, y)] = (opp[pk(x, y)] || 0) + 1; }));
    };
    done.forEach((m) => { add(m.A, m.B); const s = [pk(...m.A), pk(...m.B)].sort().join('#'); seen[s] = (seen[s] || 0) + 1; });
    const tie = (s) => hash(SID + '|' + s) / 4294967296 * 1e-3;
    const out = [];
    for (let k = 0; k < n; k++) {
      const order = people.slice().sort((a, b) => cnt[a] - cnt[b] || tie(a) - tie(b));
      const cand = order.slice(0, Math.min(order.length, 8)), lo = cnt[order[0]];
      let best = null, bestC = Infinity;
      combos(cand, 4).forEach((q) => {
        const base = q.reduce((t, p) => t + W_CNT * (cnt[p] - lo), 0);
        [[[q[0], q[1]], [q[2], q[3]]], [[q[0], q[2]], [q[1], q[3]]], [[q[0], q[3]], [q[1], q[2]]]].forEach(([A, B]) => {
          let c = base + W_PT * ((pc[pk(...A)] || 0) + (pc[pk(...B)] || 0)) + W_GAP * Math.abs(teamPts(A) - teamPts(B));
          A.forEach((x) => B.forEach((y) => { c += W_OT * (opp[pk(x, y)] || 0); }));
          if ([...A, ...B].every(genderOf)) { const f = (t) => t.filter((p) => genderOf(p) === 'Nữ').length; c += W_SEX * Math.abs(f(A) - f(B)); }
          c += tie(A.join() + '/' + B.join());
          if (c < bestC) { bestC = c; best = [A, B]; }
        });
      });
      const [A, B] = best, s = [pk(...A), pk(...B)].sort().join('#');
      seen[s] = (seen[s] || 0) + 1;
      out.push({ id: 'O' + SID.replace(/-/g, '') + '-' + hash(s).toString(36) + '-' + seen[s], A: A.slice(), B: B.slice() });
      add(A, B);
    }
    return out;
  }

  /* ---------- tiện ích nhỏ của 2 trang ---------- */
  /* tên người chơi, tô sáng nếu là mình */
  const nameHtml = (p, me) => (p === me ? `<span class="meN">${esc(p)}</span>` : esc(p));
  const isMine = (m, me) => !!me && (m.A.includes(me) || m.B.includes(me));
  /* ai được nhập tỷ số trận chưa có kết quả: admin, hoặc thành viên đã đăng nhập và có mặt buổi đó.
     Sửa / xoá trận đã có tỷ số, thêm trận tự chọn, điểm danh, chốt buổi: chỉ admin. */
  const canEnter = (T) => !!T && !T.closed && (PB.adminView() || (!!PB.session() && !!PB.me() && T.present.includes(PB.me())));
  /* tự tải lại dữ liệu: khi mở lại màn hình và mỗi 45 giây, trừ lúc đang nhập dở, đang mở tấm trượt hoặc vừa điểm danh.
     o: { apply(model), model(), state() }. Trả về { refresh() (báo lỗi), soft(force) (im lặng) } */
  function autoRefresh(o) {
    /* PB.load trả bản lưu trên máy trước (cũ), rồi mới tới bản mới từ máy chủ. Trang đã có dữ liệu thì bỏ bản cũ:
       vừa lưu xong mà vẽ theo bản cũ thì danh sách trận nháy mất rồi mới hiện lại */
    const fresh = (m, info) => { if (info && info.stale && o.model()) return; o.apply(m); };
    const refresh = () => PB.load(fresh, (e) => PB.ui.toast('Chưa tải lại được: ' + (e.message || e)));
    const soft = (force) => {
      const T = o.state();
      if (document.hidden || !o.model() || (T && T.dirty) || Date.now() < holdUntil || (!force && $('#shade').classList.contains('open'))) return;
      PB.load(fresh, () => {});
    };
    document.addEventListener('visibilitychange', () => soft());
    setInterval(soft, 45000);
    return { refresh, soft };
  }

  PB.match = { hold, viewSig, suggest, nameHtml, isMine, canEnter, autoRefresh, check, sigOf, scoreCells, rowState, bindScoreRows, pk, dm, DOW, DOW_LONG, goingOf, loadState, persist, saver, presenceHtml, bindPresence, openSheet, closeSheet, scoreSheet, askAdmin, whoLog, rand, combos, hash };
})(typeof window !== 'undefined' ? window : globalThis);
