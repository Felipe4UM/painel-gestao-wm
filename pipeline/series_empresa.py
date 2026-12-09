"""
Séries de uma empresa para o site: a partir dos blocos do documento padrão
(DRE e DFC em trimestre isolado, Balanço na data), monta as visões trimestral,
semestral (só semestres fechados), anual (só anos fechados) e LTM.

As definições dos indicadores são as mesmas da aba "Indicadores (LTM)" do
Excel (src/indicadores.py) — inclusive D&A e capex identificados por descrição.
"""

import math
import re
from datetime import datetime

import pandas as pd

from src.indicadores import EXCLUI_CAPEX, EXCLUI_DA, PADRAO_CAPEX, PADRAO_DA

ESCALAS = {"MIL": 1000, "UNIDADE": 1}
PADRAO_DIV = re.compile(r"dividend|juros sobre (?:o )?capital|\bjcp\b", re.I)
EXCLUI_DIV = re.compile(r"receb", re.I)

FLUXOS = {
    "receita": "3.01", "cpv": "3.02", "lucro_bruto": "3.03", "ebit": "3.05", "res_fin": "3.06",
    "rec_fin": "3.06.01", "desp_fin": "3.06.02", "lair": "3.07", "ir": "3.08",
    "lucro_liquido": "3.11", "fco": "6.01",
    # FCO aberto (DFC indireta, códigos fixos da CVM): caixa gerado nas operações, variações de ativos e passivos e outros
    "fco_oper": "6.01.01", "fco_var": "6.01.02", "fco_outros": "6.01.03", "fci": "6.02", "fcfin": "6.03", "var_caixa": "6.05",
}
SALDOS = {
    "ativo_total": "1", "ativo_circ": "1.01", "caixa": "1.01.01", "aplicacoes": "1.01.02",
    "clientes": "1.01.03", "estoques": "1.01.04", "fornecedores": "2.01.02",
    "passivo_total": "2", "passivo_circ": "2.01", "emprest_cp": "2.01.04", "emprest_lp": "2.02.01", "pl": "2.03",
}


def _por_codigo(df, fator):
    t = df.copy()
    t.index = df.attrs["codigos"]
    t.columns = [datetime.strptime(c, "%d/%m/%y").date() for c in df.columns]
    return t * fator


def linhas_dfc(base, sigla="DFC_MI"):
    """
    Linhas da DFC indireta prontas para somar por descrição: em R$, com o rótulo do
    período e, para cada período, SÓ o envio mais recente que o contém (consolidado
    quando houver). Isso importa porque os códigos de nível 3/4 da DFC são próprios
    de cada empresa e mudam de significado entre anos (a Klabin lançava dividendos em
    6.03.05 até 2022 e em 6.03.08 depois) — por isso cada linha é identificada pela
    descrição DO PRÓPRIO envio, nunca pela descrição mais recente daquele código.
    """
    d = base[(base["SIGLA"] == sigla) & base["DT_INI_EXERC"].notna()].copy()
    if d.empty:
        return d
    fim = pd.to_datetime(d["DT_FIM_EXERC"])
    fev = (fim.dt.month == 2) & (fim.dt.day == 28) & fim.dt.is_leap_year
    d["DT_FIM_EXERC"] = fim.where(~fev, fim + pd.offsets.MonthEnd(0)).dt.strftime("%Y-%m-%d")
    d["PER"] = d["DT_INI_EXERC"] + " a " + d["DT_FIM_EXERC"]
    d["VL"] = d["VL_CONTA"] * d["ESCALA_MOEDA"].map(ESCALAS).fillna(1)
    com_con = set(d.loc[d["TIPO"] == "con", "PER"])
    d = d[(d["TIPO"] == "con") == d["PER"].isin(com_con)]
    d["_ENVIO"] = d["DT_REFER"] + "|" + d["VERSAO"].astype(str).str.zfill(3)
    return d[d["_ENVIO"] == d.groupby("PER")["_ENVIO"].transform("max")]


