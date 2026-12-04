"""
Produtos › Fundos estruturados › FI-Infra: benchmark (parâmetro de rentabilidade) de cada FI-Infra listado, lido do
regulamento mais recente publicado na B3 (o "indicador de desempenho" do cadastro da CVM vem "Não se aplica" em metade).

- baixa o regulamento mais recente de cada fundo (categoria Regulamento da B3; cache em data/raw/fundosnet/{cnpj});
- procura os trechos que citam a referência (benchmark, parâmetro de rentabilidade, índice de referência, "superar o");
- grava os trechos candidatos em data/relatorios/fiinfra_benchmark_trechos.json para conferência (leitura pelo chat);
- o resultado conferido fica em site/config/fiinfra_benchmark.json (versionado), que a tabela de FI-Infra lê.

Uso: py -m pipeline.fiinfra_benchmark            # só os fundos sem benchmark no arquivo ou com regulamento novo
"""

import gzip
import json
import re
from datetime import date

import requests

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE, b3fundos
from pipeline import fundosnet as fn

ARQ = DIR_DADOS_SITE.parent / "config" / "fiinfra_benchmark.json"
TRECHOS = RAW_DIR.parent / "relatorios" / "fiinfra_benchmark_trechos.json"
PADRAO = re.compile(r"benchmark|par[âa]metro de rentabilidade|[íi]ndice de refer[êe]ncia|indicador de desempenho|"
                    r"rentabilidade[- ]alvo|objetivo de rentabilidade|superar (a |o )?(varia[çc][ãa]o|rentabilidade|[íi]ndice|taxa|cdi|ima|ipca)|"
                    r"(acompanhar|obter rentabilidade).{0,60}(cdi|ima-?b|ipca|ntn-?b)", re.I)


def _regulamentos(s, sigla):
    docs, pg = [], 1
    while True:
        j = b3fundos._pedir(s, "POST", b3fundos.BASE + "GetListDocsFunds", data=json.dumps({
            "dateInitial": "2016-01-01", "dateFinal": f"{date.today().year}-12-31", "language": "pt-br", "idCEM": sigla,
            "category": "Regulamento", "typeFund": "FI-INFRA", "pageNumber": pg, "pageSize": 100, "keyword": ""}))
        docs += [d for d in j.get("results") or [] if d.get("status") == "Ativo"]
        if pg >= ((j.get("page") or {}).get("totalPages") or 1):
            return docs
        pg += 1


def _trechos(paginas):
    out = []
    for n, p in enumerate(paginas, 1):
        t = re.sub(r"\s+", " ", p or "")
        for m in PADRAO.finditer(t):
            out.append({"p": n, "t": t[max(0, m.start() - 250):m.end() + 350]})
    # sem repetir o mesmo parágrafo
    vistos, uniq = set(), []
    for x in out:
        k = x["t"][200:320]
        if k not in vistos:
            vistos.add(k)
            uniq.append(x)
    return uniq[:8]


def _docs_cvm_fundo(cnpj):
    """Anexo da classe e regulamento mais recentes do fundo, da lista de documentos eventuais da CVM (pipeline/fundos.py)."""
    a = DIR_DADOS_SITE / "fundos" / "f" / f"{cnpj[:3]}.json.gz"
    if not a.exists():
        return []
    f = (json.loads(gzip.decompress(a.read_bytes()).decode("utf-8")).get("fundos") or {}).get(cnpj) or {}
    out = []
    for tipo, nome in (("SGF ANEXO", "Anexo da classe"), ("REGUL FDO", "Regulamento")):
        ds = sorted((d for d in f.get("documentos") or [] if d[2] == tipo and d[3]), key=lambda d: d[0])
        if ds:
            d = ds[-1]
            out.append({"id": re.sub(r"\W", "", d[3].rsplit("/", 1)[-1].rsplit(".", 1)[0])[:40], "url": d[3], "data": d[0], "tipo": nome})
    return out


def gerar():
    fi = json.loads(gzip.decompress((DIR_DADOS_SITE / "estruturados" / "fiinfra.json.gz").read_bytes()).decode("utf-8"))["fundos"]
    atual = json.loads(ARQ.read_text(encoding="utf-8")) if ARQ.exists() else {"fundos": {}}
    trechos = json.loads(TRECHOS.read_text(encoding="utf-8")) if TRECHOS.exists() else {}
    s = requests.Session()
    for f in fi:
        cnpj, sigla = f["cnpj"], f["sigla"]
        # CVM 175: a política (e o benchmark) fica no anexo da classe; o regulamento traz a parte geral. Fonte: documentos
        # eventuais da CVM do fundo (pesquisa de fundos); sem eles, a categoria Regulamento da B3
        docs = _docs_cvm_fundo(cnpj)
        if not docs:
            regs = sorted(_regulamentos(s, sigla), key=lambda d: d.get("deliveryDateFormat", "")[6:] + d.get("deliveryDateFormat", "")[3:5] + d.get("deliveryDateFormat", "")[:2])
            docs = [{"id": r["urlReport"], "url": b3fundos.URL_DOC + r["urlReport"], "data": r.get("deliveryDateFormat"), "tipo": "Regulamento (B3)"} for r in regs[-1:]]
        if not docs:
            trechos[cnpj] = {"ticker": f["ticker"], "erro": "sem regulamento na CVM nem na B3"}
            continue
        chave = "|".join(d["id"] for d in docs)
        if (atual["fundos"].get(cnpj) or {}).get("regulamento_id") == chave and cnpj in trechos and not trechos[cnpj].get("erro"):
            continue
        achados, pagtot = [], 0
        for doc in docs:
            try:
                arq = fn._baixar(s, cnpj, doc)
                import pypdf
                pags = [(p.extract_text() or "") for p in pypdf.PdfReader(str(arq)).pages]
            except Exception as e:
                achados.append({"p": 0, "t": f"[{doc['tipo']}: falha ao ler, {e.__class__.__name__}]", "doc": doc["tipo"]})
                continue
            pagtot += len(pags)
            achados += [{**x, "doc": doc["tipo"], "url": doc["url"]} for x in _trechos(pags)]
        trechos[cnpj] = {"ticker": f["ticker"], "nome": f["nome"], "regulamento_id": chave, "url": docs[0]["url"],
                         "docs": [{k: d[k] for k in ("tipo", "data", "url")} for d in docs], "paginas": pagtot, "trechos": achados[:10]}
        print(f["ticker"], len(pags), "p.", len(trechos[cnpj]["trechos"]), "trechos")
    TRECHOS.parent.mkdir(parents=True, exist_ok=True)
    TRECHOS.write_text(json.dumps(trechos, ensure_ascii=False, indent=1), encoding="utf-8")
    return trechos


if __name__ == "__main__":
    gerar()
