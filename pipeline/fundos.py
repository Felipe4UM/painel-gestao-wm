"""
Produtos → Fundos em geral: pesquisa ampla de todas as classes de fundos FIF registradas na CVM
(dados abertos, https://dados.cvm.gov.br, pasta FI/). Os fundos estruturados (FII, FIDC, FIP, Fiagro,
via Fundos.NET) ficam para uma etapa própria.

Conjuntos usados (todos da CVM, sem chave de acesso):
- Cadastro (FI/CAD/DADOS/registro_fundo_classe.zip): fundo, classe e subclasses.
- Informe diário (FI/DOC/INF_DIARIO, um ZIP por mês): cota, patrimônio, captação, resgate e cotistas.
  Daqui saem rentabilidade (mês, ano, 12, 24 e 36 meses), volatilidade, maior queda e as séries mensais.
- Perfil mensal (FI/DOC/PERFIL_MENSAL): cotistas por tipo, VaR, estresse, fatores de risco, crédito privado.
- Composição da carteira (FI/DOC/CDA): total por tipo de aplicação, maiores ativos abertos, fundos em que
  investe e fundos que investem nele (liga master e feeders). Ativos sob sigilo entram só no total por tipo.
- Lâmina (FI/DOC/LAMINA): taxas, despesas, classe de risco, rentabilidade mês a mês e ano a ano x benchmark.
- Extrato (FI/DOC/EXTRATO): regras do fundo (prazos, taxas, limites por ativo). Anual e anterior à RCVM 175.
- Documentos eventuais (FI/DOC/EVENTUAL): regulamento, demonstrações, assembleias, fatos relevantes (com link).
- Entrega de documentos (FI/DOC/ENTREGA): o que foi entregue, quando, e reapresentações.
O balancete (FI/DOC/BALANCETE) fica de fora: os saldos vêm por código do plano COFI, sem nome de conta.

Cada arquivo baixado fica em data/raw/cvm_fundos; meses antigos não são rebaixados. Todo dia: cadastro, informe
diário do mês corrente e anterior e documentos eventuais do ano; uma vez por semana: extrato e os 12 meses anteriores.
Mudanças de cadastro (gestor, administrador, situação etc.) ficam registradas de um dia para o outro (_mudancas_cadastro).

Saída (compactada em gzip; o site descompacta no navegador):
- site/dados/fundos/indice.json.gz     lista de todas as classes (busca e filtros)
- site/dados/fundos/f/{000-999}.json.gz detalhe de cada classe, agrupado pelos 3 primeiros dígitos do CNPJ

Uso: py -m pipeline.fundos
"""

import gzip
import io
import json
import math
import time
import zipfile
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd
import requests

from pipeline import banco

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO

BASE = "https://dados.cvm.gov.br/dados/FI"
RAIZ_PROJETO = __import__('pathlib').Path(__file__).resolve().parents[1]
DIR_CACHE = RAW_DIR / "cvm_fundos"
DIR_SLIM = DIR_INTERMEDIARIO / "fundos"
DIR_SAIDA = DIR_DADOS_SITE / "fundos"
FUSO_BR = timezone(timedelta(hours=-3))
MESES_HISTORICO = 37             # 36 meses completos + o mês corrente
TIPOS_CLASSE = {"Classes de Cotas de Fundos FIF", "Classes de Cotas de Fundos FIF (FAPI)"}
SITUACOES = {"Em Funcionamento Normal": "N", "Fase Pré-Operacional": "P", "Em Liquidação": "L"}
CLASSES_CVM = {"Renda Fixa", "Multimercado", "Ações"}   # sem Cambial, FMP-FGTS e Previdência (classe ANBIMA) — decisão do usuário
MAX_DOCUMENTOS, MAX_ATIVOS, MAX_COTISTAS_FUNDOS = 25, 12, 15
HORAS_SEMANAIS = 24 * 7 - 4   # extrato (30+ MB): uma vez por semana basta


# ---------------- download com cache ----------------
def _baixar(url, max_horas):
    """Arquivo da CVM em cache; rebaixa só se o guardado tiver mais de max_horas (None = nunca rebaixa)."""
    arq = DIR_CACHE / url.rsplit("/", 1)[1]
    if arq.exists() and (max_horas is None or time.time() - arq.stat().st_mtime < max_horas * 3600):
        return arq
    DIR_CACHE.mkdir(parents=True, exist_ok=True)
    if "dados.cvm.gov.br" in url and banco.arquivo_cvm(arq):   # banco da 4UM primeiro; sem ele (ou sem o período), CVM
        return arq
    r = requests.get(url, timeout=600)
    if r.status_code == 404:
        if arq.exists():
            return arq
        raise FileNotFoundError(url)
    r.raise_for_status()
    DIR_CACHE.mkdir(parents=True, exist_ok=True)
    arq.write_bytes(r.content)
    return arq