def serie_por_descricao(linhas, prefixo, padrao, exclui, qualquer_nivel=False):
    """
    Soma, por período, as linhas cuja descrição casa com o padrão e isola cada
    trimestre. Devolve (trimestral {data_fim: valor}, anual {data_fim: valor}, descrições usadas).
    qualquer_nivel: procura em todos os níveis abaixo do prefixo (sem somar uma conta e a conta-mãe dela).
    """
    from src.padrao_visual import isolar_trimestres

    if linhas.empty:
        return {}, {}, []
    nivel = prefixo.count(".") + 1
    cd = linhas["CD_CONTA"]
    casa = (cd.str.startswith(prefixo + ".") & (qualquer_nivel or cd.str.count(r"\.") == nivel)
            & linhas["DS_CONTA"].str.contains(padrao) & ~linhas["DS_CONTA"].str.contains(exclui))
    if qualquer_nivel:
        maes = set(zip(linhas.loc[casa, "_ENVIO"], linhas.loc[casa, "CD_CONTA"]))
        casa &= ~pd.Series([any((e, c.rsplit(".", k)[0]) in maes for k in range(1, c.count(".")))
                            for e, c in zip(linhas["_ENVIO"], cd)], index=linhas.index)
    escolhidas = linhas[casa]
    soma = escolhidas.groupby("PER")["VL"].sum().reindex(sorted(linhas["PER"].unique()), fill_value=0.0)
    isolada = isolar_trimestres(pd.DataFrame([soma]), preferir_derivado=True).iloc[0]
    tri = {datetime.strptime(c.split(" a ")[1], "%Y-%m-%d").date(): v for c, v in isolada.items()}
    anual = {}
    for per, v in soma.items():
        ini, fim = per.split(" a ")
        if (pd.Timestamp(fim) - pd.Timestamp(ini)).days >= 360:
            anual[datetime.strptime(fim, "%Y-%m-%d").date()] = v
    return tri, anual, sorted(escolhidas["DS_CONTA"].str.strip().unique())


# Variação do valor justo dos ativos biológicos (florestas, lavouras, gado) na DRE: ganho contábil sem caixa, que as
# empresas tiram do EBITDA (EBITDA ajustado, Resolução CVM 156/22). Fica no custo (Klabin), na receita (SLC) ou em
# outras receitas, por isso a busca vai em qualquer nível da DRE até o EBIT.
PADRAO_VJ_BIO = re.compile(r"justo.*(?:biol|bol[oó]g|florest|agr[ií]col)|(?:biol|bol[oó]g|florest|agr[ií]col).*justo", re.I)
EXCLUI_VJ_BIO = re.compile(r"$^")


def valor_justo_biologico(base):
    """(trimestral, anual, descrições) da variação do valor justo dos ativos biológicos na DRE, sinal da DRE (ganho > 0)."""
    linhas = linhas_dfc(base, "DRE")
    if linhas.empty:
        return {}, {}, []
    linhas = linhas[linhas["CD_CONTA"].str.match(r"3\.0[1-5]\.")]
    if not linhas["DS_CONTA"].str.contains(PADRAO_VJ_BIO).any():
        return {}, {}, []
    return serie_por_descricao(linhas, "3", PADRAO_VJ_BIO, EXCLUI_VJ_BIO, qualquer_nivel=True)


SERIES_DESCRICAO = {
    "da": ("6.01.01", PADRAO_DA, EXCLUI_DA, 1),
    "capex": ("6.02", PADRAO_CAPEX, EXCLUI_CAPEX, -1),
    "div_pagos": ("6.03", PADRAO_DIV, EXCLUI_DIV, -1),
}

