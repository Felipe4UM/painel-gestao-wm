# Produtos — fontes de dados dos fundos em geral

Levantamento para a seção **Produtos** (acompanhamento dos fundos da carteira). Esta é a base dos **fundos em geral**
(FIF e demais fundos fora do Fundos.NET). Os **fundos estruturados** (FII, FIDC, FIP, Fiagro, via Fundos.NET) ficam para depois.

Testado em 29/10/2026 com o CNPJ **15.831.948/0001-66** (SPX Falcon Master FIF em Ações), sem dados de mercado.

## Fontes

| Fonte | Endereço | Uso no painel |
|---|---|---|
| Portal de Dados Abertos da CVM | https://dados.cvm.gov.br (pasta `FI/`) | **Principal**: arquivos CSV/ZIP baixados pelo pipeline, sem cadastro nem chave |
| Consulta Consolidada de Fundo (CVMWeb) | https://cvmweb.cvm.gov.br/swb/default.asp?sg_sistema=fundosreg | Consulta manual; os mesmos documentos periódicos dos dados abertos |
| Sistema de Gestão de Fundos (SGF) | https://web.cvm.gov.br/app/fundosweb/#/consultaPublica | Regulamento e anexos em PDF (os links vêm no arquivo EVENTUAL) |

Desde a Resolução CVM 175 os arquivos identificam o **fundo** e a **classe** (às vezes a **subclasse**) separadamente.
O CNPJ que a carteira acompanha normalmente é o da classe. Os arquivos estão em `latin1`, separados por `;`.

## Dados abertos — conjuntos e campos

### 1. Cadastro — `FI/CAD/DADOS/registro_fundo_classe.zip` (atualização diária)
- **registro_fundo**: CNPJ do fundo, código CVM, tipo, nome, datas de registro, constituição, cancelamento e adaptação à RCVM 175,
  situação, exercício social, patrimônio líquido, diretor, administrador, gestor (CNPJ/CPF e nome).
- **registro_classe**: CNPJ da classe, código CVM, tipo de classe, nome, datas, situação, classificação CVM, indicador de desempenho
  (benchmark), classe de cotas (sim/não), classificação ANBIMA, tributação de longo prazo, entidade de investimento,
  100% no exterior, ESG, condomínio (aberto/fechado), exclusivo, público-alvo, patrimônio líquido, auditor, custodiante, controlador.
- **registro_subclasse**: código CVM, nome, datas, situação, condomínio, exclusivo, público-alvo, previdenciário, exclusivo para
  investidor não residente ou previdência complementar.
- `cad_fi.csv` é o cadastro antigo (traz **taxas de administração e performance**), mas não lista os fundos já adaptados à RCVM 175
  — o SPX Falcon Master não aparece nele.

### 2. Informe diário — `FI/DOC/INF_DIARIO` (todo dia útil, um ZIP por mês)
Tipo e CNPJ da classe, subclasse, data, **valor total da carteira, valor da cota, patrimônio líquido, captação do dia,
resgate do dia e número de cotistas**. É a base para rentabilidade, volatilidade, maior queda e captação líquida.

### 3. Perfil mensal — `FI/DOC/PERFIL_MENSAL` (mensal)
- **Cotistas por tipo** (PF varejo e private, PJ, bancos, corretoras, investidor não residente, previdência aberta e fechada,
  RPPS, fundos e clubes etc.) e o % do patrimônio de cada tipo.
- **Risco**: VaR (% e modelo), prazo médio da carteira de títulos, variação diária da cota no cenário de estresse e no pior cenário,
  fatores de risco (Ibovespa, juros, cupom cambial, dólar, outros) e o impacto estimado de cada um.
- **Exposições**: contratos de dólar comprados e vendidos, nocional por fator de risco, colateral em derivativos.
- **Crédito**: % em crédito privado e os maiores emissores (CNPJ, ligado ao gestor ou não, % do patrimônio).
- Votos em assembleias e vedação de taxa de performance.

