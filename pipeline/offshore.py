"""
Dados do exterior (Offshore), só de fontes oficiais e sem cadastro:

- Tesouro dos EUA: curvas de Treasuries nominal e real (TIPS), arquivo diário oficial;
- Fed de Nova York: Fed Funds efetivo (com a banda da meta) e SOFR (API oficial);
- BLS (EUA): inflação ao consumidor (CPI e núcleo), desemprego e payroll (API oficial; usa a chave
  BLS_API_KEY se existir, senão a versão sem cadastro, limitada a 25 consultas por dia);
- FRED (Fed de St. Louis, API oficial com a chave gratuita FRED_API_KEY): PIB, PCE e núcleo do PCE,
  produção industrial, vendas no varejo e confiança do consumidor (Michigan) dos EUA;
- BCE: €STR, taxas de depósito e de refinanciamento e curva de juros AAA da Zona do Euro (API oficial);
- Eurostat: inflação (HICP, núcleo e serviços), desemprego, PIB, produção industrial e varejo da Zona do Euro (API oficial).

Banco de dados da 4UM (4UM_MERCADO, internacional.vw_observacoes): exportar_banco(), rodada localmente com a VPN
(pipeline.comite_4um), grava em data/banco_4um/offshore.json o €STR, a taxa de refinanciamento (MRO) e o juro AAA de
10 anos do BCE (ECB_ESTR, ECB_MRO, ECB_CURVA_10A), o desemprego da Zona do Euro do Eurostat (ESTAT_DESEMPREGO:EMU)
e os juros de 3 meses e de 10 anos por país da OCDE (OECD_JURO_3M,
OECD_JURO_10A; mesmas séries do KEI, vindas do DF_FINMARK). Na atualização diária o banco vale nas datas que ele cobre e
a fonte pública completa as datas mais novas (ou tudo, sem a cópia); se a fonte pública cair, fica só a cópia. Ficam só
na fonte pública (o banco não tem): taxa de depósito e curva AAA completa do BCE, juro de 10 anos por país da Zona do
Euro (IRS), juro básico dos bancos centrais (BIS WS_CBPOL), HICP (cheio, núcleo e serviços), PIB, produção industrial e
varejo do Eurostat, e o Fed de Nova York (o banco tem o DFF e a banda da meta do FRED, mas não o SOFR). FRED e BLS passam pelo
banco em pipeline.banco_4um.sobrepor (data/banco_4um/series.json).

Cada fonte que falhar fica com a versão anterior (registrada em "falhas"). Saída: site/dados/offshore.json.
Uso: py -m pipeline.offshore
"""

import csv
import io
import json
import os
import time
from datetime import date, datetime, timedelta, timezone

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE, sem_segredos

CABECALHO = {"User-Agent": "Mozilla/5.0 (Painel de Gestao WM; uso interno)"}
FUSO_BR = timezone(timedelta(hours=-3))
ANOS_HISTORICO = 10
DATAS_REFERENCIA = {"hoje": 0, "1 semana": 7, "1 mês": 30, "6 meses": 182, "1 ano": 365}
ARQ = DIR_DADOS_SITE / "offshore.json"


def _get(url, tentativas=3, headers=None, **kw):
    for i in range(tentativas):
        try:
            r = requests.get(url, headers=headers or CABECALHO, timeout=90, **kw)
            r.raise_for_status()
            return r
        except requests.RequestException:
            if i == tentativas - 1:
                raise
            time.sleep(3 * (i + 1))


def _serie(s, casas=4):
    s = s.dropna().sort_index()
    return {"datas": [d.strftime("%Y-%m-%d") for d in s.index], "valores": [round(float(v), casas) for v in s.values]}


def _curvas_por_data(tabela, prazos):
    """tabela: DataFrame (índice = data) com uma coluna por prazo; devolve as curvas nas 5 datas de comparação."""
    tabela = tabela.dropna(how="all").sort_index()
    ultima = tabela.index.max()
    saida = {}
    for rotulo, dias in DATAS_REFERENCIA.items():
        candidatas = tabela.index[tabela.index <= ultima - pd.Timedelta(days=dias)]
        if not len(candidatas):
            continue
        dia = candidatas.max()
        linha = tabela.loc[dia]
        saida[rotulo] = {"data": dia.strftime("%Y-%m-%d"),
                         "pontos": [{"prazo": p, "anos": anos, "taxa": round(float(linha[p]), 4)}
                                    for p, anos in prazos.items() if p in linha and pd.notna(linha[p])]}
    return saida


# ---------------- Tesouro dos EUA ----------------
URL_UST = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{ano}/all"
           "?type={tipo}&field_tdr_date_value={ano}&page&_format=csv")
PRAZOS_UST = {"1 Mo": 1 / 12, "2 Mo": 2 / 12, "3 Mo": 0.25, "4 Mo": 4 / 12, "6 Mo": 0.5, "1 Yr": 1, "2 Yr": 2, "3 Yr": 3,
              "5 Yr": 5, "7 Yr": 7, "10 Yr": 10, "20 Yr": 20, "30 Yr": 30}
PRAZOS_TIPS = {"5 YR": 5, "7 YR": 7, "10 YR": 10, "20 YR": 20, "30 YR": 30}


def _ust(tipo):
    partes = []
    for ano in range(date.today().year - ANOS_HISTORICO, date.today().year + 1):
        texto = _get(URL_UST.format(ano=ano, tipo=tipo)).text
        if texto.strip():
            partes.append(pd.read_csv(io.StringIO(texto)))
    df = pd.concat(partes, ignore_index=True)
    df["Date"] = pd.to_datetime(df["Date"], format="%m/%d/%Y")
    return df.drop_duplicates("Date").set_index("Date").sort_index().apply(pd.to_numeric, errors="coerce")


def treasuries():
    nominal, real = _ust("daily_treasury_yield_curve"), _ust("daily_treasury_real_yield_curve")
    return {
        "nominal": _curvas_por_data(nominal, PRAZOS_UST),
        "real": _curvas_por_data(real, PRAZOS_TIPS),
        "historico": {"2 anos": _serie(nominal["2 Yr"]), "10 anos": _serie(nominal["10 Yr"]), "30 anos": _serie(nominal["30 Yr"]),
                      "10 anos real (TIPS)": _serie(real["10 YR"]),
                      "inclinação 10a − 2a": _serie(nominal["10 Yr"] - nominal["2 Yr"])},
    }


