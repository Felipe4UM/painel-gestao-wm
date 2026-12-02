"""
Política fiscal dos EUA (Mundo › EUA › Política fiscal: caminho do dinheiro do governo federal).

- Tesouro dos EUA, Monthly Treasury Statement (MTS), tabela 9 — receitas por fonte e despesas por função, mensais
  desde mar/2015, US$ correntes. API aberta do Fiscal Data (api.fiscaldata.treasury.gov), sem chave.
  O banco de dados da 4UM só tem os totais trimestrais das contas nacionais (FRED/NIPA), sem a despesa por função.
- PIB nominal dos EUA (FRED GDP, trimestral anualizado em US$ bi): banco da 4UM primeiro, FRED como reserva.
  O PIB de 12 meses de cada mês é a média dos quatro trimestres terminados até ele.

Cada mês: valor do mês, soma de 12 meses (US$ milhões) e soma de 12 meses em % do PIB. Se a coleta falhar, o
arquivo anterior fica. Saída: site/dados/fiscal_eua.json.
Uso: py -m pipeline.fiscal_eua
"""

import io
import json
from datetime import datetime

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE
from pipeline.banco_4um import sobrepor

ARQ = DIR_DADOS_SITE / "fiscal_eua.json"
URL_MTS9 = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_9"
URL_FRED_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"

# chave -> (nome no painel, linhas da tabela 9 somadas)
RECEITAS = {
    "ir_pf": ("Imposto de renda de pessoas físicas", ["Individual Income Taxes"]),
    "previdencia": ("Contribuições previdenciárias (payroll)", ["Employment and General Retirement", "Unemployment Insurance", "Other Retirement"]),
    "ir_pj": ("Imposto de renda de empresas", ["Corporation Income Taxes"]),
    "tarifas": ("Tarifas de importação", ["Customs Duties"]),
    "consumo": ("Impostos sobre consumo (excise)", ["Excise Taxes"]),
    "demais": ("Heranças e demais receitas", ["Estate and Gift Taxes", "Miscellaneous Receipts"]),
}
DESPESAS = {
    "social_security": ("Previdência (Social Security)", ["Social Security"]),
    "medicare": ("Medicare", ["Medicare"]),
    "juros": ("Juros líquidos da dívida", ["Net Interest"]),
    "saude": ("Saúde (Medicaid e outros)", ["Health"]),
    "defesa": ("Defesa", ["National Defense"]),
    "assistencia": ("Assistência social (renda)", ["Income Security"]),
    "veteranos": ("Veteranos", ["Veterans Benefits and Services"]),
    "educacao": ("Educação e emprego", ["Education, Training, Employment, and Social Services"]),
    "transporte": ("Transporte", ["Transportation"]),
}
# demais funções (inclui as receitas compensatórias não distribuídas, que entram com sinal negativo)
DEMAIS_FUNCOES = ("Demais funções", None)


def _mts():
    r = requests.get(URL_MTS9, params={"page[size]": 10000, "sort": "record_date",
                                       "fields": "record_date,classification_desc,record_type_cd,current_month_rcpt_outly_amt"}, timeout=120)
    r.raise_for_status()
    d = pd.DataFrame(r.json()["data"])
    d = d[d["record_type_cd"].isin(["RSG", "F"])]
    d["valor"] = pd.to_numeric(d["current_month_rcpt_outly_amt"], errors="coerce") / 1e6  # US$ milhões
    d["data"] = pd.to_datetime(d["record_date"]).dt.to_period("M").dt.to_timestamp()  # 1º dia do mês, como no RTN
    tab = d.pivot_table(index="data", columns="classification_desc", values="valor", aggfunc="sum").sort_index()
    if len(tab) < 24:
        raise RuntimeError(f"MTS: só {len(tab)} meses")
    funcoes = sorted(d.loc[d["record_type_cd"] == "F", "classification_desc"].unique())
    rec_linhas = sorted(d.loc[d["record_type_cd"] == "RSG", "classification_desc"].unique())
    mensal = {}
    for k, (_, linhas) in RECEITAS.items():
        mensal[f"rec_{k}"] = tab[linhas].sum(axis=1, min_count=1)
    usadas = set()
    for k, (_, linhas) in DESPESAS.items():
        mensal[f"desp_{k}"] = tab[linhas].sum(axis=1, min_count=1)
        usadas |= set(linhas)
    mensal["desp_demais"] = tab[[f for f in funcoes if f not in usadas]].sum(axis=1, min_count=1)
    mensal["receita_total"] = tab[[c for c in rec_linhas if c in sum((v[1] for v in RECEITAS.values()), [])]].sum(axis=1, min_count=1)
    mensal["despesa_total"] = tab[funcoes].sum(axis=1, min_count=1)
    mensal["resultado"] = mensal["receita_total"] - mensal["despesa_total"]
    return mensal


