"""
Comitê de Alocação — séries que vêm do banco de dados da 4UM (SQL Server, rede interna; precisa da VPN).

O GitHub Actions não alcança o banco: este script roda no computador de alguém da 4UM, grava
data/banco_4um/comite.json (versionado no repositório) e a atualização diária (pipeline.comite) usa esse
arquivo no lugar das fontes abertas aproximadas. Também atualiza na hora o site/dados/comite.json local.

- ETTJ da ANBIMA (4UM_ANBIMA.dbo.CURVAS_JUROS_ETTJ): taxas prefixada, real (IPCA+) e implícita nos vértices
  de 252, 504, 1260, 2268 e 2520 dias úteis — a mesma curva do Power BI (no lugar da interpolação do Tesouro Direto).
- Debêntures da ANBIMA (4UM_ANBIMA.dbo.DEBENTURES e TITULOS_PUBLICOS): mediana do spread sobre o CDI (DI+) e do
  spread sobre a NTN-B de referência (IPCA+ incentivadas, Lei 12.431) e da duration, no fim de cada mês — no lugar do
  IDEX-CDI e do IDEX-Infra (JGP), que usam pesos e critérios de seleção próprios.
- Ipeadata guardado no banco (4UM_MERCADO.ipea.raw_indices_ipea): Novo Caged dessazonalizado e expectativa de
  IPCA de 6 meses (o site do Ipeadata costuma não responder).
- Ibovespa oficial da B3 (4UM_MERCADO.dbo.vw_indices_diarios_all), no lugar do Yahoo Finance.

A conexão usa o plugin 4um-wealth (credenciais e driver já configurados por /4um-wealth:configurar).
Uso (na raiz do repositório, com a VPN ligada):
    "%LOCALAPPDATA%\\4um-wealth\\venv\\Scripts\\python.exe" -m pipeline.comite_4um
"""

import importlib.util
import json
import os
import sys
from datetime import datetime
from pathlib import Path

import pandas as pd

from pipeline import DIR_DADOS_SITE, RAIZ

ARQ = RAIZ / "data" / "banco_4um" / "comite.json"
PLUGIN = Path(os.environ.get("LOCALAPPDATA", "")) / "4um-wealth" / "plugin-src"
VERTICES = (252, 504, 1260, 2268, 2520)
FORA_IDEX = r"RAIZEN|RAÍZEN|LIGHT"  # o Power BI mostra a mediana com e sem esses emissores


def _banco():
    """DB do plugin 4um-wealth, carregado com outro nome (o repositório também tem um pacote 'src')."""
    pacote = PLUGIN / "src"
    if not (pacote / "db.py").exists():
        raise RuntimeError(f"plugin 4um-wealth não encontrado em {PLUGIN}: rode /4um-wealth:configurar")
    spec = importlib.util.spec_from_file_location("src_4um", pacote / "__init__.py", submodule_search_locations=[str(pacote)])
    modulo = importlib.util.module_from_spec(spec)
    sys.modules["src_4um"] = modulo
    spec.loader.exec_module(modulo)  # carrega o .env do plugin
    from src_4um.db import DB  # noqa: E402
    return DB("4UM_ANBIMA")


def _serie(s, nome, fonte, codigo, casas=4):
    s = s.dropna().sort_index()
    return {"nome": nome, "fonte": fonte, "codigo": codigo, "datas": [d.strftime("%Y-%m-%d") for d in s.index],
            "valores": [round(float(v), casas) for v in s.values]}


def _semanal(s):
    """Último dia útil de cada semana (o arquivo fica leve; os gráficos são de anos)."""
    s = s.dropna().sort_index()
    return s.groupby(s.index.to_period("W-FRI")).tail(1)


def ettj(db):
    df = db.executar_query(
        "SELECT data_referencia, vertice_du, taxa_prefixadas, taxa_ipca, taxa_implicita FROM dbo.CURVAS_JUROS_ETTJ "
        f"WHERE vertice_du IN ({','.join(map(str, VERTICES))})", database="4UM_ANBIMA")
    df["data_referencia"] = pd.to_datetime(df["data_referencia"])
    saida = {}
    for du, g in df.groupby("vertice_du"):
        g = g.set_index("data_referencia").sort_index()
        for coluna, tipo, nome in (("taxa_prefixadas", "PRE", "prefixada"), ("taxa_ipca", "IPCA", "real (IPCA+)"),
                                   ("taxa_implicita", "IMPLICITA", "inflação implícita")):
            saida[f"ANB_{tipo}_{du}"] = _serie(_semanal(g[coluna].astype(float)), f"ETTJ ANBIMA — {nome}, {du} dias úteis",
                                               "ANBIMA (banco 4UM)", f"CURVAS_JUROS_ETTJ {du}")
    return saida