def _meses(n, ate=None):
    """Os n meses até `ate` (inclusive), do mais recente para o mais antigo, como AAAAMM."""
    d = ate or date.today()
    a, m = d.year, d.month
    out = []
    for _ in range(n):
        out.append(f"{a}{m:02d}")
        a, m = (a, m - 1) if m > 1 else (a - 1, 12)
    return out


def _horas_mes(anomes):
    """Mês corrente e anterior: rebaixa todo dia; últimos 12 meses: toda semana (reapresentações); antes: nunca."""
    idade = (date.today().year * 12 + date.today().month) - (int(anomes[:4]) * 12 + int(anomes[4:]))
    return 20 if idade <= 1 else 24 * 7 if idade <= 12 else None


def _mensal_mais_recente(pasta, nome, ext="zip", tentativas=8):
    """Arquivo mensal mais recente que a CVM já publicou (perfil, lâmina e CDA saem com semanas de atraso)."""
    for am in _meses(tentativas):
        try:
            return am, _baixar(f"{BASE}/DOC/{pasta}/DADOS/{nome}_{am}.{ext}", _horas_mes(am))
        except FileNotFoundError:
            continue
    raise FileNotFoundError(f"{pasta}: nenhum arquivo nos últimos {tentativas} meses")


# ---------------- leitura ----------------
def _csv(dados, usecols=None):
    try:
        texto = dados.decode("utf-8")
    except UnicodeDecodeError:
        texto = dados.decode("latin1")
    return pd.read_csv(io.StringIO(texto), sep=";", dtype=str, usecols=usecols, engine="python" if usecols is None else "c",
                       on_bad_lines="skip" if usecols is None else "error")


def _ler(arq, so=None):
    """{nome: DataFrame} de um CSV ou de cada CSV de um ZIP (so = nomes que contêm esse texto)."""
    if arq.suffix == ".zip":
        z = zipfile.ZipFile(arq)
        return {n: _csv(z.read(n)) for n in z.namelist() if so is None or so in n}
    return {arq.name: _csv(arq.read_bytes())}


def _digitos(s):
    return s.fillna("").str.replace(r"\D", "", regex=True).str.zfill(14)


def _numero(s):
    return pd.to_numeric(s, errors="coerce")


def _limpo(v):
    """Valor pronto para JSON: sem NaN, números curtos, textos sem espaços nas pontas."""
    if v is None or v is pd.NA or v is pd.NaT:
        return None
    if isinstance(v, (np.floating, float)):
        v = float(v)   # np.float32 não é float do Python: o NaN dele passava direto e quebrava o JSON no navegador
        if not math.isfinite(v):
            return None
        return round(v, 6) if abs(v) < 1000 else round(v, 2)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def _registro_sem_vazios(linha, fora=()):
    """Campos preenchidos de uma linha (zeros e vazios saem), para guardar 'todos os dados' sem inchar o arquivo."""
    out = {}
    for k, v in linha.items():
        if k in fora or v is None or (isinstance(v, float) and math.isnan(v)):
            continue
        v = str(v).strip()
        if v and v not in ("0", "0.0", "0.00", "0,00"):
            out[k] = v
    return out


# ---------------- cadastro ----------------
def _cadastro():
    partes = _ler(_baixar(f"{BASE}/CAD/DADOS/registro_fundo_classe.zip", 20))
    fundo = next(v for k, v in partes.items() if "registro_fundo" in k)
    classe = next(v for k, v in partes.items() if "registro_classe" in k)
    sub = next(v for k, v in partes.items() if "registro_subclasse" in k)
    # previdência fica fora da pesquisa (decisão do usuário), exceto os fundos de config/fundos_previdencia.txt (acompanhados no Monitoramento)
    arq_prev = RAIZ_PROJETO / "config" / "fundos_previdencia.txt"
    prev_ok = {l.strip()[:14] for l in arq_prev.read_text(encoding="utf-8").splitlines() if l.strip()[:14].isdigit()} if arq_prev.exists() else set()
    classe["cnpj"] = _digitos(classe["CNPJ_Classe"])
    classe = classe[classe["Tipo_Classe"].isin(TIPOS_CLASSE) & classe["Situacao"].isin(SITUACOES) & classe["Classificacao"].isin(CLASSES_CVM)
                    & (~classe["Classificacao_Anbima"].fillna("").str.contains("FGTS|^Previd", regex=True) | classe["cnpj"].isin(prev_ok))].copy()
    fundo = fundo.rename(columns={c: f"F_{c}" for c in fundo.columns})
    classe = classe.merge(fundo, left_on="ID_Registro_Fundo", right_on="F_ID_Registro_Fundo", how="left")
    classe = classe.drop_duplicates("cnpj", keep="first")
    subs = {}
    for idc, g in sub.groupby("ID_Registro_Classe"):
        subs[idc] = [{k: _limpo(r.get(k)) for k in ("ID_Subclasse", "Denominacao_Social", "Situacao", "Publico_Alvo", "Exclusivo",
                                                  "Previdenciario", "Forma_Condominio", "Data_Inicio")} for r in g.to_dict("records")]
    return classe, subs


