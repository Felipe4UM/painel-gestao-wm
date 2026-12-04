"""
Mundo — Mercados, commodities, China e Global (passos 3 a 6), só de fontes oficiais:

- Mercados (FRED, chave FRED_API_KEY): S&P 500, Nasdaq, VIX, petróleo Brent e WTI, dólar global
  (índice amplo do Fed), spreads de crédito high yield e grau de investimento (ICE BofA) e bitcoin.
  O FRED só publica os últimos 10 anos do S&P 500 (licença da S&P).
- Commodities (Banco Mundial, "Pink Sheet", mensal): petróleo, gás, carvão, minério de ferro, metais,
  ouro, prata, grãos, café, açúcar, algodão, boi etc. O endereço do arquivo muda todo mês: é lido na
  página oficial do Banco Mundial.
- China (OCDE, Key Short-Term Economic Indicators): PIB, inflação, comércio exterior, indicador
  antecedente, confiança, juros e câmbio. A OCDE recebe os dados do NBS e os mantém em séries
  contínuas. Produção industrial, varejo e desemprego vêm do espelho do NBS no DBnomics, que guarda só
  13 meses e parou de atualizar em fev/2026: entram marcados como "descontinuados" (o site mostra o aviso).
- Global (FMI, World Economic Outlook, DataMapper API): PIB, inflação, desemprego, dívida, resultado
  fiscal e conta corrente por país, com projeções (revistas em abril e outubro); "mapa" traz todos os países.
- Países (BIS): crédito ao setor privado, às famílias e às empresas (% do PIB), hiato do crédito, inflação em
  12 meses e juro básico de todos os países que o BIS cobre — mapas e bolhas da página Gráficos.

Banco de dados da 4UM (4UM_MERCADO, internacional.vw_observacoes): exportar_banco(), rodada localmente com a VPN
(pipeline.comite_4um), grava em data/banco_4um/mundo.json a Pink Sheet do Banco Mundial (WB_PINKSHEET), as séries da
OCDE para a China (OECD_KEI_*, OECD_CS_M, OECD_JURO_*) e, do BIS, crédito ao setor privado, hiato do crédito e inflação
(BIS_CREDITO_PIB, BIS_CREDIT_GAP, BIS_CPI_AA). Na atualização diária o banco vale nas datas que ele cobre e a fonte
pública completa as datas mais novas (ou tudo, sem a cópia); se a fonte pública cair, fica só a cópia. Ficam só na fonte
pública: crédito às famílias e às empresas e juro básico do BIS (o banco não tem WS_TC H/N nem WS_CBPOL), o espelho do
NBS no DBnomics e o FMI — o banco guarda do DataMapper (WEO, com projeções) só o PIB per capita em US$; os outros sete
indicadores (crescimento, PIB em US$, inflação média, desemprego, dívida bruta, resultado nominal e conta corrente em
% do PIB) não estão lá, e misturar safras do WEO entre indicadores não vale a pena. Mercados (FRED) passam pelo banco
dentro de pipeline.offshore._fred.

Cada parte que falhar fica com a versão anterior. Saída: site/dados/mundo.json. Uso: py -m pipeline.mundo
"""

import csv
import io
import json
import os
import re
from datetime import date, datetime

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO, sem_segredos
from pipeline.banco_4um import completar, copia, serie_de_json
from pipeline.offshore import FUSO_BR, NAVEGADOR, _fred, _get, _serie, com_historico

ARQ = DIR_DADOS_SITE / "mundo.json"

# ---------------- Mercados (FRED) ----------------
SERIES_MERCADO = {
    "sp500": ("SP500", "S&P 500"), "nasdaq": ("NASDAQCOM", "Nasdaq Composite"), "vix": ("VIXCLS", "VIX (volatilidade do S&P 500)"),
    "brent": ("DCOILBRENTEU", "Petróleo Brent (US$/barril)"), "wti": ("DCOILWTICO", "Petróleo WTI (US$/barril)"),
    "dolar": ("DTWEXBGS", "Dólar global — índice amplo do Fed"), "hy": ("BAMLH0A0HYM2", "Spread high yield (ICE BofA, p.p.)"),
    "ig": ("BAMLC0A0CM", "Spread grau de investimento (ICE BofA, p.p.)"), "bitcoin": ("CBBTCUSD", "Bitcoin (Coinbase, US$)"),
}


