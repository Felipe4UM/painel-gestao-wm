"use strict";
/* Textos dos botões "ⓘ" de cada gráfico: o que o indicador mede, como é montado e de onde vem.
   Edite à vontade: cada chave é usada por um ou mais gráficos (atributo data-info do painel). */
window.EXPLICATIVOS = {
  fundo_cota: {
    titulo: "Cota e rentabilidade de um fundo",
    html: `<p>A <b>cota</b> é o valor de cada parte do fundo, calculado pelo administrador todo dia útil e informado à CVM no
      <b>informe diário</b>. Como as taxas de administração e performance já são descontadas do patrimônio, a variação da cota
      é a rentabilidade <b>líquida de taxas</b> (antes de imposto de renda e de taxas de entrada ou saída).</p>
      <h4>Como é calculado no painel</h4>
      <ul>
        <li><b>Base 100:</b> a cota de cada mês dividida pela do primeiro mês da série, vezes 100.</li>
        <li><b>Mês, ano, 12, 24 e 36 meses:</b> cota mais recente sobre a cota do último dia útil antes do período. Fundos mais novos que o período ficam sem o número.</li>
        <li><b>Volatilidade:</b> desvio-padrão das variações diárias dos últimos 12 meses, anualizado (× √252).</li>
        <li><b>Maior queda:</b> a maior perda desde um pico da cota, nos 36 meses da série.</li>
      </ul>
      <p class="sub">Fonte: CVM, informe diário (dados abertos).</p>`,
  },
  ipca: {
    titulo: "IPCA — Índice Nacional de Preços ao Consumidor Amplo",
    html: `<p>É a <b>inflação oficial do Brasil</b>, usada pelo Conselho Monetário Nacional para a meta de inflação
      (meta contínua de 3% ao ano, com tolerância de 1,5 ponto para cima ou para baixo). Calculado pelo <b>IBGE</b>.</p>
      <h4>Como é montado</h4>
      <ul>
        <li><b>Quem:</b> famílias com renda de 1 a 40 salários mínimos, em 16 áreas (10 regiões metropolitanas mais Brasília,
          Goiânia, Campo Grande, Rio Branco, São Luís e Aracaju).</li>
        <li><b>O quê:</b> cerca de 380 subitens de consumo, com pesos tirados da Pesquisa de Orçamentos Familiares (POF).
          Os pesos se ajustam todo mês conforme os preços relativos mudam.</li>
        <li><b>Grupos (peso aproximado):</b> Alimentação e bebidas (~21%), Transportes (~20%), Habitação (~15%),
          Saúde e cuidados pessoais (~14%), Despesas pessoais (~10%), Educação (~6%), Comunicação (~5%), Vestuário (~5%)
          e Artigos de residência (~4%).</li>
        <li><b>Coleta:</b> preços do primeiro ao último dia do mês de referência; divulgação por volta do dia 10 do mês seguinte.</li>
      </ul>
      <h4>No gráfico</h4>
      <p>Barras: variação do mês. Linhas: acumulado em 12 meses (produto das 12 últimas variações) e média de 3 meses anualizada
        (veja o explicativo próprio). <b>IPCA-15:</b> mesma metodologia, mas com coleta do dia 16 do mês anterior ao dia 15 do mês
        de referência — funciona como prévia do IPCA.</p>
      <p class="sub">Fonte: IBGE, série 433 do SGS do Banco Central.</p>`,
  },
  nucleos: {
    titulo: "Núcleos de inflação do IPCA",
    html: `<p>Os núcleos tentam separar a <b>tendência</b> da inflação dos choques passageiros (alimentos in natura, combustíveis,
      energia, reajustes de preços administrados). São calculados pelo <b>Banco Central</b> a partir dos subitens do IPCA, e o Copom
      acompanha especialmente a média deles.</p>
      <h4>Cada núcleo</h4>
      <ul>
        <li><b>EX0 (exclusão):</b> retira alimentação no domicílio e preços monitorados (energia, combustíveis, planos de saúde,
          tarifas públicas etc.).</li>
        <li><b>EX2 e EX3 (exclusão):</b> ficam basicamente com os serviços e os bens industriais "subjacentes", deixando de fora os
          itens mais voláteis (alimentos e energia); o EX3 é o recorte mais restrito.</li>
        <li><b>MS (médias aparadas com suavização):</b> descarta, a cada mês, as variações extremas dos dois lados da distribuição
          (cerca de 20% do peso em cada ponta) e distribui ao longo de 12 meses os itens com reajuste concentrado.</li>
        <li><b>DP (dupla ponderação):</b> reduz o peso dos itens mais voláteis, combinando o peso do IPCA com o inverso da
          volatilidade de cada item.</li>
        <li><b>P55 (percentil 55):</b> a variação que fica no percentil 55 da distribuição ponderada das variações dos subitens.</li>
      </ul>
      <p><b>Média dos 5 núcleos</b> (EX0, EX3, MS, DP e P55): média simples mês a mês, calculada por este site — é a medida de
        tendência que o Banco Central costuma citar.</p>
      <p class="sub">Fonte: Banco Central (SGS: EX0 11427, EX2 27838, EX3 27839, MS 4466, DP 16122, P55 28750).</p>`,
  },
  mm3: {
    titulo: "Média de 3 meses anualizada",
    html: `<p>Mostra o <b>ritmo recente</b> da inflação em termos anuais. O acumulado em 12 meses demora a reagir; esta medida
      responde em 3 meses.</p>
      <h4>Conta</h4>
      <p>Acumula as variações dos últimos 3 meses e eleva à 4ª potência (4 trimestres no ano):
        <code>[(1+m₁)·(1+m₂)·(1+m₃)]⁴ − 1</code>.</p>
      <h4>Cuidado</h4>
      <p>É calculada <b>sem ajuste sazonal</b>. Meses com sazonalidade forte (educação e IPTU no início do ano, alimentos na
        entressafra, reajustes concentrados) inflam ou reduzem a leitura. Compare com o mesmo período de anos anteriores, ou
        prefira os núcleos, que já tiram parte desse efeito.</p>
      <p class="sub">Fonte: Cálculo do site a partir das séries mensais do IBGE (IPCA) e da FGV (IGP-M, INCC), via SGS do Banco Central.</p>`,
  },
  igpm: {
    titulo: "IGP-M — Índice Geral de Preços do Mercado",
    html: `<p>Índice da <b>FGV</b> que mistura preços no atacado, no varejo e na construção. Muito usado para reajustar
      <b>aluguéis</b> e contratos antigos (energia, telefonia, concessões).</p>
      <h4>Como é montado</h4>
      <ul>
        <li><b>IPA-M — preços ao produtor (60%):</b> commodities agrícolas e minerais, matérias-primas e bens industriais.
          Por isso reage muito a <b>câmbio e commodities</b> (minério, petróleo, soja, milho, carnes).</li>
        <li><b>IPC-M — preços ao consumidor (30%).</b></li>
        <li><b>INCC-M — custo da construção (10%).</b></li>
        <li><b>Coleta:</b> do dia 21 do mês anterior ao dia 20 do mês de referência; divulgação no fim do mês, com prévias decendiais.</li>
      </ul>
      <p class="sub">Fonte: FGV, série 189 do SGS do Banco Central.</p>`,
  },
  incc: {
    titulo: "INCC — Índice Nacional de Custo da Construção",
    html: `<p>Índice da <b>FGV</b> que mede o custo de construir habitações. Corrige o saldo de <b>imóveis comprados na planta</b>
      durante a obra e serve de termômetro de custos para incorporadoras e construtoras.</p>
      <h4>Como é montado</h4>
      <ul>
        <li><b>Componentes:</b> materiais e equipamentos, serviços e mão de obra (este último com forte efeito dos dissídios
          da construção civil, concentrados em alguns meses do ano).</li>
        <li><b>Abrangência:</b> 7 capitais (São Paulo, Rio de Janeiro, Belo Horizonte, Salvador, Recife, Porto Alegre e Brasília).</li>
        <li><b>Versões:</b> INCC-DI (mês civil, mostrado aqui) e INCC-M (de 21 a 20, que entra no IGP-M com peso de 10%).</li>
      </ul>
      <p class="sub">Fonte: FGV, série 192 do SGS do Banco Central.</p>`,
  },
  pib_tri: {
    titulo: "PIB trimestral",
    html: `<p>Produto Interno Bruto: valor de tudo o que a economia produz. Calculado pelo <b>IBGE</b> nas Contas Nacionais
      Trimestrais, divulgadas cerca de 60 dias depois do fim do trimestre.</p>
      <h4>Como é montado</h4>
      <ul>
        <li><b>Ótica da produção:</b> agropecuária, indústria e serviços, mais impostos.</li>
        <li><b>Ótica da demanda:</b> consumo das famílias, consumo do governo, investimento (FBCF), exportações menos importações.</li>
      </ul>
      <h4>No gráfico</h4>
      <p>Barras: variação contra o trimestre anterior, <b>com ajuste sazonal</b>. Linha: acumulado em 4 trimestres contra os 4
        anteriores (a "variação em 12 meses" que o IBGE divulga). Os números passados são revisados a cada divulgação.</p>
      <p class="sub">Fonte: IBGE, séries 22109 e 22099 do SGS do Banco Central.</p>`,
  },
  pib_anual: {
    titulo: "PIB anual",
    html: `<p>Resultado de <b>anos fechados</b>, conforme a divulgação oficial do IBGE. O número de cada ano sai junto com o
      PIB do 4º trimestre (no início de março) e é revisado depois, quando o IBGE publica as Contas Nacionais anuais.</p>
      <ul>
        <li><b>Barras:</b> crescimento real do ano (descontada a inflação).</li>
        <li><b>Linha:</b> PIB nominal, em reais correntes de cada ano.</li>
      </ul>
      <p class="sub">Fonte: IBGE, séries 7326 e 1207 do SGS do Banco Central.</p>`,
  },
  dre_resumida: {
    titulo: "DRE com análise vertical",
    html: `<p>Demonstração do resultado dos últimos 4 exercícios fechados e dos últimos 12 meses (LTM), em R$ milhões, com as
      linhas principais da DRE da CVM: receita, custos, resultado bruto, despesas operacionais, EBIT, resultado financeiro,
      lucro antes dos tributos, IR/CSLL e lucro líquido. Ao lado de cada valor, a <b>análise vertical (AV)</b>: quanto a linha
      representa da receita líquida (ex.: AV do resultado bruto = margem bruta).</p>
      <p>A depreciação e amortização fica embutida em custos e despesas (a CVM não a separa na DRE); o EBITDA está na aba Gráficos.</p>
      <p class="sub">Fonte: CVM — demonstrações financeiras padronizadas (DFP e ITR), consolidado.</p>`,
  },
  balanco_resumido: {
    titulo: "Balanço patrimonial com análise vertical",
    html: `<p>Balanço no fim de cada exercício (e do último trimestre, na coluna LTM), em R$ milhões, com as mesmas contas do Excel
      (padrão da CVM: circulante, não circulante e patrimônio líquido abertos no primeiro nível de detalhe) e a
      <b>análise vertical</b> em % do ativo total.</p>
      <p class="sub">Fonte: CVM — demonstrações financeiras padronizadas (DFP e ITR), consolidado.</p>`,
  },
  credito_saldo: {
    titulo: "Saldo da carteira de crédito",
    html: `<p>Estoque de todos os empréstimos e financiamentos do sistema financeiro no fim de cada mês, separado em
      <b>recursos livres</b> (taxas negociadas livremente: capital de giro, cartão, consignado, veículos) e <b>direcionados</b>
      (regras do governo sobre taxa ou destino: imobiliário com poupança/FGTS, rural, BNDES, microcrédito).
      A linha mostra o crescimento nominal em 12 meses.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Estatísticas monetárias e de crédito (Nota de Crédito), via SGS. Desde 2011.</p>`,
  },
  credito_pib: {
    titulo: "Crédito em % do PIB",
    html: `<p>Saldo da carteira dividido pelo PIB acumulado em 12 meses, a valores correntes: mede o tamanho do crédito
      na economia (aprofundamento financeiro).</p>
      <p class="sub">Fonte: Banco Central do Brasil — Nota de Crédito, via SGS.</p>`,
  },
  credito_concessoes: {
    titulo: "Concessões de crédito",
    html: `<p>Valor dos empréstimos e financiamentos <b>novos</b> contratados no mês (fluxo, não estoque), com ajuste sazonal
      do Banco Central — mostra o ritmo da oferta e da demanda por crédito antes de aparecer no saldo.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Nota de Crédito, concessões dessazonalizadas, via SGS.</p>`,
  },
  credito_juros: {
    titulo: "Juros, spread e custo do crédito",
    html: `<p><b>Taxa média:</b> juro médio das operações <b>contratadas no mês</b> (% a.a.). <b>Spread:</b> diferença entre essa taxa e
      o custo de captação do banco (pontos percentuais) — inclui inadimplência esperada, impostos, despesas e lucro.
      <b>ICC (Indicador de Custo do Crédito):</b> juro médio de <b>toda a carteira</b> em aberto, inclusive contratos antigos — reage mais
      devagar à Selic. A Selic meta aparece tracejada como referência.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Nota de Crédito, via SGS.</p>`,
  },
  credito_inadimplencia: {
    titulo: "Inadimplência e atrasos",
    html: `<p><b>Inadimplência:</b> % da carteira com parcelas atrasadas há <b>mais de 90 dias</b>. <b>Atraso de 15 a 90 dias:</b> % da carteira
      com atraso curto — costuma antecipar a inadimplência dos meses seguintes.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Nota de Crédito, via SGS.</p>`,
  },
  credito_prazo: {
    titulo: "Prazo médio da carteira",
    html: `<p>Prazo médio, em meses, das operações em aberto (do início ao vencimento), ponderado pelo saldo. Os direcionados
      (imobiliário, BNDES) têm prazos bem maiores que os livres.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Nota de Crédito, via SGS.</p>`,
  },
  credito_familias: {
    titulo: "Endividamento e comprometimento de renda das famílias",
    html: `<p><b>Endividamento:</b> dívida das famílias com o sistema financeiro dividida pela renda disponível acumulada em 12 meses
      (com e sem o crédito habitacional, que é de prazo longo). <b>Comprometimento de renda:</b> quanto da renda mensal vai para
      pagar as dívidas (juros + amortização), com ajuste sazonal.</p>
      <p>Saem com cerca de 2 meses de atraso, porque dependem da estimativa da renda das famílias.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Indicadores de endividamento e comprometimento de renda (RNDBF), via SGS.</p>`,
  },
  credito_modalidades: {
    titulo: "Modalidades de crédito",
    html: `<p>Saldo, taxa média de juros (crédito novo) e inadimplência (> 90 dias) das principais linhas. Use os botões para trocar
      o indicador e clique na legenda para esconder ou mostrar uma modalidade (o cartão rotativo e o cheque especial têm juros muito
      acima das demais e achatam o gráfico).</p>
      <p>Algumas modalidades tiveram mudanças de regra no período (ex.: consignado, cartão de crédito), que podem gerar degraus nas séries.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Nota de Crédito, via SGS.</p>`,
  },
  credito_pfpj: {
    titulo: "Pessoa física × pessoa jurídica",
    html: `<p>Saldo da carteira de crédito das famílias e das empresas. Detalhes de cada um nas abas Pessoa física e Pessoa jurídica.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Nota de Crédito, via SGS.</p>`,
  },
  externo_tc: {
    titulo: "Transações correntes e investimento direto",
    html: `<p><b>Transações correntes:</b> saldo de tudo o que o Brasil vende e compra do exterior em bens, serviços e rendas (juros, lucros e
      dividendos remetidos). Negativo = déficit, que precisa ser financiado com capital de fora. <b>Investimento direto no país (IDP):</b>
      capital estrangeiro aplicado em empresas no Brasil — a forma mais estável de financiar o déficit. Quando o IDP supera o déficit em
      transações correntes, o financiamento externo é considerado confortável. Ambos em 12 meses e em % do PIB.</p>
      <p class="sub">Fonte: Banco Central do Brasil — balanço de pagamentos (BPM6), SGS 23079, 24419, 22701 e 22885. IDP em % do PIB calculado
      pelo PIB em dólares implícito na série de transações correntes.</p>`,
  },
  externo_balanca: {
    titulo: "Balança comercial",
    html: `<p>Exportações e importações de bens no mês, em dólares (valor FOB, sem frete e seguro), e o saldo. Registro aduaneiro do
      governo, divulgado no começo do mês seguinte (antes do balanço de pagamentos do BC).</p>
      <p class="sub">Fonte: Comex Stat — Ministério do Desenvolvimento, Indústria, Comércio e Serviços (API oficial).</p>`,
  },
  externo_produtos: {
    titulo: "Exportações por produto",
    html: `<p>Valor exportado nos últimos 12 meses dos produtos que mais pesam para as empresas da B3: minério de ferro (Vale), petróleo
      (Petrobras, Prio), soja, farelo e milho (agronegócio e tradings), carnes (JBS, BRF, Minerva), celulose (Suzano, Klabin), açúcar e
      café, aço (Gerdau, Usiminas) e aviões (Embraer). Classificação pela posição de 4 dígitos do Sistema Harmonizado.</p>
      <p class="sub">Fonte: Comex Stat (API oficial).</p>`,
  },
  externo_destinos: {
    titulo: "Exportações por destino",
    html: `<p>Valor exportado nos últimos 12 meses para os principais compradores do Brasil. A China compra sobretudo minério, soja,
      petróleo e carnes; os EUA, petróleo, aço, aviões e manufaturados.</p>
      <p class="sub">Fonte: Comex Stat (API oficial); União Europeia pelo bloco econômico.</p>`,
  },
  externo_carteira: {
    titulo: "Investimento estrangeiro em carteira",
    html: `<p>Compras líquidas de estrangeiros em <b>ações</b> e <b>títulos de dívida</b> (públicos e privados) no Brasil, somadas em 12 meses.
      Positivo = entrada de recursos. É o capital mais volátil: entra e sai rápido conforme juros e risco.</p>
      <p class="sub">Fonte: Banco Central do Brasil — balanço de pagamentos (SGS 22924, 22927 e 22939).</p>`,
  },
  externo_reservas: {
    titulo: "Reservas internacionais",
    html: `<p>Dólares e outros ativos externos em poder do Banco Central (conceito liquidez, que inclui as linhas de swap), na posição do fim
      de cada mês. Funcionam como colchão contra crises cambiais.</p>
      <p class="sub">Fonte: Banco Central do Brasil (SGS 13982).</p>`,
  },
  fiscal_divida: {
    titulo: "Dívida pública: bruta (DBGG) e líquida (DLSP)",
    html: `<p><b>Dívida bruta do governo geral (DBGG):</b> tudo o que governo federal, INSS, estados e municípios devem
      (títulos, dívida bancária e externa), sem descontar ativos — inclui as operações compromissadas do Banco Central.
      É o conceito mais usado em comparações internacionais (metodologia do BC a partir de 2008).</p>
      <p><b>Dívida líquida do setor público (DLSP):</b> dívida do setor público consolidado (governos, Banco Central e estatais,
      exceto Petrobras, Eletrobras e bancos públicos) <b>menos os ativos</b>, como reservas internacionais e créditos
      com bancos públicos. Por isso cai quando o real se desvaloriza (as reservas valem mais em reais).</p>
      <p>Ambas em % do PIB acumulado em 12 meses, valores no fim de cada mês, publicadas cerca de 30 dias depois.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Estatísticas Fiscais (SGS 13762 e 4513).</p>`,
  },
  fiscal_resultado: {
    titulo: "Resultado primário, juros e resultado nominal",
    html: `<p><b>Resultado primário:</b> receitas menos despesas do governo <b>sem contar juros</b>. Positivo = superávit
      (sobra para pagar juros); negativo = déficit. <b>Juros nominais:</b> custo dos juros da dívida no período.
      <b>Resultado nominal</b> = primário − juros: é quanto a dívida precisou crescer para fechar as contas.</p>
      <p>Setor público consolidado, acumulado em 12 meses, em % do PIB, pelo critério "abaixo da linha" do BC
      (variação da dívida). O BC publica como NFSP (necessidade de financiamento: positivo = déficit); aqui o sinal está
      invertido para ler como resultado.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Estatísticas Fiscais, NFSP sem desvalorização cambial (SGS 5793, 5760 e 5727).</p>`,
  },
  fiscal_esferas: {
    titulo: "Resultado primário por esfera de governo",
    html: `<p>Quanto cada parte do setor público contribui para o resultado primário em 12 meses (% do PIB):
      <b>Governo Federal e Banco Central</b> (o "governo central", que inclui o INSS), <b>estados e municípios</b> e
      <b>empresas estatais</b> (exceto Petrobras, Eletrobras e bancos). As barras somam o total (linha).
      Positivo = superávit; negativo = déficit.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Estatísticas Fiscais (SGS 5783, 5786, 5789 e 5793).</p>`,
  },
  fiscal_dmf: {
    titulo: "Composição da dívida mobiliária federal",
    html: `<p>Participação de cada indexador no estoque de títulos públicos federais (posição em carteira):
      <b>Selic</b> (LFT, pós-fixados — sobem e descem com a Selic), <b>prefixados</b> (LTN e NTN-F),
      <b>IPCA</b> (NTN-B) e o restante (câmbio, IGP-M, TR e outros, hoje residuais).
      Quanto mais pós-fixada a dívida, mais o custo dela reage aos juros do Copom.</p>
      <p>O BC não publica a fatia do IPCA numa série própria: ela é calculada aqui por diferença (100% menos os demais
      indexadores), a partir de 2003.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Dívida mobiliária, participação por indexador (SGS 4173 a 4180).</p>`,
  },
  sp_cotacao: {
    titulo: "Cotação do S&P 500",
    html: `<p>Pontuação diária do índice S&P 500, as 500 maiores empresas americanas ponderadas pelo valor de mercado.</p>
      <p class="sub">Fonte: S&P Dow Jones Indices, pelo FRED (Fed de St. Louis), que publica os últimos 10 anos.</p>`,
  },
  sp_pl: {
    titulo: "P/L do S&P 500",
    html: `<p>Valor de mercado total das empresas do índice dividido pelo lucro total dos últimos 12 meses — a mesma conta da S&P para o
      P/L do índice (não é a média dos P/L de cada empresa). Toda semana: preço de cada ação × quantidade de ações informada à SEC
      (corrigida por desdobramentos), e o lucro dos 12 meses que já tinha sido divulgado naquela data (balanço conhecido cerca de 45 dias
      depois do fim do trimestre). Empresas com prejuízo entram na soma.</p>
      <p class="sub">Fontes: SEC EDGAR (lucro e ações em circulação), Yahoo Finance (cotações semanais, não oficial).</p>`,
  },
  sp_receita: {
    titulo: "Receita do S&P 500",
    html: `<p>Soma das receitas das empresas que estão hoje no índice, por ano-calendário ou por trimestre-calendário (o trimestre de cada
      empresa vai para o fim de trimestre mais próximo: o ano fiscal da Apple, por exemplo, fecha em setembro). Não é ponderada pelo peso
      no índice: o peso já é o tamanho da empresa. A linha é o crescimento contra 1 ano antes, sempre sobre o mesmo conjunto de empresas
      nos dois períodos (quem não tem dado num dos dois fica de fora da comparação). Anos: só empresas com os 4 trimestres.</p>
      <p>Composição atual: empresas que saíram do índice no passado não entram, o que favorece um pouco o crescimento passado. Começa em 2010,
      quando os balanços em formato de dados (XBRL) passam a existir na SEC.</p>
      <p class="sub">Fonte: SEC EDGAR — balanços dos 10-K e 10-Q (XBRL), somados por empresa.</p>`,
  },
  sp_ebitda: {
    titulo: "EBITDA do S&P 500",
    html: `<p>Soma do EBITDA (lucro operacional + depreciação e amortização) das empresas não financeiras do índice — bancos, seguradoras e
      corretoras não têm EBITDA. Mesmas regras da receita: ano ou trimestre-calendário, composição atual e crescimento sobre o mesmo
      conjunto de empresas.</p>
      <p class="sub">Fonte: SEC EDGAR — balanços dos 10-K e 10-Q (XBRL).</p>`,
  },
  sp_lucro: {
    titulo: "Lucro do S&P 500",
    html: `<p>Soma do lucro líquido de todas as empresas do índice (inclusive as com prejuízo). Mesmas regras da receita: ano ou
      trimestre-calendário, composição atual e crescimento sobre o mesmo conjunto de empresas.</p>
      <p class="sub">Fonte: SEC EDGAR — balanços dos 10-K e 10-Q (XBRL).</p>`,
  },
  sp_roe: {
    titulo: "ROE e ROIC do S&P 500",
    html: `<p><b>ROE</b> = lucro total de 12 meses ÷ patrimônio total. <b>ROIC</b> (só não financeiras) = lucro operacional de 12 meses
      × (1 − 21% de imposto) ÷ (patrimônio + dívida líquida). Soma sobre soma, como para o índice inteiro; a margem líquida (lucro ÷ receita)
      aparece tracejada para referência.</p>
      <p class="sub">Fonte: SEC EDGAR — balanços dos 10-K e 10-Q (XBRL).</p>`,
  },
  sp_capex: {
    titulo: "Capex do S&P 500",
    html: `<p>Soma dos investimentos em ativo imobilizado (capex) das empresas não financeiras do índice. Mesmas regras da receita.</p>
      <p class="sub">Fonte: SEC EDGAR — demonstração de fluxo de caixa dos 10-K e 10-Q (XBRL).</p>`,
  },
  sp_fcf: {
    titulo: "Fluxo de caixa livre do S&P 500",
    html: `<p>Soma do fluxo de caixa livre (caixa das operações − capex) das empresas não financeiras. O <b>FCF yield</b> é o fluxo de caixa
      livre de 12 meses dividido pelo valor de mercado dessas mesmas empresas: quanto o índice "rende" em caixa pelo preço atual.</p>
      <p class="sub">Fontes: SEC EDGAR (fluxo de caixa e ações em circulação), Yahoo Finance (cotações, não oficial).</p>`,
  },
  sp_divida: {
    titulo: "Endividamento do S&P 500",
    html: `<p>Soma da dívida líquida (empréstimos e financiamentos − caixa e aplicações) das empresas não financeiras, no fim de cada
      trimestre ou ano, e a relação dívida líquida ÷ EBITDA de 12 meses dessas empresas.</p>
      <p class="sub">Fonte: SEC EDGAR — balanços dos 10-K e 10-Q (XBRL).</p>`,
  },
  juros_bancos_centrais: {
    titulo: "Juros básicos dos bancos centrais",
    html: `<p>Taxa de política monetária de cada banco central (no Brasil, a Selic meta do Copom; nos EUA, o teto da banda dos Fed Funds;
      na Zona do Euro, a taxa de depósito do BCE), como cada um informa ao BIS. Os gráficos mostram a taxa em degraus: ela só muda
      nas reuniões de política monetária.</p>
      <p>Comparar o Brasil com outros emergentes (México, Chile, Colômbia, África do Sul, Índia…) mostra o diferencial de juros que atrai
      ou afasta o capital estrangeiro. A Turquia, com juro de dezenas de por cento, fica só na tabela para não achatar os gráficos.</p>
      <p class="sub">Fonte: BIS (Banco de Compensações Internacionais) — Central bank policy rates, série diária.</p>`,
  },
  juros_10a_paises: {
    titulo: "Juro de 10 anos por país",
    html: `<p>Rendimento médio no mês dos títulos do governo de 10 anos de cada país: a principal referência de custo de dinheiro de longo
      prazo e de risco de cada economia. Países cuja série parou de ser atualizada pela fonte ficam fora do gráfico.</p>
      <p class="sub">Fonte: OCDE — Key short-term economic indicators (juros de longo prazo, mensal).</p>`,
  },
  breakeven_eua: {
    titulo: "Inflação implícita de 10 anos (EUA)",
    html: `<p>Diferença entre o juro do Treasury nominal de 10 anos e o do TIPS de 10 anos (título protegido da inflação): é a inflação
      média que o mercado embute nos preços para os próximos 10 anos. Mesma ideia da inflação implícita do Tesouro Direto.</p>
      <p class="sub">Fonte: Tesouro dos EUA — curvas diárias nominal e real (cálculo: nominal − real, na mesma data).</p>`,
  },
  juros_euro_paises: {
    titulo: "Juro de 10 anos dos países da Zona do Euro",
    html: `<p>Rendimento médio no mês do título do governo de 10 anos de cada país, no critério que o BCE usa para medir a convergência
      dos juros entre os membros.</p>
      <p class="sub">Fonte: Banco Central Europeu — Long-term interest rate statistics for convergence purposes (IRS), mensal.</p>`,
  },
  spread_euro: {
    titulo: "Diferença de juros para a Alemanha",
    html: `<p>Juro de 10 anos de cada país menos o da Alemanha, a referência de menor risco da região. Quando esse diferencial (o "spread")
      dispara, o mercado está cobrando mais para financiar o país — foi o termômetro da crise do euro de 2011–2012.</p>
      <p class="sub">Fonte: Banco Central Europeu — Long-term interest rate statistics (IRS), mensal; cálculo: país − Alemanha.</p>`,
  },
  juros_china: {
    titulo: "Juros da China",
    html: `<p>Juro básico informado pelo Banco do Povo da China ao BIS e juros de mercado em médias mensais (interbancário de 3 meses e título
      do governo de 10 anos). Não há fonte oficial gratuita com a curva de juros diária da China; por isso os juros de mercado são mensais.</p>
      <p class="sub">Fontes: BIS — Central bank policy rates; OCDE — Key short-term economic indicators.</p>`,
  },
  fiscal_arrecadacao: {
    titulo: "Arrecadação federal por tributo",
    html: `<p>Tudo o que a União arrecada, separado por tributo: Imposto de Renda (pessoa física, empresas e retido na fonte),
      contribuição previdenciária, Cofins, PIS/Pasep, CSLL, IPI, impostos de importação e exportação, IOF e o que é administrado por
      outros órgãos. As barras somadas dão o total.</p>
      <p><b>Nominal</b> = valores correntes, como a Receita publica. <b>A preços de hoje</b> = cada mês corrigido pelo IPCA até o último mês
      disponível, para comparar anos diferentes sem o efeito da inflação. "Acumulado em 12 meses" tira a sazonalidade (o IR concentra
      pagamentos em março a maio, por exemplo).</p>
      <p class="sub">Fonte: Receita Federal — Arrecadação das receitas federais (dados abertos, por estado, somados para o Brasil); IPCA do IBGE pelo Banco Central (SGS 433).</p>`,
  },
  fiscal_arrecadacao_pib: {
    titulo: "Arrecadação federal em % do PIB e crescimento real",
    html: `<p>Arrecadação de 12 meses dividida pelo PIB de 12 meses (carga tributária federal) e o crescimento real: arrecadação dos
      últimos 12 meses a preços de hoje contra a dos 12 meses anteriores, também a preços de hoje.</p>
      <p class="sub">Fonte: Receita Federal — Arrecadação das receitas federais; Banco Central — PIB acumulado em 12 meses (SGS 4382) e IPCA (SGS 433).</p>`,
  },
  fiscal_tributos: {
    titulo: "Arrecadação federal por tributo — tabela",
    html: `<p>Valores do último mês publicado e dos últimos 12 meses, participação de cada tributo no total e crescimento real
      (12 meses a preços de hoje contra os 12 anteriores). O Imposto de Renda aparece também dividido em suas partes.</p>
      <p class="sub">Fonte: Receita Federal — Arrecadação das receitas federais (dados abertos); IPCA do IBGE pelo Banco Central.</p>`,
  },
  fiscal_receitas_rtn: {
    titulo: "Receita do Governo Central",
    html: `<p><b>Receita total</b> do Governo Central (Tesouro, Previdência e Banco Central) = receita líquida + transferências
      obrigatórias a estados e municípios (fundos de participação, royalties, salário-educação, Cide etc.). A <b>receita líquida</b>
      é o que fica com a União para pagar suas despesas.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais; PIB do Banco Central (SGS 4382).</p>`,
  },
  fiscal_nao_administradas: {
    titulo: "Receitas não administradas pela Receita Federal",
    html: `<p>Receitas da União que não são tributos: concessões e permissões (leilões de infraestrutura, petróleo, telecomunicações),
      dividendos das estatais, royalties e participações pela exploração de recursos naturais e demais receitas. Costumam oscilar
      bastante e ajudam a fechar o resultado em alguns anos.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais.</p>`,
  },
  fiscal_dividendos: {
    titulo: "Dividendos de estatais pagos à União",
    html: `<p>Dividendos e juros sobre capital próprio que as empresas controladas pela União pagaram ao Tesouro, por empresa, somados
      em 12 meses. Interessa ao acionista minoritário dessas empresas: mostra quanto o controlador depende desses pagamentos.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais.</p>`,
  },
  fiscal_fluxo: {
    titulo: "Caminho do dinheiro do Governo Central",
    html: `<p>De onde vem e para onde vai o dinheiro da União em 12 meses: os <b>tributos e demais receitas</b> formam a receita total;
      parte é <b>repassada a estados e municípios</b> (FPE, FPM e outros) e o que sobra é a <b>receita líquida</b>, que paga a despesa.
      Quando a despesa é maior, a diferença aparece como <b>déficit primário</b>, coberto com dívida nova; quando é menor, como superávit.
      Não inclui os juros da dívida (conceito primário, o das metas fiscais).</p>
      <p>Use o botão para ver em <b>R$ bilhões</b> (valores correntes) ou em <b>% do PIB</b> (comparável entre anos).
      O Tesouro não separa os impostos da Receita Federal no RTN: a receita administrada pela Receita é dividida pela participação
      de cada tributo na arrecadação da própria Receita Federal no período.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais; Receita Federal (arrecadação por tributo);
      PIB do Banco Central (SGS 4382).</p>`,
  },
  ipca_mapa: {
    titulo: "Mapa do IPCA",
    html: `<p>Cada retângulo grande é um <b>grupo</b> do IPCA e, dentro dele, os <b>itens</b>. O <b>tamanho</b> é o peso no índice
      (quanto aquilo pesa no orçamento das famílias) e a <b>cor</b> é a variação de preço: verde abaixo da meta, cinza perto dela,
      vermelho acima. Assim se vê de uma vez o que pesa e está subindo. Clique num item para abrir os subitens; o caminho no rodapé volta.</p>
      <p>Use o botão para ver a variação em <b>12 meses</b> ou <b>no mês</b>. A contribuição (no balão) é o peso vezes a variação.</p>
      <p class="sub">Fonte: IBGE — IPCA, SIDRA tabela 7060 (último mês divulgado).</p>`,
  },
  cpi_mapa: {
    titulo: "Mapa do CPI",
    html: `<p>Os grandes grupos do índice de preços ao consumidor dos EUA: o <b>tamanho</b> é o peso no índice e a <b>cor</b> é a
      variação de preço, com a meta de 2% do Fed como referência (verde abaixo, cinza perto, vermelho acima). Habitação, que inclui o
      aluguel imputado dos donos de imóvel, pesa mais de 40%. Clique em Alimentação para ver no domicílio e fora de casa.</p>
      <p>Os pesos são os de dezembro do BLS, atualizados até o mês pela variação de cada grupo. Os índices dos grupos são os
      dessazonalizados. O BLS não publicou o CPI de outubro de 2025 (paralisação do governo): quando a conta de 12 meses cai nesse mês,
      a base é a média de setembro e novembro.</p>
      <p class="sub">Fonte: BLS — CPI-U, banco de dados da 4UM; pesos: BLS, relative importance de dezembro de 2025.</p>`,
  },
  cpi_contribuicao: {
    titulo: "Contribuição para o CPI",
    html: `<p>Quantos pontos percentuais da inflação em 12 meses vieram de cada parte do índice (peso × variação). A visão
      <b>Energia, alimentos e núcleo</b> é a que o Fed acompanha: o núcleo de serviços (aluguel, seguros, saúde) é o mais persistente.
      A visão <b>Por grupo</b> usa os grandes grupos do BLS.</p>
      <p class="sub">Fonte: BLS — CPI-U, banco de dados da 4UM; pesos: BLS, relative importance de dezembro de 2025.</p>`,
  },
  credito_fluxo: {
    titulo: "Para onde vai o crédito",
    html: `<p>O saldo de crédito do sistema financeiro aberto em <b>pessoa física</b> e <b>jurídica</b>, depois em <b>recursos livres</b>
      (juros negociados com o banco) e <b>direcionados</b> (crédito com regras e fontes definidas em lei, como imobiliário, rural e BNDES),
      e por fim nas principais <b>modalidades</b>. "Outros" é a parte de cada grupo que não está nas modalidades acompanhadas.</p>
      <p>O cartão de crédito total inclui o rotativo. Use o botão para ver em R$ bilhões ou em % do saldo total.</p>
      <p class="sub">Fonte: Banco Central — Estatísticas monetárias e de crédito (SGS).</p>`,
  },
  credito_bolhas: {
    titulo: "Juros × inadimplência por modalidade",
    html: `<p>Cada bolha é uma modalidade de crédito: mais à direita, juros mais altos; mais acima, mais inadimplência
      (atrasos acima de 90 dias); maior a bolha, maior o saldo. Mostra onde está o risco: modalidades caras e com muito atraso
      (rotativo, cheque especial) ficam no alto à direita; as com garantia (imobiliário, consignado, BNDES) embaixo à esquerda.</p>
      <p>Os juros estão em escala logarítmica porque o rotativo do cartão passa de 400% ao ano.</p>
      <p class="sub">Fonte: Banco Central — Estatísticas monetárias e de crédito (SGS), último mês.</p>`,
  },
  fiscal_fluxo_eua: {
    titulo: "Caminho do dinheiro do governo federal dos EUA",
    html: `<p>De onde vem e para onde vai o dinheiro do governo federal americano em 12 meses: as <b>receitas por fonte</b>
      (imposto de renda das pessoas, contribuições previdenciárias sobre a folha, imposto das empresas, tarifas de importação…)
      formam a receita total, que paga a <b>despesa por função</b> (Social Security, Medicare, juros, saúde, defesa…).
      A diferença é o <b>déficit</b>, coberto com emissão de dívida nova.</p>
      <p>Diferente do gráfico do Brasil, <b>inclui os juros da dívida</b>, que já passam de US$ 1 trilhão por ano; não há a etapa de
      repasse a estados, porque o governo federal americano não reparte impostos como o FPE e o FPM. "Demais funções" soma as
      áreas menores e desconta as receitas compensatórias não distribuídas (que o Tesouro registra como despesa negativa).</p>
      <p>Use o botão para ver em <b>US$ bilhões</b> (valores correntes) ou em <b>% do PIB</b>.</p>
      <p class="sub">Fonte: Tesouro dos EUA — Monthly Treasury Statement, tabela 9 (Fiscal Data, api.fiscaldata.treasury.gov);
      PIB nominal: BEA via FRED (GDP), média dos quatro últimos trimestres.</p>`,
  },
  fiscal_despesa_grupos: {
    titulo: "Despesa do Governo Central por grupo",
    html: `<p>Despesa primária (sem juros) do Governo Central em 12 meses, nos grupos do Tesouro: <b>benefícios previdenciários</b>,
      <b>pessoal</b>, <b>outras obrigatórias</b> (BPC, abono e seguro-desemprego, precatórios, Fundeb, subsídios…), <b>obrigatórias com
      controle de fluxo</b> (Bolsa Família, parte de saúde e educação) e <b>discricionárias</b> do Executivo (o que o governo pode cortar).
      As barras somadas dão a despesa total.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais; PIB do Banco Central (SGS 4382).</p>`,
  },
  fiscal_resultado_central: {
    titulo: "Receita, despesa e resultado primário do Governo Central",
    html: `<p>Receita líquida e despesa total em 12 meses, em % do PIB, e o <b>resultado primário</b> (receita menos despesa, sem juros):
      positivo = superávit. É o conceito usado nas metas fiscais da União.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais; PIB do Banco Central (SGS 4382).</p>`,
  },
  fiscal_resultado_orgaos: {
    titulo: "Resultado primário do Governo Central por órgão",
    html: `<p>Resultado primário de 12 meses do Tesouro Nacional, da Previdência Social (contribuições menos benefícios do INSS)
      e do Banco Central. Positivo = superávit; a Previdência é deficitária e o Tesouro cobre a diferença.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais.</p>`,
  },
  fiscal_discricionarias: {
    titulo: "Despesas discricionárias por área",
    html: `<p>Gastos do Poder Executivo que não são obrigatórios por lei (custeio e investimento das áreas). São os primeiros a ser
      contingenciados quando a meta fiscal aperta.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais.</p>`,
  },
  fiscal_obrigatorias: {
    titulo: "Outras despesas obrigatórias",
    html: `<p>Despesas obrigatórias fora previdência e pessoal: BPC (benefício a idosos e pessoas com deficiência de baixa renda), abono
      salarial e seguro-desemprego, sentenças judiciais e precatórios, complemento da União ao Fundeb, subsídios, créditos
      extraordinários, compensação ao INSS pela desoneração da folha e demais.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais.</p>`,
  },
  fiscal_controle_fluxo: {
    titulo: "Obrigatórias com controle de fluxo",
    html: `<p>Despesas obrigatórias cujo ritmo de pagamento o Executivo programa ao longo do ano: Bolsa Família e parte das despesas
      de saúde e educação.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN), API Séries Temporais.</p>`,
  },
  fiscal_investimento: {
    titulo: "Investimento do governo federal",
    html: `<p>Investimento (obras e equipamentos) pago pelo governo federal em 12 meses, em reais e em % do PIB.</p>
      <p class="sub">Fonte: Tesouro Nacional — Resultado do Tesouro Nacional (RTN, item de memorando), API Séries Temporais; PIB do Banco Central (SGS 4382).</p>`,
  },
  fiscal_dlsp_esferas: {
    titulo: "Dívida líquida do setor público por esfera",
    html: `<p>Dívida líquida do setor público (dívidas menos ativos financeiros) dividida entre Governo Federal e Banco Central, estados,
      municípios e empresas estatais. As barras somadas dão a dívida líquida total; valor negativo = credor líquido.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Estatísticas fiscais (SGS 4503, 4507, 4508, 4509 e 4513).</p>`,
  },
  fiscal_dpf: {
    titulo: "Dívida Pública Federal em mercado",
    html: `<p>Estoque da Dívida Pública Federal em poder do mercado (fora da carteira do Banco Central), somado título a título pelo
      indexador: <b>Selic</b> (LFT), <b>prefixado</b> (LTN e NTN-F), <b>IPCA</b> (NTN-B), <b>IGP-M</b> (NTN-C), <b>câmbio</b> (dívida externa)
      e demais títulos e contratos. Em "% do estoque", a participação de cada um.</p>
      <p class="sub">Fonte: Tesouro Nacional — Estoque da Dívida Pública Federal (Tesouro Transparente, posição mensal desde set/2017).</p>`,
  },
  fiscal_dpf_vencimentos: {
    titulo: "Vencimentos da Dívida Pública Federal",
    html: `<p>Quanto do estoque em mercado vence em cada ano, pelo valor de hoje dos títulos. Muito vencimento concentrado num ano
      significa mais dívida para rolar de uma vez.</p>
      <p class="sub">Fonte: Tesouro Nacional — Estoque da Dívida Pública Federal (Tesouro Transparente).</p>`,
  },
  fiscal_dpf_12m: {
    titulo: "Dívida Pública Federal que vence em 12 meses",
    html: `<p>Parcela do estoque em mercado com vencimento nos 12 meses seguintes a cada mês: indicador de risco de refinanciamento
      acompanhado pelo próprio Tesouro.</p>
      <p class="sub">Fonte: Tesouro Nacional — Estoque da Dívida Pública Federal (Tesouro Transparente).</p>`,
  },
  fiscal_tesouro_direto: {
    titulo: "Estoque do Tesouro Direto",
    html: `<p>Quanto as pessoas físicas têm aplicado em títulos públicos pelo Tesouro Direto, por tipo de título, no fim de cada mês.</p>
      <p class="sub">Fonte: Tesouro Nacional — Estoque do Tesouro Direto (Tesouro Transparente).</p>`,
  },
  fiscal_estados: {
    titulo: "Dívida e gasto com pessoal dos estados",
    html: `<p><b>Dívida consolidada líquida</b> (dívida menos caixa e haveres) em % da <b>receita corrente líquida</b>: o limite do Senado
      para estados é 200%. <b>Pessoal do Poder Executivo</b> em % da receita corrente líquida: limite de 49% pela Lei de Responsabilidade
      Fiscal. No gráfico, os seis estados mais endividados (fim de cada ano e quadrimestres do ano corrente).</p>
      <p class="sub">Fonte: Tesouro Nacional — SICONFI, Relatório de Gestão Fiscal (anexos 1 e 2), API de dados abertos.</p>`,
  },
  fiscal_capitais: {
    titulo: "Dívida e gasto com pessoal das capitais",
    html: `<p>Mesmos indicadores dos estados para as capitais: dívida consolidada líquida em % da receita corrente líquida (limite de 120%
      para municípios) e pessoal do Poder Executivo em % da receita corrente líquida (limite de 54%).</p>
      <p class="sub">Fonte: Tesouro Nacional — SICONFI, Relatório de Gestão Fiscal (anexos 1 e 2), API de dados abertos.</p>`,
  },
  fiscal_prazo: {
    titulo: "Prazo médio da dívida mobiliária federal",
    html: `<p>Prazo médio, em meses, dos títulos do Tesouro Nacional em circulação: quanto maior, menos dívida vence a cada ano
      e menor o risco de refinanciamento.</p>
      <p class="sub">Fonte: Banco Central do Brasil — Dívida mobiliária federal, prazo médio dos títulos emitidos (SGS 10618).</p>`,
  },
  desemprego_br: {
    titulo: "Desemprego (PNAD Contínua)",
    html: `<p>Taxa de desocupação das pessoas de 14 anos ou mais, medida pelo <b>IBGE</b> na PNAD Contínua, pesquisa com domicílios
      em todo o país (padrão da OIT: quem procurou trabalho e não encontrou).</p>
      <p><b>Trimestre móvel:</b> cada ponto é a média de três meses (por exemplo, jul-ago-set), datado pelo último mês. Por isso a série
        é suave e não mostra um mês isolado. Não tem ajuste sazonal: compare com o mesmo trimestre de anos anteriores.</p>
      <p class="sub">Fonte: IBGE — PNAD Contínua, tabela 6381 do SIDRA (reserva: série 24369 do SGS do Banco Central).</p>`,
  },
  ibcbr: {
    titulo: "IBC-Br — Índice de Atividade Econômica do Banco Central",
    html: `<p>Indicador <b>mensal</b> criado pelo Banco Central para acompanhar a atividade antes de o PIB sair. Usa dados de
      agropecuária, indústria, serviços e impostos. É chamado de "prévia do PIB", mas não é igual a ele: a metodologia é mais
      simples e os números divergem com frequência.</p>
      <p>Barras: variação contra o mês anterior, com ajuste sazonal. Linha: acumulado em 12 meses (sem ajuste).
        Divulgação cerca de 45 dias depois do mês de referência.</p>
      <p class="sub">Fonte: Banco Central, séries 24363 e 24364 do SGS.</p>`,
  },
  selic: {
    titulo: "Selic e CDI",
    html: `<ul>
        <li><b>Selic meta:</b> taxa básica de juros, definida pelo <b>Copom</b> em 8 reuniões por ano (a cada ~45 dias). É o principal
          instrumento do Banco Central para levar a inflação à meta.</li>
        <li><b>Selic efetiva:</b> taxa média das operações de um dia entre instituições, lastreadas em títulos públicos; o Banco
          Central opera para mantê-la colada à meta.</li>
        <li><b>CDI:</b> taxa média dos empréstimos de um dia entre bancos (calculada pela B3). Anda praticamente junto da Selic e
          é a referência da renda fixa privada (CDB, debêntures, fundos).</li>
      </ul>
      <p class="sub">Fonte: Banco Central, séries 432 e 4389 do SGS.</p>`,
  },
  juro_real: {
    titulo: "Juro real ex-post",
    html: `<p>Quanto a Selic rende <b>acima da inflação</b> que já aconteceu: <code>(1 + Selic meta) ÷ (1 + IPCA 12 meses) − 1</code>.</p>
      <p>É "ex-post" porque usa a inflação passada. O juro real que o Banco Central olha para calibrar a política é o
        <b>ex-ante</b> (juro futuro contra a inflação esperada), que aparece na seção Juros na curva DI x IPCA e no Tesouro IPCA+.</p>
      <p class="sub">Fonte: Cálculo do site com a Selic meta (SGS 432) e o IPCA 12 meses (IBGE, SGS 433).</p>`,
  },
  cambio: {
    titulo: "Câmbio PTAX",
    html: `<p>Taxa de câmbio de referência calculada pelo <b>Banco Central</b>: média de 4 consultas feitas aos dealers de câmbio
      ao longo do dia. A PTAX de venda é a usada em contratos, balanços e na liquidação de derivativos.</p>
      <p class="sub">Fonte: Banco Central, séries 1 (dólar) e 21619 (euro) do SGS.</p>`,
  },
  focus: {
    titulo: "Boletim Focus",
    html: `<p>Pesquisa semanal do <b>Banco Central</b> com bancos, gestoras e consultorias. Cada gráfico mostra a
      <b>mediana</b> das projeções para cada ano, ao longo do tempo — dá para ver como as expectativas mudaram.</p>
      <p>Divulgado às segundas-feiras de manhã. Para a Selic, o valor é o esperado para o fim de cada ano.</p>
      <p class="sub">Fonte: Banco Central (API Olinda de expectativas de mercado).</p>`,
  },
  curva_di: {
    titulo: "Curva DI x Pré",
    html: `<p>Taxas de juros prefixadas que o mercado negocia para cada prazo, tiradas dos contratos de swap DI x Pré da
      <b>B3</b> (fim do dia). Indicam quanto o mercado espera de CDI médio até cada vencimento, mais um prêmio de risco.</p>
      <ul>
        <li>Curva <b>inclinada para cima</b>: mercado espera juros maiores à frente (ou pede mais prêmio no longo prazo).</li>
        <li>Curva <b>invertida</b>: mercado espera cortes da Selic.</li>
      </ul>
      <p>Prazos em anos de 252 dias úteis. As linhas comparam hoje com 1 semana, 1 mês, 6 meses e 1 ano atrás.</p>
      <p class="sub">Fonte: B3, arquivo "Taxas de Mercado para Swaps".</p>`,
  },
  di_ipca: {
    titulo: "Curva DI x IPCA (juro real)",
    html: `<p>Taxa <b>real</b> (acima do IPCA) negociada em swaps DI x IPCA na B3, para cada prazo. Junto com a curva prefixada,
      mostra quanto da taxa nominal é juro real e quanto é inflação esperada mais prêmio.</p>
      <p>Prazos curtos (menos de 3 meses) ficam de fora porque oscilam com o IPCA do mês corrente.</p>
      <p class="sub">Fonte: B3, arquivo "Taxas de Mercado para Swaps".</p>`,
  },
  tesouro_pre: {
    titulo: "Tesouro prefixado",
    html: `<p>Taxa de compra dos títulos prefixados no <b>Tesouro Direto</b>, por prazo até o vencimento. Usa o título sem cupom
      (LTN) e, nos prazos onde ele não existe, o título com juros semestrais (NTN-F).</p>
      <p class="sub">Fonte oficial: Tesouro Nacional (Tesouro Transparente), com 1 a 2 dias úteis de atraso; "último oficial" é a data de referência.</p>`,
  },
  tesouro_ipca: {
    titulo: "Tesouro IPCA+",
    html: `<p>Taxa <b>real</b> (acima do IPCA) dos títulos IPCA+ no Tesouro Direto, por prazo. Usa o título sem cupom
      (NTN-B Principal) e, nos prazos onde ele não existe, o título com juros semestrais (NTN-B).</p>
      <p class="sub">Fonte: Tesouro Nacional (Tesouro Transparente).</p>`,
  },
  inflacao_implicita: {
    titulo: "Inflação implícita",
    html: `<p>A inflação que <b>iguala</b> o retorno de um prefixado e de um IPCA+ de mesmo prazo:
      <code>(1 + taxa prefixada) ÷ (1 + taxa real) − 1</code>. Também chamada de breakeven.</p>
      <p>Não é exatamente a expectativa de inflação: inclui um prêmio pelo risco de a inflação surpreender e diferenças de liquidez
        entre os títulos.</p>
      <p>Calculada em cada vencimento do IPCA+ e de cada prefixado dentro da faixa de prazos em que existem os dois tipos de título
        (a outra curva é interpolada linearmente nesse prazo, sem extrapolar). Antes do IPCA+ mais curto e depois do prefixado mais
        longo (hoje cerca de 10 anos) não há como calcular.</p>
      <p class="sub">Fonte: Cálculo do site com as taxas oficiais do Tesouro Direto (Tesouro Transparente).</p>`,
  },
  vertices: {
    titulo: "Taxas DI por prazo",
    html: `<p>Taxas da curva DI (prefixada e real) em prazos fixos, interpoladas linearmente entre os vértices negociados.
      Facilita comparar a mesma maturidade em datas diferentes.</p>
      <p class="sub">Fonte: B3, arquivo "Taxas de Mercado para Swaps"; interpolação do site.</p>`,
  },
  titulos: {
    titulo: "Títulos do Tesouro Direto",
    html: `<h4>Os títulos</h4>
      <ul>
        <li><b>Prefixado (LTN)</b> e <b>Prefixado com juros semestrais (NTN-F):</b> taxa fixa definida na compra.</li>
        <li><b>IPCA+ (NTN-B Principal)</b> e <b>IPCA+ com juros semestrais (NTN-B):</b> IPCA mais uma taxa real.</li>
        <li><b>Selic (LFT):</b> acompanha a Selic; a taxa mostrada é o ágio ou deságio sobre ela.</li>
        <li><b>Renda+ e Educa+:</b> IPCA+ com pagamento em parcelas mensais a partir de uma data (aposentadoria ou estudos).</li>
        <li><b>IGP-M+ com juros semestrais (NTN-C):</b> IGP-M mais uma taxa real.</li>
      </ul>
      <p>PU = preço unitário. Variação em pontos-base (1 bp = 0,01 ponto percentual): taxa subindo = preço caindo.</p>
      <h4>O botão de referência</h4>
      <ul>
        <li><b>Oficial (data base):</b> taxa e preço de compra da manhã da data de referência, nos dados abertos do Tesouro Nacional.
          Publicados com 1 a 2 dias úteis de atraso — por isso a data aparece no botão. A variação compara com a curva de 1 semana antes.</li>
        <li><b>Tempo real (não oficial):</b> as taxas que o site do Tesouro Direto pratica agora, repreçadas ao longo do dia.
          Lidas de um endereço interno do site, sem documentação nem garantia; cada taxa só é publicada se o preço for positivo e
          ficar a no máximo 1 ponto percentual da última taxa oficial. Atualizado 3 vezes por dia útil. "vs. oficial" compara com a data base.</li>
      </ul>
      <p>O histórico que abre ao clicar num título é sempre o oficial.</p>
      <p class="sub">Fontes: oficial — Tesouro Nacional, dados abertos do Tesouro Transparente (Preço e Taxa do Tesouro Direto);
        tempo real — site do Tesouro Direto (não oficial).</p>`,
  },
  ust_curva: {
    titulo: "Curva de Treasuries (EUA)",
    html: `<p>Rendimento dos títulos do Tesouro americano por prazo, de 1 mês a 30 anos (curva "par", calculada pelo próprio
      <b>Tesouro dos EUA</b> no fechamento de cada dia útil). É a referência de juros livre de risco do mundo.</p>
      <p>As linhas comparam hoje com 1 semana, 1 mês, 6 meses e 1 ano atrás. Curva invertida (curto acima do longo) costuma indicar
        expectativa de cortes de juros e, historicamente, antecedeu recessões.</p>
      <p class="sub">Fonte: U.S. Department of the Treasury — Daily Treasury Par Yield Curve Rates.</p>`,
  },
  ust_real: {
    titulo: "Curva real (TIPS)",
    html: `<p>Juro <b>acima da inflação</b> dos títulos americanos indexados ao CPI (TIPS), de 5 a 30 anos. A diferença entre a curva
      nominal e a real no mesmo prazo é a inflação implícita americana (breakeven).</p>
      <p class="sub">Fonte: U.S. Department of the Treasury — Daily Treasury Par Real Yield Curve Rates.</p>`,
  },
  ust_hist: {
    titulo: "Treasuries ao longo do tempo",
    html: `<p>Histórico diário dos prazos de 2, 10 e 30 anos e do 10 anos real (TIPS). A <b>inclinação 10a − 2a</b> é a diferença entre
      o 10 e o 2 anos: negativa = curva invertida.</p>
      <p class="sub">Fonte: U.S. Department of the Treasury — Daily Treasury Par Yield Curve Rates.</p>`,
  },
  fed_funds: {
    titulo: "Fed Funds e SOFR",
    html: `<ul>
        <li><b>Meta dos Fed Funds:</b> banda definida pelo FOMC (8 reuniões por ano) para os empréstimos de um dia entre bancos.</li>
        <li><b>EFFR:</b> taxa efetiva desses empréstimos, calculada pelo Fed de Nova York; fica dentro da banda.</li>
        <li><b>SOFR:</b> taxa de um dia com lastro em Treasuries (compromissadas); substituiu a Libor como referência em dólar.</li>
      </ul><p class="sub">Fonte: Federal Reserve Bank of New York (API oficial de taxas de referência).</p>`,
  },
  bce_juros: {
    titulo: "BCE: taxas de depósito e de refinanciamento e €STR",
    html: `<ul>
        <li><b>Taxa de depósito:</b> a taxa básica da Zona do Euro na prática — quanto os bancos recebem ao deixar recursos no BCE.</li>
        <li><b>Refinanciamento (MRO):</b> taxa das operações principais em que o BCE empresta aos bancos por uma semana; desde 2024 fica
          0,15 ponto acima da taxa de depósito.</li>
        <li><b>€STR:</b> taxa média dos empréstimos de um dia sem garantia entre bancos da Zona do Euro, calculada pelo BCE.</li>
      </ul><p class="sub">Fonte: Banco Central Europeu (ECB Data Portal, API oficial).</p>`,
  },
  curva_euro: {
    titulo: "Curva de juros da Zona do Euro (AAA)",
    html: `<p>Curva estimada pelo <b>BCE</b> a partir dos títulos de governos da Zona do Euro com nota AAA (como Alemanha e Holanda):
      taxas à vista por prazo. É a referência de juros longos em euro, comparável à curva de Treasuries.</p>
      <p class="sub">Fonte: Banco Central Europeu (ECB Data Portal, yield curves).</p>`,
  },
  pib_eua: {
    titulo: "PIB dos EUA",
    html: `<p>Produto interno bruto real (descontada a inflação) calculado pelo <b>BEA</b>. Os EUA divulgam a variação do trimestre contra o
      anterior <b>anualizada</b> (o ritmo do trimestre projetado para um ano inteiro) — por isso os números parecem maiores que os do
      Brasil e da Europa, que mostram a variação tri/tri simples. A linha mostra o crescimento contra o mesmo trimestre do ano anterior.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), séries A191RL1Q225SBEA e GDPC1 do BEA.</p>`,
  },
  producao_eua: {
    titulo: "Produção industrial dos EUA",
    html: `<p>Índice de produção da indústria (transformação, mineração e energia elétrica e gás), calculado pelo <b>Federal Reserve</b>,
      com ajuste sazonal. Barras: variação no mês; linha: variação em 12 meses.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), série INDPRO do Federal Reserve.</p>`,
  },
  varejo_eua: {
    titulo: "Vendas no varejo dos EUA",
    html: `<p>Vendas do varejo e de serviços de alimentação, em dólares correntes (<b>nominal</b>, sem descontar a inflação), com ajuste
      sazonal, apuradas pelo <b>Census Bureau</b>. Barras: variação no mês; linha: variação em 12 meses.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), série RSAFS do Census Bureau.</p>`,
  },
  confianca_eua: {
    titulo: "Confiança do consumidor (Michigan)",
    html: `<p>Índice de sentimento do consumidor da <b>Universidade de Michigan</b> (base 100 = 1º tri de 1966), a partir de entrevistas
      mensais sobre finanças pessoais e expectativas para a economia. Abaixo de 80 costuma indicar pessimismo.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), série UMCSENT da Universidade de Michigan.</p>`,
  },
  pce_eua: {
    titulo: "Inflação do PCE",
    html: `<p>Índice de preços dos gastos de consumo pessoal (<b>PCE</b>), calculado pelo <b>BEA</b>. É a medida que o <b>Fed usa na meta de
      2%</b>. Difere do CPI porque cobre mais gastos (inclusive os pagos por terceiros, como planos de saúde), tem pesos que mudam com o
      consumo e dá menos peso a aluguel — por isso costuma ficar abaixo do CPI. O núcleo exclui alimentos e energia.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), séries PCEPI e PCEPILFE do BEA.</p>`,
  },
  juro_real_eua: {
    titulo: "Juro real ex-post nos EUA",
    html: `<p>Teto da banda do Fed Funds vigente no fim de cada mês descontado da inflação dos 12 meses anteriores:
      <code>(1 + juro) ÷ (1 + inflação) − 1</code>, pelo CPI e pelo núcleo do PCE (a medida preferida do Fed).</p>
      <p class="sub">Fonte: cálculo do site com dados do Fed de Nova York, BLS e FRED.</p>`,
  },
  producao_euro: {
    titulo: "Produção industrial da Zona do Euro",
    html: `<p>Volume de produção da indústria (extrativa, transformação e energia; sem construção). Barras: variação no mês com ajuste sazonal;
      linha: 12 meses, ajustada por dias úteis.</p>
      <p class="sub">Fonte: Eurostat, tabela sts_inpr_m (EA21).</p>`,
  },
  varejo_euro: {
    titulo: "Vendas no varejo da Zona do Euro",
    html: `<p>Volume (descontada a inflação) das vendas do comércio varejista, exceto veículos. Barras: variação no mês com ajuste sazonal;
      linha: 12 meses, ajustada por dias úteis.</p>
      <p class="sub">Fonte: Eurostat, tabela sts_trtu_m (EA21).</p>`,
  },
  juro_real_euro: {
    titulo: "Juro real ex-post na Zona do Euro",
    html: `<p>Taxa de depósito do BCE (a taxa de referência da política monetária desde 2019) vigente no fim de cada mês descontada da
      inflação (HICP) dos 12 meses anteriores: <code>(1 + juro) ÷ (1 + inflação) − 1</code>.</p>
      <p class="sub">Fonte: cálculo do site com dados do BCE e do Eurostat.</p>`,
  },
  empresas_mundo: {
    titulo: "Empresas do S&P 500",
    html: `<p>As cerca de 500 maiores empresas listadas nos EUA, pela carteira diária do <b>SPY</b> (fundo da State Street que replica o S&P 500 —
      a lista oficial do índice é paga). Demonstrações e indicadores vêm dos dados XBRL que cada empresa entrega à <b>SEC</b> nos relatórios 10-K
      (anual) e 10-Q (trimestral); cotações do Yahoo Finance (não oficial). Valores em US$; indicadores pelos últimos 12 meses.</p>
      <p class="sub">Fontes: SEC EDGAR (companyfacts e submissions), State Street SPDR (carteira do SPY), Yahoo Finance.</p>`,
  },
  documentos_sec: {
    titulo: "Documentos entregues à SEC",
    html: `<p><b>8-K:</b> comunicado de fato relevante, com os itens informados pela empresa (ex.: 2.02 = resultado do período, 1.01 = contrato
      relevante, 5.02 = mudança de diretores, 8.01 = outros eventos). <b>10-K:</b> relatório anual auditado. <b>10-Q:</b> relatório trimestral.
      <b>DEF 14A:</b> convocação da assembleia anual.</p>
      <p class="sub">Fonte: SEC EDGAR (submissions), com link para cada documento.</p>`,
  },
  demonstracoes_sec: {
    titulo: "Demonstrações como divulgadas à SEC",
    html: `<p>Demonstração do resultado, balanço e fluxo de caixa do último 10-K (anual, com 3 anos de resultado e 2 de balanço) ou do último 10-Q
      (trimestral, com o trimestre e o acumulado do ano), exatamente com as linhas, os nomes e a abertura que a empresa divulgou — em inglês, pelo
      plano de contas americano (US-GAAP). A análise vertical (AV) usa a receita total na DRE e o ativo total no balanço.</p>
      <p class="sub">Fonte: SEC EDGAR — tabelas que a SEC gera a partir do XBRL de cada relatório ("Financial Report").</p>`,
  },
  dividendos_mundo: {
    titulo: "Dividendos e recompras",
    html: `<p>Nos EUA, boa parte do retorno ao acionista vem de <b>recompras de ações</b>, além dos dividendos. As barras somam os dois, pelo caixa
      efetivamente pago no exercício (demonstração do fluxo de caixa); a linha mostra o payout (dividendos ÷ lucro). O dividendo por ação é o
      declarado no exercício.</p>
      <p class="sub">Fonte: SEC EDGAR (XBRL dos 10-K).</p>`,
  },
  pib_china: {
    titulo: "PIB da China",
    html: `<p>Crescimento real do PIB chinês: contra o mesmo trimestre do ano anterior (o número que o governo divulga e compara com a meta
      anual, ~5%) e tri/tri com ajuste sazonal. Os dados são do <b>NBS</b> (escritório de estatísticas da China), repassados à OCDE.</p>
      <p class="sub">Fonte: OCDE, Key Short-Term Economic Indicators (dados do NBS).</p>`,
  },
  descontinuada_china: {
    titulo: "Séries da China sem continuidade",
    html: `<p><b>Valor adicionado da indústria</b> (produção industrial) e <b>vendas no varejo</b>: variação contra o mesmo mês do ano anterior.
      <b>Desemprego urbano:</b> pesquisa do NBS nas cidades (total e jovens de 16 a 24 anos).</p>
      <p>Estas séries vêm do <b>espelho gratuito</b> dos dados do NBS mantido pelo DBnomics, que guarda só os últimos 13 meses e
      <b>parou de atualizar em fevereiro de 2026</b>. O site oficial do NBS bloqueia acesso automatizado e a OCDE não repassa essas séries
      de forma estável. Em janeiro e fevereiro o NBS divulga só o acumulado dos dois meses.</p>
      <p class="sub">Fonte: NBS (Escritório Nacional de Estatísticas da China), via DBnomics — série interrompida.</p>`,
  },
  comercio_china: {
    titulo: "Comércio exterior da China",
    html: `<p>Variação em 12 meses do valor, em dólares, das exportações e importações de mercadorias — termômetro da demanda externa pela
      indústria chinesa e da demanda chinesa por commodities (minério, petróleo, soja).</p>
      <p class="sub">Fonte: OCDE, Key Short-Term Economic Indicators (dados da alfândega chinesa).</p>`,
  },
  antecedente_china: {
    titulo: "Indicador antecedente e confiança — China",
    html: `<p><b>Indicador antecedente composto (OCDE):</b> antecipa em 6 a 9 meses as viradas do ciclo; acima de 100 e subindo indica
      crescimento acima da tendência. <b>Confiança:</b> pesquisas com consumidores (índice) e empresas (saldo de respostas).</p>
      <p class="sub">Fonte: OCDE, Key Short-Term Economic Indicators.</p>`,
  },
  cpi_china: {
    titulo: "Inflação ao consumidor da China",
    html: `<p>Índice de preços ao consumidor (CPI) calculado pelo NBS. A meta informal do governo é de cerca de 3% ao ano; nos últimos anos a
      China conviveu com inflação perto de zero (risco de deflação).</p>
      <p class="sub">Fonte: OCDE, Key Short-Term Economic Indicators (dados do NBS).</p>`,
  },
  juros_china: {
    titulo: "Juros na China",
    html: `<p><b>Curto prazo:</b> taxa interbancária de 3 meses. <b>Longo prazo:</b> rendimento do título do governo de 10 anos.
      O Banco do Povo da China usa várias taxas (LPR, 7-day reverse repo), que não têm série oficial gratuita em dia; estas mostram a direção
      da política monetária.</p>
      <p class="sub">Fonte: OCDE, Key Short-Term Economic Indicators.</p>`,
  },
  cambio_china: {
    titulo: "Câmbio — yuan por dólar",
    html: `<p>Média mensal de yuans (CNY) por dólar. Subindo = yuan se desvalorizando.</p>
      <p class="sub">Fonte: OCDE, Key Short-Term Economic Indicators.</p>`,
  },
  global_fmi: {
    titulo: "Indicadores globais (FMI)",
    html: `<p>Dados anuais do <b>World Economic Outlook</b> do FMI para os principais países, com <b>projeções</b> para o ano corrente e os
      próximos (revistas em abril e outubro). Crescimento do PIB real, inflação média do ano, desemprego, dívida bruta e resultado nominal do
      governo (% do PIB) e saldo em conta corrente (% do PIB). Mundo, avançadas e emergentes são agregados do próprio FMI.</p>
      <p>Os botões <b>Desenvolvidos</b> e <b>Em desenvolvimento</b> tiram ou recolocam no gráfico os países de cada grupo (emergentes em linha
      tracejada); clicar no nome de um país na legenda tira só ele — útil, por exemplo, para esconder a inflação da Argentina e da Turquia,
      que achata as demais. A Coreia do Sul está entre os emergentes, como nos índices de mercado; o FMI a classifica como economia avançada.</p>
      <p class="sub">Fonte: FMI, World Economic Outlook (DataMapper API).</p>`,
  },
  acoes_eua: {
    titulo: "Bolsas americanas",
    html: `<p><b>S&P 500:</b> as 500 maiores empresas dos EUA. <b>Nasdaq Composite:</b> todas as ações da Nasdaq, com peso grande de tecnologia.
      Pontos no fechamento diário, sem dividendos.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), séries SP500 (S&P Dow Jones Indices, só 10 anos) e NASDAQCOM.</p>`,
  },
  vix: {
    titulo: "VIX",
    html: `<p>Volatilidade que o mercado de opções espera para o S&P 500 nos próximos 30 dias (% ao ano). Acima de 30 costuma indicar estresse;
      abaixo de 15, calmaria.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), série VIXCLS da Cboe.</p>`,
  },
  petroleo: {
    titulo: "Petróleo Brent e WTI",
    html: `<p><b>Brent:</b> referência do Mar do Norte, usada pela Petrobras e pela maior parte do mundo. <b>WTI:</b> referência dos EUA.
      Preço à vista diário em dólares por barril.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), séries DCOILBRENTEU e DCOILWTICO da EIA (Departamento de Energia dos EUA).</p>`,
  },
  commodities: {
    titulo: "Commodities (Banco Mundial)",
    html: `<p>Preços médios mensais em dólares das principais commodities, compilados pelo <b>Banco Mundial</b> ("Pink Sheet"), com o mesmo
      critério desde 1960. Úteis para acompanhar o que importa para as exportadoras da B3: minério de ferro (Vale), petróleo (Petrobras),
      soja e milho (agronegócio), café e açúcar. Celulose não faz parte da base.</p>
      <p class="sub">Fonte: Banco Mundial, Commodity Price Data (Pink Sheet), mensal.</p>`,
  },
  dolar_global: {
    titulo: "Dólar global",
    html: `<p>Índice amplo do dólar calculado pelo <b>Federal Reserve</b>: valor do dólar contra as moedas dos principais parceiros comerciais
      dos EUA, ponderado pelo comércio (jan/2006 = 100). Subindo = dólar se fortalecendo no mundo.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), série DTWEXBGS do Federal Reserve.</p>`,
  },
  spreads_credito: {
    titulo: "Spreads de crédito",
    html: `<p>Prêmio, em pontos percentuais, que as empresas americanas pagam acima dos Treasuries: <b>high yield</b> (empresas com nota abaixo de
      grau de investimento) e <b>grau de investimento</b>. Abrem em momentos de estresse e fecham quando o apetite por risco aumenta.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), índices ICE BofA (BAMLH0A0HYM2 e BAMLC0A0CM).</p>`,
  },
  bitcoin: {
    titulo: "Bitcoin",
    html: `<p>Preço do bitcoin em dólares na Coinbase, diário.</p>
      <p class="sub">Fonte: FRED (Fed de St. Louis), série CBBTCUSD da Coinbase.</p>`,
  },
  cpi_eua: {
    titulo: "CPI — inflação ao consumidor dos EUA",
    html: `<p>Índice de preços ao consumidor urbano (CPI-U), calculado pelo <b>BLS</b>. O <b>núcleo</b> exclui alimentos e energia.
      O Fed persegue 2% ao ano, mas medido pelo PCE (deflator do consumo), que costuma ficar um pouco abaixo do CPI.</p>
      <p>Barras: variação mensal com ajuste sazonal. Linhas: acumulado em 12 meses (sem ajuste).</p>
      <p class="sub">Fonte: U.S. Bureau of Labor Statistics (API oficial), séries CUUR0000SA0, CUUR0000SA0L1E, CUSR0000SA0 e CUSR0000SA0L1E.</p>`,
  },
  emprego_eua: {
    titulo: "Payroll e desemprego (EUA)",
    html: `<ul>
        <li><b>Payroll:</b> vagas formais criadas no mês fora do setor agrícola (pesquisa com empresas), em milhares. Sai na primeira
          sexta-feira do mês, no relatório Employment Situation, e é revisado nos dois meses seguintes.</li>
        <li><b>Desemprego:</b> taxa da pesquisa com domicílios, com ajuste sazonal.</li>
      </ul><p class="sub">Fonte: U.S. Bureau of Labor Statistics (séries CES0000000001 e LNS14000000).</p>`,
  },
  hicp: {
    titulo: "HICP — inflação da Zona do Euro",
    html: `<p>Índice Harmonizado de Preços ao Consumidor, calculado pelo <b>Eurostat</b> com a mesma metodologia em todos os países.
      É a medida da meta de 2% do BCE. O <b>núcleo</b> exclui energia, alimentos, álcool e fumo.</p>
      <p>Desde 2026 o HICP usa a nova classificação de consumo (ECOICOP ver. 2); a série inclui o histórico recalculado.</p>
      <p class="sub">Fonte: Eurostat (prc_hicp_minr).</p>`,
  },
  desemprego_euro: {
    titulo: "Desemprego na Zona do Euro",
    html: `<p>Taxa de desemprego com ajuste sazonal, padrão da OIT, para os 21 países da Zona do Euro (com a Bulgária, desde 2026).</p>
      <p class="sub">Fonte: Eurostat (une_rt_m).</p>`,
  },
  pib_euro: {
    titulo: "PIB da Zona do Euro",
    html: `<p>Crescimento real do PIB: barras contra o trimestre anterior (com ajuste sazonal) e linha contra o mesmo trimestre do ano anterior.</p>
      <p class="sub">Fonte: Eurostat (namq_10_gdp).</p>`,
  },
  juros_mundo: {
    titulo: "Juros básicos comparados",
    html: `<ul>
        <li><b>Selic meta</b> (Copom, Banco Central do Brasil).</li>
        <li><b>Fed Funds</b>: o Fed define uma banda de 0,25 ponto; o gráfico usa o teto da banda.</li>
        <li><b>BCE</b>: taxa de depósito, a que na prática ancora os juros de curto prazo na Zona do Euro.</li>
      </ul>
      <p>O <b>diferencial</b> (Selic menos a taxa de fora) é o "carry": quanto mais alto, maior o atrativo de aplicar em reais —
        com o risco de câmbio e de crédito do Brasil.</p>
      <p class="sub">Fontes: Banco Central (SGS), Fed de Nova York, BCE.</p>`,
  },
  juro_real_mundo: {
    titulo: "Juro real ex-post comparado",
    html: `<p>Para cada país, a taxa básica vigente no fim do mês descontada da inflação acumulada em 12 meses:
      <code>(1 + taxa básica) ÷ (1 + inflação 12m) − 1</code>. Mostra quão apertada está a política monetária em cada lugar,
      olhando para a inflação que já aconteceu.</p>
      <p class="sub">Brasil: Selic e IPCA. EUA: teto dos Fed Funds e CPI. Zona do Euro: depósito do BCE e HICP.</p>
      <p class="sub">Fonte: Cálculo do site com Banco Central (Selic, IPCA), Fed de Nova York (Fed Funds), BLS (CPI), BCE (depósito) e Eurostat (HICP).</p>`,
  },
  curvas_mundo: {
    titulo: "Curvas de juros comparadas",
    html: `<ul>
        <li><b>Brasil:</b> curva DI x Pré da B3 (até 10 anos), fim do dia.</li>
        <li><b>EUA:</b> curva par de Treasuries do Tesouro americano (até 30 anos).</li>
        <li><b>Zona do Euro:</b> curva à vista dos títulos AAA estimada pelo BCE (até 30 anos).</li>
      </ul>
      <p>As três são nominais, cada uma na sua moeda. As datas de referência aparecem na legenda.</p>
      <p class="sub">Fonte: B3 (DI x Pré), U.S. Department of the Treasury (Treasuries) e Banco Central Europeu (curva AAA).</p>`,
  },
  pib_nominal_mundo: {
    titulo: "PIB nominal em US$",
    html: `<p>Tamanho de cada economia em dólares correntes, por ano, segundo o World Economic Outlook do FMI (indicador NGDPD). Os anos a partir do corrente são projeções do FMI.</p>
      <p><b>Per capita</b> (botão): PIB em dólares correntes dividido pela população, também do FMI (indicador NGDPDPC). Mostra o nível de renda média de cada país, e não o tamanho da economia.</p>
      <p>Como é em dólar corrente, a variação do câmbio também mexe no valor.</p>
      <p>Fonte: FMI, World Economic Outlook (API DataMapper).</p>`,
  },
  historico_ajustes: {
    titulo: "Histórico de ajustes",
    html: `<p>Mostra, para esta empresa, tudo o que foi feito para os números ficarem iguais ao que ela divulgou à CVM:</p>
      <ul><li><b>Ajustes aplicados</b>: correções automáticas do pipeline (escala marcada errada no envio, individual no lugar de consolidado zerado, 4º trimestre
        calculado com o ano e os 9 meses do mesmo conjunto de documentos quando há reapresentação, reenvio com erro descartado).</li>
      <li><b>Pontos do validador</b>: checagens automáticas sem IA; quando um ponto já foi examinado, aparece o motivo (por exemplo, "igual à fonte").</li>
      <li><b>Conferências manuais</b>: números conferidos contra o ITR/DFP publicado no RI da empresa.</li></ul>
      <p>Não se usam números "ajustados" de release (EBITDA ajustado, lucro recorrente): só o que está no ITR/DFP.</p>`,
  },
  inflacao_mundo: {
    titulo: "Inflação comparada",
    html: `<ul>
        <li><b>Brasil:</b> IPCA (IBGE), meta contínua de 3%; núcleos = média dos 5 núcleos do Banco Central.</li>
        <li><b>EUA:</b> CPI (BLS). O Fed persegue 2% medido pelo PCE, que costuma ficar um pouco abaixo do CPI; núcleo sem alimentos e energia.</li>
        <li><b>Zona do Euro:</b> HICP (Eurostat), meta de 2% do BCE; núcleo sem energia, alimentos, álcool e fumo.</li>
      </ul>
      <p>"Distância da meta" = inflação em 12 meses menos a meta de cada banco central (para os EUA, 2% aplicado ao CPI, como aproximação).</p>
      <p class="sub">Fonte: IBGE e Banco Central (IPCA e núcleos), U.S. Bureau of Labor Statistics (CPI) e Eurostat (HICP).</p>`,
  },
  pib_mundo: {
    titulo: "PIB comparado",
    html: `<p>Crescimento real contra um ano antes. Brasil: acumulado em 4 trimestres contra os 4 anteriores (IBGE).
      Zona do Euro: trimestre contra o mesmo trimestre do ano anterior (Eurostat). EUA entram quando houver a chave do FRED.</p>
      <p class="sub">Fonte: IBGE (via SGS do Banco Central) e Eurostat (namq_10_gdp).</p>`,
  },
  desemprego_mundo: {
    titulo: "Desemprego comparado",
    html: `<p>Taxas com ajuste sazonal: EUA (BLS) e Zona do Euro (Eurostat). O desemprego do Brasil (PNAD Contínua, IBGE) entra em seguida.
      As metodologias são próximas (padrão da OIT), mas não idênticas.</p>
      <p class="sub">Fonte: U.S. Bureau of Labor Statistics (LNS14000000), Eurostat (une_rt_m) e IBGE (PNAD Contínua, tabela 6381).</p>`,
  },
  eleicoes: {
    titulo: "Eleições — Presidente",
    html: `<p>Resultado oficial da eleição presidencial, nos arquivos públicos de divulgação do <b>Tribunal Superior Eleitoral</b>.
      Durante a apuração o TSE atualiza os arquivos; o cartão "apurado" mostra o % de seções já totalizadas.</p>
      <ul>
        <li><b>% válidos:</b> votos do candidato ÷ votos válidos (sem brancos e nulos) — é o critério da Constituição para vencer.</li>
        <li><b>2º turno:</b> quando ninguém passa de 50% dos válidos no 1º turno, os dois mais votados disputam o 2º.</li>
        <li><b>Por estado:</b> o mais votado e o segundo colocado em cada UF.</li>
        <li><b>Mapa:</b> a cor de cada estado mostra a diferença, em pontos percentuais dos votos válidos, entre os dois primeiros
          colocados do turno mais recente; quanto mais forte a cor, maior a vantagem. Os botões trocam entre o 2º e o 1º turno.</li>
      </ul>
      <p>Pesquisas eleitorais não entram: o TSE registra as pesquisas, mas os números são divulgados pelos institutos.</p>
      <p><b>Quando aparece:</b> a aba entra sozinha em ano de eleição federal (pelo calendário do TSE) e sai 15 dias depois
        da última votação.</p>
      <p class="sub">Fonte: TSE — Divulgação de Resultados (resultados.tse.jus.br).</p>`,
  },
  calendario_resultados: {
    titulo: "Calendário de resultados",
    html: `<p>Quando cada empresa da lista deve divulgar o próximo balanço (ITR trimestral ou DFP anual).</p>
      <ul>
        <li><b>Prazo legal:</b> ITR até 45 dias depois do fim do trimestre; DFP até 3 meses depois do fim do exercício.</li>
        <li><b>Data estimada ("est."):</b> a data em que a empresa entregou o mesmo período no ano anterior, um ano depois (mesmo dia
          da semana) e limitada ao prazo legal. Empresas costumam repetir o calendário, mas a data oficial é a que cada uma anuncia
          no seu calendário de eventos corporativos.</li>
        <li><b>Atrasado:</b> o prazo legal passou e a entrega ainda não aparece na CVM.</li>
      </ul>
      <p class="sub">Fonte: CVM — índice de documentos ITR e DFP dos dados abertos (data de entrega de cada documento); estimativa do site.</p>`,
  },
  ifdata: {
    titulo: "IF.data — dados das instituições financeiras",
    html: `<p>Relatórios trimestrais que o <b>Banco Central</b> publica para cada instituição supervisionada: resumo, balanço, DRE,
      capital e carteira de crédito. Os números são do <b>conglomerado prudencial</b> (o grupo que o BC supervisiona como um todo)
      ou da instituição independente — podem diferir um pouco do balanço consolidado em IFRS que o banco publica.</p>
      <ul>
        <li><b>Segmento (S1 a S5):</b> enquadramento prudencial pelo porte em relação ao PIB e pela atuação internacional; S1 são os maiores.
          Quando o cadastro do BC traz o segmento em branco (caso do Bradesco), o site o calcula pela regra da Resolução 4.553 com a exposição
          total e os ativos no exterior do relatório de Segmentação, e marca "seg. calculado".</li>
        <li><b>Tipo:</b> banco comercial/múltiplo, de investimento, de desenvolvimento, não bancária de crédito, mercado de capitais ou instituição de pagamento.</li>
        <li><b>Layout novo desde 2025:</b> com a Resolução CMN 4.966, o plano de contas mudou; o detalhe vem desde o 1º tri de 2025 e o
          histórico longo (desde 2015) fica com as linhas que existem nos dois layouts.</li>
        <li><b>Resultado:</b> o BC informa o trimestre em março e setembro e o semestre em junho e dezembro; o site separa o 2º e o 4º trimestres.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data (API Olinda), dados oficiais.</p>`,
  },
  ifdata_4966: {
    titulo: "O que mudou em 2025: Resolução CMN 4.966",
    html: `<p>Em <b>1º de janeiro de 2025</b> entrou em vigor a <b>Resolução CMN 4.966/2021</b>, complementada pela <b>Resolução BCB 352/2023</b>.
      Ela aproxima a contabilidade dos bancos brasileiros do padrão internacional <b>IFRS 9</b>. Como as regras mudaram, o Banco Central
      reorganizou o IF.data: os relatórios a partir da data-base de março de 2025 têm outro formato, e por isso o site mostra o
      detalhe das demonstrações e das carteiras só desde o 1º trimestre de 2025.</p>
      <h4>Principais mudanças</h4>
      <ul>
        <li><b>Provisão por perda esperada:</b> antes (Resolução 2.682), o banco classificava cada operação em níveis de risco de AA a H,
          com provisão mínima por nível — um modelo de perda <i>incorrida</i>. Agora a provisão é pela <b>perda esperada</b>: o banco estima
          o que deve perder já na concessão do crédito e revisa a estimativa quando o risco do cliente piora (estágios 1, 2 e 3).</li>
        <li><b>Ativos problemáticos:</b> conceito novo para operações com atraso acima de 90 dias ou com indício de que não serão pagas
          (como reestruturações). Para eles o banco deixa de reconhecer os juros como receita enquanto o problema durar.</li>
        <li><b>Carteiras C1 a C5:</b> o Banco Central passou a agrupar as operações por tipo e garantia, da C1 (garantias mais fortes)
          à C5 (sem garantia), com provisões mínimas que crescem com o atraso. Substituem, no IF.data, a carteira por nível de risco AA–H.</li>
        <li><b>Classificação dos ativos financeiros:</b> pelo modelo de negócio — custo amortizado, valor justo no resultado ou valor justo
          no patrimônio —, como no IFRS 9.</li>
        <li><b>Juros pela taxa efetiva:</b> tarifas e custos ligados à concessão do crédito passam a ser reconhecidos ao longo do prazo da
          operação, junto com os juros.</li>
        <li><b>Novo plano de contas (Cosif):</b> o balanço e a DRE do IF.data ganharam linhas novas — perda esperada destacada por tipo de
          ativo, transações de pagamento, ajustes de variação cambial e de hedge — e outras deixaram de existir.</li>
      </ul>
      <h4>Efeito na comparação</h4>
      <p>Números de 2024 para trás e de 2025 em diante não são diretamente comparáveis: a provisão, a receita de juros e o patrimônio
        dos bancos foram recalculados na transição (o ajuste inicial foi lançado no patrimônio). Por isso o histórico longo do site
        (desde 2015) usa só as linhas que existem nos dois formatos — ativo total, carteira, captações, patrimônio, lucro e Basileia.</p>
      <p class="sub">Fontes: Resolução CMN 4.966/2021 e Resolução BCB 352/2023 (Banco Central do Brasil); IF.data — Banco Central.</p>`,
  },
  capital_banco: {
    titulo: "Capital regulatório (Basileia)",
    html: `<ul>
        <li><b>Patrimônio de Referência (PR):</b> capital que conta para a regulação = Nível I (capital principal + complementar) + Nível II.</li>
        <li><b>RWA:</b> ativos ponderados pelo risco (crédito, mercado e operacional) — o "tamanho do risco" do banco.</li>
        <li><b>Índice de Basileia:</b> PR ÷ RWA. O mínimo exigido é 8% mais o adicional de conservação (2,5%), ou seja, 10,5%, além
          de adicionais para os bancos sistêmicos; o gráfico marca 10,5%.</li>
        <li><b>Índice de Capital Principal:</b> o capital de melhor qualidade ÷ RWA. <b>Razão de alavancagem:</b> Nível I ÷ exposição total, sem ponderar risco.</li>
        <li><b>Imobilização do capital próprio:</b> ativo permanente ÷ PL. Não é o Índice de Imobilização publicado pelo Banco Central, que segue outro cálculo.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Informações de Capital.</p>`,
  },
  liquidez_banco: {
    titulo: "Liquidez",
    html: `<ul>
        <li><b>Ativos líquidos:</b> disponibilidades + aplicações interfinanceiras + títulos e valores mobiliários (TVM). É uma aproximação: o IF.data
          não separa títulos dados em garantia nem papéis de menor liquidez.</li>
        <li><b>Encaixe voluntário 1:</b> disponibilidades ÷ depósitos à vista. Quanto do dinheiro que pode ser sacado a qualquer hora está em caixa.
          <b>Encaixe voluntário 2:</b> (disponibilidades + aplicações interfinanceiras de liquidez) ÷ depósitos à vista, em vezes. Em banco com poucos depósitos à vista,
          os dois variam muito e dizem pouco.</li>
        <li><b>Liquidez imediata:</b> (disponibilidades + aplicações interfinanceiras) ÷ depósitos, e ÷ passivo exigível (a conta usada no rating de S1 e S2). Não inclui os títulos.</li>
        <li><b>Empréstimos ÷ depósitos e ÷ captações:</b> quanto do dinheiro captado está emprestado; acima de 100%, parte do crédito é financiada por outras fontes.
          Empréstimos = crédito + arrendamento + outras operações de crédito, líquidos de perda esperada.</li>
        <li><b>Participação dos empréstimos:</b> empréstimos ÷ ativo total.</li>
        <li><b>Composição das captações:</b> peso de cada fonte (depósitos, compromissadas, letras, exterior, repasses) no total captado.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Resumo, Ativo e Passivo.</p>`,
  },
  rentabilidade_banco: {
    titulo: "Rentabilidade",
    html: `<ul>
        <li><b>ROE:</b> lucro líquido do trimestre × 4 ÷ patrimônio líquido (PL) no fim do trimestre. É a conta usada no rating interno de S1 e S2.</li>
        <li><b>ROAE:</b> o mesmo lucro ÷ PL médio (fim do trimestre atual e do anterior). O primeiro trimestre da série fica vazio.</li>
        <li><b>ROE 12 meses:</b> lucro líquido dos últimos 4 trimestres ÷ PL no fim do período.</li>
        <li><b>NIM ex-PDD:</b> resultado da intermediação antes da perda esperada (PDD) × 4 ÷ ativos rentáveis.</li>
        <li><b>NIM:</b> a mesma conta depois da PDD. A distância entre as duas linhas é o peso da perda esperada.</li>
        <li><b>Ativos rentáveis:</b> aplicações interfinanceiras + títulos e valores mobiliários + empréstimos. O resultado com derivativos não entra.</li>
        <li><b>No trimestre:</b> as mesmas contas de ROE, ROAE e NIM sem multiplicar por 4.</li>
        <li><b>Retorno do crédito:</b> rendas de crédito, arrendamento e outras operações de crédito ÷ empréstimos.</li>
        <li><b>Custo de captação:</b> despesas de captação ÷ (captações + dívida elegível a capital). <b>Spread:</b> retorno − custo.</li>
        <li><b>Margem bruta:</b> receitas da intermediação menos despesas de captação ÷ receitas. <b>Margem líquida:</b> a mesma conta depois da perda esperada (PDD).</li>
        <li><b>Custo do crédito:</b> despesa com perda esperada (PDD) do trimestre ÷ carteira bruta no fim do trimestre; o anualizado multiplica por 4.</li>
        <li><b>Resultado:</b> as partes do gráfico em R$ milhões e em % das receitas da intermediação, com derivativos.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo, Passivo e Demonstração de Resultado. Conta feita pelo site.</p>`,
  },
  ind_carteira_banco: {
    titulo: "Dados da carteira",
    html: `<ul>
        <li><b>Vencidos há mais de 15 dias:</b> valores vencidos há 15 dias ou mais, somados de todas as modalidades de pessoa física e jurídica, ÷ carteira total.</li>
        <li><b>Inadimplência:</b> como divulgada pelo Banco Central, ÷ carteira total. Conta o saldo inteiro da operação em atraso.</li>
        <li><b>Ativos problemáticos:</b> saldo divulgado pelo Banco Central ÷ carteira total.</li>
        <li><b>Perda esperada:</b> saldo da provisão no balanço ÷ valor bruto de crédito, arrendamento e outras operações de crédito.</li>
        <li><b>Cobertura:</b> saldo da provisão ÷ cada um dos três saldos. Acima de 100%, a provisão é maior que o saldo com atraso ou problema.</li>
        <li><b>C1 a C5:</b> classes por garantia e tipo de operação (Resolução BCB 352): C1 garantia de imóvel ou da União; C2 bens móveis, arrendamento e garantia de bancos; C3 recebíveis e demais garantias; C4 empresas sem garantia; C5 crédito pessoal, consumidor e demais sem garantia.</li>
        <li><b>Composição:</b> parte de pessoa física, de pessoa jurídica e de cada região na carteira. A região é a do endereço do tomador.</li>
        <li><b>Tamanho:</b> carteira de crédito e patrimônio líquido do relatório Resumo; crescimento em 12 meses (contra o mesmo trimestre do ano anterior) e no trimestre (contra o trimestre anterior). <b>Carteira ÷ PL:</b> quantas vezes o patrimônio está emprestado.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Resumo, Ativo e de carteira de crédito ativa. Conta feita pelo site.</p>`,
  },
  // bancos › Indicadores: uma explicação por gráfico, só com o que ele mostra (as gerais, acima, ficam nas tabelas)
  banco_cap_indices: {
    titulo: "Índices de capital",
    html: `<ul>
        <li><b>Índice de Basileia:</b> Patrimônio de Referência (Nível I + Nível II) ÷ RWA. Mínimo de 8% mais o adicional de conservação de 2,5% = 10,5%.</li>
        <li><b>Índice de Nível I:</b> capital principal + complementar ÷ RWA. Mínimo com o adicional: 8,5%.</li>
        <li><b>Índice de capital principal:</b> só o capital de melhor qualidade ÷ RWA. Mínimo com o adicional: 7%.</li>
        <li><b>RWA</b> são os ativos ponderados pelo risco. Os bancos sistêmicos têm adicionais próprios, que não estão nas linhas tracejadas.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Informações de Capital.</p>`,
  },
  banco_cap_alavancagem: {
    titulo: "Razão de alavancagem",
    html: `<ul>
        <li><b>Conta:</b> Nível I ÷ exposição total, sem ponderar pelo risco. Quanto maior, mais capital próprio para o tamanho do banco.</li>
        <li><b>Linha tracejada:</b> mínimo de 3%, exigido dos bancos S1 e S2.</li>
        <li>Quando o Banco Central publica a razão zerada com os dois componentes preenchidos, o site refaz a conta.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Informações de Capital.</p>`,
  },
  banco_cap_pr: {
    titulo: "Patrimônio de Referência",
    html: `<ul>
        <li><b>Patrimônio de Referência (PR):</b> o capital que conta para a regulação. É a soma das três partes do gráfico.</li>
        <li><b>Capital principal:</b> o de melhor qualidade, formado sobretudo por capital social e lucros retidos, com os descontos da regra.</li>
        <li><b>Capital complementar:</b> instrumentos perpétuos que absorvem perdas. Com o capital principal, forma o Nível I.</li>
        <li><b>Nível II:</b> dívidas subordinadas com prazo, dentro das regras do Banco Central.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Informações de Capital.</p>`,
  },
  banco_cap_rwa: {
    titulo: "RWA por tipo de risco",
    html: `<ul>
        <li><b>RWA:</b> ativos ponderados pelo risco, o "tamanho do risco" do banco. É o denominador do índice de Basileia.</li>
        <li><b>Risco de crédito:</b> perda por falta de pagamento. <b>Risco de mercado:</b> variação de juros, câmbio, ações e mercadorias. <b>Risco operacional:</b> falhas de processos, pessoas e sistemas.</li>
        <li><b>RWAsp:</b> risco dos serviços de pagamento; aparece só em quem tem.</li>
        <li><b>Seletor:</b> R$ mostra o valor; % mostra a parte de cada risco no RWA total.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Informações de Capital.</p>`,
  },
  banco_liq_encaixe: {
    titulo: "Encaixe voluntário 1 e 2",
    html: `<ul>
        <li><b>Encaixe voluntário 1:</b> disponibilidades ÷ depósitos à vista. Quanto do dinheiro que pode ser sacado a qualquer hora está em caixa.</li>
        <li><b>Encaixe voluntário 2 (eixo da direita, em vezes):</b> (disponibilidades + aplicações interfinanceiras de liquidez) ÷ depósitos à vista.</li>
        <li>Em banco com poucos depósitos à vista, os dois variam muito e dizem pouco.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo e Passivo.</p>`,
  },
  banco_liq_imediata: {
    titulo: "Liquidez imediata",
    html: `<ul>
        <li><b>÷ depósitos:</b> (disponibilidades + aplicações interfinanceiras de liquidez) ÷ depósitos totais.</li>
        <li><b>÷ passivo exigível:</b> o mesmo numerador sobre tudo o que o banco deve. É a conta usada no rating interno de S1 e S2.</li>
        <li>Não inclui os títulos e valores mobiliários.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo e Passivo.</p>`,
  },
  banco_liq_emprestimos: {
    titulo: "Empréstimos ÷ depósitos e ÷ captações",
    html: `<ul>
        <li><b>÷ depósitos:</b> quanto dos depósitos está emprestado. Acima de 100%, parte do crédito é financiada por outras fontes.</li>
        <li><b>÷ captações:</b> o mesmo sobre toda a captação (depósitos, compromissadas, letras, exterior e repasses).</li>
        <li>Empréstimos = crédito + arrendamento + outras operações de crédito, líquidos de perda esperada.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo e Passivo.</p>`,
  },
  banco_liq_participacao: {
    titulo: "Participação dos empréstimos",
    html: `<ul>
        <li><b>Conta:</b> empréstimos ÷ ativo total. Quanto do banco está em crédito, que demora mais a virar caixa.</li>
        <li>Empréstimos = crédito + arrendamento + outras operações de crédito, líquidos de perda esperada.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Ativo.</p>`,
  },
  banco_liq_ativos: {
    titulo: "Ativos líquidos",
    html: `<ul>
        <li><b>Ativos líquidos:</b> disponibilidades + aplicações interfinanceiras de liquidez + títulos e valores mobiliários.</li>
        <li>É uma aproximação: o IF.data não separa os títulos dados em garantia nem os de menor liquidez.</li>
        <li><b>Seletor:</b> R$ mostra o valor; % mostra a parte de cada um no ativo total do banco.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Ativo.</p>`,
  },
  banco_liq_captacoes: {
    titulo: "Composição das captações",
    html: `<ul>
        <li><b>Depósitos:</b> à vista, poupança, a prazo (CDB) e interfinanceiros (de outros bancos).</li>
        <li><b>Compromissadas:</b> venda de títulos com recompra combinada. <b>LCI, LCA e letras financeiras:</b> dívidas emitidas pelo banco.</li>
        <li><b>Títulos no exterior</b> e <b>empréstimos e repasses</b> (como BNDES). <b>Outros:</b> conta de pagamento pré-paga, outros depósitos e demais instrumentos de dívida.</li>
        <li><b>Seletor:</b> R$ mostra o valor; % mostra a parte de cada fonte no total captado.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Passivo.</p>`,
  },
  banco_rent_roe: {
    titulo: "ROE e ROAE",
    html: `<ul>
        <li><b>ROE:</b> lucro líquido do trimestre × 4 ÷ patrimônio líquido (PL) no fim do trimestre. É a conta usada no rating interno de S1 e S2.</li>
        <li><b>ROAE:</b> o mesmo lucro ÷ PL médio (fim do trimestre atual e do anterior). O primeiro trimestre da série fica vazio.</li>
        <li><b>Seletor:</b> Trimestre mostra o resultado só daquele trimestre; Anualizado multiplica por 4, como na planilha de rating. Lucro fora do comum no trimestre aparece aumentado no anualizado.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Passivo e Demonstração de Resultado; para quem não está no IF.data, CVM (ITR/DFP). Conta feita pelo site.</p>`,
  },
  banco_rent_nim: {
    titulo: "NIM e NIM ex-PDD",
    html: `<ul>
        <li><b>NIM ex-PDD:</b> resultado da intermediação antes da perda esperada (PDD) × 4 ÷ ativos rentáveis.</li>
        <li><b>NIM:</b> a mesma conta depois da PDD. A distância entre as duas linhas é o peso da perda esperada.</li>
        <li><b>Ativos rentáveis:</b> aplicações interfinanceiras + títulos e valores mobiliários + empréstimos. O resultado com derivativos não entra.</li>
        <li><b>Seletor:</b> Trimestre mostra o resultado só daquele trimestre; Anualizado multiplica por 4, como na planilha de rating.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo, Passivo e Demonstração de Resultado. Conta feita pelo site.</p>`,
  },
  banco_rent_custo: {
    titulo: "Custo do crédito",
    html: `<ul>
        <li><b>Custo do crédito:</b> despesa com perda esperada (PDD) do trimestre, no total do IF.data. Inclui títulos e outros ativos, além dos empréstimos.</li>
        <li><b>% da carteira:</b> custo ÷ carteira bruta (crédito, arrendamento e outras operações de crédito) no fim do trimestre.</li>
        <li><b>Seletor:</b> muda só a linha. Trimestre usa o custo daquele trimestre; Anualizado multiplica por 4. As barras são sempre do trimestre.</li>
        <li><b>Não é igual ao número divulgado pelos bancos:</b> cada um tem critério próprio. O Banco do Brasil, por exemplo, soma descontos concedidos e subtrai recuperações de crédito, que o IF.data não mostra em separado. Alguns, como o Bradesco, dividem pela carteira expandida, que é maior.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo e Demonstração de Resultado. Conta feita pelo site.</p>`,
  },
  banco_rent_resultado: {
    titulo: "Do resultado da intermediação ao lucro",
    html: `<ul>
        <li><b>Resultado da intermediação:</b> receitas da intermediação menos o custo de captação, antes da perda esperada (PDD).</li>
        <li><b>PDD:</b> despesa com perda esperada.</li>
        <li><b>Serviços, tarifas e pagamentos:</b> receitas fora do crédito.</li>
        <li><b>Pessoal e administrativas:</b> custo da operação.</li>
        <li><b>Demais:</b> tributos, participações e outras receitas e despesas; é o que falta para fechar no lucro.</li>
        <li><b>Linha:</b> lucro líquido do trimestre, a soma de todas as barras.</li>
        <li><b>Seletor:</b> R$ mostra o valor do trimestre; % divide cada parte pelas receitas da intermediação (com derivativos).</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Demonstração de Resultado.</p>`,
  },
  banco_rent_margem: {
    titulo: "Margem financeira bruta e líquida",
    html: `<ul>
        <li><b>Margem bruta:</b> receitas da intermediação menos despesas de captação ÷ receitas.</li>
        <li><b>Margem líquida:</b> a mesma conta depois da perda esperada (PDD).</li>
        <li>As receitas não incluem o resultado com derivativos.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Demonstração de Resultado. Conta feita pelo site.</p>`,
  },
  banco_rent_retorno: {
    titulo: "Retorno do crédito e custo de captação",
    html: `<ul>
        <li><b>Retorno do crédito:</b> rendas de crédito, arrendamento e outras operações de crédito ÷ empréstimos.</li>
        <li><b>Custo de captação:</b> despesas de captação ÷ (captações + dívida elegível a capital).</li>
        <li>A distância entre as linhas é o spread. São taxas do trimestre, não do ano.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo, Passivo e Demonstração de Resultado. Conta feita pelo site.</p>`,
  },
  banco_cart_atraso: {
    titulo: "Vencidos há mais de 15 dias e inadimplência",
    html: `<ul>
        <li><b>Vencidos há mais de 15 dias:</b> valores vencidos há 15 dias ou mais, somados de todas as modalidades de pessoa física e jurídica, ÷ carteira total.</li>
        <li><b>Inadimplência:</b> como divulgada pelo Banco Central, ÷ carteira total. Conta o saldo inteiro da operação em atraso.</li>
        <li>Os vencidos podem ser menores que a inadimplência porque contam só a parte já vencida, e não o saldo inteiro da operação.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios de carteira de crédito ativa. Conta feita pelo site.</p>`,
  },
  banco_cart_problematicos: {
    titulo: "Ativos problemáticos e perda esperada",
    html: `<ul>
        <li><b>Ativos problemáticos:</b> saldo divulgado pelo Banco Central ÷ carteira total.</li>
        <li><b>Perda esperada:</b> saldo da provisão no balanço ÷ valor bruto de crédito, arrendamento e outras operações de crédito.</li>
        <li>Com a perda esperada acima dos ativos problemáticos, a provisão cobre todo o saldo com problema.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo e carteira de crédito ativa. Conta feita pelo site.</p>`,
  },
  banco_cart_cobertura: {
    titulo: "Cobertura pela perda esperada",
    html: `<ul>
        <li><b>Conta:</b> saldo da provisão no balanço ÷ vencidos há mais de 15 dias, ÷ inadimplência e ÷ ativos problemáticos.</li>
        <li><b>Linha de 100%:</b> acima dela, a provisão é maior que o saldo com atraso ou problema.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo e carteira de crédito ativa. Conta feita pelo site.</p>`,
  },
  banco_cart_classes: {
    titulo: "Carteira por classe (C1 a C5)",
    html: `<ul>
        <li><b>O que são:</b> os cinco grupos em que o Banco Central separa o crédito, por garantia e tipo de operação, para definir a provisão mínima.</li>
        <li><b>C1:</b> crédito garantido por alienação fiduciária de imóvel; com garantia da União, de governos centrais estrangeiros ou de organismos multilaterais; e, desde maio de 2026, garantido por fundo com participação majoritária da União.</li>
        <li><b>C2:</b> arrendamento mercantil; garantia de bens móveis (como veículos), penhor ou hipoteca de primeiro grau de imóvel residencial; garantia de depósitos ou de instituição financeira; ativos emitidos por ente público federal ou por instituição financeira; e seguro de crédito.</li>
        <li><b>C3:</b> desconto e compra de recebíveis; crédito garantido por recebíveis; e demais garantias que não entram em C1 ou C2.</li>
        <li><b>C4:</b> crédito a empresas sem garantia: capital de giro, adiantamentos de câmbio, debêntures e outros títulos. Inclui crédito rural de investimento sem garantia.</li>
        <li><b>C5:</b> crédito pessoal, com ou sem consignação; crédito direto ao consumidor; rotativo sem garantia; crédito rural fora de C4; e as demais operações sem garantia.</li>
        <li><b>Provisão mínima logo que a operação fica inadimplente</b> (atraso acima de 90 dias, no primeiro mês): C1 5,5%; C2 30%; C3 45%; C4 35%; C5 50%. Sobe a cada mês de atraso.</li>
        <li>Quando a operação tem mais de uma garantia, vale a classe de menor provisão.</li>
        <li><b>Não individualizada:</b> clientes com dívida total de até R$ 200. <b>Exterior:</b> crédito concedido fora do Brasil. <b>Sem classe informada:</b> operações sem classificação.</li>
        <li><b>Seletor:</b> R$ mostra o valor; % mostra a parte de cada classe na carteira total.</li>
      </ul>
      <p class="sub">Fontes: Banco Central do Brasil — IF.data, relatório de carteira de crédito ativa (saldos); Resolução BCB nº 352/2023, art. 81 e Anexo I, com a redação da Resolução BCB nº 571/2026 (definições).</p>`,
  },
  banco_cart_pfpj: {
    titulo: "Pessoa física x pessoa jurídica",
    html: `<ul>
        <li><b>Conta:</b> carteira de pessoa física e de pessoa jurídica ÷ soma das duas, no fim do trimestre.</li>
        <li>Os valores em R$ e por modalidade estão na seção Carteira › Total.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios de carteira de crédito ativa. Conta feita pelo site.</p>`,
  },
  banco_cart_regiao: {
    titulo: "Carteira por região",
    html: `<ul>
        <li><b>Conta:</b> carteira de crédito de cada região ÷ carteira total, no trimestre mais recente. A região é a do endereço do tomador.</li>
        <li><b>Cor:</b> quanto mais clara, maior a parte da região na carteira do banco.</li>
        <li><b>Fora do mapa:</b> crédito concedido no exterior e operações sem região informada (endereço inválido ou no exterior e empréstimos não individualizados). Entram no total.</li>
        <li>A evolução por trimestre está na tabela do fim da página.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios de carteira de crédito ativa por região geográfica (conta feita pelo site); IBGE, malha das grandes regiões (mapa).</p>`,
  },
  banco_cart_pl: {
    titulo: "Carteira de crédito e patrimônio líquido",
    html: `<ul>
        <li><b>Barras:</b> saldo da carteira de crédito e patrimônio líquido no fim do trimestre, em R$, pelo relatório Resumo. A carteira pode diferir do total dos relatórios de carteira, usado na classificação e na composição.</li>
        <li><b>Crescimento (na caixinha, ao passar o mouse):</b> <b>a/a</b> compara com o mesmo trimestre do ano anterior; <b>t/t</b>, com o trimestre anterior.</li>
        <li><b>Linha (eixo direito):</b> carteira de crédito ÷ patrimônio líquido. Quantas vezes o patrimônio está emprestado.</li>
        <li>O a/a de 2025 e o t/t do 1T25 comparam a carteira pelas regras novas (Resolução CMN 4.966) com a de 2024 pelas antigas.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Resumo. Conta feita pelo site.</p>`,
  },
  historico_banco: {
    titulo: "Histórico desde 2015",
    html: `<p>Linhas do relatório Resumo do IF.data que existem tanto no layout antigo quanto no novo: ativo total, carteira de crédito,
      captações, patrimônio líquido, lucro líquido e índice de Basileia. O lucro é trimestral (o 2º e o 4º trimestres saem por diferença do semestre).</p>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatório Resumo.</p>`,
  },
  dfs_banco: {
    titulo: "Demonstrações financeiras (IF.data)",
    html: `<p>Balanço e DRE no layout do IF.data desde 2025, na estrutura da planilha de rating de emissores bancários.</p>
      <ul>
        <li><b>Receitas da intermediação financeira:</b> rendas de aplicações interfinanceiras, de TVM, de crédito, de arrendamento, de outras
          operações de crédito, derivativos e outros resultados de intermediação.</li>
        <li><b>Resultado da intermediação:</b> antes da perda esperada (PDD). <b>Resultado líquido da intermediação:</b> depois da PDD.</li>
        <li><b>Seletor:</b> trimestre, semestre, ano ou LTM (soma dos 4 últimos trimestres); o balanço mostra o saldo no fim de cada período.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios Ativo, Passivo e Demonstração de Resultado.</p>`,
  },
  carteira_banco: {
    titulo: "Carteira de crédito",
    html: `<ul>
        <li><b>Prazo:</b> soma das modalidades de PF e PJ por faixa (vencido há mais de 15 dias e a vencer por prazo).</li>
        <li><b>C1 a C5:</b> classes por garantia e tipo de operação (Resolução BCB 352): C1 garantia de imóvel ou da União; C2 bens móveis, arrendamento e garantia de bancos; C3 recebíveis e demais garantias; C4 empresas sem garantia; C5 crédito pessoal, consumidor e demais sem garantia.</li>
        <li><b>Inadimplência</b> e <b>ativos problemáticos</b> como divulgados pelo BC, em % da carteira total.</li>
        <li><b>Indexador, região, porte do tomador e modalidades</b> (consignado, veículos, habitação, cartão, rural, capital de giro, comércio exterior etc.).</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, relatórios de carteira de crédito ativa.</p>`,
  },
  carteira_banco_prazo: {
    titulo: "Carteira por prazo",
    html: `<ul>
        <li><b>Prazo:</b> soma das modalidades de pessoa física e jurídica em cada faixa, em % da carteira total. As parcelas a vencer entram na faixa do seu vencimento.</li>
        <li><b>Vencido a partir de 15 dias:</b> só as parcelas em atraso, não o saldo inteiro da operação.</li>
        <li><b>Total Exterior:</b> crédito concedido no exterior, que o Banco Central não abre por prazo.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, carteira de crédito ativa por modalidade e prazo. Soma feita pelo site.</p>`,
  },
  carteira_banco_idx: {
    titulo: "Carteira por indexador",
    html: `<ul>
        <li><b>Indexador:</b> taxa ou índice que corrige os empréstimos (prefixado, CDI, Selic, TR, IPCA, TLP etc.), em % da carteira total.</li>
        <li><b>Total Exterior:</b> crédito concedido no exterior, que o Banco Central não abre por indexador.</li>
        <li><b>Total não Individualizado:</b> operações pequenas, informadas ao Banco Central de forma agregada.</li>
        <li><b>Sem indexador informado:</b> diferença entre o total da carteira e a soma das linhas do relatório. O Banco Central não diz a que indexador pertence.</li>
      </ul>
      <p class="sub">Fonte: Banco Central do Brasil — IF.data, carteira de crédito ativa por indexador. A diferença é conta do site.</p>`,
  },
  receita: {
    titulo: "Receita líquida",
    html: `<p>Vendas de produtos e serviços já descontados impostos sobre vendas, devoluções e abatimentos (linha 3.01 da DRE
      entregue à CVM). A linha mostra o crescimento contra o mesmo período do ano anterior.</p>
      <p class="sub">Fonte: CVM — demonstrações financeiras (ITR e DFP) entregues pela empresa.</p>`,
  },
  lucro_bruto: {
    titulo: "Lucro bruto e margem bruta",
    html: `<p>Receita líquida menos o custo dos produtos ou serviços vendidos. Margem bruta = lucro bruto ÷ receita.
      Bancos e seguradoras não têm essa linha no mesmo formato.</p>
      <p class="sub">Fonte: CVM — demonstrações financeiras (ITR e DFP).</p>`,
  },
  ebitda: {
    titulo: "EBITDA",
    html: `<p>Lucro antes de juros, impostos, depreciação e amortização: <code>EBIT + D&amp;A</code>. Aproxima a geração de caixa
      operacional antes de investimentos e capital de giro.</p>
      <p>A D&amp;A não é conta padronizada da CVM: é somada a partir das linhas da DFC cuja descrição fala em depreciação,
        amortização ou exaustão (as linhas usadas aparecem nas notas da página). Sem essas linhas, EBITDA = EBIT.</p>
      <p class="sub">Fonte: CVM — DRE e DFC (ITR e DFP); D&amp;A somada pelo site a partir das descrições da DFC.</p>`,
  },
  ebit: {
    titulo: "EBIT",
    html: `<p>Resultado antes do resultado financeiro e dos tributos sobre o lucro (linha 3.05 da DRE). Margem EBIT = EBIT ÷ receita.</p>
      <p class="sub">Fonte: CVM — demonstrações financeiras (ITR e DFP).</p>`,
  },
  lucro_liquido: {
    titulo: "Lucro líquido",
    html: `<p>Resultado final do período (consolidado) depois de resultado financeiro e impostos. Margem líquida = lucro líquido ÷ receita.</p>
      <p class="sub">Fonte: CVM — demonstrações financeiras (ITR e DFP).</p>`,
  },
  resultado_financeiro: {
    titulo: "Resultado financeiro",
    html: `<p>Receitas financeiras (rendimento do caixa, variação cambial ativa) menos despesas financeiras (juros da dívida,
      variação cambial passiva, encargos de arrendamento). As barras ficam empilhadas no mesmo ponto; a linha é o saldo.</p>
      <p class="sub">Fonte: CVM — demonstrações financeiras (ITR e DFP).</p>`,
  },
  retorno: {
    titulo: "ROE e ROIC (últimos 12 meses)",
    html: `<ul>
        <li><b>ROE:</b> lucro líquido dos últimos 12 meses ÷ patrimônio líquido no fim do período.</li>
        <li><b>ROIC:</b> EBIT dos últimos 12 meses × (1 − 34%) ÷ (dívida líquida + patrimônio líquido) no fim do período.
          A alíquota de 34% (IR + CSLL) é uma simplificação.</li>
      </ul>
      <p class="sub">Fonte: Cálculo do site com as demonstrações da CVM (ITR e DFP).</p>`,
  },
  fluxo_caixa: {
    titulo: "Fluxo de caixa (DFC)",
    html: `<ul>
        <li><b>FCO:</b> caixa gerado pelas operações.</li>
        <li><b>FCI:</b> caixa usado em investimentos (capex, aquisições) ou recebido em vendas de ativos.</li>
        <li><b>FCFi:</b> caixa de financiamentos: captações, amortizações, dividendos e recompras.</li>
        <li><b>Soma:</b> FCO + FCI + FCFi = variação do caixa no período (antes da variação cambial sobre o caixa).</li>
      </ul>
      <p>FCF (fluxo de caixa livre), usado nos indicadores = FCO − capex.</p>
      <p class="sub">Fonte: CVM — Demonstração dos Fluxos de Caixa (ITR e DFP).</p>`,
  },
  endividamento: {
    titulo: "Endividamento",
    html: `<ul>
        <li><b>Dívida bruta sem IFRS 16:</b> empréstimos, financiamentos e debêntures de curto e longo prazo.</li>
        <li><b>Arrendamentos (IFRS 16):</b> aluguéis, frota, aeronaves etc. registrados como passivo desde 2019; identificados
          pela descrição das linhas do balanço.</li>
        <li><b>Dívida líquida:</b> dívida bruta − (caixa + aplicações financeiras).</li>
        <li><b>Dív. líquida / EBITDA:</b> quantos anos de EBITDA (últimos 12 meses) pagariam a dívida líquida.</li>
      </ul>
      <p class="sub">Fonte: CVM — balanço patrimonial (ITR e DFP); EBITDA calculado pelo site.</p>`,
  },
  dividendos_dfc: {
    titulo: "Dividendos e JCP pagos (DFC) e payout",
    html: `<p>Caixa <b>efetivamente pago</b> a acionistas no ano, pelas linhas da DFC de dividendos e juros sobre capital próprio.
      Payout = pagos no ano ÷ lucro líquido do ano. Como o pagamento costuma ocorrer no ano seguinte ao lucro, o payout de um
      ano isolado pode passar de 100%.</p>
      <p class="sub">Fonte: CVM — Demonstração dos Fluxos de Caixa (DFP).</p>`,
  },
  proventos_acao: {
    titulo: "Proventos por ação e dividend yield",
    html: `<p>Dividendos e JCP <b>anunciados</b> por ação, somados pelo ano da data-com (fonte B3). O DY de cada ano soma,
      provento a provento, o valor ÷ preço de fechamento na data-com.</p>
      <p class="sub">Fonte: B3 — proventos em dinheiro e preço de fechamento na data-com.</p>`,
  },
  paises_mapa: {
    titulo: "Países — mapa, bolhas e séries por país",
    html: `<p>A seção <b>Países</b> da página Gráficos compara o Brasil com o resto do mundo em cada tema (crescimento, inflação, juros,
      crédito e fiscal). O <b>mapa</b> colore cada país pelo indicador escolhido; as <b>bolhas</b> cruzam dois indicadores, com o tamanho
      da bolha dado pelo PIB em dólares; as linhas mostram Brasil, EUA, Zona do Euro e China ao longo do tempo.</p>
      <h4>Fontes</h4>
      <ul>
        <li><b>FMI, World Economic Outlook</b> (anual, revisto em abril e outubro): crescimento do PIB, PIB em dólares e per capita,
          desemprego, inflação média, dívida bruta e resultado nominal do governo. A partir do ano corrente, os números são <b>projeções do FMI</b>.</li>
        <li><b>BIS</b> (Banco de Compensações Internacionais): inflação ao consumidor em 12 meses (mensal), juro básico de cada banco central
          (fim do mês), crédito ao setor privado não financeiro, às famílias e às empresas em % do PIB e o <b>hiato do crédito</b> (trimestrais).
          O mapa usa o último dado de cada país (até 2 anos de idade); os países do euro sem dado próprio ficam com o da Zona do Euro.</li>
        <li><b>OCDE</b>: juro do título do governo de 10 anos (média do mês).</li>
      </ul>
      <h4>Contas</h4>
      <ul>
        <li><b>Juro real</b> do mapa: juro básico menos a inflação em 12 meses, os dois do BIS.</li>
        <li><b>Hiato do crédito</b>: distância do crédito/PIB para a sua tendência de longo prazo (filtro HP, pelo BIS). Acima de 10 pontos
          é o sinal de alerta usado pelo Comitê de Basileia para o colchão de capital contracíclico.</li>
        <li>A escala de cores vai do 5º ao 95º percentil dos países (um país extremo, como Argentina ou Turquia, não apaga as cores dos outros).
          Nas bolhas, países muito longe dos demais saem do gráfico e aparecem na nota.</li>
      </ul>
      <h4>Metas de inflação</h4>
      <ul>
        <li><b>Brasil</b>: meta do CMN para o ano-calendário, com o intervalo de tolerância (meta contínua de 3%, com 1,5 ponto para cima ou para baixo, desde 2025).</li>
        <li><b>EUA</b>: 2% ao ano, medida pelo PCE (meta formal do Fed desde janeiro de 2012). <b>Zona do Euro</b>: 2% ao ano no HICP (BCE).</li>
      </ul>`,
  },
  comite: {
    titulo: "Gráficos do Comitê de Alocação — de onde vêm",
    html: `<p>As seções <b>EUA · Panorama Global</b> e <b>Brasil · Panorama Local</b> da página Gráficos reproduzem os gráficos do
      <b>Power BI do Comitê de Alocação WM</b>, com as mesmas séries e as mesmas contas das medidas do Power BI.</p>
      <h4>Opções de cada gráfico</h4>
      <ul>
        <li><b>Período</b>: 1A a Máx, ou os meses de/até; os botões 3A, 5A, 10A e 20A do topo voltam todos os gráficos ao mesmo período.</li>
        <li><b>MM 3m</b> e <b>MM 12m</b>: médias móveis de 3 e de 12 meses, pela data (valem para séries diárias, mensais e trimestrais), em linha tracejada e pontilhada.</li>
        <li><b>Δ 12m p.p.</b>: diferença contra o valor de 12 meses antes (em pontos percentuais nas séries em %). <b>Δ 12m %</b>: variação relativa
          contra 12 meses antes. Nos dois casos as linhas de referência (média, desvios, metas) saem do gráfico.</li>
        <li><b>Metas de inflação</b>: nos gráficos de inflação, a meta do CMN (com teto e piso) no Brasil e a de 2% do Fed nos EUA.</li>
      </ul>
      <h4>Fontes</h4>
      <ul>
        <li><b>Mesmas séries da base interna</b> (DB_Wealth, tabela do comitê), buscadas direto na origem: FRED (Fed de St. Louis, inclusive
          o CPI do BLS), Banco Central (SGS e Focus), IBGE (SIDRA) e Ipeadata. O código de cada série aparece embaixo do gráfico.</li>
        <li><b>O que no Power BI vem da planilha da Bloomberg</b> entra por fontes abertas equivalentes (indicadas em cada gráfico): spreads e
          yields ICE BofA, curva do Tesouro americano, inflação esperada do Fed de Cleveland, Univ. de Michigan, Focus para PIB e Selic por reunião,
          curva DI da B3, Fed de Atlanta (Fed Funds esperado pelo mercado), soma das empresas do S&P 500 (lucro e P/L, com balanços da SEC), Damodaran (prêmio de risco),
          OCDE (confiança, no lugar da FGV e dos PMIs), Tesouro Direto (estrutura a termo, no lugar da ETTJ da ANBIMA) e Yahoo Finance,
          não oficial (retornos do Ibovespa, Euro Stoxx 50 e dos índices MSCI, estes pelos ETFs da iShares).
          O que não tem fonte aberta (PMI de serviços, VIX Brasil, P/L de índices fora o S&P 500, Pré-Copom, seguro-desemprego) fica marcado.</li>
        <li><b>Banco de dados da 4UM</b> (exportado com a VPN): a ETTJ da ANBIMA (a mesma curva do Power BI), as debêntures da ANBIMA
          (medianas de spread e duration no lugar do IDEX), o Caged e a expectativa de IPCA do Ipeadata e o Ibovespa da B3. A data da
          exportação aparece na nota de cada gráfico.</li>
      </ul>
      <h4>Contas</h4>
      <ul>
        <li><b>Média e ± 1 desvio</b>: calculados só no período mostrado (botões 3A, 5A, 10A, 20A), como o filtro de datas do Power BI.</li>
        <li><b>Contribuições</b> (PIB, CPI, IPCA, IBC-Br): variação do componente × peso dele no total.</li>
        <li>Onde a medida do Power BI tem erro evidente (peso de serviços no IBC-Br sem /100, gráfico de lucro das empresas usando o CPI),
          o painel usa a conta correta e avisa na nota do gráfico.</li>
      </ul>`,
  },
  cotacao: {
    titulo: "Cotação semanal",
    html: `<p>Preço de fechamento semanal dos últimos 10 anos, sem ajuste por proventos. Fonte: Yahoo Finance (não oficial).</p>`,
  },
  re_hpi: {
    titulo: "FHFA House Price Index (HPI)",
    html: `<p>Índice de preços de casas da <b>FHFA</b> (Federal Housing Finance Agency), montado por <b>vendas repetidas</b>: compara o preço
      da mesma casa em duas vendas diferentes, o que mede a valorização efetiva sem a distorção do mix de imóveis vendidos no mês.</p>
      <h4>Como é usado no painel</h4>
      <ul>
        <li><b>EUA:</b> série mensal <i>purchase-only</i> (só compras financiadas por Fannie Mae e Freddie Mac), dessazonalizada.</li>
        <li><b>MSA:</b> série trimestral <i>purchase-only</i>, publicada para as 100 maiores regiões metropolitanas. Nas metrópoles divididas
          (Nova York, Los Angeles, Chicago, Dallas, Washington, Miami, Filadélfia, Boston, San Francisco, Detroit, Seattle, Tampa, Atlanta),
          o FHFA publica a <b>divisão metropolitana principal (MSAD)</b>, e não a MSA inteira.</li>
        <li><b>Variações:</b> 3, 6 e 12 meses e acumulado de 3, 5 e 10 anos, último índice sobre o de N meses antes.</li>
      </ul>
      <p class="sub">Fonte: FHFA, HPI Master (CSV aberto). Base 1991 = 100.</p>`,
  },
  re_preco: {
    titulo: "Preço mediano de venda (Redfin)",
    html: `<p>Mediana dos preços das casas vendidas no mês (todas as residências, sem ajuste sazonal), pelos registros de vendas que o
      <b>Redfin</b> coleta dos MLS. Diferente do FHFA, a mediana muda também com o <b>tipo de imóvel</b> que foi vendido no mês.</p>
      <p class="sub">Fonte: Redfin Data Center, Housing Market Tracker mensal (CSV aberto). Nas metrópoles divididas, a divisão principal.</p>`,
  },
  re_vendas: {
    titulo: "Casas vendidas (Redfin)",
    html: `<p>Quantidade de vendas concluídas no mês (fechamento), sem ajuste sazonal. Por isso a comparação mais útil é com o
      <b>mesmo mês do ano anterior</b> (linha de 12 meses).</p><p class="sub">Fonte: Redfin Data Center.</p>`,
  },
  re_oferta: {
    titulo: "Months of supply",
    html: `<p>Quantos meses o estoque à venda levaria para acabar no ritmo de vendas do mês, pela metodologia do <b>Redfin</b>.
      Como referência usual: abaixo de ~4 meses o mercado favorece o vendedor; acima de ~6, o comprador.</p><p class="sub">Fonte: Redfin Data Center.</p>`,
  },
  re_estoque: {
    titulo: "Estoque ativo (Realtor.com)",
    html: `<p>Imóveis anunciados à venda no <b>Realtor.com</b> no mês (anúncios ativos, sem os que já estão em contrato), e os novos anúncios do mês.
      A linha da média histórica usa toda a série (desde jul/2016).</p><p class="sub">Fonte: Realtor.com Research, Monthly Housing Inventory (CSV aberto).</p>`,
  },
  re_dinamica: {
    titulo: "Redução de preço, dias no mercado e venda ÷ preço pedido",
    html: `<ul><li><b>Redução de preço:</b> participação dos anúncios ativos que baixaram o preço pedido no mês (Realtor.com).</li>
      <li><b>Venda ÷ preço pedido:</b> média do preço de venda sobre o último preço pedido (Redfin). Acima de 100%, as casas saem acima do pedido.</li>
      <li><b>Dias no mercado:</b> mediana de dias entre o anúncio e o contrato (Redfin).</li></ul>`,
  },
  re_permits: {
    titulo: "Licenças de construção (Building Permits Survey)",
    html: `<p>Unidades residenciais autorizadas pelas prefeituras: o primeiro sinal do que vai ser construído.</p>
      <ul><li><b>EUA:</b> taxa anual dessazonalizada (milhares de unidades), pelo FRED (séries PERMIT, PERMIT1, PERMIT24 e PERMIT5 do Census).</li>
      <li><b>MSA:</b> unidades autorizadas no mês, sem ajuste sazonal, pelos arquivos do Census por CBSA (publicados desde jan/2024); a variação
      compara a soma de 12 meses com a dos 12 meses anteriores.</li>
      <li><b>Unifamiliar</b> = 1 unidade; <b>multifamily</b> = prédios de 5 ou mais unidades.</li></ul><p class="sub">Fonte: US Census Bureau.</p>`,
  },
  re_hipoteca: {
    titulo: "Taxa de hipoteca (Freddie Mac PMMS)",
    html: `<p>Taxa média das hipotecas de taxa fixa de <b>30 e 15 anos</b> oferecidas a bons tomadores, pesquisa semanal da <b>Freddie Mac</b>
      (Primary Mortgage Market Survey). É um indicador <b>só nacional</b>. As médias de 5 e 10 anos mostram se o custo do financiamento está acima
      ou abaixo do padrão recente.</p><p class="sub">Fonte: Freddie Mac, via FRED (MORTGAGE30US e MORTGAGE15US).</p>`,
  },
  re_acessibilidade: {
    titulo: "Acessibilidade (cálculo do painel)",
    html: `<p>Quanto da renda de uma família mediana a prestação de uma casa mediana consome.</p>
      <ul><li><b>Prestação:</b> principal e juros de um financiamento de 30 anos com <b>20% de entrada</b>, sobre o preço mediano de venda do mês
        (Redfin), à taxa média do mês da hipoteca de 30 anos (Freddie Mac).</li>
      <li><b>Renda:</b> renda mediana anual dos domicílios dos EUA pela pesquisa <b>CPS</b> do Census (via FRED, série MEHOINUSA646N); nos meses
        depois do último ano publicado, fica a renda desse ano. Por isso a acessibilidade sai <b>só para os EUA</b>: a renda por MSA viria do
        Census ACS, cuja API exige chave e não está ligada.</li>
      <li>Não inclui impostos sobre o imóvel, seguro, condomínio (HOA) nem seguro hipotecário (PMI).</li></ul>`,
  },
  re_originacoes: {
    titulo: "Originações de hipotecas (CFPB)",
    html: `<p>Quantidade e volume em dólares das <b>novas hipotecas</b> concedidas no mês, dessazonalizados, a partir de uma amostra nacional de
      registros de crédito do <b>CFPB</b> (Consumer Credit Trends). Os últimos seis meses ainda podem ser revistos. Indicador <b>só nacional</b>.</p>`,
  },
  re_nmdb: {
    titulo: "Estoque de hipotecas (FHFA National Mortgage Database)",
    html: `<p>Hipotecas residenciais em aberto, pelas estatísticas trimestrais publicadas pela FHFA a partir do <b>NMDB</b>, uma amostra de 5% das
      hipotecas do país já expandida para o total pela própria FHFA: saldo devedor, número de contratos, juro médio e LTV a mercado (saldo ÷ valor atual).
      A participação dos contratos abaixo de 3% e a 6% ou mais mostra o "efeito trava" dos juros baixos da pandemia.</p>
      <p class="sub">Fonte: FHFA, Outstanding Residential Mortgage Statistics. Usado aqui só o nacional.</p>`,
  },
  re_inadimplencia: {
    titulo: "Inadimplência das hipotecas (CFPB)",
    html: `<p>Percentual das hipotecas com <b>30 a 89 dias</b> de atraso (sinal precoce) e com <b>90 dias ou mais</b> (atraso grave), pelo
      <b>Mortgage Performance Trends</b> do CFPB. A média histórica usa toda a série (desde 2008, inclui a crise).
      A publicação tem defasagem grande: os dados mais recentes são de alguns meses antes da divulgação.</p>`,
  },
  re_zori: {
    titulo: "Aluguel — Zillow Observed Rent Index (ZORI)",
    html: `<p>Aluguel típico pedido nos anúncios, em dólares por mês, ajustado para comparar sempre o mesmo tipo de imóvel (casas, apartamentos
      e multifamily), suavizado. O <b>rent growth</b> é a variação do índice no mês e em 12 meses. Comparar com o HPI mostra se os aluguéis sobem
      mais ou menos que os preços.</p><p class="sub">Fonte: Zillow Research (CSV aberto).</p>`,
  },
  re_zhvi: {
    titulo: "Valor típico do imóvel — Zillow Home Value Index (ZHVI)",
    html: `<p>Valor estimado de um imóvel típico (casas e apartamentos), em dólares, calculado pelo modelo do Zillow sobre <b>todos os imóveis</b>
      da região, vendidos ou não. Por isso muda menos com o tipo de imóvel que foi vendido no mês do que o preço mediano de venda.
      A série principal é a <b>faixa média</b> (imóveis entre o 35º e o 65º percentil de valor), com ajuste sazonal. A <b>faixa baixa</b>
      (5º–35º) e a <b>faixa alta</b> (65º–95º) mostram se o mercado de entrada sobe mais ou menos que o de alto padrão; <b>só casas</b>
      (single-family) e <b>só apartamentos</b> (condo/co-op) separam os tipos.</p><p class="sub">Fonte: Zillow Research (CSV aberto, mensal, desde 2000).</p>`,
  },
  re_termometro: {
    titulo: "Termômetro do mercado — Zillow Market Heat Index",
    html: `<p>Índice do Zillow que resume quem tem mais força na negociação, a partir da velocidade das vendas, da participação de imóveis com corte
      de preço e da relação entre a procura e o estoque. <b>50 = mercado equilibrado</b>; acima de 50 favorece quem vende (imóvel sai rápido, pouca
      negociação), abaixo favorece quem compra. Tem sazonalidade: costuma subir na primavera e cair no fim do ano.</p>
      <p class="sub">Fonte: Zillow Research (CSV aberto, mensal, desde 2019).</p>`,
  },
  re_zillow_acess: {
    titulo: "Acessibilidade pelo Zillow",
    html: `<p><b>Peso da parcela</b>: parcela mensal do financiamento do imóvel típico (ZHVI), com 20% de entrada, sobre a renda mediana mensal
      dos domicílios da região. <b>Renda necessária</b>: renda anual com a qual essa parcela fica em 30% da renda. Os dois são calculados pelo Zillow.
      A linha tracejada é o cálculo do próprio painel (preço mediano do Redfin, taxa da Freddie Mac e renda do Census), para comparar.</p>
      <p class="sub">Fonte: Zillow Research (CSV aberto, mensal, desde 2012).</p>`,
  },
  re_zordi: {
    titulo: "Demanda por aluguel — Zillow Observed Renter Demand Index (ZORDI)",
    html: `<p>Índice do Zillow que mede o interesse dos usuários pelos anúncios de aluguel da região (engajamento com os anúncios). Quanto maior,
      mais procura por imóvel para alugar. Serve para antecipar o aluguel: procura caindo costuma vir antes de rent growth menor.
      É um índice sem unidade; compare a região com ela mesma no tempo e com os EUA.</p><p class="sub">Fonte: Zillow Research (CSV aberto, mensal, desde jun/2020).</p>`,
  },
  re_estoque_zillow: {
    titulo: "Imóveis à venda (Zillow)",
    html: `<p>Número de anúncios ativos de venda no Zillow no mês (casas e apartamentos), média móvel. É a única medida de estoque publicada por
      cidade e por bairro; no país e nas MSAs o painel usa o estoque do Realtor.com.</p><p class="sub">Fonte: Zillow Research (CSV aberto, mensal, desde 2018).</p>`,
  },
  re_bairros: {
    titulo: "Bairros",
    html: `<p>Todos os bairros que o Zillow publica para a cidade, com o último dado de cada um. A linha da cidade serve de referência.
      Clique num bairro para ver os gráficos dele contra a cidade. Os limites dos bairros são os do Zillow, não os oficiais da prefeitura.</p>`,
  },
  re_zips: {
    titulo: "ZIPs (códigos postais)",
    html: `<p>Os ZIPs que o Zillow associa à cidade, com o último dado de cada um. Diferente dos bairros, por ZIP o Zillow publica também o
      <b>aluguel (ZORI)</b>, o que permite ver o aluguel de 12 meses sobre o valor do imóvel (rentabilidade bruta, cálculo do painel).
      O Zillow não informa a que bairro cada ZIP pertence; um ZIP pode cobrir partes de vários bairros. Busque pelo código ou pelo condado.</p>`,
  },
  re_comparar: {
    titulo: "Comparar MSAs",
    html: `<p>As 50 maiores regiões metropolitanas dos EUA lado a lado, com o último dado de cada fonte. A linha <b>Estados Unidos</b> serve de referência.
      Cada indicador vem da fonte indicada no rodapé; nas metrópoles divididas, o HPI e os dados do Redfin são da divisão principal.</p>`,
  },
  re_case_shiller: {
    titulo: "S&P CoreLogic Case-Shiller",
    html: `<p>Índice de preços de casas da <b>S&P Dow Jones Indices</b>, com dados da Cotality (antiga CoreLogic). Como o FHFA, usa
      <b>vendas repetidas</b> do mesmo imóvel, mas a partir dos registros públicos de todas as transações (não só as hipotecas de Fannie Mae e
      Freddie Mac) e com peso maior para os imóveis mais caros. Por isso costuma oscilar mais que o FHFA.</p>
      <ul><li><b>Nacional</b> e <b>composto de 20 cidades</b>: no País.</li>
      <li><b>As 20 metrópoles do composto</b>: nas Regiões, só para essas MSAs.</li></ul>
      <p class="sub">Séries dessazonalizadas, mensais, com defasagem de cerca de 2 meses. Coletadas pelo FRED.</p>`,
  },
  re_pendentes: {
    titulo: "Vendas pendentes (Redfin)",
    html: `<p>Imóveis que entraram em contrato no mês e ainda não fecharam. Como o fechamento leva de 30 a 60 dias, as vendas pendentes
      <b>antecipam</b> as vendas concluídas.</p><p class="sub">Fonte: Redfin Data Center, mensal, sem ajuste sazonal.</p>`,
  },
  re_starts: {
    titulo: "Construções iniciadas (housing starts)",
    html: `<p>Unidades residenciais cuja obra começou no mês, pela pesquisa <b>New Residential Construction</b> do Census, em taxa anual
      dessazonalizada. A licença vem antes e o início da obra vem depois: a distância entre as duas linhas mostra licenças que ainda não viraram obra.</p>
      <p class="sub">Fonte: US Census Bureau, via FRED (HOUST, HOUST1F, HOUST5F). Só nacional.</p>`,
  },
  re_spread: {
    titulo: "Spread da hipoteca sobre o Treasury",
    html: `<p>Diferença entre a hipoteca fixa de 30 anos (Freddie Mac PMMS) e o Treasury de 10 anos (média da semana da pesquisa).
      O Treasury de 10 anos é a referência porque a hipoteca de 30 anos costuma ser quitada ou refinanciada em cerca de 10 anos.
      Spread alto indica crédito imobiliário mais caro que o normal (risco de pré-pagamento, demanda fraca pelos títulos lastreados em hipotecas).</p>
      <p class="sub">Fontes: Freddie Mac e Tesouro dos EUA (H.15 do Fed), via FRED.</p>`,
  },
  re_nmdb_perf: {
    titulo: "Atraso, execução e carência (FHFA NMDB)",
    html: `<p>Estatísticas trimestrais de performance das hipotecas publicadas pela <b>FHFA</b> a partir do National Mortgage Database:</p>
      <ul><li><b>30 a 89 dias</b> e <b>90 dias ou mais</b> de atraso;</li>
      <li><b>Em execução (foreclosure):</b> hipotecas em processo de retomada do imóvel;</li>
      <li><b>Em carência (forbearance):</b> pagamentos suspensos por acordo (muito usado na pandemia).</li></ul>
      <p>É mais recente que o CFPB e cobre as 100 maiores MSAs; nas metrópoles divididas, a divisão principal.</p>`,
  },
  re_vacancia: {
    titulo: "Vacância de aluguel e taxa de propriedade",
    html: `<p>Pela <b>Housing Vacancy Survey</b> do Census: a <b>vacância de aluguel</b> é a parcela dos imóveis para alugar que está vazia;
      a <b>taxa de propriedade</b> é a parcela dos domicílios que é dona do imóvel em que mora. Vacância baixa sustenta a alta dos aluguéis.</p>
      <p class="sub">Trimestral, só nacional. Via FRED (RRVRUSQ156N e RHORUSQ156N).</p>`,
  },
  re_br_fipezap: {
    titulo: "Índice FipeZAP — preços anunciados",
    html: `<p>Calculado pela <b>FIPE</b> a partir dos anúncios dos portais do Grupo OLX (ZAP, Viva Real e OLX). Mede o <b>preço pedido</b> por m²,
      não o preço de fechamento: em mercado fraco, a distância entre os dois aumenta. Os valores mensais são médias móveis de 3 meses.</p>
      <ul><li><b>Brasil:</b> índice composto das cidades acompanhadas, ponderado pela população.</li>
      <li><b>Real:</b> variação nominal descontada do IPCA de 12 meses: (1 + nominal) ÷ (1 + IPCA) − 1 (cálculo do painel).</li></ul>`,
  },
  re_br_yield: {
    titulo: "Rental yield (FipeZAP)",
    html: `<p>Aluguel anual pedido dividido pelo preço de venda pedido, para o mesmo tipo de imóvel. A FIPE publica a taxa mensal; o painel mostra
      em % ao ano (× 12). É um retorno <b>bruto e indicativo</b>: não desconta vacância, impostos, condomínio nem manutenção.</p>`,
  },
  re_br_abrainc: {
    titulo: "Indicadores ABRAINC/FIPE",
    html: `<p>Lançamentos, vendas, entregas, distratos e oferta de unidades novas das <b>incorporadoras associadas à ABRAINC</b>, calculados pela FIPE.
      É uma amostra das grandes incorporadoras (cerca de 20), não o mercado inteiro, e só existe para o Brasil.</p>
      <ul><li><b>MAP:</b> médio e alto padrão; <b>MCMV:</b> Minha Casa Minha Vida.</li>
      <li>Fluxos (lançamentos, vendas, entregas, distratos) aparecem somados em 12 meses; a oferta é estoque no fim do mês.</li></ul>`,
  },
  re_br_vso: {
    titulo: "VSO e meses de estoque (cálculo do painel)",
    html: `<ul><li><b>VSO do mês:</b> unidades vendidas ÷ (oferta no fim do mês anterior + lançamentos do mês), como na definição usual do setor.</li>
      <li><b>Meses de estoque:</b> oferta no fim do mês ÷ média mensal de vendas dos últimos 12 meses (a média evita a volatilidade do mês).</li></ul>
      <p class="sub">Base: Indicadores ABRAINC/FIPE (amostra das associadas).</p>`,
  },
  re_br_sinapi: {
    titulo: "SINAPI — custo da construção",
    html: `<p>Custo médio do m² de projetos residenciais, calculado pelo <b>IBGE</b> com a <b>Caixa</b> a partir de preços de materiais e salários.
      Publicado para o Brasil e por UF (não por cidade). "Preço ÷ custo" compara o preço anunciado do FipeZAP com o custo de construção (cálculo indicativo:
      o custo não inclui terreno, incorporação nem impostos).</p>`,
  },
  re_br_renda: {
    titulo: "Renda domiciliar per capita (PNAD Contínua)",
    html: `<p>Rendimento médio mensal real domiciliar per capita, do <b>IBGE</b> (PNAD Contínua anual), por UF. Base do indicador
      <b>preço ÷ renda</b>: preço de um imóvel de 70 m² ao preço anunciado da cidade dividido pela renda per capita anual da UF
      (cálculo indicativo; cidade e UF são geografias diferentes).</p>`,
  },
  re_br_demografia: {
    titulo: "População e domicílios (IBGE)",
    html: `<p>População estimada pelo IBGE para 1º de julho, <b>de 2024 em diante</b>: só essas são comparáveis entre si. As estimativas anteriores usavam a base de
      2010, e as novas incluem o ajuste de cobertura do Censo (no Brasil, 203 milhões contados no Censo 2022 contra 212 milhões estimados para 2024). Do Censo 2022
      vêm a taxa de crescimento anual de 2010 a 2022 e os domicílios do Censo 2022 por espécie: ocupados, vagos e de uso
      ocasional (veraneio, por exemplo). Vago no Censo é o imóvel sem morador na data da pesquisa, não a vacância de locação.</p>`,
  },
  re_br_itbi: {
    titulo: "Transações efetivas — ITBI de São Paulo",
    html: `<p>Guias do imposto de transmissão (ITBI) pagas na capital paulista, publicadas pela <b>Prefeitura de São Paulo</b>. São transações
      efetivamente registradas, diferente dos preços anunciados do FipeZAP.</p>
      <ul><li><b>Transações:</b> natureza "compra e venda" de imóveis residenciais (padrão de uso do IPTU), pelo mês de pagamento da guia.</li>
      <li><b>Valor:</b> declarado pelo contribuinte; a mediana resiste a valores extremos.</li>
      <li><b>R$/m²:</b> valor ÷ área construída do cadastro do IPTU (inclui áreas comuns; tende a ficar abaixo do R$/m² privativo dos anúncios).</li>
      <li><b>Retomadas:</b> guias de "resolução da alienação fiduciária por inadimplemento", sinal de estresse no crédito imobiliário.</li></ul>`,
  },
  re_br_ranking: {
    titulo: "Ranking das cidades",
    html: `<p>As 56 cidades do Índice FipeZAP lado a lado, com o último dado de cada fonte. Preços e aluguéis são da cidade; SINAPI e renda, da UF;
      população (estimativas de 2024 em diante) e domicílios (Censo 2022), do município. "—" indica que a fonte não publica o dado para a cidade: o painel não estima o que falta.</p>`,
  },
};
