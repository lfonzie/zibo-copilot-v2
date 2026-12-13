# Zibo Copilot (português)

Copiloto de código aberto para o **Zibo 737-800** no **X-Plane 11 e X-Plane 12**: mapa móvel, comandos de voz em fraseologia padrão do 737, checklists conferidos nos interruptores do Zibo, flows, callouts do PM, espelho do CDU, painel do MCP, plano do SimBrief direto no FMC e diário de voo em GPX.

Funciona pela interface UDP oficial do X-Plane (porta 49000), que é igual no 11 e no 12. Não precisa de plugin no simulador.

**Regra de projeto:** o copiloto nunca age sozinho. Só executa o que você manda; os callouts são apenas fala.

## Começar

1. Instale o [Node.js](https://nodejs.org) 18 ou mais novo.
2. Copie `config.example.json` para `config.json` e preencha a pasta do X-Plane e o Pilot ID do SimBrief.
3. Rode `npm start` e abra http://localhost:8790.
4. Para o espelho do CDU, copie `aircraft/xlua/copilot_cdu/` para `<X-Plane>/Aircraft/<pasta do Zibo>/plugins/xlua/scripts/` (repita após cada atualização do Zibo).

No Windows, `scripts\windows\start.cmd` sobe o servidor, o reconhecimento de voz (segure Ctrl direito) e abre o app.

Detalhes, configurações e compatibilidade: veja o [README em inglês](README.md) e [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

Licença MIT. Uso exclusivo em simulação. Sem vínculo com a equipe do Zibo, a Laminar Research, a Boeing ou o SimBrief.