# ---------------- Fed de Nova York ----------------
URL_NYFED = "https://markets.newyorkfed.org/api/rates/{grupo}/{taxa}/search.json?startDate={ini}&endDate={fim}"


def fed():
    ini, fim = f"{date.today().year - ANOS_HISTORICO}-01-01", date.today().isoformat()
    effr = _get(URL_NYFED.format(grupo="unsecured", taxa="effr", ini=ini, fim=fim)).json()["refRates"]
    sofr = _get(URL_NYFED.format(grupo="secured", taxa="sofr", ini=ini, fim=fim)).json()["refRates"]
    e = pd.DataFrame(effr)
    e["effectiveDate"] = pd.to_datetime(e["effectiveDate"])
    e = e.set_index("effectiveDate").sort_index()
    s = pd.DataFrame(sofr)
    s["effectiveDate"] = pd.to_datetime(s["effectiveDate"])
    s = s.set_index("effectiveDate").sort_index()
    # banda da meta: só os dias em que mudou (gráfico em degraus)
    banda = e[["targetRateFrom", "targetRateTo"]].dropna()
    mudou = banda.ne(banda.shift()).any(axis=1)
    banda = pd.concat([banda[mudou], banda.iloc[[-1]]]).pipe(lambda b: b[~b.index.duplicated()])
    return {"effr": _serie(e["percentRate"]), "sofr": _serie(s["percentRate"]),
            "meta_min": _serie(banda["targetRateFrom"]), "meta_max": _serie(banda["targetRateTo"])}


# ---------------- BLS (EUA) ----------------
SERIES_BLS = {
    "CUUR0000SA0": "cpi", "CUUR0000SA0L1E": "cpi_nucleo", "CUSR0000SA0": "cpi_sa", "CUSR0000SA0L1E": "cpi_nucleo_sa",
    "LNS14000000": "desemprego", "CES0000000001": "payroll",
}


def _bls_api(codigos, ini, fim, chave):
    url = "https://api.bls.gov/publicAPI/" + ("v2" if chave else "v1") + "/timeseries/data/"
    corpo = {"seriesid": list(codigos), "startyear": str(ini), "endyear": str(fim)}
    if chave:
        corpo["registrationkey"] = chave
    r = requests.post(url, json=corpo, headers=CABECALHO, timeout=90).json()
    if r.get("status") != "REQUEST_SUCCEEDED":
        # a mensagem do BLS repete a chave ("The key:XXXX provided by the User is invalid"): só o status vai para o registro
        raise RuntimeError(f"BLS: {r.get('status')}" + (" — chave recusada pelo BLS (inválida ou não ativada)" if chave and "key" in str(r.get("message")).lower() else ""))
    saida = {}
    for s in r["Results"]["series"]:
        pontos = {pd.Timestamp(int(x["year"]), int(x["period"][1:]), 1): float(x["value"])
                  for x in s["data"] if x["period"].startswith("M") and x["period"] != "M13" and x["value"] not in ("-", "")}
        saida[s["seriesID"]] = pd.Series(pontos, dtype=float).sort_index()
    return saida


def bls():
    """Banco de dados da 4UM primeiro (pipeline.banco_4um). A API do BLS só completa o que o banco não tem: a partir do
    ano da última data do banco (consulta curta). Série fora do banco vem da API com o histórico (10 anos sem chave)."""
    from pipeline.banco_4um import serie as do_banco, sobrepor
    chave = os.environ.get("BLS_API_KEY")
    fim = date.today().year
    no_banco = {cod: do_banco("bls", cod) for cod in SERIES_BLS}
    grupos = {}  # ano inicial da consulta -> séries
    for cod, b in no_banco.items():
        grupos.setdefault(b.index[-1].year if b is not None else fim - (19 if chave else 9), []).append(cod)
    publicas = {}
    for ini, codigos in grupos.items():
        try:
            try:
                publicas.update(_bls_api(codigos, ini, fim, chave))
            except Exception as e:
                if not chave:
                    raise
                # chave recusada ou cota da chave esgotada: a API sem chave (até 10 anos por consulta) ainda responde
                print(f"   {sem_segredos(str(e))}; usando a API do BLS sem chave")
                publicas.update(_bls_api(codigos, max(ini, fim - 9), fim, None))
        except Exception:
            if any(no_banco[c] is None for c in codigos):
                raise
    series = {}
    for cod, k in SERIES_BLS.items():
        s = sobrepor("bls", cod, publicas.get(cod))
        if s is None or s.empty:
            raise RuntimeError(f"BLS {cod}: sem dados na API e fora do banco da 4UM")
        series[k] = s[s.index >= pd.Timestamp(fim - 19, 1, 1)]
    cpi, nuc = series["cpi"], series["cpi_nucleo"]
    return {
        "cpi_12m": _serie((cpi / cpi.shift(12) - 1) * 100), "cpi_nucleo_12m": _serie((nuc / nuc.shift(12) - 1) * 100),
        "cpi_mensal": _serie((series["cpi_sa"] / series["cpi_sa"].shift(1) - 1) * 100),
        "cpi_nucleo_mensal": _serie((series["cpi_nucleo_sa"] / series["cpi_nucleo_sa"].shift(1) - 1) * 100),
        "desemprego": _serie(series["desemprego"]),
        "payroll_var": _serie(series["payroll"].diff(), 1),  # milhares de vagas criadas no mês
        "fonte_chave": bool(chave),
    }


# ---------------- FRED (EUA) ----------------
URL_FRED = "https://api.stlouisfed.org/fred/series/observations"
SERIES_FRED = {
    "pib_real": "GDPC1",                 # PIB real (US$ bi encadeados, trimestral, dessaz. anualizado)
    "pib_tri_anual": "A191RL1Q225SBEA",  # PIB real, variação tri/tri anualizada (dessaz.) — número oficial do BEA
    "pce": "PCEPI", "pce_nucleo": "PCEPILFE",  # índices de preços do PCE (cheio e sem alimentos e energia)
    "producao": "INDPRO",                # produção industrial (índice, dessaz.)
    "varejo": "RSAFS",                   # vendas no varejo e alimentação (US$ mi, dessaz.)
    "confianca": "UMCSENT",              # confiança do consumidor — Universidade de Michigan
}


URL_FRED_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv"
_CSV_FORA = []  # o CSV público não respondeu nesta rodada: não tenta de novo em cada série


