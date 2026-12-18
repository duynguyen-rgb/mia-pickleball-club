/* MIA Pickleball Club — pb-auth: đăng nhập (mã riêng, máy nhớ 30 ngày), trang chọn tên + xin vào CLB,
 * Thông tin của tôi, thanh báo người xin vào cho admin, ảnh + tên người đang đăng nhập trên thanh trên cùng.
 * Nạp sau pb-core.js và pb-ui.js. Giao diện ở assets/pb.css. */
(function (root) {
  const PB = root.PB, { ls, CACHE, escH, initials, ask, cropToDataURL } = PB;
  const photoOf = (...a) => PB.photoOf(...a);
  /* ---------- đăng nhập từng thành viên: mã riêng, máy nhớ 30 ngày ---------- */
  const SKEY = 'pb_session';
  function session() { try { const s = JSON.parse(ls.get(SKEY)); if (s && s.token && s.exp > Date.now()) return s; } catch (e) {} return null; }
  function saveSession(r) {
    const s = { token: r.token, nick: r.nickname, admin: !!r.is_admin, exp: Math.min(r.exp || Infinity, Date.now() + 30 * 864e5) - 60000 };
    ls.set(SKEY, JSON.stringify(s)); ls.set('pb_me', s.nick); return s;
  }
  /* Admin xem như thành viên: chỉ đổi giao diện trên máy này, quyền thật trên máy chủ không đổi */
  const VKEY = 'pb_view_member';
  function memberView() { return ls.get(VKEY) === '1'; }
  function adminView() { const s = session(); return !!(s && s.admin) && !memberView(); }
  function setMemberView(on) { ls.set(VKEY, on ? '1' : null); }
  function setAdmin(v) { const s = session(); if (s) { s.admin = !!v; ls.set(SKEY, JSON.stringify(s)); } }
  function logout() { ls.set(SKEY, null); ls.set(CACHE, null); ls.set('pb_me', null); location.reload(); }

  let gateOpen = false;
  function gate(done) {
    if (gateOpen || typeof document === 'undefined') return;
    gateOpen = true;
    const el = document.createElement('div'); el.id = 'pbGate'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const head = `<div class="lg"><img src="assets/logo-chu.svg" alt="MIA.vn"><span>PICKLEBALL CLUB</span></div>`;
    let list = [], q = '', mine = null;
    const DEV = 'pb_dev', JKEY = 'pb_join';
    const devId = () => { let d = ls.get(DEV); if (!d || !/^[a-z0-9]{8,40}$/i.test(d)) { d = (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 24); ls.set(DEV, d); } return d; };
    const finish = () => { el.remove(); document.body.style.overflow = ''; gateOpen = false; done && done(); };
    function names(msg) {
      const shown = list.filter((m) => m.nickname.toLowerCase().includes(q.toLowerCase()));
      el.innerHTML = `<div class="w">${head}<h1>Bạn là ai?</h1><p>Chọn tên của bạn. Lần đầu đặt mã riêng 4–6 số; máy này sẽ nhớ 30 ngày.</p>
        ${list.length > 12 ? `<input class="q" id="gq" type="search" placeholder="Tìm tên…" value="${esc(q)}" aria-label="Tìm tên">` : ''}
        <div class="g">${msg ? `<p style="grid-column:1/-1">${esc(msg)}</p>` : shown.map((m) => `<button type="button" data-n="${esc(m.nickname)}">${esc(m.nickname)}<small>Bậc ${esc(m.tier || '')}${m.has_pin ? '' : ' · chưa có mã'}</small></button>`).join('')}</div>${loaded ? joinFoot() : ''}</div>`;
      const gq = el.querySelector('#gq'); if (gq) gq.oninput = () => { q = gq.value; const pos = gq.selectionStart; names(); const n = el.querySelector('#gq'); n.focus(); n.setSelectionRange(pos, pos); };
      el.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => pinStep(list.find((m) => m.nickname === b.dataset.n)); });
      const jb = el.querySelector('#gj'); if (jb) jb.onclick = () => joinStep();
    }
    /* Người mới chưa có tên: gửi yêu cầu cho admin. Máy nhớ biệt danh đã gửi để báo đang chờ. */
    let loaded = false;
    function joinFoot() {
      const j = ls.get(JKEY);
      if (j && list.some((m) => m.nickname.toLowerCase() === j.toLowerCase())) { ls.set(JKEY, null); return `<div class="jw" style="background:rgba(198,244,50,.08);border-color:rgba(198,244,50,.4);color:#E9FBB0">Admin đã thêm <b>${esc(j)}</b> vào CLB. Chọn tên ở trên để đặt mã và vào.</div>`; }
      if (mine && mine.status === 'pending') return `<div class="jw">Đã gửi yêu cầu cho <b>${esc(mine.nickname)}</b>, đang chờ admin duyệt. Duyệt xong, tên sẽ hiện ở trên để bạn chọn và đặt mã.</div>`;
      if (j) { ls.set(JKEY, null); return `<div class="jw">Yêu cầu cho <b>${esc(j)}</b> chưa được duyệt. Hỏi lại admin CLB, hoặc gửi yêu cầu mới.<br><button type="button" class="jl" id="gj">Gửi lại</button></div>`; }
      return `<button type="button" class="jn" id="gj">${q && !list.some((m) => m.nickname.toLowerCase().includes(q.toLowerCase())) ? `Không có "${esc(q)}"? Xin vào CLB` : 'Chưa thấy tên mình? Xin vào CLB'}</button>`;
    }
    function joinStep() {
      let gender = '';
      el.innerHTML = `<div class="w">${head}<h1 style="font-size:28px">Xin vào CLB</h1>
        <p>Admin CLB sẽ duyệt và xếp bậc cho bạn. Duyệt xong, bạn quay lại đây chọn tên và đặt mã.</p>
        <label class="f" for="jn1">Biệt danh (tên hiện trên bảng)<input class="in" id="jn1" maxlength="20" autocomplete="off" value="${esc(q)}" placeholder="Minh"></label>
        <label class="f" for="jn2">Họ tên đầy đủ<input class="in" id="jn2" maxlength="60" autocomplete="name" placeholder="Lê Văn Minh"></label>
        <div class="f" style="margin-top:14px;font-size:13px;font-weight:600;color:#C3BDEB" id="jgl">Giới tính</div>
        <div class="sg" role="group" aria-labelledby="jgl"><button type="button" data-g="Nam" aria-pressed="false">Nam</button><button type="button" data-g="Nữ" aria-pressed="false">Nữ</button></div>
        <div class="er" id="je"></div>
        <button class="go" id="jg" type="button">Gửi admin</button>
        <button class="bk" id="jb" type="button">‹ Quay lại danh sách</button></div>`;
      const n1 = el.querySelector('#jn1'), n2 = el.querySelector('#jn2'), er = el.querySelector('#je'), go = el.querySelector('#jg');
      (n1.value ? n2 : n1).focus();
      [n1, n2].forEach((x) => { x.oninput = () => { er.textContent = ''; }; });
      el.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { gender = b.dataset.g; er.textContent = ''; el.querySelectorAll('[data-g]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }; });
      el.querySelector('#jb').onclick = () => names();
      go.onclick = async () => {
        const nick = n1.value.trim().replace(/\s+/g, ' '), full = n2.value.trim().replace(/\s+/g, ' ');
        if (!nick) { er.textContent = 'Nhập biệt danh'; return n1.focus(); }
        if (/[~|,;<>"'`\\]/.test(nick)) { er.textContent = 'Biệt danh không dùng các ký tự ~ | , ; < > " \' ` \\'; return n1.focus(); }
        if (list.some((m) => m.nickname.toLowerCase() === nick.toLowerCase())) { er.textContent = 'Biệt danh này đã có trong CLB. Nếu là bạn thì quay lại chọn tên đó'; return n1.focus(); }
        if (full.length < 4) { er.textContent = 'Nhập họ tên đầy đủ'; return n2.focus(); }
        if (!gender) { er.textContent = 'Chọn giới tính'; return; }
        go.disabled = true; go.textContent = 'Đang gửi…';
        try {
          const r = await root.PB.post({ action: 'join_request', nickname: nick, full_name: full, gender, device: devId(), token: '' });
          ls.set(JKEY, r.nickname || nick); mine = { nickname: r.nickname || nick, status: 'pending' }; q = '';
          el.innerHTML = `<div class="w ct">${head}<div class="ok" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div>
            <div class="who">Đã gửi cho admin</div><p style="margin-top:8px">Admin CLB duyệt xong, quay lại trang này chọn tên <b style="color:#fff">${esc(r.nickname || nick)}</b> và đặt mã riêng.</p>
            <button class="go" id="jd" type="button" style="margin-top:22px">Về danh sách</button></div>`;
          el.querySelector('#jd').onclick = () => loadList();
        } catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = 'Gửi admin'; }
      };
    }
    function pinStep(m) {
      const first = !m.has_pin;
      el.innerHTML = `<div class="w">${head}<div class="who">${esc(m.nickname)}</div>
        <p>${first ? 'Lần đầu vào: đặt mã riêng 4–6 số. Đừng dùng mã ATM hay mật khẩu khác. Quên mã thì nhờ admin đặt lại.' : 'Nhập mã riêng của bạn. Quên mã thì nhờ admin CLB đặt lại, rồi vào đây đặt mã mới.'}</p>
        <input class="pin" id="gp1" type="password" inputmode="numeric" autocomplete="${first ? 'new-password' : 'current-password'}" maxlength="6" aria-label="${first ? 'Mã mới' : 'Mã'}" placeholder="••••">
        ${first ? '<input class="pin" id="gp2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" aria-label="Nhập lại mã" placeholder="nhập lại">' : ''}
        <div class="er" id="ge"></div>
        <button class="go" id="gg" type="button">${first ? 'Đặt mã và vào' : 'Vào'}</button>
        <button class="bk" id="gb" type="button">‹ Không phải tôi, chọn tên khác</button></div>`;
      const p1 = el.querySelector('#gp1'), p2 = el.querySelector('#gp2'), er = el.querySelector('#ge'), go = el.querySelector('#gg');
      p1.focus();
      [p1, p2].forEach((x) => x && (x.oninput = () => { x.value = x.value.replace(/\D/g, ''); er.textContent = ''; }));
      el.querySelector('#gb').onclick = () => names();
      const run = async () => {
        const a = p1.value;
        if (!/^\d{4,6}$/.test(a)) { er.textContent = 'Mã phải gồm 4 đến 6 chữ số'; return; }
        if (first && a !== p2.value) { er.textContent = 'Hai lần nhập không khớp'; return; }
        go.disabled = true; go.textContent = 'Đang kiểm tra…';
        try { saveSession(await root.PB.post({ action: first ? 'set_pin' : 'login', nickname: m.nickname, pin: a, token: '' })); finish(); }
        catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = first ? 'Đặt mã và vào' : 'Vào'; if (/đã có mã/.test(er.textContent)) m.has_pin = true; }
      };
      go.onclick = run;
      el.querySelectorAll('.pin').forEach((x) => { x.onkeydown = (e) => { if (e.key === 'Enter') run(); }; });
    }
    function loadList() {
      names('Đang tải danh sách…');
      root.PB.post({ action: 'members_public', token: '', device: ls.get(DEV) || '' })
        .then((r) => { list = r.members || []; mine = r.mine || null; loaded = true; names(list.length ? '' : 'Chưa có thành viên nào.'); })
        .catch((e) => { loaded = false; names('Chưa tải được danh sách: ' + (e.message || e) + '. Kiểm tra mạng rồi tải lại trang.'); });
    }
    loadList();
  }

  function clearSession() { ls.set(SKEY, null); }

  function userMenu() { if (session()) openProfile(); }
  function openProfile() {
    const s = session(); if (!s || document.getElementById('pbProf')) return;
    let raw = PB.lastRaw(); if (!raw) { try { raw = JSON.parse(ls.get(CACHE)); } catch (e) {} }
    const mem = ((raw && raw.members) || []).find((m) => String(m.nickname).trim() === s.nick) || {};
    const photo = photoOf(s.nick, mem.photo_url);
    const el = document.createElement('div'); el.id = 'pbProf'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Thông tin của tôi');
    const chip = (t, on) => `<span class="pp-ch${on ? ' pp-on' : ''}">${t}</span>`;
    el.innerHTML = `<div class="pp-w">
      <div class="pp-top"><h2>Thông tin của tôi</h2><button type="button" class="pp-x" id="ppX" aria-label="Đóng">✕</button></div>
      <div class="pp-hero">
        <button type="button" class="pp-av" id="ppAv" aria-label="${photo ? 'Đổi hoặc xoá ảnh đại diện' : 'Thêm ảnh đại diện'}">${photo ? `<img src="${escH(photo)}" alt="" data-ini="${escH(initials(s.nick))}">` : `<span>${escH(initials(s.nick))}</span>`}<span class="pp-cam" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h1a2 2 0 0 0 2-2a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/></svg></span></button>
        <input type="file" accept="image/*" id="ppF" hidden>
        <div class="pp-nm">${escH(s.nick)}</div>
        ${mem.full_name ? `<div class="pp-fn">${escH(mem.full_name)}</div>` : ''}
        <div class="pp-chips">${chip('Bậc ' + escH(mem.tier || '—'))}${mem.gender ? chip(escH(mem.gender)) : ''}${s.admin ? chip('Admin CLB', true) : ''}</div>
        <div class="pp-er" id="ppAE"></div>
        <div class="pp-avm" id="ppAvm" hidden><button type="button" class="pp-b2" id="ppPick">Chọn ảnh mới</button><button type="button" class="pp-b3" id="ppDel">Xoá ảnh</button></div>
      </div>
      <div class="pp-sec">
        <button type="button" class="pp-pr pp-act" id="ppNe"><span class="pp-k">Biệt danh</span><span class="pp-v">${escH(s.nick)}</span><span class="pp-cv" aria-hidden="true">›</span></button>
        <div class="pp-box" id="ppNbox" hidden><input class="pp-in" id="ppN" maxlength="20" value="${escH(s.nick)}" aria-label="Biệt danh mới" autocomplete="off">
          <div class="pp-hint">Tối đa 20 ký tự, không trùng người khác. Lịch sử trận và điểm của bạn đi theo biệt danh mới.</div>
          <div class="pp-er" id="ppNE"></div><button type="button" class="pp-go" id="ppNs">Lưu biệt danh</button></div>
        <button type="button" class="pp-pr pp-act" id="ppPe"><span class="pp-k">Mã đăng nhập</span><span class="pp-v">Đổi mã</span><span class="pp-cv" aria-hidden="true">›</span></button>
        <div class="pp-box" id="ppPbox" hidden>
          <input class="pp-in pp-pin" id="ppP0" type="password" inputmode="numeric" maxlength="6" placeholder="Mã đang dùng" autocomplete="current-password" aria-label="Mã đang dùng">
          <input class="pp-in pp-pin" id="ppP1" type="password" inputmode="numeric" maxlength="6" placeholder="Mã mới 4–6 số" autocomplete="new-password" aria-label="Mã mới">
          <input class="pp-in pp-pin" id="ppP2" type="password" inputmode="numeric" maxlength="6" placeholder="Nhập lại mã mới" autocomplete="new-password" aria-label="Nhập lại mã mới">
          <div class="pp-er" id="ppPE"></div><button type="button" class="pp-go" id="ppPs">Đổi mã</button></div>
        ${s.admin ? `<div class="pp-pr"><span class="pp-k">Giao diện</span><span class="pp-seg" role="group" aria-label="Chọn giao diện"><button type="button" id="ppVa" class="${memberView() ? '' : 'on'}">Admin</button><button type="button" id="ppVm" class="${memberView() ? 'on' : ''}">Thành viên</button></span></div>` : ''}
        ${s.admin ? '' : `<button type="button" class="pp-pr pp-act" id="ppAe"><span class="pp-k">Quyền admin</span><span class="pp-v">Nhập mã quản trị</span><span class="pp-cv" aria-hidden="true">›</span></button>
        <div class="pp-box" id="ppAbox" hidden><input class="pp-in pp-pin" id="ppA" type="password" inputmode="numeric" placeholder="Mã quản trị" autocomplete="off" aria-label="Mã quản trị">
          <div class="pp-er" id="ppAdE"></div><button type="button" class="pp-go" id="ppAs">Nhận quyền admin</button></div>`}
      </div>
      <div class="pp-hint pp-c">Tên đầy đủ, giới tính và bậc do admin CLB sửa.</div>
      <button type="button" class="pp-out" id="ppOut">Đăng xuất trên máy này</button>
    </div>`;
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    const $p = (q) => el.querySelector(q);
    const close = () => { el.remove(); document.body.style.overflow = ''; };
    $p('#ppX').onclick = close;
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    const toggle = (btn, box, focus) => { $p(btn).onclick = () => { const b = $p(box); b.hidden = !b.hidden; if (!b.hidden && focus) $p(focus).focus(); }; };
    toggle('#ppNe', '#ppNbox', '#ppN'); toggle('#ppPe', '#ppPbox', '#ppP0'); if ($p('#ppAe')) toggle('#ppAe', '#ppAbox', '#ppA');
    el.querySelectorAll('.pp-pr.pp-act').forEach((b) => { const o = b.onclick; b.onclick = () => { o(); b.classList.toggle('pp-open'); }; });
    const busy = (b, t) => { b.disabled = !!t; if (t) { b.dataset.t = b.dataset.t || b.textContent; b.textContent = t; } else if (b.dataset.t) b.textContent = b.dataset.t; };
    const done = () => { ls.set(CACHE, null); location.reload(); };
    $p('#ppF').onchange = async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const er = $p('#ppAE'); er.textContent = 'Đang xử lý ảnh…'; er.className = 'pp-er pp-ok';
      try { const d = await cropToDataURL(f); er.textContent = 'Đang tải ảnh lên…'; await root.PB.post({ action: 'set_photo', data: d }); ls.set(PKEY, null); done(); }
      catch (x) { er.className = 'pp-er'; er.textContent = String(x.message || x); }
    };
    $p('#ppAv').onclick = () => { if (!photo) return $p('#ppF').click(); const m = $p('#ppAvm'); m.hidden = !m.hidden; };
    $p('#ppPick').onclick = () => $p('#ppF').click();
    if ($p('#ppDel')) $p('#ppDel').onclick = async () => {
      if (!await ask({ t: 'Xoá ảnh đại diện?', ok: 'Xoá ảnh', danger: true, icon: 'trash' })) return;
      try { await root.PB.post({ action: 'set_photo', data: '' }); ls.set(PKEY, null); done(); } catch (x) { $p('#ppAE').textContent = String(x.message || x); }
    };
    $p('#ppNs').onclick = async () => {
      const b = $p('#ppNs'), er = $p('#ppNE'), v = $p('#ppN').value.trim().replace(/\s+/g, ' ');
      if (!v) { er.textContent = 'Biệt danh không được để trống'; return; }
      if (v === s.nick) { $p('#ppNbox').hidden = true; return; }
      if (!await ask({ t: 'Đổi biệt danh?', d: `${s.nick} → ${v}`, ok: 'Đổi biệt danh', icon: 'edit' })) return;
      busy(b, 'Đang đổi…'); er.textContent = '';
      try { const r = await root.PB.post({ action: 'rename_me', new_nickname: v }); saveSession(r); done(); }
      catch (x) { er.textContent = String(x.message || x); busy(b); }
    };
    [['#ppVa', false], ['#ppVm', true]].forEach(([q, on]) => { const b = $p(q); if (b) b.onclick = () => { if (memberView() === on) return; setMemberView(on); location.reload(); }; });
    ['#ppP0', '#ppP1', '#ppP2', '#ppA'].forEach((q) => { const i = $p(q); if (i) i.oninput = () => { i.value = i.value.replace(/\D/g, ''); }; });
    $p('#ppPs').onclick = async () => {
      const b = $p('#ppPs'), er = $p('#ppPE'), o = $p('#ppP0').value, n1 = $p('#ppP1').value, n2 = $p('#ppP2').value;
      if (!o) { er.textContent = 'Nhập mã đang dùng'; return; }
      if (!/^\d{4,6}$/.test(n1)) { er.textContent = 'Mã mới phải gồm 4 đến 6 chữ số'; return; }
      if (n1 !== n2) { er.textContent = 'Hai lần nhập mã mới không khớp'; return; }
      busy(b, 'Đang đổi…'); er.textContent = '';
      try { saveSession(await root.PB.post({ action: 'change_pin', old_pin: o, new_pin: n1 })); er.className = 'pp-er pp-ok'; er.textContent = 'Đã đổi mã. Lần sau đăng nhập bằng mã mới.'; ['#ppP0', '#ppP1', '#ppP2'].forEach((q) => { $p(q).value = ''; }); busy(b); }
      catch (x) { er.className = 'pp-er'; er.textContent = String(x.message || x); busy(b); }
    };
    if ($p('#ppAs')) $p('#ppAs').onclick = async () => {
      const b = $p('#ppAs'), er = $p('#ppAdE'), v = $p('#ppA').value.trim();
      if (!v) return;
      busy(b, 'Đang kiểm tra…'); er.textContent = '';
      try { await root.PB.post({ action: 'claim_admin', admin_pin: v }); setAdmin(true); done(); }
      catch (x) { er.textContent = String(x.message || x); busy(b); }
    };
    $p('#ppOut').onclick = async () => { if (await ask({ t: 'Đăng xuất?', d: 'Lần sau phải chọn tên và nhập mã lại.', ok: 'Đăng xuất', danger: true, icon: 'out' })) logout(); };
  }
  /* Người xin vào CLB (chỉ admin): 1 dòng cam dưới thanh trên cùng ở mọi trang, bấm vào mở popup để duyệt.
     Danh sách tải 1 lần mỗi trang; duyệt xong phát sự kiện "pb:members" để trang tải lại dữ liệu. */
  let joinReq = null, joinList = null, privList = null;
  const joinTier = {};
  function joinFetch() {
    if (!joinReq) joinReq = root.PB.post({ action: 'members_private' }).then((r) => { joinList = r.requests || []; privList = r.members || []; return joinList; }).catch((e) => { joinReq = null; throw e; });
    return joinReq;
  }
  function joinBar() {
    let bar = document.getElementById('pbJbar');
    if (!adminView()) { if (bar) bar.remove(); return; }
    if (joinList === null) { if (!joinReq) joinFetch().then(() => decorate()).catch(() => {}); return; }
    const n = joinList.length, k = String(n);
    if (!n) { if (bar) bar.remove(); return; }
    if (bar && bar.dataset.k === k && bar === document.body.firstElementChild) return;
    if (bar) bar.remove();
    bar = document.createElement('button'); bar.type = 'button'; bar.id = 'pbJbar'; bar.dataset.k = k;
    bar.innerHTML = `<span class="pbJbi"><i aria-hidden="true"></i><span>${n} người xin vào CLB đang chờ duyệt</span><b>Duyệt ›</b></span>`;
    bar.onclick = openJoin;
    document.body.prepend(bar);
  }
  /* Thông tin riêng của thành viên (đã có mã chưa, có phải admin) cho admin; dùng chung lần tải với danh sách xin vào. */
  function privMembers() { return joinFetch().then(() => privList || []); }
  function privReset() { joinReq = null; joinList = null; privList = null; }
  function joinNote(t) {
    let n = document.getElementById('pbNote');
    if (!n) { n = document.createElement('div'); n.id = 'pbNote'; n.setAttribute('role', 'status'); document.body.appendChild(n); }
    n.textContent = t; n.classList.add('on'); clearTimeout(joinNote.t); joinNote.t = setTimeout(() => n.classList.remove('on'), 2200);
  }
  function openJoin() {
    if (document.getElementById('pbJpop') || !joinList) return;
    const prev = document.activeElement, el = document.createElement('div');
    el.id = 'pbJpop'; el.className = 'pbAsk';
    el.innerHTML = `<div class="pbAskC pbJc" role="dialog" aria-modal="true" aria-labelledby="pbJt"><div class="pbJct"><b id="pbJt">Người xin vào CLB</b><button type="button" class="pbJx" aria-label="Đóng">✕</button></div><div class="pbJl"></div></div>`;
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    const close = () => { document.removeEventListener('keydown', key); el.remove(); document.body.style.overflow = ''; try { if (prev && prev.focus) prev.focus(); } catch (e) {} };
    const key = (e) => { if (e.key === 'Escape' && !document.querySelector('.pbAsk:not(#pbJpop)')) close(); };
    document.addEventListener('keydown', key);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    el.querySelector('.pbJx').onclick = close;
    const box = el.querySelector('.pbJl');
    const draw = () => {
      const list = joinList || [];
      if (!list.length) { close(); return; }
      box.innerHTML = list.map((r) => { const t = joinTier[r.request_id] || 'E', at = String(r.created_at || ''); return `<div class="pbJr"><div class="pbJn">${escH(r.nickname)}</div><div class="pbJs">${escH(r.full_name)} · ${escH(r.gender)}${at ? ' · gửi ' + escH(at.slice(11, 16) + ' ' + at.slice(8, 10) + '/' + at.slice(5, 7)) : ''}</div>
        <div class="pbJk">Bậc khởi đầu</div><span class="pbJt" role="group" aria-label="Bậc cho ${escH(r.nickname)}">${['A', 'B', 'C', 'D', 'E'].map((x) => `<button type="button" data-jt="${escH(r.request_id)}|${x}" class="${t === x ? 'on' : ''}" aria-pressed="${t === x}">${x}</button>`).join('')}</span>
        <div class="pbJa"><button type="button" class="pbJno" data-jn="${escH(r.request_id)}">Bỏ</button><button type="button" class="pbJyes" data-jy="${escH(r.request_id)}">Thêm · bậc ${t}</button></div></div>`; }).join('');
      box.querySelectorAll('[data-jt]').forEach((b) => { b.onclick = () => { const [id, t] = b.dataset.jt.split('|'); joinTier[id] = t; draw(); }; });
      const decide = async (id, approve) => {
        const r = (joinList || []).find((x) => x.request_id === id); if (!r) return;
        const tier = joinTier[id] || 'E';
        if (!approve && !await ask({ t: `Bỏ yêu cầu của ${r.nickname}?`, d: `${r.full_name} sẽ không được thêm vào CLB. Người đó có thể gửi lại.`, ok: 'Bỏ yêu cầu', danger: true, icon: 'userx' })) return;
        box.querySelectorAll(`[data-jy="${id}"],[data-jn="${id}"]`).forEach((b) => { b.disabled = true; });
        try {
          await root.PB.post({ action: 'join_decide', request_id: id, approve, tier });
          joinList = joinList.filter((x) => x.request_id !== id); joinReq = Promise.resolve(joinList); delete joinTier[id];
          joinNote(approve ? `Đã thêm ${r.nickname} · bậc ${tier}` : `Đã bỏ yêu cầu của ${r.nickname}`);
          if (approve) { ls.set(CACHE, null); try { root.dispatchEvent(new CustomEvent('pb:members', { detail: r.nickname })); } catch (e) {} }
          decorate(); draw();
        } catch (e) { joinNote('Chưa lưu được: ' + (e.message || e)); joinReq = null; joinList = null; close(); decorate(); }
      };
      box.querySelectorAll('[data-jy]').forEach((b) => { b.onclick = () => decide(b.dataset.jy, true); });
      box.querySelectorAll('[data-jn]').forEach((b) => { b.onclick = () => decide(b.dataset.jn, false); });
    };
    draw();
    const f = box.querySelector('button'); if (f) f.focus();
  }
  function myPhoto(nick) { let raw = PB.lastRaw(); if (!raw) { try { raw = JSON.parse(ls.get(CACHE)); } catch (e) {} } const m = ((raw && raw.members) || []).find((x) => String(x.nickname).trim() === nick); return m ? photoOf(nick, m.photo_url) : ''; }
  function decorate() {
    const s = session();
    if (s && document.body) joinBar();
    document.querySelectorAll('header, .brand').forEach((h) => {
      if (!h.querySelector('img[src*="logo"]')) return;
      h.classList.add('pbTop');
      const ph = s ? myPhoto(s.nick) : '';
      const want = s ? s.nick + '|' + (s.admin ? (memberView() ? 2 : 1) : 0) + '|' + ph.length : '';
      let u = h.querySelector('.pbU');
      if (u && u.dataset.k === want) return;
      if (u) u.remove();
      if (!s) return;
      u = document.createElement('button'); u.type = 'button'; u.className = 'pbU'; u.dataset.k = want;
      u.setAttribute('aria-label', 'Tài khoản: ' + s.nick);
      u.innerHTML = `<span class="pbUa">${ph ? `<img src="${escH(ph)}" alt="" data-ini="${escH(initials(s.nick))}">` : escH(initials(s.nick))}</span><span class="pbUn">${escH(s.nick)}${s.admin ? (memberView() ? '<small class="pbMv">Xem như thành viên</small>' : '<small>Admin</small>') : ''}</span>`;
      u.onclick = (e) => { e.stopPropagation(); userMenu(); };
      h.appendChild(u);
    });
  }
  if (typeof document !== 'undefined') {
    const put = () => decorate();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', put); else put();
    let q = 0;
    new MutationObserver(() => { if (q) return; q = 1; (root.requestAnimationFrame || setTimeout)(() => { q = 0; decorate(); }); })
      .observe(document.documentElement, { childList: true, subtree: true });
  }

  Object.assign(PB, { session, clearSession, memberView, adminView, setMemberView, setAdmin, logout, gate, decorate, openProfile, openJoin, privMembers, privReset });
})(window);