# FCinv e FCfin abertos: as contas de nível 3 da DFC são livres (cada empresa nomeia as suas), então cada grupo sai da
# descrição, com exclusões que impedem a mesma linha de cair em dois grupos. Valores com o sinal da DFC (saída negativa).
# Capex e dividendos vêm das séries acima; o que não casar com nenhum grupo fica em "outros" (calculado no site).
I = re.I
JUROS_PAGOS = re.compile(r"(?:juros|encargos)[^;]*(?:pag|liquida|quita)|(?:pagamento|pagamentos|liquida[çc][ãa]o|quita[çc][ãa]o)s? de (?:juros|encargos)|amortiza[çc][ãa]o de juros", re.I)
# "a pagar" (saldo de passivo) só exclui quando a linha não fala em juros pagos: "Juros pagos s/ ... arrend. a pagar" entra
EXCLUI_JUROS_PAGOS = re.compile(r"capital pr[óo]prio|jcp|dividend|receb|sal[áa]rio|setoriais|consumidor|^(?!.*\bpag(?:os?|amentos?)\b).*a pagar|tribut|imposto", re.I)
SERIES_ABERTAS = {
    "inv_aplic": ("6.02", re.compile(r"aplica[çc]|resgate|t[íi]tulos e valores|investimentos? financeir|ativos? financeir|fundos? de invest|caixa restrito|dep[óo]sitos? (?:judic|vincul)", I),
                  re.compile(r"imobilizado|intang[ií]vel|controlad|participa[çc]", I)),
    "inv_aquis": ("6.02", re.compile(r"aquisi[çc][ãa]o (?:de |da |das |do |dos )?(?:controlad|participa|investimento|empresa|subsidi|neg[óo]cio|coligad|sociedade)|combina[çc][ãa]o de neg|aporte|integraliza[çc][ãa]o de capital|aumento de capital em", I),
                  re.compile(r"imobilizado|intang[ií]vel|aplica|t[íi]tulos|financeir", I)),
    "inv_venda": ("6.02", re.compile(r"venda|aliena[çc]", I),
                  re.compile(r"aplica|t[íi]tulos|resgate|financeir", I)),
    "fin_capt": ("6.03", re.compile(r"capta[çc]|ingresso|obten[çc]|emiss[ãa]o de (?:deb[êe]nt|notas|t[íi]tulos|bonds|cr[ée]dito|cpr|cra|cri)|empr[ée]stimos(?: e financiamentos)? (?:obtidos|tomados|contra[íi]dos|captados|recebidos)|novos empr|recebimento de empr|^(?:empr[ée]stimos|financiamentos|deb[êe]ntures)(?: e financiamentos)?(?: de terceiros| banc[áa]rios| obtidos)?$", I),
                 re.compile(r"amortiza|pagamento|pago|liquida|quita|juros|a[çc][õo]es|capital|arrendament|leasing", I)),
    "fin_amort": ("6.03", re.compile(r"(?:amortiza|pagamento|pagos?|liquida|quita|resgate)[^;]*(?:empr|financ|deb[êe]nt|juros|d[íi]vida|notas|bonds|principal|t[íi]tulos)|juros pagos|^amortiza|^pagamento de (?:principal|juros)", I),
                  re.compile(r"arrendament|leasing|direito de uso|loca[çc]|dividend|juros sobre (?:o )?capital|jcp|a[çc][õo]es|capta", I)),
    "fin_arrend": ("6.03", re.compile(r"arrendament|leasing|direito de uso|passivo de loca", I), re.compile(r"capta[çc]", I)),
    # Juros pagos dentro do FCO: cada empresa lança em Variações de ativos e passivos (6.01.02) ou à parte (6.01.03)
    "fco_juros_var": ("6.01.02", JUROS_PAGOS, EXCLUI_JUROS_PAGOS),
    "fco_juros_out": ("6.01.03", JUROS_PAGOS, EXCLUI_JUROS_PAGOS),
    # juros pagos lançados no FCfin (já estão em fin_amort): só para avisar no gráfico de FCO onde a empresa lança os juros
    "fin_juros": ("6.03", JUROS_PAGOS, EXCLUI_JUROS_PAGOS),
    "fin_acoes": ("6.03", re.compile(r"aumento (?:l[íi]quido )?(?:de |do )?capital|emiss[ãa]o de a[çc][õo]es|recompra|a[çc][õo]es em tesouraria|integraliza[çc][ãa]o de capital|aporte de capital|subscri", I),
                  re.compile(r"deb[êe]nt|dividend", I)),
}


def _consecutivos(datas):
    return all(70 <= (b - a).days <= 105 for a, b in zip(datas, datas[1:]))


def montar_trimestral(blocos, fator, base):
    """DataFrame com uma linha por trimestre (índice = data de fim) e as séries base em R$."""
    por_titulo = {t: d for t, d in blocos if d is not None and not d.empty}
    dre = _por_codigo(por_titulo["DRE"], fator)
    bp = _por_codigo(por_titulo["Balanço Patrimonial"], fator)
    if "DFC (Método Indireto)" in por_titulo:
        dfc = _por_codigo(por_titulo["DFC (Método Indireto)"], fator)
    else:  # empresa que só publica DFC pelo método direto: séries de caixa ficam vazias
        dfc = pd.DataFrame(columns=dre.columns, dtype=float)

    def linha(tab, cd):
        return tab.loc[cd] if cd in tab.index else pd.Series(float("nan"), index=tab.columns)

    q = pd.DataFrame(index=dre.columns)
    for nome, cd in FLUXOS.items():
        q[nome] = linha(dfc if cd.startswith("6") else dre, cd)
    for nome, cd in SALDOS.items():
        q[nome] = linha(bp, cd)
    # Empréstimos, financiamentos e debêntures lançados fora das contas padrão (ex.: em "Outras obrigações"): somados à dívida
    fora_conta = {datetime.strptime(r, "%d/%m/%y").date(): v
                  for r, v in por_titulo["Balanço Patrimonial"].attrs.get("emprestimos_fora", {}).items()}
    for nome, k in (("emprest_cp", "cp"), ("emprest_lp", "lp")):
        extra = pd.Series({d: fora_conta.get(d, {}).get(k, 0.0) * fator for d in q.index})
        q[nome] = q[nome].fillna(0) + extra if extra.any() else q[nome]

    linhas = linhas_dfc(base)
    notas = {}
    tem_dfc = len(dfc) > 0
    for nome, (prefixo, padrao, exclui, sinal) in SERIES_DESCRICAO.items():
        tri, _, usadas = serie_por_descricao(linhas, prefixo, padrao, exclui)
        valores = pd.Series({d: tri.get(d, 0.0 if tem_dfc else float("nan")) for d in q.index})
        q[nome] = sinal * valores
        notas[{"da": "da", "capex": "capex", "div_pagos": "dividendos"}[nome]] = usadas
    for nome, (prefixo, padrao, exclui) in SERIES_ABERTAS.items():
        tri, _, notas[nome] = serie_por_descricao(linhas, prefixo, padrao, exclui)
        q[nome] = pd.Series({d: tri.get(d, 0.0 if tem_dfc else float("nan")) for d in q.index})
    tri_vj, _, notas["valor_justo_biologico"] = valor_justo_biologico(base)
    q["vj_bio"] = pd.Series({d: tri_vj.get(d, 0.0) for d in q.index})
    q["ebitda"] = q["ebit"] + q["da"] - q["vj_bio"]  # EBITDA ajustado: sem o valor justo dos ativos biológicos
    q["fcf"] = q["fco"] - q["capex"]

    # Arrendamentos IFRS 16 por data (identificados no Passivo completo — ver cvm_itr.arrendamentos_no_passivo)
    arr = por_titulo["Balanço Patrimonial"].attrs.get("arrendamentos", {})
    arr_por_data = {datetime.strptime(r, "%d/%m/%y").date(): v for r, v in arr.items()}
    dentro = pd.Series({d: arr_por_data.get(d, {}).get("dentro", 0.0) * fator for d in q.index})
    fora = pd.Series({d: arr_por_data.get(d, {}).get("fora", 0.0) * fator for d in q.index})
    emprestimos = q[["emprest_cp", "emprest_lp"]].sum(axis=1, min_count=1)
    caixa_total = q["caixa"].fillna(0) + q["aplicacoes"].fillna(0)
    q["arrendamentos"] = dentro + fora
    q["divida_bruta"] = emprestimos - dentro                      # sem arrendamentos
    q["divida_bruta_ifrs16"] = emprestimos.fillna(0) + fora        # com arrendamentos (IFRS 16)
    q["divida_liquida"] = q["divida_bruta"].fillna(0) - caixa_total
    q["divida_liquida_ifrs16"] = q["divida_bruta_ifrs16"] - caixa_total
    q = q.sort_index()
    return q, notas