def mercados():
    chave = os.environ.get("FRED_API_KEY")  # sem chave, só as séries que o banco da 4UM tem
    ini = f"{date.today().year - 10}-01-01"
    anteriores = (json.loads(ARQ.read_text(encoding="utf-8")).get("mercados") or {}) if ARQ.exists() else {}
    saida, falhas = {}, []
    for k, (cod, nome) in SERIES_MERCADO.items():
        try:
            nova = _serie(_fred(cod, chave, ini=ini), 2)
            if cod.startswith("BAML"):  # ICE BofA: o FRED só mostra 3 anos; o histórico já guardado fica
                nova = com_historico(nova, anteriores.get(k))
            saida[k] = {"nome": nome, **nova}
        except Exception as e:  # uma série fora não derruba as outras
            falhas.append(sem_segredos(str(e))[:150])
    if not saida:
        raise RuntimeError("FRED (mercados): " + "; ".join(falhas[:3]))
    saida["falhas"] = falhas
    return saida


# ---------------- Commodities (Banco Mundial, Pink Sheet) ----------------
PAGINA_WB = "https://www.worldbank.org/en/research/commodity-markets"
ARQ_PINK = DIR_INTERMEDIARIO / "pink_sheet_mensal.xlsx"
# chave: (coluna na planilha "Monthly Prices", nome, unidade, grupo)
COMMODITIES = {
    "brent": ("Crude oil, Brent", "Petróleo Brent", "US$/barril", "energia"),
    "wti": ("Crude oil, WTI", "Petróleo WTI", "US$/barril", "energia"),
    "gas_eua": ("Natural gas, US", "Gás natural — EUA (Henry Hub)", "US$/MMBtu", "energia"),
    "gas_europa": ("Natural gas, Europe", "Gás natural — Europa (TTF)", "US$/MMBtu", "energia"),
    "carvao": ("Coal, Australian", "Carvão — Austrália", "US$/t", "energia"),
    "minerio": ("Iron ore, cfr spot", "Minério de ferro (China, CFR)", "US$/t seca", "metais"),
    "cobre": ("Copper", "Cobre", "US$/t", "metais"),
    "aluminio": ("Aluminum", "Alumínio", "US$/t", "metais"),
    "niquel": ("Nickel", "Níquel", "US$/t", "metais"),
    "zinco": ("Zinc", "Zinco", "US$/t", "metais"),
    "ouro": ("Gold", "Ouro", "US$/onça troy", "metais"),
    "prata": ("Silver", "Prata", "US$/onça troy", "metais"),
    "soja": ("Soybeans", "Soja", "US$/t", "agricolas"),
    "milho": ("Maize", "Milho", "US$/t", "agricolas"),
    "trigo": ("Wheat, US HRW", "Trigo (EUA, HRW)", "US$/t", "agricolas"),
    "cafe_arabica": ("Coffee, Arabica", "Café arábica", "US$/kg", "agricolas"),
    "cafe_robusta": ("Coffee, Robusta", "Café robusta", "US$/kg", "agricolas"),
    "acucar": ("Sugar, world", "Açúcar (mercado mundial)", "US$/kg", "agricolas"),
    "algodao": ("Cotton, A Index", "Algodão", "US$/kg", "agricolas"),
    "boi": ("Beef **", "Carne bovina", "US$/kg", "agricolas"),
    "frango": ("Chicken **", "Frango", "US$/kg", "agricolas"),
    "cacau": ("Cocoa", "Cacau", "US$/kg", "agricolas"),
    "laranja": ("Orange", "Laranja", "US$/kg", "agricolas"),
    "fertilizante_ureia": ("Urea ", "Ureia (fertilizante)", "US$/t", "agricolas"),
}