def debentures(db):
    """Mediana mensal (último dia útil do mês) das debêntures precificadas pela ANBIMA.

    CDI+: taxa indicativa (spread sobre o CDI). Infra: incentivadas (Lei 12.431; no histórico, o "(*)" no nome do
    emissor) com spread = taxa indicativa − taxa indicativa da NTN-B de referência no mesmo dia, em bps."""
    df = db.executar_query("""
        WITH fim_mes AS (SELECT MAX(data_referencia) AS d FROM dbo.DEBENTURES GROUP BY YEAR(data_referencia), MONTH(data_referencia))
        SELECT d.data_referencia, d.grupo, d.codigo_ativo, d.emissor, d.taxa_indicativa, d.duration,
               d.taxa_indicativa - t.taxa_indicativa AS spread_ntnb
        FROM dbo.DEBENTURES d
        LEFT JOIN dbo.TITULOS_PUBLICOS t ON t.tipo_titulo = 'NTN-B' AND t.data_referencia = d.data_referencia
                                         AND t.data_vencimento = d.referencia_ntnb
        WHERE d.data_referencia IN (SELECT d FROM fim_mes) AND d.taxa_indicativa IS NOT NULL
          AND (d.grupo = 'DI SPREAD' OR (d.grupo = 'IPCA SPREAD' AND (d.lei_12431 = 'SIM' OR d.emissor LIKE '%(*)%')))""",
                           database="4UM_ANBIMA")
    df = df.drop_duplicates(["data_referencia", "codigo_ativo"])  # a tabela repete o papel quando a ANBIMA retifica
    df["data_referencia"] = pd.to_datetime(df["data_referencia"]).dt.to_period("M").dt.to_timestamp()  # 1º dia do mês
    for c in ("taxa_indicativa", "spread_ntnb", "duration"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    df["fora"] = df["emissor"].fillna("").str.upper().str.contains(FORA_IDEX, regex=True)
    saida = {}
    for prefixo, grupo, campo, escala, unidade in (("CDI", "DI SPREAD", "taxa_indicativa", 1, "% a.a. sobre o CDI"),
                                                   ("INFRA", "IPCA SPREAD", "spread_ntnb", 100, "bps sobre a NTN-B")):
        g = df[(df["grupo"] == grupo) & df[campo].notna()]
        fonte, cod = "ANBIMA, debêntures (banco 4UM)", f"DEBENTURES {grupo}"
        saida[f"DEB_{prefixo}_SPREAD"] = _serie(g.groupby("data_referencia")[campo].median() * escala,
                                                f"Mediana do spread — {unidade}", fonte, cod, 3)
        saida[f"DEB_{prefixo}_SPREAD_EX"] = _serie(g[~g["fora"]].groupby("data_referencia")[campo].median() * escala,
                                                   f"Mediana do spread sem Raízen e Light — {unidade}", fonte, cod, 3)
        saida[f"DEB_{prefixo}_DURATION"] = _serie(g.groupby("data_referencia")["duration"].median() / 252,
                                                  "Mediana da duration (anos)", fonte, cod, 2)
        saida[f"DEB_{prefixo}_N"] = _serie(g.groupby("data_referencia")[campo].count(), "Número de debêntures", fonte, cod, 0)
    return saida


def ipea(db):
    df = db.executar_query("SELECT indice, data, valor FROM ipea.raw_indices_ipea "
                           "WHERE indice IN ('CAGED12_SALDONAJU12', 'BM12_IPCAEXP612')", database="4UM_MERCADO")
    df["data"] = pd.to_datetime(df["data"])
    nomes = {"CAGED12_SALDONAJU12": "Novo Caged — saldo dessazonalizado (Ipea)",
             "BM12_IPCAEXP612": "Expectativa de IPCA 6 meses (Ipea, a partir do Focus)"}
    return {k: _serie(g.set_index("data")["valor"].astype(float), nomes[k], "Ipeadata (banco 4UM)", k)
            for k, g in df.groupby("indice")}


def ibovespa(db):
    df = db.executar_query("SELECT data, cota FROM dbo.vw_indices_diarios_all WHERE indice = 'IBOVESPA' AND origem = 'B3' "
                           "AND data >= DATEADD(year, -6, GETDATE())", database="4UM_MERCADO")
    s = df.set_index(pd.to_datetime(df["data"]))["cota"].astype(float)
    return {"B3_IBOV": _serie(s, "Ibovespa (pontos)", "B3 (banco 4UM)", "IBOVESPA", 2)}


def gerar():
    db = _banco()
    series, falhas = {}, []
    for nome, func in (("ETTJ", ettj), ("Debêntures", debentures), ("Ipeadata", ipea), ("Ibovespa", ibovespa)):
        try:
            series.update(func(db))
        except Exception as e:  # uma parte fora não derruba as outras
            falhas.append(f"{nome}: {e}"[:200])
    if not series:
        raise RuntimeError("nada lido do banco da 4UM: " + "; ".join(falhas))
    ARQ.parent.mkdir(parents=True, exist_ok=True)
    pacote = {"gerado_em": datetime.now().isoformat(timespec="minutes"), "series": series, "falhas": falhas}
    ARQ.write_text(json.dumps(pacote, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    # o painel local já mostra os dados novos, sem esperar a atualização diária
    site = DIR_DADOS_SITE / "comite.json"
    if site.exists():
        from pipeline.comite import aplicar_banco_4um
        j = json.loads(site.read_text(encoding="utf-8"))
        aplicar_banco_4um(j, pacote)
        site.write_text(json.dumps(j, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ banco 4UM: {len(series)} séries em {ARQ.relative_to(RAIZ)}")
    for f in falhas:
        print("   ⚠️", f)
    return ARQ


if __name__ == "__main__":
    gerar()