# ---------------- informe diário ----------------
COLS_DIARIO = {"cnpj": "CNPJ", "sub": "ID_SUBCLASSE", "data": "DT_COMPTC", "cota": "VL_QUOTA", "pl": "VL_PATRIM_LIQ",
               "capt": "CAPTC_DIA", "resg": "RESG_DIA", "cotst": "NR_COTST"}


def _diario_mes(anomes, cnpjs):
    """Informe diário de um mês guardado em Parquet enxuto: sem os fundos estruturados (FIDC, FII, FIP, Fiagro) e com
    os números em float32, menos a cota (precisa das casas decimais para a rentabilidade diária)."""
    arq = _baixar(f"{BASE}/DOC/INF_DIARIO/DADOS/inf_diario_fi_{anomes}.zip", _horas_mes(anomes))
    slim = DIR_SLIM / f"diario_fif_{anomes}.parquet"
    antigo = DIR_SLIM / f"diario_{anomes}.parquet"   # versão anterior, com todos os fundos
    if antigo.exists():
        antigo.unlink()
    if slim.exists() and slim.stat().st_mtime >= arq.stat().st_mtime:
        df = pd.read_parquet(slim)
    else:
        z = zipfile.ZipFile(arq)
        df = pd.concat([_csv(z.read(n)) for n in z.namelist()], ignore_index=True)
        tipo = next((c for c in df.columns if c.startswith("TP_FUNDO")), None)
        if tipo:
            df = df[~df[tipo].fillna("").str.contains("FIDC|FII|FIP|FIAGRO|FIIM", regex=True)]
        ren = {}
        for c in df.columns:
            for k, v in COLS_DIARIO.items():
                if v in c and k not in ren.values():
                    ren[c] = k
        df = df.rename(columns=ren)
        if "sub" not in df.columns:
            df["sub"] = None
        df["cnpj"] = _digitos(df["cnpj"])
        for c in ("cota", "pl", "capt", "resg", "cotst"):
            df[c] = _numero(df[c])
        df["data"] = pd.to_datetime(df["data"], errors="coerce")
        # classe com subclasses: fica a linha da classe; se só houver subclasses, a de maior patrimônio
        df["_sem_sub"] = df["sub"].isna() | (df["sub"].fillna("").str.strip() == "")
        df = (df.sort_values(["cnpj", "data", "_sem_sub", "pl"], ascending=[True, True, False, False])
                .drop_duplicates(["cnpj", "data"])[["cnpj", "data", "cota", "pl", "capt", "resg", "cotst"]])
        df = df.astype({"pl": "float32", "capt": "float32", "resg": "float32", "cotst": "float32"})
        DIR_SLIM.mkdir(parents=True, exist_ok=True)
        df.to_parquet(slim, index=False)
    return df[df["cnpj"].isin(cnpjs)]


