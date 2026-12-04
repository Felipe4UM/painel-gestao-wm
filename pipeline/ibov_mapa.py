"""
Brasil › Renda variável: mapa do Ibovespa (peso e retorno de cada ação, agrupadas por setor).

- Carteira: a carteira teórica vigente do Ibovespa no Boletim Diário (BDI) da B3, guardado no banco da 4UM
  (4UM_B3.dbo.bdi_indice_carteira_composicao): ação, quantidade teórica e participação.
- Preços: fechamento diário de cada ação (4UM_B3.dbo.vw_cotacoes_acoes_lote_padrao, o COTAHIST da B3).
  Retorno total, como o próprio Ibovespa (que reinveste os proventos): dividendos e JCP (valor bruto) entram no
  primeiro pregão depois da data-com, pelos proventos da B3 em site/dados/proventos/ (pipeline.mercado, ~12 meses);
  ação sem esse arquivo fica só com o preço (lista "sem_proventos"). Desdobramentos e grupamentos são corrigidos
  quando o número de distribuição (dismes) muda no mesmo pregão de um salto de mais de 20% no preço.
- Peso de hoje = quantidade teórica × preço ÷ soma; a contribuição de cada ação num período é o peso no começo
  do período × o retorno dela (a soma das contribuições fica perto da variação do Ibovespa).
- Setores: tabela fixa SETORES abaixo (a classificação da CVM tem nomes longos e "Emp. Adm. Part."); ação nova no
  índice sem setor aparece em "Outros" e avisa no log.

Com a VPN, exportar_banco() grava data/banco_4um/ibov_mapa.json (chamado por pipeline.comite_4um); a atualização
diária (gerar) só copia essa exportação para site/dados/ibov_mapa.json.
"""

import json
from datetime import date

import pandas as pd

from pipeline import DIR_DADOS_SITE

COPIA = "ibov_mapa"
ARQ_SITE = DIR_DADOS_SITE / "ibov_mapa.json"
SALTO_EVENTO = 0.20  # salto de preço com troca de dismes acima disso = desdobramento/grupamento/bonificação grande

