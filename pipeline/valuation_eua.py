"""
Mundo → Empresas → Valuation: P/E trailing e forward do S&P 500 e das small caps (S&P 600 e Russell 2000).

Cada série vem de um provedor só, com a fonte e a data de cada número. Nada é estimado: se uma fonte não está acessível,
a série fica marcada como "pendente" com o motivo, e o painel pede o arquivo.

1. S&P 500, P/E trailing (as reported / GAAP), convenção do Shiller: preço médio do mês ÷ EPS de 12 meses do mês.
   - Até jun/2023: série do Shiller (espelho github.com/datasets/s-and-p-500, colunas SP500 e Earnings).
   - Depois: planilha de EPS da S&P Dow Jones Indices (sp-500-eps-est.xlsx). O site da S&P bloqueia o download
     automático, então o arquivo é baixado à mão e salvo em data/raw/sp-500-eps-est.xlsx. A emenda é validada pelo
     EPS de dez/2022 (172,75 nas duas fontes); se não bater, a parte nova não entra.
2. S&P 500, P/E forward 12 meses: FactSet Earnings Insight (PDF semanal de sexta). Extrai o P/E forward, as médias de
   5 e 10 anos (e 15/20/25 quando o texto traz), o preço de fechamento e o P/E trailing da FactSet. O EPS forward é
   preço ÷ P/E (calculado, marcado como tal). Histórico: o último PDF de cada mês desde 2018 + todas as sextas novas.
3. Small caps: P/E da iShares para os ETFs IJR (S&P 600), IWM (Russell 2000) e IVV (S&P 500). Metodologia única da
   iShares (lucro dos últimos 12 meses, exclui empresas com prejuízo). A iShares só mostra o valor do dia: o histórico
   começa a ser acumulado a cada execução.
   O P/E forward do S&P 600 (Yardeni, S&P DJI ou terminal) não tem fonte aberta em dados: fica pendente até o usuário
   fornecer uma exportação (data/raw/sp600_forward.csv com colunas data;pe_forward;fonte).

Saída: site/dados/valuation_eua.json. Intermediário (cache entre execuções): data/pipeline/valuation_eua/.
Uso: py -m pipeline.valuation_eua
"""

import io
import json
import re
from datetime import date, datetime, timedelta, timezone

try:  # rede com inspeção de certificados (máquina local): usa os certificados do sistema
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

import pandas as pd
import requests

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO

SAIDA = DIR_DADOS_SITE / "valuation_eua.json"
DIR_CACHE = DIR_INTERMEDIARIO / "valuation_eua"
ARQ_FACTSET = DIR_CACHE / "factset.json"
ARQ_ISHARES = DIR_CACHE / "ishares.json"
ARQ_SPDJI = RAW_DIR / "sp-500-eps-est.xlsx"
ARQ_SP600 = RAW_DIR / "sp600_forward.csv"
FUSO_BR = timezone(timedelta(hours=-3))
H = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"}

URL_SHILLER = "https://raw.githubusercontent.com/datasets/s-and-p-500/main/data/data.csv"
URL_FACTSET = "https://advantage.factset.com/hubfs/Website/Resources%20Section/Research%20Desk/Earnings%20Insight/EarningsInsight_{}.pdf"
INICIO_FACTSET = date(2018, 1, 1)
ISHARES = {
    "IVV": ("S&P 500", "https://www.ishares.com/us/products/239726/ishares-core-sp-500-etf"),
    "IJR": ("S&P SmallCap 600", "https://www.ishares.com/us/products/239774/ishares-core-sp-smallcap-etf"),
    "IWM": ("Russell 2000", "https://www.ishares.com/us/products/239710/ishares-russell-2000-etf"),
}
EPS_EMENDA = 172.75   # EPS 12 meses de dez/2022 nas duas fontes (Shiller e S&P DJI)


