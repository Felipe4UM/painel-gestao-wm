"""
Produtos › Monitoramento: rentabilidade e tracking error dos ETFs em monitoramento (só os da lista config/monitoramento.csv).

- Cota do ETF: informe diário entregue no Fundos.NET (XML com cota, patrimônio, cotistas, captação e resgate). É a cota
  patrimonial, sem o prêmio/desconto da bolsa. Só os informes de fim de mês dos últimos 37 meses e o mais recente são
  baixados (ficam em data/raw/fundosnet/{cnpj}, como os demais documentos).
- Índice de referência de cada ETF (fim de mês):
    Ibovespa e Small Cap (SMLL): B3, evolução diária do índice;
    S&P 500 em reais: S&P 500 (FRED, chave FRED_API_KEY) × dólar PTAX de venda (Banco Central, SGS 1);
    IMA-B 5+: ANBIMA (fins de mês já guardados pelo pipeline/indices_rf.py em data/pipeline/anbima).
  Sem fonte aberta de série (ficam "pendentes", sem estimar): IRF-M P2 e IDkA Pré 3 anos (ANBIMA só abre alguns dias
  recentes) e os índices Teva (Debêntures DI e Tesouro IPCA+ 0 a 4 anos).
- Medidas, sobre retornos mensais: rentabilidade do ETF e do índice no último mês, no ano, em 12, 24 e 36 meses, a
  diferença (ETF − índice) e o tracking error anualizado (desvio-padrão da diferença mensal × √12) em 12 e 36 meses.

Saída: site/dados/monitoramento/etfs.json
Uso: py -m pipeline.etf_desempenho
"""

import base64
import json
import math
import os
import re
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone

import requests

from pipeline import banco

from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO

SAIDA = DIR_DADOS_SITE / "monitoramento" / "etfs.json"
DIR_ANBIMA = DIR_INTERMEDIARIO / "anbima"
FUSO_BR = timezone(timedelta(hours=-3))
MESES_HIST = 37
URL_B3_INDICE = "https://sistemaswebb3-listados.b3.com.br/indexStatisticsProxy/IndexCall/GetPortfolioDay/"
URL_PTAX = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados"
URL_FRED = "https://api.stlouisfed.org/fred/series/observations"

# sigla do ETF na B3 -> (nome do índice, fonte, código na fonte); fonte None = sem série aberta
INDICES = {
    "BOVA": ("Ibovespa", "b3", "IBOV"),
    "SMAL": ("Índice Small Cap (SMLL)", "b3", "SMLL"),
    "IVVB": ("S&P 500 em reais", "sp500_brl", None),
    "B5MB": ("IMA-B 5+", "anbima_banco", "IMA-B 5+"),   # série completa no banco da 4UM (antes: só desde 2019, páginas da ANBIMA)
    "IB5M": ("IMA-B 5+", "anbima_banco", "IMA-B 5+"),
    # IRF-M P2 e IDkA Pré 3A: série histórica no banco da 4UM (4UM_ANBIMA); a ANBIMA não abre essas séries no site
    "IRFM": ("IRF-M P2", "anbima_banco", "IRF-M P2"),
    "IDKA": ("IDkA Pré 3 anos", "anbima_banco", "IDkA Pré 3A"),
    "DEBB": ("Teva Debêntures DI", None, "a Teva Índices não publica a série em dado aberto"),
    "NTNS": ("Teva Tesouro IPCA+ 0 a 4 anos", None, "a Teva Índices não publica a série em dado aberto"),
}


def _num(t):
    t = (t or "").strip()
    return float(t.replace(".", "").replace(",", ".")) if t else None


def _mes(d):
    return d[:7]


