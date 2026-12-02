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
- Séries do Banco Central (SGS), FRED e BLS guardadas no banco (4UM_MERCADO: bcb, fred e bls.raw_indices_*), em
  data/banco_4um/series.json: os downloads do painel inteiro usam o banco nas datas que ele cobre (pipeline.banco_4um),
  e o comitê marca essas séries como "banco 4UM" na fonte.

- DB_Wealth (processos internos do Power BI do comitê): medianas mensais do IDEX-CDI e do IDEX-Infra (etl.fato_idex),
  Questionário Pré-Copom (etl.QPC), ISM Services New Orders (etl.us_ism), PMIs da S&P Global do Brasil e dos EUA
  — composto, indústria e serviços (etl.pmi_br e etl.pmi_us), S&P/B3 Ibovespa VIX (etl.vix_bra) e prêmio
  de risco das ações (etl.erp). O login do plugin não lê esse banco: a conexão usa o login do Windows de quem roda.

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
ARQ_SERIES = RAIZ / "data" / "banco_4um" / "series.json"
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


# PIB do IBGE guardado no banco (schema sidra): valores encadeados sem ajuste (tabela 6612) e taxa contra o trimestre
# anterior com ajuste sazonal (tabela 5932, variável 6564). O IBGE não publica os componentes dessazonalizados em reais:
# o nível dessazonalizado (chave *_SA) é a taxa encadeada trimestre a trimestre, posta na escala dos valores encadeados
# (a soma do nível ajustado em todo o período bate com a soma dos valores sem ajuste). O PIB usa o índice de volume
# dessazonalizado (tabela 1621), com duas casas; as taxas dos componentes vêm com uma casa. Impostos não têm série
# dessazonalizada no IBGE: no painel entram como a diferença entre o PIB e os setores.
PIB_BANCO = {  # chave no painel: (valores encadeados no banco, taxa ou índice dessazonalizado no banco, nome)
    "PIB": ("PIB_VE", "PIB_VOLUME_SA", "PIB"),
    "PIB_AGRO": ("PIB_AGRO_VE", "TX_TRIM_AGROPECUARIA", "Agropecuária"),
    "PIB_INDUSTRIA": ("PIB_INDUSTRIA_VE", "TX_TRIM_INDUSTRIA", "Indústria"),
    "PIB_SERVICOS": ("PIB_SERVICOS_VE", "TX_TRIM_SERVICOS", "Serviços"),
    "PIB_IMPOSTOS": ("PIB_IMPOSTOS_VE", None, "Impostos"),
    "PIB_CONSUMO_FAMILIAS": ("PIB_CONSUMO_FAMILIAS_VE", "TX_TRIM_CONSUMO_PRIVADO", "Consumo das famílias"),
    "PIB_CONSUMO_GOVERNO": ("PIB_CONSUMO_GOVERNO_VE", "TX_TRIM_CONSUMO_PUBLICO", "Consumo do governo"),
    "PIB_FBCF": ("PIB_FBCF_VE", "TX_TRIM_FBCF", "Investimento — FBCF"),
    "PIB_EXPORTACOES": ("PIB_EXPORTACOES_VE", "TX_TRIM_EXPORTACOES", "Exportações"),
    "PIB_IMPORTACOES": ("PIB_IMPORTACOES_VE", "TX_TRIM_IMPORTACOES", "Importações"),
}


def pib(db):
    nomes = sorted({n for ve, tx, _ in PIB_BANCO.values() for n in (ve, tx) if n})
    df = db.executar_query("SELECT indice, data, valor_indice AS valor FROM sidra.raw_indices_sidra WHERE valor_indice IS NOT NULL AND indice IN ("
                           + ",".join(f"'{n}'" for n in nomes) + ")", database="4UM_MERCADO")
    df["data"] = pd.to_datetime(df["data"])
    s = {k: g.drop_duplicates("data", keep="last").set_index("data")["valor"].astype(float).sort_index() for k, g in df.groupby("indice")}
    saida = {}
    for chave, (ve, tx, nome) in PIB_BANCO.items():
        if ve not in s:
            continue
        saida[f"{chave}_VE"] = _serie(s[ve], f"{nome} (valores encadeados)", "IBGE, tabela 6612 (banco 4UM)", ve, 2)
        if tx not in s:
            continue
        # taxa contra o trimestre anterior vira índice (o 1º trimestre do banco não tem taxa: o índice começa no seguinte)
        indice = (1 + s[tx] / 100).cumprod() if tx.startswith("TX_") else s[tx]
        comum = indice.index.intersection(s[ve].index)
        nivel = indice * (s[ve][comum].sum() / indice[comum].sum())
        saida[f"{chave}_SA"] = _serie(nivel, f"{nome} (valores encadeados, com ajuste sazonal)",
                                      f"IBGE, tabelas {5932 if tx.startswith('TX_') else 1621} e 6612 (banco 4UM)", tx, 2)
    return saida