def _desempenho(cnpjs):
    """Indicadores de cada classe e séries mensais (cota, patrimônio, cotistas, captação líquida)."""
    meses = sorted(_meses(MESES_HISTORICO))
    partes = []
    for am in meses:
        try:
            partes.append(_diario_mes(am, cnpjs))
        except FileNotFoundError:
            print(f"  informe diário {am}: ainda não publicado", flush=True)
    df = pd.concat(partes, ignore_index=True).dropna(subset=["data"]).sort_values(["cnpj", "data"])
    df = df[df["cota"] > 0]
    ultima = df["data"].max()

    def cota_em(ref):
        x = df[df["data"] <= ref].groupby("cnpj").last()
        return x["cota"], x["data"]

    ult = df.groupby("cnpj").last()
    ind = pd.DataFrame(index=ult.index)
    ind["data"], ind["cota"], ind["pl"], ind["cotst"] = ult["data"], ult["cota"], ult["pl"], ult["cotst"]
    primeira = df.groupby("cnpj")["data"].first()
    refs = {"mes": ultima.replace(day=1) - timedelta(days=1), "ano": pd.Timestamp(ultima.year - 1, 12, 31),
            "m12": ultima - pd.DateOffset(years=1), "m24": ultima - pd.DateOffset(years=2), "m36": ultima - pd.DateOffset(years=3)}
    for k, ref in refs.items():
        base, _ = cota_em(ref)
        r = ind["cota"] / base.reindex(ind.index) - 1
        ind[k] = r.where(primeira.reindex(ind.index) <= ref)     # só com histórico desde a data de referência
    # volatilidade anualizada (12 meses) e maior queda (36 meses)
    df["ret"] = df.groupby("cnpj")["cota"].pct_change()
    janela = df[df["data"] > refs["m12"]]
    vol = janela.groupby("cnpj")["ret"].agg(["std", "count"])
    ind["vol12"] = (vol["std"] * math.sqrt(252)).where(vol["count"] >= 120)
    df["pico"] = df.groupby("cnpj")["cota"].cummax()
    ind["queda"] = (df["cota"] / df["pico"] - 1).groupby(df["cnpj"]).min()
    capt12 = janela.groupby("cnpj")[["capt", "resg"]].sum()
    ind["capt12"] = capt12["capt"] - capt12["resg"]
    ind.loc[ind["data"] < ultima - timedelta(days=10), ["mes", "ano"]] = np.nan   # informe parado: sem mês/ano

    # séries mensais (último dia de cada mês) alinhadas à lista de meses
    df["mes"] = df["data"].dt.strftime("%Y-%m")
    mensal = df.groupby(["cnpj", "mes"]).agg(cota=("cota", "last"), pl=("pl", "last"), cotst=("cotst", "last"),
                                              capt=("capt", "sum"), resg=("resg", "sum"))
    rot = [f"{m[:4]}-{m[4:]}" for m in meses]
    series = {}
    for cnpj, g in mensal.groupby(level=0):
        g = g.droplevel(0).reindex(rot)
        series[cnpj] = {
            "c": [None if pd.isna(v) else round(float(v), 8) for v in g["cota"]],
            "p": [None if pd.isna(v) else round(float(v)) for v in g["pl"]],
            "n": [None if pd.isna(v) else int(v) for v in g["cotst"]],
            "l": [None if pd.isna(a) else round(float(a - (b if pd.notna(b) else 0))) for a, b in zip(g["capt"], g["resg"])],
            "a": [None if pd.isna(v) else round(float(v)) for v in g["capt"]],   # captações do mês
            "r": [None if pd.isna(v) else round(float(v)) for v in g["resg"]],   # resgates do mês
        }
    return ind, series, rot, ultima


# ---------------- documentos mensais ----------------
def _perfil(cnpjs):
    am, arq = _mensal_mais_recente("PERFIL_MENSAL", "perfil_mensal_fi", "csv")
    df = next(iter(_ler(arq).values()))
    col = next(c for c in df.columns if "CNPJ" in c)
    df["cnpj"] = _digitos(df[col])
    df = df[df["cnpj"].isin(cnpjs)].drop_duplicates("cnpj", keep="last")
    return am, {r["cnpj"]: _registro_sem_vazios(r, fora=("cnpj", col, "TP_FUNDO_CLASSE", "DENOM_SOCIAL", "VERSAO"))
                for r in df.to_dict("records")}


def _lamina(cnpjs):
    am, arq = _mensal_mais_recente("LAMINA", "lamina_fi")
    partes = _ler(arq)
    out = {}

    def tabela(trecho):
        n = next((k for k in partes if trecho in k), None)
        if n is None:
            return None
        df = partes[n]
        df["cnpj"] = _digitos(df[next(c for c in df.columns if "CNPJ" in c)])
        return df[df["cnpj"].isin(cnpjs)]

    base = tabela(f"lamina_fi_{am}")
    fora = ("cnpj", "TP_FUNDO_CLASSE", "CNPJ_FUNDO_CLASSE", "DENOM_SOCIAL", "ID_SUBCLASSE")
    if base is not None:
        for r in base.drop_duplicates("cnpj", keep="last").to_dict("records"):
            out[r["cnpj"]] = {"dados": _registro_sem_vazios(r, fora=fora)}
    for trecho, chave, campos in (("rentab_ano", "anos", ("ANO_RENTAB", "PR_RENTAB_ANO", "PR_VARIACAO_INDICE_REFER_ANO", "PR_PERFM_INDICE_REFER_ANO")),
                                  ("rentab_mes", "meses", ("MES_RENTAB", "PR_RENTAB_MES", "PR_VARIACAO_INDICE_REFER_MES", "PR_PERFM_INDICE_REFER_MES")),
                                  ("carteira", "carteira", ("TP_ATIVO", "PR_PL_ATIVO"))):
        t = tabela(trecho)
        if t is None:
            continue
        for cnpj, g in t.groupby("cnpj"):
            out.setdefault(cnpj, {})[chave] = [[_limpo(x) for x in linha] for linha in g[list(campos)].itertuples(index=False)]
    return am, out