# chave da série no banco da 4UM: WB_PINKSHEET:WLD:<chave> (mesma planilha, mesmas unidades)
PINK_BANCO = {
    "brent": "CRUDE_OIL_BRENT", "wti": "CRUDE_OIL_WTI", "gas_eua": "NATURAL_GAS_US", "gas_europa": "NATURAL_GAS_EUROPE",
    "carvao": "COAL_AUSTRALIAN", "minerio": "IRON_ORE_CFR_SPOT", "cobre": "COPPER", "aluminio": "ALUMINUM", "niquel": "NICKEL",
    "zinco": "ZINC", "ouro": "GOLD", "prata": "SILVER", "soja": "SOYBEANS", "milho": "MAIZE", "trigo": "WHEAT_US_HRW",
    "cafe_arabica": "COFFEE_ARABICA", "cafe_robusta": "COFFEE_ROBUSTA", "acucar": "SUGAR_WORLD", "algodao": "COTTON_A_INDEX",
    "boi": "BEEF", "frango": "CHICKEN", "cacau": "COCOA", "laranja": "ORANGE", "fertilizante_ureia": "UREA",
}
ROTULO_BANCO = " (banco 4UM)"


def _do_banco(parte):
    """Séries da cópia do banco (data/banco_4um/mundo.json) de uma parte: {chave: pd.Series}; vazio sem a cópia."""
    dados = ((copia("mundo") or {}).get("dados") or {}).get(parte) or {}
    return {k: s for k, s in ((k, serie_de_json(v)) for k, v in dados.items()) if s is not None}


def _baixar_pink():
    html = _get(PAGINA_WB, headers=NAVEGADOR).text
    m = re.search(r'https://thedocs\.worldbank\.org/[^"\']*CMO-Historical-Data-Monthly\.xlsx', html)
    if not m:
        raise RuntimeError("Banco Mundial: link da planilha mensal não encontrado na página")
    ARQ_PINK.write_bytes(_get(m.group(0), headers=NAVEGADOR).content)


def commodities():
    banco = _do_banco("commodities")
    try:
        _baixar_pink()
    except Exception:
        if not ARQ_PINK.exists() and not banco:
            raise
    tab, datas = pd.DataFrame(), None
    if ARQ_PINK.exists():
        tab = pd.read_excel(ARQ_PINK, sheet_name="Monthly Prices", header=4)
        tab = tab.rename(columns={tab.columns[0]: "periodo"}).iloc[2:]  # linha 5 = unidades, linha 6 = início
        tab = tab[tab["periodo"].astype(str).str.match(r"^\d{4}M\d{2}$")]
        datas = pd.to_datetime(tab["periodo"].str.replace("M", "-") + "-01")
    saida = {}
    for k, (col, nome, un, grupo) in COMMODITIES.items():
        publica = pd.Series(pd.to_numeric(tab[col], errors="coerce").values, index=datas).dropna() if col in tab.columns else None
        s = completar(banco.get(k), publica)  # banco nas datas dele; a planilha pública completa o mês mais novo
        if s is None:
            continue
        s = s[s.index >= "2000-01-01"]
        if not s.empty:
            fonte = {"fonte": "Banco Mundial (Pink Sheet)" + ROTULO_BANCO} if k in banco else {}
            saida[k] = {"nome": nome, "unidade": un, "grupo": grupo, **fonte, **_serie(s, 2)}
    if len(saida) < 10:
        raise RuntimeError(f"Banco Mundial: só {len(saida)} commodities lidas (layout mudou?)")
    return saida


# ---------------- China (OCDE) ----------------
URL_OCDE_KEI = ("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_KEI@DF_KEI,4.0/CHN.......?"
                "startPeriod=2000-01&dimensionAtObservation=AllDimensions&format=csvfile")
