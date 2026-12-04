"""
Setor externo do Brasil (Macro → Setor externo):

- Banco Central (SGS, balanço de pagamentos BPM6, mensal, US$ milhões): transações correntes, investimento
  direto no país (IDP), investimento estrangeiro em carteira (ações e títulos), balança comercial do balanço
  de pagamentos e reservas internacionais (conceito liquidez, diária). Códigos conferidos no catálogo de
  dados abertos do BC.
- Comex Stat (Ministério do Desenvolvimento, Indústria, Comércio e Serviços, API oficial): exportações e
  importações mensais (FOB, US$), exportações por produto (posições do Sistema Harmonizado) e por destino.

Banco de dados da 4UM (4UM_MERCADO, comex.fluxo_mensal) primeiro para os totais, os destinos e a União Europeia:
exportar_banco() (com a VPN, via pipeline.comite_4um) grava as séries mensais em data/banco_4um/comex.json; na
atualização diária essa cópia vale nos meses que cobre e a API do Comex Stat só completa os meses mais novos (ou
tudo, sem a cópia). Os produtos ficam só na API: o banco guarda o capítulo do SH (2 dígitos), não a posição (4).

Cada parte que falhar fica com a versão anterior. Saída: site/dados/setor_externo.json.
Uso: py -m pipeline.setor_externo  ·  exportação do banco: py -c "from pipeline.setor_externo import exportar_banco; print(exportar_banco())"
"""

import json
import time
from datetime import date, datetime

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE, sem_segredos
from pipeline.banco_4um import completar, copia, serie_de_json
from pipeline.macro import _empacotar, _regrediu, baixar_sgs

ARQ = DIR_DADOS_SITE / "setor_externo.json"
SERIES_BC = {
    "tc_mensal": (22701, "Transações correntes — saldo mensal", "US$ milhões"),
    "tc_12m": (24419, "Transações correntes — acumulado em 12 meses", "US$ milhões"),
    "tc_pib": (23079, "Transações correntes — 12 meses em % do PIB", "% PIB"),
    "idp_mensal": (22885, "Investimento direto no país (IDP) — líquido no mês", "US$ milhões"),
    "carteira_mensal": (22924, "Investimento estrangeiro em carteira — líquido no mês", "US$ milhões"),
    "carteira_acoes": (22927, "Investimento estrangeiro em ações — líquido no mês", "US$ milhões"),
    "carteira_titulos": (22939, "Investimento estrangeiro em títulos de dívida — líquido no mês", "US$ milhões"),
    "bp_exportacoes": (22708, "Exportação de bens (balanço de pagamentos)", "US$ milhões"),
    "bp_importacoes": (22709, "Importação de bens (balanço de pagamentos)", "US$ milhões"),
    "reservas": (13982, "Reservas internacionais — conceito liquidez", "US$ milhões"),
}

URL_COMEX = "https://api-comexstat.mdic.gov.br/general?language=pt"
# Produtos que movem as empresas da B3 (posição de 4 dígitos do Sistema Harmonizado)
PRODUTOS = {
    "2601": "Minério de ferro", "2709": "Petróleo bruto", "1201": "Soja em grão", "2304": "Farelo de soja", "1005": "Milho",
    "0202": "Carne bovina congelada", "0207": "Carne de frango", "4703": "Celulose", "1701": "Açúcar", "0901": "Café",
    "5201": "Algodão", "7207": "Aço semiacabado", "8802": "Aviões", "2710": "Derivados de petróleo",
}
DESTINOS = ["China", "Estados Unidos", "Argentina", "Países Baixos (Holanda)", "Espanha", "Singapura", "Índia", "Chile", "México", "Japão"]
INICIO_COMEX = 2015
# Bloco "União Europeia - UE" (economicBlock da API): composição atual aplicada a todo o histórico (sem o Reino
# Unido também antes do Brexit), com territórios que o Comex Stat registra à parte. Conferido na API em dez/2026.
UE_COMEX = ["Alemanha", "Áustria", "Bélgica", "Bulgária", "Chipre", "Croácia", "Dinamarca", "Eslováquia", "Eslovênia", "Espanha",
            "Estônia", "Finlândia", "França", "Grécia", "Hungria", "Irlanda", "Itália", "Letônia", "Lituânia", "Luxemburgo", "Malta",
            "Países Baixos (Holanda)", "Polônia", "Portugal", "Romênia", "Suécia", "Tcheca, República", "Aland, Ilhas", "Andorra",
            "Canárias, Ilhas", "Guadalupe", "Guiana Francesa", "Martinica", "Mayotte", "Reunião", "San Marino",
            "São Martinho, Ilha de (parte francesa)"]
