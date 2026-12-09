"""
Produtos › Monitoramento: histórico completo (desde o início disponível na CVM) dos fundos da lista config/monitoramento.csv.

A lista é mantida pela página de Monitoramento (pipeline/servidor_local.py). Para cada fundo da lista:
- Fundos em geral: informe diário desde 2000 (cota, patrimônio, captação líquida e cotistas por mês, rentabilidade desde
  o início), composição da carteira por tipo desde 2005, perfil mensal (VaR, estresse, cotistas) desde 2019, rentabilidade
  anual da lâmina desde 2014 e todos os documentos eventuais desde 2005.
- FII (desde 2016), FIDC (desde 2013), FIP (desde 2010) e Fiagro (desde 2025): séries completas dos informes da CVM e
  todos os documentos eventuais.

A CVM só publica o histórico em arquivos com todos os fundos juntos: cada arquivo antigo é lido uma vez, as linhas dos
fundos monitorados ficam em data/pipeline/monitoramento (Parquet) e o arquivo baixado é apagado. Quando um fundo novo
entra na lista, só os arquivos que ainda não o cobrem são lidos de novo.

Saída: site/dados/monitoramento/h/{cnpj}.json.gz e site/dados/monitoramento/lista.json
Uso: py -m pipeline.monitoramento
"""

import csv
import io
import gzip
import json
import re
import zipfile
from datetime import date, datetime

import numpy as np
import pandas as pd
import requests

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO, RAIZ
from pipeline.fundos import DIR_SLIM, FUSO_BR, _gravar_gz, _limpo

DADOS = "https://dados.cvm.gov.br/dados"
ARQ_LISTA = RAIZ / "config" / "monitoramento.csv"
DIR_HIST = DIR_INTERMEDIARIO / "monitoramento"
DIR_RAW = RAW_DIR / "cvm_hist"
DIR_SAIDA = DIR_DADOS_SITE / "monitoramento"
HOJE = date.today()


def ler_lista():
    if not ARQ_LISTA.exists():
        return []
    with ARQ_LISTA.open(encoding="utf-8-sig", newline="") as f:
        return [r for r in csv.DictReader(f, delimiter=";") if r.get("cnpj", "").strip().isdigit()]


# ---------------- leitura de um arquivo da CVM, só com as linhas dos fundos monitorados ----------------
def _codificacao(abrir):
    with abrir() as f:
        inicio = f.read(2_000_000)
    try:
        inicio.decode("utf-8")
        return "utf-8"
    except UnicodeDecodeError as e:
        return "utf-8" if e.start >= len(inicio) - 4 else "latin1"   # caractere cortado no fim do trecho lido


def _filtrar(abrir, cnpjs):
    """Lê o CSV em partes (os arquivos antigos têm centenas de MB) e fica só com as linhas dos cnpjs."""
    enc, partes = _codificacao(abrir), []
    with abrir() as f:
        leitor = pd.read_csv(io.TextIOWrapper(f, encoding=enc, errors="replace"), sep=";", dtype=str, chunksize=300_000,
                             on_bad_lines="skip", low_memory=False, quoting=3)  # sem aspas: texto com aspas abertas no CDA da CVM quebrava a leitura
        for bloco in leitor:
            cols = [c for c in bloco.columns if "CNPJ" in c.upper()]
            if not cols:
                return pd.DataFrame()
            m = pd.Series(False, index=bloco.index)
            for c in cols:
                m |= bloco[c].fillna("").str.replace(r"\D", "", regex=True).str.zfill(14).isin(cnpjs)
            if m.any():
                b = bloco[m].copy()
                b["cnpj"] = b[cols[0]].fillna("").str.replace(r"\D", "", regex=True).str.zfill(14)
                partes.append(b)
    return pd.concat(partes, ignore_index=True) if partes else pd.DataFrame()


