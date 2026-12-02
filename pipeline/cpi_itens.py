"""
CPI dos EUA aberto por grupo, no último mês (Mundo › EUA › Inflação: mapa do CPI e contribuições).

- Índices: banco de dados da 4UM (bls.raw_indices_bls, exportado em data/banco_4um/series.json por pipeline.comite_4um).
  Só o banco: os 8 grandes grupos (dessazonalizados), alimentação no domicílio e fora de casa, e os agregados de
  energia, alimentos, núcleo de bens e núcleo de serviços. Sem fonte pública por cima (pedido do usuário).
- Pesos: relative importance do BLS de dezembro (config/cpi_pesos.json, não está no banco), atualizados até o mês
  pela variação de cada índice relativa ao índice cheio: peso_t = peso_dez × (I_t / I_dez) ÷ (CPI_t / CPI_dez).

Variação em 12 meses e no mês pelo índice do banco (para os grupos, o índice dessazonalizado; difere pouco do original).
Saída: site/dados/cpi_itens.json, no mesmo formato do mapa do IPCA (pipeline.ipca_itens).
Uso: py -m pipeline.cpi_itens
"""

import json
from datetime import datetime

import pandas as pd

from pipeline import DIR_DADOS_SITE, RAIZ
from pipeline.banco_4um import serie

ARQ = DIR_DADOS_SITE / "cpi_itens.json"
ARQ_PESOS = RAIZ / "config" / "cpi_pesos.json"
GERAL = "CUSR0000SA0"
# grupos do mapa: (código, nome, filhos)
GRUPOS = [
    ("CUSR0000SAH", "Habitação", []),
    ("CUSR0000SAT", "Transportes", []),
    ("CUSR0000SAF1", "Alimentação", [("CUUR0000SAF11", "Alimentação no domicílio"), ("CUUR0000SEFV", "Alimentação fora de casa")]),
    ("CUSR0000SAM", "Saúde", []),
    ("CUSR0000SAE", "Educação e comunicação", []),
    ("CUSR0000SAR", "Lazer", []),
    ("CUSR0000SAG", "Outros bens e serviços", []),
    ("CUSR0000SAA", "Vestuário", []),
]
# decomposição clássica do Fed: energia + alimentos + núcleo (bens e serviços)
AGREGADOS = [("CUSR0000SA0E", "Energia"), ("CUSR0000SAF1", "Alimentação"),
             ("CUUR0000SACL1E", "Núcleo — bens (sem alimentos e energia)"), ("CUSR0000SASLE", "Núcleo — serviços (sem energia)")]


def gerar():
    pesos = json.loads(ARQ_PESOS.read_text(encoding="utf-8"))
    base = pesos["base"]
    geral = serie("bls", GERAL)
    if geral is None:
        raise RuntimeError("CPI fora da cópia do banco da 4UM (data/banco_4um/series.json): rode pipeline.comite_4um com a VPN")
    fim = geral.index[-1]

    um_ano = fim - pd.DateOffset(years=1)
    interpolado = []

    def base_12m(s, cod):
        """Índice de 12 meses antes; se o BLS não publicou o mês (out/2025, paralisação do governo), média geométrica
        dos meses vizinhos."""
        if um_ano in s.index:
            return s.loc[um_ano]
        antes, depois = um_ano - pd.DateOffset(months=1), um_ano + pd.DateOffset(months=1)
        if antes in s.index and depois in s.index:
            interpolado.append(cod)
            return (s.loc[antes] * s.loc[depois]) ** 0.5
        return None

    def no(cod, nome):
        s = serie("bls", cod)
        if s is None or fim not in s.index:
            return None
        v, b12 = s.loc[fim], base_12m(s, cod)
        m12 = None if b12 is None else (v / b12 - 1) * 100
        mes = (v / s.iloc[s.index.get_loc(fim) - 1] - 1) * 100
        peso = None
        if cod in pesos["itens"] and pd.Timestamp(base) in s.index and pd.Timestamp(base) in geral.index:
            peso = pesos["itens"][cod] * (v / s.loc[base]) / (geral.loc[fim] / geral.loc[base])
        r = lambda x: None if x is None else round(float(x), 3)
        return {"cod": cod, "nome": nome, "peso": r(peso), "mes": r(mes), "m12": r(m12)}

    grupos = []
    for cod, nome, filhos in GRUPOS:
        n = no(cod, nome)
        if n is None:
            continue
        fs = [f for f in (no(c, nm) for c, nm in filhos) if f]
        if fs:
            n["filhos"] = fs
        grupos.append(n)
    agregados = [a for a in (no(c, nm) for c, nm in AGREGADOS) if a]
    g = no("CUUR0000SA0", "Índice geral") or no(GERAL, "Índice geral")  # índice cheio: original (o número divulgado)
    saida = {"gerado_em": datetime.now().isoformat(timespec="minutes"), "mes": fim.strftime("%Y-%m-%d"),
             "fonte": "BLS — CPI-U, banco de dados da 4UM; pesos: relative importance do BLS (dez/2025)",
             "geral": {"mes": g["mes"], "m12": g["m12"], "peso": 100.0}, "grupos": grupos, "agregados": agregados,
             "base_12m_interpolada": um_ano.strftime("%Y-%m-%d") if interpolado else None}
    ARQ.write_text(json.dumps(saida, ensure_ascii=False), encoding="utf-8")
    print(f"cpi_itens: {len(grupos)} grupos, mês {saida['mes']}")
    return saida


if __name__ == "__main__":
    gerar()