DESCRICAO_ATIVO = ("NM_FUNDO_CLASSE_SUBCLASSE_COTA", "DS_ATIVO", "CD_ATIVO", "EMISSOR", "TP_TITPUB", "DS_SWAP", "TP_ATIVO")


def _carteira_completa():
    """CDA mais recente que já está completa: a CVM publica o arquivo do mês aos poucos (no começo só com os poucos fundos
    que já entregaram). Se o mais recente tiver menos da metade do tamanho do mês anterior, usa o anterior."""
    am, arq = _mensal_mais_recente("CDA", "cda_fi")
    for k, am2 in enumerate(_meses(8)):
        if am2 < am:
            try:
                arq2 = _baixar(f"{BASE}/DOC/CDA/DADOS/cda_fi_{am2}.zip", _horas_mes(am2))
            except FileNotFoundError:
                continue
            if arq.stat().st_size < 0.5 * arq2.stat().st_size:
                return am2, arq2
            break
    return am, arq


def _ler_cda(arq, so=None):
    """(abertas, sob sigilo) de um arquivo CDA mensal; so = conjunto de CNPJs para filtrar (None = todos)."""
    partes = _ler(arq)
    abertas, confid = [], []
    for nome, df in partes.items():
        if "_PL_" in nome or "cda_fie" in nome:
            continue
        df["cnpj"] = _digitos(df["CNPJ_FUNDO_CLASSE"])
        if so is not None:
            df = df[df["cnpj"].isin(so)].copy()
        df["valor"] = _numero(df["VL_MERC_POS_FINAL"])
        if "CONFID" in nome:
            confid.append(df[["cnpj", "TP_APLIC", "valor", "DT_CONFID_APLIC"]])
            continue
        desc = pd.Series([None] * len(df), index=df.index, dtype=object)
        for c in DESCRICAO_ATIVO:
            if c in df.columns:
                desc = desc.fillna(df[c].where(df[c].fillna("").str.strip() != ""))
        df["desc"] = desc
        df["venc"] = df["DT_VENC"] if "DT_VENC" in df.columns else None
        df["cota_de"] = _digitos(df["CNPJ_FUNDO_CLASSE_COTA"]) if "CNPJ_FUNDO_CLASSE_COTA" in df.columns else None
        abertas.append(df[["cnpj", "DENOM_SOCIAL", "TP_APLIC", "desc", "venc", "valor", "cota_de"]])
    ab = pd.concat(abertas, ignore_index=True) if abertas else pd.DataFrame(columns=["cnpj", "DENOM_SOCIAL", "TP_APLIC", "desc", "venc", "valor", "cota_de"])
    cf = pd.concat(confid, ignore_index=True) if confid else pd.DataFrame(columns=["cnpj", "TP_APLIC", "valor", "DT_CONFID_APLIC"])
    return ab, cf


def _ativos_abertos(g):
    """Maiores ativos abertos e fundos investidos de um fundo (g = linhas abertas dele num mês)."""
    top = g.sort_values("valor", ascending=False).head(MAX_ATIVOS)
    saida = {"ativos": [[_limpo(r.TP_APLIC), _limpo(r.desc), _limpo(r.venc), _limpo(r.valor)] for r in top.itertuples()]}
    investe = g[g["cota_de"].fillna("").str.strip("0") != ""]
    if len(investe):
        inv = investe.groupby(["cota_de", "desc"])["valor"].sum().sort_values(ascending=False).head(MAX_COTISTAS_FUNDOS)
        saida["investe_em"] = [[c, _limpo(d), _limpo(v)] for (c, d), v in inv.items()]
    return saida


# Carteira aberta quando o mês mais recente está quase todo sob sigilo (ex.: master de ações, que esconde as ações por
# até 6 meses): volta mês a mês até o último em que a CVM já mostra os ativos (sigilo abaixo de 10% da carteira)
SIGILO_MUITO, SIGILO_POUCO, MESES_ATRAS = 0.5, 0.1, 12


