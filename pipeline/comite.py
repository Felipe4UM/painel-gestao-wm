"""
Comitê de Alocação WM — as séries dos gráficos do Power BI do comitê (Panorama Global e Panorama Local),
buscadas direto nas fontes públicas que alimentam a base interna (DB_Wealth, tabela wmcm.fato_comite_powerbi):

- FRED (Fed de St. Louis): PIB e componentes, mercado de trabalho, CPI, PPI, juros, spreads ICE BofA, fiscal e
  endividamento dos EUA. Com FRED_API_KEY usa a API; sem ela, o CSV público do FRED (mesmos dados).
- Banco Central (SGS): IBC-Br, produção de veículos, núcleo do IPCA, NFSP, dívida, crédito.
- IBGE (SIDRA): PIB (taxas e valores encadeados), IPCA por grupo (variação e peso), PNAD Contínua, PIM e PMC.
- Banco Central (Focus): expectativas de PIB, dívida, IPCA 12 meses e Selic por reunião do Copom.
- Ipeadata: só o que não existe nas fontes acima (saldo do Novo Caged com as declarações fora do prazo, expectativa de IPCA
  6 meses). O "com ajuste" do Ipeadata no Caged é o das declarações fora do prazo, não ajuste sazonal: a dessazonalização
  é feita aqui (CAGED_SALDO_DESSAZ).
- No lugar da planilha da Bloomberg e dos processos internos (ETL): OCDE (confiança de consumidores e empresas),
  Fed de Atlanta (Fed Funds implícito nas opções de SOFR), Damodaran (prêmio de risco das ações), soma das empresas
  do S&P 500 (lucro de 12 meses e P/L, do site/dados/sp500.json) e Tesouro Direto (estrutura a termo prefixada, real e inflação implícita, por interpolação).
- Yahoo Finance (não oficial): Ibovespa, dólar, Euro Stoxx 50 e os ETFs da iShares que replicam os índices MSCI,
  para a tabela de retornos dos índices.
- Banco de dados da 4UM (data/banco_4um/comite.json, exportado por pipeline.comite_4um com a VPN): ETTJ da ANBIMA,
  debêntures (no lugar do IDEX), Caged e expectativa de IPCA do Ipeadata e Ibovespa da B3. Entram por cima das
  séries abertas equivalentes; o site usa as do banco quando existem.
- Banco de dados da 4UM, por cópias que exportar_banco() grava com a VPN: confiança da OCDE (internacional.vw_observacoes,
  data/banco_4um/ocde_comite.json) e preços do Tesouro Direto (pipeline.tesouro, data/banco_4um/tesouro_direto.json.gz).
  O banco vale nos meses/dias que a cópia cobre; a fonte aberta completa depois dela (ou tudo, sem a cópia).

O que no Power BI vem da planilha da Bloomberg entra por fontes abertas equivalentes (lista em SUBSTITUTOS_BBG,
mostrada no site): o site não usa a planilha. Cada série que falhar fica com a versão anterior.

Saída: site/dados/comite.json. Uso: py -m pipeline.comite
Com a VPN, atualiza a cópia da OCDE: py -c "from pipeline.comite import exportar_banco; print(exportar_banco())"
"""

import gzip
import io
import json
import os
from datetime import date, datetime, timedelta
from urllib.parse import quote

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE, RAIZ, sem_segredos

ARQ = DIR_DADOS_SITE / "comite.json"
ARQ_BANCO_4UM = RAIZ / "data" / "banco_4um" / "comite.json"  # exportado com a VPN por pipeline.comite_4um
ARQ_REAL_ESTATE_BR = DIR_DADOS_SITE / "realestate" / "br.json.gz"  # gerado por pipeline.real_estate_br
# Setor imobiliário no Painel (Brasil › Crescimento): séries do Real Estate Brasil copiadas para o comitê
IMOBILIARIO_BR = {  # chave no comitê: (fonte no br.json.gz, caminho, nome)
    "RE_BR_VENDA_12M": ("fipezap", ("geo", "br", "venda_12m"), "FipeZAP residencial — preço de venda, variação em 12 meses (%)"),
    "RE_BR_ALUGUEL_12M": ("fipezap", ("geo", "br", "aluguel_12m"), "FipeZAP residencial — aluguel, variação em 12 meses (%)"),
    "RE_BR_YIELD": ("fipezap", ("geo", "br", "yield"), "FipeZAP residencial — rental yield (% a.a.)"),
    "RE_BR_LANCADAS": ("abrainc", ("nacional", "lancadas_total"), "ABRAINC/FIPE — unidades lançadas no mês"),
    "RE_BR_VENDIDAS": ("abrainc", ("nacional", "vendidas_total"), "ABRAINC/FIPE — unidades vendidas no mês"),
}
FONTE_IMOBILIARIO = {"fipezap": "FIPE, Índice FipeZAP", "abrainc": "Indicadores ABRAINC/FIPE"}
INICIO = "2000-01-01"
INICIO_DIARIO = "2010-01-01"  # séries diárias: 15 anos bastam para média e desvio (o arquivo fica leve)

