"""
Produtos › Fundos estruturados › FI-Infra: todos os FI-Infras listados na B3
(https://www.b3.com.br/.../fi-infra/fi-infra-listados/), com os dados da própria B3:

- cadastro (código, nome, gestor/nome de pregão, administrador, cotas emitidas);
- documentos dos últimos 12 meses (comunicados, relatórios gerenciais, assembleias...), com o link do PDF;
- rendimentos dos últimos 12 meses, lidos dos comunicados de distribuição;
- resumo do último relatório gerencial (dividend yield, cota patrimonial e de mercado, carrego, duration, PL).

Os PDFs ficam em data/raw/fundosnet/{cnpj} (mesmo cache do pipeline/fundosnet.py): só os novos são baixados.
Saída: site/dados/estruturados/fiinfra.json.gz
Uso: py -m pipeline.fiinfra
"""

import json
import re
from datetime import datetime, timedelta

import requests

from pipeline import DIR_DADOS_SITE, b3fundos
from pipeline.fundos import FUSO_BR, _gravar_gz
from pipeline.fundosnet import _baixar, _data, _texto_pdf

SAIDA = DIR_DADOS_SITE / "estruturados" / "fiinfra.json.gz"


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
    return {"n": len(fundos), "avisos": len(avisos)}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
