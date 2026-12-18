/* MIA Pickleball Club — dịch vụ nhận ảnh / video (chạy trên máy chủ riêng, sau Nginx, ở media.pick.mia.vn).
 *
 * Web (pick.mia.vn) → POST /upload kèm "vé tải lên" do Apps Script cấp → dịch vụ kiểm vé, thu nhỏ ảnh / nén video,
 * ghi vào thư mục MEDIA_DIR/<buổi>/ rồi trả đường dẫn. Nginx phát tệp ở /media/… Web ghi đường dẫn vào Sheet.
 *
 * Vé = base64url(JSON) + "." + HMAC-SHA256(JSON, PICK_SECRET) dạng hex. JSON gồm:
 *   { act: "up",  nick, sid, exp }   tải lên cho buổi sid (YYYY-MM-DD)
 *   { act: "del", path, exp }        xoá 1 tệp (Apps Script quyết ai được xoá)
 * exp = thời điểm hết hạn (mili giây). Bí mật chỉ nằm ở biến môi trường của máy chủ và ở Apps Script, không nằm trong mã.
 */
'use strict';
const express = require('express'), multer = require('multer'), sharp = require('sharp');
const crypto = require('crypto'), fs = require('fs'), fsp = fs.promises, path = require('path'), os = require('os');
const { execFile } = require('child_process');

const env = process.env;
const CFG = {
  port: +env.PORT || 8787,
  secret: env.PICK_SECRET || '',
  mediaDir: path.resolve(env.MEDIA_DIR || '/srv/pickmedia/media'),
  publicBase: (env.PUBLIC_BASE || 'https://media.pick.mia.vn').replace(/\/$/, ''),
  origins: (env.ALLOW_ORIGINS || 'https://pick.mia.vn').split(',').map((s) => s.trim()).filter(Boolean),
  maxImageMb: +env.MAX_IMAGE_MB || 15,
  maxVideoMb: +env.MAX_VIDEO_MB || 200,
  maxVideoSec: +env.MAX_VIDEO_SEC || 60,     // dài hơn thì từ chối
  perHour: +env.MAX_UPLOADS_PER_HOUR || 30   // mỗi người, mỗi giờ
};
if (CFG.secret.length < 32) { console.error('Thiếu PICK_SECRET (tối thiểu 32 ký tự). Dừng.'); process.exit(1); }

const IMG = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/heic': 1, 'image/heif': 1 };
const VID = { 'video/mp4': 1, 'video/quicktime': 1, 'video/webm': 1, 'video/3gpp': 1 };

/* ---------- vé ---------- */
function readTicket(t, act) {
  const [b64, sig] = String(t || '').split('.');
  if (!b64 || !sig) throw fail(401, 'Thiếu vé tải lên');
  const json = Buffer.from(b64, 'base64url').toString('utf8');
  const good = crypto.createHmac('sha256', CFG.secret).update(json).digest('hex');
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(good, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw fail(401, 'Vé không hợp lệ');
  let p; try { p = JSON.parse(json); } catch (e) { throw fail(401, 'Vé không hợp lệ'); }
  if (p.act !== act) throw fail(401, 'Vé không dùng cho việc này');
  if (!(p.exp > Date.now())) throw fail(401, 'Vé đã hết hạn, tải lại trang rồi thử lại');
  return p;
}
function fail(status, message) { const e = new Error(message); e.status = status; return e; }

/* ---------- giới hạn số lần tải mỗi người ---------- */
const hits = new Map();
function rateOk(nick) {
  const now = Date.now(), list = (hits.get(nick) || []).filter((t) => now - t < 3600e3);
  if (list.length >= CFG.perHour) return false;
  list.push(now); hits.set(nick, list); return true;
}

/* ---------- xử lý tệp ---------- */
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { maxBuffer: 8 << 20 }, (e, out, err) => (e ? rej(new Error((err || e.message).slice(-400))) : res(out))));
const newName = () => crypto.randomBytes(12).toString('hex');   // tên ngẫu nhiên, không đoán được
const urlOf = (rel) => CFG.publicBase + '/media/' + rel;

async function saveImage(tmp, dir, rel) {
  const id = newName(), img = sharp(tmp, { failOn: 'none' }).rotate();   // rotate(): xoay đúng chiều theo máy ảnh, bỏ luôn dữ liệu vị trí
  let meta; try { meta = await img.metadata(); } catch (e) { throw fail(400, 'Tệp này không phải ảnh đọc được'); }   // không tin loại tệp trình duyệt khai: phải giải mã được mới nhận
  await img.clone().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(dir, id + '.jpg'));
  await img.clone().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 74, mozjpeg: true }).toFile(path.join(dir, id + '_t.jpg'));
  return { kind: 'image', path: `${rel}/${id}.jpg`, url: urlOf(`${rel}/${id}.jpg`), thumb: urlOf(`${rel}/${id}_t.jpg`), w: meta.width || 0, h: meta.height || 0 };
}