def _carteira_aberta_anterior(am, out, ab, cf, cnpjs):
    def fatia_sigilo(a, c):
        tot = a.groupby("cnpj")["valor"].apply(lambda s: s.clip(lower=0).sum()).add(
            c.groupby("cnpj")["valor"].apply(lambda s: s.clip(lower=0).sum()), fill_value=0)
        return (c.groupby("cnpj")["valor"].apply(lambda s: s.clip(lower=0).sum()).reindex(tot.index).fillna(0) / tot.where(tot > 0)).fillna(0)

    pend = {c for c, x in fatia_sigilo(ab[ab["cnpj"].isin(cnpjs)], cf).items() if x > SIGILO_MUITO}
    for am2 in [m for m in _meses(MESES_ATRAS + 2) if m < am][:MESES_ATRAS]:
        if not pend:
            break
        try:
            arq = _baixar(f"{BASE}/DOC/CDA/DADOS/cda_fi_{am2}.zip", _horas_mes(am2))
        except FileNotFoundError:
            continue
        ab2, cf2 = _ler_cda(arq, so=pend)
        fs = fatia_sigilo(ab2, cf2)
        for c, g in ab2.groupby("cnpj"):
            if fs.get(c, 0) < SIGILO_POUCO and len(g):
                out[c].update(_ativos_abertos(g))
                out[c]["aberta_mes"] = am2
                pend.discard(c)
        print(f"  carteira aberta anterior {am2}: faltam {len(pend)}", flush=True)


def _carteira(cnpjs):
    am, arq = _carteira_completa()
    ab, cf = _ler_cda(arq)
    cf = cf[cf["cnpj"].isin(cnpjs)]
    out = _carteira_montar(ab, cf, cnpjs)
    _carteira_aberta_anterior(am, out, ab, cf, cnpjs)
    return am, out


def _carteira_montar(ab, cf, cnpjs):
    out = {}
    nossas = ab[ab["cnpj"].isin(cnpjs)]
    tipos = pd.concat([nossas[["cnpj", "TP_APLIC", "valor"]].assign(sig=0), cf[["cnpj", "TP_APLIC", "valor"]].assign(sig=1)])
    for cnpj, g in tipos.groupby("cnpj"):
        t = g.groupby("TP_APLIC").agg(valor=("valor", "sum"), sig=("sig", "max")).sort_values("valor", ascending=False)
        out[cnpj] = {"tipos": [[k, _limpo(v.valor), int(v.sig)] for k, v in t.iterrows()]}
    for cnpj, g in cf.groupby("cnpj"):
        out[cnpj]["sigilo_ate"] = _limpo(g["DT_CONFID_APLIC"].dropna().max())
    for cnpj, g in nossas.groupby("cnpj"):
        out.setdefault(cnpj, {}).update(_ativos_abertos(g))
    # quem investe na classe (feeders de um master, fundos de fundos)
    cot = ab[ab["cota_de"].isin(cnpjs)]
    for alvo, g in cot.groupby("cota_de"):
        s = g.groupby(["cnpj", "DENOM_SOCIAL"])["valor"].sum().sort_values(ascending=False)
        out.setdefault(alvo, {})["investidores"] = {"n": int(len(s)), "total": _limpo(s.sum()),
                                                    "lista": [[c, _limpo(n), _limpo(v)] for (c, n), v in s.head(MAX_COTISTAS_FUNDOS).items()]}
    return out


def _extrato(cnpjs):
    df = next(iter(_ler(_baixar(f"{BASE}/DOC/EXTRATO/DADOS/extrato_fi.csv", HORAS_SEMANAIS)).values()))
    df["cnpj"] = _digitos(df["CNPJ_FUNDO_CLASSE"])
    df = df[df["cnpj"].isin(cnpjs)].sort_values("DT_COMPTC").drop_duplicates("cnpj", keep="last")
    return {r["cnpj"]: _registro_sem_vazios(r, fora=("cnpj", "CNPJ_FUNDO_CLASSE", "DENOM_SOCIAL", "TP_FUNDO_CLASSE"))
            for r in df.to_dict("records")}


def _documentos(cnpjs):
    ano = date.today().year
    partes = []
    for a, horas in ((ano, 20), (ano - 1, 24 * 30)):   # ano corrente todo dia: alimenta as novidades do Monitoramento
        try:
            partes.append(next(iter(_ler(_baixar(f"{BASE}/DOC/EVENTUAL/DADOS/eventual_fi_{a}.csv", horas)).values())))
        except FileNotFoundError:
            continue
    df = pd.concat(partes, ignore_index=True)
    df["cnpj"] = _digitos(df["CNPJ_FUNDO_CLASSE"])
    df = df[df["cnpj"].isin(cnpjs)].sort_values("DT_RECEB", ascending=False)
    return {c: [[_limpo(r.DT_RECEB), _limpo(r.DT_COMPTC), _limpo(r.TP_DOC), _limpo(r.LINK_ARQ)] for r in g.head(MAX_DOCUMENTOS).itertuples()]
            for c, g in df.groupby("cnpj")}