### 4. Composição da carteira (CDA) — `FI/DOC/CDA` (mensal; ativos podem ficar sob sigilo)
Um arquivo por tipo de ativo, todos com quantidade e valor de mercado na posição final, compras e vendas do mês e custo:
- BLC_1 títulos públicos · BLC_2 cotas de fundos (inclui **quem investe no fundo**, útil para ligar master e feeders) ·
  BLC_3 swaps · BLC_4 ações, BDRs, opções e demais ativos listados · BLC_5 depósitos e títulos de banco ·
  BLC_6 crédito privado (debêntures, CRI, CRA, notas) · BLC_7 investimento no exterior · BLC_8 demais ativos.
- **CONFID**: ativos sob sigilo, só com o total por tipo e a data em que deixam de ser confidenciais.
- **PL**: patrimônio líquido na data da carteira.
- No SPX Falcon Master a carteira de julho/2026 estava toda sob sigilo até 27/01/2027.

### 5. Lâmina — `FI/DOC/LAMINA` (mensal; só fundos vendidos ao público, master não tem)
- **lamina_fi**: nome fantasia, site, público-alvo, objetivo, política de investimento, limites (exterior, crédito privado,
  alavancagem, concentração), risco de perda, aplicação inicial e adicional mínimas, resgate mínimo, horário, carência,
  prazos de conversão e pagamento, **taxas** (administração mínima e máxima, entrada, saída, performance), **taxa total de despesas**,
  patrimônio, **classe de risco (1 a 5)**, rentabilidade e benchmark em 5 anos, anos com perda, simulação de despesas e retorno
  em 3 e 5 anos, remuneração do distribuidor, conflito de interesse e SAC.
- **lamina_fi_carteira**: % do patrimônio por tipo de ativo.
- **lamina_fi_rentab_ano** e **lamina_fi_rentab_mes**: rentabilidade de cada ano e de cada mês, variação do benchmark e desempenho
  em relação a ele.

### 6. Extrato de informações — `FI/DOC/EXTRATO/DADOS/extrato_fi.csv` (anual)
Condomínio, negociação em mercado, prazo, público-alvo, classe ANBIMA, forma de distribuição, política de investimento,
aplicação mínima, cota de abertura ou fechamento, **prazos de cotização e pagamento de resgate**, **taxas** (administração,
custódia, performance, ingresso e saída), uso de derivativos e finalidade, investimento no exterior, crédito privado e
**limites mínimo e máximo por tipo de ativo**. Do SPX Falcon Master o último é de 11/10/2023, anterior à RCVM 175.

### 7. Balancete — `FI/DOC/BALANCETE` (mensal)
Saldo de cada conta contábil do plano COFI (ativo, passivo, receitas e despesas). Útil para despesas e taxas efetivamente pagas;
precisa do plano de contas da CVM para traduzir os códigos.

### 8. Documentos eventuais — `FI/DOC/EVENTUAL/DADOS/eventual_fi_AAAA.csv` (anual, atualizado continuamente)
Data, data de recebimento, **tipo de documento**, nome do arquivo e **link para o PDF**. Tipos mais comuns em 2026:
regulamento, anexo e apêndice do SGF, demonstrações contábeis (anuais e trimestrais), parecer do auditor, **assembleias (AGO, AGE,
editais e propostas)**, **fatos relevantes**, relatório gerencial, aviso ao mercado, relatório de rating e prospectos.
No SPX Falcon Master: regulamento e anexo da classe de 23/02/2026.

### 9. Entrega de documentos — `FI/DOC/ENTREGA` (mensal)
Cada documento entregue: tipo, período de competência, data e hora da entrega, apresentação ou reapresentação, se é a versão
ativa e o sistema de origem. Serve para alertar **atraso de entrega** e **reapresentações** (no SPX Falcon Master, o informe diário de
23/10/2026 foi reapresentado em 27/10).

### 10. Informações complementares — `FI/DOC/COMPL`
Só até 2019. Fora do escopo.

## O que não vem pelos dados abertos
- Taxas atualizadas dos fundos adaptados à RCVM 175 que não têm lâmina (como masters): só no regulamento em PDF.
- A carteira aberta dos ativos sob sigilo, até a data de fim do sigilo.
