"""
Monitor de crédito (skill IAgo): fundos de crédito do Monitoramento olhados por rating e por grupo controlador.

Para cada FI-Infra com tabela de carteira legível (os do Monitoramento, config/monitoramento.csv, ficam marcados), lê a tabela de carteira do último relatório
(o mesmo PDF e o mesmo mês usados no carrego: site/config/fiinfra_carteira_auto.json) com o leitor da gestora
(pipeline.fiinfra_alertas.PADROES) e calcula:
  - % do PL em cada rating (S/R primeiro, do pior ao melhor);
  - os ativos abaixo de A (BBB+ ou pior) e os sem rating, ligados ao grupo controlador pelo cadastro
    site/config/grupos_credito.json (código completo ou radical de 4 letras);
  - por grupo: exposição em cada fundo (% do PL e R$), pior rating, séries e a situação do grupo quando é empresa
    aberta da seção Empresas (balanço e fatos relevantes de dificuldade nos últimos 180 dias).
Situação: "alerta" (rating CCC+ ou pior, recuperação judicial/extrajudicial, balanço com patrimônio negativo ou prejuízo
com dívida/EBITDA > 5x fora de energia e saneamento); "atenção" (rating B/BB, spread ≥ 3% ou taxa ≥ IPCA + 11%, grupo a
confirmar); "normal" nos demais.

Saída: site/config/monitor_credito.json (versionado). A aba Monitor de crédito do FI-Infra mostra só os fundos do
Monitoramento; a aba Carteira › Alertas de cada fundo usa o mesmo critério para o próprio fundo. Uso: py -m pipeline.monitor_credito
"""

import csv
import gzip
import json
import re
from datetime import date
from pathlib import Path

import pypdf

from pipeline import fiinfra_alertas as A
from pipeline import fiinfra_leitor as L
from pipeline import fundosnet as fn

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "site" / "config" / "monitor_credito.json"
ORDEM = ["S/R", "D", "C", "CC", "CCC-", "CCC", "CCC+", "B-", "B", "B+", "BB-", "BB", "BB+", "BBB-", "BBB", "BBB+",
         "A-", "A", "A+", "AA-", "AA", "AA+", "AAA"]
ABAIXO = set(ORDEM[:ORDEM.index("BBB+") + 1])


def rating(r):
    r = re.sub(r"(?i)^(moody's|fitch|s&p):\s*", "", (r or "").strip())
    return {"-": "S/R", "Sem rating": "S/R", "SEM RATING": "S/R", "NR": "S/R", "S/R": "S/R", "": "S/R"}.get(r, r)


def _paginas(s, cnpj, url):
    m = re.search(r"id=(\d+)", url)
    did = m.group(1) if m else re.sub(r"\W", "", url.rsplit("/", 1)[-1])[:60]
    arq = fn._baixar(s, cnpj, {"id": did, "url": None if m else url})
    return L.normalizar([p.extract_text() or "" for p in pypdf.PdfReader(str(arq)).pages])


def _pl(cnpj):
    try:
        g = json.loads(gzip.decompress((RAIZ / "site" / "dados" / "fundos" / "f" / f"{cnpj[:3]}.json.gz").read_bytes()))
        return ((g["fundos"].get(cnpj) or {}).get("ind") or {}).get("pl")
    except (OSError, ValueError):
        return None


def _grupo_kinea(desc):
    """Na tabela da Kinea o grupo controlador vem depois da razão social (… S.A. <Grupo>)."""
    m = re.search(r"(?:S\.A\.|S/A|Ltda\.?|SPE)\s+(.+)$", desc or "")
    return m.group(1).strip() if m else None


def _situacao(g, emp):
    sinais, nivel = [], "normal"
    pior = min((ORDEM.index(s["rating"]) for s in g["series"] if s["rating"] in ORDEM and s["rating"] != "S/R"), default=None)
    if pior is not None and pior <= ORDEM.index("CCC+"):
        nivel = "alerta"
        sinais.append(f"rating {ORDEM[pior]}")
    elif pior is not None and pior <= ORDEM.index("BB+"):
        nivel = "atenção"
        sinais.append(f"rating {ORDEM[pior]}")
    sp = [s["spread"] for s in g["series"] if s.get("spread") is not None]
    tx = [s["taxa"] for s in g["series"] if s.get("taxa") is not None and s.get("idx") != "CDI"]
    if sp and max(sp) >= 3:
        sinais.append(f"spread de até {max(sp):.1f}%".replace(".", ","))
        nivel = nivel if nivel == "alerta" else "atenção"
    elif tx and max(tx) >= 11:
        sinais.append(f"taxa de até IPCA + {max(tx):.1f}%".replace(".", ","))
        nivel = nivel if nivel == "alerta" else "atenção"
    if g.get("ligacao") == "a confirmar":
        nivel = nivel if nivel == "alerta" else "atenção"
    x = emp.get((g.get("empresa") or "")[:4]) if g.get("empresa") else None
    if x:
        b = []
        if (x.get("pl") or 0) < 0:
            b.append("patrimônio líquido negativo")
        if (x.get("lucro_ltm") or 0) < 0:
            b.append(f"prejuízo de R$ {abs(x['lucro_ltm']) / 1e9:.1f} bi em 12 meses".replace(".", ","))
        dl = x.get("dl_ebitda")
        if dl is not None:
            b.append(f"dívida líquida/EBITDA de {dl:.1f}x".replace(".", ","))
        g["balanco"] = f"{x.get('id')}, balanço de {x.get('ultimo_periodo')}: " + ", ".join(b)
        regulado = re.search(r"(?i)energia|el[ée]tric|saneamento|transmiss|distribui", f"{x.get('setor')} {x.get('nome')}")
        if (x.get("pl") or 0) < 0 or ((x.get("lucro_ltm") or 0) < 0 and (dl or 0) > 5 and not regulado):
            nivel = "alerta"
            sinais.append("balanço fraco")
        ev = A._eventos(x.get("id"))
        if ev:
            g["eventos"] = [{"data": e["data"], "t": e.get("assunto") or e.get("tipo"), "url": e.get("link")} for e in ev[:3]]
            nivel = "alerta"
            sinais.append("fato relevante de dificuldade")
    if re.search(r"(?i)recupera[çc][ãa]o (judicial|extrajudicial)", g.get("detalhe") or ""):
        nivel = "alerta"
        sinais.append("recuperação judicial/extrajudicial")
    g["situacao"], g["sinais"] = nivel, sinais