NOMES_COMEX = {"exportacoes": "Exportações (FOB)", "importacoes": "Importações (FOB)"}


REVISAO_COMEX_DIAS = 7  # mesmo com o último mês em dia, refaz uma vez por semana para pegar as revisões


class LimiteComex(RuntimeError):
    """A API recusou por excesso de consultas: insistir só piora; nova tentativa no dia seguinte."""


def _comex(corpo, tentativas=3):
    for i in range(tentativas):
        try:
            r = requests.post(URL_COMEX, json=corpo, timeout=120, headers={"Content-Type": "application/json"})
            if r.status_code == 429:
                raise LimiteComex("Comex Stat: HTTP 429 (limite de consultas)")
            r.raise_for_status()
            return r.json()["data"]["list"]
        except (requests.RequestException, ValueError, KeyError) as e:
            if i == tentativas - 1:
                raise RuntimeError(f"Comex Stat: {e}") from None
            time.sleep(20 * (i + 1))


def _mes_esperado(hoje):
    """Último mês que já pode ter sido divulgado (o Comex Stat publica o mês no começo do mês seguinte)."""
    return f"{hoje.year - 1}-12" if hoje.month == 1 else f"{hoje.year}-{hoje.month - 1:02d}"


def _motivo_comex(anterior, hoje):
    """Por que consultar o Comex Stat nesta execução (None = não precisa). No máximo uma tentativa por dia.
    Olha os produtos, que só vêm da API (totais e destinos podem estar em dia pela cópia do banco 4UM)."""
    if anterior.get("comex_tentado_em") == hoje.isoformat():
        return None
    ultimo = _ultimo_produto(anterior.get("comex"))
    if ultimo == "0000-00":
        return "sem histórico"
    if ultimo < _mes_esperado(hoje):
        return "mês novo"
    ok_em = anterior.get("comex_ok_em")
    if not ok_em or (hoje - date.fromisoformat(ok_em)).days >= REVISAO_COMEX_DIAS:
        return "revisão semanal"
    return None


def _serie_mensal(lista, campo="metricFOB"):
    pontos = {}
    for x in lista:
        d = pd.Timestamp(int(x["year"]), int(x["monthNumber"]), 1)
        pontos[d] = pontos.get(d, 0.0) + float(x[campo])
    return pd.Series(pontos).sort_index()


def _comex_banco():
    """Séries da cópia do banco 4UM (US$ milhões): {'exportacoes', 'importacoes', 'destinos': {país: série}} ou None."""
    c = copia("comex")
    if not c:
        return None
    d = c["dados"]
    saida = {k: serie_de_json(d.get(k)) for k in NOMES_COMEX}
    saida["destinos"] = {p: s for p, s in ((p, serie_de_json(v)) for p, v in (d.get("destinos") or {}).items()) if s is not None}
    return saida if saida.get("exportacoes") is not None else None


def _ultimo_mes(s):
    return s.index[-1].strftime("%Y-%m") if s is not None and not s.empty else "0000-00"


def _ultimo_produto(cx):
    """Último mês dos produtos (a parte que só vem da API)."""
    return max([(v.get("datas") or ["0000-00"])[-1][:7] for v in ((cx or {}).get("produtos") or {}).values()] or ["0000-00"])