SETORES = {
    "Financeiro": ["B3SA3", "BBAS3", "BBDC3", "BBDC4", "BBSE3", "BPAC11", "CXSE3", "ITSA4", "ITUB4", "PSSA3", "SANB11", "IRBR3", "BRSR6", "ABCB4"],
    "Petróleo, gás e combustíveis": ["PETR3", "PETR4", "PRIO3", "BRAV3", "RECV3", "ENEV3", "CSAN3", "UGPA3", "VBBR3", "RAIZ4", "RRRP3"],
    "Mineração e siderurgia": ["VALE3", "CMIN3", "BRAP4", "GGBR4", "GOAU4", "CSNA3", "USIM5"],
    "Energia elétrica": ["AXIA3", "AXIA6", "ELET3", "ELET6", "AURE3", "CMIG4", "CPFE3", "CPLE3", "CPLE6", "EGIE3", "ENGI11", "EQTL3", "ISAE4", "TAEE11", "NEOE3", "ALUP11"],
    "Saneamento": ["SBSP3", "CSMG3", "SAPR11"],
    "Consumo e varejo": ["ABEV3", "ASAI3", "AZZA3", "CEAB3", "LREN3", "MGLU3", "NATU3", "VIVA3", "SMFT3", "PCAR3", "PETZ3", "CRFB3", "ALPA4", "GMAT3"],
    "Alimentos e agro": ["BEEF3", "MBRF3", "BRFS3", "MRFG3", "JBSS3", "SLCE3", "SMTO3"],
    "Saúde e educação": ["FLRY3", "HAPV3", "HYPE3", "RADL3", "RDOR3", "COGN3", "YDUQ3", "ODPV3"],
    "Imobiliário e shoppings": ["ALOS3", "CURY3", "CYRE3", "DIRR3", "MRVE3", "TEND3", "EZTC3", "IGTI11", "MULT3"],
    "Indústria e transporte": ["EMBJ3", "EMBR3", "WEGE3", "POMO4", "MOTV3", "CCRO3", "RAIL3", "RENT3", "VAMO3", "AZUL4", "STBP3", "ECOR3", "MOVI3"],
    "Papel e celulose": ["KLBN11", "SUZB3"],
    "Telecom e tecnologia": ["TIMS3", "VIVT3", "TOTS3", "LWSA3"],
}
SETOR_DE = {t: s for s, ts in SETORES.items() for t in ts}
# nomes curtos (o BDI abrevia: "ITAUUNIBANCO", "SID NACIONAL", "BRASIL"); sem nome aqui, fica o do BDI
NOMES = {"ITUB4": "Itaú Unibanco", "ITSA4": "Itaúsa", "BBAS3": "Banco do Brasil", "BBDC3": "Bradesco", "BBDC4": "Bradesco", "SANB11": "Santander",
         "BPAC11": "BTG Pactual", "BBSE3": "BB Seguridade", "CXSE3": "Caixa Seguridade", "PSSA3": "Porto Seguro", "B3SA3": "B3",
         "CSNA3": "CSN", "CMIN3": "CSN Mineração", "GOAU4": "Gerdau Metalúrgica", "GGBR4": "Gerdau", "BRAP4": "Bradespar", "USIM5": "Usiminas",
         "RADL3": "Raia Drogasil", "RDOR3": "Rede D'Or", "HAPV3": "Hapvida", "FLRY3": "Fleury", "HYPE3": "Hypera", "COGN3": "Cogna", "YDUQ3": "Yduqs",
         "MGLU3": "Magazine Luiza", "CEAB3": "C&A", "LREN3": "Lojas Renner", "ASAI3": "Assaí", "AZZA3": "Azzas 2154", "SMFT3": "Smart Fit", "VIVA3": "Vivara",
         "ABEV3": "Ambev", "NATU3": "Natura", "BEEF3": "Minerva", "MBRF3": "MBRF", "EMBJ3": "Embraer", "WEGE3": "WEG", "POMO4": "Marcopolo",
         "MOTV3": "Motiva", "RAIL3": "Rumo", "RENT3": "Localiza", "VAMO3": "Vamos", "VIVT3": "Vivo (Telefônica)", "TIMS3": "TIM", "TOTS3": "Totvs",
         "KLBN11": "Klabin", "SUZB3": "Suzano", "IGTI11": "Iguatemi", "MULT3": "Multiplan", "ALOS3": "Allos", "CYRE3": "Cyrela", "CURY3": "Cury",
         "DIRR3": "Direcional", "MRVE3": "MRV", "TEND3": "Tenda", "ENGI11": "Energisa", "EGIE3": "Engie Brasil", "TAEE11": "Taesa", "ISAE4": "ISA Energia",
         "CPLE3": "Copel", "CMIG4": "Cemig", "CPFE3": "CPFL Energia", "EQTL3": "Equatorial", "AXIA3": "Axia Energia", "AURE3": "Auren",
         "SBSP3": "Sabesp", "CSMG3": "Copasa", "PETR3": "Petrobras ON", "PETR4": "Petrobras PN", "PRIO3": "Prio", "BRAV3": "Brava", "ENEV3": "Eneva",
         "CSAN3": "Cosan", "UGPA3": "Ultrapar", "VBBR3": "Vibra", "VALE3": "Vale"}


def _carteira():
    from pipeline.banco_4um import consultar
    df = consultar("SELECT ref_date, codigo_if, acao, CAST(participacao_percentual AS float) AS part, "
                   "CAST(quantidade_teorica AS float) AS qtd FROM dbo.bdi_indice_carteira_composicao "
                   "WHERE indice = 'IBOVESPA' AND tipo_carteira = 'vigente' AND ref_date = ("
                   "SELECT MAX(ref_date) FROM dbo.bdi_indice_carteira_composicao WHERE indice = 'IBOVESPA' AND tipo_carteira = 'vigente')",
                   "4UM_B3")
    if df.empty:
        raise ValueError("carteira do Ibovespa vazia no BDI")
    return df.drop_duplicates("codigo_if")