def _fred_csv(serie, ini="2000-01-01"):
    """CSV público do FRED (sem chave): mesmos dados da API."""
    if _CSV_FORA:
        raise RuntimeError("FRED (CSV público) fora do ar nesta rodada")
    try:
        r = requests.get(URL_FRED_CSV, params={"id": serie, "cosd": ini}, headers=CABECALHO, timeout=30)
        r.raise_for_status()
    except requests.RequestException as e:
        _CSV_FORA.append(True)
        raise RuntimeError(f"FRED {serie} (CSV público): {type(e).__name__}") from None
    df = pd.read_csv(io.StringIO(r.text))
    s = pd.to_numeric(df.iloc[:, 1], errors="coerce").set_axis(pd.to_datetime(df.iloc[:, 0])).dropna()
    if s.empty:
        raise ValueError(f"FRED {serie}: vazio")
    return s.sort_index()


def com_historico(nova, antiga):
    """Séries do FRED que só mostram os últimos anos (ICE BofA: 3 anos desde abr/2026): mantém os pontos já guardados
    antes do início da série nova. nova/antiga: {"datas": [...], "valores": [...]}."""
    if not antiga or not antiga.get("datas") or not nova.get("datas"):
        return nova
    velhos = [(d, v) for d, v in zip(antiga["datas"], antiga["valores"]) if d < nova["datas"][0]]
    if not velhos:
        return nova
    return {**nova, "datas": [d for d, _ in velhos] + nova["datas"], "valores": [v for _, v in velhos] + nova["valores"]}


