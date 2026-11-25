---
name: resumo-gerencial
description: Lê os relatórios do gestor dos fundos monitorados (relatório gerencial do FII; informe trimestral, fatos relevantes e atas do FIDC; e os equivalentes de FIP, Fiagro e FI-Infra) e grava o resumo do mês e do trimestre na aba Acompanhamento da página do fundo no Painel de Gestão WM, gastando o mínimo de tokens. Usar quando o usuário pedir "resumo do relatório gerencial", "acompanhamento do fundo X", "resuma os últimos 3 meses do HGLG", "faça o acompanhamento trimestral dos monitorados", ou quando a revisão de um fundo do Monitoramento estiver perto de vencer.
---

# Resumo dos relatórios do gestor (acompanhamento)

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
- **FI-Infra**:
  - Carteira (emissores e setores);
  - Taxa média e duration;
  - Spread sobre NTN-B;
  - Eventos de crédito;
  - Rendimento.

Regras:
- Só o que está no documento, com a página: `{"t": "...", "p": 5}`.
  - Para outro mês, use `{"m": "AAAA-MM", "p": 5}`.
  - Quando o próprio texto já diz a fonte (AGE de tal data, dado da CVM), use `"p": null`.
- Números com unidade e data. Nada de opinião ou recomendação.
- "Pontos de atenção": no máximo 3 por trimestre. Inclua o que mudou de rumo, os números que pioraram e a divergência entre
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
 trimestres: [{tri, parcial?, meses, atencao: [item], secoes: [{nome, itens: [item]}]}],   # mais recente primeiro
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
  - "Carta aos cotistas" do JURO11 é convite para live: ignore.
- **FIP:**
  - leia só as notas que importam: contexto, investida/valor justo, cota e rentabilidade, amortizações, eventos subsequentes;
  - pule a parte padrão do parecer e das políticas contábeis;
  - os dados da CVM são quadrimestrais (abr, ago, dez).
- **Documento longo** (prospecto, regulamento inteiro, mais de 25 páginas): o extrator só traz as 3 primeiras páginas.
- **Fiagro e FI-Infra mensais:** a tabela de resultados de 12 meses do próprio relatório mostra meses fora da janela. Use-a para apontar anomalias sem reler os meses antigos.
- **Tabela longa de carteira** (FI-Infra tem mais de 100 linhas): leia as maiores posições e as de rating baixo (C, CCC, CC, B-).

## 6. Calibração (protótipo, nov/2026)

Pilotos: HGLG11 (FII) e Multiplike (FIDC).

O que o usuário corrigir (sobrou, faltou, o que importa) entra aqui como regra, para a próxima rodada já sair certa.

- (aguardando o retorno do usuário sobre os dois pilotos)