def _arquivo(url, cnpjs, recente):
    """{membro: DataFrame} com as linhas dos cnpjs. Cache por arquivo em Parquet; refaz se faltar algum CNPJ
    (fundo novo na lista) ou se o arquivo for recente (a CVM republica). Arquivos antigos baixados são apagados."""
    nome = url.rsplit("/", 1)[1]
    DIR_HIST.mkdir(parents=True, exist_ok=True)
    meta_arq = DIR_HIST / f"{nome}.json"
    meta = json.loads(meta_arq.read_text(encoding="utf-8")) if meta_arq.exists() else None
    fresco = meta and (not recente or meta.get("lido_em") == HOJE.isoformat())
    if fresco and set(cnpjs) <= set(meta["cnpjs"]):
        return {m: pd.read_parquet(DIR_HIST / f"{nome}__{i}.parquet") for i, m in enumerate(meta["membros"])}
    raw = DIR_RAW / nome
    if not raw.exists():
        r = requests.get(url, timeout=1800)
        if r.status_code == 404:
            return {}
        r.raise_for_status()
        DIR_RAW.mkdir(parents=True, exist_ok=True)
        raw.write_bytes(r.content)
    partes = {}
    if nome.endswith(".zip"):
        with zipfile.ZipFile(raw) as z:
            for m in z.namelist():
                partes[m] = _filtrar(lambda m=m: z.open(m), cnpjs)
    else:
        partes[nome] = _filtrar(lambda: raw.open("rb"), cnpjs)
    for i, (m, df) in enumerate(partes.items()):
        df.to_parquet(DIR_HIST / f"{nome}__{i}.parquet", index=False)
    meta_arq.write_text(json.dumps({"cnpjs": sorted(cnpjs), "membros": list(partes), "lido_em": HOJE.isoformat()}), encoding="utf-8")
    if not recente:
        raw.unlink()   # o histórico já está no Parquet; o arquivo inteiro (todos os fundos) não precisa ficar
    print(f"  lido {nome}: {sum(len(d) for d in partes.values())} linhas", flush=True)
    return partes


def _juntar(urls, cnpjs, filtro_membro=None):
    out = []
    for url, recente in urls:
        for m, df in _arquivo(url, cnpjs, recente).items():
            if len(df) and (filtro_membro is None or re.search(filtro_membro, m)):
                out.append(df.assign(_membro=m))
    return pd.concat(out, ignore_index=True) if out else pd.DataFrame()


def _col(df, *padroes):
    for p in padroes:
        for c in df.columns:
            if re.fullmatch(p, c, flags=re.I):
                return c
    return None


def _num(s):
    return pd.to_numeric(s, errors="coerce")


def _meses_ate_hoje(inicio):
    a, m, out = int(inicio[:4]), int(inicio[4:]), []
    while (a, m) <= (HOJE.year, HOJE.month):
        out.append(f"{a}{m:02d}")
        a, m = (a, m + 1) if m < 12 else (a + 1, 1)
    return out


def _recente_mes(am):
    return (HOJE.year * 12 + HOJE.month) - (int(am[:4]) * 12 + int(am[4:])) <= 12


def _recente_ano(a):
    return a >= HOJE.year - 1


def _lista(xs):
    return [None if (x is None or (isinstance(x, float) and not np.isfinite(x))) else _limpo(float(x)) for x in xs]


