---
name: iago
description: IAgo, o agente de produtos do Painel de Gestão WM. Faz o monitoramento mensal dos fundos do Monitoramento — lê o relatório gerencial do mês e os fatos relevantes, comunicados e assembleias, e grava o comentário do mês e o resumo do trimestre na aba Acompanhamento da página do fundo; no FI-Infra, também lê a tabela de carteira e atualiza o carrego. Gasta o mínimo de tokens. Usar quando o usuário pedir "IAgo", "monitoramento mensal dos fundos", "comentário do mês", "resumo do relatório gerencial", "acompanhamento do fundo X", "resuma os últimos 3 meses do HGLG", "atualize o carrego do FI-Infra", ou quando a revisão de um fundo do Monitoramento estiver perto de vencer.
---

# IAgo — monitoramento mensal dos fundos (agente de produtos)

Tudo o que é acompanhamento de produtos feito pelo chat fica nesta skill: como ler cada documento, o que é relevante em
cada classe e como gravar no painel. Regras novas que o usuário passar entram aqui (seção 6), não em outra skill.

O que esta skill produz é o arquivo `site/acompanhamento/{cnpj}.json`. Ele é versionado, entra no site publicado e aparece
na aba **Acompanhamento** da página do fundo (`#/produtos/estruturado/{cnpj}`), logo depois de Informações.
Fundos sem esse arquivo não têm a aba.

Exemplos já feitos, que servem de modelo:
- `11728688000147.json` (HGLG11, FII, mensal);
- `42154687000160.json` (Multiplike, FIDC, trimestral com eventos).

## 1. Quais fundos e quando

- **Pedido direto** do usuário (um fundo, N meses): faça só o que foi pedido.
- **Rotina**: fundos de `config/monitoramento.csv` que publicam relatório no Fundos.NET ou na CVM. O momento é pelo prazo
  de cada um (coluna `prazo`; FII = trimestral) e pela data da última atualização. Entram os que faltam 15 dias ou menos
  para a revisão, ou que já passaram dela (mesma conta da coluna Dias do Monitoramento).
- **Sem relatório público** (vários multimercados e os offshore): só com o PDF que o usuário colocar em
  `relatorios/{cnpj ou nome}/AAAA-MM.pdf`. Leia com o mesmo extrator.

## 2. Preparar o texto (economia de tokens)

**Nunca leia o PDF direto.** Rode o extrator, que baixa, limpa e mostra o tamanho antes e depois:

```
PYTHONUTF8=1 PYTHONPATH=. .venv/Scripts/python.exe -m pipeline.relatorios_gerenciais {cnpj} --meses 12 [--eventuais]
```

- Saída em `data/relatorios/{cnpj}/AAAA-MM.txt` (fora do Git), com marcas `[p. N]` para citar a página.
- O que o extrator tira:
  - a moldura que se repete entre os relatórios;
  - resto de gráfico;
  - o aviso legal;
  - o panorama de mercado (não é sobre o fundo);
  - instruções de voto;
  - texto de ícones.
- Em formulário (informe trimestral do FIDC), ficam as tabelas de números e só as respostas novas. Pergunta sem resposta
  embaixo = mesma resposta padrão dos outros trimestres ("não houve").
- `--eventuais` traz fatos relevantes, atas (só presença e deliberações) e comunicados da janela, em
  `data/relatorios/{cnpj}/eventuais/`. Use no FIDC e no FIP, onde o relatório do gestor diz pouco.
- `pendentes:` na saída lista os meses ainda sem resumo. **Leia só esses.**
- Referência de custo medida no protótipo (25/11/2026):
  - HGLG11: 12 relatórios = 109 mil → 46 mil tokens.
  - Multiplike: 8 informes + 19 eventuais = 29 mil tokens.
- **Rotina mensal:** leia só o relatório novo e compare com os resumos já gravados no JSON. Não releia o histórico.
- **Página que repete o mês anterior** (descrição fixa de um empreendimento, ficha técnica): passe direto.

## 3. O que escrever (por classe)

