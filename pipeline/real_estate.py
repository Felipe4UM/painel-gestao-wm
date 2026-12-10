"""
Produtos › Real Estate › EUA: mercado imobiliário residencial dos EUA, só de fontes públicas e gratuitas.

Geografias: Estados Unidos ("us") e as 50 maiores regiões metropolitanas (MSA) de config/real_estate_msas.csv,
identificadas pelo código CBSA. Fontes:

- FHFA House Price Index (CSV aberto): índice de preços. EUA mensal (purchase-only, dessaz.); MSA trimestral
  (purchase-only, 100 maiores; nas metrópoles divididas o FHFA publica a divisão principal, MSAD, e não a MSA inteira);
- Redfin Data Center (TSV aberto): preço mediano de venda, casas vendidas, months of supply, novos anúncios,
  dias no mercado e preço de venda ÷ preço pedido (mensal);
- Realtor.com Research (CSV aberto): estoque de anúncios ativos, novos anúncios e participação com redução de preço;
- Census — Building Permits Survey: unidades autorizadas. EUA pelo FRED (anualizado, dessaz.); MSA pelos arquivos
  mensais do Census (a série por CBSA começa em jan/2024);
- Freddie Mac PMMS pelo FRED (MORTGAGE30US e MORTGAGE15US, semanal);
- Census ACS 1-year (API, opcional: só com a chave CENSUS_API_KEY): renda mediana dos domicílios (B19013), anual;
  sem a chave, a renda nacional vem do Census CPS (FRED) e a acessibilidade sai só para os EUA;
- CFPB Consumer Credit Trends: originações de hipotecas (quantidade e US$), nacional, mensal;
- FHFA National Mortgage Database: estoque de hipotecas (quantidade, saldo, juro médio, LTV), nacional, trimestral;
- FHFA NMDB, performance: atraso de 30–89 e 90+ dias, execução (foreclosure) e carência (forbearance), EUA e MSA, trimestral;
- FRED também traz housing starts (Census), Treasury de 10 anos (spread da hipoteca), vacância de aluguel e taxa de
  propriedade (Census HVS) e o S&P CoreLogic Case-Shiller (nacional, composto de 20 cidades e as 20 metrópoles);
- CFPB Mortgage Performance Trends: atraso de 30–89 e de 90+ dias, nacional e MSA, mensal;
- Zillow Research (CSVs abertos, mensais): ZHVI (valor típico do imóvel; faixas baixa/média/alta; casa e apartamento),
  ZORI (aluguel observado), ZORDI (demanda por aluguel), estoque à venda, termômetro do mercado (Market Heat Index),
  peso da parcela na renda e renda necessária para comprar (20% de entrada). EUA e MSA neste arquivo; a cidade principal
  de cada MSA, os bairros e os ZIPs dela vão para site/dados/realestate/eua_cidades/ (índice + um arquivo por cidade).

Acessibilidade (cálculo): prestação de principal e juros de um financiamento de 30 anos com 20% de entrada, sobre o
preço mediano de venda (Redfin) à taxa PMMS do mês, dividida pela renda mediana mensal (ACS do ano; depois do último
ACS, o último disponível).

Cada fonte que falhar fica com a versão anterior (registrada em "falhas").
Saída: site/dados/realestate/eua.json.gz. Uso: py -m pipeline.real_estate
"""

import csv
import gzip
import io
import json
import os
import re
import zipfile
from datetime import date, datetime, timedelta, timezone

try:  # rede com inspeção de certificados (máquina local): usa os certificados do sistema
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO, RAIZ, sem_segredos

CABECALHO = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
             "Accept": "text/csv,text/html,application/octet-stream,*/*"}
FUSO_BR = timezone(timedelta(hours=-3))
INICIO = "2000-01-01"
ARQ = DIR_DADOS_SITE / "realestate" / "eua.json.gz"
DIR_TMP = DIR_INTERMEDIARIO / "real_estate"


# ---------------- utilidades ----------------
def _get(url, tentativas=3, **kw):
    ultimo = None
    for _ in range(tentativas):
        try:
            r = requests.get(url, headers=CABECALHO, timeout=180, **kw)
            r.raise_for_status()
            return r
        except requests.RequestException as e:
            ultimo = e
    status = getattr(getattr(ultimo, "response", None), "status_code", None)
    raise RuntimeError(f"{url.split('?')[0]}: " + (f"HTTP {status}" if status else type(ultimo).__name__)) from None


def _baixar(url, nome):
    """Download em disco (arquivos grandes: Redfin, Realtor)."""
    DIR_TMP.mkdir(parents=True, exist_ok=True)
    destino = DIR_TMP / nome
    with requests.get(url, headers=CABECALHO, timeout=600, stream=True) as r:
        r.raise_for_status()
        with open(destino, "wb") as f:
            for bloco in r.iter_content(1 << 20):
                f.write(bloco)
    return destino


def _serie(s, casas=4):
    s = pd.Series(s).dropna().sort_index()
    s = s[s.index >= pd.Timestamp(INICIO)]
    return {"datas": [d.strftime("%Y-%m-%d") for d in s.index], "valores": [round(float(v), casas) for v in s.values]}


def _mes(x):
    """'2026-09', '202609', '2026-09-30' ou Timestamp -> primeiro dia do mês (Timestamp)."""
    t = pd.Timestamp(str(x)[:4] + "-" + str(x).replace("-", "")[4:6] + "-01")
    return t