def _ler_json(arq, padrao):
    try:
        return json.loads(arq.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return padrao


# ---------------- 1. trailing GAAP: Shiller (+ S&P DJI se o arquivo existir) ----------------
def trailing_sp500():
    r = requests.get(URL_SHILLER, headers=H, timeout=60)
    r.raise_for_status()
    df = pd.read_csv(io.StringIO(r.text), parse_dates=["Date"])
    df = df[(df["Date"] >= "1989-01-01") & (df["Earnings"] > 0)][["Date", "SP500", "Earnings"]]
    df["pe"] = df["SP500"] / df["Earnings"]
    fim_shiller = df["Date"].max()
    eps_dez22 = df.loc[df["Date"] == "2022-12-01", "Earnings"]
    emenda_ok = not eps_dez22.empty and abs(float(eps_dez22.iloc[0]) - EPS_EMENDA) < 0.01
    tri = df[df["Date"].dt.month.isin([3, 6, 9, 12]) & (df["Date"] >= "1990-01-01")]
    anual = df[(df["Date"].dt.month == 12) & (df["Date"] >= "1990-01-01")]

    def serie(d, rot):
        return {"datas": [rot(x) for x in d["Date"]], "pe": [round(float(v), 2) for v in d["pe"]],
                "eps": [round(float(v), 2) for v in d["Earnings"]], "preco": [round(float(v), 2) for v in d["SP500"]]}

    out = {
        "fonte": "Shiller (Yale), espelho github.com/datasets/s-and-p-500",
        "metodo": "Preço médio do mês ÷ EPS as reported (GAAP) de 12 meses do mesmo mês",
        "anual": serie(anual, lambda x: str(x.year)),
        "trimestral": serie(tri, lambda x: x.strftime("%Y-%m")),
        "shiller_ate": fim_shiller.strftime("%Y-%m"),
        "emenda": {"eps_dez22_shiller": float(eps_dez22.iloc[0]) if not eps_dez22.empty else None, "esperado": EPS_EMENDA, "ok": emenda_ok},
    }
    if ARQ_SPDJI.exists():
        out["spdji"] = "arquivo encontrado em data/raw/sp-500-eps-est.xlsx; leitura a implementar depois de conferir o formato"
    else:
        out["pendente"] = ("Depois de jun/2023 o EPS as reported vem da planilha da S&P Dow Jones Indices (sp-500-eps-est.xlsx), "
                           "que bloqueia o download automático. Baixe o arquivo no site da S&P DJI e salve em data/raw/sp-500-eps-est.xlsx.")
    return out


# ---------------- 2. forward: FactSet Earnings Insight ----------------
def _num(s):
    return float(s.replace(",", ""))


def ler_factset(pdf_bytes):
    import logging
    from pypdf import PdfReader
    logging.getLogger("pypdf").setLevel(logging.ERROR)   # avisos de fonte (fontTools) não afetam o texto que importa
    t = " ".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(pdf_bytes)).pages)
    t = re.sub(r"\s+", " ", t).replace("12 -month", "12-month").replace("10- year", "10-year").replace("5- year", "5-year")
    N = r"(\d(?: ?\d)*\. ?\d)"                  # o PDF às vezes quebra o número com espaço: "1 9.1", "16. 2"
    f = lambda x: float(x.replace(" ", ""))
    v = {}
    m = re.search(rf"forward 12-month P/E ratio (?:for the S&P 500 )?is {N}", t, re.I)
    if m:
        v["pe_fwd"] = f(m.group(1))
        trecho = t[m.end(): m.end() + 400]
        for anos in (5, 10, 15, 20, 25):
            a = re.search(rf"{anos}-year average(?: of)? \(?{N}\)?", trecho)
            if a:
                v[f"media_{anos}a"] = f(a.group(1))
    m = re.search(rf"trailing 12-month P/E ratio is {N}", t, re.I)
    if m:
        v["pe_trailing_factset"] = f(m.group(1))
        trecho = t[m.end(): m.end() + 300]
        for anos in (5, 10):
            a = re.search(rf"{anos}-year average(?: of)? \(?{N}\)?", trecho)
            if a:
                v[f"trailing_media_{anos}a"] = f(a.group(1))
    m = re.search(r"closing price of ([\d,]+\. ?\d+)", t)
    if m:
        v["preco"] = _num(m.group(1).replace(" ", ""))
    if v.get("pe_fwd") and v.get("preco"):
        v["eps_fwd_calc"] = round(v["preco"] / v["pe_fwd"], 2)
    return v


def _sextas(inicio, fim):
    d = inicio + timedelta(days=(4 - inicio.weekday()) % 7)
    while d <= fim:
        yield d
        d += timedelta(days=7)


