"""
Séries guardadas no banco de dados da 4UM, exportadas por pipeline.comite_4um para data/banco_4um/series.json
(o GitHub Actions não alcança o banco). Os downloads do painel (SGS do Banco Central, FRED, BLS) passam por
sobrepor(): o banco vale nas datas que ele cobre e a fonte pública completa antes (histórico) e depois (dado mais
novo que a exportação). Sem o arquivo, nada muda.
"""

import json
from functools import lru_cache

import pandas as pd

from pipeline import RAIZ

ARQ_SERIES = RAIZ / "data" / "banco_4um" / "series.json"


@lru_cache(maxsize=1)
def _pacote():
    try:
        return json.loads(ARQ_SERIES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def serie(origem, codigo):
    """Série do banco (origem: 'sgs', 'fred' ou 'bls') ou None."""
    s = _pacote().get(origem, {}).get(str(codigo))
    if not s or not s.get("datas"):
        return None
    return pd.Series(s["valores"], index=pd.to_datetime(s["datas"]), dtype=float)


def sobrepor(origem, codigo, publica):
    """Banco nas datas que ele cobre; a série pública (pode ser None ou vazia) completa antes e depois."""
    banco = serie(origem, codigo)
    if banco is None:
        return publica
    if publica is None or publica.empty:
        return banco
    return pd.concat([publica[publica.index < banco.index[0]], banco, publica[publica.index > banco.index[-1]]])


def focus(indicador):
    """Focus do banco ({ano: pd.Series da mediana diária}) para o indicador do BC ('IPCA', 'Selic', ...), ou {}."""
    return {ano: pd.Series(s["valores"], index=pd.to_datetime(s["datas"]), dtype=float)
            for ano, s in _pacote().get("focus", {}).get(indicador, {}).items() if s.get("datas")}


def exportado_em():
    return _pacote().get("gerado_em")