def _msas():
    with open(RAIZ / "config" / "real_estate_msas.csv", encoding="utf-8") as f:
        linhas = list(csv.DictReader(f))
    for l in linhas:
        l["antigos"] = [c for c in (l.get("codigos_antigos") or "").split(";") if c]
    return linhas


def _chave_nome(nome):
    """'Louisville/Jefferson County, KY-IN' e 'Louisville, KY metro area' -> ('louisville', 'ky')."""
    n = str(nome).lower().replace(" metro area", "").replace("saint ", "st. ").strip()
    if "," not in n:
        return None
    cidade, estado = n.rsplit(",", 1)
    return re.split(r"[-/]", cidade.strip())[0].strip(), re.split(r"[-/ ]", estado.strip())[0].strip()


def _codigo_por(msas):
    """código CBSA (atual ou antigo) -> CBSA atual; chave de nome -> CBSA atual."""
    por_cod, por_nome = {}, {}
    for m in msas:
        por_cod[m["cbsa"]] = m["cbsa"]
        for c in m["antigos"]:
            por_cod[c] = m["cbsa"]
        por_nome[_chave_nome(m["nome"])] = m["cbsa"]
    return por_cod, por_nome


def _faltando(geo, msas, fonte):
    falta = [m["nome"].split(",")[0] for m in msas if m["cbsa"] not in geo]
    return [f"{fonte}: sem dados para {len(falta)} MSA(s): {', '.join(falta[:12])}"] if falta else []


# ---------------- FHFA House Price Index ----------------
URL_HPI = "https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv"


def fhfa_hpi(msas):
    h = pd.read_csv(io.BytesIO(_get(URL_HPI).content), dtype={"place_id": str}, low_memory=False)
    h = h[(h.hpi_type == "traditional") & (h.hpi_flavor == "purchase-only")]
    data = lambda yr, per, meses: pd.Timestamp(year=int(yr), month=int(per) * meses, day=1)  # noqa: E731
    geo = {}
    us_m = h[(h.frequency == "monthly") & (h.place_id == "USA")]
    if us_m.empty:
        us_m = h[(h.frequency == "monthly") & (h.place_name == "United States")]
    us_t = h[(h.frequency == "quarterly") & (h.level == "USA or Census Division") & (h.place_name == "United States")]
    geo["us"] = {
        "hpi": _serie({data(r.yr, r.period, 1): r.index_sa for r in us_m.itertuples()}, 2),
        "hpi_tri": _serie({data(r.yr, r.period, 3): (r.index_sa if pd.notna(r.index_sa) else r.index_nsa) for r in us_t.itertuples()}, 2),
    }
    if not geo["us"]["hpi"]["datas"]:
        raise RuntimeError("FHFA: série nacional mensal não encontrada")
    msa = h[(h.frequency == "quarterly") & (h.level == "MSA")]
    nomes = {}
    for m in msas:
        x = msa[msa.place_id == m["fhfa"]]
        if x.empty:
            continue
        col = "index_sa" if x.index_sa.notna().all() else "index_nsa"
        geo[m["cbsa"]] = {"hpi_tri": _serie({data(r.yr, r.period, 3): getattr(r, col) for r in x.itertuples()}, 2)}
        nomes[m["cbsa"]] = x.place_name.iloc[0]
    return {"geo": geo, "nomes_fhfa": nomes, "falhas": _faltando(geo, msas, "FHFA")}


# ---------------- Redfin Data Center ----------------
# Desde jun/2026 o Redfin publica CSVs em redfin_data_center/ (os antigos redfin_market_tracker/*.tsv000.gz pararam e
# respondem 403). Nas metrópoles divididas o arquivo traz a divisão principal (ex.: "New York, NY metro area" = MSAD 35614).
URL_REDFIN = "https://redfin-public-data.s3.us-west-2.amazonaws.com/redfin_data_center/housing_market/monthly/{}.csv"
COLS_REDFIN = {"MEDIAN SALE PRICE NSA ($)": "preco_mediano", "HOMES SOLD": "vendas", "MONTHS OF SUPPLY": "meses_oferta",
               "NEW LISTINGS": "novos_anuncios", "MEDIAN DAYS ON MARKET (DAYS)": "dias_mercado",
               "AVERAGE SALE TO LIST RATIO (%)": "venda_lista", "ACTIVE LISTINGS": "estoque_redfin",
               "PENDING SALES": "pendentes"}


def _ler_redfin(arquivo):
    arq = _baixar(URL_REDFIN.format(arquivo), f"redfin_{arquivo}.csv")
    df = pd.read_csv(arq, dtype={"REGION ID": str}, low_memory=False,
                     usecols=lambda c: c in {"FREQUENCY", "PERIOD BEGIN", "REGION ID", "REGION TYPE", "REGION NAME", *COLS_REDFIN})
    arq.unlink(missing_ok=True)
    if "FREQUENCY" in df:
        df = df[df.FREQUENCY.astype(str).str.lower() == "monthly"]
    if df.empty:
        raise RuntimeError(f"Redfin: {arquivo}.csv sem linhas mensais")
    return df


def _series_redfin(df):
    df = df.assign(mes=df["PERIOD BEGIN"].map(_mes)).sort_values("mes").drop_duplicates("mes", keep="last").set_index("mes")
    return {chave: _serie(pd.to_numeric(df[col], errors="coerce"), 2) for col, chave in COLS_REDFIN.items() if col in df}


