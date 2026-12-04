"""
Brasil › Juros: índices de renda fixa da ANBIMA, mês a mês, comparados com CDI e IPCA.

- IDA (debêntures): IDA-Geral, IDA-DI, IDA-IPCA, IDA-IPCA Infraestrutura (incentivadas) e IDA-IPCA ex-Infraestrutura;
  também a taxa média (ponderada pelo peso) das debêntures de IDA-IPCA Infra/ex-Infra e IDA-DI no fim de cada mês;
- IMA (títulos públicos): IMA-B, IMA-B 5, IMA-B 5+, IMA-S, IRF-M 1, IRF-M 1+, com o yield do IMA-B 5 e 5+;
- IDkA IPCA 2A, 3A e 5A (duration fixa), com a taxa de juro real;
- CDI e IPCA mensais do Banco Central (SGS 4391 e 433).

Fonte ANBIMA: páginas públicas de download (www.anbima.com.br/informacoes/ida, ima e idka), um dia por consulta.
Guarda cada fim de mês já baixado em data/pipeline/anbima/{data}.json: só os meses novos e o mês corrente são consultados.

Saída: site/dados/indices_rf.json
Uso: py -m pipeline.indices_rf
"""

import json
import re
from datetime import date, timedelta

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO, banco

INICIO = date(2019, 12, 1)   # o primeiro retorno mensal é jan/2020
DIR_CACHE = DIR_INTERMEDIARIO / "anbima"
SAIDA = DIR_DADOS_SITE / "indices_rf.json"
H = {"User-Agent": "Mozilla/5.0 (Painel de Gestao WM)"}
BASE = "https://www.anbima.com.br/informacoes/"

IDA = {"IDA - GERAL": "IDA-Geral", "IDA - DI": "IDA-DI", "IDA - IPCA": "IDA-IPCA", "IDA - IPCA Infraestrutura": "IDA-IPCA Infra",
       "IDA - IPCA ex-Infraestrutura": "IDA-IPCA ex-Infra"}
IMA = {"IMA-B": "IMA-B", "IMA-B 5": "IMA-B 5", "IMA-B 5+": "IMA-B 5+", "IMA-S": "IMA-S", "IRF-M 1": "IRF-M 1", "IRF-M 1+": "IRF-M 1+"}
IDKA = {"IDkA IPCA 2A": "IDkA IPCA 2A", "IDkA IPCA 3A": "IDkA IPCA 3A", "IDkA IPCA 5A": "IDkA IPCA 5A"}
CARTEIRAS_IDA = {"IPCA_INFRAESTRUTURA": "IDA-IPCA Infra", "IPCA_EX_INFRAESTRUTURA": "IDA-IPCA ex-Infra", "DI": "IDA-DI"}


def _n(t):
    t = (t or "").strip()
    if not t or t == "--":
        return None
    try:
        return float(t.replace(".", "").replace(",", "."))
    except ValueError:
        return None


def _post(s, caminho, dados):
    """O servidor da ANBIMA às vezes devolve erro 500: até 3 tentativas; depois, texto vazio (a data fica sem dado)."""
    import time
    for k in range(3):
        try:
            r = s.post(BASE + caminho, data=dados, headers={"Referer": BASE + caminho.split("/")[0] + "/"}, timeout=90)
            r.raise_for_status()
            return r.content.decode("latin1")
        except requests.RequestException as e:
            erro = e
            time.sleep(3 * (k + 1))
    print(f"  ANBIMA {caminho} {dados.get('DataIniD') or dados.get('Dt_Ref') or dados.get('DataIni')}: {erro!r}"[:200], flush=True)
    return ""


def _linhas(texto):
    return [l.split(";") for l in texto.splitlines() if ";" in l]