def ibovespa(db):
    df = db.executar_query("SELECT data, cota FROM dbo.vw_indices_diarios_all WHERE indice = 'IBOVESPA' AND origem = 'B3' "
                           "AND data >= DATEADD(year, -6, GETDATE())", database="4UM_MERCADO")
    s = df.set_index(pd.to_datetime(df["data"]))["cota"].astype(float)
    return {"B3_IBOV": _serie(s, "Ibovespa (pontos)", "B3 (banco 4UM)", "IBOVESPA", 2)}


def _wealth(sql):
    """DB_Wealth com o login do Windows de quem roda (o usuário do plugin não tem acesso a esse banco)."""
    import warnings
    import pyodbc
    servidor = os.environ.get("DB_SERVER", "tprb22018")
    with pyodbc.connect(f"DRIVER={{ODBC Driver 17 for SQL Server}};SERVER={servidor};DATABASE=DB_Wealth;"
                        "Trusted_Connection=yes;", timeout=30) as cn, warnings.catch_warnings():
        warnings.simplefilter("ignore")  # pandas avisa que prefere SQLAlchemy
        df = pd.read_sql(sql, cn)
    df["data"] = pd.to_datetime(df["data"])
    return df


def db_wealth(_db=None):
    df = _wealth("SELECT data, indice, valor FROM etl.fato_idex WHERE indice LIKE 'idex[_]%[_]mediana%' "
                 "UNION ALL SELECT data, indice, valor FROM etl.QPC "
                 "UNION ALL SELECT data, indice, valor FROM etl.us_ism "
                 "UNION ALL SELECT data, indice, valor FROM etl.pmi_br "
                 "UNION ALL SELECT data, indice, valor FROM etl.pmi_us "
                 "UNION ALL SELECT data, indice, valor FROM etl.vix_bra "
                 "UNION ALL SELECT data, indice, valor FROM etl.erp")
    fonte_idex = "IDEX da JGP, processo interno do Power BI (banco 4UM)"
    mapa = {  # índice no banco -> chave, nome, fonte, escala, casas
        "idex_cdi_mediana_spread": ("IDEX_CDI_SPREAD", "IDEX-CDI — mediana do spread (% a.a. sobre o CDI)", fonte_idex, 100, 3),
        "idex_cdi_mediana_spread_ex_raizen_light": ("IDEX_CDI_SPREAD_EX", "IDEX-CDI sem Raízen e Light — mediana do spread", fonte_idex, 100, 3),
        "idex_cdi_mediana_duration": ("IDEX_CDI_DURATION", "IDEX-CDI — mediana da duration (anos)", fonte_idex, 1, 2),
        "idex_infra_mediana_spread": ("IDEX_INFRA_SPREAD", "IDEX-Infra — mediana do spread (bps sobre a NTN-B)", fonte_idex, 1, 1),
        "idex_infra_mediana_spread_ex_raizen_light": ("IDEX_INFRA_SPREAD_EX", "IDEX-Infra sem Raízen e Light — mediana do spread", fonte_idex, 1, 1),
        "idex_infra_mediana_duration": ("IDEX_INFRA_DURATION", "IDEX-Infra — mediana da duration (anos)", fonte_idex, 1, 2),
        "QPC_melhorou": ("QPC_MELHOROU", "Pré-Copom: melhorou (% das respostas)", "Questionário Pré-Copom do Banco Central (banco 4UM)", 1, 1),
        "QPC_sem_melhora": ("QPC_SEM_MELHORA", "Pré-Copom: sem mudança (% das respostas)", "Questionário Pré-Copom do Banco Central (banco 4UM)", 1, 1),
        "QPC_Piorou": ("QPC_PIOROU", "Pré-Copom: piorou (% das respostas)", "Questionário Pré-Copom do Banco Central (banco 4UM)", 1, 1),
        "QPC_N_Resposta": ("QPC_N", "Pré-Copom: número de respostas", "Questionário Pré-Copom do Banco Central (banco 4UM)", 1, 0),
        "US_ISM": ("US_ISM_SERV_NO", "ISM Services — novos pedidos", "ISM, processo interno do Power BI (banco 4UM)", 1, 1),
        **{f"PMI_{setor}_{pais}": (f"PMI_{setor}_{pais}", f"PMI {nome} — {'Brasil' if pais == 'BR' else 'EUA'} (S&P Global)",
                                   "S&P Global, processo interno do Power BI (banco 4UM)", 1, 1)
           for setor, nome in (("COMPOSTO", "Composto"), ("INDUSTRIA", "Indústria"), ("SERVICOS", "Serviços")) for pais in ("BR", "US")},
        "VIX_BRA": ("VIX_BRA", "S&P/B3 Ibovespa VIX", "S&P/B3, processo interno do Power BI (banco 4UM)", 1, 2),
        "ERP": ("ERP_4UM", "Prêmio de risco das ações — S&P 500 (%)", "Processo interno do Power BI (banco 4UM)", 100, 2),
    }
    saida = {}
    for ind, g in df.groupby("indice"):
        if ind not in mapa:
            continue
        chave, nome, fonte, escala, casas = mapa[ind]
        serie = g.drop_duplicates("data", keep="last").set_index("data")["valor"].astype(float) * escala
        saida[chave] = _serie(serie, nome, fonte, ind, casas)
    return saida


