"""
Produtos › Fundos listados: cotação na B3 dos fundos com ticker (FII, Fiagro, FI-Infra, FIDC e FIP listados), para comparar
valor de mercado com valor patrimonial (P/VP), e liquidez (volume negociado) de todos os ETFs da B3.

Fonte: banco da 4UM, 4UM_B3.dbo.cotacoes_vista (arquivo COTAHIST da B3, diário, desde 1986). Sem o banco (sem VPN),
a etapa atualiza o arquivo anterior com os mesmos arquivos COTAHIST, públicos, da B3 (publico()).

Saída: site/dados/estruturados/cotacoes.json.gz
  {gerado_em, fonte, meses, fundos: {cnpj: {ticker, fech: [fechamento do último pregão de cada mês], ult: {data, preco},
   vol21: volume médio diário (R$) dos últimos 21 pregões, neg21: pregões com negócio entre os últimos 21,
   vol: volume negociado (R$) em cada mês, alinhado a `meses`}}, pregoes: pregões da B3 em cada mês (volume médio diário = vol ÷ pregoes)}
Sem o banco, `py -m pipeline.cotacoes_fundos --volume` preenche só o volume mensal a partir dos arquivos COTAHIST mensais
públicos da B3 (bvmf.bmfbovespa.com.br/InstDados/SerHist), guardados em data/raw/cotahist.
Uso: py -m pipeline.cotacoes_fundos [--publico | --volume]
"""

import gzip
import io
import json
import sys
import zipfile
from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime

import requests

from config.config import RAW_DIR

from pipeline import DIR_DADOS_SITE, banco

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

SAIDA = DIR_DADOS_SITE / "estruturados" / "cotacoes.json.gz"
INICIO = "2017-01-01"


def _tickers():
    out = {}
    tk = DIR_DADOS_SITE / "estruturados" / "tickers.json"
    if tk.exists():
        out.update(json.loads(tk.read_text(encoding="utf-8")).get("tickers", {}))
    fi = DIR_DADOS_SITE / "estruturados" / "fiinfra.json.gz"
    if fi.exists():
        out.update({x["cnpj"]: x["ticker"] for x in json.loads(gzip.open(fi).read()).get("fundos", []) if x.get("ticker")})
    # ETFs (lista da B3): liquidez na página de cada ETF
    et = DIR_DADOS_SITE / "etfs" / "indice.json.gz"
    if et.exists():
        e = json.loads(gzip.open(et).read())
        i, j = e["meta"]["colunas"].index("cnpj"), e["meta"]["colunas"].index("codigo")
        out.update({f[i]: f[j] for f in e["fundos"] if f[j]})
    return out


def _patrimonial(tk):
    """Valor patrimonial da cota mais recente de cada fundo (para o P/VP da lista) e o tipo dos estruturados."""
    vp, tipo = {}, {}
    for arq in (DIR_DADOS_SITE / "estruturados" / "f").glob("*.json.gz"):
        for c, d in json.loads(gzip.open(arq).read()).get("fundos", {}).items():
            tipo[c] = d.get("tipo")
            if (d.get("m") or {}).get("vp"):
                vp[c] = d["m"]["vp"]
    # FI-Infra (classe FIF): cota patrimonial do informe diário (pesquisa de fundos líquidos)
    for c in set(tk) - set(vp):
        arq = DIR_DADOS_SITE / "fundos" / "f" / f"{c[:3]}.json.gz"
        if arq.exists():
            d = json.loads(gzip.open(arq).read()).get("fundos", {}).get(c)
            if d and (d.get("ind") or {}).get("cota"):
                vp[c] = d["ind"]["cota"]
    return vp, tipo


def _por_pvp(x, vp, tipo):
    p = x["ult"]["preco"]
    x.pop("pvp", None)
    if p and (vp or 0) > 0 and tipo not in ("fidc", "fip"):   # sem P/VP: patrimônio negativo, FIDC ou FIP
        x["pvp"] = round(p / vp, 4)


