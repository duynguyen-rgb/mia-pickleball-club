/* MIA Pickleball Club — pb-ui: hàm giao diện dùng chung cho mọi trang và hộp xác nhận của app.
 * Trang dùng qua PB.ui ($, esc, toast, ini, avatar, hhmm, dshort, signed, dcol) và PB.ask(). */
(function (root) {
  const PB = root.PB;
  const escH = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function initials(n) { const w = String(n || '').trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : String(n || '?').slice(0, 2)).toUpperCase(); }
  /* ảnh đại diện tải lỗi → hiện chữ viết tắt. Bắt ở cấp trang (không dùng onerror trong thẻ, vì nơi chặn mã nội tuyến sẽ bỏ qua) */
  if (root.document) root.document.addEventListener('error', (e) => {
    const t = e.target; if (t && t.tagName === 'IMG' && t.dataset && t.dataset.ini) t.replaceWith(root.document.createTextNode(t.dataset.ini));
  }, true);
  function cropToDataURL(file) {
    return new Promise((ok, bad) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const S = 192, c = document.createElement('canvas'); c.width = c.height = S;
        const k = Math.min(img.naturalWidth, img.naturalHeight), x = (img.naturalWidth - k) / 2, y = (img.naturalHeight - k) / 2;
        const g = c.getContext('2d'); g.fillStyle = '#1B1446'; g.fillRect(0, 0, S, S); g.drawImage(img, x, y, k, k, 0, 0, S, S);
        URL.revokeObjectURL(url);
        let q = 0.82, d = c.toDataURL('image/jpeg', q);
        while (d.length > 44000 && q > 0.3) { q -= 0.12; d = c.toDataURL('image/jpeg', q); }
        d.length > 44000 ? bad(new Error('Ảnh quá lớn, chọn ảnh khác')) : ok(d);
      };
      img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('Không đọc được ảnh này, chọn ảnh khác')); };
      img.src = url;
    });
  }
  /* Hộp xác nhận của app, thay confirm() của trình duyệt.
     PB.ask({ t: tiêu đề, d: mô tả, ok: chữ nút đồng ý, no: chữ nút huỷ, danger: true nếu không hoàn tác được, icon }) → Promise<boolean>. */
  const ASK_IC = {
    trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    out: '<path d="M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2M9 12h12l-3-3M18 15l3-3"/>',
    userx: '<circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M17 9l4 4M21 9l-4 4"/>',
    user: '<circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 11l2 2l4-4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M10.85 12.15L19 4M18 5l2 2M15 8l2 2"/>',
    shield: '<path d="M12 3a12 12 0 0 0 8.5 3A12 12 0 0 1 12 21A12 12 0 0 1 3.5 6A12 12 0 0 0 12 3"/>',
    swap: '<path d="M4 7h14l-3-3M20 17H6l3 3"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    edit: '<path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4M13.5 6.5l4 4"/>',
    alert: '<path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0"/>'
  };
  function ask(o) {
    if (typeof o === 'string') o = { t: o };
    if (typeof document === 'undefined') return Promise.resolve(false);
    return new Promise((res) => {
      const prev = document.activeElement, el = document.createElement('div');
      const ic = ASK_IC[o.icon] || ASK_IC[o.danger ? 'alert' : 'check'];
      el.className = 'pbAsk' + (o.danger ? ' pbAskD' : '');
      el.innerHTML = `<div class="pbAskC" role="alertdialog" aria-modal="true" aria-labelledby="pbAskT"${o.d ? ' aria-describedby="pbAskD"' : ''}>
        <div class="pbAskI" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic}</svg></div>
        <div class="pbAskT" id="pbAskT">${escH(o.t || 'Xác nhận?')}</div>
        ${o.d ? `<div class="pbAskX" id="pbAskD">${escH(o.d)}</div>` : ''}
        <div class="pbAskB"><button type="button" class="pbAskN">${escH(o.no || 'Huỷ')}</button><button type="button" class="pbAskY">${escH(o.ok || 'Đồng ý')}</button></div>
      </div>`;
      let over = false;
      const end = (v) => {
        if (over) return; over = true;
        document.removeEventListener('keydown', key, true);
        el.classList.add('pbAskOut'); setTimeout(() => el.remove(), 140);
        try { if (prev && prev.focus) prev.focus(); } catch (e) {}
        res(v);
      };
      const key = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); }
        else if (e.key === 'Tab') { const b = [...el.querySelectorAll('button')], i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); }
      };
      el.addEventListener('click', (e) => { if (e.target === el) end(false); });
      el.querySelector('.pbAskN').onclick = () => end(false);
      el.querySelector('.pbAskY').onclick = () => end(true);
      document.addEventListener('keydown', key, true);
      document.body.appendChild(el);
      el.querySelector(o.danger ? '.pbAskN' : '.pbAskY').focus();
    });
  }

  /* ---- tiện ích trang ---- */
  const pad = PB.pad;
  let toastT;
  /* pháo hoa trên khung top 3 (trang Xếp hạng, trang chủ chơi thật). Trả về { show(ms), size(), stop() } */
  function fireworks(stage, cv) {
    const ctx = cv.getContext('2d');
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const C = theme === 'noel' ? ['#E63946', '#2FBF71', '#FFFFFF', '#FFD23F', '#E63946', '#9AE6B4']
      : theme === 'tet' ? ['#FFD23F', '#E63946', '#FFB703', '#FFFFFF', '#FF7A45', '#FFE08A'] : ['#C6F432', '#2BD4A4', '#5BB8FF', '#FFD23F', '#FF7A45', '#FFFFFF'];
    let W = 0, H = 0, parts = [], rockets = [], raf = 0, timer = 0, until = 0, dead = false;
    const starts = [];
    function size() {
      const r = stage.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
      W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0);
    }
    function explode(x, y, c) {
      const n = 46 + Math.random() * 20, c2 = C[(Math.random() * C.length) | 0];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * .2, sp = 1.6 + Math.random() * 2.6;
        parts.push({ x, y, px: x, py: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: .012 + Math.random() * .012, c: Math.random() < .25 ? c2 : c, s: 1.6 + Math.random() * 1.4 });
      }
    }
    function launch(tx, ty) {
      if (dead || !W) return;
      const x = tx ?? W * (.12 + Math.random() * .76), y = ty ?? H * (.10 + Math.random() * .22);
      rockets.push({ x: x + (Math.random() - .5) * 30, y: H, tx: x, ty: y, c: C[(Math.random() * 5) | 0] });
      loop();
    }
    function frame() {
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      rockets = rockets.filter((r) => {
        const py = r.y; r.y += (r.ty - r.y) * .09 - 2.2; r.x += (r.tx - r.x) * .08;
        ctx.strokeStyle = r.c; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(r.x, py + 10); ctx.lineTo(r.x, r.y); ctx.stroke();
        if (r.y <= r.ty + 4) { explode(r.x, r.y, r.c); return false; }
        return true;
      });
      parts = parts.filter((p) => {
        p.px = p.x; p.py = p.y; p.vx *= .975; p.vy = p.vy * .975 + .045; p.x += p.vx; p.y += p.vy; p.life -= p.decay;
        if (p.life <= 0) return false;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.strokeStyle = p.c; ctx.lineWidth = p.s; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.px - p.vx * 1.6, p.py - p.vy * 1.6); ctx.lineTo(p.x, p.y); ctx.stroke();
        if (p.life > .55 && Math.random() < .25) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(p.x - .8, p.y - .8, 1.6, 1.6); }
        return true;
      });
      ctx.globalAlpha = 1;
      raf = !dead && (rockets.length || parts.length) ? requestAnimationFrame(frame) : 0;
    }
    function loop() { if (!raf) raf = requestAnimationFrame(frame); }
    function show(ms) {
      if (calm || dead) return;
      until = Date.now() + ms; clearTimeout(timer); starts.forEach(clearTimeout); starts.length = 0;
      [0, 350, 800].forEach((t) => starts.push(setTimeout(() => launch(), t)));
      const tick = () => {
        if (dead) return;
        if (document.hidden) { timer = setTimeout(tick, 1500); return; }
        if (Date.now() < until) { launch(); timer = setTimeout(tick, 700 + Math.random() * 500); }
        else { launch(); timer = setTimeout(tick, 7000 + Math.random() * 3000); }
      };
      timer = setTimeout(tick, 1300);
    }
    function stop() { dead = true; clearTimeout(timer); starts.forEach(clearTimeout); if (raf) cancelAnimationFrame(raf); raf = 0; removeEventListener('resize', size); }
    size(); addEventListener('resize', size);
    stage.addEventListener('pointerdown', (e) => {
      if (calm) return;
      const r = stage.getBoundingClientRect(); launch(e.clientX - r.left, Math.min(e.clientY - r.top, H * .45));
    });
    return { show, size, stop };
  }
  /* ---------- giao diện mùa lễ: tự bật / tắt theo ngày (giờ máy người xem) ----------
   * Gắn lớp th-<lễ> lên <html>; màu và trang trí nằm trong app.css.
   * Xem trước: localStorage pb_theme = noel | tet | off. */
  const HOLIDAYS = [
    { key: 'noel', from: '12-20', to: '12-26', yearly: true },
    { key: 'tet', from: '2027-01-30', to: '2027-02-14' }
  ];
  const theme = (() => {
    const force = PB.ls.get('pb_theme');
    if (force === 'off') return '';
    if (force) return force;
    const d = new Date(), md = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const ymd = d.getFullYear() + '-' + md;
    const h = HOLIDAYS.find((x) => (x.yearly ? md >= x.from && md <= x.to : ymd >= x.from && ymd <= x.to));
    return h ? h.key : '';
  })();
  if (theme && root.document) root.document.documentElement.classList.add('th-' + theme);
  /* lời chúc đầu Trang chủ theo lễ */
  const GREET = { noel: '🎄 Giáng sinh vui vẻ nha cả nhà', tet: '🧧 Xuân Đinh Mùi · khai cuộc đầu năm' };
  /* tuyết rơi nhẹ phía sau nội dung (Noel). Dừng khi chuyển tab, tắt hẳn nếu máy bật giảm chuyển động */
  function snow() {
    if (!root.document || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = document.createElement('canvas'); cv.className = 'pbSnow'; cv.setAttribute('aria-hidden', 'true');
    document.body.prepend(cv);
    const ctx = cv.getContext('2d'); let W = 0, H = 0, flakes = [];
    const size = () => { const d = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
    size(); addEventListener('resize', size);
    /* 2 lớp: xa (nhỏ, chậm, mờ) và gần (to, có quầng sáng) để có chiều sâu */
    const N = Math.round(Math.min(70, W * H / 7500));
    for (let i = 0; i < N; i++) { const near = Math.random() < .35; flakes.push({ x: Math.random() * W, y: Math.random() * H, near, r: near ? 2 + Math.random() * 1.6 : .9 + Math.random() * 1, s: near ? .45 + Math.random() * .45 : .2 + Math.random() * .3, a: near ? .95 : .6, w: Math.random() * 6.28 }); }
    const frame = () => {
      if (!document.hidden) {
        ctx.clearRect(0, 0, W, H);
        flakes.forEach((f) => {
          f.y += f.s; f.w += .012; f.x += Math.sin(f.w) * (f.near ? .45 : .2);
          if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W; }
          ctx.globalAlpha = f.a; ctx.shadowBlur = f.near ? 3 : 0; ctx.shadowColor = '#FFFFFF'; ctx.fillStyle = '#FFFFFF';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
        });
        ctx.globalAlpha = 1; ctx.shadowBlur = 0;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  if (theme === 'noel' && root.document) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', snow); else snow();
  }

  /* tên thứ trong tuần, chỉ số theo Date.getDay() */
  const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const DOW_LONG = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

  /* bục top 3 (thứ tự hạng 2 · 1 · 3). av(name) vẽ ảnh; link(p) trả đường dẫn thì dùng thẻ a, không thì nút data-name */
  const PODIUM = { 1: { av: 66, h: 84, fs: 60, col: '#C6F432', step: 'repeating-linear-gradient(135deg,#C6F432 0 14px,#BDEA2A 14px 28px)' },
    2: { av: 56, h: 62, fs: 46, col: '#2BD4A4', step: '#2BD4A4' }, 3: { av: 56, h: 46, fs: 38, col: '#5BB8FF', step: '#5BB8FF' } };
  const badgeOf = (p) => p.label || (p.rankChange >= 2 ? 'Mới lên top' : p.rank === 1 ? 'Dẫn đầu' : 'Bám đuổi');
  function podium(ranked, av, link) {
    return [ranked[1], ranked[0], ranked[2]].filter(Boolean).map((p) => {
      const L = PODIUM[p.rank], href = link && link(p);
      const inner = `<span class="pav" style="width:${L.av}px;height:${L.av}px;border:4px solid ${L.col}">${av(p.name)}</span>
      <span class="pname">${escH(p.name)}</span><span class="prating">${p.rating} điểm</span><span class="pbadge">${escH(badgeOf(p))}</span>
      <span class="step" style="height:${L.h}px;background:${L.step}"><span style="font-size:${L.fs}px">${p.rank}</span></span>`;
      const aria = `aria-label="Hạng ${p.rank}: ${escH(p.name)}, ${p.rating} điểm"`;
      return href ? `<a class="pcol r${p.rank}" href="${escH(href)}" ${aria}>${inner}</a>` : `<button class="pcol r${p.rank}" type="button" data-name="${escH(p.name)}" ${aria}>${inner}</button>`;
    }).join('');
  }

  /* ---------- đăng ký đi / nghỉ: dùng chung Trang chủ và Buổi chơi ----------
   * pend[sid][tên] = true/false: lựa chọn vừa bấm, chờ máy chủ xác nhận (để màn hình đổi ngay) */
  const goingOf = (s) => (s ? Object.entries(s.attendance).filter(([, v]) => v === 'going' || v === 'present').map(([n]) => n) : []);
  const attend = {
    goingOf,
    /* ai đi buổi sid (tính cả lựa chọn chưa lưu xong), theo thứ tự danh sách thành viên */
    going(M, sid, pend) {
      const set = new Set(goingOf(M.sessions[sid]));
      Object.entries(pend[sid] || {}).forEach(([n, v]) => { v ? set.add(n) : set.delete(n); });
      return M.names.filter((n) => set.has(n));
    },
    /* 3 nhóm: đi / báo không đi / chưa trả lời */
    groups(M, sid, pend) {
      const going = attend.going(M, sid, pend), s = M.sessions[sid], att = s ? s.attendance : {}, p = pend[sid] || {};
      const no = M.names.filter((n) => !going.includes(n) && (p[n] === false || (p[n] === undefined && att[n] === 'absent')));
      return { going, no, none: M.names.filter((n) => !going.includes(n) && !no.includes(n)) };
    },
    /* nút của người đã chọn tên: đã đi → Hủy · đã báo nghỉ → ghi chú + Đổi ý · chưa trả lời → Tôi đi / Không đi */
    buttons(g, me, cls, offCls) {
      if (g.going.includes(me)) return `<button class="${cls} ${offCls}" type="button" id="goBtn" data-go="0">Hủy, tôi không đi</button>`;
      if (g.no.includes(me)) return `<div class="go2row"><span class="gonote">Bạn đã báo không đi</span><button class="${cls} ${offCls}" type="button" id="goBtn" data-go="1">Đổi ý, tôi đi</button></div>`;
      return `<div class="go2row"><button class="${cls}" type="button" id="goBtn" data-go="1">✋ Tôi đi</button><button class="${cls} ${offCls}" type="button" id="noBtn" data-go="0">Không đi</button></div>`;
    },
    /* gắn bấm cho các nút trên; fn(true = đi, false = không đi) */
    bind(fn) { document.querySelectorAll('#goBtn, #noBtn').forEach((x) => { x.onclick = () => fn(x.dataset.go === '1'); }); },
    /* lưu lên máy chủ. o: { sid, me, going, pend, setBusy(b), redraw(), loaded(M) } */
    async save(o) {
      o.setBusy(true); (o.pend[o.sid] ||= {})[o.me] = o.going; o.redraw();
      try {
        await PB.post({ action: 'going', session_id: o.sid, nickname: o.me, going: o.going });
        ui.toast(o.going ? 'Đã ghi tên bạn vào buổi tới' : 'Đã báo không đi');
        o.setBusy(false);
        PB.load((m) => { o.loaded(m); delete o.pend[o.sid]; o.redraw(); });
      } catch (e) { delete o.pend[o.sid][o.me]; o.setBusy(false); ui.toast('Chưa lưu được: ' + (e.message || e)); o.redraw(); }
    },
    /* tấm danh sách 3 nhóm, tên dạng thẻ kèm ảnh. Nhóm trống thì ẩn, riêng nhóm Đi luôn hiện */
    sheet(M, sid, pend, me) {
      const d = PB.dateOf(sid), g = attend.groups(M, sid, pend);
      const chip = (n) => `<span class="pbChip${n === me ? ' me' : ''}"><span class="av">${ui.avatar(M, n)}</span>${escH(n)}</span>`;
      const sec = (cls, title, list) => `<div class="pbGrp ${cls}"><h3><span>${title}</span><b>${list.length}</b></h3>${list.length ? `<div class="pbChips">${list.map(chip).join('')}</div>` : '<div class="pbEmpty">Chưa ai đăng ký.</div>'}</div>`;
      ui.sheet(`<h2>Đăng ký buổi ${DOW_LONG[d.getDay()]} ${ui.dshort(d)}/${d.getFullYear()}</h2>`
        + sec('go', 'ĐI', g.going) + (g.no.length ? sec('no', 'BÁO KHÔNG ĐI', g.no) : '') + (g.none.length ? sec('', 'CHƯA TRẢ LỜI', g.none) : ''));
    }
  };

  /* thanh trên cùng: logo (về trang chủ) + tên CLB; pb-auth gắn thêm nút tài khoản vào bên phải */
  const TOPBAR = '<div class="pbTop"><a class="home" href="index.html" aria-label="Về trang chủ"><img src="assets/logo-chu.svg" alt="MIA.vn"></a><span class="club">PICKLEBALL CLUB</span></div>';

  const ui = {
    theme, greet: () => GREET[theme] || '',
    TOPBAR, DOW, DOW_LONG, podium, badgeOf,
    fireworks,
    $: (s) => document.querySelector(s),
    esc: escH,
    /* thông báo ngắn ở phần tử #toast của trang */
    toast(msg, ms) { const t = document.getElementById('toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 2200); },
    ini: (n) => String(n).slice(0, 2).toUpperCase(),
    /* ảnh đại diện trong mô hình M; ảnh lỗi thì hiện 2 chữ đầu */
    avatar(M, n) { const p = M && M.byName[n] && M.byName[n].photo; return p ? `<img src="${escH(p)}" alt="" data-ini="${escH(ui.ini(n))}">` : escH(ui.ini(n)); },
    hhmm: (h) => `${Math.floor(h)}:${pad(Math.round((h % 1) * 60))}`,
    dshort: (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`,
    /* số có dấu kiểu Việt: +1,5 / −0,3 */
    signed: (v, dec = 1) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dec).replace('.', ','),
    /* tấm trượt từ dưới lên, dùng chung mọi trang: đóng bằng nút Đóng, chạm nền tối hoặc phím Esc. Trả về hàm đóng. */
    sheet(html) {
      const bg = document.createElement('div'); bg.id = 'pbSheet';
      bg.innerHTML = `<div class="pbSh" role="dialog" aria-modal="true"><div class="pbShG"></div>${html}<button class="pbShX" type="button">Đóng</button></div>`;
      document.body.appendChild(bg); document.body.style.overflow = 'hidden';
      const key = (e) => { if (e.key === 'Escape') close(); };
      const close = () => { bg.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', key); };
      bg.onclick = (e) => { if (e.target === bg) close(); };
      bg.querySelector('.pbShX').onclick = close; document.addEventListener('keydown', key);
      return close;
    },
    dcol: (v) => (v > 0.05 ? 'var(--ok)' : v < -0.05 ? 'var(--bad)' : 'var(--sub)')
  };
  Object.assign(PB, { escH, initials, cropToDataURL, ask, ui, attend });
})(window);