def _fred(serie, chave, ini="2000-01-01"):
    """Banco de dados da 4UM primeiro (pipeline.banco_4um). A API do FRED só completa o que o banco não tem: os
    dados posteriores à última data do banco (consulta curta, não a série toda). Série fora do banco vem inteira da API."""
    from pipeline.banco_4um import serie as do_banco, sobrepor
    banco = do_banco("fred", serie)
    publica = None
    # banco que começa bem depois do início pedido (ex.: high yield, só desde dez/2025): a consulta traz também o histórico
    # anterior; senão, só o que vem depois da última data do banco
    falta_inicio = banco is not None and banco.index[0] > pd.Timestamp(ini) + pd.Timedelta(days=400)
    desde = ini if banco is None or falta_inicio else (banco.index[-1] + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    try:
        if chave:
            publica = _fred_api(serie, chave, desde, vazio_ok=banco is not None)
        else:  # sem chave: CSV público do FRED (mesmos dados), no mesmo período
            publica = _fred_csv(serie, desde)
    except Exception:
        if banco is None:
            raise
    s = sobrepor("fred", serie, publica)
    if s is None or s.empty:
        raise RuntimeError(f"FRED {serie}: sem chave da API e fora do banco da 4UM")
    return s[s.index >= pd.Timestamp(ini)]


def _fred_api(serie, chave, ini="2000-01-01", vazio_ok=False):
    # a mensagem de erro do requests traz o endereço com a chave: nunca deixar chegar ao offshore.json (público)
    try:
        r = _get(URL_FRED, params={"series_id": serie, "api_key": chave, "file_type": "json", "observation_start": ini}).json()
    except requests.RequestException as e:
        status = getattr(getattr(e, "response", None), "status_code", None)
        raise RuntimeError(f"FRED {serie}: falha na consulta" + (f" (HTTP {status})" if status else f" ({type(e).__name__})")) from None
    except ValueError:
        raise RuntimeError(f"FRED {serie}: resposta inválida") from None
    pontos = {pd.Timestamp(o["date"]): float(o["value"]) for o in r.get("observations", []) if o["value"] not in (".", "")}
    if not pontos:
        if vazio_ok:  # nada mais novo que o banco: normal
            return pd.Series(dtype=float)
        raise ValueError(f"FRED {serie}: vazio")
    return pd.Series(pontos).sort_index()


def fred():
    chave = os.environ.get("FRED_API_KEY")  # sem chave, só as séries que o banco da 4UM tem
    s, faltam = {}, []
    for k, cod in SERIES_FRED.items():
        try:
            s[k] = _fred(cod, chave)
        except Exception:
            faltam.append(k)
    if len(faltam) == len(SERIES_FRED):
        raise RuntimeError("FRED: nenhuma série disponível (sem chave da API e fora do banco da 4UM)")
    vazia = pd.Series(dtype=float)
    for k in faltam:
        s[k] = vazia
    var = lambda x, n: (x / x.shift(n) - 1) * 100  # noqa: E731
    novo = {
        "pib_tri_anual": _serie(s["pib_tri_anual"]), "pib_12m": _serie(var(s["pib_real"], 4)),
        "pce_12m": _serie(var(s["pce"], 12)), "pce_nucleo_12m": _serie(var(s["pce_nucleo"], 12)),
        "pce_mensal": _serie(var(s["pce"], 1)), "pce_nucleo_mensal": _serie(var(s["pce_nucleo"], 1)),
        "producao_12m": _serie(var(s["producao"], 12)), "producao_mensal": _serie(var(s["producao"], 1)),
        "varejo_12m": _serie(var(s["varejo"], 12)), "varejo_mensal": _serie(var(s["varejo"], 1)),
        "confianca": _serie(s["confianca"], 1),
    }
    if faltam:  # série que faltou fica com a versão anterior; as outras entram atualizadas
        anterior = (json.loads(ARQ.read_text(encoding="utf-8")).get("fred") or {}) if ARQ.exists() else {}
        for k, v in novo.items():
            if not (v and v.get("datas")) and k in anterior:
                novo[k] = anterior[k]
        print(f"   FRED: sem {', '.join(SERIES_FRED[k] for k in faltam)} (mantida a versão anterior)")
    return novo


# ---------------- BCE e Eurostat ----------------
URL_BCE = "https://data-api.ecb.europa.eu/service/data/{chave}?startPeriod={ini}&format=csvdata"


def _bce(chave, ini=None, vazio_ok=False):
    ini = ini or f"{date.today().year - ANOS_HISTORICO}-01-01"
    texto = _get(URL_BCE.format(chave=chave, ini=ini)).text
    linhas = list(csv.DictReader(io.StringIO(texto)))
    if not linhas and not vazio_ok:  # vazio_ok: complemento do banco, nada mais novo que a cópia é normal
        raise ValueError(f"BCE {chave}: vazio")
    return linhas


def _bce_serie(chave, mensal=False, ini=None, vazio_ok=False):
    linhas = _bce(chave, ini, vazio_ok)
    idx = [pd.Timestamp(l["TIME_PERIOD"] + ("-01" if mensal else "")) for l in linhas]
    return pd.Series([float(l["OBS_VALUE"]) for l in linhas], index=idx, dtype=float).sort_index()


# ---------------- Banco de dados da 4UM (cópia em data/banco_4um/offshore.json) ----------------
# bloco -> chave no JSON -> código em internacional.series (mesmas séries das APIs públicas)
SERIES_BANCO = {
    "bce": {"estr": "ECB_ESTR:EMU",                 # EST/B.EU000A2X2A25.WT
            "aaa_10a": "ECB_CURVA_10A:EMU",         # YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y
            "refinanciamento": "ECB_MRO:EMU"},      # FM/B.U2.EUR.4F.KR.MRR_FR.LEV (só as datas de mudança, como a API)
    "eurostat": {"desemprego": "ESTAT_DESEMPREGO:EMU"},  # une_rt_m, geo=EA21, SA, TOTAL, T, PC_ACT
    # ESTAT_HICP_AA:EMU não entra: em dez/2026 trazia, em 93 meses, valores de outras composições da Zona do Euro
    # (EA19, EA21) em vez da série "EA" usada aqui; o HICP fica só na API do Eurostat
}
# OCDE: juro de 3 meses (IR3TIB) e de 10 anos (IRLT) por país, mensal (<consulta>:<ISO3>)
OCDE_BANCO = {"longo_prazo": "OECD_JURO_10A", "curto_prazo": "OECD_JURO_3M"}
INICIO_BANCO = "1999-01-01"


def exportar_banco():
    """Grava a cópia do banco da 4UM em data/banco_4um/offshore.json (só localmente, com a VPN)."""
    from pipeline.banco_4um import consultar, salvar, serie_json
    codigos = {cod: (bloco, k) for bloco, itens in SERIES_BANCO.items() for k, cod in itens.items()}
    for alvo, consulta in OCDE_BANCO.items():
        codigos.update({f"{consulta}:{pais}": ("ocde", alvo, pais) for pais in PAISES_OCDE})
    lista = ", ".join(f"'{c}'" for c in codigos)
    # uma linha por série e data (a carga mais recente, se houver mais de uma)
    t = consultar(f"""
        select serie_codigo, data, valor from (
            select serie_codigo, data, valor,
                   row_number() over (partition by serie_codigo, data order by data_carga desc, publicacao_id desc) as n
            from internacional.vw_observacoes
            where serie_codigo in ({lista}) and data >= '{INICIO_BANCO}' and valor is not null) x
        where n = 1""", "4UM_MERCADO")
    t["data"] = pd.to_datetime(t["data"])
    dados = {"bce": {}, "eurostat": {}, "ocde": {alvo: {} for alvo in OCDE_BANCO}}
    for cod, g in t.groupby("serie_codigo"):
        destino = codigos.get(cod)
        if destino is None:
            continue
        s = serie_json(g.set_index("data")["valor"].astype(float))
        if destino[0] == "ocde":
            dados["ocde"][destino[1]][destino[2]] = s
        else:
            dados[destino[0]][destino[1]] = s
    arq = salvar("offshore", dados)
    achadas = len(dados["bce"]) + len(dados["eurostat"]) + sum(len(v) for v in dados["ocde"].values())
    return f"{achadas} de {len(codigos)} séries (BCE, Eurostat, OCDE), {len(t)} observações em {arq.name} ({arq.stat().st_size // 1024} KB)"


def _dados_banco():
    """Conteúdo da cópia do banco (data/banco_4um/offshore.json) ou {} sem a cópia."""
    from pipeline.banco_4um import copia
    return (copia("offshore") or {}).get("dados") or {}


def _do_banco(*caminho):
    """Série da cópia do banco (ex.: ('bce', 'estr') ou ('ocde', 'longo_prazo', 'DEU')) ou None sem a cópia."""
    from pipeline.banco_4um import serie_de_json
    d = _dados_banco()
    for k in caminho:
        d = d.get(k) or {}
    return serie_de_json(d)


def _com_banco(caminho, baixar, ini):
    """Banco nas datas que ele cobre; baixar(desde: pd.Timestamp) traz da fonte pública só o que é posterior à cópia
    (consulta curta) ou tudo, sem a cópia. Se a fonte pública cair, fica só a cópia."""
    from pipeline.banco_4um import completar
    ini = pd.Timestamp(ini)
    banco = _do_banco(*caminho)
    if banco is not None:
        banco = banco[banco.index >= ini]
        banco = banco if not banco.empty else None
    # cópia que começa bem depois do início pedido: a consulta pública traz também o histórico anterior
    falta_inicio = banco is not None and banco.index[0] > ini + pd.Timedelta(days=400)
    desde = ini if banco is None or falta_inicio else banco.index[-1] + pd.Timedelta(days=1)
    try:
        publica = baixar(desde)
    except Exception as e:
        if banco is None:
            raise
        print(f"   {'/'.join(caminho)}: fonte pública fora ({sem_segredos(repr(e))[:120]}); fica a cópia do banco 4UM")
        publica = None
    s = completar(banco, publica)
    if s is None or s.empty:
        raise ValueError(f"{'/'.join(caminho)}: vazio")
    return s[s.index >= ini]


def _degraus(s):
    """Só as datas em que a taxa mudou, mais o último dia (gráfico em degraus)."""
    return pd.concat([s[s.ne(s.shift())], s.iloc[[-1]]]).pipe(lambda x: x[~x.index.duplicated()])


PRAZOS_BCE = {"SR_3M": 0.25, "SR_6M": 0.5, "SR_1Y": 1, "SR_2Y": 2, "SR_3Y": 3, "SR_5Y": 5, "SR_7Y": 7, "SR_10Y": 10,
              "SR_15Y": 15, "SR_20Y": 20, "SR_30Y": 30}


def bce():
    """€STR, refinanciamento (MRO) e AAA de 10 anos: banco da 4UM + API do BCE para o que vier depois da cópia.
    Taxa de depósito e curva AAA completa (diária, 11 prazos): só a API do BCE (fora do banco)."""
    deposito = _degraus(_bce_serie("FM/B.U2.EUR.4F.KR.DFR.LEV", ini="1999-01-01"))
    linhas = _bce("YC/B.U2.EUR.4F.G_N_A.SV_C_YM." + "+".join(PRAZOS_BCE), ini=(date.today() - timedelta(days=400)).isoformat())
    tabela = pd.DataFrame([{"data": pd.Timestamp(l["TIME_PERIOD"]), "prazo": l["KEY"].split(".")[-1], "taxa": float(l["OBS_VALUE"])}
                           for l in linhas]).pivot_table(index="data", columns="prazo", values="taxa")
    ini10 = f"{date.today().year - ANOS_HISTORICO}-01-01"
    novos = lambda chave: lambda d: _bce_serie(chave, ini=d.strftime("%Y-%m-%d"), vazio_ok=True)  # noqa: E731
    curva10 = _com_banco(("bce", "aaa_10a"), novos("YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y"), ini10)
    mro = _degraus(_com_banco(("bce", "refinanciamento"), novos("FM/B.U2.EUR.4F.KR.MRR_FR.LEV"), "1999-01-01"))
    estr = _com_banco(("bce", "estr"), novos("EST/B.EU000A2X2A25.WT"), ini10)
    return {
        "estr": _serie(estr), "deposito": _serie(deposito), "refinanciamento": _serie(mro),
        "curva": _curvas_por_data(tabela, PRAZOS_BCE), "aaa_10a": _serie(curva10),
    }


URL_EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{tabela}?{filtro}&sinceTimePeriod={ini}"


def _eurostat(tabela, filtro, ini):
    d = _get(URL_EUROSTAT.format(tabela=tabela, filtro=filtro, ini=ini)).json()
    tempo = d["dimension"]["time"]["category"]["index"]  # período -> posição
    valores = {int(k): v for k, v in d["value"].items()}
    pontos = {}
    for periodo, pos in tempo.items():
        if pos in valores:
            if "Q" in periodo:
                ano, tri = periodo.split("-Q")
                quando = pd.Timestamp(int(ano), 3 * int(tri) - 2, 1)
            else:
                quando = pd.Timestamp(periodo + "-01")
            pontos[quando] = valores[pos]
    return pd.Series(pontos).sort_index()


# Zona do Euro com 21 países desde a entrada da Bulgária (2026); "EA" é a composição de cada época
ZONA_EURO = "EA21"


def eurostat():
    """Desemprego: banco da 4UM + API do Eurostat para os meses depois da cópia. O resto só na API (fora do banco)."""
    # HICP pela classificação ECOICOP ver.2 (a série antiga, prc_hicp_manr, parou em dez/2025)
    novos = lambda tabela, filtro: lambda d: _eurostat(tabela, filtro, d.strftime("%Y-%m"))  # noqa: E731
    return {
        "hicp_12m": _serie(_eurostat("prc_hicp_minr", "geo=EA&unit=RCH_A&coicop18=TOTAL", "2000-01")),
        "hicp_nucleo_12m": _serie(_eurostat("prc_hicp_minr", "geo=EA&unit=RCH_A&coicop18=TOT_X_NRG_FOOD", "2000-01")),
        "hicp_servicos_12m": _serie(_eurostat("prc_hicp_minr", "geo=EA&unit=RCH_A&coicop18=SERV", "2000-01")),
        "desemprego": _serie(_com_banco(("eurostat", "desemprego"),
                                        novos("une_rt_m", f"geo={ZONA_EURO}&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT"), "2000-01-01")),
        "pib_tri": _serie(_eurostat("namq_10_gdp", f"geo={ZONA_EURO}&unit=CLV_PCH_PRE&s_adj=SCA&na_item=B1GQ", "2000-Q1")),
        "pib_12m": _serie(_eurostat("namq_10_gdp", f"geo={ZONA_EURO}&unit=CLV_PCH_SM&s_adj=SCA&na_item=B1GQ", "2000-Q1")),
        # produção industrial (indústria sem construção) e varejo (volume de vendas)
        "producao_12m": _serie(_eurostat("sts_inpr_m", f"geo={ZONA_EURO}&unit=PCH_SM&s_adj=CA&nace_r2=B-D&indic_bt=PRD", "2000-01")),
        "producao_mensal": _serie(_eurostat("sts_inpr_m", f"geo={ZONA_EURO}&unit=PCH_PRE&s_adj=SCA&nace_r2=B-D&indic_bt=PRD", "2000-01")),
        "varejo_12m": _serie(_eurostat("sts_trtu_m", f"geo={ZONA_EURO}&unit=PCH_SM&s_adj=CA&nace_r2=G47&indic_bt=VOL_SLS", "2000-01")),
        "varejo_mensal": _serie(_eurostat("sts_trtu_m", f"geo={ZONA_EURO}&unit=PCH_PRE&s_adj=SCA&nace_r2=G47&indic_bt=VOL_SLS", "2000-01")),
    }


# ---------------- Notícias e agenda do exterior ----------------
FEEDS = {"Federal Reserve": "https://www.federalreserve.gov/feeds/press_all.xml", "BCE": "https://www.ecb.europa.eu/rss/press.html"}
# notícias de mercado do exterior: RSS públicos, só manchete e link
FEEDS_MERCADO = {
    "WSJ": "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain",
    "Financial Times": "https://www.ft.com/markets?format=rss",
    "CNBC": "https://www.cnbc.com/id/100003114/device/rss/rss.html",
    "MarketWatch": "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    "The Guardian": "https://www.theguardian.com/business/rss",
    "BBC": "https://feeds.bbci.co.uk/news/business/rss.xml",
}
NAVEGADOR = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36"}
MESES_EN = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September",
                                         "October", "November", "December"], 1)}
