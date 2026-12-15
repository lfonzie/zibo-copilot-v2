# Zibo Copilot (português)

Copiloto de código aberto para o **Zibo 737-800** no **X-Plane 11 e X-Plane 12**: mapa móvel, comandos de voz em fraseologia padrão do 737, checklists conferidos nos interruptores do Zibo, flows, callouts do PM, espelho do CDU, painel do MCP, plano do SimBrief direto no FMC e diário de voo em GPX.

Funciona pela interface UDP oficial do X-Plane (porta 49000), que é igual no 11 e no 12. Não precisa de plugin no simulador.

**Regra de projeto:** o copiloto nunca age sozinho. Só executa o que você manda; os callouts são apenas fala.

## Instalar e abrir

1. Baixe o copiloto: no GitHub, **Code > Download ZIP**, e descompacte onde quiser (por exemplo na Área de Trabalho).
2. Abra com dois cliques:
   - **Windows:** `Start-Windows.cmd`. Se o Windows disser que protegeu o computador, clique em *Mais informações* >
     *Executar assim mesmo* (só na primeira vez). Ele cria o atalho **Zibo Copilot** na Área de Trabalho para as
     próximas vezes.
   - **Mac:** `Start-Mac.command`. Na primeira vez, clique com o botão direito > *Abrir* > *Abrir*.
   - **Linux:** `sh scripts/unix/start.sh`.
3. O app abre no navegador (http://localhost:8790). Na primeira vez abre a tela **Settings**: digite o Pilot ID do
   SimBrief, se usar, e confira a pasta do X-Plane (normalmente encontrada sozinha). Depois ela fica em Status > Settings.

Não precisa instalar o Node.js: se o computador não tiver, o script baixa a versão LTS oficial do nodejs.org para a
pasta `runtime` do próprio copiloto (conferida pela soma de verificação oficial). Nada é instalado no sistema; apagar a
pasta do copiloto remove tudo. Abra o X-Plane e carregue o Zibo como sempre.

Para atualizar: Status > Settings > **Check for updates** e depois **Update now**. O copiloto baixa a versão mais nova
do GitHub e mantém suas configurações, voos e diário de bordo.

Para o espelho do CDU e o push-to-talk do joystick, use Status > "Install the helper in the Zibo" no app do PC
(repita após cada atualização do Zibo).

Detalhes, configurações e compatibilidade: veja o [README em inglês](README.md) e [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

Licença MIT. Uso exclusivo em simulação. Sem vínculo com a equipe do Zibo, a Laminar Research, a Boeing ou o SimBrief.
