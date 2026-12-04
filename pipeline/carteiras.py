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


if __name__ == "__main__":
    import json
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