MESES_EN.update({m[:3]: i for m, i in list(MESES_EN.items())})


def noticias():
    from pipeline.noticias import ler_feed
    itens, falhas = [], []
    for tipo, feeds in (("oficial", FEEDS), ("mercado", FEEDS_MERCADO)):
        for fonte, url in feeds.items():
            try:
                itens += ler_feed(fonte, url, tipo)
            except Exception as e:
                falhas.append(f"{fonte}: {e!r}"[:200])
    limites = {"oficial": (date.today() - timedelta(days=60)).isoformat(), "mercado": (date.today() - timedelta(days=7)).isoformat()}
    itens = sorted({i["link"]: i for i in itens if i["data"][:10] >= limites[i["tipo"]]}.values(), key=lambda i: i["data"], reverse=True)[:500]
    return itens, falhas


def fomc():
    """Reuniões do FOMC na página oficial do Fed; a decisão sai no segundo dia, às 15h de Washington."""
    import html as _html
    import re
    texto = _get("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", headers=NAVEGADOR).text
    texto = re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " | ", texto)))
    eventos = []
    blocos = re.split(r"(\d{4}) FOMC Meetings", texto)
    for ano, bloco in zip(blocos[1::2], blocos[2::2]):
        for mes, d1, d2, sep in re.findall(r"\| ([A-Z][a-z]{2,8}(?:/[A-Z][a-z]{2,8})?) [| ]*?(\d{1,2})-(\d{1,2})(\*?) \|", bloco):
            # "Apr/May 30-1": o segundo dia cai no segundo mês
            meses = mes.split("/")
            if any(x not in MESES_EN for x in meses):
                continue
            quando = date(int(ano), MESES_EN[meses[-1]], int(d2))
            eventos.append({"data": quando.isoformat(), "evento": "FOMC — decisão de juros", "categoria": "fed", "fonte": "Federal Reserve",
                            "detalhe": "Reunião de 2 dias; comunicado às 15h de Washington" + (" e projeções econômicas" if sep else "")})
    if len(eventos) < 4:
        raise ValueError("calendário do FOMC não reconhecido")
    return eventos