def redfin(msas):
    geo = {"us": _series_redfin(_ler_redfin("country"))}
    por_cod, por_nome = _codigo_por(msas)
    for m in msas:  # o código da divisão (o mesmo do FHFA) também vale
        por_cod.setdefault(m["fhfa"], m["cbsa"])
    met = _ler_redfin("all_metros")
    nome = met["REGION NAME"].map(lambda r: por_nome.get(_chave_nome(r)))
    cod = met["REGION ID"].astype(str).str.replace(r"\.0$", "", regex=True).map(por_cod)
    met = met.assign(cbsa=nome.fillna(cod), pelo_nome=nome.notna())
    for cbsa, df in met[met.cbsa.notna()].groupby("cbsa"):
        df = df.sort_values("pelo_nome", ascending=False)
        geo[cbsa] = _series_redfin(df[df["REGION NAME"] == df["REGION NAME"].iloc[0]])  # uma só região por MSA
    return {"geo": geo, "falhas": _faltando(geo, msas, "Redfin")}


# ---------------- Realtor.com Research ----------------
URL_REALTOR = "https://econdata.s3-us-west-2.amazonaws.com/Reports/Core/RDC_Inventory_Core_Metrics_{}_History.csv"
COLS_REALTOR = {"active_listing_count": "estoque", "new_listing_count": "novos_anuncios_rdc",
                "price_reduced_share": "reducao_preco", "median_listing_price": "preco_anunciado"}


def _series_realtor(df):
    df = df.assign(mes=df.month_date_yyyymm.map(_mes)).sort_values("mes").drop_duplicates("mes", keep="last").set_index("mes")
    saida = {}
    for col, chave in COLS_REALTOR.items():
        if col in df:
            v = pd.to_numeric(df[col], errors="coerce")
            if chave == "reducao_preco" and v.dropna().max() <= 1:
                v = v * 100  # participação em fração -> %
            saida[chave] = _serie(v, 2)
    return saida


def _ler_realtor(nivel):
    arq = _baixar(URL_REALTOR.format(nivel), f"realtor_{nivel.lower()}.csv")
    df = pd.read_csv(arq, dtype=str, low_memory=False)
    df.columns = [c.strip().lower() for c in df.columns]
    df = df[df.month_date_yyyymm.astype(str).str.fullmatch(r"\d{6}")]  # última linha do arquivo é uma nota
    arq.unlink(missing_ok=True)
    return df


def realtor(msas):
    geo = {"us": _series_realtor(_ler_realtor("Country"))}
    por_cod, por_nome = _codigo_por(msas)
    met = _ler_realtor("Metro")
    cod = met.cbsa_code.astype(str).str.replace(r"\.0$", "", regex=True).map(por_cod)
    if "cbsa_title" in met:
        cod = cod.fillna(met.cbsa_title.map(lambda r: por_nome.get(_chave_nome(r))))
    met = met.assign(cbsa=cod)
    for cbsa, df in met[met.cbsa.notna()].groupby("cbsa"):
        geo[cbsa] = _series_realtor(df)
    return {"geo": geo, "falhas": _faltando(geo, msas, "Realtor.com")}


# ---------------- FRED: PMMS (Freddie Mac) e permits nacionais (Census) ----------------
URL_FRED = "https://api.stlouisfed.org/fred/series/observations"
SERIES_FRED = {"hipoteca30": "MORTGAGE30US", "hipoteca15": "MORTGAGE15US",
               "permits_total": "PERMIT", "permits_1": "PERMIT1", "permits_5": "PERMIT5", "permits_2a4": "PERMIT24",
               "renda_cps": "MEHOINUSA646N",  # renda mediana nacional (Census CPS): reserva da acessibilidade se o ACS faltar
               "starts_total": "HOUST", "starts_1": "HOUST1F", "starts_5": "HOUST5F",  # housing starts (Census), anualizado e dessaz.
               "treasury10": "DGS10",  # Treasury de 10 anos (diário): base do spread da hipoteca
               "vacancia_aluguel": "RRVRUSQ156N", "propriedade": "RHORUSQ156N",  # Census HVS, trimestral
               "cs": "CSUSHPISA", "cs20": "SPCS20RSA"}  # S&P CoreLogic Case-Shiller: nacional e composto de 20 cidades (dessaz.)
# Case-Shiller das 20 metrópoles do composto (dessaz.), pelo código CBSA da lista de MSAs
CASE_SHILLER_MSA = {"12060": "ATXRSA", "14460": "BOXRSA", "16740": "CRXRSA", "16980": "CHXRSA", "17410": "CEXRSA", "19100": "DAXRSA",
                    "19740": "DNXRSA", "19820": "DEXRSA", "29820": "LVXRSA", "31080": "LXXRSA", "33100": "MIXRSA", "33460": "MNXRSA",
                    "35620": "NYXRSA", "38060": "PHXRSA", "38900": "POXRSA", "41740": "SDXRSA", "41860": "SFXRSA", "42660": "SEXRSA",
                    "45300": "TPXRSA", "47900": "WDXRSA"}


def _fred(serie, chave):
    try:
        r = _get(URL_FRED, params={"series_id": serie, "api_key": chave, "file_type": "json", "observation_start": INICIO}).json()
    except RuntimeError:
        raise RuntimeError(f"FRED {serie}: falha na consulta") from None
    pontos = {pd.Timestamp(o["date"]): float(o["value"]) for o in r.get("observations", []) if o["value"] not in (".", "")}
    if not pontos:
        raise ValueError(f"FRED {serie}: vazio")
    return pd.Series(pontos).sort_index()