FLUXOS_TODOS = list(FLUXOS) + ["da", "capex", "div_pagos", "vj_bio", "ebitda", "fcf"] + list(SERIES_ABERTAS)
SALDOS_TODOS = list(SALDOS) + ["arrendamentos", "divida_bruta", "divida_liquida", "divida_bruta_ifrs16", "divida_liquida_ifrs16"]


def _agregar(q, grupos):
    """grupos: lista de (data_fim, [datas dos trimestres]) — soma fluxos, saldo = fim do período."""
    linhas = {}
    for fim, datas in grupos:
        bloco = q.loc[datas]
        valores = bloco[FLUXOS_TODOS].sum(min_count=len(datas))
        linhas[fim] = pd.concat([valores, q.loc[fim, SALDOS_TODOS]])
    return pd.DataFrame(linhas).T if linhas else pd.DataFrame(columns=FLUXOS_TODOS + SALDOS_TODOS)


def _mes_anterior(ano, mes, n):
    total = ano * 12 + (mes - 1) - n
    return total // 12, total % 12 + 1


def montar_visoes(q, mes_fim_exercicio=12):
    """
    Semestre e ano só entram fechados (todos os trimestres publicados), seguindo o
    exercício da empresa: com fechamento em março (São Martinho), o "ano" vai de
    abril a março e os semestres terminam em setembro e março.
    """
    datas = list(q.index)
    por_ano_mes = {(d.year, d.month): d for d in datas}

    mes_fim_1s = _mes_anterior(2000, mes_fim_exercicio, 6)[1]
    semestres, anos = [], []
    for d in datas:
        if d.month not in (mes_fim_exercicio, mes_fim_1s):
            continue
        anterior = por_ano_mes.get(_mes_anterior(d.year, d.month, 3))
        if anterior:
            semestres.append((d, [anterior, d]))
        if d.month == mes_fim_exercicio:
            trimestres = [por_ano_mes.get(_mes_anterior(d.year, d.month, n)) for n in (9, 6, 3, 0)]
            if all(trimestres):
                anos.append((d, trimestres))

    ltm = [(datas[j], datas[j - 3: j + 1]) for j in range(3, len(datas)) if _consecutivos(datas[j - 3: j + 1])]

    return {
        "trimestral": q[FLUXOS_TODOS + SALDOS_TODOS].copy(),
        "semestral": _agregar(q, semestres),
        "anual": _agregar(q, anos),
        "ltm": _agregar(q, ltm),
    }