# ---------------- fundos em geral ----------------
def _diario(cnpjs):
    urls = [(f"{DADOS}/FI/DOC/INF_DIARIO/DADOS/HIST/inf_diario_fi_{a}.zip", False) for a in range(2000, 2021)]
    urls += [(f"{DADOS}/FI/DOC/INF_DIARIO/DADOS/inf_diario_fi_{am}.zip", _recente_mes(am)) for am in _meses_ate_hoje("202101")]
    df = _juntar(urls, cnpjs)
    if df.empty:
        return {}
    d = pd.DataFrame({"cnpj": df["cnpj"], "data": pd.to_datetime(df[_col(df, "DT_COMPTC")], errors="coerce"),
                      "cota": _num(df[_col(df, "VL_QUOTA")]), "pl": _num(df[_col(df, "VL_PATRIM_LIQ")]),
                      "capt": _num(df[_col(df, "CAPTC_DIA")]), "resg": _num(df[_col(df, "RESG_DIA")]),
                      "cotst": _num(df[_col(df, "NR_COTST")]) if _col(df, "NR_COTST") else np.nan,
                      "sem_sub": df[_col(df, "ID_SUBCLASSE")].isna() if _col(df, "ID_SUBCLASSE") else True})
    d = d.dropna(subset=["data"]).sort_values(["cnpj", "data", "sem_sub", "pl"], ascending=[True, True, False, False]).drop_duplicates(["cnpj", "data"])
    d = d[d["cota"] > 0]
    d["mes"] = d["data"].dt.strftime("%Y-%m")
    out = {}
    for c, g in d.groupby("cnpj"):
        m = g.groupby("mes").agg(cota=("cota", "last"), pl=("pl", "last"), cotst=("cotst", "last"), capt=("capt", "sum"), resg=("resg", "sum"))
        ini, fim = g.iloc[0], g.iloc[-1]
        anos = (fim["data"] - ini["data"]).days / 365.25
        ret = fim["cota"] / ini["cota"] - 1
        pico = g["cota"].cummax()
        out[c] = {"meses": list(m.index), "c": _lista(m["cota"]), "p": _lista(m["pl"]), "n": _lista(m["cotst"]), "l": _lista(m["capt"] - m["resg"].fillna(0)),
                  "a": _lista(m["capt"]), "r": _lista(m["resg"]),
                  "inicio": str(ini["data"].date()), "fim": str(fim["data"].date()), "ret_total": _limpo(ret),
                  "ret_anual": _limpo((1 + ret) ** (1 / anos) - 1) if anos >= 1 else None, "queda": _limpo((g["cota"] / pico - 1).min())}
    return out


def _carteira_hist(cnpjs):
    urls = [(f"{DADOS}/FI/DOC/CDA/DADOS/HIST/cda_fi_{a}.zip", False) for a in range(2005, 2023)]
    urls += [(f"{DADOS}/FI/DOC/CDA/DADOS/cda_fi_{am}.zip", _recente_mes(am)) for am in _meses_ate_hoje("202301")]
    df = _juntar(urls, cnpjs, filtro_membro=r"(BLC_\d|CONFID)")
    if df.empty:
        return {}
    df = df[~df["_membro"].str.contains("fie", case=False)]
    t = pd.DataFrame({"cnpj": df["cnpj"], "mes": df[_col(df, "DT_COMPTC")].str[:7], "tipo": df[_col(df, "TP_APLIC")],
                      "v": _num(df[_col(df, "VL_MERC_POS_FINAL")])})
    out = {}
    for c, g in t.groupby("cnpj"):
        p = g.pivot_table(index="mes", columns="tipo", values="v", aggfunc="sum").sort_index()
        principais = p.sum().sort_values(ascending=False).index[:8]
        outros = p.drop(columns=principais).sum(axis=1) if len(p.columns) > 8 else None
        tipos = {k: _lista(p[k]) for k in principais}
        if outros is not None:
            tipos["Outros"] = _lista(outros)
        out[c] = {"meses": list(p.index), "tipos": tipos}
    # ativos de cada mês (últimos 36 meses), para o seletor de período da aba Carteira: os 40 maiores por valor
    nomes = [c for c in ("DS_ATIVO", "CD_ATIVO", "NM_FUNDO_CLASSE_SUBCLASSE_COTA", "NM_FUNDO_COTA", "TP_TITPUB", "EMISSOR", "DS_SWAP") if c in df.columns]
    nome = df[nomes].replace("", np.nan).bfill(axis=1).iloc[:, 0] if nomes else pd.Series(np.nan, index=df.index)
    sigilo = df[_col(df, "DT_CONFID_APLIC")].notna() if _col(df, "DT_CONFID_APLIC") else pd.Series(False, index=df.index)
    # CNPJ do fundo investido (cotas de fundos): CNPJ_FUNDO_CLASSE_COTA desde a Resolução 175, CNPJ_FUNDO_COTA antes
    cols_cota = [c for c in ("CNPJ_FUNDO_CLASSE_COTA", "CNPJ_FUNDO_COTA") if c in df.columns]
    cota = (df[cols_cota].replace("", np.nan).bfill(axis=1).iloc[:, 0].fillna("").astype(str).str.replace(r"\D", "", regex=True)
            if cols_cota else pd.Series("", index=df.index))
    a = pd.DataFrame({"cnpj": df["cnpj"], "mes": t["mes"], "tipo": t["tipo"], "nome": nome.where(~sigilo, "🔒 ativo sob sigilo"),
                      "venc": df["DT_VENC"] if "DT_VENC" in df.columns else None, "v": t["v"],
                      "cota": cota.where((cota.str.strip("0") != "") & ~sigilo, "").str.zfill(14).where(cota.str.strip("0") != "", "")})
    a = a[a["mes"] >= sorted(a["mes"].dropna().unique())[-36:][0]] if len(a) else a
    for (c, m), g in a.groupby(["cnpj", "mes"]):
        g = g.groupby(["tipo", "nome", "venc", "cota"], dropna=False, as_index=False)["v"].sum().sort_values("v", ascending=False)
        tot = float(g["v"].clip(lower=0).sum())
        out.setdefault(c, {"meses": [], "tipos": {}}).setdefault("ativos_mes", {})[m] = {
            "total": _limpo(tot), "n": int(len(g)),
            # [tipo, nome, vencimento, valor, CNPJ do fundo investido (só em cotas de fundos)]
            "ativos": [[_limpo(r.tipo), _limpo(r.nome) if isinstance(r.nome, str) else None, r.venc if isinstance(r.venc, str) else None, _limpo(float(r.v)),
                        *([r.cota] if isinstance(r.cota, str) and r.cota else [])]
                       for r in g.head(40).itertuples()]}
    return out


