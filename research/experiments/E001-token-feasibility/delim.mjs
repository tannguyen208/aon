import { getEncoding } from "js-tiktoken";
const e = getEncoding("o200k_base"), c = getEncoding("cl100k_base");
let seed = 0xA0A0; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hex = (n) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join("");
const uuid = () => { const s = hex(32); return `${s.slice(0,8)}-${s.slice(8,12)}-4${s.slice(13,16)}-a${s.slice(17,20)}-${s.slice(20)}`; };
const D = ["Engineering","QualityAssurance","Management","Sales","Support"];
const rows = Array.from({length:1000},(_,i)=>[uuid(),`user${i+1}`,D[Math.floor(rnd()*5)],Math.floor(rnd()*100)]);
const noId = rows.map(r=>r.slice(1));
const variants = (rs) => ({
  "indent2 + |": rs.map(r=>"  "+r.join("|")).join("\n"),
  "indent2 + ,": rs.map(r=>"  "+r.join(",")).join("\n"),
  "indent0 + |": rs.map(r=>r.join("|")).join("\n"),
  "indent0 + ,": rs.map(r=>r.join(",")).join("\n"),
  "indent0 + tab": rs.map(r=>r.join("\t")).join("\n"),
  "indent0 + ' | '": rs.map(r=>r.join(" | ")).join("\n"),
  "indent0 + ', '": rs.map(r=>r.join(", ")).join("\n"),
});
for (const [label, rs] of [["with uuid", rows], ["no uuid", noId]]) {
  console.log(label);
  for (const [k,v] of Object.entries(variants(rs))) console.log("  ", k.padEnd(18), e.encode(v).length, c.encode(v).length);
}