def fluxos_anuais_dfp(base):
    """
    Fluxos anuais direto da DFP (o número oficial do ano), em R$, um por data de fim
    de exercício. A soma dos 4 trimestres pode divergir quando a empresa reapresenta
    um trimestre num envio posterior (ex: Raízen 2025/26) — por isso a visão anual usa estes.
    """
    dfp = base[(base["FONTE"] == "DFP") & base["SIGLA"].isin(["DRE", "DFC_MI"]) & base["DT_INI_EXERC"].notna()].copy()
    if dfp.empty:
        return pd.DataFrame()
    dias = (pd.to_datetime(dfp["DT_FIM_EXERC"]) - pd.to_datetime(dfp["DT_INI_EXERC"])).dt.days
    dfp = dfp[dias >= 360]
    fim = pd.to_datetime(dfp["DT_FIM_EXERC"])
    fev = (fim.dt.month == 2) & (fim.dt.day == 28) & fim.dt.is_leap_year
    dfp["DT_FIM_EXERC"] = fim.where(~fev, fim + pd.offsets.MonthEnd(0)).dt.date
    # consolidado quando houver para aquele ano, senão individual (mesma regra do documento padrão)
    tem_con = dfp[dfp["TIPO"] == "con"].groupby("DT_FIM_EXERC")["SIGLA"].nunique() == 2
    usar_con = dfp["DT_FIM_EXERC"].map(tem_con).fillna(False).astype(bool)
    dfp = dfp[(dfp["TIPO"] == "con") == usar_con]
    dfp = dfp.sort_values(["DT_REFER", "VERSAO"]).drop_duplicates(["CD_CONTA", "DT_FIM_EXERC"], keep="last")
    dfp["VL"] = dfp["VL_CONTA"] * dfp["ESCALA_MOEDA"].map(ESCALAS).fillna(1)

    tabela = dfp.pivot_table(index="CD_CONTA", columns="DT_FIM_EXERC", values="VL", aggfunc="first")

    a = pd.DataFrame(index=tabela.columns)
    for nome, cd in FLUXOS.items():
        a[nome] = tabela.loc[cd] if cd in tabela.index else float("nan")
    linhas = linhas_dfc(base)
    for nome, (prefixo, padrao, exclui, sinal) in SERIES_DESCRICAO.items():
        _, anual, _ = serie_por_descricao(linhas, prefixo, padrao, exclui)
        a[nome] = [sinal * anual[d] if d in anual else float("nan") for d in a.index]
    for nome, (prefixo, padrao, exclui) in SERIES_ABERTAS.items():
        _, anual, _ = serie_por_descricao(linhas, prefixo, padrao, exclui)
        a[nome] = [anual[d] if d in anual else float("nan") for d in a.index]
    _, anual_vj, _ = valor_justo_biologico(base)
    a["vj_bio"] = [anual_vj.get(d, 0.0) for d in a.index]
    a["ebitda"] = a["ebit"] + a["da"] - a["vj_bio"]
    a["fcf"] = a["fco"] - a["capex"]
    return a


def aplicar_anual_dfp(visoes, base):
    anual_dfp = fluxos_anuais_dfp(base)
    v = visoes["anual"]
    if anual_dfp.empty or v.empty:
        return visoes
    datas = [d for d in v.index if d in anual_dfp.index]
    for col in FLUXOS_TODOS:
        v.loc[datas, col] = anual_dfp.loc[datas, col].fillna(0.0).values if col in ("da", "capex", "div_pagos", "vj_bio", *SERIES_ABERTAS) else anual_dfp.loc[datas, col].values
    return visoes


def _div(a, b):
    return a / b.where(b != 0)


def _div_pos(a, b):
    """Divide só por denominador positivo: ROE com PL negativo ou dívida/EBITDA com EBITDA negativo não têm leitura."""
    return a / b.where(b > 0)


def _um_ano_antes(serie):
    """Valor do mesmo período um ano antes (mesmo mês — o dia muda em fevereiro de ano bissexto), ou NaN."""
    mapa = {(d.year, d.month): v for d, v in zip(serie.index, serie.values)}
    return pd.Series([mapa.get((d.year - 1, d.month), float("nan")) for d in serie.index], index=serie.index)


