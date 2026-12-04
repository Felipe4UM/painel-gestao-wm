"""Carteiras WM — dados de cliente da Addepar para a aba Carteiras (app local).

So leitura. Usa o cliente Addepar embarcado em src/addepar_wm (copia de
Addepar-Services). As credenciais vem do key.env da raiz do painel.

A API da Addepar desta firma so devolve, pela consulta sincrona
(/v1/portfolio/query), o TOTAL de cada no (valor e rentabilidade). O
detalhamento por classe/ativo exige o endpoint de jobs assincronos, que fica
num host regional atras do proxy da rede e ainda nao esta ligado aqui
(montar_detalhe() tenta e degrada sem travar). Por isso a tela monta a partir da
ESTRUTURA do cliente na Addepar: no consolidado (PERSON_NODE), lados onshore e
offshore (HOLDING_COMPANY) e cada instituicao (FINANCIAL_ACCOUNT).

Uso direto para conferir:
    py -m pipeline.carteiras WM067 2026-10-31
"""
from __future__ import annotations

import sys
from datetime import date, datetime, timedelta
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

try:  # usa a loja de certificados do Windows (resolve o proxy/cert da rede)
    import truststore
    truststore.inject_into_ssl()
except Exception:
    pass

from src.addepar_wm import addepar as A

# modelos de no que representam um cliente (raiz consolidada)
MODELO_CLIENTE = "PERSON_NODE"
MODELO_LADO = "HOLDING_COMPANY"       # <cliente> ONSHORE / <cliente> OFFSHORE
MODELO_CONTA = "FINANCIAL_ACCOUNT"    # instituicoes

# Views de portfolio da firma (o detalhe por classe/ativo vem delas, pois a consulta
# sincrona so devolve o total do no). Ambas aplicadas ao no do cliente, em R$.
VIEW_CLASSES = 835789   # _custom_4um_asset_class -> value + percent_of_portfolio (R$)
VIEW_ATIVOS = 861883    # security -> value + shares (R$); a soma fecha com o total da carteira

_CLI = None
_ENTS = None


def _cli() -> "A.addepar":
    global _CLI
    if _CLI is None:
        _CLI = A.addepar()
    return _CLI


def _as_date(v) -> date:
    if isinstance(v, date) and not isinstance(v, datetime):
        return v
    if isinstance(v, datetime):
        return v.date()
    return datetime.strptime(str(v), "%Y-%m-%d").date()


def _fim_mes_anterior(d: date) -> date:
    return d.replace(day=1) - timedelta(days=1)


def _entidades():
    """Todas as entidades da firma (uma requisicao, cacheada em disco)."""
    global _ENTS
    if _ENTS is None:
        _ENTS = A.listar_entidades(_cli())
    return _ENTS


def _nome(row) -> str:
    for c in ("display_name", "original_name", "name"):
        v = row.get(c)
        if v is not None and str(v).strip() and str(v).lower() != "nan":
            return str(v).strip()
    return ""


def _codigo(row) -> str:
    # o codigo do cliente (WM067) esta no original_name do PERSON_NODE
    for c in ("original_name", "display_name", "name"):
        v = row.get(c)
        if v is not None and str(v).strip() and str(v).lower() != "nan":
            return str(v).strip()
    return ""


def listar_clientes() -> list[dict]:
    """Lista os clientes (PERSON_NODE): {id, codigo}."""
    ents = _entidades()
    if ents.empty or "model_type" not in ents.columns:
        return []
    df = ents[ents["model_type"].astype(str).str.upper() == MODELO_CLIENTE].copy()
    out = []
    for _, r in df.iterrows():
        cod = _codigo(r)
        if cod:
            out.append({"id": int(r["id"]), "codigo": cod})
    out.sort(key=lambda c: c["codigo"])
    return out


