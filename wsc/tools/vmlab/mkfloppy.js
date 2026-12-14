// FAT12 1.44MB 플로피 이미지 만들기 (외부 도구 없이) — Windows OOBE용 unattend.xml 전달
//   node tools/vmlab/mkfloppy.js <out.flp> <file1> [file2 ...]   (파일명은 8.3 대문자로 저장)
const fs = require('fs'), path = require('path');
const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) { console.error('usage: mkfloppy.js out.flp file...'); process.exit(1); }
const SEC = 512, TOTAL = 2880, FATSZ = 9, ROOTENT = 224, ROOTSEC = ROOTENT * 32 / SEC, DATA = 1 + 2 * FATSZ + ROOTSEC;
const img = Buffer.alloc(SEC * TOTAL);
// 부트 섹터(BPB)
img[0] = 0xEB; img[1] = 0x3C; img[2] = 0x90; img.write('MSWIN4.1', 3, 'ascii');
img.writeUInt16LE(SEC, 11); img[13] = 1; img.writeUInt16LE(1, 14); img[16] = 2; img.writeUInt16LE(ROOTENT, 17);
img.writeUInt16LE(TOTAL, 19); img[21] = 0xF0; img.writeUInt16LE(FATSZ, 22); img.writeUInt16LE(18, 24); img.writeUInt16LE(2, 26);
img[36] = 0; img[38] = 0x29; img.writeUInt32LE(0x20271208, 39); img.write('WSCUNATTEND', 43, 'ascii'); img.write('FAT12   ', 54, 'ascii');
img[510] = 0x55; img[511] = 0xAA;
const fat = new Array(TOTAL - DATA + 2).fill(0); fat[0] = 0xFF0; fat[1] = 0xFFF;
let cl = 2, ent = 0;
const rootOff = (1 + 2 * FATSZ) * SEC;
for (const f of files) {
  const data = fs.readFileSync(f);
  const p = path.parse(path.basename(f));
  const name = (p.name.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 8)).padEnd(8) + (p.ext.slice(1).toUpperCase().slice(0, 3)).padEnd(3);
  const n = Math.max(1, Math.ceil(data.length / SEC)), first = data.length ? cl : 0;
  for (let i = 0; i < n && data.length; i++) { fat[cl] = i === n - 1 ? 0xFFF : cl + 1; data.copy(img, (DATA + cl - 2) * SEC, i * SEC, Math.min(data.length, (i + 1) * SEC)); cl++; }
  // 8.3을 넘는 이름(예: Autounattend.xml)은 VFAT 긴 파일명 엔트리를 앞에 둔다
  const long = path.basename(f), short83 = /^[A-Z0-9_-]{1,8}(\.[A-Z0-9]{0,3})?$/.test(long);
  let sname = name;
  if (!short83) {
    sname = (p.name.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 6) + '~1').padEnd(8) + (p.ext.slice(1).toUpperCase().slice(0, 3)).padEnd(3);
    let sum = 0; for (let i = 0; i < 11; i++) sum = (((sum & 1) << 7) + (sum >> 1) + sname.charCodeAt(i)) & 0xFF;
    const u = [...long].map(c => c.charCodeAt(0)); u.push(0); while (u.length % 13) u.push(0xFFFF);
    const cnt = u.length / 13, pos = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];
    for (let k = cnt; k >= 1; k--) {
      const e = rootOff + ent++ * 32;
      img[e] = k | (k === cnt ? 0x40 : 0); img[e + 11] = 0x0F; img[e + 13] = sum;
      for (let j = 0; j < 13; j++) img.writeUInt16LE(u[(k - 1) * 13 + j], e + pos[j]);
    }
  }
  const e = rootOff + ent++ * 32;
  img.write(sname, e, 'ascii'); img[e + 11] = 0x20; img.writeUInt16LE(0x0000, e + 22); img.writeUInt16LE(0x5988, e + 24); // 2024-12-08
  img.writeUInt16LE(first, e + 26); img.writeUInt32LE(data.length, e + 28);
}
for (let k = 0; k < 2; k++) {
  const off = (1 + k * FATSZ) * SEC;
  for (let i = 0; i < fat.length; i += 2) {
    const a = fat[i] || 0, b = fat[i + 1] || 0, o = off + (i / 2) * 3;
    if (o + 2 >= off + FATSZ * SEC) break;
    img[o] = a & 0xFF; img[o + 1] = ((a >> 8) & 0x0F) | ((b & 0x0F) << 4); img[o + 2] = (b >> 4) & 0xFF;
  }
}
fs.writeFileSync(out, img);
console.log(`floppy ${out}: ${files.length} file(s)`);