# ---------------- cota do ETF (informe diário do Fundos.NET) ----------------
def _ler_informe(arq, cnpj):
    raiz = ET.fromstring(arq.read_bytes())
    tira = lambda e: e.tag.split("}")[-1]
    dt = next((e.text for e in raiz.iter() if tira(e) == "DT_COMPT"), None)
    # formato antigo (ex.: Itaú até 2025): o CNPJ vem no cabeçalho, não dentro de cada INFORM
    cab = next((e for e in raiz.iter() if tira(e) == "CAB_INFORM"), None)
    cnpj_cab = next((re.sub(r"\D", "", e.text or "") for e in (cab if cab is not None else []) if tira(e) == "CNPJ_FDO"), None)
    for inf in raiz.iter():
        if tira(inf) != "INFORM":
            continue
        v = {tira(e): (e.text or "").strip() for e in inf}
        if re.sub(r"\D", "", v.get("CNPJ_FDO") or cnpj_cab or "") != cnpj:
            continue
        d = datetime.strptime(dt.strip(), "%d/%m/%Y").date().isoformat()
        num = lambda k: float(v[k].replace(".", "").replace(",", ".")) if v.get(k) else None
        # informes antigos usam ponto como separador decimal
        if v.get("VL_QUOTA") and "," not in v["VL_QUOTA"]:
            num = lambda k: float(v[k]) if v.get(k) else None
        return {"data": d, "cota": num("VL_QUOTA"), "pl": num("PATRIM_LIQ"), "cotistas": int(float(v["NR_COTST"])) if v.get("NR_COTST") else None,
                "captacao": num("CAPTC_DIA"), "resgate": num("RESG_DIA")}
    return None


def cotas_etf(s, cnpj, meses=None):
    """Cota de fim de mês do informe diário no Fundos.NET; meses=None: desde o início do ETF (histórico completo)."""
    from pipeline import fundosnet as fn
    docs = [d for d in fn._listar(s, cnpj) if fn._nome_tipo(d) == "Informe Diário" and d.get("situacaoDocumento") == "A"]
    ref = lambda d: datetime.strptime((d.get("dataReferencia") or "")[:10], "%d/%m/%Y").date() if re.match(r"\d{2}/\d{2}/\d{4}", d.get("dataReferencia") or "") else None
    docs = [(ref(d), d) for d in docs if ref(d)]
    if not docs:
        return []
    corte = date.today().replace(day=1) - timedelta(days=31 * meses) if meses else date.min
    escolhidos, ultimo = {}, max(docs, key=lambda x: (x[0], fn._data(x[1])))
    for r, d in docs:   # último informe de cada mês (o reenviado mais recente vence)
        if r < corte:
            continue
        k = r.strftime("%Y-%m")
        if k not in escolhidos or (r, fn._data(d)) > (escolhidos[k][0], fn._data(escolhidos[k][1])):
            escolhidos[k] = (r, d)
    escolhidos["ultimo"] = ultimo
    out = {}
    for r, d in escolhidos.values():
        try:
            v = _ler_informe(fn._baixar(s, cnpj, d), cnpj)
        except Exception:
            v = None
        if v and v["cota"]:
            out[v["data"]] = v
    return [out[k] for k in sorted(out)]


# ---------------- índices ----------------
def _b64(o):
    return base64.b64encode(json.dumps(o).encode()).decode()


def indice_b3(codigo, desde):
    """{AAAA-MM: fechamento do último dia útil do mês}. Banco da 4UM (4UM_B3) primeiro; sem ele, estatísticas da B3."""
    db = banco.indice_b3(codigo, desde)
    if db:
        return db
    out = {}
    for ano in range(desde.year, date.today().year + 1):
        j = requests.get(URL_B3_INDICE + _b64({"language": "pt-br", "index": codigo, "year": str(ano)}), timeout=60).json()
        for m in range(1, 13):
            dias = [(l["day"], _num(l.get(f"rateValue{m}"))) for l in j.get("results") or [] if l.get(f"rateValue{m}")]
            if dias:
                dia, v = max(dias)
                out[f"{ano}-{m:02d}"] = (f"{ano}-{m:02d}-{dia:02d}", v)
    return out


def indice_anbima(nome):
    out = {}
    for arq in sorted(DIR_ANBIMA.glob("*.json")):
        try:
            v = json.loads(arq.read_text(encoding="utf-8")).get("indices", {}).get(nome)
        except ValueError:
            continue
        if v:
            out[_mes(arq.stem)] = (arq.stem, v)   # um arquivo por fim de mês (o mais recente do mês vence)
    return out