# ---------------- FRED ----------------
# chave: (código no FRED, nome). Os códigos são os mesmos da base interna (Detalhes_Indice), exceto o payroll
# (CES0000000001 do BLS = PAYEMS no FRED) e as séries que substituem a planilha da Bloomberg.
FRED = {
    # PIB e componentes (nominal e real)
    "GDP": "PIB nominal", "GDPC1": "PIB real", "GDPDEF": "Deflator do PIB",
    "PCEC": "Consumo das famílias (nominal)", "PCECC96": "Consumo das famílias (real)",
    "GPDI": "Investimento privado (nominal)", "GPDIC1": "Investimento privado (real)",
    "GCE": "Gasto do governo (nominal)", "GCEC1": "Gasto do governo (real)",
    "EXPGS": "Exportações (nominal)", "EXPGSC1": "Exportações (real)",
    "IMPGS": "Importações (nominal)", "IMPGSC1": "Importações (real)",
    "CP": "Lucro das empresas após impostos", "A191RL1Q225SBEA": "PIB real — trimestre contra o anterior, anualizado",
    # mercado de trabalho
    "JTUJOL": "Vagas abertas (JOLTS)", "LNU03000000": "Desempregados (nível)", "UNRATE": "Taxa de desemprego",
    "PAYEMS": "Payroll (emprego não agrícola)", "ICSA": "Pedidos iniciais de seguro-desemprego",
    "SAHMREALTIME": "Regra de Sahm", "FRBKCLMCILA": "Indicador de condições do mercado de trabalho (KC Fed)",
    "HCOMPBS": "Remuneração por hora", "OPHPBS": "Produtividade por hora", "ULCBS": "Custo unitário do trabalho",
    # consumo, imóveis e crédito das famílias
    "DRCCLACBS": "Inadimplência do cartão de crédito", "USSTHPI": "Preço das casas (FHFA)",
    "PERMIT": "Licenças de construção", "HSN1F": "Vendas de casas novas", "EXHOSLUSM495S": "Vendas de casas usadas",
    "UMCSENT": "Sentimento do consumidor (Univ. de Michigan)",
    # inflação
    "CUSR0000SA0": "CPI cheio", "CUSR0000SA0L1E": "CPI núcleo", "CUSR0000SAS": "CPI serviços",
    "CUSR0000SA0E": "CPI energia", "CUSR0000SAF1": "CPI alimentos", "CUUR0000SACL1E": "CPI bens ex-alimentos e energia",
    "CUUR0000SAF11": "CPI alimentação no domicílio",
    "PPIFIS": "PPI demanda final", "PPIDGS": "PPI bens", "PPIDSS": "PPI serviços",
    "EXPINF1YR": "Inflação esperada 1 ano (Fed de Cleveland)", "EXPINF2YR": "Inflação esperada 2 anos (Fed de Cleveland)",
    "EXPINF5YR": "Inflação esperada 5 anos (Fed de Cleveland)", "T5YIE": "Breakeven 5 anos (Treasury x TIPS)",
    "RTWEXBGS": "Dólar real amplo (Fed)",
    # juros
    "KCPRU": "Incerteza da política monetária (KC Fed)", "DGS10": "Treasury 10 anos", "DGS2": "Treasury 2 anos",
    "FEDTARMD": "Fed Funds — mediana das projeções do FOMC", "GDPC1MD": "PIB real — mediana das projeções do FOMC",
    # crédito corporativo (ICE BofA)
    "BAMLC0A1CAAA": "Spread AAA", "BAMLC0A2CAA": "Spread AA", "BAMLC0A3CA": "Spread A", "BAMLC0A4CBBB": "Spread BBB",
    "BAMLH0A1HYBB": "Spread BB", "BAMLH0A2HYB": "Spread B",
    "BAMLC0A0CM": "Spread grau de investimento (IG)", "BAMLH0A0HYM2": "Spread high yield (HY)",
    "BAMLEMCBPIOAS": "Spread emergentes (corporativos)",
    "BAMLC0A0CMEY": "Yield grau de investimento (IG)", "BAMLH0A0HYM2EY": "Yield high yield (HY)",
    "BAMLEMCBPIEY": "Yield emergentes (corporativos)",
    "BAMLCC0A0CMTRIV": "Retorno total IG (índice)", "BAMLHYH0A0HYM2TRIV": "Retorno total HY (índice)",
    # renda variável
    "VIXCLS": "VIX", "SP500": "S&P 500", "NASDAQCOM": "Nasdaq Composite",
    # pesquisas regionais do Fed (difusão; no lugar dos PMIs de manufatura, que não têm fonte aberta)
    "GACDFSA066MSFRBPHI": "Fed da Filadélfia — atividade industrial", "NOCDFSA066MSFRBPHI": "Fed da Filadélfia — novos pedidos",
    "GACDISA066MSFRBNY": "Fed de Nova York (Empire State) — condições gerais",
    # fiscal e endividamento
    "FGRECPT": "Receita do governo federal", "FGEXPND": "Despesa do governo federal",
    "FYFSGDA188S": "Resultado do governo federal (% do PIB)",
    "W008RC1Q027SBEA": "Impostos do resto do mundo", "B075RC1Q027SBEA": "Impostos sobre lucro das empresas",
    "A074RC1Q027SBEA": "Impostos sobre a renda das pessoas", "W007RC1Q027SBEA": "Impostos sobre produção e importação",
    "B096RC1Q027SBEA": "Subsídios", "B092RC1Q027SBEA": "Juros pagos a pessoas e empresas",
    "B093RC1Q027SBEA": "Juros pagos ao resto do mundo",
    "BCNSDODNS": "Dívida das empresas não financeiras", "CMDEBT": "Dívida das famílias", "FGSDODNS": "Dívida do governo federal",
}
FRED_DIARIAS = {"KCPRU", "DGS10", "DGS2", "VIXCLS", "T5YIE", "SP500", "NASDAQCOM"} | {k for k in FRED if k.startswith("BAML")}
# CPI do BLS: no FRED as séries com ajuste sazonal têm outro código (os sem ajuste, CUUR..., são iguais)
FRED_CODIGO = {"CUSR0000SA0": "CPIAUCSL", "CUSR0000SA0L1E": "CPILFESL", "CUSR0000SA0E": "CPIENGSL", "CUSR0000SAF1": "CPIUFDSL"}
URL_FRED_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"

# ---------------- Banco Central (SGS) ----------------
SGS = {
    "24364": "IBC-Br (dessazonalizado)", "29602": "IBC-Br agropecuária", "29604": "IBC-Br indústria",
    "29606": "IBC-Br serviços", "29608": "IBC-Br ex-agropecuária", "29610": "IBC-Br impostos",
    "1374": "Produção de veículos leves", "1377": "Produção de motocicletas", "28553": "Tráfego de veículos pesados nas estradas (ABCR)",
    "4466": "Núcleo do IPCA (médias aparadas com suavização)", "4189": "Selic acumulada no mês (anualizada)",
    "433": "IPCA (mensal)",
    "13762": "Dívida bruta do governo geral (% PIB)", "4513": "Dívida líquida do setor público (% PIB)",
    "5727": "NFSP nominal — setor público", "5718": "NFSP nominal — Governo Federal", "5719": "NFSP nominal — Banco Central",
    "5720": "NFSP nominal — estados e municípios", "5723": "NFSP nominal — estatais",
    "5760": "NFSP juros — setor público", "5751": "NFSP juros — Governo Federal", "5752": "NFSP juros — Banco Central",
    "5753": "NFSP juros — estados e municípios", "5756": "NFSP juros — estatais",
    "4173": "DPMFi — câmbio", "4174": "DPMFi — TR", "4175": "DPMFi — IGP-M", "4176": "DPMFi — IGP-DI",
    "4177": "DPMFi — Over/Selic", "4178": "DPMFi — prefixado", "4179": "DPMFi — TJLP", "4180": "DPMFi — outros",
    "12001": "DPMFi — IPCA", "12002": "DPMFi — INPC", "10619": "DPF — prazo médio (meses)", "10620": "DPF — duration (meses)",
    "20635": "Concessões PJ (recursos livres)", "20662": "Concessões PF (recursos livres)",
    "20784": "Spread PJ", "20785": "Spread PF", "20853": "Prazo médio das concessões PJ", "20854": "Prazo médio das concessões PF",
    "21085": "Inadimplência total (recursos livres)", "21086": "Inadimplência PJ (recursos livres)",
    "21112": "Inadimplência PF (recursos livres)",
    "25351": "ICC total", "25352": "ICC PJ", "25353": "ICC PF", "29034": "Comprometimento de renda das famílias",    "28847": "Empresas — mercado de crédito", "28851": "Empresas — mercado de capitais",
    "28197": "Governo — mercado de crédito", "28198": "Governo — mercado de capitais",
    "28763": "Empregos formais (estoque do Novo Caged)",
}

