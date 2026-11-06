"""
Produtos › Fundos estruturados: ticker (código de negociação na B3) de cada fundo listado — FII, FIDC, FIP, Fiagro e FI-Infra.
Fonte: B3, fundos listados (a mesma das páginas https://www.b3.com.br/.../fundos-de-investimentos/).
São ~650 consultas (uma por fundo): a lista é refeita no máximo uma vez por semana.

Saída: site/dados/estruturados/tickers.json  ({cnpj: ticker})
Uso: py -m pipeline.tickers_fundos [--forcar]
"""

import json
import re
import sys
from datetime import datetime, timedelta

import requests

from pipeline import DIR_DADOS_SITE, b3fundos

SAIDA = DIR_DADOS_SITE / "estruturados" / "tickers.json"
TIPOS = ("FII", "FIDC", "FIP", "FIAGRO", "FIAGRO-FII", "FIAGRO-FIDC", "FIAGRO-FIP", "FI-INFRA")


def _lista(s, tipo):
    out, pg = [], 1
    while True:
        j = b3fundos._pedir(s, "GET", b3fundos.BASE + "GetListFunds/" + b3fundos._b64(
            {"language": "pt-br", "typeFund": tipo, "pageNumber": pg, "pageSize": 100}))
        out += j.get("results") or []
        if not j.get("results") or pg >= ((j.get("page") or {}).get("totalPages") or 1):
            return out
        pg += 1


def gerar(forcar=False):
    if not forcar and SAIDA.exists():
        atual = json.loads(SAIDA.read_text(encoding="utf-8"))
        if datetime.fromisoformat(atual["gerado_em"]) > datetime.now() - timedelta(days=7):
            return {"n": len(atual["tickers"]), "pulado": "atualizado há menos de 7 dias"}
    s = requests.Session()
    s.headers.update(b3fundos.H)
    tickers, falhas = {}, 0
    for tipo in TIPOS:
        try:
            fundos = _lista(s, tipo)
        except Exception as e:
            print(f"  {tipo}: {e!r}"[:200], flush=True)
            continue
        for f in fundos:
            try:
                d = b3fundos._pedir(s, "GET", b3fundos.BASE + "GetDetailFund/" + b3fundos._b64(
                    {"language": "pt-br", "idFNET": str(f.get("id") or ""), "idCEM": f["acronym"], "typeFund": tipo}))
            except Exception:
                falhas += 1
                continue
            cnpj = re.sub(r"\D", "", d.get("cnpj") or "")
            if cnpj:
                tickers[cnpj.zfill(14)] = (d.get("tradingCode") or f"{f['acronym']}11").split()[0]
        print(f"  {tipo}: {len(fundos)} fundos", flush=True)
    if not tickers:
        raise RuntimeError("B3 sem fundos listados")
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps({"gerado_em": datetime.now().isoformat(timespec="minutes"), "falhas": falhas, "tickers": tickers},
                                ensure_ascii=False), encoding="utf-8")
    return {"n": len(tickers), "falhas": falhas}


if __name__ == "__main__":
    print(json.dumps(gerar("--forcar" in sys.argv), ensure_ascii=False))