# chave: (frequência, medida, transformação, ajuste) -> nome
SERIES_CHINA = {
    "pib_12m": ("Q", "B1GQ_Q", "GY", "Y", "PIB — contra o mesmo trimestre do ano anterior"),
    "pib_tri": ("Q", "B1GQ_Q", "G1", "Y", "PIB — tri/tri dessazonalizado"),
    "cpi_12m": ("M", "CP", "GY", "_Z", "Inflação ao consumidor (CPI) — 12 meses"),
    "cpi_mensal": ("M", "CP", "G1", "_Z", "Inflação ao consumidor (CPI) — no mês"),
    "exportacoes_12m": ("M", "EX", "GY", "Y", "Exportações de mercadorias — 12 meses"),
    "importacoes_12m": ("M", "IM", "GY", "Y", "Importações de mercadorias — 12 meses"),
    "antecedente": ("M", "LI", "_Z", "AA", "Indicador antecedente composto (OCDE, 100 = tendência)"),
    "confianca_empresas": ("M", "BCICP", "_Z", "Y", "Confiança das empresas"),
    "confianca_consumidor": ("M", "CCICP", "_Z", "Y", "Confiança do consumidor"),
    "juros_curto": ("M", "IR3TIB", "_Z", "_Z", "Juros de curto prazo (interbancário 3 meses)"),
    "juros_longo": ("M", "IRLT", "_Z", "_Z", "Juros de longo prazo (título do governo de 10 anos)"),
    "cambio": ("M", "CC", "_Z", "_Z", "Câmbio — yuans por dólar"),
}


SERIES_NBS_DBNOMICS = {
    "producao_12m": ("M_A0201/A020101", "Valor adicionado da indústria — 12 meses"),
    "varejo_12m": ("M_A0701/A070103", "Vendas no varejo — 12 meses"),
    "desemprego": ("M_A0E01/A0E0101", "Desemprego urbano (pesquisa)"),
    "desemprego_jovens": ("M_A0E01/A0E0105", "Desemprego urbano — 16 a 24 anos"),
}


# mesmas séries no banco da 4UM (código em internacional.series); o trimestre vem datado no 1º mês, como aqui
CHINA_BANCO = {
    "pib_12m": "OECD_KEI_Q:CHN:B1GQ_Q.GR._T.Y.GY", "pib_tri": "OECD_KEI_PIB_TRI_QQ:CHN",
    "cpi_12m": "OECD_KEI_M:CHN:CP.GR._Z._Z.GY", "cpi_mensal": "OECD_KEI_M:CHN:CP.GR._Z._Z.G1",
    "exportacoes_12m": "OECD_KEI_M:CHN:EX.GR._T.Y.GY", "importacoes_12m": "OECD_KEI_M:CHN:IM.GR._T.Y.GY",
    "antecedente": "OECD_KEI_M:CHN:LI.IX._T.AA._Z", "confianca_empresas": "OECD_KEI_M:CHN:BCICP.PB.C.Y._Z",
    # CCICP do KEI (saldo, ~90); OECD_CONF_CONSUMIDOR é outro indicador (amplitude ajustada, ~95)
    "confianca_consumidor": "OECD_CS_M:CHN:CCICP.PB._Z.Y._Z._Z.N",
    "juros_curto": "OECD_JURO_3M:CHN", "juros_longo": "OECD_JURO_10A:CHN", "cambio": "OECD_KEI_M:CHN:CC.XDC_USD._Z._Z._Z",
}


def china():
    banco = _do_banco("china")
    try:
        linhas = list(csv.DictReader(io.StringIO(_get(URL_OCDE_KEI, headers=NAVEGADOR).text)))
        if not linhas:
            raise RuntimeError("OCDE (China): resposta vazia")
    except Exception:
        if not banco:
            raise
        linhas = []  # OCDE fora do ar: fica a cópia do banco
    saida = {}
    for k, (freq, medida, transf, ajuste, nome) in SERIES_CHINA.items():
        pontos = {}
        for x in linhas:
            if (x.get("FREQ"), x.get("MEASURE"), x.get("TRANSFORMATION"), x.get("ADJUSTMENT")) != (freq, medida, transf, ajuste):
                continue
            if x.get("OBS_VALUE") in ("", None):
                continue
            p = x["TIME_PERIOD"]
            quando = pd.Timestamp(int(p[:4]), 3 * int(p[-1]) - 2, 1) if "-Q" in p else pd.Timestamp(p + "-01")
            pontos[quando] = float(x["OBS_VALUE"])
        s = completar(banco.get(k), pd.Series(pontos, dtype=float).sort_index() if pontos else None)
        if s is not None and not s.empty:
            fonte = {"fonte": "OCDE" + ROTULO_BANCO} if k in banco else {}
            saida[k] = {"nome": nome, **fonte, **_serie(s, 2)}
    if "cpi_12m" not in saida or "pib_12m" not in saida:
        raise RuntimeError("OCDE (China): inflação ou PIB ausentes")
    # Séries do NBS sem fonte contínua: espelho do DBnomics (13 meses, parado em fev/2026) — marcadas como descontinuadas
    for k, (serie, nome) in SERIES_NBS_DBNOMICS.items():
        try:
            x = _get(f"https://api.db.nomics.world/v22/series/NBS/{serie}?observations=1", headers=NAVEGADOR).json()["series"]["docs"][0]
            pontos = {pd.Timestamp(p + "-01"): float(v) for p, v in zip(x["period"], x["value"]) if v not in ("NA", None)}
            if pontos:
                saida[k] = {"nome": nome, "descontinuada": True, "fonte": "NBS via DBnomics (13 meses, sem atualização desde fev/2026)",
                            **_serie(pd.Series(pontos).sort_index(), 2)}
        except Exception:  # noqa: BLE001 — opcional: se o espelho sair do ar, a série some e o resto segue
            pass
    return saida


