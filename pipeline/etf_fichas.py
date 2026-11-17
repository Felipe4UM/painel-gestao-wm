"""
Produtos › Fundos líquidos › ETFs: ficha de cada ETF listado na B3 (sem tracking error, que fica só para os monitorados).

- Cota, patrimônio, cotistas, criação e resgate: informes diários do Fundos.NET (fim de cada mês dos últimos 37 meses e o
  mais recente), lidos por pipeline.etf_desempenho.cotas_etf (mesmos arquivos em data/raw/fundosnet/{cnpj}).
- Rentabilidade da cota patrimonial (último mês, ano, 12, 24 e 36 meses), sem índice de referência.
- Documentos entregues no Fundos.NET (lista com link; sem informes diários e balancetes).

Por enquanto roda só para os ETFs de EXEMPLO; para todos, chamar gerar(todos=True) (primeira carga longa: ~36 informes por ETF).

Saída: site/dados/etfs/f/{cnpj}.json.gz
Uso: py -m pipeline.etf_fichas [--todos]
"""

import gzip
import json
import sys
from datetime import datetime

from pipeline import DIR_DADOS_SITE
from pipeline.etf_desempenho import FUSO_BR, cotas_etf, medidas

DIR_SAIDA = DIR_DADOS_SITE / "etfs" / "f"
EXEMPLO = ["34606480000150"]   # BBOV11 (BB ETF Ibovespa)


def _ficha(s, cnpj):
    from pipeline import fundosnet as fn
    cotas = cotas_etf(s, cnpj)
    out = {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "fonte": "Fundos.NET"}
    if cotas:
        out.update({k: v for k, v in medidas(cotas, None).items() if k not in ("indice_mensal", "te12", "te36")})
        out["atual"] = {k: cotas[-1][k] for k in ("data", "cota", "pl", "cotistas")}
        # fim de cada mês: patrimônio e cotistas; criação/resgate só do dia do informe (não é o total do mês)
        out["serie"] = {"datas": [c["data"] for c in cotas], "pl": [c["pl"] for c in cotas], "cotistas": [c["cotistas"] for c in cotas]}
    docs = [d for d in fn._listar(s, cnpj) if fn._nome_tipo(d) not in ("Informe Diário", "Balancete")]
    docs.sort(key=fn._data, reverse=True)
    out["documentos"] = [{"id": d["id"], "categoria": d.get("categoriaDocumento"), "tipo": fn._nome_tipo(d),
                          "especie": (d.get("especieDocumento") or "").strip() or None, "referencia": d.get("dataReferencia"),
                          "entrega": d.get("dataEntrega"), "link": f"{fn.BASE}exibirDocumento?id={d['id']}&cvm=true"} for d in docs]
    return out


def gerar(todos=False):
    from pipeline import fundosnet as fn
    if todos:
        idx = json.loads(gzip.open(DIR_DADOS_SITE / "etfs" / "indice.json.gz").read())
        cnpjs = [f[0] for f in idx["fundos"]]
    else:
        cnpjs = EXEMPLO
    DIR_SAIDA.mkdir(parents=True, exist_ok=True)
    s = fn._sessao()
    ok, avisos = 0, {}
    for c in cnpjs:
        try:
            dados = _ficha(s, c)
            with gzip.open(DIR_SAIDA / f"{c}.json.gz", "wt", encoding="utf-8") as f:
                json.dump(dados, f, ensure_ascii=False)
            ok += 1
        except Exception as e:
            avisos[c] = repr(e)[:200]
    return {"etfs": ok, "avisos": avisos}


if __name__ == "__main__":
    print(json.dumps(gerar("--todos" in sys.argv), ensure_ascii=False))