def adicionar_indicadores(visoes, aliquota=0.34):
    ltm = visoes["ltm"]
    # Alíquota efetiva de 3 anos em cada data: soma do IR e do LAIR dos 3 LTM (a data, um e dois anos antes) = 12 trimestres
    if ltm.empty:
        efetiva_3anos = pd.Series(dtype=float)
    else:
        soma3 = lambda s: s + _um_ano_antes(s) + _um_ano_antes(_um_ano_antes(s))
        efetiva_3anos = _div_pos(-soma3(ltm["ir"]), soma3(ltm["lair"]))
    for nome, v in visoes.items():
        if v.empty:
            continue
        v["m_bruta"] = _div(v["lucro_bruto"], v["receita"])
        v["m_ebitda"] = _div(v["ebitda"], v["receita"])
        v["m_ebit"] = _div(v["ebit"], v["receita"])
        v["m_liquida"] = _div(v["lucro_liquido"], v["receita"])
        v["m_fcf"] = _div(v["fcf"], v["receita"])
        v["cresc_receita"] = _div(v["receita"], _um_ano_antes(v["receita"])) - 1
        v["cresc_lucro"] = _div(v["lucro_liquido"], _um_ano_antes(v["lucro_liquido"])) - 1
        v["payout"] = _div_pos(v["div_pagos"], v["lucro_liquido"])
        v["aliquota_efetiva"] = _div_pos(-v["ir"], v["lair"])
        v["capex_receita"] = _div(v["capex"], v["receita"])
        v["capex_da"] = _div_pos(v["capex"], v["da"])
        v["liquidez_corrente"] = _div(v["ativo_circ"], v["passivo_circ"])
        v["dl_pl"] = _div_pos(v["divida_liquida"], v["pl"])
        v["dl_pl_ifrs16"] = _div_pos(v["divida_liquida_ifrs16"], v["pl"])
        # Liquidez imediata e seca; dívida líquida / capital total (dívida líquida + PL)
        caixa_total = v["caixa"].fillna(0) + v["aplicacoes"].fillna(0)
        v["liquidez_imediata"] = _div(caixa_total, v["passivo_circ"])
        v["liquidez_seca"] = _div(v["ativo_circ"] - v["estoques"].fillna(0), v["passivo_circ"])
        v["dl_capital"] = _div_pos(v["divida_liquida"], v["divida_liquida"] + v["pl"])
        v["dl_capital_ifrs16"] = _div_pos(v["divida_liquida_ifrs16"], v["divida_liquida_ifrs16"] + v["pl"])
        # Prazos médios em dias do próprio período (trimestre 91, semestre 182, ano e LTM 365): estoques e fornecedores sobre o
        # custo dos produtos vendidos, clientes sobre a receita; ciclo financeiro = PME + PMR - PMP
        dias = {"trimestral": 91.25, "semestral": 182.5}.get(nome, 365.0)
        custo = -v["cpv"]
        v["pme"] = _div_pos(v["estoques"], custo) * dias
        v["pmr"] = _div_pos(v["clientes"], v["receita"]) * dias
        v["pmp"] = _div_pos(v["fornecedores"], custo) * dias
        v["ciclo_fin"] = v["pme"].fillna(0) + v["pmr"] - v["pmp"].fillna(0)
        # Modelo Fleuriet: CG = AC - PC (= passivo e PL permanentes - ativo não circulante); NCG = ativo circulante operacional
        # (AC sem caixa e aplicações) - passivo circulante operacional (PC sem empréstimos); saldo de tesouraria ST = CG - NCG
        v["cg"] = v["ativo_circ"] - v["passivo_circ"]
        v["ncg"] = (v["ativo_circ"] - caixa_total) - (v["passivo_circ"] - v["emprest_cp"].fillna(0))
        v["st"] = v["cg"] - v["ncg"]

        # Múltiplos e retornos sempre sobre o LTM da mesma data, em qualquer visão
        base = ltm.reindex(v.index)
        v["dl_ebitda"] = _div_pos(v["divida_liquida"], base["ebitda"])
        v["dl_ebitda_ifrs16"] = _div_pos(v["divida_liquida_ifrs16"], base["ebitda"])
        v["roe"] = _div_pos(base["lucro_liquido"], v["pl"])
        v["roa"] = _div_pos(base["lucro_liquido"], v["ativo_total"])
        # Alíquota do ROIC (aliquota_regra diz qual foi usada):
        # 1 = efetiva dos últimos 12 meses (IR ÷ LAIR), se entre 0% e 60%;
        # 2 = senão, efetiva dos últimos 3 anos (soma do IR ÷ soma do LAIR de 12 trimestres), se entre 0% e 60%;
        # 3 = senão, a nominal (34% no Brasil); 0 = EBIT negativo: alíquota 0% (sem benefício fiscal sobre o prejuízo operacional)
        ok = lambda s: (s >= 0) & (s <= 0.6)
        ef12 = _div_pos(-base["ir"], base["lair"])
        ef36 = efetiva_3anos.reindex(v.index)
        efetiva = ef12.where(ok(ef12), ef36.where(ok(ef36), aliquota))
        regra = pd.Series(3.0, index=v.index).where(~ok(ef36), 2.0).where(~ok(ef12), 1.0)
        negativo = base["ebit"] < 0
        efetiva, regra = efetiva.where(~negativo, 0.0), regra.where(~negativo, 0.0)
        v["aliquota_roic"] = efetiva
        v["aliquota_regra"] = regra
        v["roic"] = _div_pos(base["ebit"] * (1 - efetiva), v["divida_liquida"] + v["pl"])
        v["cobertura_juros"] = _div_pos(base["ebit"], -base["desp_fin"])
        v["cobertura_juros_ebitda"] = _div_pos(base["ebitda"], -base["desp_fin"])
        # Cobertura de juros pelo caixa, com os fluxos do próprio período (trimestre, semestre, ano ou LTM): juros pagos = os
        # lançados no FCO (variações de ativos e passivos ou à parte) + os lançados no FCfin; FCO antes de juros = FCO sem os
        # juros que estavam nele. Três numeradores: caixa das operações antes do giro (6.01.01), FCO antes de juros e
        # FCO antes de juros + FCinv (fluxo de caixa livre antes de juros)
        juros_fco = v["fco_juros_var"].fillna(0) + v["fco_juros_out"].fillna(0)
        v["juros_pagos"] = -(juros_fco + v["fin_juros"].fillna(0))
        v["fco_antes_juros"] = v["fco"] - juros_fco
        v["cob_caixa_oper"] = _div_pos(v["fco_oper"], v["juros_pagos"])
        v["cob_caixa_fco"] = _div_pos(v["fco_antes_juros"], v["juros_pagos"])
        v["cob_caixa_fcl"] = _div_pos(v["fco_antes_juros"] + v["fci"], v["juros_pagos"])
        v["dl_ebit"] = _div_pos(v["divida_liquida"], base["ebit"])
        v["dl_ebit_ifrs16"] = _div_pos(v["divida_liquida_ifrs16"], base["ebit"])
        v["conv_caixa"] = _div_pos(base["fco"], base["ebitda"])
        v["conv_lucro"] = _div_pos(base["fcf"], base["lucro_liquido"])
    return visoes