def _nos_do_cliente(codigo: str) -> dict:
    """Localiza o no consolidado, os lados e as contas de um cliente pelo nome."""
    ents = _entidades()
    pessoa = ents[(ents["model_type"].astype(str).str.upper() == MODELO_CLIENTE)
                  & (ents.apply(lambda r: _codigo(r) == codigo, axis=1))]
    person_id = int(pessoa.iloc[0]["id"]) if not pessoa.empty else None

    def acha(modelo, sufixos):
        m = ents[ents["model_type"].astype(str).str.upper() == modelo]
        for _, r in m.iterrows():
            nome = _nome(r).upper()
            alt = str(r.get("original_name") or "").upper()
            for suf in sufixos:
                alvo = f"{codigo} {suf}".upper()
                if nome == alvo or alt == alvo:
                    return int(r["id"])
        return None

    onshore_id = acha(MODELO_LADO, ["ONSHORE", "LOCAL"])
    offshore_id = acha(MODELO_LADO, ["OFFSHORE", "INTERNACIONAL"])

    # contas = financial accounts cujo nome comeca com o codigo
    contas = []
    mc = ents[ents["model_type"].astype(str).str.upper() == MODELO_CONTA]
    pref = f"{codigo} ".upper()
    for _, r in mc.iterrows():
        nome = _nome(r)
        alt = str(r.get("original_name") or "")
        if nome.upper().startswith(pref) or alt.upper().startswith(pref) or nome.upper() == codigo.upper():
            lado = "offshore" if ("OFFSHORE" in nome.upper() or "OFFSHORE" in alt.upper()
                                  or " PE " in f" {nome.upper()} ") else "onshore"
            contas.append({"id": int(r["id"]), "nome": nome, "lado": lado})
    return {"person_id": person_id, "onshore_id": onshore_id, "offshore_id": offshore_id, "contas": contas}


def _coluna_valor(moeda: str | None):
    if moeda:
        return {"key": "value", "arguments": {"currency": moeda}}
    return "value"


def _total(node_id: int, colunas, ini: date, fim: date) -> dict:
    """Total (sem filhos) de um no pela consulta sincrona."""
    if node_id is None:
        return {}
    payload = A.montar_portfolio_query_payload(
        columns=colunas, groupings=["holding_account"],
        start_date=ini, end_date=fim,
        portfolio_type="ENTITY", portfolio_id=[int(node_id)],
    )
    try:
        resp = _cli().query_portfolio(payload=payload)
        return (resp.get("data", {}).get("attributes", {}).get("total", {}) or {}).get("columns", {}) or {}
    except Exception:
        return {}


def _valor(node_id: int, data: date, moeda: str | None = None) -> float | None:
    cols = _total(node_id, [_coluna_valor(moeda)], data, data)
    v = cols.get("value")
    return float(v) if isinstance(v, (int, float)) else None


def _valor_twr(node_id: int, ini: date, fim: date, moeda: str | None = None):
    cols = _total(node_id, [_coluna_valor(moeda), {"key": "time_weighted_return"}], ini, fim)
    v = cols.get("value")
    r = cols.get("time_weighted_return")
    return (float(v) if isinstance(v, (int, float)) else None,
            float(r) if isinstance(r, (int, float)) else None)


def montar(codigo: str, data=None) -> dict:
    """Monta a carteira de um cliente para a aba (valores, variacao, rentabilidade, alocacao)."""
    fim = _as_date(data) if data else _fim_mes_anterior(date.today())
    ini_mes = fim.replace(day=1)
    fim_ant = _fim_mes_anterior(fim)
    ini_12m = (fim.replace(year=fim.year - 1) + timedelta(days=1))

    nos = _nos_do_cliente(codigo)
    pid, onid, offid = nos["person_id"], nos["onshore_id"], nos["offshore_id"]

    # valores em BRL (para somar/consolidar e montar as fatias) e TWR do mes e 12m
    cons_brl, cons_twr_m = _valor_twr(pid, ini_mes, fim, "BRL")
    _, cons_twr_12 = _valor_twr(pid, ini_12m, fim, "BRL")
    on_brl, on_twr_m = _valor_twr(onid, ini_mes, fim, "BRL")
    off_brl, off_twr_m = _valor_twr(offid, ini_mes, fim, "BRL")
    off_usd = _valor(offid, fim, "USD")
    on_usd = _valor(onid, fim, "USD")

    cons_brl_ant = _valor(pid, fim_ant, "BRL")
    on_brl_ant = _valor(onid, fim_ant, "BRL")

    # instituicoes (valor em BRL)
    instituicoes = []
    for c in nos["contas"]:
        v = _valor(c["id"], fim, "BRL")
        if v:
            instituicoes.append({"nome": c["nome"], "lado": c["lado"], "valor_brl": v})
    instituicoes.sort(key=lambda x: -x["valor_brl"])

    def pct(a, b):
        return (a / b) if (a and b) else None

    return {
        "codigo": codigo,
        "data": fim.isoformat(),
        "patrimonio": {
            "consolidado_brl": cons_brl,
            "local_brl": on_brl,
            "local_usd": on_usd,
            "offshore_brl": off_brl,
            "offshore_usd": off_usd,
            "variacao_consolidado_brl": (cons_brl - cons_brl_ant) if (cons_brl and cons_brl_ant) else None,
            "variacao_local_brl": (on_brl - on_brl_ant) if (on_brl and on_brl_ant) else None,
        },
        "rentabilidade": {
            "consolidado_mes": cons_twr_m, "consolidado_12m": cons_twr_12,
            "local_mes": on_twr_m, "offshore_mes": off_twr_m,
        },
        "alocacao_moeda": [
            {"nome": "BRL (local)", "valor_brl": on_brl, "pct": pct(on_brl, cons_brl)},
            {"nome": "USD (offshore)", "valor_brl": off_brl, "pct": pct(off_brl, cons_brl)},
        ],
        "alocacao_instituicao": [
            {"nome": i["nome"], "lado": i["lado"], "valor_brl": i["valor_brl"],
             "pct": pct(i["valor_brl"], cons_brl)} for i in instituicoes
        ],
        "detalhe_classe": None,  # depende do endpoint de jobs (ver montar_detalhe)
    }