# ---------------- IBGE (SIDRA) ----------------
URL_SIDRA = "https://apisidra.ibge.gov.br/values/t/{t}/n1/all/v/{v}/p/all{c}"
SIDRA = {  # chave: (tabela, variável, classificação/categoria, nome)
    "TX_TRIM_PIB": (5932, 6564, "/c11255/90707", "PIB — trimestre contra o anterior (dessaz.)"),
    "TX_ANUAL_PIB": (5932, 6561, "/c11255/90707", "PIB — trimestre contra o mesmo trimestre do ano anterior"),
    "TX_ACUM_4T_PIB": (5932, 6562, "/c11255/90707", "PIB — acumulado em 4 trimestres"),
    "PIB_VOLUME_SA": (1621, 584, "/c11255/90707", "PIB — índice de volume dessazonalizado"),
    "PIB_VE": (6612, 9318, "/c11255/90707", "PIB (valores encadeados)"),
    "PIB_AGRO_VE": (6612, 9318, "/c11255/90687", "Agropecuária (valores encadeados)"),
    "PIB_INDUSTRIA_VE": (6612, 9318, "/c11255/90691", "Indústria (valores encadeados)"),
    "PIB_SERVICOS_VE": (6612, 9318, "/c11255/90696", "Serviços (valores encadeados)"),
    "PIB_IMPOSTOS_VE": (6612, 9318, "/c11255/90706", "Impostos (valores encadeados)"),
    "PIB_CONSUMO_FAMILIAS_VE": (6612, 9318, "/c11255/93404", "Consumo das famílias (valores encadeados)"),
    "PIB_CONSUMO_GOVERNO_VE": (6612, 9318, "/c11255/93405", "Consumo do governo (valores encadeados)"),
    "PIB_FBCF_VE": (6612, 9318, "/c11255/93406", "Investimento — FBCF (valores encadeados)"),
    "PIB_EXPORTACOES_VE": (6612, 9318, "/c11255/93407", "Exportações (valores encadeados)"),
    "PIB_IMPORTACOES_VE": (6612, 9318, "/c11255/93408", "Importações (valores encadeados)"),
    "PNADC_OCUPADOS": (6318, 1641, "/c629/32387", "Pessoas ocupadas (PNAD Contínua)"),
    "PNADC_RENDIMENTO_MEDIO": (6390, 5933, "", "Rendimento médio real habitual (PNAD Contínua)"),
    "PNADC_RENDIMENTO_NOMINAL": (6390, 5929, "", "Rendimento médio nominal habitual (PNAD Contínua)"),
    "PNADC_TDESOC": (6381, 4099, "", "Taxa de desocupação (PNAD Contínua)"),
    "PNADC_TPART": (6461, 4096, "", "Taxa de participação na força de trabalho (PNAD Contínua)"),
    "PIM_PRODUCAO_INDUSTRIAL": (8888, 12606, "/c544/129314", "Produção industrial (PIM)"),
    "PMC_VOLUME_VAREJO": (8880, 7169, "/c11046/56734", "Volume de vendas no varejo (PMC)"),
}
# PNAD Contínua: empregados por posição na ocupação (tabela 6320, variável 4090) — mesmos recortes das séries
# PNADC12_* do Ipeadata que o Power BI usa
PNAD_POSICAO = {
    "PNADC12_ESP12": ("96166", "Empregados — total"),
    "PNADC12_ESPCC12": ("31722", "Setor privado com carteira"), "PNADC12_ESPSC12": ("31723", "Setor privado sem carteira"),
    "PNADC12_ESPUBCC12": ("31728", "Setor público com carteira"), "PNADC12_ESPUBSC12": ("31729", "Setor público sem carteira"),
    "PNADC12_TRDOMCC12": ("31725", "Doméstico com carteira"), "PNADC12_TRDOMCS12": ("31726", "Doméstico sem carteira"),
}
# IPCA por grupo: variação mensal (63), acumulada em 12 meses (2265) e peso (66). Tabela 1419 até 2019, 7060 depois.
GRUPOS_IPCA = {
    "IPCA": ("7169", "Índice geral"), "ALIMENTACAO": ("7170", "Alimentação e bebidas"), "HABITACAO": ("7445", "Habitação"),
    "ARTIGOS_RESIDENCIA": ("7486", "Artigos de residência"), "VESTUARIO": ("7558", "Vestuário"),
    "TRANSPORTES": ("7625", "Transportes"), "SAUDE": ("7660", "Saúde e cuidados pessoais"),
    "DESPESAS_PESSOAIS": ("7712", "Despesas pessoais"), "EDUCACAO": ("7766", "Educação"), "COMUNICACAO": ("7786", "Comunicação"),
}
VARIAVEIS_IPCA = {"63": "M", "2265": "12M", "66": "PESO"}

# ---------------- Ipeadata (só o que não há nas fontes acima) ----------------
URL_IPEA = "https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='{}')"
IPEA = {"CAGED12_SALDONAJU12": "Novo Caged — saldo com declarações fora do prazo, sem ajuste sazonal (Ipea)",
        "BM12_IPCAEXP612": "Expectativa de IPCA 6 meses (Ipea, a partir do Focus)"}

# ---------------- Focus ----------------
URL_FOCUS = "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/"
FOCUS_ANUAL = {"PIB": "PIB Total", "DBGG": "Dívida bruta do governo geral", "DLSP": "Dívida líquida do setor público"}

# ---------------- Substitutos abertos da planilha da Bloomberg e dos processos internos ----------------
URL_OCDE = ("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,4.1/BRA+USA.M.BCICP+CCICP.IX._Z.AA...H"
            "?startPeriod=2000-01&format=csvfilewithlabels")
# As mesmas séries no banco da 4UM (internacional.series, consultas OECD_CONF_EMPRESARIAL/CONSUMIDOR do DF_CLI 4.1:
# índice com ajuste de amplitude, média de longo prazo = 100, igual ao IX._Z.AA...H acima)
OCDE_BANCO = {"OCDE_BCICP_USA": "OECD_CONF_EMPRESARIAL:USA", "OCDE_CCICP_USA": "OECD_CONF_CONSUMIDOR:USA",
              "OCDE_BCICP_BRA": "OECD_CONF_EMPRESARIAL:BRA", "OCDE_CCICP_BRA": "OECD_CONF_CONSUMIDOR:BRA"}