def _taxa_media(s, indice, d):
    """Taxa indicativa média das debêntures do índice, ponderada pelo peso (só as com taxa), e a duration média."""
    t = _post(s, "ida/IDA_down.asp", {"tipo": "cd", "indice": indice, "escolha": "2", "Idioma": "PT", "saida": "csv",
                                      "DataIniD": d.strftime("%d/%m/%Y"), "DataIniM": d.strftime("%m/%Y")})
    linhas = _linhas(t)
    cab = next((i for i, l in enumerate(linhas) if "Taxa Indicativa (% a.a.)" in l), None)
    if cab is None:
        return None
    C = {c: i for i, c in enumerate(linhas[cab])}
    soma = peso = dur = 0.0
    for l in linhas[cab + 1:]:
        if len(l) < len(C) - 1:
            continue
        tx, p, du = _n(l[C["Taxa Indicativa (% a.a.)"]]), _n(l[C["Peso (%)"]]), _n(l[C["Duration (d.u.)"]])
        if indice == "DI" and tx and tx > 20:   # cotada em % do CDI (ex.: 110%), não em CDI + spread
            continue
        if tx and p:
            soma, peso, dur = soma + tx * p, peso + p, dur + (du or 0) * p
    return {"taxa": round(soma / peso, 4), "duration": round(dur / peso)} if peso else None


def _dia(s, d):
    """Números-índice (e taxas) de todos os índices numa data; None se a ANBIMA não tem a data (feriado/fim de semana)."""
    # IMA: histórico completo na ANBIMA. IDA e IDkA: o download aberto só tem alguns dias recentes (entram quando houver).
    # resumo: retornos no mês, no ano, em 12 e 24 meses que a própria ANBIMA publica no dia
    db = banco.anbima_dia(d)   # banco da 4UM (4UM_ANBIMA) primeiro; sem a data, páginas da ANBIMA
    if db and any(nm in db["indices"] for nm in IMA.values()):
        for codigo, nome in (CARTEIRAS_IDA.items() if any(nm in db["indices"] for nm in IDA.values()) else []):
            try:
                tm = _taxa_media(s, codigo, d)   # taxa média das debêntures: não está no banco
                if tm:
                    db["taxas"][nome] = tm
            except Exception as e:
                print(f"  {nome} {d}: {e!r}"[:200], flush=True)
        return db
    out = {"indices": {}, "taxas": {}, "resumo": {}}
    rs = lambda l, i: {"mes": _n(l[i]), "ano": _n(l[i + 1]), "m12": _n(l[i + 2]), "m24": _n(l[i + 3])}
    ida = _post(s, "ida/IDA_down.asp", {"tipo": "qr", "indice": "GERAL", "escolha": "2", "Idioma": "PT", "saida": "csv",
                                        "DataIniD": d.strftime("%d/%m/%Y"), "DataIniM": d.strftime("%m/%Y")})
    for l in _linhas(ida):
        if l[0].strip() in IDA and len(l) > 8:
            out["indices"][IDA[l[0].strip()]] = _n(l[2])
            out["resumo"][IDA[l[0].strip()]] = rs(l, 4)
    ima = _post(s, "ima/ima-sh-down.asp", {"Tipo": "", "DataRef": "", "Pai": "ima", "escolha": "2", "Idioma": "PT", "saida": "csv",
                                          "Dt_Ref": d.strftime("%d/%m/%Y")})
    linhas = _linhas(ima)
    cab = next((l for l in linhas if l[0].startswith("Índice") or l[0].startswith("\xcdndice")), None)
    iy = cab.index("Yield") if cab and "Yield" in cab else None
    for l in linhas:
        if l[0].strip() in IMA and len(l) > 9:
            out["indices"][IMA[l[0].strip()]] = _n(l[2])
            out["resumo"][IMA[l[0].strip()]] = rs(l, 4)
            if iy is not None and l[0].strip() in ("IMA-B 5", "IMA-B 5+", "IMA-B"):
                out["taxas"][IMA[l[0].strip()]] = {"taxa": _n(l[iy]), "duration": _n(l[9])}
    idka = _post(s, "idka/IDkA-down.asp", {"Idioma": "PT", "saida": "csv", "escolha": "2", "DataIni": d.strftime("%d/%m/%Y"),
                                           "Dt_Ref_Ver": d.strftime("%Y%m%d")})
    for l in _linhas(idka):
        if len(l) > 9 and l[1].strip() in IDKA:
            out["indices"][IDKA[l[1].strip()]] = _n(l[2])
            out["taxas"][IDKA[l[1].strip()]] = {"taxa": _n(l[9])}
            out["resumo"][IDKA[l[1].strip()]] = {"mes": _n(l[4]), "ano": _n(l[5]), "m12": _n(l[6]), "m24": None}
    if not any(nm in out["indices"] for nm in IMA.values()):
        return None
    for codigo, nome in (CARTEIRAS_IDA.items() if any(nm in out["indices"] for nm in IDA.values()) else []):
        try:
            tm = _taxa_media(s, codigo, d)
            if tm:
                out["taxas"][nome] = tm
        except Exception as e:
            print(f"  {nome} {d}: {e!r}"[:200], flush=True)
    return out