# ---------------- Global (FMI, WEO) ----------------
URL_FMI = "https://www.imf.org/external/datamapper/api/v1/{ind}"
INDICADORES_FMI = {
    "NGDP_RPCH": "Crescimento do PIB real (%)", "NGDPD": "PIB em US$ bilhões (valores correntes)", "NGDPDPC": "PIB per capita em US$ (valores correntes)", "PCPIPCH": "Inflação média ao consumidor (%)", "LUR": "Desemprego (%)",
    "GGXWDG_NGDP": "Dívida bruta do governo (% do PIB)", "GGXCNL_NGDP": "Resultado nominal do governo (% do PIB)",
    "BCA_NGDPD": "Conta corrente (% do PIB)",
}
PAISES_FMI = {
    "WEOWORLD": "Mundo", "ADVEC": "Economias avançadas", "OEMDC": "Emergentes e em desenvolvimento",
    "BRA": "Brasil", "USA": "Estados Unidos", "EURO": "Zona do Euro", "CHN": "China", "JPN": "Japão", "DEU": "Alemanha",
    "GBR": "Reino Unido", "FRA": "França", "ITA": "Itália", "CAN": "Canadá", "IND": "Índia", "MEX": "México", "ARG": "Argentina",
    "CHL": "Chile", "COL": "Colômbia", "PER": "Peru", "ZAF": "África do Sul", "KOR": "Coreia do Sul", "IDN": "Indonésia",
    "TUR": "Turquia", "SAU": "Arábia Saudita", "AUS": "Austrália", "RUS": "Rússia", "CHE": "Suíça",
}


def global_fmi():
    saida = {"paises": PAISES_FMI, "indicadores": {}}
    for ind, nome in INDICADORES_FMI.items():
        # o FMI recusa cabeçalhos de navegador; aceita o identificador padrão da biblioteca requests
        valores = _get(URL_FMI.format(ind=ind), headers={"User-Agent": requests.utils.default_user_agent()}).json().get("values", {}).get(ind, {})
        por_pais = {c: {a: round(float(v), 2) for a, v in valores[c].items() if 2000 <= int(a) <= date.today().year + 5}
                    for c in PAISES_FMI if c in valores}
        if por_pais:
            saida["indicadores"][ind] = {"nome": nome, "valores": por_pais}
        # mapa dos Gráficos: todos os países (código ISO3), de 2015 até 2 anos de projeção; valores alinhados aos anos
        anos = [str(a) for a in range(2015, date.today().year + 3)]
        saida.setdefault("mapa", {})[ind] = {"anos": anos, "paises": {
            c: [None if x.get(a) is None else round(float(x[a]), 2) for a in anos] for c, x in valores.items() if re.fullmatch(r"[A-Z]{3}", c)}}
    if "NGDP_RPCH" not in saida["indicadores"]:
        raise RuntimeError("FMI: crescimento do PIB ausente")
    # último ano com dado efetivo (não projeção): o WEO de abril projeta o ano corrente
    saida["ano_corrente"] = date.today().year
    return saida


