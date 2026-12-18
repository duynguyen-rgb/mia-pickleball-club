/* Bài thử máy chủ: bộ nhớ đệm dữ liệu lớn chia mảnh, đệm danh sách đang chơi. Chạy: node tests/server/04-bo-nho-dem.test.js */
const { post, ctx, sheets, cache, props, mkSheet, ok } = require('./harness')();
sheets.ratings=mkSheet([['session_id','nickname','phase','rating_before','rating_after','delta','games_total','wins_total','partners_total','season','season_rating','computed_at']]);
const tA=post({action:'set_pin',nickname:'Tôm',pin:'1234'}); post({action:'claim_admin',token:tA.token,admin_pin:'9999'});
const get=(tok)=>JSON.parse(ctx.doGet({parameter:{action:'all',token:tok}}).t);
// dữ liệu lớn giả: 1.200 trận có tên tiếng Việt dài (~340KB JSON)
sheets.matches.rows=[sheets.matches.rows[0]];
for(let i=0;i<1200;i++) sheets.matches.rows.push(['m'+i,'2027-01-'+String(1+i%28).padStart(2,'0'),1,1,'Tôm','Kem','Trần Thị Mộng Mơ','Lê Hoàng Hữu Hạnh',11,7,'played','Tôm','2027-01-08T19:42:10','OK','A']);
for(const k of Object.keys(cache)) if(/^all/.test(k)) delete cache[k];
const a1=get(tA.token), size=JSON.stringify(a1).length;
const chunks=+(cache['all_n']||0);
ok(a1.ok && a1.matches.length===1200,'đọc đủ 1.200 trận, dữ liệu '+Math.round(size/1024)+'K ký tự');
ok(chunks>=2 && Object.keys(cache).filter(k=>/^all_\d+$/.test(k)).every(k=>cache[k].length<=30000),'dữ liệu lớn vẫn được lưu đệm, chia '+chunks+' mảnh ≤30.000 ký tự');
let reads=0; const orig=sheets.matches.getRange.bind(sheets.matches); sheets.matches.getRange=(...x)=>{reads++;return orig(...x)};
const a2=get(tA.token);
ok(reads===0 && JSON.stringify(a2)===JSON.stringify(a1),'lần đọc sau lấy từ đệm, không đọc lại Sheet, dữ liệu y hệt');
delete cache['all_1'];
const a3=get(tA.token);
ok(reads>0 && a3.matches.length===1200,'thiếu 1 mảnh đệm thì tự đọc lại Sheet, không trả dữ liệu hỏng');
post({action:'going',token:tA.token,session_id:'2027-01-09',nickname:'Tôm',going:true});
ok(!cache['all_n'] && !cache['act'],'mọi thao tác ghi đều xoá đệm');
// đệm danh sách đang chơi khi kiểm đăng nhập
get(tA.token); let mreads=0; const om=sheets.members.getRange.bind(sheets.members); sheets.members.getRange=(...x)=>{mreads++;return om(...x)};
for(const k of Object.keys(cache)) if(/^all/.test(k)) delete cache[k];
get(tA.token); const before=mreads; get(tA.token); get(tA.token);
ok(mreads===before,'kiểm đăng nhập dùng đệm, không đọc tab members mỗi lần');
post({action:'upsert_member',token:tA.token,nickname:'Tôm',tier:'B',active:false,only_update:true});
ok(/nghỉ CLB/.test(get(tA.token).error||''),'cho nghỉ: đệm bị xoá ngay, phiên cũ bị chặn liền');