let videoQueue = Promise.resolve();   // nén lần lượt từng video để không nghẽn CPU
function saveVideo(tmp, dir, rel) {
  const job = videoQueue.then(async () => {
    /* không tin loại tệp trình duyệt khai: phải có luồng hình đọc được mới nhận */
    let probe; try { probe = JSON.parse(await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', tmp])); } catch (e) { throw fail(400, 'Tệp này không phải video đọc được'); }
    const dur = Math.round(+(probe.format || {}).duration || 0);
    if (!dur || !(probe.streams || []).length) throw fail(400, 'Tệp này không phải video đọc được');
    if (dur > CFG.maxVideoSec) throw fail(400, `Video dài ${dur} giây, tối đa ${CFG.maxVideoSec} giây`);
    const id = newName(), mp4 = path.join(dir, id + '.mp4'), jpg = path.join(dir, id + '_t.jpg');
    await run('ffmpeg', ['-y', '-v', 'error', '-i', tmp, '-map_metadata', '-1', '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', mp4]);
    await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(Math.min(1, dur / 2)), '-i', mp4, '-frames:v', '1', '-vf', "scale='min(640,iw)':-2", jpg]);
    return { kind: 'video', path: `${rel}/${id}.mp4`, url: urlOf(`${rel}/${id}.mp4`), thumb: urlOf(`${rel}/${id}_t.jpg`), dur };
  });
  videoQueue = job.catch(() => {});
  return job;
}

/* ---------- máy chủ ---------- */
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  const o = req.headers.origin;
  if (o && CFG.origins.includes(o)) { res.set('Access-Control-Allow-Origin', o); res.set('Vary', 'Origin'); res.set('Access-Control-Allow-Headers', 'Content-Type'); res.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
const upload = multer({ dest: path.join(os.tmpdir(), 'pickmedia'), limits: { fileSize: CFG.maxVideoMb << 20, files: 1 } });

app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/upload', upload.single('file'), async (req, res, next) => {
  const tmp = req.file && req.file.path;
  try {
    const t = readTicket(req.body.ticket, 'up');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.sid || '')) throw fail(400, 'Vé thiếu buổi chơi');
    if (!req.file) throw fail(400, 'Chưa chọn tệp');
    const isImg = IMG[req.file.mimetype], isVid = VID[req.file.mimetype];
    if (!isImg && !isVid) throw fail(400, 'Chỉ nhận ảnh (JPG, PNG, WebP, HEIC) hoặc video (MP4, MOV, WebM)');
    if (isImg && req.file.size > CFG.maxImageMb << 20) throw fail(400, `Ảnh tối đa ${CFG.maxImageMb} MB`);
    if (!rateOk(String(t.nick || '?'))) throw fail(429, 'Bạn đăng nhiều quá, chờ một lúc rồi thử lại');
    const dir = path.join(CFG.mediaDir, t.sid); await fsp.mkdir(dir, { recursive: true });
    const out = isImg ? await saveImage(tmp, dir, t.sid) : await saveVideo(tmp, dir, t.sid);
    console.log(new Date().toISOString(), 'up', t.sid, out.kind, out.path, 'bởi', t.nick);
    res.json({ ok: true, by: t.nick, sid: t.sid, ...out });
  } catch (e) { next(e); } finally { if (tmp) fsp.unlink(tmp).catch(() => {}); }
});

app.post('/delete', express.json({ limit: '4kb' }), async (req, res, next) => {
  try {
    const t = readTicket(req.body.ticket, 'del'), m = /^(\d{4}-\d{2}-\d{2})\/([0-9a-f]{24})\.(jpg|mp4)$/.exec(t.path || '');
    if (!m) throw fail(400, 'Đường dẫn không hợp lệ');
    const dir = path.join(CFG.mediaDir, m[1]);
    await Promise.all([`${m[2]}.${m[3]}`, `${m[2]}_t.jpg`].map((f) => fsp.unlink(path.join(dir, f)).catch(() => {})));
    console.log(new Date().toISOString(), 'del', t.path);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
  const tooBig = err.code === 'LIMIT_FILE_SIZE';
  const status = tooBig ? 413 : err.status || 500;
  if (status >= 500) console.error(new Date().toISOString(), 'lỗi', err.message);
  res.status(status).json({ ok: false, error: tooBig ? `Tệp tối đa ${CFG.maxVideoMb} MB` : status >= 500 ? 'Máy chủ chưa xử lý được tệp này' : err.message });
});

if (require.main === module) app.listen(CFG.port, '127.0.0.1', () => console.log('pickmedia chạy ở cổng', CFG.port, '· thư mục', CFG.mediaDir));
module.exports = { app, CFG };
