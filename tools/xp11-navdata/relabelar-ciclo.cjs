// Copia um arquivo earth_*.dat trocando só o número do ciclo no cabeçalho (para testes de bisseção).
// Uso: node relabelar-ciclo.cjs <origem> <destino> <ciclo>
const fs = require("node:fs");
const [de, para, ciclo] = process.argv.slice(2);
const t = fs.readFileSync(de, "latin1");
fs.writeFileSync(para, t.replace(/data cycle \d{4}/, "data cycle " + ciclo), "latin1");