def _com_banco(cx, banco):
    """Totais e destinos: banco nos meses que ele cobre, a versão da API (cx) completa os mais novos."""
    if not banco:
        return cx

    saida = dict(cx)
    for k, nome in NOMES_COMEX.items():
        s = completar(banco.get(k), serie_de_json(cx.get(k)))
        if s is not None and not s.empty:
            saida[k] = _empacotar(s, nome, "US$ milhões", casas=1)
    destinos, antes = {}, cx.get("destinos") or {}
    for pais in DESTINOS + ["União Europeia"]:
        s = completar(banco["destinos"].get(pais), serie_de_json(antes.get(pais)))
        if s is not None and not s.empty:
            destinos[pais] = _empacotar(s, pais, "US$ milhões", casas=1)
    saida["destinos"] = destinos
    return saida


def comex(anterior=None, so_produtos=False):
    """so_produtos=True: a cópia do banco já cobre o último mês divulgado e só os produtos (SH4) vêm da API;
    totais e destinos ficam os da versão anterior (o banco é sobreposto depois, em _com_banco)."""
    hoje = date.today()
    # A API aplica o intervalo de meses a cada ano (de jan/2015 a out/2026 = só janeiro a outubro de todos os anos):
    # por isso o período vai até dezembro do ano corrente (meses ainda não divulgados simplesmente não vêm)
    periodo = {"from": f"{INICIO_COMEX}-01", "to": f"{hoje.year}-12"}
    saida = {}
    if so_produtos:
        saida = {k: v for k, v in (anterior or {}).items() if k in NOMES_COMEX}
    for fluxo in () if so_produtos else ("export", "import"):
        s = _serie_mensal(_comex({"flow": fluxo, "monthDetail": True, "period": periodo, "filters": [], "details": [], "metrics": ["metricFOB"]}))
        saida[{"export": "exportacoes", "import": "importacoes"}[fluxo]] = _empacotar(s / 1e6, f"{'Exportações' if fluxo == 'export' else 'Importações'} (FOB)", "US$ milhões", casas=1)
        time.sleep(5)
    lista = _comex({"flow": "export", "monthDetail": True, "period": periodo, "filters": [{"filter": "heading", "values": list(PRODUTOS)}],
                    "details": ["heading"], "metrics": ["metricFOB"]})
    produtos = {}
    for cod, nome in PRODUTOS.items():
        s = _serie_mensal([x for x in lista if x.get("headingCode") == cod])
        if not s.empty:
            produtos[cod] = {**_empacotar(s / 1e6, nome, "US$ milhões", casas=1), "codigo": cod}
    saida["produtos"] = produtos
    if so_produtos:
        saida["destinos"] = (anterior or {}).get("destinos") or {}
        if len(produtos) < 8:
            raise RuntimeError("Comex Stat: resposta incompleta")
        return saida
    time.sleep(5)
    lista = _comex({"flow": "export", "monthDetail": True, "period": periodo, "filters": [], "details": ["country"], "metrics": ["metricFOB"]})
    destinos = {}
    for pais in DESTINOS:
        s = _serie_mensal([x for x in lista if x.get("country") == pais])
        if not s.empty:
            destinos[pais] = _empacotar(s / 1e6, pais, "US$ milhões", casas=1)
    time.sleep(5)
    blocos = _comex({"flow": "export", "monthDetail": True, "period": periodo, "filters": [], "details": ["economicBlock"], "metrics": ["metricFOB"]})
    ue = _serie_mensal([x for x in blocos if "Europeia" in (x.get("economicBlock") or "")])
    if not ue.empty:
        destinos["União Europeia"] = _empacotar(ue / 1e6, "União Europeia", "US$ milhões", casas=1)
    saida["destinos"] = destinos
    if "exportacoes" not in saida or len(produtos) < 8:
        raise RuntimeError("Comex Stat: resposta incompleta")
    return saida