def fred(msas):
    chave = os.environ.get("FRED_API_KEY")
    if not chave:
        raise RuntimeError("FRED_API_KEY não configurada")
    s, falhas = {}, []
    for k, cod in SERIES_FRED.items():
        try:
            s[k] = _fred(cod, chave)
        except Exception as e:  # noqa: BLE001
            falhas.append(f"FRED {cod}: {e}"[:200])
    if "hipoteca30" not in s:
        raise RuntimeError("; ".join(falhas))
    nac = {"hipoteca30": _serie(s["hipoteca30"], 2)}
    for k in ("hipoteca15", "renda_cps"):
        if k in s:
            nac[k] = _serie(s[k].rename(lambda d: d.replace(month=7)) if k == "renda_cps" else s[k], 2)
    if "treasury10" in s:
        # spread da hipoteca de 30 anos sobre o Treasury de 10 anos: média do Treasury na semana de cada PMMS
        t10 = s["treasury10"]
        sem = pd.Series({d: t10[(t10.index > d - pd.Timedelta(days=7)) & (t10.index <= d)].mean() for d in s["hipoteca30"].index})
        nac["treasury10"] = _serie(sem, 2)
        nac["spread_30_10"] = _serie(s["hipoteca30"] - sem, 2)
    for k in ("vacancia_aluguel", "propriedade"):
        if k in s:
            nac[k] = _serie(s[k], 1)
    us = {k: _serie(v, 0) for k, v in s.items() if k.startswith(("permits", "starts"))}
    for k in ("cs", "cs20"):
        if k in s:
            us[k] = _serie(s[k], 2)
    geo = {"us": us}
    for cbsa, cod in CASE_SHILLER_MSA.items():
        try:
            geo[cbsa] = {"cs": _serie(_fred(cod, chave), 2)}
        except Exception as e:  # noqa: BLE001
            falhas.append(f"FRED {cod}: {e}"[:200])
    return {"nacional": nac, "geo": geo, "falhas": falhas}


# ---------------- Census — Building Permits Survey por CBSA ----------------
URL_BPS = "https://www2.census.gov/econ/bps/CBSA%20(beginning%20Jan%202024)/cbsa{:%y%m}c.txt"