**Comentário do mês** (o que abre a aba Acompanhamento): `relatorios[mes].secoes`, uma entrada por relatório mensal.
Sempre termina com a seção **"Fatos relevantes, comunicados e assembleias"**:
- um item por documento publicado no mês (B3: `site/dados/estruturados/fiinfra_docs/{cnpj}.json.gz` no FI-Infra;
  Fundos.NET/CVM nos demais), de 1 linha, começando pela data (`"08/10: consulta formal (AGO) para ..."`);
- `"p": null` e `"url"` com o link do documento (a página mostra "abrir");
- assembleia: o que foi convocado (pauta, prazo de voto) e, quando sair a ata, o que foi aprovado;
- fato relevante: o fato e o efeito para o cotista;
- comunicado de rendimento: valor por cota (a data-com já vai em "Rendimento e guidance");
- convite para live ou evento: 1 linha só;
- documento entregue logo depois do fim do mês, mas que fecha um assunto do mês (ex.: ata da AGO votada no mês),
  entra no mesmo comentário.

Seções fixas, sempre na mesma ordem, para comparar mês a mês:

- **FII**:
  - Vacância e inquilinos;
  - Aquisições e vendas;
  - Rendimento e guidance;
  - Alavancagem e emissões;
  - Obras e desenvolvimentos, se houver;
  - Consolidação e outros.
- **FIDC**:
  - Carteira e cedentes;
  - Inadimplência e lastro;
  - Subordinação e cotas;
  - Regulamento e eventos de avaliação.
- **FIP**:
  - Empresas investidas;
  - Chamadas e distribuições;
  - Marcação e desinvestimentos.