def banco_central(anteriores):
    saida, falhas = {}, []
    for chave, (cod, nome, un) in SERIES_BC.items():
        try:
            diaria = chave == "reservas"
            nova = baixar_sgs(cod, inicio=2000, janela=10 if diaria else 30)
            if diaria:  # reservas: posição no fim de cada mês
                nova = nova.resample("MS").last().dropna()
            problema = _regrediu(nova, (anteriores or {}).get(chave))
            if problema:
                raise RuntimeError(problema)
            saida[chave] = _empacotar(nova, nome, un, casas=1)
        except Exception as e:  # noqa: BLE001
            falhas.append(f"{chave} (SGS {cod}): {e}"[:200])
            if anteriores and chave in anteriores:
                saida[chave] = anteriores[chave]
    # IDP e carteira em 12 meses; IDP em % do PIB pelo PIB em dólares implícito nas transações correntes (TC 12m ÷ TC % PIB)
    def ser(k):
        return pd.Series(saida[k]["valores"], index=pd.to_datetime(saida[k]["datas"]), dtype=float) if k in saida else None
    for k, nome in (("idp_mensal", "Investimento direto no país — 12 meses"), ("carteira_mensal", "Investimento estrangeiro em carteira — 12 meses"),
                    ("carteira_acoes", "Investimento estrangeiro em ações — 12 meses")):
        s = ser(k)
        if s is not None:
            saida[k.replace("_mensal", "") + "_12m" if k.endswith("_mensal") else f"{k}_12m"] = _empacotar(s.rolling(12).sum().dropna(), nome, "US$ milhões", casas=1)
    tc12, tcpib, idp12 = ser("tc_12m"), ser("tc_pib"), ser("idp_12m") if "idp_12m" in saida else None
    if tc12 is not None and tcpib is not None and idp12 is not None:
        pib_usd = (tc12 / (tcpib / 100)).replace([float("inf"), -float("inf")], float("nan"))
        saida["idp_pib"] = _empacotar((idp12 / pib_usd * 100).dropna(), "Investimento direto no país — 12 meses em % do PIB", "% PIB", casas=2)
    return saida, falhas