def reunioes_bce():
    import html as _html
    import re
    texto = _get("https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html", headers=NAVEGADOR).text
    pares = re.findall(r"<dt>\s*(\d{2}/\d{2}/\d{4})\s*</dt>\s*<dd>(.*?)</dd>", texto, re.S)
    eventos = [{"data": datetime.strptime(d, "%d/%m/%Y").date().isoformat(), "evento": "BCE — decisão de juros", "categoria": "bce",
                "fonte": "BCE", "detalhe": "Segundo dia da reunião de política monetária, seguido de entrevista coletiva"}
               for d, texto_dd in pares if "monetary policy meeting" in texto_dd and "Day 2" in texto_dd and "non-monetary" not in texto_dd]
    if not eventos:
        raise ValueError("calendário do BCE não reconhecido")
    return eventos


# ---------------- Agenda de divulgações (EUA pelo FRED, Zona do Euro pelo Eurostat) ----------------
from zoneinfo import ZoneInfo  # noqa: E402

FUSO_SP = ZoneInfo("America/Sao_Paulo")
# FRED: nome da release -> (nome no site, horário de divulgação em Washington)
RELEASES_EUA = {
    "Consumer Price Index": ("CPI — inflação ao consumidor", "08:30"),
    "Employment Situation": ("Payroll e desemprego (Employment Situation)", "08:30"),
    "Gross Domestic Product": ("PIB", "08:30"),
    "Personal Income and Outlays": ("PCE — renda e gastos pessoais (inflação do Fed)", "08:30"),
    "Advance Monthly Sales for Retail and Food Services": ("Vendas no varejo", "08:30"),
    "G.17 Industrial Production and Capacity Utilization": ("Produção industrial", "09:15"),
    "Surveys of Consumers": ("Confiança do consumidor (Michigan)", "10:00"),
    "Producer Price Index": ("PPI — preços ao produtor", "08:30"),
    "Job Openings and Labor Turnover Survey": ("JOLTS — vagas abertas", "10:00"),
}
# Eurostat (euro indicators): título -> nome no site; divulgação às 11h de Luxemburgo
RELEASES_EURO = {
    "Flash estimate inflation euro area": "Inflação (HICP) — prévia",
    "Inflation (HICP)": "Inflação (HICP) — final",
    "Preliminary flash estimate GDP": "PIB — prévia preliminar",
    "Flash estimate GDP and employment": "PIB e emprego — prévia",
    "GDP main aggregates and employment": "PIB — resultado completo",
    "Unemployment": "Desemprego",
    "Industrial production": "Produção industrial",
    "Retail trade": "Vendas no varejo",
    "Economic Sentiment Indicator": "Sentimento econômico (empresas e consumidores)",
    "General government deficit and debt": "Déficit e dívida do governo",
}


def _hora_brasilia(dia, hora, fuso):
    """Data e hora locais (fuso da fonte) convertidas para Brasília (o horário de verão de cada lado muda a diferença)."""
    h, m = map(int, hora.split(":"))
    local = datetime(dia.year, dia.month, dia.day, h, m, tzinfo=ZoneInfo(fuso))
    return local.astimezone(FUSO_SP)


def agenda_eua():
    from pipeline.agenda import inicio_calendario
    chave = os.environ.get("FRED_API_KEY")
    if not chave:
        raise RuntimeError("FRED_API_KEY não configurada")
    hoje = date.today()
    try:
        r = _get("https://api.stlouisfed.org/fred/releases/dates", params={
            "api_key": chave, "file_type": "json", "realtime_start": inicio_calendario(hoje).isoformat(),
            "realtime_end": (hoje + timedelta(days=120)).isoformat(), "include_release_dates_with_no_data": "true",
            "order_by": "release_date", "sort_order": "asc", "limit": 1000}).json()
    except requests.RequestException as e:  # a mensagem do requests traz a chave no endereço
        status = getattr(getattr(e, "response", None), "status_code", None)
        raise RuntimeError("FRED (agenda): falha na consulta" + (f" (HTTP {status})" if status else "")) from None
    eventos = []
    for x in r.get("release_dates", []):
        info = RELEASES_EUA.get(x.get("release_name", "").strip())
        if not info:
            continue
        nome, hora = info
        quando = _hora_brasilia(date.fromisoformat(x["date"]), hora, "America/New_York")
        eventos.append({"data": quando.date().isoformat(), "evento": f"EUA — {nome}", "categoria": "eua", "fonte": "FRED (BLS, BEA, Census, Fed)",
                        "detalhe": f"{quando:%Hh%M} de Brasília ({hora.replace(':', 'h')} em Washington)"})
    if not eventos:
        raise RuntimeError("FRED (agenda): nenhuma divulgação encontrada")
    return eventos


MESES_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]