def forward_sp500(max_novos=400):
    cache = _ler_json(ARQ_FACTSET, {})          # data -> valores, ou {"ausente": true}
    hoje = date.today()
    sextas = list(_sextas(INICIO_FACTSET, hoje))
    recentes = {s for s in sextas if s >= hoje - timedelta(days=120)}
    # histórico: o último PDF de cada mês (do fim para o começo do mês); últimos 4 meses: todas as sextas
    por_mes = {}
    for s in sextas:
        por_mes.setdefault((s.year, s.month), []).append(s)
    baixados = 0
    sess = requests.Session()

    def tentar(s):
        nonlocal baixados
        k = s.isoformat()
        if k in cache:
            return "ausente" not in cache[k]
        if baixados >= max_novos:
            return False
        baixados += 1
        try:
            r = sess.get(URL_FACTSET.format(s.strftime("%m%d%y")), headers=H, timeout=60)
        except requests.RequestException:
            return False
        if r.status_code == 404 or not r.content.startswith(b"%PDF"):
            if s < hoje - timedelta(days=3):   # sexta de hoje pode sair mais tarde: não marca como ausente
                cache[k] = {"ausente": True}
            return False
        v = ler_factset(r.content)
        if not v.get("pe_fwd"):
            cache[k] = {"ausente": True, "erro": "P/E forward não encontrado no texto"}
            return False
        cache[k] = v
        return True

    for (ano, mes), lista in sorted(por_mes.items()):
        for s in sorted(lista, reverse=True):
            if s in recentes:
                tentar(s)
            elif tentar(s):
                break
    DIR_CACHE.mkdir(parents=True, exist_ok=True)
    ARQ_FACTSET.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    pts = sorted((k, v) for k, v in cache.items() if "ausente" not in v)
    campos = ["pe_fwd", "media_5a", "media_10a", "preco", "eps_fwd_calc", "pe_trailing_factset"]
    return {
        "fonte": "FactSet Earnings Insight (PDF semanal de sexta)",
        "metodo": "P/E forward 12 meses = preço ÷ EPS operacional estimado para os próximos 12 meses (consenso bottom-up)",
        "datas": [k for k, _ in pts],
        **{c: [v.get(c) for _, v in pts] for c in campos},
        "ultimo": dict(pts[-1][1], data=pts[-1][0], url=URL_FACTSET.format(datetime.fromisoformat(pts[-1][0]).strftime("%m%d%y"))) if pts else None,
        "historico_obs": "Último PDF de cada mês desde 2018; nos últimos 4 meses, todas as sextas.",
    }


# ---------------- 3. small caps: iShares (IJR, IWM) e IVV ----------------
def ishares():
    hist = _ler_json(ARQ_ISHARES, {})
    agora = {}
    for etf, (indice, url) in ISHARES.items():
        try:
            r = requests.get(url, headers=H, timeout=60)
            r.raise_for_status()
        except requests.RequestException as e:
            agora[etf] = {"erro": type(e).__name__}
            continue
        t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", r.text))
        m = re.search(r"P/E Ratio ([\d.,]+) as of ([A-Z][a-z]{2} \d{1,2}, \d{4})", t)
        if not m:
            agora[etf] = {"erro": "P/E não encontrado na página"}
            continue
        d = datetime.strptime(m.group(2), "%b %d, %Y").date().isoformat()
        pe = float(m.group(1).replace(",", ""))
        hist.setdefault(etf, {})[d] = pe
        agora[etf] = {"indice": indice, "pe": pe, "data": d, "url": url}
    DIR_CACHE.mkdir(parents=True, exist_ok=True)
    ARQ_ISHARES.write_text(json.dumps(hist, ensure_ascii=False, sort_keys=True), encoding="utf-8")
    return {
        "fonte": "iShares (BlackRock), página de cada ETF",
        "metodo": "P/E trailing da carteira do ETF: lucro dos últimos 12 meses, excluindo empresas com prejuízo",
        "atual": agora,
        "historico": {etf: {"datas": sorted(h), "pe": [h[k] for k in sorted(h)]} for etf, h in hist.items()},
        "historico_obs": "A iShares mostra só o valor do dia; o histórico é acumulado a cada atualização do painel.",
    }


def sp600_forward():
    if not ARQ_SP600.exists():
        return {"pendente": ("Sem fonte aberta em dados para o P/E forward do S&P 600 (a Yardeni publica só imagens dos gráficos; "
                             "a S&P DJI e os terminais exigem acesso). Para incluir, salve uma exportação (Koyfin, Bloomberg ou S&P DJI) "
                             "em data/raw/sp600_forward.csv com as colunas data;pe_forward;fonte.")}
    df = pd.read_csv(ARQ_SP600, sep=";")
    return {"fonte": str(df["fonte"].iloc[-1]), "datas": df["data"].astype(str).tolist(), "pe_fwd": df["pe_forward"].astype(float).tolist()}


def gerar():
    out = {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes")}
    for nome, f in (("trailing_sp500", trailing_sp500), ("forward_sp500", forward_sp500), ("ishares", ishares), ("sp600_forward", sp600_forward)):
        try:
            out[nome] = f()
        except Exception as e:  # uma fonte fora do ar não derruba as outras
            out[nome] = {"erro": f"{type(e).__name__}: {e}"[:300]}
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {k: ("erro" if isinstance(v, dict) and "erro" in v else "ok") for k, v in out.items() if k != "gerado_em"}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
