"""
Produtos › FI-Infra: histórico completo do informe diário da CVM (cota, patrimônio, cotistas, captação por mês) de todos os
FI-Infra listados, para os gráficos "desde o início" da página do fundo (Patrimônio e Rentabilidade).

Reaproveita a leitura do Monitoramento (pipeline.monitoramento._juntar), a partir de 2016 (os FI-Infra listados são de 2017 em diante).
Saída: site/dados/estruturados/fiinfra_h/{cnpj}.json.gz  {gerado_em, serie: {meses, c, p, n, l, a, r, inicio, fim, ret_total, ret_anual, queda}}
Uso: py -m pipeline.fiinfra_hist
"""

import gzip
import json
from datetime import datetime

from pipeline import DIR_DADOS_SITE
from pipeline import monitoramento as mon
from pipeline.fundos import FUSO_BR, _gravar_gz

SAIDA = DIR_DADOS_SITE / "estruturados" / "fiinfra_h"
INICIO = 2016


def _continuo(s):
    """Só o último trecho contínuo de meses (a CVM tem buracos em alguns fundos, ex.: KDIF11 de nov/17 a dez/21)."""
    ms = s["meses"]
    n = lambda m: int(m[:4]) * 12 + int(m[5:])  # noqa: E731
    cut = max([i for i in range(1, len(ms)) if n(ms[i]) - n(ms[i - 1]) > 1] or [0])
    if not cut:
        return s
    out = {k: (v[cut:] if isinstance(v, list) and len(v) == len(ms) else v) for k, v in s.items()}
    c = [x for x in out["c"] if x]
    out["inicio"] = f"{out['meses'][0]}-01"
    out["ret_total"] = c[-1] / c[0] - 1 if len(c) > 1 else None
    out["ret_anual"] = None
    out["queda"] = None
    out["corte"] = f"série da CVM interrompida antes de {out['meses'][0]}"
    return out


def gerar():
    fi = json.loads(gzip.decompress((DIR_DADOS_SITE / "estruturados" / "fiinfra.json.gz").read_bytes()).decode("utf-8"))["fundos"]
    cnpjs = {f["cnpj"] for f in fi}
    original = mon._diario.__code__
    # mesma conta do Monitoramento, só começando em 2016
    urls = [(f"{mon.DADOS}/FI/DOC/INF_DIARIO/DADOS/HIST/inf_diario_fi_{a}.zip", False) for a in range(INICIO, 2021)]
    urls += [(f"{mon.DADOS}/FI/DOC/INF_DIARIO/DADOS/inf_diario_fi_{am}.zip", mon._recente_mes(am)) for am in mon._meses_ate_hoje("202101")]
    juntar = mon._juntar
    mon._juntar = lambda _urls, c, filtro_membro=None: juntar(urls, c, filtro_membro)
    try:
        series = mon._diario(cnpjs)
    finally:
        mon._juntar = juntar
    assert mon._diario.__code__ is original
    SAIDA.mkdir(parents=True, exist_ok=True)
    gerado = datetime.now(FUSO_BR).isoformat(timespec="minutes")
    for c, s in series.items():
        s = _continuo(s)
        _gravar_gz(SAIDA / f"{c}.json.gz", {"gerado_em": gerado, "serie": s})
    return {"fundos": len(series), "de": len(cnpjs)}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