def gerar():
    anterior = json.loads(ARQ.read_text(encoding="utf-8")) if ARQ.exists() else {}
    falhas = []
    bc, f = banco_central(anterior.get("bc"))
    falhas += f
    hoje = date.today()
    cx = anterior.get("comex", {})
    controle = {k: anterior.get(k) for k in ("comex_tentado_em", "comex_ok_em", "comex_aviso")}
    motivo = _motivo_comex(anterior, hoje)
    banco = _comex_banco()
    # cópia do banco com o último mês divulgado: da API só os produtos (e sem sonda, o mês já saiu)
    banco_em_dia = banco is not None and _ultimo_mes(banco["exportacoes"]) >= _mes_esperado(hoje)
    if motivo:
        controle["comex_tentado_em"] = hoje.isoformat()
        try:
            # sonda de um mês só: se o mês novo ainda não saiu, não faz as consultas grandes
            sem_mes_novo = motivo == "mês novo" and not banco_em_dia and not any(float(x.get("metricFOB") or 0) > 0 for x in _comex(
                {"flow": "export", "monthDetail": True, "period": {"from": _mes_esperado(hoje), "to": _mes_esperado(hoje)},
                 "filters": [], "details": [], "metrics": ["metricFOB"]}))
            if sem_mes_novo:
                controle["comex_aviso"] = f"{_mes_esperado(hoje)} ainda não divulgado pelo Comex Stat"
            else:
                cx = comex(cx, so_produtos=banco_em_dia)
                controle.update(comex_ok_em=hoje.isoformat(), comex_aviso=None)
        except Exception as e:  # noqa: BLE001
            controle["comex_aviso"] = f"{e}"[:200]
            # só é falha se faltar dado: na revisão semanal, a versão anterior continua completa
            if motivo != "revisão semanal":
                falhas.append(f"Comex Stat ({motivo}): {e}"[:200])
    elif controle.get("comex_aviso") and "não divulgado" not in controle["comex_aviso"] \
            and _ultimo_produto(cx) < _mes_esperado(hoje):
        falhas.append(f"Comex Stat (tentativa de hoje, nova amanhã): {controle['comex_aviso']}"[:200])
    cx = _com_banco(cx, banco)
    if not bc and not cx:
        raise RuntimeError("nenhuma fonte do setor externo respondeu")
    falhas = [sem_segredos(x) for x in falhas]
    ARQ.write_text(json.dumps({"gerado_em": datetime.now().isoformat(timespec="minutes"), "bc": bc, "comex": cx, "falhas": falhas,
                               **controle}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"   Comex Stat: {'consultado (' + motivo + (', só produtos' if banco_em_dia else '') + ')' if motivo else 'não consultado (já em dia ou já tentado hoje)'}"
          f"; banco 4UM: {'até ' + _ultimo_mes(banco['exportacoes']) + ' (exportado em ' + copia('comex')['gerado_em'] + ')' if banco else 'sem cópia'}")
    ult = (cx.get("exportacoes") or {}).get("datas", ["—"])[-1]
    print(f"✅ setor externo: {len(bc)} séries do BC; Comex até {ult}; {len(falhas)} falhas")
    for x in falhas:
        print("   ⚠️", x)
    return ARQ


# ---------------- exportação do banco da 4UM (com a VPN) ----------------
def exportar_banco():
    """Cópia do que este módulo usa do banco (4UM_MERCADO, comex.fluxo_mensal) em data/banco_4um/comex.json:
    exportações e importações totais, exportações por destino (DESTINOS) e para a União Europeia (UE_COMEX), mensais,
    em US$ milhões, desde INICIO_COMEX. Os países são casados pelo nome do Comex Stat (comex.dim_pais_comexstat),
    o mesmo que a API devolve em 'country'."""
    from pipeline.banco_4um import consultar, salvar, serie_json

    def lista(nomes):
        return ",".join("N'" + n.replace("'", "''") + "'" for n in nomes)

    inicio = f"'{INICIO_COMEX}-01-01'"
    tot = consultar(f"SELECT mes, fluxo, SUM(vl_fob) / 1e6 AS v FROM comex.fluxo_mensal WHERE mes >= {inicio} GROUP BY mes, fluxo", "4UM_MERCADO")
    paises = consultar(f"SELECT f.mes, p.nome_pt AS pais, SUM(f.vl_fob) / 1e6 AS v FROM comex.fluxo_mensal f "
                       f"JOIN comex.dim_pais_comexstat p ON p.co_pais = f.co_pais WHERE f.fluxo = 'E' AND f.mes >= {inicio} "
                       f"AND p.nome_pt IN ({lista(DESTINOS)}) GROUP BY f.mes, p.nome_pt", "4UM_MERCADO")
    ue = consultar(f"SELECT f.mes, SUM(f.vl_fob) / 1e6 AS v FROM comex.fluxo_mensal f JOIN comex.dim_pais_comexstat p ON p.co_pais = f.co_pais "
                   f"WHERE f.fluxo = 'E' AND f.mes >= {inicio} AND p.nome_pt IN ({lista(UE_COMEX)}) GROUP BY f.mes", "4UM_MERCADO")
    faltam = set(DESTINOS) - set(paises["pais"])
    if faltam:
        raise RuntimeError(f"Comex no banco: destinos sem dados {sorted(faltam)}")

    def serie(df):
        return serie_json(pd.Series(df["v"].astype(float).values, index=pd.to_datetime(df["mes"])), casas=12)

    dados = {"exportacoes": serie(tot[tot["fluxo"] == "E"]), "importacoes": serie(tot[tot["fluxo"] == "I"]),
             "destinos": {**{p: serie(paises[paises["pais"] == p]) for p in DESTINOS}, "União Europeia": serie(ue)}}
    arq = salvar("comex", dados)
    return f"Comex: {len(dados['exportacoes']['datas'])} meses até {dados['exportacoes']['datas'][-1][:7]}, {len(dados['destinos'])} destinos ({arq.stat().st_size // 1024} KB)"


if __name__ == "__main__":
    gerar()
