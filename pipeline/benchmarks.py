"""
Produtos › Fundos: benchmarks mensais que ainda não estavam no painel, para comparar a rentabilidade dos fundos.

- Ibovespa e Índice Small Cap (SMLL): B3, fechamento do último dia útil de cada mês (estatísticas do índice).
CDI, IPCA e índices ANBIMA já vêm de site/dados/indices_rf.json (pipeline/indices_rf.py).

Saída: site/dados/benchmarks.json  {gerado_em, fonte, meses, retornos: {IBOV: [...], SMLL: [...]}}
Uso: py -m pipeline.benchmarks
"""

import json
from datetime import date, datetime

from pipeline import DIR_DADOS_SITE
from pipeline.etf_desempenho import FUSO_BR, _retornos, indice_b3

SAIDA = DIR_DADOS_SITE / "benchmarks.json"
INICIO = date(2015, 12, 1)
INDICES = {"IBOV": "Ibovespa", "SMLL": "Índice Small Cap", "IFIX": "IFIX"}


def gerar():
    hoje = date.today().strftime("%Y-%m")
    rets = {}
    for cod in INDICES:
        serie = indice_b3(cod, INICIO)
        rets[cod] = _retornos(sorted((m, v[1]) for m, v in serie.items() if m < hoje))
    meses = sorted(set().union(*rets.values()))
    saida = {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "fonte": "B3 (estatísticas diárias dos índices)",
             "nomes": INDICES, "meses": meses, "retornos": {k: [round(r[m], 6) if m in r else None for m in meses] for k, r in rets.items()}}
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False), encoding="utf-8")
    return {"meses": len(meses), "ultimo": meses[-1] if meses else None}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