def _precos(tickers, desde):
    from pipeline.banco_4um import consultar
    lista = ",".join(f"'{t}'" for t in tickers)
    df = consultar(f"SELECT data_pregao, codneg, CAST(preult AS float) / NULLIF(fatcot, 0) AS preco, dismes "
                   f"FROM dbo.vw_cotacoes_acoes_lote_padrao WHERE codneg IN ({lista}) AND data_pregao >= '{desde}'", "4UM_B3")
    df["data_pregao"] = pd.to_datetime(df["data_pregao"])
    df["codneg"] = df["codneg"].str.strip()
    return df.sort_values(["codneg", "data_pregao"]).drop_duplicates(["codneg", "data_pregao"], keep="last")


CLASSE = {"3": "ON", "4": "PN", "5": "PNA", "6": "PNB", "11": "UNT"}


def _proventos(t, ids):
    """{data-com: valor por ação} da classe do ticker, dos proventos da B3 guardados no site; None sem arquivo."""
    arq = DIR_DADOS_SITE / "proventos" / f"{ids.get(t, t)}.json"
    if not arq.exists():
        arq = next((DIR_DADOS_SITE / "proventos").glob(f"{t[:4]}*.json"), None)
    if not arq:
        return None
    classe = CLASSE.get(t[4:])
    saida = {}
    for x in json.loads(arq.read_text(encoding="utf-8")).get("proventos_b3", []):
        if x.get("classe") == classe and x.get("data_com") and x.get("valor"):
            saida[x["data_com"]] = saida.get(x["data_com"], 0) + float(x["valor"]) / float(x.get("fator_cotacao") or 1)
    return saida


def _ajustado(g, prov=None):
    """Índice de retorno total da ação: proventos reinvestidos no pregão ex (o primeiro depois da data-com) e
    desdobramentos/grupamentos corrigidos (o passado é reescalado; o pregão do evento fica com 0%)."""
    p = g.set_index("data_pregao")["preco"].astype(float)
    dis = g.set_index("data_pregao")["dismes"].astype(str)
    fator, eventos = pd.Series(1.0, index=p.index), []
    r = p / p.shift(1)
    for i in range(1, len(p)):
        if dis.iloc[i] != dis.iloc[i - 1] and abs(r.iloc[i] - 1) > SALTO_EVENTO:
            fator.iloc[:i] *= r.iloc[i]
            eventos.append(p.index[i].strftime("%Y-%m-%d"))
    p = p * fator
    if prov:  # cada provento entra no pregão ex: retorno do dia = (preço + provento) ÷ preço anterior
        datas = [d.strftime("%Y-%m-%d") for d in p.index]
        div = pd.Series(0.0, index=p.index)
        for dc, v in prov.items():
            ex = next((i for i, d in enumerate(datas) if d > dc), None)
            if ex:
                div.iloc[ex] += v * fator.iloc[ex]
        p = (((p + div) / p.shift(1)).fillna(1.0)).cumprod() * p.iloc[0]
    return p, eventos


