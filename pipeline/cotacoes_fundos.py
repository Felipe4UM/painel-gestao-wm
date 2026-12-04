"""
Produtos › Fundos listados: cotação na B3 dos fundos com ticker (FII, Fiagro, FI-Infra, FIDC e FIP listados), para comparar
valor de mercado com valor patrimonial (P/VP), e liquidez (volume negociado) de todos os ETFs da B3.

Fonte: banco da 4UM, 4UM_B3.dbo.cotacoes_vista (arquivo COTAHIST da B3, diário, desde 1986). Sem o banco (sem VPN),
a etapa mantém o arquivo anterior.

Saída: site/dados/estruturados/cotacoes.json.gz
  {gerado_em, fonte, meses, fundos: {cnpj: {ticker, fech: [fechamento do último pregão de cada mês], ult: {data, preco},
   vol21: volume médio diário (R$) dos últimos 21 pregões, neg21: pregões com negócio entre os últimos 21,
   vol: volume negociado (R$) em cada mês, alinhado a `meses`}}, pregoes: pregões da B3 em cada mês (volume médio diário = vol ÷ pregoes)}
Sem o banco, `py -m pipeline.cotacoes_fundos --volume` preenche só o volume mensal a partir dos arquivos COTAHIST mensais
públicos da B3 (bvmf.bmfbovespa.com.br/InstDados/SerHist), guardados em data/raw/cotahist.
Uso: py -m pipeline.cotacoes_fundos
"""

import gzip
import io
import json
import sys
import zipfile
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


def gerar():
    if banco.conexao() is None:
        return {"pulado": "banco da 4UM indisponível (sem VPN): mantido o arquivo anterior"}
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
    # valor patrimonial da cota mais recente de cada estruturado (para o P/VP da lista)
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
    fundos = {}
    for t, c in por_ticker.items():
        if t not in mensal:
            continue
        v = vol.get(t, [])
        fundos[c] = {"ticker": t, "fech": [mensal[t].get(m) for m in meses],
                     "ult": {"data": ult.get(t, (None, None))[0], "preco": ult.get(t, (None, None))[1]},
                     "vol21": round(sum(v) / 21) if v else 0, "neg21": len(v), "vol": [vol_mes.get(t, {}).get(m) for m in meses]}
        p = fundos[c]["ult"]["preco"]
        if p and (vp.get(c) or 0) > 0 and tipo.get(c) not in ("fidc", "fip"):   # sem P/VP: patrimônio negativo, FIDC ou FIP
            fundos[c]["pvp"] = round(p / vp[c], 4)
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
    print(json.dumps(volume_cotahist() if "--volume" in sys.argv else gerar(), ensure_ascii=False))