# ---------------- Países (BIS): crédito, inflação e juro básico de todos os países que o BIS cobre ----------------
# Mapas e bolhas dos Gráficos. Países pelo código ISO2 (XM = Zona do Euro); agregados (códigos com número) ficam de fora.
URL_BIS = "https://stats.bis.org/api/v1/data/{fluxo}/{chave}/all?startPeriod={ini}&format=csv"
SERIES_BIS = {  # chave no JSON: (fluxo, chave SDMX, início, nome)
    "credito": ("WS_TC", "Q..P.A.M.770.A", "2000-Q1", "Crédito ao setor privado não financeiro (% do PIB)"),
    "familias": ("WS_TC", "Q..H.A.M.770.A", "2000-Q1", "Crédito às famílias (% do PIB)"),
    "empresas": ("WS_TC", "Q..N.A.M.770.A", "2000-Q1", "Crédito às empresas não financeiras (% do PIB)"),
    "hiato": ("WS_CREDIT_GAP", "Q..P.A.C", "2000-Q1", "Hiato do crédito em relação ao PIB (p.p.)"),
    "inflacao": ("WS_LONG_CPI", "M..771", "2010-01", "Inflação ao consumidor em 12 meses (%)"),
    "juro": ("WS_CBPOL", "M.", "2010-01", "Juro básico do banco central (% a.a., fim do mês)"),
}


# consultas do banco da 4UM com as mesmas chaves SDMX (um código por país: <consulta>:<ISO3>, país do BIS em pais_fonte).
# Crédito às famílias e às empresas (WS_TC H/N) e juro básico (WS_CBPOL) não estão no banco: só fonte pública.
BIS_BANCO = {"credito": "BIS_CREDITO_PIB", "hiato": "BIS_CREDIT_GAP", "inflacao": "BIS_CPI_AA"}


def _bis_publico(fluxo, chave, ini):
    """Tabela (índice = data, uma coluna por país ISO2) da API do BIS."""
    t = pd.read_csv(io.StringIO(_get(URL_BIS.format(fluxo=fluxo, chave=chave, ini=ini)).text), dtype={"TIME_PERIOD": str})
    col = "REF_AREA" if "REF_AREA" in t.columns else "BORROWERS_CTY"
    t = t[t[col].astype(str).str.fullmatch(r"[A-Z]{2}") & t["OBS_VALUE"].notna()]
    # trimestre ("2025-Q1") datado no 1º mês dele
    t["data"] = pd.to_datetime(t["TIME_PERIOD"].str.replace(r"-Q(\d)", lambda m: f"-{3 * int(m.group(1)) - 2:02d}", regex=True) + "-01")
    return t.pivot_table(index="data", columns=col, values="OBS_VALUE", aggfunc="last")


def paises_bis():
    banco_todo = ((copia("mundo") or {}).get("dados") or {}).get("bis") or {}
    saida, falhas = {}, []
    for k, (fluxo, chave, ini, nome) in SERIES_BIS.items():
        banco = {c: s for c, s in ((c, serie_de_json(v)) for c, v in (banco_todo.get(k) or {}).items()) if s is not None}
        try:
            try:
                publica = _bis_publico(fluxo, chave, ini)
            except Exception:
                if not banco:
                    raise
                publica = pd.DataFrame()  # BIS fora do ar: fica a cópia do banco
            if banco:  # banco nas datas que ele cobre, país a país; a API do BIS completa as datas mais novas
                inicio = pd.Timestamp(ini.replace("-Q1", "-01") + "-01")
                paises = sorted(set(publica.columns) | set(banco))
                tab = pd.concat({c: completar(banco.get(c), publica[c].dropna() if c in publica.columns else None) for c in paises}, axis=1)
                tab = tab[tab.index >= inicio].dropna(how="all")
            else:
                tab = publica
            # datas uma vez por série e os valores de cada país alinhados a elas (null onde o país não tem dado)
            tab = tab.sort_index().round(2)
            if not tab.empty:
                saida[k] = {"nome": nome, **({"fonte": "BIS" + ROTULO_BANCO} if banco else {}),
                            "datas": [d.strftime("%Y-%m-%d") for d in tab.index],
                            "paises": {c: [None if pd.isna(v) else float(v) for v in tab[c]] for c in tab.columns}}
        except Exception as e:  # noqa: BLE001 — cada série é opcional
            falhas.append(f"BIS ({nome}): {e!r}"[:200])
    if not saida:
        raise RuntimeError("; ".join(falhas) or "BIS: nenhuma série")
    saida["falhas"] = falhas
    return saida


