// Fala com o X-Plane 11 ou 12 pela interface UDP oficial (porta 49000, só nesta máquina).
// Uso:
//   node xpudp.cjs ler <dataref> [<dataref>...]          lê valores (RREF), uma vez
//   node xpudp.cjs fps [segundos]                         média de FPS (frame_rate_period)
//   node xpudp.cjs cmd <comando>                          executa um comando (CMND)
//   node xpudp.cjs set <dataref> <valor>                  grava um dataref (DREF)
//   node xpudp.cjs aviao <caminho relativo do .acf> [pintura]   carrega avião (ACFN)
//   node xpudp.cjs rampa <ICAO> | pista <ICAO> [idx] [dir]      posiciona (PREL)
const dgram = require("node:dgram");
const XP = { host: "127.0.0.1", port: 49000 };
const sock = dgram.createSocket("udp4");
const [acao, ...args] = process.argv.slice(2);

const enviar = (buf) => new Promise((ok, erro) => sock.send(buf, XP.port, XP.host, (e) => (e ? erro(e) : ok())));
const cab = (tag) => Buffer.from(tag + "\0", "latin1");
const str = (s, n) => { const b = Buffer.alloc(n); b.write(s, 0, "latin1"); return b; };
const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
const f64 = (v) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return b; };
const fim = (c = 0) => { sock.close(); process.exit(c); };

function rref(refs, freq) {
  return Promise.all(refs.map((r, i) => enviar(Buffer.concat([cab("RREF"), i32(freq), i32(i), str(r, 400)]))));
}

async function ler(refs, ms = 1500) {
  const valores = {};
  sock.on("message", (m) => {
    if (m.toString("latin1", 0, 4) !== "RREF") return;
    for (let o = 5; o + 8 <= m.length; o += 8) valores[m.readInt32LE(o)] = m.readFloatLE(o + 4);
  });
  await new Promise((ok) => sock.bind(0, ok));
  await rref(refs, 5);
  await new Promise((ok) => setTimeout(ok, ms));
  await rref(refs, 0); // cancela a assinatura
  return refs.map((r, i) => [r, valores[i]]);
}

(async () => {
  if (acao === "ler") {
    for (const [r, v] of await ler(args)) console.log(r + " = " + (v === undefined ? "(sem resposta)" : v));
  } else if (acao === "fps") {
    const seg = Number(args[0] || 10), amostras = [];
    sock.on("message", (m) => { if (m.toString("latin1", 0, 4) === "RREF") { const p = m.readFloatLE(9); if (p > 0) amostras.push(1 / p); } });
    await new Promise((ok) => sock.bind(0, ok));
    await rref(["sim/operation/misc/frame_rate_period"], 4);
    await new Promise((ok) => setTimeout(ok, seg * 1000));
    await rref(["sim/operation/misc/frame_rate_period"], 0);
    if (!amostras.length) { console.log("sem resposta do X-Plane"); return fim(1); }
    const s = [...amostras].sort((a, b) => a - b);
    const media = amostras.reduce((a, b) => a + b, 0) / amostras.length;
    console.log(`FPS em ${seg} s: média ${media.toFixed(1)}, mínimo ${s[0].toFixed(1)}, 5% piores ${s[Math.floor(s.length * 0.05)].toFixed(1)}, ${amostras.length} amostras`);
  } else if (acao === "cmd") {
    await enviar(Buffer.concat([cab("CMND"), Buffer.from(args[0], "latin1")]));
    console.log("comando enviado: " + args[0]);
  } else if (acao === "set") {
    await enviar(Buffer.concat([cab("DREF"), f32(Number(args[1])), str(args[0], 500)]));
    console.log(`dataref ${args[0]} = ${args[1]}`);
  } else if (acao === "aviao") {
    await enviar(Buffer.concat([cab("ACFN"), i32(0), str(args[0], 150), Buffer.alloc(2), i32(Number(args[1] || 0))]));
    console.log("pedido para carregar " + args[0]);
  } else if (acao === "rampa" || acao === "pista") {
    const tipo = acao === "rampa" ? 10 : 11;
    await enviar(Buffer.concat([cab("PREL"), i32(tipo), i32(0), str(args[0], 8), i32(Number(args[1] || 0)), i32(Number(args[2] || 0)), f64(0), f64(0), f64(0), f64(0), f64(0)]));
    console.log(`pedido para posicionar em ${args[0]} (${acao})`);
  } else {
    console.log("ações: ler, fps, cmd, set, aviao, rampa, pista");
    return fim(2);
  }
  fim(0);
})().catch((e) => { console.error(e.message); fim(1); });
