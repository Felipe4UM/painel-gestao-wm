"""
Produtos › Monitoramento: base dos ETFs listados na B3 (renda variável e renda fixa), para que possam entrar na lista de
monitoramento. A CVM classifica os ETFs como Fundos de Índice (CLASSES FIIM) e não publica para eles o informe diário
nem a carteira dos fundos comuns, por isso eles ficam fora da pesquisa de fundos (pipeline/fundos.py).

- lista os ETFs da B3 (tipos ETF e ETF-RF) e, de cada um, o detalhe: CNPJ, código de negociação, administrador e
  quantidade de cotas;
- o detalhe de cada ETF (cadastro) fica guardado por 90 dias (atualização trimestral) (data/pipeline/etfs/detalhes.json): só os ETFs novos ou vencidos são
  consultados de novo.

Os documentos dos ETFs monitorados vêm da B3 pelo mesmo caminho dos FI-Infras listados (pipeline/fundosnet.py e
pipeline/b3fundos.py).

Saída: site/dados/etfs/indice.json.gz (mesmo formato das outras bases: meta.colunas + fundos)
Uso: py -m pipeline.etfs
"""

import json
import re
from datetime import datetime, timedelta, timezone

import requests

from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO
from pipeline import b3fundos
from pipeline.fundos import _gravar_gz

SAIDA = DIR_DADOS_SITE / "etfs" / "indice.json.gz"
ARQ_DETALHES = DIR_INTERMEDIARIO / "etfs" / "detalhes.json"
FUSO_BR = timezone(timedelta(hours=-3))
TIPOS = {"ETF": "ETF de renda variável", "ETF-RF": "ETF de renda fixa"}
VALIDADE = timedelta(days=90)
COLUNAS = ["cnpj", "nome", "codigo", "tipo", "administrador", "cotas", "id_b3", "sigla"]


def _lista(s, tipo):
    out, pg = [], 1
    while True:
        j = b3fundos._pedir(s, "GET", b3fundos.BASE + "GetListFunds/" + b3fundos._b64(
            {"language": "pt-br", "typeFund": tipo, "pageNumber": pg, "pageSize": 20}))
        out += j.get("results") or []
        if not j.get("results") or pg >= ((j.get("page") or {}).get("totalPages") or 1):
            return out
        pg += 1


def _cotas(t):
    t = re.sub(r"\D", "", t or "")
    return int(t) if t else None


def gerar():
    try:
        cache = json.loads(ARQ_DETALHES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    agora = datetime.now(FUSO_BR)
    s = requests.Session()
    s.headers.update(b3fundos.H)
    linhas, falhas = [], []
    for tipo in TIPOS:
        for f in _lista(s, tipo):
            chave = f"{tipo}:{f['acronym']}"
            c = cache.get(chave)
            if not c or datetime.fromisoformat(c["lido_em"]) < agora - VALIDADE:
                try:
                    d = b3fundos._pedir(s, "GET", b3fundos.BASE + "GetDetailFund/" + b3fundos._b64(
                        {"language": "pt-br", "idFNET": f["id"], "idCEM": f["acronym"], "typeFund": tipo}))
                except requests.RequestException:
                    falhas.append(f["acronym"])
                    if not c:
                        continue
                    d = None
                if d is not None:
                    c = {"lido_em": agora.isoformat(timespec="minutes"), "cnpj": re.sub(r"\D", "", d.get("cnpj") or "").zfill(14) if d.get("cnpj") else None,
                         "codigo": d.get("tradingCode") or f"{f['acronym']}11", "administrador": d.get("positionManager"),
                         "cotas": _cotas(d.get("quotaCount")), "nome": d.get("fundName") or f.get("fundName")}
                    cache[chave] = c
            if c and c.get("cnpj"):
                linhas.append([c["cnpj"], (c.get("nome") or "").strip(), c["codigo"], tipo, c.get("administrador"), c.get("cotas"), f["id"], f["acronym"]])
    ARQ_DETALHES.parent.mkdir(parents=True, exist_ok=True)
    ARQ_DETALHES.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    if not linhas:
        raise RuntimeError("B3 sem ETFs na resposta")
    _gravar_gz(SAIDA, {"meta": {"colunas": COLUNAS, "tipos": TIPOS, "gerado_em": agora.isoformat(timespec="minutes"),
                                "fonte": "B3 — Fundos listados (ETF e ETF Renda Fixa)"}, "fundos": linhas})
    return {"n": len(linhas), "sem_resposta": falhas[:20]}


def codigos_monitorados(cnpjs):
    """{cnpj: (sigla na B3, tipo B3)} dos ETFs da lista, para buscar os documentos na B3."""
    try:
        import gzip
        d = json.loads(gzip.decompress(SAIDA.read_bytes()).decode("utf-8"))
    except (OSError, ValueError):
        return {}
    C = {c: i for i, c in enumerate(d["meta"]["colunas"])}
    return {l[C["cnpj"]]: (l[C["sigla"]], l[C["tipo"]]) for l in d["fundos"] if l[C["cnpj"]] in cnpjs}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