def _entregas(cnpjs):
    """Documentos entregues nos 2 últimos meses publicados e reapresentações do informe diário."""
    out = {}
    for am in _meses(3)[:3]:
        try:
            arq = _baixar(f"{BASE}/DOC/ENTREGA/DADOS/fi_entrega_documento_{am}.zip", _horas_mes(am))
        except FileNotFoundError:
            continue
        for nome, df in _ler(arq).items():
            df["cnpj"] = _digitos(df["CNPJ_Fundo_Classe"])
            df = df[df["cnpj"].isin(cnpjs)]
            if "diario" in nome:
                re_ = df[df["Tipo_Apresentacao"].fillna("").str.startswith("Rea")]
                for c, n in re_.groupby("cnpj").size().items():
                    out.setdefault(c, {"docs": [], "reap_diario": 0})["reap_diario"] += int(n)
            else:
                for c, g in df.groupby("cnpj"):
                    o = out.setdefault(c, {"docs": [], "reap_diario": 0})
                    o["docs"] += [[_limpo(r.Tipo_Documento), _limpo(r.Data_Fim_Competencia), _limpo(str(r.Data_Hora_Entrega)[:16]),
                                   _limpo(r.Tipo_Apresentacao)] for r in g.itertuples()]
    for o in out.values():
        o["docs"] = sorted(o["docs"], key=lambda x: x[2] or "", reverse=True)[:MAX_DOCUMENTOS]
    return out


# ---------------- mudanças de cadastro (de um dia para o outro) ----------------
CAMPOS_MUDANCA = {"Denominacao_Social": "Nome", "Situacao": "Situação", "Classificacao": "Classe CVM", "Classificacao_Anbima": "Classe ANBIMA",
                  "Publico_Alvo": "Público-alvo", "Exclusivo": "Exclusivo", "Forma_Condominio": "Condomínio", "Custodiante": "Custodiante",
                  "Auditor": "Auditor", "F_Administrador": "Administrador", "F_Gestor": "Gestor", "Indicador_Desempenho": "Benchmark"}
DIAS_MUDANCAS, MAX_MUDANCAS = 365, 30


def _mudancas_cadastro(classe, grupo):
    """{cnpj: [[data, campo, antes, depois], ...]}: compara o cadastro de hoje com o da última execução (guardado em
    data/pipeline/fundos) e acumula as diferenças por até um ano. Na primeira execução só guarda a foto do cadastro."""
    arq_foto, arq_hist = DIR_SLIM / f"cadastro_{grupo}.json", DIR_SLIM / f"mudancas_{grupo}.json"
    atual = {r["cnpj"]: {k: _limpo(r.get(k)) for k in CAMPOS_MUDANCA} for r in classe.to_dict("records")}
    anterior = json.loads(arq_foto.read_text(encoding="utf-8")) if arq_foto.exists() else None
    hist = json.loads(arq_hist.read_text(encoding="utf-8")) if arq_hist.exists() else {}
    hoje = date.today().isoformat()
    if anterior:
        for c, campos in atual.items():
            antes = anterior.get(c)
            if antes is None:
                continue
            for k, v in campos.items():
                if antes.get(k) != v:
                    hist.setdefault(c, []).append([hoje, CAMPOS_MUDANCA[k], antes.get(k), v])
    limite = (date.today() - timedelta(days=DIAS_MUDANCAS)).isoformat()
    hist = {c: [m for m in ms if m[0] >= limite][-MAX_MUDANCAS:] for c, ms in hist.items()}
    hist = {c: ms for c, ms in hist.items() if ms}
    DIR_SLIM.mkdir(parents=True, exist_ok=True)
    arq_foto.write_text(json.dumps(atual, ensure_ascii=False), encoding="utf-8")
    arq_hist.write_text(json.dumps(hist, ensure_ascii=False), encoding="utf-8")
    return hist


# ---------------- montagem ----------------
CAMPOS_CLASSE = ("Codigo_CVM", "Data_Registro", "Data_Constituicao", "Data_Inicio", "Tipo_Classe", "Denominacao_Social", "Situacao",
                 "Data_Inicio_Situacao", "Classificacao", "Indicador_Desempenho", "Classe_Cotas", "Classificacao_Anbima",
                 "Tributacao_Longo_Prazo", "Entidade_Investimento", "Permitido_Aplicacao_CemPorCento_Exterior", "Classe_ESG",
                 "Forma_Condominio", "Exclusivo", "Publico_Alvo", "Patrimonio_Liquido", "Data_Patrimonio_Liquido", "CNPJ_Auditor", "Auditor",
                 "CNPJ_Custodiante", "Custodiante", "CNPJ_Controlador", "Controlador")