def census_permits(msas):
    por_cod, _ = _codigo_por(msas)
    linhas = {}
    mes = date(2024, 1, 1)
    hoje = date.today()
    while mes <= hoje:
        try:
            texto = _get(URL_BPS.format(mes), tentativas=1).text
        except RuntimeError:
            if (hoje - mes).days > 120:  # mês antigo que falhou: problema de verdade
                raise
            break  # mês ainda não publicado
        for l in csv.reader(io.StringIO(texto)):
            if len(l) < 16 or not l[0].strip().isdigit():
                continue
            cbsa = por_cod.get(l[2].strip())
            if not cbsa:
                continue
            n = lambda i: float(l[i] or 0)  # noqa: E731
            linhas.setdefault(cbsa, {})[pd.Timestamp(mes)] = (n(6), n(9) + n(12), n(15))
        mes = date(mes.year + mes.month // 12, mes.month % 12 + 1, 1)
    if not linhas:
        raise RuntimeError("Census BPS: nenhum arquivo mensal lido")
    geo = {}
    for cbsa, pts in linhas.items():
        s1 = pd.Series({d: v[0] for d, v in pts.items()})
        s24 = pd.Series({d: v[1] for d, v in pts.items()})
        s5 = pd.Series({d: v[2] for d, v in pts.items()})
        geo[cbsa] = {"permits_1": _serie(s1, 0), "permits_2a4": _serie(s24, 0), "permits_5": _serie(s5, 0),
                     "permits_total": _serie(s1 + s24 + s5, 0)}
    return {"geo": geo, "falhas": _faltando(geo, msas, "Census BPS")}


# ---------------- Census ACS: renda mediana dos domicílios ----------------
URL_ACS = "https://api.census.gov/data/{}/acs/acs1"


def acs(msas):
    # a API do Census passou a exigir chave (gratuita: api.census.gov/data/key_signup.html) -> segredo CENSUS_API_KEY.
    # Opcional: sem a chave a fonte fica desligada (sem aviso de falha) e a renda vem do CPS, só nacional
    chave = os.environ.get("CENSUS_API_KEY")
    if not chave:
        return None
    por_cod, _ = _codigo_por(msas)
    pts = {}
    falhas = []
    for ano in range(2010, date.today().year):
        if ano == 2020:  # o ACS 1-year de 2020 não foi publicado (pandemia)
            continue
        for geo_param in ("us:1", "metropolitan statistical area/micropolitan statistical area:*"):
            try:
                r = _get(URL_ACS.format(ano), tentativas=2, params={"get": "B19013_001E", "for": geo_param, "key": chave})
                tab = r.json()
            except Exception:  # noqa: BLE001
                if ano >= date.today().year - 1:
                    break  # ano ainda não publicado
                falhas.append(f"ACS {ano} ({geo_param.split(':')[0]}): falhou")
                continue
            cab = tab[0]
            for l in tab[1:]:
                g = dict(zip(cab, l))
                cod = "us" if "us" in g else por_cod.get(g.get("metropolitan statistical area/micropolitan statistical area"))
                v = pd.to_numeric(g.get("B19013_001E"), errors="coerce")
                if cod and pd.notna(v) and v > 0:
                    pts.setdefault(cod, {})[pd.Timestamp(year=ano, month=7, day=1)] = float(v)
    if "us" not in pts:
        raise RuntimeError("ACS: renda nacional não encontrada")
    geo = {k: {"renda": _serie(pd.Series(v), 0)} for k, v in pts.items()}
    return {"geo": geo, "falhas": falhas + _faltando(geo, msas, "ACS")}


# ---------------- CFPB: originações (Consumer Credit Trends) ----------------
URL_CCT = "https://files.consumerfinance.gov/data/consumer-credit-trends/mortgages/{}_data_MTG.csv"


def cfpb_originacoes(msas):
    nac = {}
    for tipo, chave in (("num", "originacoes_qtd"), ("vol", "originacoes_vol")):
        df = pd.read_csv(io.BytesIO(_get(URL_CCT.format(tipo)).content))
        df.columns = [c.strip().lower() for c in df.columns]
        nac[chave] = _serie(pd.Series(pd.to_numeric(df[tipo], errors="coerce").values, index=df["date"].map(_mes)), 0)
    return {"nacional": nac, "falhas": []}


# ---------------- FHFA National Mortgage Database: estoque de hipotecas ----------------
URL_NMDB = "https://www.fhfa.gov/document/d/nmdb/nmdb-outstanding-mortgage-statistics-national-census-areas-quarterly.zip"
SERIES_NMDB = {"TOT_LOANS": ("nmdb_qtd", "VALUE1"), "TOT_UPB": ("nmdb_saldo", "VALUE1"), "AVE_INTRATE": ("nmdb_juro", "VALUE1"),
               "AVE_MTMLTV": ("nmdb_ltv", "VALUE1"), "PCT_INTRATE_GE_6": ("nmdb_juro6", "VALUE1"),
               "PCT_INTRATE_LT_3": ("nmdb_juro3", "VALUE1"), "AVE_VANTAGESCR": ("nmdb_score", "VALUE1")}


def nmdb(msas):
    with zipfile.ZipFile(io.BytesIO(_get(URL_NMDB).content)) as z:
        df = pd.read_csv(z.open([n for n in z.namelist() if n.endswith(".csv")][0]), low_memory=False)
    df = df[(df.GEOLEVEL == "National") & (df.MARKET == "All Mortgages") & (df.SUPPRESSED.fillna(0) == 0)]
    nac = {}
    for sid, (chave, col) in SERIES_NMDB.items():
        x = df[df.SERIESID == sid]
        nac[chave] = _serie(pd.Series(pd.to_numeric(x[col], errors="coerce").values,
                                      index=[pd.Timestamp(year=int(a), month=int(q) * 3, day=1) for a, q in zip(x.YEAR, x.QUARTER)]), 2)
    if not nac["nmdb_saldo"]["datas"]:
        raise RuntimeError("NMDB: saldo nacional não encontrado")
    return {"nacional": nac, "falhas": []}


# ---------------- FHFA NMDB: performance das hipotecas por MSA ----------------
# Mais recente que o CFPB e também por MSA (100 maiores; nas metrópoles divididas, a divisão principal, como no HPI)
URL_NMDB_PERF = "https://www.fhfa.gov/document/d/nmdb/nmdb-mortgage-performance-statistics-{}-quarterly.zip"
SERIES_NMDB_PERF = {"P3089DL": "inad_30_89", "P90DL": "inad_90", "PFORECL": "execucao", "PFORB": "carencia"}


def nmdb_performance(msas):
    por_cod, por_nome = _codigo_por(msas)
    for m in msas:
        por_cod.setdefault(m["fhfa"], m["cbsa"])
    geo = {}
    for arquivo in ("national-census-areas", "metros"):
        with zipfile.ZipFile(io.BytesIO(_get(URL_NMDB_PERF.format(arquivo)).content)) as z:
            df = pd.read_csv(z.open([n for n in z.namelist() if n.endswith(".csv")][0]), dtype={"GEOID": str}, low_memory=False)
        df = df[(df.MARKET == "All Mortgages") & (df.SUPPRESSED.fillna(0) == 0) & df.GEOLEVEL.isin(["National", "Metro"])]
        for (geolevel, geoid, nome), x in df.groupby(["GEOLEVEL", "GEOID", "GEONAME"]):
            cod = "us" if geolevel == "National" else por_cod.get(str(geoid)) or por_nome.get(_chave_nome(nome))
            if not cod:
                continue
            for sid, chave in SERIES_NMDB_PERF.items():
                y = x[x.SERIESID == sid]
                if len(y):
                    geo.setdefault(cod, {})[chave] = _serie(pd.Series(pd.to_numeric(y.VALUE1, errors="coerce").values,
                        index=[pd.Timestamp(year=int(a), month=int(q) * 3, day=1) for a, q in zip(y.YEAR, y.QUARTER)]), 2)
    if "us" not in geo:
        raise RuntimeError("NMDB (performance): linha nacional não encontrada")
    return {"geo": geo, "falhas": _faltando(geo, msas, "NMDB performance")}


# ---------------- CFPB: inadimplência (Mortgage Performance Trends) ----------------
PAG_MPT = "https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/"
URL_MPT = "https://files.consumerfinance.gov/data/mortgage-performance/downloads/MetroAreaMortgagesPercent-{}DaysLate-thru-{}.csv"


def _arquivos_mpt():
    """Endereços mais recentes: pela página de downloads; se ela recusar, tenta os meses recentes."""
    try:
        html = _get(PAG_MPT, tentativas=1).text
        achados = {}
        for faixa in ("30-89", "90-plus"):
            refs = sorted(set(re.findall(rf"https?://[^\"']*MetroAreaMortgagesPercent-{faixa}DaysLate-thru-(\d{{4}}-\d{{2}})\.csv", html)))
            if refs:
                achados[faixa] = URL_MPT.format(faixa, refs[-1])
        if len(achados) == 2:
            return achados
    except RuntimeError:
        pass
    hoje = date.today()
    for atras in range(0, 24):
        m = (hoje.year * 12 + hoje.month - 1) - atras
        ref = f"{m // 12}-{m % 12 + 1:02d}"
        try:
            requests.head(URL_MPT.format("30-89", ref), headers=CABECALHO, timeout=30).raise_for_status()
            return {f: URL_MPT.format(f, ref) for f in ("30-89", "90-plus")}
        except requests.RequestException:
            continue
    raise RuntimeError("CFPB (inadimplência): arquivo mais recente não encontrado")


def cfpb_inadimplencia(msas):
    por_cod, por_nome = _codigo_por(msas)
    geo = {}
    for faixa, chave in (("30-89", "inad_30_89"), ("90-plus", "inad_90")):
        df = pd.read_csv(io.BytesIO(_get(_arquivos_mpt()[faixa]).content), dtype=str)
        df.columns = [c.strip() for c in df.columns]
        col_cod = next(c for c in df.columns if c.lower().endswith("code"))
        meses = [c for c in df.columns if re.fullmatch(r"\d{4}-\d{2}", c)]
        for _, l in df.iterrows():
            if str(l.get("RegionType", "")).lower() == "national":
                cod = "us"
            else:
                cod = por_cod.get(re.sub(r"\D", "", str(l[col_cod]))) or por_nome.get(_chave_nome(l.get("Name", "")))
            if not cod:
                continue
            v = pd.Series(pd.to_numeric([l[m] for m in meses], errors="coerce"), index=[_mes(m) for m in meses])
            geo.setdefault(cod, {})[chave] = _serie(v, 2)
    if "us" not in geo:
        raise RuntimeError("CFPB (inadimplência): linha nacional não encontrada")
    return {"geo": geo, "falhas": _faltando(geo, msas, "CFPB inadimplência")}


# ---------------- Zillow Research (CSVs abertos, mensais) ----------------
URL_ZILLOW = "https://files.zillowstatic.com/research/public_csvs/"
_ZHVI = "zhvi/{g}_zhvi_uc_{t}_tier_{f}_sm_sa_month.csv"
# chave -> (arquivo, casas). {g} = Metro, City, Neighborhood…
ZILLOW_SERIES = {
    "zhvi": (_ZHVI.format(g="{g}", t="sfrcondo", f="0.33_0.67"), 0),       # valor típico (faixa média, 35º–65º percentil)
    "zhvi_baixo": (_ZHVI.format(g="{g}", t="sfrcondo", f="0.0_0.33"), 0),  # faixa baixa (5º–35º)
    "zhvi_alto": (_ZHVI.format(g="{g}", t="sfrcondo", f="0.67_1.0"), 0),   # faixa alta (65º–95º)
    "zhvi_casa": (_ZHVI.format(g="{g}", t="sfr", f="0.33_0.67"), 0),       # só casas (single-family)
    "zhvi_apto": (_ZHVI.format(g="{g}", t="condo", f="0.33_0.67"), 0),     # só apartamentos (condo/co-op)
    "zori": ("zori/{g}_zori_uc_sfrcondomfr_sm_month.csv", 2),               # aluguel observado
    "zordi": ("zordi/{g}_zordi_uc_sfrcondomfr_month.csv", 1),               # demanda por aluguel
    "estoque": ("invt_fs/{g}_invt_fs_uc_sfrcondo_sm_month.csv", 0),          # imóveis à venda
    "termometro": ("market_temp_index/{g}_market_temp_index_uc_sfrcondo_month.csv", 0),  # Market Heat Index
    "peso_parcela": ("new_homeowner_affordability/{g}_new_homeowner_affordability_downpayment_0.20_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv", 4),
    "renda_necessaria": ("new_homeowner_income_needed/{g}_new_homeowner_income_needed_downpayment_0.20_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv", 0),
}
ZILLOW_METRO = list(ZILLOW_SERIES)
ZILLOW_CIDADE = ["zhvi", "zori", "estoque", "termometro"]
ZILLOW_BAIRRO = ["zhvi", "estoque", "termometro"]
ZILLOW_ZIP = ["zhvi", "zori", "estoque", "termometro"]  # por ZIP o Zillow publica também o aluguel
DIR_CIDADES = DIR_DADOS_SITE / "realestate" / "eua_cidades"


def _zillow_csv(chave, geo, disco=False):
    url = URL_ZILLOW + ZILLOW_SERIES[chave][0].format(g=geo)
    if disco:  # cidades e bairros: ~100 MB
        return pd.read_csv(_baixar(url, f"zillow_{geo}_{chave}.csv"), low_memory=False)
    return pd.read_csv(io.BytesIO(_get(url).content), low_memory=False)


def _zillow_linha(l, meses, casas):
    return _serie(pd.Series(pd.to_numeric(l[meses], errors="coerce").values, index=[_mes(m) for m in meses]), casas)


def _meses(df):
    return [c for c in df.columns if re.fullmatch(r"\d{4}-\d{2}-\d{2}", c)]


def zillow(msas):
    _, por_nome = _codigo_por(msas)
    geo, falhas = {}, []
    for chave in ZILLOW_METRO:
        try:
            df = _zillow_csv(chave, "Metro")
        except Exception as e:  # noqa: BLE001
            falhas.append(f"Zillow {chave}: {e}"[:200])
            continue
        meses, vistos = _meses(df), set()
        for _, l in df.iterrows():
            cod = "us" if str(l.get("RegionType", "")).lower() == "country" else por_nome.get(_chave_nome(l["RegionName"]))
            if not cod or cod in vistos:
                continue
            vistos.add(cod)
            geo.setdefault(cod, {})[chave] = _zillow_linha(l, meses, ZILLOW_SERIES[chave][1])
    if "us" not in geo or "zori" not in geo["us"]:
        raise RuntimeError("Zillow: linha nacional (United States) do ZORI não encontrada")
    return {"geo": geo, "falhas": falhas + _faltando(geo, msas, "Zillow")}


# ---------------- Zillow: cidade principal de cada MSA e seus bairros ----------------
# nome da cidade no Zillow quando difere do primeiro nome da MSA
CIDADE_ZILLOW = {"Louisville/Jefferson County": "Louisville", "Nashville-Davidson": "Nashville", "Urban Honolulu": "Honolulu"}


def _cidade_principal(m):
    nome, estados = m["nome"].rsplit(",", 1)
    cidade = re.split(r"-(?!-)", nome.split("--")[0])[0].strip()
    cidade = CIDADE_ZILLOW.get(nome.split("--")[0].strip(), CIDADE_ZILLOW.get(cidade, cidade))
    return cidade, estados.strip().split("-")[0]


def _norm(c):
    return re.sub(r"^(saint|st\.?) ", "st. ", str(c).lower().strip())


def zillow_cidades(msas, forcar=False):
    """Arquivo índice + um arquivo por cidade (séries da cidade e de cada bairro). Só Zillow.

    Os arquivos de cidades e bairros têm ~100 MB cada e o Zillow publica uma vez por mês: se a última coleta tem
    menos de 7 dias, não baixa de novo (forcar=True ignora)."""
    arq_indice = DIR_CIDADES / "indice.json.gz"
    if not forcar and arq_indice.exists():
        try:
            ult = datetime.fromisoformat(json.loads(gzip.decompress(arq_indice.read_bytes()))["gerado_em"])
            if datetime.now(FUSO_BR) - ult < timedelta(days=7):
                print(f"  Zillow cidades e bairros: coleta de {ult:%d/%m/%Y} ainda vale (menos de 7 dias)", flush=True)
                return None
        except Exception:  # noqa: BLE001
            pass
    alvo = {m["cbsa"]: _cidade_principal(m) for m in msas}
    chave_alvo = {(_norm(c), uf): cb for cb, (c, uf) in alvo.items()}
    cidades = {cb: {"cbsa": cb, "cidade": c, "estado": uf, "serie": {}, "bairros": {}, "zips": {}} for cb, (c, uf) in alvo.items()}
    falhas = []
    for chave in ZILLOW_CIDADE:
        try:
            df = _zillow_csv(chave, "City", disco=True)
        except Exception as e:  # noqa: BLE001
            falhas.append(f"Zillow cidades {chave}: {e}"[:200])
            continue
        meses = _meses(df)
        for _, l in df.iterrows():
            cb = chave_alvo.get((_norm(l["RegionName"]), str(l.get("State"))))
            if cb and chave not in cidades[cb]["serie"]:
                cidades[cb]["serie"][chave] = _zillow_linha(l, meses, ZILLOW_SERIES[chave][1])
                cidades[cb]["id_zillow"] = int(l["RegionID"])
    for chave in ZILLOW_BAIRRO:
        try:
            df = _zillow_csv(chave, "Neighborhood", disco=True)
        except Exception as e:  # noqa: BLE001
            falhas.append(f"Zillow bairros {chave}: {e}"[:200])
            continue
        meses = _meses(df)
        for _, l in df.iterrows():
            cb = chave_alvo.get((_norm(l.get("City")), str(l.get("State"))))
            if not cb:
                continue
            b = cidades[cb]["bairros"].setdefault(str(int(l["RegionID"])), {"nome": str(l["RegionName"])})
            b[chave] = _zillow_linha(l, meses, ZILLOW_SERIES[chave][1])
    for chave in ZILLOW_ZIP:  # o ZIP entra na cidade pelo campo City do Zillow (o arquivo não diz o bairro)
        try:
            df = _zillow_csv(chave, "Zip", disco=True)
        except Exception as e:  # noqa: BLE001
            falhas.append(f"Zillow ZIPs {chave}: {e}"[:200])
            continue
        meses = _meses(df)
        for _, l in df.iterrows():
            cb = chave_alvo.get((_norm(l.get("City")), str(l.get("State"))))
            if not cb:
                continue
            z = cidades[cb]["zips"].setdefault(str(l["RegionName"]).split(".")[0].zfill(5), {"condado": str(l.get("CountyName") or "")})
            z[chave] = _zillow_linha(l, meses, ZILLOW_SERIES[chave][1])
    DIR_CIDADES.mkdir(parents=True, exist_ok=True)
    indice = []
    for cb, c in cidades.items():
        if not c["serie"]:
            falhas.append(f"Zillow cidades: {c['cidade']}, {c['estado']} não encontrada")
            continue
        c["bairros"] = [{"id": k, **v} for k, v in sorted(c["bairros"].items(), key=lambda kv: kv[1]["nome"])]
        c["zips"] = [{"id": k, **v} for k, v in sorted(c["zips"].items())]
        (DIR_CIDADES / f"{cb}.json.gz").write_bytes(gzip.compress(json.dumps(c, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))
        indice.append({"cbsa": cb, "cidade": c["cidade"], "estado": c["estado"], "bairros": len(c["bairros"]), "zips": len(c["zips"]),
                       "zips_lista": [z["id"] for z in c["zips"]]})
    (DIR_CIDADES / "indice.json.gz").write_bytes(gzip.compress(json.dumps(
        {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "cidades": indice, "falhas": falhas},
        ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))
    print(f"✅ real estate EUA cidades: {len(indice)} cidades, {sum(i['bairros'] for i in indice)} bairros, {sum(i['zips'] for i in indice)} ZIPs; falhas: {falhas or 'nenhuma'}")
    return indice


# ---------------- Acessibilidade (cálculo) ----------------
def _pts(s):
    return pd.Series(s["valores"], index=pd.to_datetime(s["datas"])) if s and s.get("datas") else pd.Series(dtype=float)


def acessibilidade(blocos):
    """Prestação (P&I, 30 anos, 20% de entrada) ÷ renda mediana mensal, em %."""
    taxa = _pts(blocos.get("fred", {}).get("nacional", {}).get("hipoteca30"))
    if taxa.empty:
        return {}
    taxa = taxa.resample("MS").mean()
    geo = {}
    for cod, series in blocos.get("redfin", {}).get("geo", {}).items():
        preco = _pts(series.get("preco_mediano"))
        renda = _pts(blocos.get("acs", {}).get("geo", {}).get(cod, {}).get("renda"))
        fonte_renda = "ACS"
        if renda.empty and cod == "us":
            renda, fonte_renda = _pts(blocos.get("fred", {}).get("nacional", {}).get("renda_cps")), "CPS"
        if preco.empty or renda.empty:
            continue
        renda_ano = {d.year: v for d, v in renda.items()}
        ult_ano = max(renda_ano)
        prest, razao = {}, {}
        for d, p in preco.items():
            i = taxa.get(d)
            r_anual = renda_ano.get(d.year, renda_ano[ult_ano] if d.year > ult_ano else None)
            if i is None or pd.isna(i) or not r_anual:
                continue
            j = i / 1200
            pmt = 0.8 * p * j / (1 - (1 + j) ** -360)
            prest[d], razao[d] = pmt, pmt * 12 / r_anual * 100
        if razao:
            geo[cod] = {"prestacao": _serie(pd.Series(prest), 0), "acessibilidade": _serie(pd.Series(razao), 2),
                        "fonte_renda": fonte_renda, "ano_renda": ult_ano}
    return geo


# ---------------- geração ----------------
FONTES = {
    "fhfa": ("FHFA House Price Index", fhfa_hpi), "redfin": ("Redfin Data Center", redfin),
    "realtor": ("Realtor.com Research", realtor), "fred": ("FRED (Freddie Mac PMMS e Census)", fred),
    "census_bps": ("Census — Building Permits Survey", census_permits), "acs": ("Census ACS", acs),
    "cfpb_originacoes": ("CFPB — Consumer Credit Trends", cfpb_originacoes), "nmdb": ("FHFA — National Mortgage Database", nmdb),
    "cfpb_inadimplencia": ("CFPB — Mortgage Performance Trends", cfpb_inadimplencia),
    "nmdb_perf": ("FHFA NMDB — performance das hipotecas", nmdb_performance), "zillow": ("Zillow Research", zillow),
}


def _anterior():
    try:
        return json.loads(gzip.decompress(ARQ.read_bytes()))
    except Exception:  # noqa: BLE001
        return {}


def gerar():
    msas = _msas()
    anterior = _anterior().get("fontes", {})
    blocos, falhas = {}, []
    for chave, (nome, funcao) in FONTES.items():
        print(f"  {nome}…", flush=True)
        try:
            b = funcao(msas)
            if b is None:  # fonte opcional desligada (ACS sem chave)
                print("    desligada (sem chave)", flush=True)
                continue
            falhas += b.pop("falhas", [])  # avisos parciais (MSA sem dado, série que faltou), já com o nome da fonte
            b["atualizado_em"] = date.today().isoformat()
            blocos[chave] = b
        except Exception as e:  # noqa: BLE001
            falhas.append(f"{nome}: {e!r}"[:300])
            if chave in anterior:
                blocos[chave] = anterior[chave]  # fica a versão anterior
    blocos["acessibilidade"] = {"geo": acessibilidade(blocos)}
    falhas = [sem_segredos(f) for f in falhas]
    nomes_fhfa = blocos.get("fhfa", {}).get("nomes_fhfa", {})
    saida = {
        "gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"),
        "msas": [{"cbsa": m["cbsa"], "nome": m["nome"], "fhfa": nomes_fhfa.get(m["cbsa"]) if m["fhfa"] != m["cbsa"] else None} for m in msas],
        "fontes": blocos, "falhas": falhas,
    }
    ARQ.parent.mkdir(parents=True, exist_ok=True)
    ARQ.write_bytes(gzip.compress(json.dumps(saida, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))
    print(f"✅ real estate EUA: {', '.join(k for k in blocos if k in FONTES)}; falhas: {falhas or 'nenhuma'} ({ARQ.stat().st_size // 1024} KB)")
    if not any(k in blocos for k in FONTES):
        raise RuntimeError("nenhuma fonte de real estate respondeu")
    try:  # cidades e bairros (Zillow): falha aqui não derruba o resto; fica a versão anterior dos arquivos
        zillow_cidades(msas)
    except Exception as e:  # noqa: BLE001
        print(f"⚠️ real estate EUA cidades: {e!r}"[:300])
    return ARQ


if __name__ == "__main__":
    gerar()