def _perfil_hist(cnpjs):
    urls = [(f"{DADOS}/FI/DOC/PERFIL_MENSAL/DADOS/perfil_mensal_fi_{am}.csv", _recente_mes(am)) for am in _meses_ate_hoje("201901")]
    df = _juntar(urls, cnpjs)
    if df.empty:
        return {}
    cot = [c for c in df.columns if re.match(r"NR_COTST_", c)]
    t = pd.DataFrame({"cnpj": df["cnpj"], "mes": df[_col(df, "DT_COMPTC")].str[:7],
                      "var": _num(df[_col(df, "PR_VAR_CARTEIRA")]) if _col(df, "PR_VAR_CARTEIRA") else np.nan,
                      "estresse": _num(df[_col(df, "PR_VARIACAO_DIARIA_COTA")]) if _col(df, "PR_VARIACAO_DIARIA_COTA") else np.nan,
                      "cotistas": df[cot].apply(_num).sum(axis=1) if cot else np.nan})
    t = t.sort_values("mes").drop_duplicates(["cnpj", "mes"], keep="last")
    return {c: {"meses": list(g["mes"]), "var": _lista(g["var"]), "estresse": _lista(g["estresse"]), "cotistas": _lista(g["cotistas"])} for c, g in t.groupby("cnpj")}


def _lamina_anos(cnpjs):
    """Rentabilidade anual da lâmina: a de dezembro de cada ano e a mais recente (cada lâmina traz até 10 anos)."""
    urls = []
    for a in range(2014, HOJE.year):
        pasta = "HIST/" if a <= 2018 else ""
        urls.append((f"{DADOS}/FI/DOC/LAMINA/DADOS/{pasta}lamina_fi_{a}12.zip", False))
    urls += [(f"{DADOS}/FI/DOC/LAMINA/DADOS/lamina_fi_{am}.zip", True) for am in _meses_ate_hoje(f"{HOJE.year}01")[-3:-1]]
    df = _juntar(urls, cnpjs, filtro_membro=r"rentab_ano")
    if df.empty:
        return {}
    t = pd.DataFrame({"cnpj": df["cnpj"], "ano": _num(df[_col(df, "ANO_RENTAB")]), "r": _num(df[_col(df, "PR_RENTAB_ANO")]),
                      "b": _num(df[_col(df, "PR_VARIACAO_INDICE_REFER_ANO")]), "ref": df[_col(df, "DT_COMPTC")]})
    t = t.dropna(subset=["ano"]).sort_values("ref").drop_duplicates(["cnpj", "ano"], keep="last").sort_values("ano", ascending=False)
    return {c: [[int(x.ano), _limpo(x.r), _limpo(x.b)] for x in g.itertuples()] for c, g in t.groupby("cnpj")}


