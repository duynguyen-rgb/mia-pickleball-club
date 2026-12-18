/* Bài thử máy chủ: quyền admin, khoá mã, lưu trận song song, chốt buổi, giai đoạn. Chạy: node tests/server/01-quyen-va-luu-tran.test.js */
const { post, ctx, sheets, cache, props, mkSheet, ok } = require('./harness')();
// đăng nhập 2 người
sheets.members.rows.push(['M003','Tèo','','A','','',true,'','Nam'],['M004','Bơ','','C','','',true,'','Nữ'],['M005','Sò','','E','','',true,'','Nam']);
const t1=post({action:'set_pin',nickname:'Tôm',pin:'1234'}); const t2=post({action:'set_pin',nickname:'Kem',pin:'1234'});
// khoá mã quản trị sau 5 lần sai
let last; for(let k=0;k<6;k++) last=post({action:'claim_admin',token:t1.token,admin_pin:'0000'});
ok(/quá 5 lần/.test(last.error),'khoá mã quản trị sau 5 lần sai: '+last.error);
const ok6=post({action:'claim_admin',token:t1.token,admin_pin:'9999'}); ok(!ok6.ok,'đang khoá thì mã đúng cũng bị chặn');
delete cache['fail_adminpin'];
ok(post({action:'claim_admin',token:t1.token,admin_pin:'9999'}).ok && post({action:'claim_admin',token:t2.token,admin_pin:'9999'}).ok,'mở khoá rồi nhận admin được');
// 2 admin lưu song song (merge)
const sid='2026-12-18';
const r1=post({action:'save_matches',merge:true,remove:[],token:t1.token,session:{session_id:sid,phase:'trial'},matches:[{match_id:'X1',a1:'Tôm',a2:'Kem',b1:'Tèo',b2:'Bơ',score_a:11,score_b:5}]});
const r2=post({action:'save_matches',merge:true,remove:[],token:t2.token,session:{session_id:sid,phase:'trial'},matches:[{match_id:'X2',a1:'Tôm',a2:'Tèo',b1:'Kem',b2:'Sò',score_a:9,score_b:11}]});
let ids=sheets.matches.rows.slice(1).filter(r=>r[1]===sid).map(r=>r[0]);
ok(r1.ok&&r2.ok&&ids.includes('X1')&&ids.includes('X2'),'2 admin lưu cùng buổi không ghi đè: '+ids.join(','));
post({action:'save_matches',merge:true,remove:['X1'],token:t1.token,session:{session_id:sid,phase:'trial'},matches:[]});
ids=sheets.matches.rows.slice(1).filter(r=>r[1]===sid).map(r=>r[0]);
ok(!ids.includes('X1')&&ids.includes('X2'),'xoá đúng 1 trận: '+ids.join(','));
ok(sheets.matches.rows.slice(1).some(r=>r[0]==='m1'),'trận buổi khác giữ nguyên');
// giai đoạn
ok(ctx.phaseFor_('2027-02-10')==='trial','chưa hoàn thành ghi thử thì 2027-02-10 vẫn là ghi thử');
sheets.config.rows.push(['trial_closed_at','2027-01-20 20:00']);
ok(ctx.phaseFor_('2027-01-20')==='trial' && ctx.phaseFor_('2027-01-21')==='official','xong ghi thử 20/01 thì từ 21/01 là chơi thật');
sheets.config.rows[sheets.config.rows.length-1][1]='2026-12-29 20:00';
ok(ctx.phaseFor_('2027-01-03')==='trial' && ctx.phaseFor_('2027-01-04')==='official','xong sớm 29/12 thì vẫn chờ tới 04/01');
// tier E
ok(post({action:'upsert_member',token:t1.token,nickname:'Mới',tier:'E',gender:'Nam'}).ok,'thêm thành viên bậc E');
sheets.ratings=mkSheet([['session_id','nickname']]);
ok(post({action:'going',token:t1.token,session_id:'2026-12-18',nickname:'Bơ',going:true}).ok && sheets.attendance.rows.some(r=>r[1]==='Bơ'&&r[2]==='going'),'admin đăng ký hộ người khác');
const t5=post({action:'set_pin',nickname:'Sò',pin:'1234'});
ok(/chính mình/.test(post({action:'going',token:t5.token,session_id:'2026-12-18',nickname:'Bơ',going:false}).error||''),'người thường không đăng ký hộ được');
const img='data:image/jpeg;base64,AAAA';
ok(post({action:'set_photo',token:t1.token,nickname:'Bơ',data:img}).ok && sheets.photos.rows.some(r=>r[0]==='Bơ'),'admin đổi ảnh hộ');
ok(!post({action:'set_photo',token:t5.token,nickname:'Bơ',data:img}).ok,'người thường không đổi ảnh người khác');
sheets.pool.rows.push(['p9','Mới','Tôm','Kem','Bơ']);
post({action:'going',token:t1.token,session_id:'2026-12-18',nickname:'Mới',going:true});
const d1=post({action:'delete_member',token:t1.token,nickname:'Mới'});
ok(d1.ok && !sheets.members.rows.some(r=>r[1]==='Mới') && !sheets.pool.rows.some(r=>r.includes('Mới')) && !sheets.attendance.rows.some(r=>r[1]==='Mới'),'xoá thành viên thêm nhầm, dọn luôn lịch ghép và điểm danh');
ok(/cho nghỉ/.test(post({action:'delete_member',token:t1.token,nickname:'Tôm'}).error||''),'người đã có trận thì không xoá được');
ok(!post({action:'delete_member',token:t5.token,nickname:'Bơ'}).ok,'người thường không xoá được thành viên');
console.log(JSON.stringify(d1), sheets.members.rows.filter(r=>r[1]==='Mới').length, sheets.pool.rows.map(r=>r.join('/')), sheets.attendance.rows.map(r=>r.slice(0,3).join('/')));
