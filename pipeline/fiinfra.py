"""
Produtos › Fundos estruturados › FI-Infra: todos os FI-Infras listados na B3
(https://www.b3.com.br/.../fi-infra/fi-infra-listados/), com os dados da própria B3:

- cadastro (código, nome, gestor/nome de pregão, administrador, cotas emitidas);
- documentos dos últimos 12 meses (comunicados, relatórios gerenciais, assembleias...), com o link do PDF;
- todos os documentos desde o início, em site/dados/estruturados/fiinfra_docs/{cnpj}.json.gz (aba Documentos da página do fundo);
- rendimentos dos últimos 12 meses, lidos dos comunicados de distribuição;
- resumo do último relatório gerencial (dividend yield, cota patrimonial e de mercado, carrego, duration, PL).

Os PDFs ficam em data/raw/fundosnet/{cnpj} (mesmo cache do pipeline/fundosnet.py): só os novos são baixados.
Saída: site/dados/estruturados/fiinfra.json.gz
Uso: py -m pipeline.fiinfra
"""

import gzip
import json
import re
from datetime import datetime, timedelta

import requests

from pipeline import DIR_DADOS_SITE, b3fundos
from pipeline.fundos import FUSO_BR, _gravar_gz
from pipeline.fundosnet import _baixar, _data, _texto_pdf

SAIDA = DIR_DADOS_SITE / "estruturados" / "fiinfra.json.gz"
DIR_DOCS = DIR_DADOS_SITE / "estruturados" / "fiinfra_docs"


def _gravar_docs(cnpj, sigla, docs):
    """Todos os documentos ativos do fundo na B3, desde o início (só a lista com o link; os PDFs não são baixados)."""
    DIR_DOCS.mkdir(parents=True, exist_ok=True)
    _gravar_gz(DIR_DOCS / f"{cnpj}.json.gz", {"sigla": sigla, "documentos": [
        {"data": x["dataEntrega"], "categoria": x["categoriaDocumento"], "tipo": x["tipoDocumento"], "especie": x.get("especieDocumento"),
         "referencia": x.get("dataReferencia"), "link": x["url"]} for x in docs]})


def _detalhe(s, sigla):
    return b3fundos._pedir(s, "GET", b3fundos.BASE + "GetDetailFund/" + b3fundos._b64(
        {"language": "pt-br", "idFNET": "27", "idCEM": sigla, "typeFund": "FI-INFRA"}))


def _siglas(s):
    out, pg = [], 1
    while True:
        j = b3fundos._pedir(s, "GET", b3fundos.BASE + "GetListFunds/" + b3fundos._b64(
            {"language": "pt-br", "typeFund": "FI-INFRA", "pageNumber": pg, "pageSize": 20}))
        out += j.get("results") or []
        if not j.get("results") or pg >= ((j.get("page") or {}).get("totalPages") or 1):
            return out
        pg += 1


def _fundo(s, f):
    sigla = f["acronym"]
    d = _detalhe(s, sigla)
    cnpj = re.sub(r"\D", "", d.get("cnpj") or "").zfill(14)
    docs = sorted([x for x in b3fundos.listar(s, sigla) if x["situacaoDocumento"] == "A"], key=_data, reverse=True)
    _gravar_docs(cnpj, sigla, docs)
    corte = datetime.now() - timedelta(days=365)
    recentes = [x for x in docs if _data(x) >= corte]
    proventos, gerencial = [], None
    for x in recentes:
        t = x["tipoDocumento"] or ""
        try:
            if "rendimentos" in t.lower():
                proventos += [p for p in b3fundos.rendimento(_texto_pdf(_baixar(s, cnpj, x)), sigla) if p[2] is not None]
            elif gerencial is None and "Relatório Gerencial" in t:
                arq = _baixar(s, cnpj, x)
                gerencial = {**b3fundos.relatorio_gerencial(_texto_pdf(arq), x.get("especieDocumento") or ""),
                             "data": x["dataEntrega"][:10], "link": x["url"]}
        except Exception as e:   # um PDF com problema não derruba o fundo
            print(f"  {sigla}: {t}: {e!r}"[:200], flush=True)
    proventos = sorted({tuple(p) for p in proventos}, key=lambda p: p[0] or "")
    adm = (d.get("shareHolder") or {}).get("shareHolderName")
    return {"sigla": sigla, "ticker": d.get("tradingCode") or f"{sigla}11", "cnpj": cnpj, "nome": d.get("fundName") or f.get("fundName"),
            "pregao": d.get("tradingName") or f.get("tradingName"), "administrador": adm,
            "cotas": float(d["quotaCount"].replace(".", "")) if re.fullmatch(r"[\d.]+", d.get("quotaCount") or "") else None,
            "rend_12m": round(sum(p[2] for p in proventos), 6) if proventos else None, "proventos": proventos,
            "gerencial": gerencial, "total_documentos": len(docs),
            "documentos": [{"data": x["dataEntrega"], "categoria": x["categoriaDocumento"], "tipo": x["tipoDocumento"],
                            "especie": x.get("especieDocumento"), "link": x["url"]} for x in recentes]}


