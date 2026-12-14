#!/usr/bin/env node
// docx → PDF (무료: JSZip + Edge 헤드리스. 브라우저 DOMParser로 WordprocessingML을 HTML로 바꿔 인쇄)
// 사용법: node tools/docx2pdf.js <목록.tsv>   (각 줄: 원본.docx<TAB>출력.pdf, .docx 줄만 처리)
// 한컴 HWP COM은 docx를 못 열고(Open=False), 한워드 COM은 PDF 저장 미구현이라 이 방식을 쓴다. PowerShell에서 실행.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const JSZip = require('jszip');

const browser = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe']
  .find(p => fs.existsSync(p));

const CLIENT = String.raw`
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A='http://schemas.openxmlformats.org/drawingml/2006/main';
const WP='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const doc=new DOMParser().parseFromString(DOCX.xml,'application/xml');
const kids=(n,ln)=>[...n.childNodes].filter(c=>c.nodeType===1&&c.namespaceURI===W&&(!ln||c.localName===ln));
const one=(n,ln)=>n?kids(n,ln)[0]:null;
const wv=(n,a='val')=>n?n.getAttributeNS(W,a):null;
const isRedHex=h=>{const m=/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h||'');return !!m&&parseInt(m[1],16)>=0xb0&&parseInt(m[2],16)<=0x70&&parseInt(m[3],16)<=0x70;};
const runRed=r=>{const pr=one(r,'rPr');return !!(pr&&isRedHex(wv(one(pr,'color'))));};
const tOf=(n,red)=>[...n.getElementsByTagNameNS(W,'r')].filter(r=>red===undefined||runRed(r)===red).map(r=>[...r.getElementsByTagNameNS(W,'t')].map(t=>t.textContent).join('')).join('').trim();
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function run(r){
  const pr=one(r,'rPr');let st='';
  if(pr){ if(one(pr,'b')&&wv(one(pr,'b'))!=='0'&&wv(one(pr,'b'))!=='false')st+='font-weight:bold;';
    if(one(pr,'i'))st+='font-style:italic;'; if(one(pr,'u')&&wv(one(pr,'u'))!=='none')st+='text-decoration:underline;';
    const c=wv(one(pr,'color'));if(c&&c!=='auto')st+='color:#'+c+';';
    const sz=wv(one(pr,'sz'));if(sz)st+='font-size:'+(sz/2)+'pt;';
    const hl=wv(one(pr,'highlight'));if(hl&&hl!=='none')st+='background:'+hl+';';
    const sh=one(pr,'shd');if(sh&&wv(sh,'fill')&&wv(sh,'fill')!=='auto')st+='background:#'+wv(sh,'fill')+';'; }
  let h='';const skip=DOCX.strip&&runRed(r);
  for(const c of r.childNodes){ if(c.nodeType!==1)continue;
    if(c.namespaceURI===W){ if(c.localName==='t'){if(!skip)h+=esc(c.textContent);} else if(c.localName==='tab')h+='&emsp;';
      else if(c.localName==='br')h+=wv(c,'type')==='page'?'<div class="pb"></div>':'<br>';
      else if(c.localName==='drawing'||c.localName==='pict'||c.localName==='object')h+=img(c);
      else if(c.localName==='sym')h+='&#x'+(wv(c,'char')||'25A1')+';'; }
    else if(c.localName==='AlternateContent'){ const ch=c.getElementsByTagNameNS(W,'drawing')[0]; if(ch)h+=img(ch); } }
  return st&&h?'<span style="'+st+'">'+h+'</span>':h;
}
function img(d){
  const b=d.getElementsByTagNameNS(A,'blip')[0]; let id=b&&b.getAttributeNS(R,'embed');
  if(!id){const im=d.getElementsByTagName('v:imagedata')[0]; id=im&&im.getAttribute('r:id');}
  const src=id&&DOCX.media[id]; if(!src)return '';
  const ext=d.getElementsByTagNameNS(WP,'extent')[0]; let w='';
  if(ext){const px=Math.round(ext.getAttribute('cx')/9525); w=' style="width:'+Math.min(px,680)+'px"';}
  else{const sh=d.getElementsByTagName('v:shape')[0],pt=sh&&/(?:^|;)width:([\d.]+)pt/.exec(sh.getAttribute('style')||''); if(pt)w=' style="width:'+Math.min(Math.round(pt[1]*4/3),680)+'px"';}
  return '<img src="'+src+'"'+w+'>';
}
function inline(p){ let h='';
  for(const c of kids(p)){ if(c.localName==='r')h+=run(c);
    else if(['hyperlink','ins','smartTag','fldSimple','customXml'].includes(c.localName))h+=inline(c);
    else if(c.localName==='sdt'){const sc=one(c,'sdtContent');if(sc)h+=inline(sc);} }
  return h; }
function para(p){
  const pr=one(p,'pPr');let st='',cls='',pre='';
  if(pr){ const jc=wv(one(pr,'jc'));if(jc)st+='text-align:'+({both:'justify',center:'center',right:'right',end:'right'}[jc]||'left')+';';
    const ps=wv(one(pr,'pStyle'))||''; if(/heading|제목|^[1-9]$/i.test(ps))cls='h';
    const ind=one(pr,'ind'); if(ind){const l=wv(ind,'left')||wv(ind,'start');if(l)st+='margin-left:'+Math.round(l/20)+'pt;';}
    if(one(pr,'numPr'))pre='• ';
    const sh=one(pr,'shd');if(sh&&wv(sh,'fill')&&wv(sh,'fill')!=='auto')st+='background:#'+wv(sh,'fill')+';';
    if(one(pr,'pageBreakBefore'))pre='<div class="pb"></div>'+pre; }
  const h=inline(p);
  if(DOCX.strip&&tOf(p)&&!tOf(p,false)&&!/<img/.test(h))return '';
  return '<p'+(cls?' class="'+cls+'"':'')+(st?' style="'+st+'"':'')+'>'+pre+(h||'&nbsp;')+'</p>';
}
function table(t){
  const rows=kids(t,'tr').map(tr=>{let col=0;return kids(tr,'tc').map(tc=>{const pr=one(tc,'tcPr');const span=+(wv(one(pr,'gridSpan'))||1);
    const vm=one(pr,'vMerge');const v=vm?(wv(vm)==='restart'?'r':'c'):null;const sh=one(pr,'shd');
    const cell={tc,span,v,col,bg:sh&&wv(sh,'fill')&&wv(sh,'fill')!=='auto'?wv(sh,'fill'):null};col+=span;return cell;});});
  if(DOCX.strip){const own=tr=>kids(tr,'tc').filter(tc=>!one(one(tc,'tcPr'),'vMerge')); // 세로 병합 셀(그룹 이름)은 판단에서 뺀다
    const keep=kids(t,'tr').map(tr=>{const l=own(tr).map(tc=>tOf(tc,false)).join('');return !(own(tr).some(tc=>tOf(tc,true))&&(!l||/^\d{1,3}\.?$/.test(l)));});
    rows.forEach((cells,ri)=>{if(keep[ri])return;for(const c of cells){if(c.v!=='r')continue;for(let k=ri+1;k<rows.length;k++){const n=rows[k].find(x=>x.col===c.col);if(!n||n.v!=='c')break;if(keep[k]){n.v='r';n.tc=c.tc;break;}}}});
    for(let ri=rows.length-1;ri>=0;ri--)if(!keep[ri])rows.splice(ri,1);}
  let h='<table>';
  rows.forEach((cells,ri)=>{h+='<tr>';for(const c of cells){ if(c.v==='c')continue; let rs=1;
    if(c.v==='r'){for(let k=ri+1;k<rows.length;k++){const n=rows[k].find(x=>x.col===c.col);if(n&&n.v==='c')rs++;else break;}}
    h+='<td'+(c.span>1?' colspan="'+c.span+'"':'')+(rs>1?' rowspan="'+rs+'"':'')+(c.bg?' style="background:#'+c.bg+'"':'')+'>'+block(c.tc)+'</td>';}
    h+='</tr>';});
  return h+'</table>';
}
function block(n){ let h='';
  for(const c of kids(n)){ if(c.localName==='p')h+=para(c); else if(c.localName==='tbl')h+=table(c);
    else if(c.localName==='sdt'){const sc=one(c,'sdtContent');if(sc)h+=block(sc);} }
  return h; }
document.getElementById('doc').innerHTML=block(doc.getElementsByTagNameNS(W,'body')[0]);
`;

