"""
IPCA aberto em grupo → subgrupo → item → subitem, no último mês divulgado (Brasil › Inflação: mapa do IPCA).

- IBGE, SIDRA tabela 7060 (IPCA desde jan/2020): variação no mês (63), acumulada em 12 meses (2265) e peso (66) de
  todas as categorias (c315/all). A hierarquia sai do código no nome ("1101.Cereais" = item do subgrupo 11 do grupo 1).
  Os grupos já estão no Comitê (pipeline.comite); aqui entra o detalhe abaixo deles, só para o mês mais recente.

Se a coleta falhar, o arquivo anterior fica. Saída: site/dados/ipca_itens.json.
Uso: py -m pipeline.ipca_itens
"""

import json
from datetime import datetime

import requests

from pipeline import DIR_DADOS_SITE

ARQ = DIR_DADOS_SITE / "ipca_itens.json"
URL = "https://apisidra.ibge.gov.br/values/t/7060/n1/all/v/63,2265,66/p/last%201/c315/all"
VARIAVEIS = {"63": "mes", "2265": "m12", "66": "peso"}


def _numero(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def gerar():
    r = requests.get(URL, timeout=180)
    r.raise_for_status()
    linhas = r.json()[1:]
    if len(linhas) < 900:
        raise RuntimeError(f"SIDRA 7060: só {len(linhas)} linhas")
    periodo = linhas[0]["D3C"]  # 202610
    cats = {}
    for l in linhas:
        nome = l["D4N"]
        cod, _, rotulo = nome.partition(".")
        if not rotulo or not cod.isdigit():  # "Índice geral"
            cod, rotulo = "0", nome
        c = cats.setdefault(cod, {"cod": cod, "nome": rotulo.strip()})
        c[VARIAVEIS[l["D2C"]]] = _numero(l["V"])
    # pai de cada nível pelo prefixo do código: subitem (7 díg.) → item (4) → subgrupo (2) → grupo (1)
    pai = {7: 4, 4: 2, 2: 1}
    nos = {cod: {**c, "filhos": []} for cod, c in cats.items() if cod != "0"}
    raiz = []
    for cod in sorted(nos):
        n = nos[cod]
        p = cod[:pai[len(cod)]] if len(cod) in pai else None
        (nos[p]["filhos"] if p in nos else raiz).append(n)
    for n in nos.values():
        if not n["filhos"]:
            del n["filhos"]
    geral = cats.get("0", {})
    saida = {"gerado_em": datetime.now().isoformat(timespec="minutes"), "mes": f"{periodo[:4]}-{periodo[4:]}-01",
             "fonte": "IBGE — IPCA, SIDRA tabela 7060", "geral": {k: geral.get(k) for k in ("mes", "m12", "peso")}, "grupos": raiz}
    ARQ.write_text(json.dumps(saida, ensure_ascii=False), encoding="utf-8")
    print(f"ipca_itens: {len(nos)} categorias, mês {saida['mes']}")
    return saida


if __name__ == "__main__":
    gerar()