def gerar():
    if banco.conexao() is None:
        return publico()
    tk = _tickers()
    por_ticker = {}
    for c, t in tk.items():
        por_ticker.setdefault(t, c)
    lista = ",".join(f"'{t}'" for t in por_ticker)
    # fechamento do último pregão de cada mês
    _, linhas = banco.consulta(f"""
        SELECT codneg, CONVERT(char(7), data_pregao, 120) AS mes, preult FROM (
          SELECT codneg, data_pregao, preult, ROW_NUMBER() OVER (PARTITION BY codneg, YEAR(data_pregao), MONTH(data_pregao) ORDER BY data_pregao DESC) AS n
          FROM [4UM_B3].dbo.cotacoes_vista WHERE codneg IN ({lista}) AND tpmerc = '010' AND data_pregao >= ?) x WHERE n = 1""", INICIO)
    mensal, meses = {}, set()
    for t, m, p in linhas:
        mensal.setdefault(t, {})[m] = float(p)
        meses.add(m)
    meses = sorted(meses)
    # volume negociado em cada mês
    _, lv = banco.consulta(f"""SELECT codneg, CONVERT(char(7), data_pregao, 120) AS mes, SUM(voltot) FROM [4UM_B3].dbo.cotacoes_vista
        WHERE codneg IN ({lista}) AND tpmerc = '010' AND data_pregao >= ? GROUP BY codneg, CONVERT(char(7), data_pregao, 120)""", INICIO)
    vol_mes = {}
    for t, m, v in lv:
        vol_mes.setdefault(t, {})[m] = round(float(v or 0))
    _, lp = banco.consulta("""SELECT CONVERT(char(7), data_pregao, 120), COUNT(DISTINCT data_pregao) FROM [4UM_B3].dbo.cotacoes_vista
        WHERE data_pregao >= ? GROUP BY CONVERT(char(7), data_pregao, 120)""", INICIO)
    pregoes = {m: int(n) for m, n in lp}
    # últimos 21 pregões do mercado: último preço, volume médio e pregões com negócio
    _, dias = banco.consulta("SELECT DISTINCT TOP 21 data_pregao FROM [4UM_B3].dbo.cotacoes_vista ORDER BY data_pregao DESC")
    d0 = min(str(d[0])[:10] for d in dias)
    _, rec = banco.consulta(f"""SELECT codneg, data_pregao, preult, voltot FROM [4UM_B3].dbo.cotacoes_vista
        WHERE codneg IN ({lista}) AND tpmerc = '010' AND data_pregao >= ?""", d0)
    ult, vol = {}, {}
    for t, d, p, v in rec:
        d = str(d)[:10]
        if t not in ult or d > ult[t][0]:
            ult[t] = (d, float(p))
        vol.setdefault(t, []).append(float(v or 0))
    # último negócio de quem não negociou nos 21 pregões
    sem = [t for t in mensal if t not in ult]
    if sem:
        _, ant = banco.consulta(f"""SELECT codneg, MAX(data_pregao) FROM [4UM_B3].dbo.cotacoes_vista
            WHERE codneg IN ({",".join(f"'{t}'" for t in sem)}) AND tpmerc = '010' GROUP BY codneg""")
        for t, d in ant:
            m = str(d)[:7]
            ult[t] = (str(d)[:10], mensal[t].get(m))
    vp, tipo = _patrimonial(tk)
    fundos = {}
    for t, c in por_ticker.items():
        if t not in mensal:
            continue
        v = vol.get(t, [])
        fundos[c] = {"ticker": t, "fech": [mensal[t].get(m) for m in meses],
                     "ult": {"data": ult.get(t, (None, None))[0], "preco": ult.get(t, (None, None))[1]},
                     "vol21": round(sum(v) / 21) if v else 0, "neg21": len(v), "vol": [vol_mes.get(t, {}).get(m) for m in meses]}
        _por_pvp(fundos[c], vp.get(c), tipo.get(c))
    saida = {"gerado_em": datetime.now().isoformat(timespec="minutes"), "fonte": "B3, COTAHIST (banco da 4UM, 4UM_B3.dbo.cotacoes_vista)",
             "meses": meses, "pregoes": [pregoes.get(m) for m in meses], "fundos": fundos}
    SAIDA.write_bytes(gzip.compress(json.dumps(saida, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))
    banco.registrar("B3 cotações de fundos listados", "banco")
    return {"fundos": len(fundos), "tickers": len(por_ticker), "ultimo_mes": meses[-1] if meses else None, "hoje": date.today().isoformat()}


def _cotahist_mes(m):
    """{ticker: volume (R$)} no mês AAAA-MM, do arquivo COTAHIST mensal da B3 (mercado à vista, tpmerc 010)."""
    pasta = RAW_DIR / "cotahist"
    pasta.mkdir(parents=True, exist_ok=True)
    arq = pasta / f"COTAHIST_M{m[5:]}{m[:4]}.ZIP"
    if not arq.exists() or m >= date.today().isoformat()[:7]:   # o mês corrente é baixado de novo a cada rodada
        r = requests.get(f"https://bvmf.bmfbovespa.com.br/InstDados/SerHist/{arq.name}", timeout=300)
        if r.status_code != 200 or r.content[:2] != b"PK":
            return None
        arq.write_bytes(r.content)
    out, dias = {}, set()
    with zipfile.ZipFile(arq) as z, z.open(z.namelist()[0]) as f:
        for ln in io.TextIOWrapper(f, encoding="latin-1"):
            if ln[:2] == "01":
                dias.add(ln[2:10])
                if ln[24:27] == "010":
                    t = ln[12:24].strip()
                    out[t] = out.get(t, 0) + int(ln[170:188]) / 100
    out["__pregoes__"] = len(dias)
    return out


def _pregoes_zip(arq):
    """{AAAA-MM-DD: {ticker: (último preço, volume em R$)}} do mercado à vista (tpmerc 010) de um arquivo COTAHIST."""
    out = {}
    with zipfile.ZipFile(arq) as z, z.open(z.namelist()[0]) as f:
        for ln in io.TextIOWrapper(f, encoding="latin-1"):
            if ln[:2] == "01":
                dia = out.setdefault(f"{ln[2:6]}-{ln[6:8]}-{ln[8:10]}", {})
                if ln[24:27] == "010":
                    dia[ln[12:24].strip()] = (int(ln[108:121]) / 100, int(ln[170:188]) / 100)
    return out


def _cotahist(nome):
    """Arquivo COTAHIST público da B3 (mensal M ou diário D) em data/raw/cotahist; None se a B3 ainda não publicou."""
    arq = RAW_DIR / "cotahist" / nome
    arq.parent.mkdir(parents=True, exist_ok=True)
    if not arq.exists():
        r = requests.get(f"https://bvmf.bmfbovespa.com.br/InstDados/SerHist/{nome}", timeout=300)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        if r.content[:2] != b"PK":
            return None
        arq.write_bytes(r.content)
    return arq


def _pregoes_mes(m):
    """Todos os pregões do mês AAAA-MM: arquivo mensal quando o mês já fechou; senão, os arquivos diários."""
    hoje = date.today()
    if m < hoje.isoformat()[:7]:
        arq = _cotahist(f"COTAHIST_M{m[5:]}{m[:4]}.ZIP")
        if arq:
            return _pregoes_zip(arq)
    a, mm = int(m[:4]), int(m[5:])
    dias = [d for d in (date(a, mm, n) for n in range(1, monthrange(a, mm)[1] + 1)) if d <= hoje and d.weekday() < 5]
    out = {}
    with ThreadPoolExecutor(6) as ex:
        for arq in ex.map(lambda d: _cotahist(f"COTAHIST_D{d:%d%m%Y}.ZIP"), dias):
            if arq:   # sem arquivo: feriado ou pregão ainda não publicado
                out.update(_pregoes_zip(arq))
    return out


def publico():
    """Atualiza o arquivo existente com os COTAHIST públicos da B3, sem o banco: preço, volume e P/VP desde o último pregão gravado."""
    if not SAIDA.exists():
        return {"pulado": "banco da 4UM indisponível e sem arquivo anterior para atualizar"}
    d = json.loads(gzip.decompress(SAIDA.read_bytes()).decode("utf-8"))
    atual = date.today().isoformat()[:7]
    seguinte = lambda m: f"{int(m[:4]) + int(m[5:]) // 12}-{int(m[5:]) % 12 + 1:02d}"  # noqa: E731
    anterior = lambda m: f"{int(m[:4]) - (m[5:] == '01')}-{(int(m[5:]) - 2) % 12 + 1:02d}"  # noqa: E731
    novos, m = [], min(d["meses"][-1], atual)   # do último mês gravado (que pode estar incompleto) até o atual
    while m <= atual:
        novos.append(m)
        m = seguinte(m)
    por_mes = {m: _pregoes_mes(m) for m in novos}
    por_mes = {m: v for m, v in por_mes.items() if v}
    if not por_mes:
        return {"pulado": "B3 sem COTAHIST novo: mantido o arquivo anterior"}
    pregoes = {k: v for x in por_mes.values() for k, v in x.items()}
    m = novos[0]
    while len(pregoes) < 21:   # os 21 pregões da liquidez alcançam os meses anteriores
        m = anterior(m)
        ant = _pregoes_mes(m)
        if not ant:
            raise RuntimeError(f"COTAHIST de {m} indisponível na B3")
        pregoes.update(ant)
    dias = sorted(pregoes)
    ult21 = dias[-21:]
    base = d["meses"]
    meses = sorted(set(base) | set(por_mes))
    pos = {m: i for i, m in enumerate(base)}
    alinhar = lambda v: [v[pos[m]] if m in pos and pos[m] < len(v) else None for m in meses]  # noqa: E731
    tk = _tickers()
    vp, tipo = _patrimonial(tk)
    fundos = d["fundos"]
    conhecidos = {x["ticker"] for x in fundos.values()}
    negociados = {t for v in pregoes.values() for t in v}
    for c, t in tk.items():
        if t not in conhecidos and t in negociados:
            fundos[c] = {"ticker": t, "fech": [], "ult": {"data": None, "preco": None}, "vol": []}
            conhecidos.add(t)
    for c, x in fundos.items():
        t = x["ticker"]
        x["fech"], x["vol"] = alinhar(x["fech"]), alinhar(x["vol"])
        for m, pr in por_mes.items():
            i, neg = meses.index(m), [pr[k][t] for k in sorted(pr) if t in pr[k]]
            x["fech"][i] = neg[-1][0] if neg else None
            x["vol"][i] = round(sum(v for _, v in neg)) if neg else None
        com = [k for k in dias if t in pregoes[k]]
        if com and com[-1] >= (x["ult"]["data"] or ""):
            x["ult"] = {"data": com[-1], "preco": pregoes[com[-1]][t][0]}
        v = [pregoes[k][t][1] for k in ult21 if t in pregoes[k]]
        x["vol21"], x["neg21"] = round(sum(v) / 21), len(v)
        _por_pvp(x, vp.get(c), tipo.get(c))
    n = alinhar(d["pregoes"])
    for m, pr in por_mes.items():
        n[meses.index(m)] = len(pr)
    d.update(gerado_em=datetime.now().isoformat(timespec="minutes"), meses=meses, pregoes=n,
             fonte="B3, COTAHIST (arquivos públicos da B3 e banco da 4UM)")
    SAIDA.write_bytes(gzip.compress(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))
    return {"fundos": len(fundos), "ultimo_pregao": dias[-1], "meses_atualizados": sorted(por_mes), "fonte": "COTAHIST público"}


def volume_cotahist():
    """Preenche `vol` (volume mensal) no arquivo existente a partir do COTAHIST público, sem o banco."""
    d = json.loads(gzip.decompress(SAIDA.read_bytes()).decode("utf-8"))
    meses = d["meses"]
    alvo = [m for m in meses if m >= "2023-01"]
    por_mes = {}
    for m in alvo:
        try:
            por_mes[m] = _cotahist_mes(m)
        except (requests.RequestException, zipfile.BadZipFile, OSError) as e:
            print(m, "falhou:", e.__class__.__name__)
            por_mes[m] = None
    for x in d["fundos"].values():
        x["vol"] = [round(por_mes[m].get(x["ticker"], 0)) if por_mes.get(m) is not None else None for m in meses]
    d["pregoes"] = [por_mes[m]["__pregoes__"] if por_mes.get(m) is not None else None for m in meses]
    d["fonte_volume"] = "B3, arquivos COTAHIST mensais (volume do mercado à vista)"
    SAIDA.write_bytes(gzip.compress(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))
    return {"meses": len([m for m in alvo if por_mes.get(m) is not None]), "fundos": len(d["fundos"])}


if __name__ == "__main__":
    print(json.dumps(volume_cotahist() if "--volume" in sys.argv else publico() if "--publico" in sys.argv else gerar(), ensure_ascii=False))