COPIA_OCDE = "ocde_comite"
URL_DAMODARAN = "https://pages.stern.nyu.edu/~adamodar/pc/implprem/ERPbymonth.xlsx"
URL_ATLANTA = ("https://www.atlantafed.org/-/media/Project/Atlanta/FRBA/Documents/research-and-data/data/"
               "market-probability-tracker/mpt_histdata.xlsx")
NAVEGADOR = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36"}
# Yahoo Finance (não oficial): fechamento diário dos últimos 6 anos (a tabela de retornos vai até 60 meses).
# Os índices MSCI não estão no Yahoo: entram os ETFs da iShares que os replicam.
URL_YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range=6y&interval=1d"
YAHOO = {
    "YH_IBOV": ("^BVSP", "Ibovespa (pontos)"), "YH_USDBRL": ("BRL=X", "Dólar (R$ por US$)"),
    "YH_STOXX50": ("^STOXX50E", "Euro Stoxx 50"), "YH_URTH": ("URTH", "MSCI World (ETF iShares URTH)"),
    "YH_EEM": ("EEM", "MSCI Emerging Markets (ETF iShares EEM)"),
    "YH_IDEV": ("IDEV", "MSCI World ex-USA (ETF iShares IDEV)"), "YH_MCHI": ("MCHI", "MSCI China (ETF iShares MCHI)"),
}
# Estrutura a termo pelo Tesouro Direto: vértices da ETTJ da ANBIMA usada na base interna (dias úteis -> anos)
VERTICES = {252: 1, 504: 2, 1260: 5, 2268: 9, 2520: 10}
SEM_REAL = {252, 504}
# Título a poucos dias do vencimento distorce a taxa (no IPCA+, a inflação do mês já conhecida pesa demais): fica de fora
MIN_DIAS = {"PRE": 30, "IPCA": 365}

# Onde o Power BI usa a planilha da Bloomberg e o que o site usa no lugar (aparece no site, em cada gráfico)
SUBSTITUTOS_BBG = {
    "PIB EUA (expectativa 2026-28)": "Mediana das projeções do FOMC para o PIB real (FRED GDPC1MD)",
    "Existing Home Sales": "Vendas de casas usadas (NAR, via FRED EXHOSLUSM495S; o FRED guarda só os últimos 13 meses)",
    "New Home Sales": "Vendas de casas novas (Census, FRED HSN1F)",
    "Sentimento dos Consumidores": "Universidade de Michigan (FRED UMCSENT)",
    "Breakeven EUA 1/2/5 anos": "Inflação esperada do Fed de Cleveland 1, 2 e 5 anos (FRED EXPINF1YR/2YR/5YR)",
    "Yield IG / HY / Emergentes": "ICE BofA effective yield (FRED BAMLC0A0CMEY, BAMLH0A0HYM2EY, BAMLEMCBPIEY)",
    "Spreads IG / HY / Emergentes": "ICE BofA OAS (FRED BAMLC0A0CM, BAMLH0A0HYM2, BAMLEMCBPIOAS)",
    "Retornos de crédito EUA": "Índices de retorno total ICE BofA (FRED BAMLCC0A0CMTRIV, BAMLHYH0A0HYM2TRIV)",
    "Curva de juros EUA": "Curva diária do Tesouro americano (treasury.gov), já usada na seção Mundo · Juros",
    "WIRP (juros implícitos do Fed)": "Fed de Atlanta (Market Probability Tracker, opções de SOFR) e mediana do FOMC (FRED FEDTARMD)",
    "PMIs Brasil e EUA": "PMIs da S&P Global (composto, indústria e serviços) do processo interno do Power BI, no banco da 4UM "
                         "(DB_Wealth etl.pmi_br e etl.pmi_us); sem o banco, confiança empresarial da OCDE e pesquisas regionais do Fed",
    "Earnings S&P 500 e P/L": "Lucro de 12 meses e P/L do S&P 500 pela soma das empresas do índice "
                              "(balanços da SEC e cotações do Yahoo, como em Mundo › Empresas › S&P 500)",
    "Confiança FGV": "Confiança do consumidor e empresarial da OCDE para o Brasil (proxy; a FGV não tem API aberta)",
    "Breakeven e Yield soberano Brasil, ETTJ": "Taxas do Tesouro Direto interpoladas nos vértices de 1, 2, 5, 9 e 10 anos",
    "Equity Risk Premium (ETL)": "Prêmio de risco implícito do S&P 500 (Damodaran, ERP T12m)",
    "Performance dos mercados": "S&P 500 e Nasdaq pelo FRED; Ibovespa, dólar, Euro Stoxx 50 e ETFs da iShares dos índices MSCI pelo Yahoo Finance",
    "Expectativa PIB Brasil": "Boletim Focus (mediana) para 2026, 2027 e 2028",
    "Estimativa de juros Brasil": "Focus: Selic esperada por reunião do Copom",
    "Curva de juros Brasil": "Curva DI da B3 e Tesouro Direto, já usadas na seção Brasil · Juros",
}


def _serie(s, casas=4):
    s = s.dropna().sort_index()
    return {"datas": [d.strftime("%Y-%m-%d") for d in s.index], "valores": [round(float(v), casas) for v in s.values]}


def _fred(cod):
    # API (com chave) ou CSV público (sem chave), com o banco da 4UM por cima nas datas que ele cobre. Antes, sem chave,
    # o CSV só completava depois da última data do banco: série que entrou no banco há pouco (high yield, desde dez/2025)
    # ficava sem o histórico anterior
    ini = INICIO_DIARIO if cod in FRED_DIARIAS else INICIO
    from pipeline.offshore import _fred as fred_4um
    from pipeline.banco_4um import serie as do_banco
    codigo_fred = FRED_CODIGO.get(cod, cod)
    bls = do_banco("bls", cod) if do_banco("fred", codigo_fred) is None else None
    if bls is not None and bls.index[0] <= pd.Timestamp(ini) + pd.Timedelta(days=400):
        # CPI que o banco guarda pelo código do BLS (não pelo do FRED): banco inteiro; o FRED só traz o que saiu depois
        from pipeline.banco_4um import sobrepor
        from pipeline.offshore import _fred_api, _fred_csv
        desde, chave = (bls.index[-1] + pd.Timedelta(days=1)).strftime("%Y-%m-%d"), os.environ.get("FRED_API_KEY")
        try:
            ponta = _fred_api(codigo_fred, chave, desde, vazio_ok=True) if chave else _fred_csv(codigo_fred, desde)
        except Exception:
            ponta = None
        s = sobrepor("bls", cod, ponta)
        return s[s.index >= pd.Timestamp(ini)]
    return fred_4um(codigo_fred, os.environ.get("FRED_API_KEY"), ini=ini)