def gerar():
    s = requests.Session()
    s.headers.update(b3fundos.H)
    fundos, avisos = [], {}
    for f in _siglas(s):
        try:
            fundos.append(_fundo(s, f))
            print(f"  {fundos[-1]['ticker']}: {len(fundos[-1]['documentos'])} documentos em 12 meses", flush=True)
        except Exception as e:
            avisos[f["acronym"]] = repr(e)[:300]
    if not fundos:
        raise RuntimeError(f"B3 sem FI-Infras: {avisos}")
    _gravar_gz(SAIDA, {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "avisos": avisos,
                       "fundos": sorted(fundos, key=lambda x: x["ticker"])})
    _no_indice_estruturados(fundos)
    return {"n": len(fundos), "avisos": len(avisos)}


def _no_indice_estruturados(fundos):
    """Põe os FI-Infras na pesquisa de Fundos estruturados (tipo "fiinfra"), com cadastro, patrimônio e cotistas da CVM
    (índice dos fundos líquidos). Colunas próprias: a = rentabilidade 12m (CVM), b = dividend yield 12m
    (do relatório gerencial; senão rendimentos 12m da B3 / cota patrimonial = PL da CVM / cotas da B3)."""
    arq_est, arq_geral = DIR_DADOS_SITE / "estruturados" / "indice.json.gz", DIR_DADOS_SITE / "fundos" / "indice.json.gz"
    if not (arq_est.exists() and arq_geral.exists()):
        return
    ler = lambda a: json.loads(gzip.decompress(a.read_bytes()).decode("utf-8"))
    est, geral = ler(arq_est), ler(arq_geral)
    CE = {c: i for i, c in enumerate(est["meta"]["colunas"])}
    CG = {c: i for i, c in enumerate(geral["meta"]["colunas"])}
    cad = {f[CG["cnpj"]]: f for f in geral["fundos"]}
    linhas = []
    for f in fundos:
        g = cad.get(f["cnpj"])
        pl = g[CG["pl"]] if g else None
        dy = (f.get("gerencial") or {}).get("dy12")
        if dy is None and f.get("rend_12m") and pl and f.get("cotas"):
            dy = f["rend_12m"] / (pl / f["cotas"])
        r = [None] * len(CE)
        for c, v in {"cnpj": f["cnpj"], "nome": (g[CG["nome"]] if g else f["nome"]), "gestor": g[CG["gestor"]] if g else f.get("administrador"),
                     "tipo": "fiinfra", "categoria": (g[CG["anbima"]] if g else None) or "Não informado", "publico": g[CG["publico"]] if g else None,
                     "exclusivo": g[CG["exclusivo"]] if g else "N", "situacao": g[CG["situacao"]] if g else "N", "pl": pl,
                     "cotistas": (g[CG["cotistas"]] or None) if g else None, "a": g[CG["m12"]] if g else None,
                     "b": round(dy, 6) if dy is not None else None}.items():
            if c in CE:
                r[CE[c]] = v
        linhas.append(r)
    est["fundos"] = [x for x in est["fundos"] if x[CE["tipo"]] != "fiinfra"] + linhas
    est["meta"]["n"] = len(est["fundos"])
    _gravar_gz(arq_est, est)


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