def demonstracoes(blocos, fator, base, visoes, anos=4, dre_completa=None):
    """
    DRE e Balanço com as mesmas contas da aba "Demonstrações" do Excel (sem abrir mais contas),
    nos últimos `anos` exercícios fechados e no último LTM — para a aba Resultados do site.
    DRE anual: número oficial da DFP quando houver; senão, soma dos 4 trimestres. LTM: soma dos
    últimos 4 trimestres. Balanço: posição na data. Linhas zeradas em todas as colunas ficam de fora.
    """
    por_titulo = {t: d for t, d in blocos if d is not None and not d.empty}
    if "DRE" not in por_titulo or "Balanço Patrimonial" not in por_titulo:
        return None
    dre_bloco, bp_bloco = por_titulo["DRE"], por_titulo["Balanço Patrimonial"]
    dre, bp = _por_codigo(dre_bloco, fator), _por_codigo(bp_bloco, fator)
    por_ano_mes = {(d.year, d.month): d for d in dre.columns}

    # DRE anual oficial (DFP), por código
    dfp = base[(base["FONTE"] == "DFP") & (base["SIGLA"] == "DRE") & base["DT_INI_EXERC"].notna()].copy()
    oficial = pd.DataFrame()
    if not dfp.empty:
        dfp = dfp[(pd.to_datetime(dfp["DT_FIM_EXERC"]) - pd.to_datetime(dfp["DT_INI_EXERC"])).dt.days >= 360]
        fim = pd.to_datetime(dfp["DT_FIM_EXERC"])
        fev = (fim.dt.month == 2) & (fim.dt.day == 28) & fim.dt.is_leap_year
        dfp["DT_FIM_EXERC"] = fim.where(~fev, fim + pd.offsets.MonthEnd(0)).dt.date
        tem_con = dfp[dfp["TIPO"] == "con"].groupby("DT_FIM_EXERC")["SIGLA"].nunique() >= 1
        usar_con = dfp["DT_FIM_EXERC"].map(tem_con).fillna(False).astype(bool)
        dfp = dfp[(dfp["TIPO"] == "con") == usar_con]
        dfp = dfp.sort_values(["DT_REFER", "VERSAO"]).drop_duplicates(["CD_CONTA", "DT_FIM_EXERC"], keep="last")
        dfp["VL"] = dfp["VL_CONTA"] * dfp["ESCALA_MOEDA"].map(ESCALAS).fillna(1)
        oficial = dfp.pivot_table(index="CD_CONTA", columns="DT_FIM_EXERC", values="VL", aggfunc="first")

    colunas = []
    for d in list(visoes["anual"].index)[-anos:]:
        tri = [por_ano_mes.get(_mes_anterior(d.year, d.month, n)) for n in (9, 6, 3, 0)]
        colunas.append({"data": d, "ltm": False, "tri": tri})
    ltm = visoes["ltm"]
    if not ltm.empty and (not colunas or ltm.index[-1] != colunas[-1]["data"]):
        d = ltm.index[-1]
        tri = [por_ano_mes.get(_mes_anterior(d.year, d.month, n)) for n in (9, 6, 3, 0)]
        colunas.append({"data": d, "ltm": True, "tri": tri})
    if not colunas:
        return None

    def valor_dre(cd, col):
        if not col["ltm"] and cd in oficial.index and col["data"] in oficial.columns and pd.notna(oficial.loc[cd, col["data"]]):
            return oficial.loc[cd, col["data"]]
        if not all(col["tri"]) or cd not in dre.index:
            return float("nan")
        return dre.loc[cd, col["tri"]].sum(min_count=4)

    def valor_bp(cd, col):
        return bp.loc[cd, col["data"]] if cd in bp.index and col["data"] in bp.columns else float("nan")

    def linhas(bloco, valor):
        saida = []
        for cd, ds in zip(bloco.attrs["codigos"], bloco.index):
            v = [_limpar(valor(cd, c)) for c in colunas]
            if all(x in (None, 0) for x in v):
                continue
            saida.append({"c": cd, "r": str(ds).strip(), "v": v})
        return saida

    saida = {"colunas": [{"data": c["data"].isoformat(), "ltm": c["ltm"]} for c in colunas],
             "dre": linhas(dre_bloco, valor_dre), "bp": linhas(bp_bloco, valor_bp)}
    if dre_completa is not None and not dre_completa.empty:
        saida["dre_completa"] = _dre_completa(dre_completa * fator, dre_completa.attrs.get("descricao", {}), base, dfp, oficial, colunas)
    return saida