def _pib_12m():
    """PIB nominal de 12 meses por mês (US$ milhões): média dos 4 trimestres terminados até o mês."""
    publica = None
    try:
        r = requests.get(URL_FRED_CSV.format("GDP"), timeout=60, headers={"User-Agent": "Mozilla/5.0"})
        r.raise_for_status()
        c = pd.read_csv(io.StringIO(r.text))
        publica = pd.Series(pd.to_numeric(c.iloc[:, 1], errors="coerce").values, index=pd.to_datetime(c.iloc[:, 0])).dropna()
    except Exception:  # noqa: BLE001 — o banco da 4UM pode bastar
        pass
    gdp = sobrepor("fred", "GDP", publica)
    if gdp is None or gdp.empty:
        return None
    media4 = gdp.sort_index().rolling(4).mean().dropna() * 1e3  # US$ bi anualizado -> US$ milhões
    # o trimestre que começa em jan/abr/jul/out vale a partir do seu último mês (mar/jun/set/dez)
    media4.index = media4.index + pd.DateOffset(months=2)
    meses = pd.date_range(media4.index[0], media4.index[-1], freq="MS")
    return media4.reindex(meses).ffill()


def _pacote(s, nome, unidade, casas):
    s = s.dropna()
    return {"nome": nome, "unidade": unidade, "datas": [d.strftime("%Y-%m-%d") for d in s.index],
            "valores": [round(float(v), casas) for v in s.values]}


def gerar():
    mensal = _mts()
    pib = _pib_12m()
    nomes = ({f"rec_{k}": v[0] for k, v in RECEITAS.items()} | {f"desp_{k}": v[0] for k, v in DESPESAS.items()}
             | {"desp_demais": DEMAIS_FUNCOES[0], "receita_total": "Receita total", "despesa_total": "Despesa total",
                "resultado": "Resultado (receita − despesa)"})
    series = {}
    for k, s in mensal.items():
        s12 = s.rolling(12).sum().dropna()
        series[k] = _pacote(s, nomes[k], "US$ milhões", 1)
        series[f"{k}_12m"] = _pacote(s12, f"{nomes[k]} — 12 meses", "US$ milhões", 1)
        if pib is not None:
            series[f"{k}_12m_pib"] = _pacote(s12 / pib.reindex(s12.index) * 100, f"{nomes[k]} — 12 meses, % do PIB", "% PIB", 2)
    saida = {"gerado_em": datetime.now().isoformat(timespec="minutes"),
             "fonte": "Tesouro dos EUA — Monthly Treasury Statement (tabela 9); PIB: FRED (GDP)", "series": series}
    ARQ.write_text(json.dumps(saida, ensure_ascii=False), encoding="utf-8")
    ult = series["receita_total_12m"]["datas"][-1]
    print(f"fiscal_eua: {len(series)} séries, último mês {ult}")
    return saida


if __name__ == "__main__":
    gerar()