def _sidra(tabela, variavel, classe=""):
    r = requests.get(URL_SIDRA.format(t=tabela, v=variavel, c=classe), timeout=120)
    r.raise_for_status()
    todas = r.json()
    linhas = todas[1:]
    trimestral = str(todas[0].get("D3N", "")).strip().lower() == "trimestre"  # "Trimestre Móvel" é mensal
    pontos = {}
    for l in linhas:
        if l.get("V") in (None, "", "...", "-", "X"):
            continue
        p = l["D3C"]  # 202601 (mês ou trimestre)
        # PIB: trimestre datado pelo 1º mês. PNAD trimestral (ex.: tabela 6461, "202603" = 3º trimestre): datada pelo
        # último mês do trimestre, como o trimestre móvel da PNAD (jun-jul-ago -> agosto). Meses e trimestres móveis: o próprio mês.
        if tabela in (5932, 1621, 6612):
            mes = int(p[4:]) * 3 - 2
        elif trimestral:
            mes = int(p[4:]) * 3
        else:
            mes = int(p[4:])
        pontos[pd.Timestamp(int(p[:4]), mes, 1)] = float(l["V"])
    if not pontos:
        raise ValueError(f"SIDRA {tabela}/{variavel}: vazio")
    return pd.Series(pontos).sort_index()


def _ipca_grupos():
    """Variação mensal, em 12 meses e peso de cada grupo do IPCA (tabelas 1419 e 7060 emendadas)."""
    cats = ",".join(c for c, _ in GRUPOS_IPCA.values())
    saida = {}
    for tabela in (1419, 7060):
        r = requests.get(f"https://apisidra.ibge.gov.br/values/t/{tabela}/n1/all/v/63,2265,66/p/all/c315/{cats}", timeout=180)
        r.raise_for_status()
        por_cat = {c: k for k, (c, _) in GRUPOS_IPCA.items()}
        for l in r.json()[1:]:
            if l.get("V") in (None, "", "...", "-", "X"):
                continue
            chave = f"IPCA_{por_cat[l['D4C']]}_{VARIAVEIS_IPCA[l['D2C']]}"
            saida.setdefault(chave, {})[pd.Timestamp(int(l["D3C"][:4]), int(l["D3C"][4:]), 1)] = float(l["V"])
    return {k: pd.Series(v).sort_index() for k, v in saida.items()}


def _pnad_posicao():
    cats = ",".join(c for c, _ in PNAD_POSICAO.values())
    r = requests.get(f"https://apisidra.ibge.gov.br/values/t/6320/n1/all/v/4090/p/all/c11913/{cats}", timeout=120)
    r.raise_for_status()
    por_cat = {c: k for k, (c, _) in PNAD_POSICAO.items()}
    saida = {}
    for l in r.json()[1:]:
        if l.get("V") in (None, "", "...", "-", "X"):
            continue
        saida.setdefault(por_cat[l["D4C"]], {})[pd.Timestamp(int(l["D3C"][:4]), int(l["D3C"][4:]), 1)] = float(l["V"])
    return {k: pd.Series(v).sort_index() for k, v in saida.items()}


def _ipea(cod):
    r = requests.get(URL_IPEA.format(cod), timeout=90)  # o Ipeadata às vezes não responde: a série fica com a versão anterior
    r.raise_for_status()
    v = r.json()["value"]
    s = pd.Series({pd.Timestamp(x["VALDATA"][:10]): x["VALVALOR"] for x in v if x.get("VALVALOR") is not None}, dtype=float)
    if s.empty:
        raise ValueError(f"Ipeadata {cod}: vazio")
    return s.sort_index()


def _olinda(recurso, filtro, campos):
    url = f"{URL_FOCUS}{recurso}?$filter={quote(filtro)}&$select={campos}&$format=json&$top=100000"
    r = requests.get(url, timeout=120)
    r.raise_for_status()
    return pd.DataFrame(r.json().get("value", []))


def _focus():
    """Mediana do Focus: PIB e dívida por ano (histórico desde 3 anos atrás), IPCA 12 meses à frente e Selic por reunião."""
    hoje = date.today()
    saida = {}
    for chave, indicador in FOCUS_ANUAL.items():
        df = _olinda("ExpectativasMercadoAnuais", f"Indicador eq '{indicador}' and baseCalculo eq 0 and Data ge '{hoje.year - 3}-01-01'",
                     "Data,DataReferencia,Mediana")
        for ano in range(hoje.year - 1, hoje.year + 4):
            sub = df[df["DataReferencia"] == str(ano)].sort_values("Data").drop_duplicates("Data", keep="last") if not df.empty else df
            if len(sub):
                saida[f"FOCUS_{chave}_{ano}"] = pd.Series(sub["Mediana"].astype(float).values, index=pd.to_datetime(sub["Data"]))
    df = _olinda("ExpectativasMercadoInflacao12Meses", "Indicador eq 'IPCA' and baseCalculo eq 0 and Suavizada eq 'S'",
                 "Data,Mediana")
    if not df.empty:
        df = df.sort_values("Data").drop_duplicates("Data", keep="last")
        s = pd.Series(df["Mediana"].astype(float).values, index=pd.to_datetime(df["Data"]))
        saida["FOCUS_IPCA_12M"] = s.resample("MS").mean()  # média do mês, como a série do Ipeadata
    # Selic por reunião: última pesquisa de cada reunião futura, e o histórico das últimas 8 semanas
    df = _olinda("ExpectativasMercadoSelic", f"baseCalculo eq 0 and Data ge '{date.fromordinal(hoje.toordinal() - 70):%Y-%m-%d}'",
                 "Data,Reuniao,Mediana")
    copom = {}
    if not df.empty:
        df["Data"] = pd.to_datetime(df["Data"])
        datas = sorted(pd.Timestamp(d) for d in df["Data"].unique())
        refs = {"hoje": datas[-1], "1 mês atrás": max([d for d in datas if d <= datas[-1] - timedelta(days=28)] or [datas[0]])}
        for rotulo, dia in refs.items():
            sub = df[df["Data"] == dia]
            copom[rotulo] = {"data": pd.Timestamp(dia).strftime("%Y-%m-%d"),
                             "reunioes": [{"reuniao": r, "selic": round(float(m), 2)} for r, m in zip(sub["Reuniao"], sub["Mediana"])]}
    return saida, copom