def _periodo_pt(texto):
    """'October 2026' -> 'out/2026'; 'Q3/2026' -> '3º tri/2026'; o resto fica como veio."""
    import re
    t = texto.strip()
    m = re.fullmatch(r"Q([1-4])/(\d{4})", t)
    if m:
        return f"{m.group(1)}º tri/{m.group(2)}"
    m = re.fullmatch(r"([A-Za-z]+)\.? (\d{4})", t)
    if m and m.group(1)[:3] in MESES_EN:
        return f"{MESES_PT[MESES_EN[m.group(1)[:3]] - 1]}/{m.group(2)}"
    return t


def agenda_euro():
    from pipeline.agenda import inicio_calendario
    hoje = date.today()
    params = {"start": f"{inicio_calendario(hoje).isoformat()}T00:00:00Z", "end": f"{(hoje + timedelta(days=120)).isoformat()}T00:00:00Z", "theme": "", "category": "",
              "keywords": "", "isEuroindicator": "true", "authorInclude": "", "authorExclude": ""}
    cab = {**NAVEGADOR, "Accept": "application/json", "X-Requested-With": "XMLHttpRequest",
           "Referer": "https://ec.europa.eu/eurostat/news/release-calendar"}
    lista = _get("https://ec.europa.eu/eurostat/o/calendars/eventsJson", headers=cab, params=params).json()
    eventos = []
    for x in lista:
        titulo = x.get("title", "")
        nome = next((n for k, n in RELEASES_EURO.items() if titulo.startswith(k)), None)
        if not nome:
            continue
        # o calendário marca "11:00Z", mas a divulgação é às 11h de Luxemburgo (horário oficial dos euro indicators)
        dia, hora = x["start"][:10], x["start"][11:16] or "11:00"
        quando = _hora_brasilia(date.fromisoformat(dia), hora, "Europe/Luxembourg")
        eventos.append({"data": quando.date().isoformat(), "evento": f"Zona do Euro — {nome}", "categoria": "europa", "fonte": "Eurostat",
                        "detalhe": f"{quando:%Hh%M} de Brasília · referência {_periodo_pt(x.get('period', ''))}".strip(" ·")})
    if not eventos:
        raise RuntimeError("Eurostat (agenda): nenhuma divulgação encontrada")
    return eventos