def gerar():
    cad = json.loads((RAIZ / "site" / "config" / "grupos_credito.json").read_text(encoding="utf-8"))["radicais"]
    auto = json.loads((RAIZ / "site" / "config" / "fiinfra_carteira_auto.json").read_text(encoding="utf-8")).get("fundos", {})
    with open(RAIZ / "config" / "monitoramento.csv", encoding="utf-8") as a:
        monit = {r["cnpj"] for r in csv.DictReader(a, delimiter=";")}
    emp = {}
    for x in json.loads((RAIZ / "site" / "dados" / "empresas.json").read_text(encoding="utf-8")):
        for t in x.get("tickers") or [x.get("id")]:
            emp.setdefault(t[:4], x)
    fundos, grupos = {}, {}
    s = fn._sessao()
    for cnpj, r in auto.items():
        if r.get("modelo") not in A.PADROES and r.get("modelo") != "Bocaina":
            continue
        # último relatório lido pelo leitor de carteira: PDF e mês saem do mesmo registro, para o rótulo nunca divergir dos dados
        mes = r.get("mes") or L._mes_ref(r.get("relatorio"), None)
        try:
            pags = _paginas(s, cnpj, r["url"])
        except Exception as e:  # noqa: BLE001 - sem o PDF, melhor parar do que publicar o monitor sem um dos fundos
            raise RuntimeError(f"{r['ticker']}: relatório de {mes} não abriu ({e.__class__.__name__}); monitor anterior mantido") from e
        ativos = A._ativos(pags, r["modelo"])
        pl = _pl(cnpj)
        dist = {}
        for a in ativos:
            a["rating"] = rating(a.get("rating"))
            dist[a["rating"]] = dist.get(a["rating"], 0) + (a.get("peso") or 0)
        fundos[cnpj] = {"ticker": r["ticker"], "mes": mes, "pl": pl, "monitorado": cnpj in monit, "ativos": len(ativos), "lido": round(sum(dist.values()), 1),
                        "dist": [[k, round(dist[k], 2)] for k in ORDEM if dist.get(k)],
                        "abaixo_de_a": round(sum(v for k, v in dist.items() if k in ABAIXO and k != "S/R"), 2), "sem_rating": round(dist.get("S/R", 0), 2)}
        for a in ativos:
            if a["rating"] not in ABAIXO:
                continue
            c = cad.get(a["codigo"]) or cad.get(a["codigo"][:4]) or {}
            nome = c.get("grupo") or (r["modelo"] == "Kinea" and _grupo_kinea(a.get("descricao"))) or "a confirmar"
            if nome == "a confirmar":
                nome = f"a confirmar ({(a.get('descricao') or a['codigo'])[:40]})"
            g = grupos.setdefault(nome, {"grupo": nome, "empresa": c.get("empresa"), "emissor": c.get("emissor"), "ligacao": c.get("status", "a confirmar"), "fonte": c.get("fonte"),
                                         "detalhe": c.get("detalhe"), "exposicao": {}, "series": []})
            g["exposicao"][r["ticker"]] = round(g["exposicao"].get(r["ticker"], 0) + (a.get("peso") or 0), 2)
            g["series"].append({"fundo": r["ticker"], "codigo": a["codigo"], "emissor": a.get("descricao"), "rating": a["rating"],
                                "peso": a.get("peso"), "taxa": a.get("taxa"), "spread": a.get("spread"), "idx": a.get("idx"),
                                "valor": round(pl * (a.get("peso") or 0) / 100) if pl else None})
    for g in grupos.values():
        g["valor"] = sum(s["valor"] or 0 for s in g["series"]) or None
        g["pior"] = min((s["rating"] for s in g["series"]), key=lambda x: ORDEM.index(x) if x in ORDEM else 99)
        _situacao(g, emp)
    # ordem pedida: S/R primeiro, depois do pior rating ao melhor; dentro de cada um, maior valor exposto
    lista = sorted(grupos.values(), key=lambda g: (ORDEM.index(g["pior"]) if g["pior"] in ORDEM else 99, -(g["valor"] or 0)))
    SAIDA.write_text(json.dumps({"gerado_em": date.today().isoformat(), "ordem_ratings": ORDEM, "fundos": fundos, "grupos": lista},
                                ensure_ascii=False, indent=1), encoding="utf-8")
    for f in [f for f in fundos.values() if f["monitorado"]]:
        print(f"{f['ticker']} ({f['mes']}): {f['ativos']} ativos, {f['lido']}% do PL; abaixo de A {f['abaixo_de_a']}%, sem rating {f['sem_rating']}%")
    for g in lista:
        print(f"  [{g['situacao']}] {g['grupo']} | pior {g['pior']} | {g['exposicao']} | {', '.join(g['sinais'])}")
    return lista


if __name__ == "__main__":
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    gerar()