def _ultimo_util(s, d, cache_ok=True):
    """Último dia com dados da ANBIMA até `d` (volta até 7 dias): (data, dados)."""
    for k in range(8):
        x = d - timedelta(days=k)
        if x.weekday() >= 5:
            continue
        arq = DIR_CACHE / f"{x.isoformat()}.json"
        if cache_ok and arq.exists():
            return x, json.loads(arq.read_text(encoding="utf-8"))
        dd = _dia(s, x)
        if dd:
            return x, dd
    return None, None


def _fim_meses():
    hoje = date.today()
    out, m = [], INICIO
    while (m.year, m.month) < (hoje.year, hoje.month):
        prox = date(m.year + (m.month == 12), m.month % 12 + 1, 1)
        out.append(prox - timedelta(days=1))
        m = prox
    return out


def gerar():
    DIR_CACHE.mkdir(parents=True, exist_ok=True)
    s = requests.Session()
    s.headers.update(H)
    pontos = []   # (mês "AAAA-MM", data, dados)
    for fim in _fim_meses():
        d, dd = _ultimo_util(s, fim)
        if dd:
            arq = DIR_CACHE / f"{d.isoformat()}.json"
            if not arq.exists():
                arq.write_text(json.dumps(dd, ensure_ascii=False), encoding="utf-8")
                print(f"  {d}: ok", flush=True)
            pontos.append((fim.strftime("%Y-%m"), d.isoformat(), dd))
    # mês corrente: último dia útil disponível (sempre consultado de novo; sem cache)
    d, dd = _ultimo_util(s, date.today() - timedelta(days=1), cache_ok=False)
    if dd and (not pontos or d.isoformat() > pontos[-1][1]):
        pontos.append((d.strftime("%Y-%m"), d.isoformat(), dd))
    if len(pontos) < 2:
        raise RuntimeError("ANBIMA sem dados")

    from pipeline.macro import baixar_sgs
    cdi = banco.sgs(4391, INICIO.year)   # CDI acumulado no mês (%) — banco da 4UM; sem ele, SGS
    cdi = cdi if cdi is not None and len(cdi) else baixar_sgs(4391, inicio=INICIO.year)
    ipca = banco.sgs(433, INICIO.year)   # IPCA no mês (%)
    ipca = ipca if ipca is not None and len(ipca) else baixar_sgs(433, inicio=INICIO.year)
    mes = lambda serie: {i.strftime("%Y-%m"): float(v) / 100 for i, v in serie.items()}
    cdi, ipca = mes(cdi), mes(ipca)

    nomes = list(IDA.values()) + list(IMA.values()) + list(IDKA.values())
    meses = [p[0] for p in pontos[1:]]
    ret = {n: [] for n in nomes}
    for (_, _, a), (_, _, b) in zip(pontos, pontos[1:]):
        for n in nomes:
            va, vb = a["indices"].get(n), b["indices"].get(n)
            ret[n].append(round(vb / va - 1, 6) if va and vb else None)
    # mês corrente parcial: o CDI/IPCA do mês ainda não saiu -> fica None
    ret["CDI"] = [cdi.get(m) for m in meses]
    ret["IPCA"] = [ipca.get(m) for m in meses]
    taxas = {n: [p[2]["taxas"].get(n) for p in pontos[1:]] for n in
             ["IDA-IPCA Infra", "IDA-IPCA ex-Infra", "IDA-DI", "IMA-B", "IMA-B 5", "IMA-B 5+", "IDkA IPCA 2A", "IDkA IPCA 3A", "IDkA IPCA 5A"]}
    saida = {"gerado_em": date.today().isoformat(), "meses": meses, "datas": [p[1] for p in pontos[1:]],
             "parcial": pontos[-1][1] if pontos[-1][0] == date.today().strftime("%Y-%m") else None,
             "retornos": ret, "taxas": taxas, "resumo": pontos[-1][2].get("resumo", {})}
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False), encoding="utf-8")
    return {"meses": len(meses), "ultimo": pontos[-1][1]}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