def gerar_noticias_agenda():
    from pipeline.agenda import inicio_calendario, juntar_historico
    hoje = date.today().isoformat()
    itens, falhas = noticias()
    eventos = []
    for nome, funcao in (("Federal Reserve (FOMC)", fomc), ("BCE (reuniões)", reunioes_bce), ("agenda EUA (FRED)", agenda_eua),
                         ("agenda Zona do Euro (Eurostat)", agenda_euro)):
        try:
            eventos += funcao()
        except Exception as e:
            falhas.append(f"{nome}: {e!r}"[:200])
    inicio = inicio_calendario(date.today())
    eventos = juntar_historico(DIR_DADOS_SITE / "agenda_offshore.json", eventos, inicio)
    agora = datetime.now(FUSO_BR).isoformat(timespec="minutes")
    da_agenda = ("FOMC", "reuniões", "agenda")
    falhas = [sem_segredos(f) for f in falhas]
    (DIR_DADOS_SITE / "noticias_offshore.json").write_text(json.dumps({"gerado_em": agora, "itens": itens, "falhas": [f for f in falhas if not any(k in f for k in da_agenda)]},
                                                                     ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DIR_DADOS_SITE / "agenda_offshore.json").write_text(json.dumps({"gerado_em": date.today().isoformat(), "inicio": inicio.isoformat(), "eventos": eventos,
                                                                     "falhas": [f for f in falhas if any(k in f for k in da_agenda)]},
                                                                    ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ offshore notícias: {len(itens)}; agenda: {len(eventos)} eventos; falhas: {falhas or 'nenhuma'}")
    return falhas


# ---------------- Juros por país (Mundo → Juros: Mundo, Zona do Euro e China) ----------------
# BIS: juro básico dos bancos centrais (diário; só as datas de mudança e o último dia); OCDE: juro de 3 meses e de
# 10 anos por país (mensal); BCE: juro de 10 anos dos países da Zona do Euro (critério de convergência, mensal)
URL_BIS_CBPOL = "https://stats.bis.org/api/v1/data/WS_CBPOL/D.{paises}/all?startPeriod={ini}&format=csv"
BANCOS_CENTRAIS = {"US": "EUA (Fed)", "XM": "Zona do Euro (BCE)", "CN": "China (PBoC)", "JP": "Japão (BoJ)", "GB": "Reino Unido (BoE)",
                   "CA": "Canadá", "AU": "Austrália", "CH": "Suíça", "BR": "Brasil (Copom)", "MX": "México", "CL": "Chile",
                   "CO": "Colômbia", "PE": "Peru", "ZA": "África do Sul", "TR": "Turquia", "IN": "Índia", "ID": "Indonésia",
                   "KR": "Coreia do Sul"}
URL_OCDE_KEI_JUROS = ("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_KEI@DF_KEI,4.0/{paises}.M.IRLT+IR3TIB.......?"
                      "startPeriod={ini}")
PAISES_OCDE = {"USA": "EUA", "DEU": "Alemanha", "FRA": "França", "ITA": "Itália", "ESP": "Espanha", "JPN": "Japão", "GBR": "Reino Unido", "CHN": "China", "BRA": "Brasil", "MEX": "México",
               "CHL": "Chile", "COL": "Colômbia", "ZAF": "África do Sul", "IND": "Índia", "IDN": "Indonésia", "KOR": "Coreia do Sul"}
URL_BCE_IRS = "IRS/M.{paises}.L.L40.CI.0000.EUR.N.Z"
PAISES_EURO = {"DE": "Alemanha", "FR": "França", "IT": "Itália", "ES": "Espanha", "PT": "Portugal", "GR": "Grécia", "NL": "Holanda"}
INICIO_JUROS = "2005-01-01"


def juros_mundo():
    import io
    saida = {"bancos_centrais": {}, "longo_prazo": {}, "curto_prazo": {}, "euro_10a": {}}
    falhas = []
    try:
        t = pd.read_csv(io.StringIO(_get(URL_BIS_CBPOL.format(paises="+".join(BANCOS_CENTRAIS), ini=INICIO_JUROS)).text))
        for pais, nome in BANCOS_CENTRAIS.items():
            s = t[t["REF_AREA"] == pais].set_index(pd.to_datetime(t.loc[t["REF_AREA"] == pais, "TIME_PERIOD"]))["OBS_VALUE"].dropna().sort_index()
            if s.empty:
                continue
            mudou = s.ne(s.shift())
            s = pd.concat([s[mudou], s.iloc[[-1]]]).pipe(lambda x: x[~x.index.duplicated()])  # degraus + último dia
            saida["bancos_centrais"][pais] = {"nome": nome, **_serie(s, 3)}
    except Exception as e:  # noqa: BLE001
        falhas.append(f"BIS: {e!r}"[:200])
    # OCDE: banco da 4UM nas datas que ele cobre; a API (uma consulta só, todos os países) completa os meses mais novos
    from pipeline.banco_4um import completar
    publicas = {"longo_prazo": {}, "curto_prazo": {}}
    try:
        h = {"User-Agent": requests.utils.default_user_agent(), "Accept": "application/vnd.sdmx.data+csv; charset=utf-8"}
        t = pd.read_csv(io.StringIO(_get(URL_OCDE_KEI_JUROS.format(paises="+".join(PAISES_OCDE), ini=INICIO_JUROS[:7]), headers=h).text))
        for (pais, medida), g in t.groupby(["REF_AREA", "MEASURE"]):
            if pais not in PAISES_OCDE:
                continue
            s = pd.Series(g["OBS_VALUE"].values, index=pd.to_datetime(g["TIME_PERIOD"] + "-01")).dropna().sort_index()
            publicas["longo_prazo" if medida == "IRLT" else "curto_prazo"][pais] = s
    except Exception as e:  # noqa: BLE001
        if not any(_dados_banco().get("ocde", {}).values()):  # sem a cópia do banco: falha de verdade
            falhas.append(f"OCDE: {e!r}"[:200])
        else:
            print(f"   OCDE fora ({sem_segredos(repr(e))[:120]}); fica a cópia do banco 4UM")
    for alvo in publicas:
        for pais in sorted(PAISES_OCDE):  # ordem alfabética, como vem da OCDE
            banco = _do_banco("ocde", alvo, pais)
            s = completar(banco[banco.index >= INICIO_JUROS] if banco is not None else None, publicas[alvo].get(pais))
            if s is not None and not s.empty:
                saida[alvo][pais] = {"nome": PAISES_OCDE[pais], **_serie(s.sort_index(), 2)}
    try:
        linhas = _bce(URL_BCE_IRS.format(paises="+".join(PAISES_EURO)), INICIO_JUROS[:7])
        for pais, nome in PAISES_EURO.items():
            pts = {pd.Timestamp(l["TIME_PERIOD"] + "-01"): float(l["OBS_VALUE"]) for l in linhas
                   if l["KEY"].split(".")[2] == pais and l["OBS_VALUE"] not in ("", "NaN")}
            if pts:
                saida["euro_10a"][pais] = {"nome": nome, **_serie(pd.Series(pts), 3)}
    except Exception as e:  # noqa: BLE001
        falhas.append(f"BCE (juro de 10 anos por país): {e!r}"[:200])
    if not saida["bancos_centrais"] and not saida["longo_prazo"]:
        raise RuntimeError("; ".join(falhas) or "juros por país: nenhuma fonte respondeu")
    saida["falhas"] = falhas
    return saida


FONTES = {"treasuries": ("Tesouro dos EUA", treasuries), "fed": ("Fed de Nova York", fed), "bls": ("BLS (EUA)", bls),
          "fred": ("FRED (Fed de St. Louis)", fred), "bce": ("BCE", bce), "eurostat": ("Eurostat", eurostat),
          "juros_mundo": ("BIS, OCDE e BCE — juros por país", juros_mundo)}


def gerar():
    anterior = json.loads(ARQ.read_text(encoding="utf-8")) if ARQ.exists() else {}
    saida, falhas = {}, []
    for chave, (nome, funcao) in FONTES.items():
        try:
            saida[chave] = funcao()
        except Exception as e:
            falhas.append(f"{nome}: {e!r}"[:300])
            if chave in anterior:
                saida[chave] = anterior[chave]  # fica a versão anterior
    try:
        falhas += gerar_noticias_agenda()
    except Exception as e:
        falhas.append(f"notícias e agenda: {e!r}"[:300])
    falhas = [sem_segredos(f) for f in falhas]
    ARQ.write_text(json.dumps({"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), **saida, "falhas": falhas},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ offshore: {', '.join(saida)}; falhas: {falhas or 'nenhuma'} ({ARQ.stat().st_size // 1024} KB)")
    if all(nome not in saida for nome in FONTES):
        raise RuntimeError("nenhuma fonte do exterior respondeu")
    return ARQ


if __name__ == "__main__":
    gerar()
    d = json.loads(ARQ.read_text(encoding="utf-8"))
    ult = lambda s: (s["datas"][-1], s["valores"][-1]) if s and s["datas"] else None
    if "treasuries" in d:
        print("UST hoje", d["treasuries"]["nominal"]["hoje"]["data"], [(p["prazo"], p["taxa"]) for p in d["treasuries"]["nominal"]["hoje"]["pontos"]][:6])
        print("TIPS hoje", d["treasuries"]["real"]["hoje"])
    if "fed" in d:
        print("EFFR", ult(d["fed"]["effr"]), "SOFR", ult(d["fed"]["sofr"]), "meta", ult(d["fed"]["meta_min"]), ult(d["fed"]["meta_max"]))
    if "bls" in d:
        print("CPI 12m", ult(d["bls"]["cpi_12m"]), "núcleo", ult(d["bls"]["cpi_nucleo_12m"]), "desemprego", ult(d["bls"]["desemprego"]),
              "payroll", ult(d["bls"]["payroll_var"]), "pontos", len(d["bls"]["cpi_12m"]["datas"]))
    if "bce" in d:
        print("€STR", ult(d["bce"]["estr"]), "depósito", ult(d["bce"]["deposito"]), "AAA 10a", ult(d["bce"]["aaa_10a"]))
        print("curva BCE hoje", d["bce"]["curva"].get("hoje"))
    if "eurostat" in d:
        e = d["eurostat"]
        print("HICP", ult(e["hicp_12m"]), "núcleo", ult(e["hicp_nucleo_12m"]), "serviços", ult(e["hicp_servicos_12m"]), len(e["hicp_12m"]["datas"]))
        print("desemprego", ult(e["desemprego"]), len(e["desemprego"]["datas"]), "PIB tri", ult(e["pib_tri"]), "PIB 12m", ult(e["pib_12m"]), len(e["pib_tri"]["datas"]))