def _documentos(cnpjs):
    urls = [(f"{DADOS}/FI/DOC/EVENTUAL/DADOS/eventual_fi_{a}.csv", _recente_ano(a)) for a in range(2005, HOJE.year + 1)]
    df = _juntar(urls, cnpjs)
    if df.empty:
        return {}
    t = pd.DataFrame({"cnpj": df["cnpj"], "r": df[_col(df, "DT_RECEB")], "c": df[_col(df, "DT_COMPTC")], "t": df[_col(df, "TP_DOC")],
                      "l": df[_col(df, "LINK_ARQ")] if _col(df, "LINK_ARQ") else None}).drop_duplicates().sort_values("r", ascending=False)
    return {c: [[_limpo(x.r), _limpo(x.c), _limpo(x.t), _limpo(x.l)] for x in g.itertuples()] for c, g in t.groupby("cnpj")}


# ---------------- estruturados ----------------
def _serie_mensal(df, data_col, campos):
    t = df.assign(_m=df[data_col].str[:7]).sort_values(data_col)
    if _col(t, "Versao", "VERSAO"):
        t = t.assign(_v=_num(t[_col(t, "Versao", "VERSAO")])).sort_values(["_m", "_v"])
    t = t.drop_duplicates("_m", keep="last")
    return {"meses": list(t["_m"]), **{k: _lista(_num(t[c])) if c else [] for k, c in campos.items()}}


def _fii(cnpjs):
    urls = [(f"{DADOS}/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_{a}.zip", _recente_ano(a)) for a in range(2016, HOJE.year + 1)]
    df = _juntar(urls, cnpjs, filtro_membro=r"complemento")
    return {c: _serie_mensal(g, _col(g, "Data_Referencia"), {"pl": _col(g, "Patrimonio_Liquido"), "vp": _col(g, "Valor_Patrimonial_Cotas"),
                                                            "cotistas": _col(g, "Total_Numero_Cotistas"), "rent": _col(g, "Percentual_Rentabilidade_Efetiva_Mes"),
                                                            "dy": _col(g, "Percentual_Dividend_Yield_Mes")})
            for c, g in df.groupby("cnpj")} if not df.empty else {}


def _fiagro(cnpjs):
    urls = [(f"{DADOS}/FIAGRO/DOC/INF_MENSAL/DADOS/inf_mensal_fiagro_{am}.zip", _recente_mes(am)) for am in _meses_ate_hoje("202505")]
    df = _juntar(urls, cnpjs, filtro_membro=r"^(?!.*subclasse)")
    out = {}
    for c, g in (df.groupby("cnpj") if not df.empty else []):
        s = _serie_mensal(g, "Data_Referencia", {"pl": "Patrimonio_Liquido", "vp": "Valor_Patrimonial_Cotas", "cotistas": "Numero_Cotistas",
                                                 "rent": "Rentabilidade_Efetiva_Mes", "dy": "Dividend_Yield_Mes"})
        s["rent"] = [None if x is None else x / 100 for x in s["rent"]]   # o Fiagro informa em %
        s["dy"] = [None if x is None else x / 100 for x in s["dy"]]
        out[c] = s
    return out