def exportar_banco():
    """Com a VPN: grava as séries de confiança da OCDE do banco da 4UM (internacional.vw_observacoes, desde INICIO)
    em data/banco_4um/ocde_comite.json. Devolve um resumo."""
    from pipeline.banco_4um import consultar, salvar, serie_json
    codigos = ", ".join(f"'{c}'" for c in OCDE_BANCO.values())
    df = consultar(f"SELECT serie_codigo, data, valor FROM internacional.vw_observacoes WHERE serie_codigo IN ({codigos}) "
                   f"AND data >= '{INICIO}' AND valor IS NOT NULL", "4UM_MERCADO")
    dados = {}
    for chave, cod in OCDE_BANCO.items():
        g = df[df["serie_codigo"] == cod]
        if not g.empty:
            dados[chave] = serie_json(pd.Series(g["valor"].astype(float).values, index=pd.to_datetime(g["data"])), casas=10)
    if not dados:
        raise ValueError("OCDE: nenhuma série no banco")
    arq = salvar(COPIA_OCDE, dados)
    return "OCDE: " + ", ".join(f"{k} até {v['datas'][-1]}" for k, v in dados.items()) + f" -> {arq.name}"


def _ocde_banco():
    """Séries da OCDE da cópia do banco ({chave: pd.Series}), ou {}."""
    from pipeline.banco_4um import copia, serie_de_json
    c = copia(COPIA_OCDE) or {}
    saida = {k: serie_de_json(v) for k, v in (c.get("dados") or {}).items()}
    return {k: s for k, s in saida.items() if s is not None}


def _ocde_publica():
    r = requests.get(URL_OCDE, headers=NAVEGADOR, timeout=120)
    r.raise_for_status()
    df = pd.read_csv(io.StringIO(r.text))
    saida = {}
    for (pais, medida), g in df.groupby(["REF_AREA", "MEASURE"]):
        s = pd.Series(g["OBS_VALUE"].astype(float).values, index=pd.to_datetime(g["TIME_PERIOD"]))
        saida[f"OCDE_{medida}_{pais}"] = s.sort_index()
    if not saida:
        raise ValueError("OCDE: vazio")
    return saida


def _ocde():
    """Confiança da OCDE: banco da 4UM nos meses da cópia; o SDMX aberto completa depois (ou tudo, sem a cópia).
    Com a cópia, a falha do SDMX não derruba o bloco (ficam os meses do banco)."""
    from pipeline.banco_4um import completar
    banco = _ocde_banco()
    try:
        publica = _ocde_publica()
    except Exception:
        if not banco:
            raise
        publica = {}
    return {k: completar(banco.get(k), publica.get(k)) for k in sorted(set(banco) | set(publica), key=lambda k: k[-3:] + k)}


def _damodaran():
    r = requests.get(URL_DAMODARAN, headers=NAVEGADOR, timeout=120)
    r.raise_for_status()
    h = pd.read_excel(io.BytesIO(r.content), sheet_name="Historical ERP")
    h = h[pd.to_datetime(h["Start of month"], errors="coerce").notna()]
    s = pd.to_numeric(h["ERP (T12m)"], errors="coerce").set_axis(pd.to_datetime(h["Start of month"])) * 100
    return s.dropna()


def _sp500_empresas():
    """Lucro de 12 meses (US$ bi) e P/L do S&P 500 pela soma das empresas do índice (site/dados/sp500.json, gerado por
    pipeline.sp500 com os balanços da SEC e as cotações do Yahoo). Lucro de 12 meses encadeado sobre as mesmas empresas
    de um trimestre para o outro (nível final = soma atual)."""
    from pipeline.sp500 import ARQ as ARQ_SP500
    d = json.loads(ARQ_SP500.read_text(encoding="utf-8"))
    t = d["lucro_12m"]
    lucro = pd.Series(t["valores"], index=pd.to_datetime(t["datas"]), dtype=float) / 1e3  # US$ milhões -> bilhões
    p = d["pl_historico"]
    pl = pd.Series(p["valores"], index=pd.to_datetime(p["datas"]), dtype=float)
    if lucro.empty or pl.empty:
        raise ValueError("sp500.json sem lucro ou P/L")
    return {"SP500_LUCRO12M": lucro, "SP500_PL": pl}


def _atlanta():
    """Taxa média implícita (Fed Funds, %) por janela trimestral, na data mais recente e um mês antes."""
    r = requests.get(URL_ATLANTA, headers=NAVEGADOR, timeout=300)
    r.raise_for_status()
    return _ler_atlanta(r.content)


def _ler_atlanta(conteudo):
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    ws = wb["DATA"]
    ws.reset_dimensions()  # a planilha declara uma dimensão errada (1 linha)
    linhas = [x for x in ws.iter_rows(values_only=True) if x[3] == "Rate: mean"]
    df = pd.DataFrame(linhas, columns=["data", "inicio", "faixa", "campo", "valor"])
    df["data"] = pd.to_datetime(df["data"])
    df["valor"] = pd.to_numeric(df["valor"], errors="coerce") / 100  # pontos-base -> %
    datas = sorted(pd.Timestamp(d) for d in df["data"].unique())
    ultima = datas[-1]
    mes_antes = max([d for d in datas if d <= ultima - timedelta(days=28)] or [ultima])
    saida = {}
    for rotulo, dia in (("hoje", ultima), ("1 mês atrás", mes_antes)):
        sub = df[df["data"] == dia].sort_values("inicio")
        saida[rotulo] = {"data": dia.strftime("%Y-%m-%d"), "faixa_atual": str(sub["faixa"].iloc[0]) if len(sub) else None,
                         "pontos": [{"inicio": pd.Timestamp(i).strftime("%Y-%m-%d"), "taxa": round(float(v), 3)}
                                    for i, v in zip(sub["inicio"], sub["valor"]) if pd.notna(v)]}
    return saida


def _yahoo(ticker):
    from urllib.parse import quote as citar
    r = requests.get(URL_YAHOO.format(citar(ticker)), headers=NAVEGADOR, timeout=60)
    r.raise_for_status()
    return _ler_yahoo(r.json(), ticker)


def _ler_yahoo(j, ticker):
    res = (j.get("chart") or {}).get("result") or []
    if not res:
        raise ValueError(f"Yahoo {ticker}: vazio")
    datas = pd.to_datetime(res[0]["timestamp"], unit="s").normalize()
    s = pd.Series(res[0]["indicators"]["quote"][0]["close"], index=datas, dtype=float).dropna()
    return s[~s.index.duplicated(keep="last")]