def indice_sp500_brl(desde):
    sp, px = banco.fred("SP500", desde), banco.sgs(1, desde.year)   # banco da 4UM primeiro (FRED e PTAX)
    if sp and px is not None and len(px):
        ptax = {i.strftime("%Y-%m-%d"): float(v) for i, v in px.items()}
        out = {}
        for d in sorted(set(sp) & set(ptax)):
            out[_mes(d)] = (d, sp[d] * ptax[d])
        return out
    chave = os.environ.get("FRED_API_KEY")
    if not chave:
        raise RuntimeError("FRED_API_KEY não configurada (o S&P 500 vem do FRED)")
    obs = requests.get(URL_FRED, params={"series_id": "SP500", "api_key": chave, "file_type": "json",
                                         "observation_start": desde.isoformat()}, timeout=60).json()["observations"]
    sp = {o["date"]: float(o["value"]) for o in obs if o["value"] not in (".", "")}
    px = requests.get(URL_PTAX, params={"formato": "json", "dataInicial": desde.strftime("%d/%m/%Y"),
                                        "dataFinal": date.today().strftime("%d/%m/%Y")}, timeout=60).json()
    ptax = {datetime.strptime(p["data"], "%d/%m/%Y").date().isoformat(): float(p["valor"]) for p in px}
    out = {}
    for d in sorted(set(sp) & set(ptax)):   # último dia do mês com os dois
        out[_mes(d)] = (d, sp[d] * ptax[d])
    return out


# ---------------- medidas ----------------
def _retornos(serie):
    """serie: [(AAAA-MM, valor)] ordenada -> {AAAA-MM: retorno do mês} (só meses consecutivos)."""
    out = {}
    for (m0, v0), (m1, v1) in zip(serie, serie[1:]):
        a0, b0 = map(int, m0.split("-"))
        a1, b1 = map(int, m1.split("-"))
        if (a1 * 12 + b1) - (a0 * 12 + b0) == 1 and v0:
            out[m1] = v1 / v0 - 1
    return out


def _acum(rets, meses):
    if len(rets) < meses:
        return None
    return math.prod(1 + r for r in rets[-meses:]) - 1


def _te(dif):
    if len(dif) < 6:
        return None
    m = sum(dif) / len(dif)
    return math.sqrt(sum((x - m) ** 2 for x in dif) / (len(dif) - 1)) * math.sqrt(12)


def medidas(cotas, indice):
    fim_mes = {}
    for c in cotas:
        fim_mes[_mes(c["data"])] = c["cota"]   # último informe do mês
    ultimo_mes = _mes(cotas[-1]["data"]) if cotas else None
    # mês corrente incompleto fica fora das medidas mensais
    hoje = date.today().strftime("%Y-%m")
    serie_etf = sorted((m, v) for m, v in fim_mes.items() if m < hoje)
    re_etf = _retornos(serie_etf)
    re_idx = _retornos(sorted((m, v[1]) for m, v in indice.items() if m < hoje)) if indice else {}
    meses = sorted(set(re_etf) & set(re_idx)) if indice else sorted(re_etf)
    E = [re_etf[m] for m in meses]
    I = [re_idx[m] for m in meses] if indice else []
    dif = [e - i for e, i in zip(E, I)]
    ano = str(date.today().year if (meses and meses[-1].startswith(str(date.today().year))) else (int(meses[-1][:4]) if meses else 0))
    no_ano = [k for k, m in enumerate(meses) if m.startswith(ano)]
    acum_ano = lambda xs: math.prod(1 + xs[k] for k in no_ano) - 1 if no_ano else None
    # janelas só com meses seguidos (um mês faltando na cota ou no índice deixa a janela sem valor)
    seguidos = lambda n: len(meses) >= n and (lambda a, b: (b[0] * 12 + b[1]) - (a[0] * 12 + a[1]) == n - 1)(
        tuple(map(int, meses[-n].split("-"))), tuple(map(int, meses[-1].split("-"))))
    out = {"ultimo_mes": meses[-1] if meses else None, "meses": meses, "etf_mensal": [round(x, 6) for x in E],
           "indice_mensal": [round(x, 6) for x in I], "ultima_cota_em": cotas[-1]["data"] if cotas else None, "mes_cota": ultimo_mes}
    for nome, f in (("mes", lambda x: x[-1] if x else None), ("ano", acum_ano), ("m12", lambda x: _acum(x, 12) if seguidos(12) else None),
                    ("m24", lambda x: _acum(x, 24) if seguidos(24) else None), ("m36", lambda x: _acum(x, 36) if seguidos(36) else None)):
        e, i = f(E), (f(I) if indice else None)
        out[nome] = {"etf": e, "indice": i, "dif": e - i if e is not None and i is not None else None}
    out["te12"] = _te(dif[-12:]) if seguidos(12) else None
    out["te36"] = _te(dif[-36:]) if seguidos(36) else None
    out["n_meses"] = len(meses)
    return out


