// Confere se os procedimentos (CIFP) de um conjunto de navdata acham seus fixos e navaids.
// Uso: node verificar-navdata.cjs <pasta com earth_fix.dat, earth_nav.dat e CIFP\>
const fs = require("node:fs");
const path = require("node:path");
const pasta = process.argv[2];
const EUA = new Set(["K", "K1", "K2", "K3", "K4", "K5", "K6", "K7", "P", "PA", "PH", "PG", "TJ", "TI"]);

const linhas = (a) => fs.readFileSync(a, "latin1").split(/\r?\n/).slice(3).filter((l) => l.trim() && l.trim() !== "99");
const fixos = new Set();
for (const l of linhas(path.join(pasta, "earth_fix.dat"))) { const c = l.trim().split(/\s+/); fixos.add(`${c[2]}|${c[3]}|${c[4]}`); }
const nav = new Set();
for (const l of linhas(path.join(pasta, "earth_nav.dat"))) { const c = l.trim().split(/\s+/); nav.add(`${c[0]}|${c[7]}|${c[8]}|${c[9]}`); }

const temNav = (tipos, id, area, reg) => tipos.some((t) => nav.has(`${t}|${id}|${area}|${reg}`));
function resolve(apt, id, reg, sec, sub) {
  if (sec === "P" && sub === "C") return fixos.has(`${id}|${apt}|${reg}`) || fixos.has(`${id}|ENRT|${reg}`);
  if (sec === "E" && sub === "A") return fixos.has(`${id}|ENRT|${reg}`);
  if (sec === "D" && sub === " ") return temNav(["3", "12", "13"], id, "ENRT", reg) || temNav(["3", "12", "13"], id, apt, reg);
  if (sec === "D" && sub === "B") return temNav(["2"], id, "ENRT", reg) || temNav(["2"], id, apt, reg);
  if (sec === "P" && sub === "N") return temNav(["2"], id, apt, reg) || temNav(["2"], id, "ENRT", reg);
  if (sec === "P" && sub === "I") return temNav(["4", "5"], id, apt, reg);
  return null; // pista ou outro tipo: não conferido aqui
}

const conta = { eua: { refs: 0, falhas: 0, apts: 0, aptsComFalha: 0 }, outros: { refs: 0, falhas: 0, apts: 0, aptsComFalha: 0 } };
const exemplos = [];
for (const arq of fs.readdirSync(path.join(pasta, "CIFP"))) {
  const apt = arq.replace(/\.dat$/i, "");
  let grupo = null, falhouAqui = false;
  for (const l of fs.readFileSync(path.join(pasta, "CIFP", arq), "latin1").split(/\r?\n/)) {
    const m = l.match(/^(SID|STAR|APPCH):(.*)$/); if (!m) continue;
    const f = m[2].split(",");
    const id = f[4].trim(); if (!id) continue;
    const reg = f[5].trim(), sec = f[6], sub = f[7];
    if (!grupo) grupo = EUA.has(reg) ? "eua" : "outros";
    const r = resolve(apt, id, reg, sec, sub); if (r === null) continue;
    conta[grupo].refs++;
    if (!r) { conta[grupo].falhas++; falhouAqui = true; if (exemplos.length < 8 && grupo === "eua") exemplos.push(`${apt} ${m[1]} ${f[2]}: ${id} ${reg} ${sec}${sub}`); }
  }
  if (grupo) { conta[grupo].apts++; if (falhouAqui) conta[grupo].aptsComFalha++; }
}
for (const [g, c] of Object.entries(conta)) console.log(`${g}: ${c.apts} aeroportos, ${c.refs} referências, ${c.falhas} sem fixo (${(100 * c.falhas / Math.max(1, c.refs)).toFixed(2)}%), aeroportos com alguma falha ${c.aptsComFalha}`);
if (exemplos.length) console.log("exemplos EUA: " + exemplos.join(" | "));