def _ettj_tesouro():
    """Taxas prefixada e real (IPCA+) do Tesouro Direto interpoladas em 1, 2, 5, 9 e 10 anos, e a inflação implícita.

    Usa a taxa de venda (resgate) da manhã, que existe para todos os títulos em circulação (a de compra só para os
    que estão à venda): curva prefixada = Tesouro Prefixado e, depois do último, Prefixado com Juros Semestrais;
    curva real = IPCA+ e IPCA+ com Juros Semestrais. Ficam de fora títulos muito perto do vencimento (MIN_DIAS); sem
    título antes do vértice, o vértice fica sem valor (nunca extrapola). Real e implícita só de 5 anos para cima:
    o Tesouro Direto não tem NTN-B curta suficiente. Fechamento semanal."""
    from pipeline import tesouro
    if not tesouro.ARQ.exists():
        tesouro.baixar()
    d = tesouro.carregar()
    d = d[d["Data Base"] >= "2010-01-01"].copy()
    d["Taxa"] = d["Taxa Venda Manha"].where(d["Taxa Venda Manha"] > 0, d["Taxa Compra Manha"])
    semana = d["Data Base"].dt.to_period("W-FRI")
    d = d[d["Data Base"] == d.groupby(semana)["Data Base"].transform("max")]
    pontos = {f"TD_{t}_{du}": {} for t in ("PRE", "IPCA", "IMPLICITA") for du in VERTICES}
    for dia, g in d.groupby("Data Base"):
        curvas = {}
        for nome, tipos in (("PRE", tesouro.PREFIXADO), ("IPCA", tesouro.IPCA)):
            zero = g[g["Tipo Titulo"] == tipos[0]]
            cupom = g[g["Tipo Titulo"] == tipos[1]]
            if not zero.empty:
                cupom = cupom[cupom["Data Vencimento"] > zero["Data Vencimento"].max()]
            p = pd.concat([zero, cupom]).sort_values("Data Vencimento")
            p = p[(p["Taxa"] > 0) & ((p["Data Vencimento"] - dia).dt.days > MIN_DIAS[nome])]
            curvas[nome] = [{"anos": (v - dia).days / 365.25, "taxa": float(t)} for v, t in zip(p["Data Vencimento"], p["Taxa"])]
        for du, anos in VERTICES.items():
            pre, real = tesouro._interpolar(curvas["PRE"], anos), tesouro._interpolar(curvas["IPCA"], anos)
            if pre is not None:
                pontos[f"TD_PRE_{du}"][dia] = pre
            if du in SEM_REAL:  # o Tesouro Direto não tem NTN-B curta suficiente: real e implícita só a partir de 5 anos
                continue
            if real is not None:
                pontos[f"TD_IPCA_{du}"][dia] = real
            if pre is not None and real is not None:
                pontos[f"TD_IMPLICITA_{du}"][dia] = ((1 + pre / 100) / (1 + real / 100) - 1) * 100
    return {k: pd.Series(v).sort_index() for k, v in pontos.items() if v}


def caged_dessazonalizado(series):
    """Saldo do Novo Caged com ajuste sazonal (CAGED_SALDO_DESSAZ). Nem o Ipeadata nem o Ministério publicam o saldo
    dessazonalizado: aqui sai do saldo com declarações fora do prazo (CAGED12_SALDONAJU12) por STL robusto (período 12,
    janela sazonal 13), a partir de 2021 para a quebra da pandemia não contaminar os fatores sazonais."""
    base = series.get("CAGED12_SALDONAJU12")
    if not base or not base.get("datas"):
        return
    try:
        from statsmodels.tsa.seasonal import STL
    except ImportError:  # sem o statsmodels o site mostra o saldo sem ajuste
        return
    s = pd.Series(base["valores"], index=pd.to_datetime(base["datas"]), dtype=float).sort_index()
    s = s[s.index >= pd.Timestamp(2021, 1, 1)].asfreq("MS").interpolate(limit_area="inside")
    if len(s) < 36:
        return
    dessaz = (s - STL(s, period=12, robust=True, seasonal=13).fit().seasonal).round(0)
    series["CAGED_SALDO_DESSAZ"] = {"nome": "Novo Caged — saldo dessazonalizado (STL, cálculo próprio)", "fonte": base.get("fonte", "Ipeadata"),
                                    "codigo": "CAGED12_SALDONAJU12 dessazonalizado (STL)", **_serie(dessaz)}


def imobiliario_br(series, antigas):
    """Copia do Real Estate Brasil (site/dados/realestate/br.json.gz) as séries do bloco "Setor imobiliário" do Painel.
    Sem o arquivo, fica a versão anterior."""
    try:
        fontes = json.loads(gzip.decompress(ARQ_REAL_ESTATE_BR.read_bytes()).decode("utf-8"))["fontes"]
    except Exception:
        fontes = {}
    for chave, (fonte, caminho, nome) in IMOBILIARIO_BR.items():
        s = fontes.get(fonte, {})
        for passo in caminho:
            s = s.get(passo, {}) if isinstance(s, dict) else {}
        if s.get("datas"):
            series[chave] = {"nome": nome, "fonte": FONTE_IMOBILIARIO[fonte], "codigo": "Brasil" if fonte == "fipezap" else "nacional",
                             "datas": s["datas"], "valores": s["valores"]}
        elif chave in antigas:
            series[chave] = antigas[chave]


def aplicar_banco_4um(j, pacote=None):
    """Põe no comite.json as séries exportadas do banco da 4UM. Série com a mesma chave (Caged e expectativa de IPCA
    do Ipeadata) fica com a versão de dado mais recente."""
    if pacote is None:
        if not ARQ_BANCO_4UM.exists():
            return
        pacote = json.loads(ARQ_BANCO_4UM.read_text(encoding="utf-8"))
    series = j.setdefault("series", {})
    for k, s in pacote.get("series", {}).items():
        atual = series.get(k)
        if s.get("origem"):  # SGS/FRED/BLS: os pontos estão em data/banco_4um/series.json
            from pipeline.banco_4um import serie as do_banco
            b = do_banco(s["origem"], s["codigo"])
            if b is None:
                continue
            s = {k2: v2 for k2, v2 in s.items() if k2 != "origem"}
            s.update(datas=[d.strftime("%Y-%m-%d") for d in b.index], valores=[float(v) for v in b.values])
        if s.get("fonte", "").endswith("(banco 4UM)") and s["fonte"].split(" (")[0] in ("FRED", "BLS", "Banco Central, SGS"):
            # o banco vale nas datas que ele cobre; o CSV público completa antes (histórico) e depois (dado mais novo)
            pub = list(zip(atual.get("datas", []), atual.get("valores", []))) if atual else []
            ponta = [(d, v) for d, v in pub if d < s["datas"][0]] + list(zip(s["datas"], s["valores"])) \
                + [(d, v) for d, v in pub if d > s["datas"][-1]]
            series[k] = {**(atual or {}), **s, "nome": (atual or s)["nome"],
                         "datas": [d for d, _ in ponta], "valores": [v for _, v in ponta]}
            continue
        if not atual or not atual.get("datas") or (s.get("datas") and s["datas"][-1] >= atual["datas"][-1]):
            series[k] = s
    j["banco_4um_em"] = pacote.get("gerado_em")