// EMF·WMF(Visio 개체 미리보기)는 브라우저가 못 그려서 Windows 내장 GDI+로 PNG로 바꾼다
function metaToPng(buf, ext) {
  const a = path.join(os.tmpdir(), `wsc_meta_${process.pid}_${Date.now()}.${ext}`), b = a + '.png';
  fs.writeFileSync(a, buf);
  const q = p => `'${p.replace(/'/g, "''")}'`;
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing; $m=[Drawing.Image]::FromFile(${q(a)}); $w=2000; $h=[int]($w*$m.Height/$m.Width); $p=New-Object Drawing.Bitmap $w,$h; $g=[Drawing.Graphics]::FromImage($p); $g.Clear([Drawing.Color]::White); $g.InterpolationMode='HighQualityBicubic'; $g.SmoothingMode='AntiAlias'; $g.DrawImage($m,0,0,$w,$h); $p.Save(${q(b)}); $g.Dispose(); $p.Dispose(); $m.Dispose()`], { stdio: 'pipe', timeout: 60000 });
    return fs.readFileSync(b);
  } finally { for (const p of [a, b]) fs.rmSync(p, { force: true }); }
}

async function convert(src, dst, strip) {
  const zip = await JSZip.loadAsync(fs.readFileSync(src));
  const xml = await zip.file('word/document.xml').async('string');
  const relsF = zip.file('word/_rels/document.xml.rels');
  const media = {};
  if (relsF) {
    const rels = await relsF.async('string');
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = (m[0].match(/Id="([^"]+)"/) || [])[1], tg = (m[0].match(/Target="([^"]+)"/) || [])[1];
      if (!id || !tg || !/image/i.test(m[0]) || /TargetMode="External"/.test(m[0])) continue;
      const f = zip.file('word/' + tg.replace(/^\.?\//, '').replace(/^\/word\//, ''));
      if (!f) continue;
      const ext = path.extname(tg).slice(1).toLowerCase();
      if (ext === 'emf' || ext === 'wmf') { media[id] = 'data:image/png;base64,' + metaToPng(await f.async('nodebuffer'), ext).toString('base64'); continue; }
      const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' }[ext] || 'application/octet-stream';
      media[id] = `data:${mime};base64,` + (await f.async('base64'));
    }
  }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:15mm 15mm}
body{font-family:'Malgun Gothic','맑은 고딕',sans-serif;font-size:10pt;line-height:1.45;color:#000}
p{margin:0 0 2pt 0} p.h{font-weight:bold;font-size:12pt;margin-top:8pt}
table{border-collapse:collapse;width:100%;margin:4pt 0;page-break-inside:auto} tr{page-break-inside:avoid}
td{border:1px solid #000;padding:2pt 4pt;vertical-align:middle} td p{margin:0}
img{max-width:100%} .pb{page-break-after:always}
</style></head><body><div id="doc"></div>
<script>const DOCX=${JSON.stringify({ xml, media, strip: !!strip }).replace(/<\/script/gi, '<\\/script')};</script>
<script>${CLIENT}</script></body></html>`;
  const tmp = path.join(os.tmpdir(), `wsc_docx_${process.pid}_${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  execFileSync(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${path.join(os.tmpdir(), 'wsc_render_profile')}`, '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=10000', `--print-to-pdf=${dst}`, 'file:///' + tmp.replace(/\\/g, '/')], { stdio: 'pipe', timeout: 180000 });
  if (process.env.WSC_KEEP_HTML) fs.copyFileSync(tmp, dst.replace(/\.pdf$/i, '.html'));
  fs.unlinkSync(tmp);
  if (!fs.existsSync(dst)) throw new Error('PDF 생성 실패');
}

(async () => {
  const list = process.argv[2];
  if (!list) { console.error('usage: docx2pdf.js <list.tsv>'); process.exit(1); }
  for (const line of fs.readFileSync(list, 'utf8').replace(/^\ufeff/, '').split(/\r?\n/)) {
    const [src, dst, opt] = line.split('\t'); // opt: recolor면 적색을 지우지 않음(--strip-red일 때)
    if (!src || !/\.docx$/i.test(src)) continue;
    try { await convert(src, dst, process.argv.includes('--strip-red') && opt !== 'recolor'); console.log('OK:', dst); } catch (e) { console.log('ERR:', src, e.message); }
  }
})();