def series_publicas(db):
    """Todas as séries do Banco Central (SGS), FRED e BLS guardadas no banco, para data/banco_4um/series.json:
    os downloads do painel inteiro passam por pipeline.banco_4um.sobrepor()."""
    pacote = {"gerado_em": datetime.now().isoformat(timespec="minutes")}
    for origem, tabela in (("sgs", "bcb.raw_indices_bcb"), ("fred", "fred.raw_indices_fred"), ("bls", "bls.raw_indices_bls")):
        df = db.executar_query(f"SELECT indice, data, valor FROM {tabela} WHERE valor IS NOT NULL AND data >= '2000-01-01'", database="4UM_MERCADO")
        df["data"] = pd.to_datetime(df["data"])
        pacote[origem] = {}
        for cod, g in df.groupby("indice"):
            g = g.drop_duplicates("data", keep="last").sort_values("data")
            pacote[origem][str(cod)] = {"datas": g["data"].dt.strftime("%Y-%m-%d").tolist(),
                                        "valores": [float(f"{float(v):.8g}") for v in g["valor"]]}
    # Focus (expectativas anuais, mediana de todos os respondentes): {indicador: {ano: {datas, valores}}}
    df = db.executar_query("SELECT Indicador, Data, DataReferencia, Mediana FROM focus.expectativas_anuais "
                           "WHERE baseCalculo = 0 AND IndicadorDetalhe IS NULL AND Mediana IS NOT NULL AND Data >= '2020-01-01'",
                           database="4UM_MERCADO")
    df["Data"] = pd.to_datetime(df["Data"])
    pacote["focus"] = {}
    for (ind, ano), g in df.groupby(["Indicador", "DataReferencia"]):
        g = g.drop_duplicates("Data", keep="last").sort_values("Data")
        pacote["focus"].setdefault(ind, {})[str(ano)] = {"datas": g["Data"].dt.strftime("%Y-%m-%d").tolist(),
                                                        "valores": [round(float(v), 4) for v in g["Mediana"]]}
    ARQ_SERIES.write_text(json.dumps(pacote, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return pacote


FONTE_BANCO = {"sgs": "Banco Central, SGS (banco 4UM)", "fred": "FRED (banco 4UM)", "bls": "BLS (banco 4UM)"}


def do_comite(publicas):
    """Séries do comitê que o banco tem: SGS pelo código, FRED pelo código e, fora do FRED, o CPI pelo código do BLS
    (a chave do comitê). Ficam marcadas para mesclar com a fonte pública em pipeline.comite.aplicar_banco_4um."""
    site = DIR_DADOS_SITE / "comite.json"
    if not site.exists():
        return {}
    saida = {}
    for k, v in json.loads(site.read_text(encoding="utf-8")).get("series", {}).items():
        fonte, cod = v.get("fonte", ""), str(v.get("codigo") or k)
        if "SGS" in fonte:
            candidatos = [("sgs", cod)]
        elif "FRED" in fonte:
            candidatos = [("fred", cod), ("bls", k)]
        else:
            continue
        for origem, c in candidatos:
            b = publicas.get(origem, {}).get(c)
            if b:
                saida[k] = {"nome": v.get("nome", c), "fonte": FONTE_BANCO[origem], "codigo": c, "origem": origem}
                break
    return saida


def gerar():
    db = _banco()
    series, falhas = {}, []
    for nome, func in (("ETTJ", ettj), ("Debêntures", debentures), ("Ipeadata", ipea), ("Ibovespa", ibovespa), ("DB_Wealth", db_wealth),
                       ("PIB", pib)):
        try:
            series.update(func(db))
        except Exception as e:  # uma parte fora não derruba as outras
            falhas.append(f"{nome}: {e}"[:200])
    try:
        publicas = series_publicas(db)
        series.update(do_comite(publicas))
        print(f"   séries públicas do banco: " + ", ".join(f"{o.upper()} {len(publicas[o])}" for o in FONTE_BANCO)
              + f", Focus {len(publicas.get('focus', {}))} indicadores")
    except Exception as e:
        falhas.append(f"SGS/FRED/BLS: {e}"[:200])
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
    for fluxo in (sys.stdout, sys.stderr):  # console do Windows (cp1252) não imprime ✅/⚠️ e derrubava o fim da rodada
        try:
            fluxo.reconfigure(errors="replace")
        except AttributeError:
            pass
    gerar()