FONTES = {"mercados": ("FRED — mercados", mercados), "commodities": ("Banco Mundial — commodities", commodities),
          "china": ("OCDE — China", china), "global": ("FMI — World Economic Outlook", global_fmi),
          "paises_bis": ("BIS — crédito, inflação e juros por país", paises_bis)}


def gerar():
    anterior = json.loads(ARQ.read_text(encoding="utf-8")) if ARQ.exists() else {}
    saida, falhas = {}, []
    for chave, (nome, funcao) in FONTES.items():
        try:
            saida[chave] = funcao()
            falhas += [f"{nome}: {x}" for x in (saida[chave].get("falhas") or [])] if isinstance(saida[chave], dict) else []
        except Exception as e:
            falhas.append(f"{nome}: {e!r}"[:300])
            if chave in anterior:
                saida[chave] = anterior[chave]
    falhas = [sem_segredos(f) for f in falhas]
    ARQ.write_text(json.dumps({"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), **saida, "falhas": falhas},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ mundo: {', '.join(saida)}; falhas: {falhas or 'nenhuma'} ({ARQ.stat().st_size // 1024} KB)")
    if not saida:
        raise RuntimeError("nenhuma fonte do Mundo respondeu")
    return ARQ


def exportar_banco():
    """Com a VPN (pipeline.comite_4um): copia do banco da 4UM (4UM_MERCADO) a Pink Sheet, a China da OCDE e o crédito,
    o hiato e a inflação do BIS para data/banco_4um/mundo.json, lida por commodities(), china() e paises_bis()."""
    from pipeline.banco_4um import consultar, salvar, serie_json

    def observacoes(codigos, desde):
        lista = ",".join("'" + c.replace("'", "''") + "'" for c in codigos)
        t = consultar(f"select serie_codigo, data, valor from internacional.vw_observacoes where serie_codigo in ({lista}) "
                      f"and data >= '{desde}' and valor is not null", "4UM_MERCADO")
        return {c: pd.Series(g["valor"].astype(float).values, index=pd.to_datetime(g["data"])).sort_index()
                for c, g in t.groupby("serie_codigo")}

    dados = {}
    obs = observacoes([f"WB_PINKSHEET:WLD:{c}" for c in PINK_BANCO.values()], "2000-01-01")
    dados["commodities"] = {k: serie_json(obs[f"WB_PINKSHEET:WLD:{c}"]) for k, c in PINK_BANCO.items() if f"WB_PINKSHEET:WLD:{c}" in obs}
    obs = observacoes(CHINA_BANCO.values(), "2000-01-01")
    dados["china"] = {k: serie_json(obs[c]) for k, c in CHINA_BANCO.items() if c in obs}
    dados["bis"] = {}
    for k, consulta in BIS_BANCO.items():
        cat = consultar(f"select codigo, pais_fonte from internacional.series where consulta = '{consulta}'", "4UM_MERCADO")
        cat = cat[cat["pais_fonte"].astype(str).str.fullmatch(r"[A-Z]{2}")]  # agregados do BIS (4T, 5A, G2...) ficam de fora
        ini = SERIES_BIS[k][2].replace("-Q1", "-01") + "-01"
        obs = observacoes(cat["codigo"], ini)
        dados["bis"][k] = {p: serie_json(obs[c]) for c, p in zip(cat["codigo"], cat["pais_fonte"]) if c in obs}
    arq = salvar("mundo", dados)
    ult = lambda d: max((s["datas"][-1] for s in d.values()), default="—")  # noqa: E731
    return (f"mundo: {len(dados['commodities'])}/{len(PINK_BANCO)} commodities (até {ult(dados['commodities'])}), "
            f"{len(dados['china'])}/{len(CHINA_BANCO)} séries da China (até {ult(dados['china'])}), BIS "
            + ", ".join(f"{k} {len(v)} países" for k, v in dados["bis"].items()) + f" ({arq.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    gerar()