def _view_total(vid: int, node_id: int, ini: date, fim: date) -> dict:
    """Nó 'total' do resultado de uma View de portfolio aplicada a um nó do cliente."""
    r = _cli().call(
        "get_portfolio_view_results", path_params={"id": vid},
        params={"portfolio_type": "ENTITY", "portfolio_id": int(node_id),
                "start_date": ini.isoformat(), "end_date": fim.isoformat(), "output_type": "json"},
    )
    return (r.get("data", {}).get("attributes", {}) or {}).get("total", {}) or {}


def detalhe(codigo: str, data=None) -> dict:
    """Detalhe por classe de ativo e lista de ativos do cliente (nó consolidado), em R$."""
    fim = _as_date(data) if data else _fim_mes_anterior(date.today())
    nos = _nos_do_cliente(codigo)
    pid = nos["person_id"]
    if not pid:
        return {"data": fim.isoformat(), "classes": [], "ativos": [], "erro": "cliente sem nó consolidado"}

    # classes de ativo (valor + % da carteira)
    tot_c = _view_total(VIEW_CLASSES, pid, fim, fim)
    col_tot = tot_c.get("columns") or {}
    total_classificado = col_tot.get("value") or 0
    pct_no = col_tot.get("percent_of_portfolio")
    consolidado = (total_classificado / pct_no) if (pct_no and total_classificado) else total_classificado

    classes = []
    for c in (tot_c.get("children") or []):
        cc = c.get("columns") or {}
        v = cc.get("value")
        if v:
            classes.append({"nome": c.get("name"), "valor_brl": v,
                            "pct": cc.get("percent_of_portfolio") if cc.get("percent_of_portfolio") is not None
                            else (v / consolidado if consolidado else None)})
    # o que não está classificado (tipicamente o offshore/PE) vira uma fatia para o total fechar em 100%
    resto = consolidado - sum(x["valor_brl"] for x in classes)
    if consolidado and resto > consolidado * 0.005:
        classes.append({"nome": "Offshore / não classificado", "valor_brl": resto, "pct": resto / consolidado})

    # lista de ativos (security) com valor, por lado — o nó consolidado agrega demais,
    # então somamos os ativos de cada lado (onshore e offshore) e juntamos.
    def _folhas(no, saco):
        ch = no.get("children") or []
        if not ch:
            saco.append(no)
        for c in ch:
            _folhas(c, saco)

    fontes = [(n, l) for n, l in ((nos["onshore_id"], "onshore"), (nos["offshore_id"], "offshore")) if n]
    if not fontes:  # sem nós ONSHORE/OFFSHORE: usa as contas; sem contas, o nó consolidado
        fontes = [(c["id"], c["lado"]) for c in nos["contas"]] or [(pid, "consolidado")]
    # agrega por (nome, lado): o mesmo ativo pode estar em mais de uma conta
    por_ativo: dict = {}
    for nid, lado in fontes:
        if not nid:
            continue
        saco = []
        _folhas(_view_total(VIEW_ATIVOS, nid, fim, fim), saco)
        for f in saco:
            v = (f.get("columns") or {}).get("value")
            if v:
                chave = (f.get("name"), lado)
                por_ativo[chave] = por_ativo.get(chave, 0.0) + v
    ativos = [{"nome": nome, "lado": lado, "valor_brl": v} for (nome, lado), v in por_ativo.items()]
    soma_ativos = sum(a["valor_brl"] for a in ativos) or consolidado or 1
    for a in ativos:
        a["pct"] = a["valor_brl"] / soma_ativos
    ativos.sort(key=lambda a: -a["valor_brl"])

    return {"data": fim.isoformat(), "moeda": "BRL", "consolidado_brl": consolidado,
            "classes": classes, "ativos": ativos}