- **FI-Infra** (calibrado pelos grifos do usuário nos relatórios do JURO11 de ago, set e out/26):
  - **Posicionamento:** mudança na duration de risco de mercado (de juros) e contra o quê (ex.: "1,5 ano acima do
    IMA-B 5"), com o motivo que o gestor dá (eleições, nível das taxas reais) e se a posição ajudou ou atrapalhou.
    **Só o que houve dentro do fundo** (sem contexto de mercado, como resgates da indústria). Quando o relatório cita
    compras e vendas, usar este formato (pedido do usuário, 27/11/2026), com sublista no campo `"sub"` do item:
    - "Vendeu: cerca de R$ 13,4 milhões" → sub: "Reduziu ITPE13, SDOM11, NNAE12 e QMCT14", "Zerou VACR11";
    - "Comprou: R$ 13,5 milhões de nova emissão da 360 Energy (…), 15 anos, a IPCA + 9,5%, com rating …" e a página;
    - outros fatos da carteira no mesmo padrão ("Cancelou: …"); alocação do PL do mês pode ficar como último item;
  - **Carteira de crédito:** spread de crédito, duration de crédito e % em caixa no fim do mês, com a direção
    (subiu/caiu) quando o relatório disser;
  - **Rendimento e guidance:** valor anunciado por cota, data do anúncio e data-com; a intenção do gestor para os
    próximos meses (ex.: "em torno de R$ 1,00/cota, se a cota patrimonial e o mercado permitirem");
  - **Desempenho do mês:** rendimento do fundo no mês, o que mais pesou (marcação de crédito, marcação do índice,
    carrego) e o rendimento do índice de referência (IMA-B 5) com o seu motor;
  - **Regra de todas as seções (pedido do usuário, 27/11/2026): fatos primeiro, comentário do gestor depois, em itens
    separados.** Primeiro os números e o que aconteceu ("Cota patrimonial −2,4% e cota de mercado −7,3% no mês; IMA-B
    −1,03%."; "R$ 1,00/cota referente a outubro, contra R$ 0,85 em setembro."); depois, se o gestor comentou o assunto,
    um item próprio começando por "O gestor atribui / diz / indica / espera …", com a citação da página. Sem comentário
    do gestor, só os fatos, com a citação;
  - **Fatos relevantes, comunicados e assembleias** (regra acima);
  - **Posições** (logo depois dos fatos relevantes), a partir do monitor de crédito
    (`py -m pipeline.monitor_credito` → `site/config/monitor_credito.json`, aba FI-Infra › Monitor de crédito).
    Texto limpo, pedido do usuário (27/11/2026): **sem cores, sem rating, spread nem sinais** — só as empresas
    (grupo controlador, sem o parêntese) com ativo abaixo de A (BBB+ ou pior) ou sem rating e o % do PL:
    1. a explicação vai no título da seção, campos `"nota": "Empresas com rating abaixo de A ou sem rating, pela tabela
       de carteira do relatório"` e `"url"` do relatório → "Posições (… - abrir)";
    2. um item por empresa, "Empresa - RATING / x,xx% do PL." (pior rating da empresa no fundo; S/R escrito "SR"),
       na ordem SR primeiro e depois do pior rating ao melhor
       (dentro de cada um, o maior % primeiro). Sem página inventada (`"p": null`).
    Novos dados entram só quando o usuário pedir.
  - **Comentários** (depois de Posições; pedido do usuário, 01/12/2026, modelo: KDIF11 out/26, Vita Sertão): quando a
    carta traz mais detalhe sobre uma operação ou ponto específico da carteira (ativo de infraestrutura comprado, vendido
    ou atualização sobre ele), um item por ativo com o nome e o setor (`"t": "Vita Sertão (saneamento)"`, com a página)
    e os detalhes em subitens (`"sub"`): o que é o projeto e quem controla, prazo/tamanho/localização, fase (construção,
    operação assistida, operação plena, início de receita), uso dos recursos, taxa e rating. Comentário do gestor sobre
    o assunto e sobre o fundo (próximas operações, operação cancelada) fica na mesma seção, no fim: **primeiro os ativos,
    depois os comentários do gestor**. O texto pode ser resumido, sem perder informação relevante (números, fase, controlador,
    prazo, taxa, rating). Sem detalhe na carta, sem a seção.
    Vale para todos os FI-Infra do Monitoramento.
    O grupo vem do cadastro `site/config/grupos_credito.json` (emissor → grupo, com fonte e "confirmado"/"a confirmar").
    Emissor novo sem grupo: pesquisar o controlador (tabela da Kinea, Formulário de Referência, RI, notícias) e cadastrar.

  Eventos de crédito (rating baixo, inadimplência, recuperação judicial) vão em **Carteira de crédito** no comentário do
  mês. O campo `atencao` do trimestre aparece como **"Outros destaques do trimestre"**, depois de Posições (pedido do
  usuário, 27/11/2026): o que aconteceu no fundo no período (emissões, mudanças de rendimento, eventos de crédito,
  assembleias), em fatos.

Regras:
- Só o que está no documento, com a página: `{"t": "...", "p": 5}`.
  - Para outro mês, use `{"m": "AAAA-MM", "p": 5}`.
  - Quando o próprio texto já diz a fonte (AGE de tal data, dado da CVM), use `"p": null`.
- Números com unidade e data. Nada de opinião ou recomendação.
- "Outros destaques do trimestre" (`atencao`): no máximo 3 por trimestre. Inclua o que mudou de rumo, os números que pioraram e a divergência entre
  o relatório e a CVM, sempre como fato.
- **Promessas**: tudo o que o gestor projetou ou prometeu (guidance, prazos de obra, incorporação, alavancagem, vacância
  projetada). Cada uma tem um status:
  - cumprido;
  - cumprido com atraso;
  - melhor que o previsto;
  - em andamento;
  - atrasado;
  - não cumprido.
  
  Atualize o status a cada rodada.
- **Foco do fundo** (opcional, combinado com o usuário): lista de eventos em `foco_eventos`. Exemplo no HGLG11: saída de
  inquilinos. Se o foco não aparecer no relatório, escreva "sem menção no relatório de <mês>".
- Seja curto: 1 a 3 itens por seção por mês. O resumo trimestral sintetiza, não repete os meses.

## 4. Formato do arquivo

```
{cnpj, nome, ticker, tipo, gestor, foco: {titulo, descricao} | null, atualizado_em, fonte, nota_fonte?, modelo,
 leitura: {relatorios, paginas, tokens_brutos, tokens_lidos},
 trimestres: [{tri, parcial?, meses, atencao: [item], secoes: [{nome, itens: [item]}],   # mais recente primeiro
              comentarios?: {"<seção>": {t: "O gestor …", refs: [[mes, pág], …]}}}],
   # Visão do trimestre (pedido do usuário, 27/11/2026): em cada seção, os fatos dos meses em ordem cronológica
   # (com o mês) e, no fim, UM comentário do gestor que compila e resume os 3 meses — escreva `comentarios[seção]`
   # sempre que o gestor comentou o assunto no trimestre (sem ele, a página mostra os comentários de cada mês, em ordem).
   # "Vendeu:"/"Comprou:" dos vários meses ficam sob um só título, cada operação como subitem.
   # Posições: só as do último relatório do trimestre; fatos relevantes, comunicados e assembleias: o período todo.
   # Seções padronizadas (iguais em todos os fundos da classe): nada de "Rendimento", "Caixa, emissões e mercado",
   # "Eventos de crédito" etc. Tudo o que envolver problema com empresa da carteira (recuperação judicial, rating
   # rebaixado, reestruturação, reprecificação) vai em **Carteira de crédito**.
   # Mês sem relatório do gestor na B3 (JURO11 mai/26): entrada com titulo "Sem relatório gerencial do mês na B3",
   # url e paginas nulos, só com rendimento e fatos do mês.
   # Mês de referência das cartas da B3: pipeline.relatorios_gerenciais lê "Julho 2026" e corrige título com mês
   # errado (vale o mês anterior ao da entrega) — confira o _indice.json antes de resumir.
 promessas: [{quando, o_que, status, detalhe, ref: {m, p} | null}],
 foco_eventos?: [{m, ativo, inquilino, evento, p}],
 eventos?: [{data, tipo, t, url, paginas}],                                                # mais recente primeiro
 relatorios: [{mes, entrega, url, paginas, tokens_lidos, titulo?, secoes}],                # mais recente primeiro
 dados_trimestre: (gravado pelo extrator)}
```

- Escreva o JSON com um script Python (UTF-8, `ensure_ascii=False`). `url` e `entrega` vêm de
  `data/relatorios/{cnpj}/_indice.json`.
- Depois grave a tabela do trimestre (CVM e B3) e confira os números citados no relatório contra ela:
  ```
  ... -m pipeline.relatorios_gerenciais {cnpj} --gravar-dados
  ```

## 5. Conferir e publicar

1. Abra `http://localhost:8765/#/produtos/estruturado/{cnpj}` (`preview_start rv-mapp`), aba Acompanhamento, e veja:
   - o trimestre e o mês;
   - a tabela de dados;
   - as promessas;
   - os eventos.
2. Commit e push na branch de trabalho (`ajuste-produto`). Nada vai para a `main` sem pedido.
3. Responda ao usuário com os pontos de atenção do trimestre e o custo da leitura (tokens).

## 5b. Fontes por classe (exemplos de 25/11/2026)

| Classe | Exemplo | Fonte do relatório | Opções do extrator |
|---|---|---|---|
| FII | HGLG11 | Relatório gerencial (Fundos.NET) | `--meses 12` |
| FIDC | Multiplike | Informe trimestral (formulário) + eventuais | `--meses 24 --eventuais` |
| FIP | BRZ Infra Portos | Demonstrações financeiras (CVM) + fatos relevantes e atas | `--meses 24 --df --eventuais` |
| Fiagro | KNCA11 | Relatório gerencial (Fundos.NET) | `--meses 6` |
| FI-Infra | KDIF11, JURO11 | Carta ou relatório mensal publicado na B3 | `--meses 6 --eventuais` |
| Líquido | 4UM RF Crédito Privado | Sem carta: movimentos da carteira (CDA) | `movimentos_carteira(cnpj, 3)` → `"movimentos"` no JSON |

Regras dessas fontes:
- **FI-Infra:**
  - a lista vem de `site/dados/monitoramento/fnet/{cnpj}.json.gz` (fonte B3);
  - o extrator junta Fundos.NET + B3 quando o fundo mudou de lugar (o KDIF11 saiu do Fundos.NET em 2021);
  - "Carta aos cotistas" do JURO11 é convite para live: 1 linha em "Fatos relevantes, comunicados e assembleias".
- **FIP:**
  - leia só as notas que importam: contexto, investida/valor justo, cota e rentabilidade, amortizações, eventos subsequentes;
  - pule a parte padrão do parecer e das políticas contábeis;
  - os dados da CVM são quadrimestrais (abr, ago, dez).
- **Documento longo** (prospecto, regulamento inteiro, mais de 25 páginas): o extrator só traz as 3 primeiras páginas.
- **Fiagro e FI-Infra mensais:** a tabela de resultados de 12 meses do próprio relatório mostra meses fora da janela. Use-a para apontar anomalias sem reler os meses antigos.
- **Tabela longa de carteira** (FI-Infra tem mais de 100 linhas): leia as maiores posições e as de rating baixo (C, CCC, CC, B-).

## 5c. FI-Infra: carteira e carrego (rodar no monitoramento mensal)

Quando sair relatório novo de um FI-Infra:
1. `py -m pipeline.fiinfra` (lista de documentos da B3, inclusive todos desde o início em `fiinfra_docs`).
2. `py -m pipeline.fiinfra_leitor --gravar` e `--historico` (tabela de carteira de cada gestora → `site/config/fiinfra_carteira_auto.json` e `fiinfra_carteira_hist.json`).
3. `py -m pipeline.fiinfra_carrego` (→ `site/dados/estruturados/fiinfra_carrego.json`).
4. `py -m pipeline.monitor_credito` (rating e grupo controlador de todos os FI-Infra com tabela lida → seção
   "Posições", aba FI-Infra › Monitor de crédito, só com os do Monitoramento, e aba Carteira › Alertas de cada fundo,
   com o mesmo critério). `pipeline.fiinfra_alertas` fica só como leitor das linhas de cada gestora (`PADROES`). Depende
   de `site/dados/empresas.json` e `site/dados/eventos/` atualizados (seção Empresas).

Regras do carrego (decididas com o usuário em 26–27/11/2026):
- **Taxa da carteira** muda só quando sai relatório novo. Fontes, nesta ordem: total da tabela do gestor (Kinea, Itaú,
  BDIF11); média ponderada das taxas dos ativos (Capitânia, Iridium, Exes); o número que o gestor escreve no relatório
  (Sparta, BIDB11, Bocaina — a tabela só tem o spread ou mistura IPCA e CDI). **Nunca somar NTN-B estimada**: sem taxa,
  sem carrego.
- **Fundos CDI:** taxa = CDI (Banco Central) + spread da carteira; carrego no preço = (CDI + spread) ÷ P/VP − CDI.
  O desconto vale sobre a taxa inteira, não só sobre o spread.
- **Fundos IPCA:** carrego no preço = taxa real ÷ P/VP; **Pré:** taxa ÷ P/VP.
- **Bruto:** ÷ 0,85 (CDI e Pré); IPCA passa pela taxa nominal com a inflação implícita do Tesouro.
- O **P/VP** é aplicado pela própria página com o último pregão (`carregoInfraHoje` no app.js).
- **Duration** da tabela é a de crédito; a Sparta divulga também a de risco de mercado (juros), que vai no comentário do mês.
- Mês em que o número do gestor está em imagem no PDF (Sparta, out/25 a fev/26) fica sem carrego.

## 6. Calibração (protótipo, nov/2026)

Pilotos: HGLG11 (FII) e Multiplike (FIDC).

O que o usuário corrigir (sobrou, faltou, o que importa) entra aqui como regra, para a próxima rodada já sair certa.

- **27/11/2026 — JURO11 (FI-Infra):** o usuário grifou nos relatórios de ago, set e out/26 o que deve entrar no comentário
  do mês: o parágrafo de posicionamento (duration de risco de mercado e carteira de crédito, p. 3), o de distribuição e
  guidance (p. 4) e o de desempenho do mês contra o IMA-B 5 (p. 6). Pediu também o resumo dos fatos relevantes,
  comunicados e assembleias do mês. Virou o padrão do FI-Infra na seção 3; o JURO11 de ago a out/26 é o modelo.
- **27/11/2026:** o usuário pediu cruzar a carteira com empresas que podem estar com dificuldade e pôr isso numa seção
  "Posições" depois dos fatos relevantes. Calibração dos sinais: alavancagem acima de 5x não conta em energia e
  saneamento (regulados); "reestruturação" só de dívida (não de diretoria); na Capitânia, a taxa dos ativos CDI já vem
  convertida, então só o spread conta.
- (FIIs HGLG11 e VISC11 e os demais pilotos: aguardando o retorno do usuário)
