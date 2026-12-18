/* MIA Pickleball Club — pb-ui: hàm giao diện dùng chung cho mọi trang và hộp xác nhận của app.
 * Trang dùng qua PB.ui ($, esc, toast, ini, avatar, hhmm, dshort, signed, dcol) và PB.ask(). */
(function (root) {
  const PB = root.PB;
  const escH = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function initials(n) { const w = String(n || '').trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : String(n || '?').slice(0, 2)).toUpperCase(); }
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
  const ui = {
    $: (s) => document.querySelector(s),
    esc: escH,
    /* thông báo ngắn ở phần tử #toast của trang */
    toast(msg, ms) { const t = document.getElementById('toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 2000); },
    ini: (n) => String(n).slice(0, 2).toUpperCase(),
    /* ảnh đại diện trong mô hình M; ảnh lỗi thì hiện 2 chữ đầu */
    avatar(M, n) { const p = M && M.byName[n] && M.byName[n].photo; return p ? `<img src="${escH(p)}" alt="" onerror="this.replaceWith(document.createTextNode('${escH(ui.ini(n))}'))">` : escH(ui.ini(n)); },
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
  Object.assign(PB, { escH, initials, cropToDataURL, ask, ui });
})(window);