def _fidc(cnpjs):
    urls = [(f"{DADOS}/FIDC/DOC/INF_MENSAL/DADOS/HIST/inf_mensal_fidc_{a}.zip", False) for a in range(2013, 2025)]
    urls += [(f"{DADOS}/FIDC/DOC/INF_MENSAL/DADOS/inf_mensal_fidc_{am}.zip", _recente_mes(am)) for am in _meses_ate_hoje("202501")]
    df = _juntar(urls, cnpjs, filtro_membro=r"tab_(I|IV|X_2|X_3)_\d{6}")
    if df.empty:
        return {}
    df["tab"] = df["_membro"].str.extract(r"tab_(I|IV|X_2|X_3)_\d{6}")[0]
    df["mes"] = df[_col(df, "DT_COMPTC")].str[:7]
    out = {}
    for c, g in df.groupby("cnpj"):
        I = g[g["tab"] == "I"].drop_duplicates("mes", keep="last").set_index("mes")
        IV = g[g["tab"] == "IV"].drop_duplicates("mes", keep="last").set_index("mes")
        meses = sorted(set(I.index) | set(IV.index))
        dc = (_num(I.get("TAB_I2A_VL_DIRCRED_RISCO")).fillna(0) + _num(I.get("TAB_I2B_VL_DIRCRED_SEM_RISCO")).fillna(0)) if len(I) else pd.Series(dtype=float)
        venc = (_num(I.get("TAB_I2A2_VL_CRED_VENC_INAD")).fillna(0) + _num(I.get("TAB_I2B2_VL_CRED_VENC_INAD")).fillna(0)) if len(I) else pd.Series(dtype=float)
        X2 = g[g["tab"] == "X_2"]
        sub = {}
        if len(X2) and _col(X2, "TAB_X_CLASSE_SERIE"):
            X2 = X2.assign(v=_num(X2["TAB_X_QT_COTA"]) * _num(X2["TAB_X_VL_COTA"]),
                           sen=X2["TAB_X_CLASSE_SERIE"].fillna("").str.upper().str.normalize("NFD").str.contains("SE.?NIOR"))
            for m, h in X2.groupby("mes"):
                tot = h["v"].sum()
                sub[m] = float(h.loc[~h["sen"], "v"].sum() / tot) if tot else None
        X3 = g[g["tab"] == "X_3"]
        rsen = {}
        if len(X3) and _col(X3, "TAB_X_CLASSE_SERIE"):
            X3 = X3[X3["TAB_X_CLASSE_SERIE"].fillna("").str.upper().str.normalize("NFD").str.contains("SE.?NIOR")]
            r_ = _num(X3["TAB_X_VL_RENTAB_MES"]) / 100   # séries já resgatadas informam 0: mediana das que renderam no mês
            rsen = r_[r_.fillna(0).ne(0)].groupby(X3["mes"]).median().to_dict()
        out[c] = {"meses": meses, "pl": _lista([_num(pd.Series([IV["TAB_IV_A_VL_PL"].get(m)])).iloc[0] if len(IV) else None for m in meses]),
                  "dc": _lista([dc.get(m) for m in meses]), "inad": _lista([venc.get(m) / dc[m] if dc.get(m) else None for m in meses]),
                  "sub": _lista([sub.get(m) for m in meses]), "rent_sen": _lista([rsen.get(m) for m in meses])}
    return out


def _fip(cnpjs):
    urls = [(f"{DADOS}/FIP/DOC/INF_TRIMESTRAL/DADOS/inf_trimestral_fip_{a}.csv", False) for a in range(2010, 2024)]
    urls += [(f"{DADOS}/FIP/DOC/INF_QUADRIMESTRAL/DADOS/inf_quadrimestral_fip_{a}.csv", _recente_ano(a)) for a in range(2024, HOJE.year + 1)]
    df = _juntar(urls, cnpjs)
    out = {}
    for c, g in (df.groupby("cnpj") if not df.empty else []):
        g = g.sort_values(_col(g, "DT_COMPTC")).drop_duplicates(_col(g, "DT_COMPTC"), keep="last")
        out[c] = {"datas": list(g[_col(g, "DT_COMPTC")]), "pl": _lista(_num(g[_col(g, "VL_PATRIM_LIQ")])),
                  "comprom": _lista(_num(g[_col(g, "VL_CAP_COMPROM")])) if _col(g, "VL_CAP_COMPROM") else [],
                  "integr": _lista(_num(g[_col(g, "VL_CAP_INTEGR")])) if _col(g, "VL_CAP_INTEGR") else [],
                  "cotistas": _lista(_num(g[_col(g, "NR_TOTAL_COTST_SUBSCR")])) if _col(g, "NR_TOTAL_COTST_SUBSCR") else []}
    return out


