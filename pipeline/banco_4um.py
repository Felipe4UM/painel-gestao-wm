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


# ---------- Cópias por fonte (fiscal, comex, IF.data, Tesouro Direto, internacional...) ----------
# Cada pipeline exporta o que usa para data/banco_4um/<nome>.json(.gz) numa função exportar_banco(), chamada por
# pipeline.comite_4um com a VPN; na atualização diária (GitHub Actions, sem banco) o pipeline lê essa cópia com
# copia(nome) e a fonte pública só completa o que for mais novo que a exportação (ou substitui tudo, se não houver cópia).

DIR_COPIAS = RAIZ / "data" / "banco_4um"


def consultar(sql, database="4UM_MERCADO"):
    """Consulta ao banco da 4UM (só na exportação, com a VPN)."""
    from src.db import consultar as _consultar
    return _consultar(sql, database)


def _arquivo(nome):
    for arq in (DIR_COPIAS / f"{nome}.json.gz", DIR_COPIAS / f"{nome}.json"):
        if arq.exists():
            return arq
    return None


def salvar(nome, dados, compactar=False):
    """Grava a cópia (com gerado_em). compactar=True para arquivos grandes (.json.gz)."""
    import gzip
    from datetime import datetime
    (DIR_COPIAS / nome).parent.mkdir(parents=True, exist_ok=True)  # o nome pode ter subpasta ("ifdata/202606")
    pacote = {"gerado_em": datetime.now().isoformat(timespec="minutes"), "dados": dados}
    texto = json.dumps(pacote, ensure_ascii=False, separators=(",", ":"))
    outro = DIR_COPIAS / (f"{nome}.json" if compactar else f"{nome}.json.gz")
    if outro.exists():
        outro.unlink()
    if compactar:
        arq = DIR_COPIAS / f"{nome}.json.gz"
        with gzip.open(arq, "wt", encoding="utf-8", compresslevel=9) as f:
            f.write(texto)
    else:
        arq = DIR_COPIAS / f"{nome}.json"
        arq.write_text(texto, encoding="utf-8")
    copia.cache_clear()
    return arq


@lru_cache(maxsize=None)
def copia(nome):
    """{'gerado_em': ..., 'dados': ...} da cópia exportada, ou None."""
    import gzip
    arq = _arquivo(nome)
    if arq is None:
        return None
    try:
        if arq.suffix == ".gz":
            with gzip.open(arq, "rt", encoding="utf-8") as f:
                return json.load(f)
        return json.loads(arq.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def serie_json(s, casas=6):
    """pd.Series -> {'datas', 'valores'} (para gravar na cópia)."""
    s = s.dropna().sort_index()
    return {"datas": [d.strftime("%Y-%m-%d") for d in pd.to_datetime(s.index)],
            "valores": [float(f"{float(v):.{casas}g}") for v in s.values]}


def serie_de_json(d):
    """{'datas', 'valores'} -> pd.Series (ou None)."""
    if not d or not d.get("datas"):
        return None
    return pd.Series(d["valores"], index=pd.to_datetime(d["datas"]), dtype=float)


def completar(banco, publica):
    """Banco nas datas que ele cobre; a pública completa antes e depois (qualquer uma pode ser None)."""
    if banco is None or banco.empty:
        return publica
    if publica is None or publica.empty:
        return banco
    return pd.concat([publica[publica.index < banco.index[0]], banco, publica[publica.index > banco.index[-1]]])