def _juntar(antigas, chave, func, nome, fonte, codigo, series, falhas):
    try:
        s = func()
        nova = _serie(s)
        if str(codigo).startswith("BAML"):  # ICE BofA: o FRED só mostra 3 anos; o histórico já guardado fica
            from pipeline.offshore import com_historico
            nova = com_historico(nova, antigas.get(chave))
        series[chave] = {"nome": nome, "fonte": fonte, "codigo": codigo, **nova}
    except Exception as e:  # uma série fora não derruba as outras: fica a versão anterior
        if chave in antigas:
            series[chave] = antigas[chave]
        falhas.append(sem_segredos(f"{fonte} {codigo}: {e}")[:200])


def gerar():
    anterior = json.loads(ARQ.read_text(encoding="utf-8")) if ARQ.exists() else {}
    antigas = anterior.get("series", {})
    series, falhas = {}, []
    fonte_fred = "FRED" if os.environ.get("FRED_API_KEY") else "FRED (CSV público)"
    for cod, nome in FRED.items():
        _juntar(antigas, cod, lambda c=cod: _fred(c), nome, fonte_fred, FRED_CODIGO.get(cod, cod), series, falhas)
    for cod, nome in SGS.items():
        from pipeline.macro import baixar_sgs
        _juntar(antigas, f"SGS_{cod}", lambda c=cod: baixar_sgs(int(c)), nome, "Banco Central (SGS)", cod, series, falhas)
    for chave, (t, v, c, nome) in SIDRA.items():
        _juntar(antigas, chave, lambda t=t, v=v, c=c: _sidra(t, v, c), nome, "IBGE (SIDRA)", f"tabela {t}", series, falhas)
    for nome_bloco, func, fonte, cod, nomes in (
            ("IPCA por grupo", _ipca_grupos, "IBGE (SIDRA)", "tabelas 1419 e 7060", None),
            ("PNAD por posição", _pnad_posicao, "IBGE (SIDRA)", "tabela 6320", {k: n for k, (_, n) in PNAD_POSICAO.items()})):
        try:
            for k, s in func().items():
                series[k] = {"nome": (nomes or {}).get(k, k.replace("_", " ").title()), "fonte": fonte, "codigo": cod, **_serie(s)}
        except Exception as e:
            series.update({k: v for k, v in antigas.items() if v.get("codigo") == cod})
            falhas.append(sem_segredos(f"{nome_bloco}: {e}")[:200])
    for cod, nome in IPEA.items():
        _juntar(antigas, cod, lambda c=cod: _ipea(c), nome, "Ipeadata", cod, series, falhas)
    copom = anterior.get("copom", {})
    try:
        foc, copom = _focus()
        for k, s in foc.items():
            series[k] = {"nome": k.replace("_", " "), "fonte": "Banco Central (Focus)", "codigo": k, **_serie(s)}
    except Exception as e:
        series.update({k: v for k, v in antigas.items() if k.startswith("FOCUS_")})
        falhas.append(sem_segredos(f"Focus: {e}")[:200])
    nomes_blocos = {"OCDE_BCICP_USA": "Confiança empresarial — EUA (OCDE)", "OCDE_CCICP_USA": "Confiança do consumidor — EUA (OCDE)",
                    "OCDE_BCICP_BRA": "Confiança empresarial — Brasil (OCDE)", "OCDE_CCICP_BRA": "Confiança do consumidor — Brasil (OCDE)",
                    "SP500_LUCRO12M": "Lucro de 12 meses do S&P 500 (US$ bi, soma das empresas)",
                    "SP500_PL": "Preço/lucro do S&P 500 (soma das empresas)"}
    from pipeline.tesouro import ultima_data_banco as tesouro_no_banco
    td_banco = tesouro_no_banco() is not None
    for prefixo, func, fonte, cod in (("OCDE_", _ocde, "OCDE" + (" (banco 4UM)" if _ocde_banco() else ""),
                                       "indicadores de confiança (DF_CLI)"),
                                      ("SP500_", _sp500_empresas, "Soma das empresas do S&P 500 (SEC EDGAR e Yahoo Finance)",
                                       "sp500.json"),
                                      ("TD_", _ettj_tesouro, "Tesouro Direto (interpolado)" + (" (banco 4UM)" if td_banco else ""),
                                       "tesouro.direto_precos_taxas" if td_banco else "PrecoTaxaTesouroDireto.csv")):
        try:
            for k, s in func().items():
                series[k] = {"nome": nomes_blocos.get(k, k.replace("_", " ")), "fonte": fonte, "codigo": cod, **_serie(s)}
        except Exception as e:
            series.update({k: v for k, v in antigas.items() if k.startswith(prefixo)})
            falhas.append(sem_segredos(f"{fonte}: {e}")[:200])
    for chave, (ticker, nome) in YAHOO.items():
        _juntar(antigas, chave, lambda t=ticker: _yahoo(t), nome, "Yahoo Finance (não oficial)", ticker, series, falhas)
    _juntar(antigas, "DAMODARAN_ERP", _damodaran, "Prêmio de risco implícito do S&P 500 (ERP T12m)", "Damodaran", "ERPbymonth.xlsx",
            series, falhas)
    fed_mercado = anterior.get("fed_mercado", {})
    try:
        fed_mercado = _atlanta()
    except Exception as e:
        falhas.append(sem_segredos(f"Fed de Atlanta: {e}")[:200])
    if not series:
        raise RuntimeError("nenhuma série do comitê respondeu: " + "; ".join(falhas[:3]))
    saida = {"series": series}
    aplicar_banco_4um(saida)
    caged_dessazonalizado(series)
    imobiliario_br(series, antigas)
    if saida.get("banco_4um_em"):
        falhas = [f for f in falhas if not f.startswith("Ipeadata")]  # o banco da 4UM guarda as mesmas séries
    ARQ.write_text(json.dumps({"gerado_em": datetime.now().isoformat(timespec="minutes"), "series": series, "banco_4um_em": saida.get("banco_4um_em"),
                               "copom": copom, "fed_mercado": fed_mercado,
                               "substitutos_bloomberg": SUBSTITUTOS_BBG, "falhas": falhas},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ comitê: {len(series)} séries; {len(falhas)} falhas")
    for x in falhas:
        print("   ⚠️", x)
    return ARQ


if __name__ == "__main__":
    gerar()
