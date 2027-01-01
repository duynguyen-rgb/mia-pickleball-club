/* MIA Pickleball Club — Bảng tin: ảnh / video thành viên đăng (PB.media).
 * Tệp nằm ở máy chủ riêng (config media_host, mã ở server/media); danh sách bài, lượt tim nằm ở Google Sheet qua Apps Script.
 * Luồng đăng: xin vé (media_ticket) → tải từng tệp thẳng lên máy chủ → ghi bài (post_create).
 * Chưa cấu hình media_host thì load() trả on:false và mọi chỗ hiển thị tự ẩn.
 * Trang chỉ cần: PB.media.load(cb) lấy dữ liệu, PB.media.html(C) chèn khối, PB.media.bind(C) gắn nút.
 * Nạp sau pb-core.js và pb-ui.js. */
(function (root) {
  'use strict';
  const PB = root.PB, KEY = 'pb_feed', MAX_FILES = 10, MAX_CAPTION = 200;

  /* đọc bảng tin; bản thử (demo) thay PB.fetchFeed bằng dữ liệu giả */
  if (!PB.fetchFeed) PB.fetchFeed = async () => { const j = await PB.getJSON('feed'); if (!j.ok) throw new Error(j.error || 'Không tải được bảng tin'); return j; };
  const cached = () => { try { return JSON.parse(PB.ls.get(KEY)) || null; } catch (e) { return null; } };
  const shape = (j) => ({ on: !!(j && j.host), host: (j && j.host) || '', posts: (j && j.posts) || [] });
  /* onData gọi tối đa 2 lần: bản lưu trên máy (nếu có) rồi bản mới */
  async function load(onData) {
    const c = cached(); if (c) onData(shape(c));
    try { const j = await PB.fetchFeed(); PB.ls.set(KEY, JSON.stringify({ host: j.host, posts: j.posts })); onData(shape(j)); }
    catch (e) { if (!c) onData(shape(null), e); }
  }

  /* thu nhỏ ảnh trên máy trước khi gửi (đỡ tốn mạng); không giải mã được (vd HEIC trên một số máy) thì gửi tệp gốc */
  /* mọi ảnh (gồm HEIC của iPhone) đổi sang JPG tối đa 2048px trên máy trước khi gửi: máy chủ không đọc được HEIC, và gửi nhanh hơn.
   * Máy không mở được ảnh (vd HEIC trên Chrome máy tính) thì báo chọn ảnh khác. */
  async function toJpeg(file) {
    const fail = () => new Error('Không đọc được ảnh "' + file.name + '", chọn ảnh JPG hoặc PNG');
    let src = null;
    try { if (root.createImageBitmap) src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { src = null; }
    if (!src) {
      src = await new Promise((ok) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => { URL.revokeObjectURL(u); ok(null); }; im.src = u; });
      if (!src) throw fail();
    }
    const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height, k = Math.min(1, 2048 / Math.max(w, h));
    const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.88));
    if (!blob) throw fail();
    return new File([blob], 'anh.jpg', { type: 'image/jpeg' });
  }
  const MAX_VIDEO_MB = 200;
  async function prepare(file) {
    if (/^video\//.test(file.type)) { if (file.size > MAX_VIDEO_MB * 1048576) throw new Error(`Video "${file.name}" quá ${MAX_VIDEO_MB} MB`); return file; }
    return toJpeg(file);
  }
  /* tải 1 tệp lên máy chủ; onProg(0..1) */
  function sendFile(host, ticket, file, onProg) {
    return new Promise((res, rej) => {
      const fd = new FormData(); fd.append('ticket', ticket); fd.append('file', file);
      const x = new XMLHttpRequest(); x.open('POST', host + '/upload'); x.timeout = 300000;
      x.upload.onprogress = (e) => { if (e.lengthComputable) onProg(e.loaded / e.total); };
      x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e) {} if (j && j.ok) res(j); else rej(new Error((j && j.error) || 'Máy chủ ảnh báo lỗi ' + x.status)); };
      x.onerror = () => rej(new Error('Mất mạng khi đang tải tệp')); x.ontimeout = () => rej(new Error('Tải tệp quá lâu, thử lại với tệp nhỏ hơn'));
      x.send(fd);
    });
  }
  const upload = PB.mockUpload || ((host, ticket, file, onProg) => sendFile(host, ticket, file, onProg));

  /* đăng 1 bài nhiều tệp. onProg({ i, n, part }) báo tiến độ. Trả về bài vừa tạo */
  /* đăng 1 bài nhiều tệp. onProg({ i, n, part }) báo tiến độ. Tệp nào lỗi thì bỏ qua, báo lại trong bài; không tệp nào lên được thì báo lỗi */
  async function create(o) {
    const files = o.files.slice(0, MAX_FILES), t = await PB.post({ action: 'media_ticket', session_id: o.sid }), items = [], errs = [];
    for (let i = 0; i < files.length; i++) {
      o.onProg({ i, n: files.length, part: 0 });
      try {
        const f = await prepare(files[i]);
        const r = await upload(o.host, t.ticket, f, (part) => o.onProg({ i, n: files.length, part }));
        items.push({ kind: r.kind, path: r.path, url: r.url, thumb: r.thumb, dur: r.dur || 0, w: r.w || 0, h: r.h || 0 });
      } catch (e) { errs.push(e.message || String(e)); }
    }
    if (!items.length) throw new Error(errs[0] || 'Không tải được tệp nào');
    const j = await PB.post({ action: 'post_create', session_id: o.sid, caption: String(o.caption || '').trim().slice(0, MAX_CAPTION), items });
    return { post: j.post, skipped: errs };
  }
  const like = (id, on) => PB.post({ action: 'post_like', post_id: id, on: !!on });
  /* xoá bài: Apps Script xoá dòng và cấp vé xoá từng tệp, máy khách báo máy chủ ảnh xoá tệp */
  async function remove(host, id) {
    const j = await PB.post({ action: 'post_delete', post_id: id });
    (j.tickets || []).forEach((ticket) => { fetch(host + '/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket }) }).catch(() => {}); });
  }
  /* buổi để gắn bài: hôm nay nếu là ngày có buổi, không thì buổi gần nhất đã qua */
  function sessionFor(M) {
    const today = PB.sidOf(new Date()), past = Object.keys(M.sessions).filter((s) => s <= today).sort();
    return past.length ? past[past.length - 1] : today;
  }

  /* ---------- giao diện: danh sách bài, xem lớn, đăng bài. C = { M, feed, me, redraw } do trang truyền vào ---------- */
  const { $, esc, toast, dshort, DOW_LONG } = PB.ui, pad = PB.pad;
  const whenOf = (p) => { const d = new Date(p.at), s = PB.dateOf(p.sid); return `${DOW_LONG[s.getDay()]} ${dshort(s)} · ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const durOf = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;
  function tile(p, k, cls, more) {
    const it = p.items[k];
    return `<button class="mt ${cls}${it.kind === 'video' ? ' vid' : ''}" type="button" data-post="${esc(p.id)}" data-k="${k}"${it.kind === 'video' ? ` data-dur="▶ ${durOf(it.dur || 0)}"` : ''}${more ? ` data-more="+${more}"` : ''}><img src="${esc(it.thumb || it.url)}" alt="" loading="lazy"></button>`;
  }
  function postCard(C, p) {
      const n = p.items.length, liked = p.likes.includes(C.me), av = (x) => PB.ui.avatar(C.M, x);
    const media = n === 1 ? `<div class="col one">${tile(p, 0, '')}</div>` : n === 2 ? `<div class="col two">${tile(p, 0, '')}${tile(p, 1, '')}</div>`
      : `<div class="col">${tile(p, 0, 'big')}${tile(p, 1, '')}${tile(p, 2, n > 3 ? 'more' : '', n - 3)}</div>`;
    return `<article class="post fade"><div class="ph"><a class="av" href="thanhvien.html#tv-${encodeURIComponent(p.by)}">${av(p.by)}</a><div><b>${esc(p.by)}</b><small>${whenOf(p)} · ${n} tệp</small></div>
        ${p.by === C.me || PB.adminView() ? `<button class="pdel" type="button" data-del="${esc(p.id)}" aria-label="Xoá bài">Xoá</button>` : ''}</div>
      ${p.caption ? `<p class="cap">${esc(p.caption)}</p>` : ''}${media}
      <div class="pf"><button class="heart${liked ? ' on' : ''}" type="button" data-like="${esc(p.id)}" aria-pressed="${liked}">${liked ? '♥' : '♡'} ${p.likes.length}</button>
        <button class="heart cbtn" type="button" data-copen="${esc(p.id)}">💬 ${(p.comments || []).length}</button></div>
      ${cmtBlock(C, p)}</article>`;
  }

  /* ---------- bình luận: hiện 2 cái mới nhất, "Xem cả N bình luận" để mở hết; ô viết chỉ hiện khi bấm 💬 hoặc đã mở ---------- */
  const MAX_CMT = 300, openC = new Set(), allC = new Set();
  const ago = (t) => { const m = Math.floor((Date.now() - t) / 60000); if (m < 1) return 'vừa xong'; if (m < 60) return m + ' phút'; if (m < 1440) return Math.floor(m / 60) + ' giờ'; const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
  function cmtBlock(C, p) {
    const list = p.comments || [], all = allC.has(p.id), show = all ? list : list.slice(-2), open = openC.has(p.id);
    if (!list.length && !open) return '';
    const av = (x) => PB.ui.avatar(C.M, x);
    return `<div class="cmts">${list.length > show.length ? `<button class="cmore" type="button" data-call="${esc(p.id)}">Xem cả ${list.length} bình luận</button>` : ''}
      ${show.map((c) => `<div class="cmt"><span class="av">${av(c.by)}</span><div class="cb"><div class="cbub"><b>${esc(c.by)}</b>${esc(c.text)}</div>
        <small>${ago(c.at)}${c.by === C.me || PB.adminView() ? ` · <button type="button" class="cdel" data-cdel="${esc(p.id)}|${esc(c.id)}">Xoá</button>` : ''}</small></div></div>`).join('')}
      ${open ? `<form class="cin" data-cin="${esc(p.id)}"><input type="text" maxlength="${MAX_CMT}" placeholder="Viết bình luận…" aria-label="Viết bình luận" autocomplete="off" enterkeyhint="send"><button type="submit">Gửi</button></form>` : ''}</div>`;
  }
  async function addComment(C, id, input) {
    const p = byId(C, id), text = input.value.trim(); if (!p || !text || !C.me) return;
    const tmp = { id: 'tmp' + Date.now(), by: C.me, at: Date.now(), text: text.slice(0, MAX_CMT) };
    p.comments = [...(p.comments || []), tmp]; allC.add(id); C.redraw();
    try { const j = await PB.post({ action: 'comment_add', post_id: id, text: tmp.text }); Object.assign(tmp, j.comment || {}); C.redraw(); focusInput(id); }
    catch (e) { p.comments = p.comments.filter((c) => c !== tmp); C.redraw(); toast('Chưa gửi được: ' + (e.message || e)); const f = focusInput(id); if (f) f.value = text; }
  }
  async function removeComment(C, key) {
    const [pid, cid] = key.split('|'), p = byId(C, pid); if (!p) return;
    if (!(await PB.ask({ t: 'Xoá bình luận này?', ok: 'Xoá', danger: true, icon: 'trash' }))) return;
    const keep = p.comments; p.comments = keep.filter((c) => c.id !== cid); C.redraw();
    try { await PB.post({ action: 'comment_delete', post_id: pid, comment_id: cid }); } catch (e) { p.comments = keep; C.redraw(); toast('Chưa xoá được: ' + (e.message || e)); }
  }
  function focusInput(id) { const f = document.querySelector(`[data-cin="${CSS.escape(id)}"] input`); if (f) f.focus({ preventScroll: true }); return f; }

  /* ---------- thả tim, xoá ---------- */
  const byId = (C, id) => C.feed.posts.find((p) => p.id === id);
  async function toggleLike(C, id) {
    const p = byId(C, id), me = C.me; if (!p || !me) return;
    const on = !p.likes.includes(me);
    p.likes = on ? [...p.likes, me] : p.likes.filter((n) => n !== me); C.redraw();   // đổi ngay trên màn hình, lỗi thì trả lại
    try { await like(id, on); } catch (e) { p.likes = on ? p.likes.filter((n) => n !== me) : [...p.likes, me]; C.redraw(); toast('Chưa lưu được: ' + (e.message || e)); }
  }
  async function removePost(C, id) {
    const p = byId(C, id); if (!p) return;
    if (!(await PB.ask({ t: 'Xoá bài đăng này?', d: `${p.items.length} tệp của ${p.by} sẽ bị xoá hẳn.`, ok: 'Xoá bài', danger: true, icon: 'trash' }))) return;
    try { await remove(C.feed.host, id); C.feed.posts = C.feed.posts.filter((x) => x.id !== id); C.redraw(); toast('Đã xoá bài'); }
    catch (e) { toast('Chưa xoá được: ' + (e.message || e)); }
  }

  /* ---------- xem ảnh lớn / phát video ---------- */
  function openViewer(C, id, k) {
    const p = byId(C, id); if (!p) return;
    const v = document.createElement('div'); v.className = 'viewer'; document.body.appendChild(v); document.body.style.overflow = 'hidden';
    const close = () => { v.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', key); };
    const go = (d) => { k = (k + d + p.items.length) % p.items.length; draw(); };
    const key = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
    function draw() {
      const it = p.items[k], many = p.items.length > 1;
      v.innerHTML = `<button class="vx" type="button" aria-label="Đóng">✕</button>
        <div class="vm">${it.kind === 'video' ? `<video src="${esc(it.url)}" poster="${esc(it.thumb || '')}" controls playsinline autoplay></video>` : `<img src="${esc(it.url)}" alt="">`}</div>
        <div class="vb">${many ? '<button class="vn" type="button" data-d="-1" aria-label="Trước">‹</button>' : ''}<div><b>${esc(p.by)}</b><small>${whenOf(p)}${many ? ` · ${k + 1}/${p.items.length}` : ''}</small></div>${many ? '<button class="vn" type="button" data-d="1" aria-label="Sau">›</button>' : ''}</div>`;
      v.querySelector('.vx').onclick = close;
      v.querySelectorAll('.vn').forEach((b) => { b.onclick = () => go(+b.dataset.d); });
    }
    let x0 = null;   // vuốt ngang để chuyển ảnh
    v.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    v.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60 && p.items.length > 1) go(dx < 0 ? 1 : -1); });
    document.addEventListener('keydown', key); draw();
  }

  /* ---------- đăng bài ---------- */
  function openComposer(C) {
    if (!C.me) return toast('Chọn tên trước đã');
    let files = [], sending = false;
    const sid = sessionFor(C.M), sd = PB.dateOf(sid);
    const close = PB.ui.sheet(`<h2>Đăng ảnh / video</h2><p class="cnote">Gắn vào buổi ${DOW_LONG[sd.getDay()]} ${dshort(sd)}. Tối đa ${MAX_FILES} tệp, video tối đa 60 giây.</p>
      <label class="pickf"><input type="file" id="cFiles" accept="image/*,video/*" multiple hidden><span>Chọn ảnh / video</span></label>
      <div class="cprev" id="cPrev"></div>
      <textarea id="cCap" maxlength="${MAX_CAPTION}" rows="2" placeholder="Viết gì đó (không bắt buộc)"></textarea>
      <div class="cprog" id="cProg"></div>
      <button class="csend" type="button" id="cSend" disabled>Đăng</button>`);
    const prev = () => {
      $('#cPrev').innerHTML = files.map((f, i) => `<span class="cp${f.type.startsWith('video/') ? ' vid' : ''}">${f.type.startsWith('image/') ? `<img src="${URL.createObjectURL(f)}" alt="">` : '<i>▶</i>'}<button type="button" data-rm="${i}" aria-label="Bỏ tệp này">✕</button></span>`).join('');
      $('#cSend').disabled = !files.length || sending; $('#cSend').textContent = files.length ? `Đăng ${files.length} tệp` : 'Đăng';
      document.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { if (sending) return; files.splice(+b.dataset.rm, 1); prev(); }; });
    };
    $('#cFiles').onchange = (e) => {
      const picked = [...e.target.files].filter((f) => /^(image|video)\//.test(f.type));
      if (picked.length < e.target.files.length) toast('Chỉ nhận ảnh hoặc video');
      files = [...files, ...picked];
      if (files.length > MAX_FILES) { files = files.slice(0, MAX_FILES); toast(`Mỗi bài tối đa ${MAX_FILES} tệp`); }
      e.target.value = ''; prev();
    };
    $('#cSend').onclick = async () => {
      if (sending || !files.length) return;
      sending = true; prev();
      try {
        const { post, skipped } = await create({ host: C.feed.host, sid, files, caption: $('#cCap').value,
          onProg: ({ i, n, part }) => { $('#cProg').textContent = `Đang tải tệp ${i + 1}/${n} · ${Math.round(part * 100)}%`; } });
        C.feed.posts.unshift(post); close(); C.redraw(); toast(skipped.length ? `Đã đăng · bỏ qua ${skipped.length} tệp: ${skipped[0]}` : 'Đã đăng', skipped.length ? 5000 : 2200);
      } catch (e) { sending = false; prev(); $('#cProg').textContent = 'Chưa đăng được: ' + (e.message || e); }
    };
  }


  const PAGE = 5; let shown = PAGE;   // mỗi lần hiện 5 bài, bấm "Xem thêm" để hiện tiếp
  /* khối Bảng tin để chèn vào trang; chưa bật máy chủ ảnh thì trả chuỗi rỗng */
  function html(C) {
    if (!C.feed || !C.feed.on) return '';
    const posts = C.feed.posts, rest = posts.length - shown;
    return `<section class="feed fade" id="feed"><div class="fh"><h2>BẢNG TIN</h2><button class="newpost" type="button" id="newPost">＋ Đăng ảnh / video</button></div>
      ${posts.length ? posts.slice(0, shown).map((p) => postCard(C, p)).join('') : '<div class="fempty">Chưa có bài nào. Đăng tấm đầu tiên đi!</div>'}
      ${rest > 0 ? `<button class="fmore" type="button" id="feedMore">Xem thêm ${Math.min(rest, PAGE)} bài</button>` : ''}</section>`;
  }
  function bind(C) {
    const root = document.getElementById('feed'); if (!root) return;
    root.querySelector('#newPost').onclick = () => openComposer(C);
    const more = root.querySelector('#feedMore'); if (more) more.onclick = () => { shown += PAGE; C.redraw(); };
    root.querySelectorAll('[data-post]').forEach((x) => { x.onclick = () => openViewer(C, x.dataset.post, +x.dataset.k); });
    root.querySelectorAll('[data-like]').forEach((x) => { x.onclick = () => toggleLike(C, x.dataset.like); });
    root.querySelectorAll('[data-del]').forEach((x) => { x.onclick = () => removePost(C, x.dataset.del); });
    root.querySelectorAll('[data-copen]').forEach((x) => { x.onclick = () => { const id = x.dataset.copen; if (!C.me) return toast('Chọn tên trước đã'); openC.add(id); C.redraw(); focusInput(id); }; });
    root.querySelectorAll('[data-call]').forEach((x) => { x.onclick = () => { allC.add(x.dataset.call); openC.add(x.dataset.call); C.redraw(); }; });
    root.querySelectorAll('[data-cdel]').forEach((x) => { x.onclick = () => removeComment(C, x.dataset.cdel); });
    root.querySelectorAll('[data-cin]').forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); addComment(C, f.dataset.cin, f.querySelector('input')); }; });
  }

  PB.media = { load, html, bind };
})(typeof window !== 'undefined' ? window : globalThis);