# ---------------- montagem ----------------
def _tipos():
    """{cnpj: "geral" | "fii" | "fidc" | "fip" | "fiagro"} pelos índices já gerados pelos passos fundos e estruturados."""
    import gzip
    out = {}
    for arq, grupo in ((DIR_DADOS_SITE / "fundos" / "indice.json.gz", "geral"), (DIR_DADOS_SITE / "estruturados" / "indice.json.gz", "est")):
        if arq.exists():
            d = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8"))
            col = d["meta"]["colunas"]
            for f in d["fundos"]:
                out[f[col.index("cnpj")]] = "geral" if grupo == "geral" else f[col.index("tipo")]
    return out


def gerar():
    from pipeline import fundosnet   # documentos do Fundos.NET dos estruturados: rápido, vem antes do histórico
    try:
        fundosnet.gerar()
    except Exception as e:
        print(f"  Fundos.NET: {e!r}"[:400], flush=True)
    from pipeline import etf_desempenho   # ETFs da lista: rentabilidade e tracking error contra o índice
    try:
        etf_desempenho.gerar()
    except Exception as e:
        print(f"  ETFs (desempenho): {e!r}"[:400], flush=True)
    lista = ler_lista()
    DIR_SAIDA.mkdir(parents=True, exist_ok=True)
    (DIR_SAIDA / "lista.json").write_text(json.dumps({"lista": lista}, ensure_ascii=False), encoding="utf-8")
    cnpjs = {x["cnpj"] for x in lista}
    for arq in (DIR_SAIDA / "h").glob("*.json.gz"):
        if arq.name[:14] not in cnpjs:
            arq.unlink()
    if not cnpjs:
        return {"n": 0}
    tipos = _tipos()
    por_tipo = {t: {c for c in cnpjs if tipos.get(c) == t} for t in ("geral", "fii", "fidc", "fip", "fiagro")}
    avisos, partes = {}, {}
    tarefas = [("serie", "geral", _diario), ("carteira_hist", "geral", _carteira_hist), ("perfil_hist", "geral", _perfil_hist),
               ("lamina_anos", "geral", _lamina_anos), ("serie", "fii", _fii), ("serie", "fidc", _fidc), ("serie_q", "fip", _fip),
               ("serie", "fiagro", _fiagro)]
    for chave, tipo, f in tarefas:
        if not por_tipo[tipo]:
            continue
        print(f"=== {chave} ({tipo}): {len(por_tipo[tipo])} fundo(s)", flush=True)
        try:
            for c, v in f(por_tipo[tipo]).items():
                partes.setdefault(c, {})[chave] = v
        except Exception as e:   # uma parte que falhar não derruba as outras
            avisos[f"{chave}_{tipo}"] = repr(e)[:300]
    try:
        for c, v in _documentos(cnpjs).items():
            partes.setdefault(c, {})["documentos"] = v
    except Exception as e:
        avisos["documentos"] = repr(e)[:300]
    gerado = datetime.now(FUSO_BR).isoformat(timespec="minutes")
    for c in cnpjs:
        # parte que falhou nesta rodada (ex.: CVM fora do ar) mantém o que já estava gravado, em vez de apagar o histórico
        arq = DIR_SAIDA / "h" / f"{c}.json.gz"
        antigo = {}
        if arq.exists():
            try:
                antigo = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8"))
            except Exception:
                antigo = {}
        novo = {k: v for k, v in antigo.items() if k not in ("gerado_em", "tipo")}
        novo.update(partes.get(c, {}))
        _gravar_gz(arq, {"gerado_em": gerado, "tipo": tipos.get(c), **novo})
    meta = {"gerado_em": gerado, "n": len(cnpjs), "avisos": avisos}
    (DIR_SAIDA / "status.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    if avisos:
        raise RuntimeError(f"histórico gerado, mas com partes faltando: {avisos}")
    return meta


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