# ---------------------------------------------------------------------------
# Painel completo (Rentabilidade, Fluxo financeiro, Movimentações, Alocação)
# por segmento: consolidado, onshore e offshore.
#
# Views usadas (as mesmas dos relatórios da Addepar):
#   861652 "4UM Portfólio Detalhado": Onshore/Offshore > classe 4UM > subclasse >
#          sub-subclasse > ativo. Colunas: value = saldo inicial, value_2 = saldo
#          final, inflow = movimentação, percent_of_portfolio = part. (sobre o
#          consolidado), time_weighted_return = período, _2 = ano, _3 = 12 meses,
#          _custom_4um_banco = carteira, _custom_4um_resgate / _liquidez (dias),
#          maturity_date. Onshore em R$, offshore em US$.
#   854783 "HDV - Monthly Returns": por mês, TWR, saldo inicial/final, fluxo e
#          renda, aplicada a cada nó (pessoa, onshore, offshore).
#   787081 "Projected Cashflows": fluxo projetado por ativo nos 12 meses seguintes
#          à data-base (projected_cashflow = mês+1 ... _12 = mês+12; _13 = soma).
# Transações: /v1/transactions/query (o filtro de data da API não é confiável,
# então filtramos aqui).
# Benchmarks mensais do gráfico acumulado: data/banco_4um/series.json (CDI e IPCA
# do SGS; S&P 500 e T-bill 3m do FRED).
# ---------------------------------------------------------------------------
VIEW_DETALHADO = 861652
VIEW_MENSAL = 854783
VIEW_PROJETADO = 787081

COL_RESGATE = "_custom_4um_resgate_2687178"
COL_LIQUIDEZ = "_custom_4um_liquidez_2687184"
COL_BANCO = "_custom_4um_banco_2491391"

TIPOS_IGNORADOS = {"Snapshot", "Valuation", "Open Position"}
TIPOS_JUROS = {"Interest Income", "Income", "Dividend"}
TIPOS_AMORTIZACAO = {"Distribution", "Return of Capital", "Principal Paydown"}
TIPOS_ENTRADA_SAIDA = {"Deposit", "Withdrawal", "Contribution"}

TRADUCAO_TIPO = {
    "Buy": "Compra", "Sell": "Venda", "Interest Income": "Juros", "Income": "Rendimento",
    "Dividend": "Dividendo", "Distribution": "Amortização / distribuição", "Deposit": "Aporte",
    "Withdrawal": "Resgate", "Contribution": "Chamada de capital", "Transfer In": "Transferência (entrada)",
    "Transfer Out": "Transferência (saída)", "Account Fee": "Taxa", "Account Fee Reimbursement": "Estorno de taxa",
    "Account Tax": "Imposto", "Return of Capital": "Devolução de capital", "Principal Paydown": "Amortização",
}


def _view(vid: int, node_id: int, ini: date, fim: date) -> dict:
    r = _cli().call(
        "get_portfolio_view_results", path_params={"id": vid},
        params={"portfolio_type": "ENTITY", "portfolio_id": int(node_id),
                "start_date": ini.isoformat(), "end_date": fim.isoformat(), "output_type": "json"},
    )
    return (r.get("data", {}) or {}).get("attributes", {}) or {}


def _f(v):
    return float(v) if isinstance(v, (int, float)) else None


def _lado_no(nome: str) -> str | None:
    n = (nome or "").strip().lower()
    if n.startswith("onshore"):
        return "onshore"
    if n.startswith("offshore"):
        return "offshore"
    return None


def _linha_detalhada(no: dict, nivel: int) -> dict:
    c = no.get("columns") or {}
    filhos = [_linha_detalhada(f, nivel + 1) for f in (no.get("children") or [])]
    return {
        "nome": no.get("name"), "nivel": nivel, "ativo": not filhos,
        "carteira": c.get(COL_BANCO) if not filhos else None,
        "ini": _f(c.get("value")), "mov": _f(c.get("inflow")), "fim": _f(c.get("value_2")),
        "part": _f(c.get("percent_of_portfolio")),
        "periodo": _f(c.get("time_weighted_return")), "ano": _f(c.get("time_weighted_return_2")),
        "m12": _f(c.get("time_weighted_return_3")),
        "resgate": _f(c.get(COL_RESGATE)), "liquidez": _f(c.get(COL_LIQUIDEZ)),
        "vencimento": c.get("maturity_date"), "renda": _f(c.get("income")),
        "filhos": filhos,
    }


def _folhas_linha(l: dict, saco: list, classe=None):
    classe = classe or (l["nome"] if l["nivel"] == 1 else None)
    if l["ativo"]:
        saco.append(dict(l, classe=classe))
    for f in l["filhos"]:
        _folhas_linha(f, saco, classe if l["nivel"] >= 1 else None)