def _chave_codigo(cd):
    return [int(x) if x.isdigit() else 0 for x in cd.split("~")[0].split(".")]


def _dre_completa(q, descricao, base, dfp, oficial, colunas):
    """
    Todas as linhas da DRE como a empresa entregou à CVM. Anos fechados: número oficial da DFP; LTM: soma
    dos 4 últimos trimestres. "f" = conta padronizada pela CVM (ST_CONTA_FIXA = S; abre por padrão no site),
    o resto são as linhas próprias da empresa. Cada ano usa a descrição do próprio documento: se um código
    próprio muda de significado entre anos, vira linhas separadas. Lucro por ação (3.99) em R$ por ação, só
    nos anos fechados (a CVM informa em reais mesmo com a escala marcada em milhares; não se soma em 12 meses).
    """
    from src.cvm_itr import _mesma_conta

    dre_base = base[base["SIGLA"] == "DRE"].sort_values(["DT_REFER", "VERSAO"])
    fixa = dre_base.drop_duplicates("CD_CONTA", keep="last").set_index("CD_CONTA")["ST_CONTA_FIXA"].to_dict()
    ds_ano, lpa = {}, {}
    if not dfp.empty:
        ds_ano = dfp.set_index(["CD_CONTA", "DT_FIM_EXERC"])["DS_CONTA"].to_dict()
        por_acao = dfp[dfp["CD_CONTA"].str.startswith("3.99")]
        lpa = por_acao.set_index(["CD_CONTA", "DT_FIM_EXERC"])["VL_CONTA"].to_dict()

    def valor(cd, col):
        if cd.startswith("3.99"):
            return None if col["ltm"] else lpa.get((cd, col["data"]))
        if not col["ltm"] and cd in oficial.index and col["data"] in oficial.columns and pd.notna(oficial.loc[cd, col["data"]]):
            return oficial.loc[cd, col["data"]]
        if not all(col["tri"]) or cd not in q.index or not all(d in q.columns for d in col["tri"]):
            return None
        return q.loc[cd, col["tri"]].sum(min_count=4)

    def rotulo(cd, ds):
        ds = str(ds).strip()
        if cd.startswith("3.99.01.") or cd.startswith("3.99.02."):
            return f"Lucro {'básico' if cd.startswith('3.99.01') else 'diluído'} por ação (R$) — {ds}"
        return ds

    codigos = sorted({c for c in set(q.index) | set(oficial.index) | set(lpa_cd for lpa_cd, _ in lpa) if str(c).startswith("3")}, key=_chave_codigo)
    linhas = []
    for cd in codigos:
        if cd in ("3.99", "3.99.01", "3.99.02"):
            continue  # cabeçalhos do lucro por ação, sempre zerados
        valores = [_limpar(valor(cd, c)) for c in colunas]
        if all(v in (None, 0) for v in valores):
            continue
        # descrição de cada coluna: a do DFP daquele ano; LTM e anos sem DFP, a mais recente
        recente = descricao.get(cd) or next((ds_ano[k] for k in sorted(ds_ano, key=lambda k: k[1], reverse=True) if k[0] == cd), cd)
        ds_col = [recente if c["ltm"] else ds_ano.get((cd, c["data"]), recente) for c in colunas]
        grupos = []  # [(descrição, [índices das colunas])]
        for i, ds in enumerate(ds_col):
            g = next((g for g in grupos if _mesma_conta(ds, g[0])), None)
            if g is None:
                grupos.append((ds, [i]))
            else:
                g[1].append(i)
        for ds, idx in grupos:
            v = [valores[i] if i in idx else None for i in range(len(colunas))]
            if all(x in (None, 0) for x in v):
                continue
            item = {"c": cd, "r": rotulo(cd, ds), "v": v, "f": fixa.get(cd) == "S" or cd.startswith("3.99.01.")}
            if cd.startswith("3.99"):
                item["u"] = "acao"
            linhas.append(item)
    return linhas


def _limpar(v):
    if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
        return None
    return round(float(v), 2) if abs(v) >= 100 else round(float(v), 6)


def para_json(visoes):
    saida = {}
    for nome, v in visoes.items():
        v = v.sort_index()
        saida[nome] = {
            "periodos": [d.isoformat() for d in v.index],
            "series": {col: [_limpar(x) for x in v[col].astype(float)] for col in v.columns},
        }
    return saida