def gerar(forcar=False):
    from pipeline import fundosnet as fn
    from pipeline.etf_fichas import corte_mensal
    # atualização mensal (12º dia útil): mantém o arquivo se já foi gerado depois do último corte e a lista não mudou
    if SAIDA.exists() and not forcar:
        try:
            atual = json.loads(SAIDA.read_text(encoding="utf-8"))
            from pipeline.etfs import codigos_monitorados as _cm
            from pipeline.monitoramento import ler_lista as _ll
            if atual.get("gerado_em", "")[:10] >= corte_mensal().isoformat() and set(atual.get("etfs", {})) == set(_cm({x["cnpj"] for x in _ll()})):
                return {"mantido": True, "gerado_em": atual["gerado_em"]}
        except Exception:
            pass
    from pipeline.etfs import codigos_monitorados
    from pipeline.monitoramento import ler_lista
    etfs = codigos_monitorados({x["cnpj"] for x in ler_lista()})
    s = fn._sessao()
    desde = date(2005, 1, 1)   # índices desde antes do ETF mais antigo: o gráfico vai desde o início de cada ETF
    cache_idx, saida, avisos = {}, {}, {}
    for cnpj, (sigla, _tipo) in sorted(etfs.items(), key=lambda x: x[1][0]):
        nome_idx, fonte, cod = INDICES.get(sigla, (None, None, "índice de referência ainda não mapeado no painel"))
        item = {"sigla": sigla, "indice": nome_idx, "fonte_indice": {"b3": "B3", "anbima": "ANBIMA", "anbima_banco": "ANBIMA (banco da 4UM)", "sp500_brl": "FRED (S&P 500) × Banco Central (PTAX)"}.get(fonte)}
        try:
            cotas = cotas_etf(s, cnpj)
        except Exception as e:
            avisos[sigla] = f"cotas: {e!r}"[:200]
            cotas = []
        indice, pendente = None, None
        if fonte:
            chave = (fonte, cod)
            try:
                if chave not in cache_idx:
                    cache_idx[chave] = (indice_b3(cod, desde) if fonte == "b3" else indice_anbima(cod) if fonte == "anbima"
                                           else (banco.anbima_indice(cod, desde) or indice_anbima(cod) or None) if fonte == "anbima_banco"
                                           else indice_sp500_brl(desde))   # sem o banco (nuvem): IMA-B pelas páginas da ANBIMA, desde 2019
                indice = cache_idx[chave]
            except Exception as e:
                pendente = f"índice indisponível nesta atualização: {e}"[:200]
        else:
            pendente = f"sem série aberta do índice: {cod}"
        item.update(medidas(cotas, indice) if cotas else {})
        if cotas:
            u = cotas[-1]
            item["atual"] = {k: u[k] for k in ("data", "cota", "pl", "cotistas")}
        item["pendente_indice"] = pendente
        saida[cnpj] = item
    # liquidez na B3 (COTAHIST no banco da 4UM): último fechamento e volume médio diário em 21 pregões
    liq = banco.liquidez_b3([f"{x['sigla']}11" for x in saida.values()])
    for x in saida.values():
        if f"{x['sigla']}11" in liq:
            x["mercado"] = liq[f"{x['sigla']}11"]
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps({"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "etfs": saida, "avisos": avisos},
                                ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"n": len(saida), "avisos": avisos}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