def _mensal(node_id, fim: date) -> list[dict]:
    if not node_id:
        return []
    ini = (fim.replace(day=1) - timedelta(days=370)).replace(day=1)
    try:
        tot = _view(VIEW_MENSAL, node_id, ini, fim).get("total") or {}
    except Exception:
        return []
    meses = {"January": 1, "February": 2, "March": 3, "April": 4, "May": 5, "June": 6, "July": 7,
             "August": 8, "September": 9, "October": 10, "November": 11, "December": 12}
    out = []
    for no in tot.get("children") or []:
        partes = str(no.get("name") or "").split()
        if len(partes) != 2 or partes[0] not in meses:
            continue
        c = no.get("columns") or {}
        out.append({"mes": f"{int(partes[1]):04d}-{meses[partes[0]]:02d}",
                    "twr": _f(c.get("time_weighted_return")), "ini": _f(c.get("value")),
                    "fim": _f(c.get("value_2")), "fluxo": _f(c.get("inflow")), "renda": _f(c.get("income"))})
    out.sort(key=lambda x: x["mes"])
    # descarta o mês de abertura (saldo inicial zero) e fica com os últimos 12
    out = [m for m in out if m["ini"]] or out
    return out[-12:]


def _mensal_moeda(node_id, fim: date, moeda: str, desde: str | None = None) -> list[dict]:
    """Série mensal numa moeda (a View mensal só sai em R$): consulta síncrona mês a mês."""
    if not node_id:
        return []
    out, ant = [], None
    for k in range(-12, 1):
        m = _mes_mais(fim, k)
        if desde and m < desde:
            continue
        a, mm = int(m[:4]), int(m[5:])
        ini = date(a, mm, 1)
        fm = (date(a + mm // 12, mm % 12 + 1, 1) - timedelta(days=1))
        cols = _total(node_id, [_coluna_valor(moeda), {"key": "time_weighted_return"},
                                {"key": "inflow", "arguments": {"currency": moeda}},
                                {"key": "income", "arguments": {"currency": moeda}}], ini, fm)
        v = _f(cols.get("value"))
        if k > -12 and (v or ant):
            out.append({"mes": m, "twr": _f(cols.get("time_weighted_return")), "ini": ant, "fim": v,
                        "fluxo": _f(cols.get("inflow")), "renda": _f(cols.get("income"))})
        ant = v
    return out


def _composto(rets):
    acc, ok = 1.0, False
    for r in rets:
        if r is not None:
            acc *= 1 + r
            ok = True
    return (acc - 1) if ok else None


def _series_bench(meses: list[str], lado: str) -> dict:
    """Retorno mensal dos benchmarks para os meses pedidos (AAAA-MM)."""
    arq = RAIZ / "data" / "banco_4um" / "series.json"
    if not meses or not arq.exists():
        return {}
    import json as _json
    try:
        s = _json.loads(arq.read_text(encoding="utf-8"))
    except Exception:
        return {}
    out = {}

    def por_mes(serie):
        d = {}
        for dt, v in zip(serie.get("datas", []), serie.get("valores", [])):
            if v is not None:
                d.setdefault(dt[:7], []).append((dt, float(v)))
        return d

    if lado == "offshore":
        sp = por_mes((s.get("fred") or {}).get("SP500") or {})
        ult = {m: sorted(v)[-1][1] for m, v in sp.items()}
        ms = sorted(ult)
        r = {}
        for i in range(1, len(ms)):
            r[ms[i]] = ult[ms[i]] / ult[ms[i - 1]] - 1
        if r:
            out["S&P 500"] = [r.get(m) for m in meses]
        tb = por_mes((s.get("fred") or {}).get("DGS3MO") or {})
        if tb:
            out["T-bill 3m"] = [((sum(x for _, x in tb[m]) / len(tb[m])) / 100 / 12) if m in tb else None for m in meses]
    else:
        cdi = por_mes((s.get("sgs") or {}).get("12") or {})
        if cdi:
            out["CDI"] = [_composto([x / 100 for _, x in cdi[m]]) if m in cdi else None for m in meses]
        ipca = por_mes((s.get("sgs") or {}).get("433") or {})
        if ipca:
            out["IPCA"] = [(ipca[m][0][1] / 100) if m in ipca else None for m in meses]
    return out


def _transacoes(pid, ini: date, fim: date, offshore_ids: set) -> list[dict]:
    body = {"data": {"type": "transaction_query", "attributes": {
        "columns": ["trade_date", "settlement_date", "type", "security", "value", "units", "description", "direct_owner"],
        "filters": [], "portfolio_type": "ENTITY", "portfolio_id": [int(pid)],
        "start_date": ini.isoformat(), "end_date": fim.isoformat()}}}
    try:
        r = _cli().call("query_transactions", payload=body)
    except Exception:
        return []
    out = []
    for x in r.get("data") or []:
        a = x.get("attributes") or {}
        tipo = a.get("type")
        dt = a.get("trade_date")
        if tipo in TIPOS_IGNORADOS or not dt or not (ini.isoformat() <= dt <= fim.isoformat()):
            continue
        dono = a.get("direct_owner") or {}
        sec = a.get("security") or {}
        ids = {dono.get("entity_id"), sec.get("entity_id")}
        lado = "offshore" if ids & offshore_ids else "onshore"
        conta = dono.get("name") or (sec.get("name") if not dono else None)
        out.append({"data": dt, "tipo": tipo, "tipo_pt": TRADUCAO_TIPO.get(tipo, tipo), "ativo": sec.get("name"),
                    "conta": conta, "valor": _f(a.get("value")), "quantidade": _f(a.get("units")),
                    "descricao": a.get("description"), "lado": lado,
                    "moeda": "USD" if lado == "offshore" else "BRL"})
    out.sort(key=lambda t: t["data"], reverse=True)
    return out


def _projetado(pid, ini: date, fim: date) -> dict:
    """{lado: [{ativo, fluxos[12]}]} a partir da View de fluxos projetados."""
    try:
        tot = _view(VIEW_PROJETADO, pid, ini, fim).get("total") or {}
    except Exception:
        return {}
    chaves = ["projected_cashflow"] + [f"projected_cashflow_{i}" for i in range(2, 13)]
    out = {}
    for lado_no in tot.get("children") or []:
        lado = _lado_no(lado_no.get("name"))
        if not lado:
            continue
        por_ativo = {}

        def anda(no):
            if no.get("grouping") == "security":
                c = no.get("columns") or {}
                fl = [_f(c.get(k)) or 0.0 for k in chaves]
                if any(fl):
                    a = por_ativo.setdefault(no.get("name"), [0.0] * 12)
                    for i, v in enumerate(fl):
                        a[i] += v
                return
            for f in no.get("children") or []:
                anda(f)
        anda(lado_no)
        out[lado] = [{"ativo": k, "fluxos": v} for k, v in por_ativo.items()]
    return out


def _mes_mais(d: date, k: int) -> str:
    m = d.month - 1 + k
    return f"{d.year + m // 12:04d}-{m % 12 + 1:02d}"


def _faixa_liquidez(dias) -> str:
    if dias is None or dias >= 99999:
        return "Ilíquido / sem prazo"
    if dias <= 1:
        return "Até D+1"
    if dias <= 5:
        return "D+2 a D+5"
    if dias <= 30:
        return "D+6 a D+30"
    if dias <= 180:
        return "D+31 a D+180"
    if dias <= 365:
        return "D+181 a D+365"
    return "Acima de 1 ano"


FAIXAS_LIQUIDEZ = ["Até D+1", "D+2 a D+5", "D+6 a D+30", "D+31 a D+180", "D+181 a D+365",
                   "Acima de 1 ano", "Ilíquido / sem prazo"]


def painel(codigo: str, data=None) -> dict:
    """Tudo que a tela de carteiras precisa, por segmento (consolidado, onshore, offshore)."""
    fim = _as_date(data) if data else _fim_mes_anterior(date.today())
    ini_mes = fim.replace(day=1)
    ini_12m = fim.replace(year=fim.year - 1) + timedelta(days=1)
    nos = _nos_do_cliente(codigo)
    pid, onid, offid = nos["person_id"], nos["onshore_id"], nos["offshore_id"]
    if not pid:
        raise ValueError(f"cliente {codigo} sem nó consolidado na Addepar")

    # câmbio da data-base (para somar o offshore no consolidado)
    off_brl = _valor(offid, fim, "BRL") if offid else None
    off_usd = _valor(offid, fim, "USD") if offid else None
    fx = (off_brl / off_usd) if (off_brl and off_usd) else None
    tem_offshore = bool(offid and (off_usd or 0) > 0)

    # tabela detalhada (uma chamada, os dois lados)
    det = _view(VIEW_DETALHADO, pid, ini_mes, fim)
    lados_det = {}
    for no in (det.get("total") or {}).get("children") or []:
        lado = _lado_no(no.get("name"))
        if lado:
            lados_det[lado] = _linha_detalhada(no, 0)
    bench_tab = [{"nome": b.get("name"), "periodo": _f((b.get("columns") or {}).get("time_weighted_return")),
                  "ano": _f((b.get("columns") or {}).get("time_weighted_return_2")),
                  "m12": _f((b.get("columns") or {}).get("time_weighted_return_3"))}
                 for b in det.get("benchmarks") or []]

    offshore_ids = {offid} | {c["id"] for c in nos["contas"] if c["lado"] == "offshore"}
    offshore_ids.discard(None)
    trans = _transacoes(pid, ini_12m, fim, offshore_ids)
    proj = _projetado(pid, ini_mes, fim)
    meses_proj = [_mes_mais(fim, k) for k in range(1, 13)]

    def segmento(nome):
        lados = ["onshore", "offshore"] if nome == "consolidado" else [nome]
        moeda = "USD" if nome == "offshore" else "BRL"

        def conv(v, lado):  # para o consolidado, offshore em R$
            if v is None:
                return None
            if nome == "consolidado" and lado == "offshore":
                return v * fx if fx else None
            return v

        node = {"consolidado": pid, "onshore": onid, "offshore": offid}[nome]
        if nome == "offshore":   # a View mensal sai em R$; o offshore é acompanhado em US$
            m_brl = _mensal(node, fim)
            mensal = _mensal_moeda(node, fim, "USD", m_brl[0]["mes"] if m_brl else None)
        else:
            mensal = _mensal(node, fim)
        meses = [m["mes"] for m in mensal]
        mes_atual = mensal[-1] if mensal and mensal[-1]["mes"] == fim.strftime("%Y-%m") else None
        ano_atual = [m["twr"] for m in mensal if m["mes"].startswith(str(fim.year))]
        resumo = {
            "ini": mes_atual["ini"] if mes_atual else None,
            "fim": mes_atual["fim"] if mes_atual else None,
            "fluxo": mes_atual["fluxo"] if mes_atual else None,
            "renda": mes_atual["renda"] if mes_atual else None,
            "twr_mes": mes_atual["twr"] if mes_atual else None,
            "twr_ano": _composto(ano_atual),
            "twr_12m": _composto([m["twr"] for m in mensal]),
        }

        # tabela de alocação e classes
        arvore = [lados_det[l] for l in lados if l in lados_det]
        if nome != "consolidado" and arvore:   # part. relativa ao lado
            tot = arvore[0]["fim"] or 0

            def reparte(l):
                l["part"] = (l["fim"] / tot) if (tot and l["fim"] is not None) else None
                for f in l["filhos"]:
                    reparte(f)
            import copy
            arvore = [copy.deepcopy(arvore[0])]
            reparte(arvore[0])
        for l in arvore:
            l["moeda"] = "USD" if l["nome"].lower().startswith("offshore") else "BRL"

        classes = []
        for l in arvore:
            for c in l["filhos"]:
                classes.append({"nome": c["nome"], "lado": l["moeda"], "fim": c["fim"], "fim_conv": conv(c["fim"], "offshore" if l["moeda"] == "USD" else "onshore"),
                                "periodo": c["periodo"], "ano": c["ano"], "m12": c["m12"], "mov": c["mov"]})

        folhas = []
        for l in arvore:
            saco = []
            _folhas_linha(l, saco)
            lado_l = "offshore" if l["moeda"] == "USD" else "onshore"
            for f in saco:
                f.update(lado=lado_l, moeda=l["moeda"], fim_conv=conv(f["fim"], lado_l))
                f.pop("filhos", None)
            folhas += saco

        # liquidez
        liq = {k: 0.0 for k in FAIXAS_LIQUIDEZ}
        for f in folhas:
            if f["fim_conv"]:
                liq[_faixa_liquidez(f["liquidez"])] += f["fim_conv"]
        liquidez = [{"faixa": k, "valor": v} for k, v in liq.items()]

        # instituições (carteira)
        inst = {}
        for f in folhas:
            if f["fim_conv"]:
                k = f["carteira"] or ("Offshore" if f["lado"] == "offshore" else "Sem carteira")
                inst[k] = inst.get(k, 0.0) + f["fim_conv"]

        # vencimentos futuros
        venc = sorted([{"ativo": f["nome"], "carteira": f["carteira"], "vencimento": f["vencimento"][:10],
                        "valor": f["fim"], "moeda": f["moeda"], "valor_conv": f["fim_conv"]}
                       for f in folhas if f.get("vencimento") and f["vencimento"][:10] > fim.isoformat() and f["fim"]],
                      key=lambda v: v["vencimento"])

        # fluxo projetado (juros + amortização + vencimento)
        datas_venc = {f["nome"]: f["vencimento"][:7] for f in folhas if f.get("vencimento")}
        proj_lista, proj_mes = [], [0.0] * 12
        for lado in lados:
            for p in proj.get(lado, []):
                fl = [conv(v, lado) or 0.0 for v in p["fluxos"]]
                prox = next((i for i, v in enumerate(fl) if v), None)
                for i, v in enumerate(fl):
                    proj_mes[i] += v
                proj_lista.append({"ativo": p["ativo"], "proximo_mes": meses_proj[prox] if prox is not None else None,
                                   "proximo_valor": fl[prox] if prox is not None else None, "total_12m": sum(fl),
                                   "vencimento": datas_venc.get(p["ativo"]),
                                   "moeda": "USD" if (lado == "offshore" and nome != "consolidado") else "BRL"})
        proj_lista.sort(key=lambda p: (p["proximo_mes"] or "9999"))

        # transações do segmento (em moeda original; no consolidado, offshore em R$ para os somatórios)
        tr = [t for t in trans if t["lado"] in lados]

        def por_mes(tipos, sinal=None):
            d = {}
            for t in tr:
                if t["tipo"] in tipos and t["valor"] is not None:
                    v = conv(t["valor"], t["lado"]) or 0.0
                    if sinal == "+" and v < 0 or sinal == "-" and v > 0:
                        continue
                    d[t["data"][:7]] = d.get(t["data"][:7], 0.0) + v
            return d
        meses_12 = [_mes_mais(fim, k) for k in range(-11, 1)]
        juros_m = por_mes(TIPOS_JUROS)
        amort_m = por_mes(TIPOS_AMORTIZACAO)
        ent_m = por_mes(TIPOS_ENTRADA_SAIDA | {"Transfer In", "Transfer Out"}, "+")
        sai_m = por_mes(TIPOS_ENTRADA_SAIDA | {"Transfer In", "Transfer Out"}, "-")
        # aportes e resgates do cliente: fluxo líquido mensal da Addepar (o mesmo do TWR)
        fluxo_m = {m["mes"]: m["fluxo"] for m in mensal}

        return {
            "moeda": moeda,
            "resumo": resumo,
            "mensal": mensal,
            "bench_mensal": _series_bench(meses, "offshore" if nome == "offshore" else "onshore"),
            "bench_tabela": bench_tab,
            "classes": classes,
            "arvore": arvore,
            "liquidez": liquidez,
            "instituicoes": sorted([{"nome": k, "valor": v} for k, v in inst.items()], key=lambda x: -x["valor"]),
            "vencimentos": venc,
            "projetado": {"meses": meses_proj, "total_mes": proj_mes, "ativos": proj_lista},
            "fluxo": {"meses": meses_12,
                      "juros": [juros_m.get(m, 0.0) for m in meses_12],
                      "amortizacoes": [amort_m.get(m, 0.0) for m in meses_12],
                      "entradas": [ent_m.get(m, 0.0) for m in meses_12],
                      "saidas": [sai_m.get(m, 0.0) for m in meses_12],
                      "liquido": [fluxo_m.get(m) for m in meses_12]},
            "juros_lista": [t for t in tr if t["tipo"] in TIPOS_JUROS],
            "amortizacoes_lista": [t for t in tr if t["tipo"] in TIPOS_AMORTIZACAO],
            "entradas_saidas_lista": [t for t in tr if t["tipo"] in TIPOS_ENTRADA_SAIDA],
            "transacoes": tr,
        }

    segs = {"consolidado": segmento("consolidado"), "onshore": segmento("onshore") if onid else None,
            "offshore": segmento("offshore") if tem_offshore else None}
    return {"codigo": codigo, "data": fim.isoformat(), "fx": fx, "tem_offshore": tem_offshore,
            "tem_onshore": bool(onid), "segmentos": segs}


if __name__ == "__main__":
    import json
    if len(sys.argv) > 1 and sys.argv[1] == "painel":
        print(json.dumps(painel(sys.argv[2] if len(sys.argv) > 2 else "WM067",
                                sys.argv[3] if len(sys.argv) > 3 else None), ensure_ascii=False, indent=1, default=str))
        sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "detalhe":
        print(json.dumps(detalhe(sys.argv[2] if len(sys.argv) > 2 else "WM067",
                                 sys.argv[3] if len(sys.argv) > 3 else "2026-10-31"), ensure_ascii=False, indent=2))
        sys.exit(0)
    cod = sys.argv[1] if len(sys.argv) > 1 else "WM067"
    dt = sys.argv[2] if len(sys.argv) > 2 else "2026-10-31"
    if cod.lower() in ("--lista", "lista", "clientes"):
        print(json.dumps(listar_clientes(), ensure_ascii=False, indent=2))
    else:
        print(json.dumps(montar(cod, dt), ensure_ascii=False, indent=2))
