// Funde o banco mundial do X-Plane 11.55 (ciclo 1802) com os EUA do FAA CIFP convertido
// pelo convert424toxplane11 da Laminar, gerando um conjunto completo para "Custom Data".
// Uso: node fundir-navdata-faa.cjs <pasta base> <pasta FAA convertida> <pasta de saída> <ciclo>
// Regras: fix/nav/msa/hold = base + FAA (FAA vence na mesma chave; nada é apagado);
// aerovias = base sem os trechos EUA-EUA + todas as da FAA; mora = base;
// CIFP = todos os aeroportos da FAA + os demais aeroportos da base.
const fs = require("node:fs");
const path = require("node:path");
// CICLO = número no cabeçalho. O X-Plane 11 recusa um ciclo diferente do banco mundial copiado
// ("Procedures in CIFP folder are inconsistent..."), então usamos o do banco mundial (1802);
// CICLO_EUA (o do FAA CIFP) fica só no texto do cabeçalho.
const [BASE, FAA, SAIDA, CICLO, CICLO_EUA] = process.argv.slice(2);
if (!BASE || !FAA || !SAIDA || !/^\d{4}$/.test(CICLO || "") || !/^\d{4}$/.test(CICLO_EUA || "")) throw new Error("uso: base faa saida ciclo cicloEUA");

// Regiões ICAO dos EUA no CIFP da FAA (inclui Alasca, Havaí, Porto Rico, Guam, Ilhas Virgens).
const EUA = new Set(["K", "K1", "K2", "K3", "K4", "K5", "K6", "K7", "P", "PA", "PH", "PG", "TJ", "TI"]);
const hoje = new Date().toISOString().slice(0, 10).replace(/-/g, "");

function ler(arq) {
  const linhas = fs.readFileSync(arq, "latin1").split(/\r?\n/);
  const cab = linhas.slice(0, 2);
  const dados = [];
  for (const l of linhas.slice(2)) { const t = l.trim(); if (t === "" ) continue; if (t === "99") break; dados.push(l); }
  return { cab, dados };
}

function cabecalho(cabBase, metadata) {
  const versao = cabBase[1].match(/^\s*(\d+)\s+Version/i)[1];
  return ["I", `${versao} Version - data cycle ${CICLO}, build ${hoje}, metadata ${metadata}. ` +
    `Outside USA: X-Plane 11.55 default data cycle 1802, Copyright (c) 2020 Navigraph, Datasource Jeppesen. ` +
    `USA: public-domain US government CIFP cycle ${CICLO_EUA} converted with Laminar convert424toxplane11.`];
}

function gravar(nome, cab, dados) {
  const txt = cab.join("\n") + "\n\n" + dados.join("\n") + "\n99\n";
  fs.writeFileSync(path.join(SAIDA, nome), txt, "latin1");
  return dados.length;
}

const campos = (l) => l.trim().split(/\s+/);
const relatorio = [];

function fundirPorChave(nome, chaveDe) {
  const b = ler(path.join(BASE, nome)), f = ler(path.join(FAA, nome));
  const meta = b.cab[1].match(/metadata\s+(\S+?)\.?\s/)[1];
  const faaPorChave = new Map();
  for (const l of f.dados) faaPorChave.set(chaveDe(l), l);
  let substituidas = 0;
  const saida = [];
  for (const l of b.dados) { const k = chaveDe(l); if (faaPorChave.has(k)) { substituidas++; continue; } saida.push(l); }
  const n = gravar(nome, cabecalho(b.cab, meta), saida.concat(f.dados));
  relatorio.push(`${nome}: base ${b.dados.length}, FAA ${f.dados.length}, iguais trocadas ${substituidas}, total ${n}`);
}

fs.mkdirSync(path.join(SAIDA, "CIFP"), { recursive: true });

// earth_fix: lat lon ident area região código
fundirPorChave("earth_fix.dat", (l) => { const c = campos(l); return [c[2], c[3], c[4]].join("|"); });
// earth_nav: tipo lat lon elev freq alcance extra ident area região [pista/nome]
fundirPorChave("earth_nav.dat", (l) => {
  const c = campos(l); const tipo = c[0];
  const pista = ["4", "5", "6", "7", "8", "9", "14", "15", "16"].includes(tipo) ? c[10] : "";
  return [tipo, c[7], c[8], c[9], pista].join("|");
});
// earth_msa: tipo ident região aeroporto ...
fundirPorChave("earth_msa.dat", (l) => { const c = campos(l); return [c[0], c[1], c[2], c[3], c[4]].join("|"); });
// earth_hold: ident região área ...  (a FAA não traz esperas; a base fica inteira)
fundirPorChave("earth_hold.dat", (l) => campos(l).slice(0, 4).join("|") + "|" + campos(l).slice(4, 7).join("|"));

// earth_awy: fix1 reg1 tipo1 fix2 reg2 tipo2 ...  (troca os trechos EUA-EUA)
{
  const b = ler(path.join(BASE, "earth_awy.dat")), f = ler(path.join(FAA, "earth_awy.dat"));
  const meta = b.cab[1].match(/metadata\s+(\S+?)\.?\s/)[1];
  let removidos = 0;
  const saida = b.dados.filter((l) => { const c = campos(l); const us = EUA.has(c[1]) && EUA.has(c[4]); if (us) removidos++; return !us; });
  const n = gravar("earth_awy.dat", cabecalho(b.cab, meta), saida.concat(f.dados));
  relatorio.push(`earth_awy.dat: base ${b.dados.length}, trechos EUA-EUA removidos ${removidos}, FAA ${f.dados.length}, total ${n}`);
}

// earth_mora: a FAA vem zerada; fica a base com o cabeçalho do ciclo novo.
{
  const b = ler(path.join(BASE, "earth_mora.dat"));
  const meta = b.cab[1].match(/metadata\s+(\S+?)\.?\s/)[1];
  relatorio.push(`earth_mora.dat: base ${gravar("earth_mora.dat", cabecalho(b.cab, meta), b.dados)} (FAA sem dados)`);
}

// CIFP por aeroporto
{
  const faaCifp = new Set(fs.readdirSync(path.join(FAA, "CIFP")));
  for (const a of faaCifp) fs.copyFileSync(path.join(FAA, "CIFP", a), path.join(SAIDA, "CIFP", a));
  let daBase = 0;
  for (const a of fs.readdirSync(path.join(BASE, "CIFP"))) { if (faaCifp.has(a)) continue; fs.copyFileSync(path.join(BASE, "CIFP", a), path.join(SAIDA, "CIFP", a)); daBase++; }
  relatorio.push(`CIFP: ${faaCifp.size} aeroportos da FAA + ${daBase} da base`);
}
console.log(relatorio.join("\n"));