CAMPOS_FUNDO = ("CNPJ_Fundo", "Codigo_CVM", "Tipo_Fundo", "Denominacao_Social", "Data_Registro", "Data_Constituicao", "Situacao",
                "Data_Adaptacao_RCVM175", "Data_Inicio_Exercicio_Social", "Data_Fim_Exercicio_Social", "Diretor", "CNPJ_Administrador",
                "Administrador", "Tipo_Pessoa_Gestor", "CPF_CNPJ_Gestor", "Gestor")


def _gravar_gz(arq, obj):
    arq.parent.mkdir(parents=True, exist_ok=True)
    arq.write_bytes(gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))


def gerar():
    classe, subs = _cadastro()
    cnpjs = set(classe["cnpj"])
    print(f"  {len(cnpjs)} classes FIF ativas no cadastro", flush=True)
    ind, series, meses, ultima = _desempenho(cnpjs)
    print(f"  informe diário até {ultima.date()} ({len(ind)} classes com cota)", flush=True)
    avisos, extra = {}, {}
    for nome, f in (("perfil", _perfil), ("lamina", _lamina), ("carteira", _carteira)):
        try:
            extra[f"{nome}_mes"], extra[nome] = f(cnpjs)
        except Exception as e:   # uma parte que falhar não derruba as outras
            avisos[nome] = repr(e)[:300]
            extra[nome] = {}
    try:
        extra["mudancas"] = _mudancas_cadastro(classe, "fif")
    except Exception as e:
        avisos["mudancas"] = repr(e)[:300]
        extra["mudancas"] = {}
    for nome, f in (("extrato", _extrato), ("documentos", _documentos), ("entregas", _entregas), ("anbima", banco.taxas_anbima)):
        try:
            extra[nome] = f(cnpjs)
        except Exception as e:
            avisos[nome] = repr(e)[:300]
            extra[nome] = {}

    indice, grupos = [], {}
    for r in classe.to_dict("records"):
        c = r["cnpj"]
        i = ind.loc[c] if c in ind.index else None
        val = (lambda k: _limpo(i[k]) if i is not None else None)
        pl = val("pl") if i is not None else _limpo(_numero(pd.Series([r.get("Patrimonio_Liquido")])).iloc[0])
        indice.append([c, _limpo(r.get("Denominacao_Social")), _limpo(r.get("F_Gestor")), _limpo(r.get("Classificacao")),
                       _limpo(r.get("Classificacao_Anbima")), _limpo(r.get("Publico_Alvo")), _limpo(r.get("Exclusivo")),
                       SITUACOES.get(r.get("Situacao")), pl, val("m12"), val("ano"), val("cotst"), _limpo(r.get("Indicador_Desempenho"))])
        det = {"classe": {k: _limpo(r.get(k)) for k in CAMPOS_CLASSE}, "fundo": {k: _limpo(r.get(f"F_{k}")) for k in CAMPOS_FUNDO},
               "subclasses": subs.get(r.get("ID_Registro_Classe"), [])}
        if i is not None:
            det["ind"] = {k: (str(i[k].date()) if k == "data" else _limpo(i[k]))
                          for k in ("data", "cota", "pl", "cotst", "mes", "ano", "m12", "m24", "m36", "vol12", "queda", "capt12")}
            det["serie"] = series.get(c)
        for k in ("perfil", "lamina", "carteira", "extrato", "documentos", "entregas", "mudancas", "anbima"):
            if c in extra[k]:
                det[k] = extra[k][c]
        grupos.setdefault(c[:3], {})[c] = det

    meta = {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "diario_ate": str(ultima.date()), "meses": meses,
            "perfil_mes": extra.get("perfil_mes"), "lamina_mes": extra.get("lamina_mes"), "carteira_mes": extra.get("carteira_mes"),
            "avisos": avisos, "n": len(indice),
            "colunas": ["cnpj", "nome", "gestor", "classe", "anbima", "publico", "exclusivo", "situacao", "pl", "m12", "ano", "cotistas", "benchmark"]}
    for arq in (DIR_SAIDA / "f").glob("*.json.gz"):
        if arq.name[:3] not in grupos:
            arq.unlink()
    for prefixo, g in grupos.items():
        _gravar_gz(DIR_SAIDA / "f" / f"{prefixo}.json.gz", {"meta": {k: meta[k] for k in ("meses", "diario_ate", "perfil_mes", "lamina_mes", "carteira_mes")}, "fundos": g})
    _gravar_gz(DIR_SAIDA / "indice.json.gz", {"meta": meta, "fundos": indice})
    if avisos:
        raise RuntimeError(f"fundos gerados, mas com partes faltando: {avisos}")
    return meta


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False, indent=1)[:2000])