def exportar_banco():
    from pipeline.banco_4um import salvar
    cart = _carteira()
    hoje = date.today()
    desde = date(hoje.year - 1, 1, 1) if hoje.month > 1 else date(hoje.year - 2, 1, 1)  # cobre ano, 12 meses e o mês
    desde = min(desde, date(hoje.year - 1, hoje.month, 1)).isoformat()
    precos = _precos(cart["codigo_if"].tolist(), desde)
    empresas = DIR_DADOS_SITE / "empresas.json"
    ids = {t: e["id"] for e in json.loads(empresas.read_text(encoding="utf-8")) for t in e.get("tickers", [])} if empresas.exists() else {}
    series, eventos, sem_prov = {}, {}, []
    for t, g in precos.groupby("codneg"):
        prov = _proventos(t, ids)
        if prov is None:
            sem_prov.append(t)
        series[t], ev = _ajustado(g, prov)
        if ev:
            eventos[t] = ev
    ult = max(s.index[-1] for s in series.values())
    datas = sorted({d for s in series.values() for d in s.index})
    pos = datas.index(ult)
    refs = {  # período -> último pregão antes do começo do período
        "dia": datas[pos - 1],
        "semana": datas[max(pos - 5, 0)],
        "mes": max(d for d in datas if d < ult.replace(day=1)),
        "ano": max(d for d in datas if d.year < ult.year),
        "m12": max(d for d in datas if d <= ult - pd.DateOffset(years=1)),
    }
    qtd = dict(zip(cart["codigo_if"], cart["qtd"]))
    em = lambda s, d: s[s.index <= d].iloc[-1] if (s.index <= d).any() else None  # noqa: E731

    valor_hoje = {t: qtd[t] * em(s, ult) for t, s in series.items() if em(s, ult)}
    total_hoje = sum(valor_hoje.values())
    acoes, sem_setor = [], []
    base = {}
    for k, d in refs.items():
        # peso no começo do período: quantidade de hoje × preço ajustado de então
        v = {t: qtd[t] * em(s, d) for t, s in series.items() if em(s, d) and t in valor_hoje}
        base[k] = (v, sum(v.values()))
    for _, linha in cart.sort_values("part", ascending=False).iterrows():
        t = linha["codigo_if"]
        if t not in valor_hoje:
            continue
        s, ret, contrib, peso0 = series[t], {}, {}, {}
        for k, d in refs.items():
            p0 = em(s, d)
            if p0 and s.index[0] <= d:
                ret[k] = round((em(s, ult) / p0 - 1) * 100, 2)
                v, tot = base[k]
                peso0[k] = round(v[t] / tot * 100, 3)  # peso no começo do período (para o retorno do setor)
                contrib[k] = round(v[t] / tot * ret[k], 3)
        setor = SETOR_DE.get(t)
        if not setor:
            sem_setor.append(t)
        acoes.append({"t": t, "nome": NOMES.get(t) or str(linha["acao"]).strip().title(), "setor": setor or "Outros",
                      "peso": round(valor_hoje[t] / total_hoje * 100, 3), "peso_bdi": round(float(linha["part"]), 3),
                      "preco": round(float(precos[precos.codneg == t]["preco"].iloc[-1]), 2), "ret": ret, "contrib": contrib, "peso0": peso0})
    dados = {"data": ult.strftime("%Y-%m-%d"), "carteira_em": str(cart["ref_date"].iloc[0])[:10],
             "refs": {k: d.strftime("%Y-%m-%d") for k, d in refs.items()}, "acoes": acoes, "eventos": eventos,
             "sem_setor": sem_setor, "sem_proventos": sorted(sem_prov)}
    arq = salvar(COPIA, dados)
    _para_site(dados, None)
    aviso = f"; sem setor (vão para Outros): {', '.join(sem_setor)}" if sem_setor else ""
    return f"mapa do Ibovespa: {len(acoes)} ações, preços até {dados['data']}, carteira de {dados['carteira_em']}{aviso} -> {arq.name}"


def _para_site(dados, gerado_em):
    from datetime import datetime
    ARQ_SITE.write_text(json.dumps({"gerado_em": gerado_em or datetime.now().isoformat(timespec="minutes"), **dados},
                                   ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def gerar():
    """Atualização diária (sem o banco): copia a última exportação para o site."""
    from pipeline.banco_4um import copia
    c = copia(COPIA)
    if not c or not c.get("dados"):
        raise RuntimeError("sem exportação do mapa do Ibovespa em data/banco_4um (rode py -m pipeline.comite_4um com a VPN)")
    _para_site(c["dados"], c["gerado_em"])
    print(f"✅ mapa do Ibovespa: {len(c['dados']['acoes'])} ações, preços até {c['dados']['data']} (exportado em {c['gerado_em']})")
    return ARQ_SITE


if __name__ == "__main__":
    print(exportar_banco())
