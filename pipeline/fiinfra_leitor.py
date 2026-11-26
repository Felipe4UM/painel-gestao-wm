"""
Leitor da tabela de carteira dos relatórios mensais de FI-Infra, um formato por gestora.

Entrada: texto do PDF por página (pypdf). Saída por relatório:
  {modelo, indexador ("IPCA" | "CDI" | "misto"), taxa (IPCA: taxa real a mercado; CDI: spread sobre o CDI) ou spread
   (sobre a NTN-B ou o CDI, quando o gestor só informa o spread), duration (anos), cobertura (% do PL lido), ativos, pagina,
   origem ("total do gestor" quando o relatório traz a média da carteira; "média ponderada" quando calculada ativo a ativo)}

Formatos (testados nos relatórios de set e out/2026):
- Itaú (IFRA11, IFRI11): linhas "Total em Crédito" e "Total fundo" (taxa de entrada, taxa MtM, duration).
- Kinea (KDIF11): linha "Total IPCA + x% duration".
- BTG (BDIF11): linha "Total Ativos" com a taxa a mercado IPCA+ e a duration.
- BTG (BIDB11): ativos com peso, indexador, duration e spread sobre a NTN-B.
- BTG (BINC11): ativos com spread em bps sobre o CDI, duration e % do PL.
- Capitânia (CPTI11): ativos com % do PL, indexador, taxa MTM, spread e duration.
- Iridium (IRIF11): ativos com taxa MTM (IPCA + x / CDI + x), duration e % do PL.
- Suno (SNID11): ativos com spread, duration e % do PL.
- Exes (EXIF11): ativos com indexador, taxa, duration e % do portfólio.
- Bocaina (BODB11, BODI11): texto quebrado palavra a palavra; ativos com % da carteira, indexador, taxa, spread e duration.
- Sparta (JURO11, CDII11, ...): já lida por pipeline.fiinfra_carrego (spread, duration e % do PL).

Uso: py -m pipeline.fiinfra_leitor --gravar   (teste com dumps de texto: py -m pipeline.fiinfra_leitor data/relatorios/_txt)
"""

import re
import sys
from pathlib import Path

N = r"-?\d+,\d+"
f_ = lambda s: float(s.replace(".", "").replace(",", ".")) if s not in (None, "-") else None  # noqa: E731


def _media(linhas, chave):
    """Média de `chave` ponderada pelo peso, só nas linhas que têm a chave."""
    v = [(x[chave], x["peso"]) for x in linhas if x.get(chave) is not None and x["peso"] > 0]
    w = sum(p for _, p in v)
    return round(sum(a * p for a, p in v) / w, 2) if w else None


def _resumo(linhas, modelo, pagina, **extra):
    if not linhas:
        return None
    idx = {x.get("idx") for x in linhas if x.get("idx")}
    out = {"modelo": modelo, "origem": "média ponderada", "pagina": pagina, "ativos": len(linhas),
           "cobertura": round(sum(x["peso"] for x in linhas), 1), "duration": _media(linhas, "dur"), **extra}
    if any("taxa" in x for x in linhas):
        if len(idx) > 1:   # carteira mista: média de cada indexador e a participação de cada um
            out["indexador"] = "misto"
            out["partes"] = {i: {"peso": round(sum(x["peso"] for x in linhas if x.get("idx") == i), 1),
                                 "taxa": _media([x for x in linhas if x.get("idx") == i], "taxa"),
                                 "duration": _media([x for x in linhas if x.get("idx") == i], "dur")} for i in sorted(idx)}
        else:
            out["indexador"] = idx.pop() if idx else None
            out["taxa"] = _media(linhas, "taxa")
    if any("spread" in x for x in linhas):
        out["spread"] = _media(linhas, "spread")
    return out


def _linhas(pags):
    for i, t in enumerate(pags, 1):
        for ln in t.splitlines():
            yield i, re.sub(r"\s+", " ", ln).strip()


def itau(pags):
    cab = next((i for i, t in enumerate(pags, 1) if re.search(r"Taxa \(MtM\) \((IPCA|CDI)\+\)", t)), None)
    if not cab:
        return None
    idx = re.search(r"Taxa \(MtM\) \((IPCA|CDI)\+\)", pags[cab - 1]).group(1)
    dur = taxa = pg = None
    for i, ln in _linhas(pags):
        m = re.match(rf"Total em Crédito ({N})% ({N})% ({N}) ", ln)
        if m:
            dur = f_(m.group(3))
        m = re.match(rf"Total fundo ({N})% ({N})% ", ln)
        if m:
            taxa, pg = f_(m.group(2)), i
    if taxa is None:
        return None
    return {"modelo": "Itaú", "origem": "total do gestor", "indexador": idx, "taxa": taxa, "duration": dur, "cobertura": 100.0, "pagina": pg,
            "obs": "taxa MtM do total do fundo (já com caixa e despesas); duration do total em crédito"}


def kinea(pags):
    for i, ln in _linhas(pags):
        m = re.match(rf"[\d.]+ 100% Total (IPCA|CDI) \+ ({N})% ({N})", ln)
        if m:
            return {"modelo": "Kinea", "origem": "total do gestor", "indexador": m.group(1), "taxa": f_(m.group(2)), "duration": f_(m.group(3)),
                    "cobertura": 100.0, "pagina": i, "obs": "taxa MTM e duration do total da carteira"}
    return None


def btg_total(pags):
    if not any("Taxa Mercado" in t for t in pags):
        return None
    for i, ln in _linhas(pags):
        m = re.match(rf"Total Ativos [\d.,]+ 100% ({N})% ({N})", ln)
        if m:
            return {"modelo": "BTG (taxa a mercado)", "origem": "total do gestor", "indexador": "IPCA", "taxa": f_(m.group(1)),
                    "duration": f_(m.group(2)), "cobertura": 100.0, "pagina": i, "obs": "taxa a mercado IPCA+ e duration do total de ativos"}
    return None


def btg_spread_ntnb(pags):
    L, pg = [], None
    for i, ln in _linhas(pags):
        m = re.search(rf" ({N})% IPCA ({N}) ({N})%$", ln)
        if m and "Spread NTN-B" in pags[i - 1]:
            L.append({"peso": f_(m.group(1)), "idx": "IPCA", "dur": f_(m.group(2)), "spread": f_(m.group(3))})
            pg = pg or i
    r = _resumo(L, "BTG (spread sobre NTN-B)", pg, referencia="NTN-B")
    return r if r and r["cobertura"] > 30 else None


def btg_bps(pags):
    L, pg = [], None
    for i, ln in _linhas(pags):
        if "Spread (bps.)" not in pags[i - 1]:
            continue
        m = re.search(rf" (-?\d+) ({N}) [\d.,]+ ({N})%$", ln)
        if m:
            L.append({"peso": f_(m.group(3)), "dur": f_(m.group(2)), "spread": int(m.group(1)) / 100})
            pg = pg or i
    r = _resumo(L, "BTG (spread em bps sobre CDI)", pg, referencia="CDI")
    return r if r and r["cobertura"] > 30 else None


def capitania(pags):
    L, pg = [], None
    for i, ln in _linhas(pags):
        m = re.search(rf" ({N})% .*?(IPCA|CDI) \+ ({N})% ({N})% ({N})$", ln)
        if m and "Spread Over" in pags[i - 1]:
            L.append({"peso": f_(m.group(1)), "idx": "IPCA", "taxa": f_(m.group(3)), "spread": f_(m.group(4)), "dur": f_(m.group(5))})
            pg = pg or i
    # a taxa MTM dos ativos CDI+ já vem convertida em IPCA+ (o spread é "Over B", sobre a NTN-B), então tudo entra como IPCA
    r = _resumo(L, "Capitânia", pg, obs="taxa MTM em IPCA+ (ativos CDI+ já convertidos pelo gestor), ponderada pelo % do PL")
    return r if r and r["cobertura"] > 30 else None


def iridium(pags):
    L, pg = [], None
    for i, ln in _linhas(pags):
        m = re.search(rf"(IPCA|CDI) \+ ({N})% ({N}) ({N})%$", ln)
        if m and "Tabela de Ativos" in pags[i - 1]:
            L.append({"peso": f_(m.group(4)), "idx": m.group(1), "taxa": f_(m.group(2)), "dur": f_(m.group(3))})
            pg = pg or i
    r = _resumo(L, "Iridium", pg)
    return r if r and r["cobertura"] > 30 else None


def suno(pags):
    L, pg, vist = [], None, set()
    for i, ln in _linhas(pags):
        if not re.search(r"Spread Duration % PL", pags[i - 1]):
            continue
        m = re.search(rf" ({N})% ({N}) ({N})%$", ln)
        if m and ln.split()[0] not in vist and not re.match(r"(?i)(total|caixa)[ ]", ln):
            vist.add(ln.split()[0])
            L.append({"peso": f_(m.group(3)), "dur": f_(m.group(2)), "spread": f_(m.group(1))})
            pg = pg or i
    r = _resumo(L, "Suno", pg, referencia="CDI")
    return r if r and r["cobertura"] > 30 else None


def exes(pags):
    L, pg = [], None
    for i, ln in _linhas(pags):
        m = re.search(rf" (IPCA|CDI) ({N})% \d+% \d+% ({N}) [\d.]+ ({N})%", ln)
        if m and "Ativos da carteira" in pags[i - 1]:
            L.append({"peso": f_(m.group(4)), "idx": m.group(1), "taxa": f_(m.group(2)), "dur": f_(m.group(3))})
            pg = pg or i
    r = _resumo(L, "Exes", pg)
    return r if r and r["cobertura"] > 30 else None


def bocaina(pags):
    L, vist, pg = [], set(), None
    for i, t in enumerate(pags, 1):
        j = re.sub(r"\s+", " ", t)
        if "Spread atual" not in j and "Spread Atual" not in j:
            continue
        for m in re.finditer(rf"\b([A-Z0-9]{{6}}) [^%]{{1,40}}? ({N})% (IPCA|CDI|-) ({N})% ({N})% ({N})\b", j):
            if m.group(1) in vist:
                continue
            vist.add(m.group(1))
            L.append({"peso": f_(m.group(2)), "idx": m.group(3) if m.group(3) != "-" else None, "spread": f_(m.group(5)), "dur": f_(m.group(6))})
            pg = pg or i
    r = _resumo(L, "Bocaina", pg, obs="spread atual de cada ativo sobre a NTN-B (IPCA) ou o CDI, ponderado pelo % da carteira")
    if r:
        r["partes"] = {i: {"peso": round(sum(x["peso"] for x in L if x["idx"] == i), 1), "spread": _media([x for x in L if x["idx"] == i], "spread"),
                           "duration": _media([x for x in L if x["idx"] == i], "dur")} for i in ("IPCA", "CDI", None) if any(x["idx"] == i for x in L)}
    return r if r and r["cobertura"] > 30 else None


def sparta(pags):
    L, pg = [], None
    for i, ln in _linhas(pags):
        m = re.match(rf"^\d+ (.*?) ({N})% ({N}) ({N})%$", ln)
        if m and not re.search(r"caixa", m.group(1), re.I):
            L.append({"peso": f_(m.group(4)), "dur": f_(m.group(3)), "spread": f_(m.group(2))})
            pg = pg or i
    r = _resumo(L, "Sparta", pg)
    return r if r and r["cobertura"] > 30 else None


# ordem: primeiro quem traz o total do gestor; depois os de ativo a ativo
LEITORES = [itau, kinea, btg_total, btg_spread_ntnb, btg_bps, capitania, iridium, exes, bocaina, suno, sparta]


def ler(pags):
    for f in LEITORES:
        try:
            r = f(pags)
        except (ValueError, AttributeError):
            r = None
        if r:
            return r
    return None


def paginas_txt(arq):
    """Texto de um dump '@@PAG n' (data/relatorios/_txt) em lista de páginas."""
    partes = re.split(r"\n@@PAG \d+\n", "\n" + Path(arq).read_text(encoding="utf-8"))
    return partes[1:]


SAIDA = Path(__file__).resolve().parent.parent / "site" / "config" / "fiinfra_carteira_auto.json"


def gravar():
    """Lê o último relatório de cada FI-Infra (lista de data/relatorios/fiinfra_ultimos.json, PDFs em data/raw/fundosnet)
    e grava site/config/fiinfra_carteira_auto.json, usado por pipeline.fiinfra_carrego antes da leitura manual."""
    import json
    from datetime import date
    import pypdf
    from pipeline import fundosnet as fn
    try:
        import truststore
        truststore.inject_into_ssl()
    except ImportError:
        pass
    raiz = Path(__file__).resolve().parent.parent
    ult = json.loads((raiz / "data" / "relatorios" / "fiinfra_ultimos.json").read_text(encoding="utf-8"))
    s, out = fn._sessao(), {}
    for tk, u in ult.items():
        if not u.get("url"):
            continue
        m = re.search(r"id=(\d+)", u["url"])
        did = m.group(1) if m else re.sub(r"\W", "", u["url"].rsplit("/", 1)[-1])[:60]
        try:
            pags = [p.extract_text() or "" for p in pypdf.PdfReader(str(fn._baixar(s, u["cnpj"], {"id": did, "url": None if m else u["url"]}))).pages]
        except Exception as e:   # noqa: BLE001 - PDF que não abre fica sem leitura
            print(tk, "não abriu:", e.__class__.__name__)
            continue
        r = ler(pags)
        print(tk, json.dumps(r, ensure_ascii=False))
        if r:
            out[u["cnpj"]] = {"ticker": tk, "relatorio": u.get("nome"), "url": u.get("url"), **r}
    SAIDA.write_text(json.dumps({"lido_em": date.today().isoformat(), "fonte": "tabela de carteira do último relatório de cada gestor (pipeline/fiinfra_leitor.py)",
                                 "fundos": out}, ensure_ascii=False, indent=1), encoding="utf-8")
    return out


if __name__ == "__main__":
    import json
    sys.stdout.reconfigure(encoding="utf-8")
    if "--gravar" in sys.argv:
        gravar()
    else:
        for a in sorted(Path(sys.argv[1]).glob("*.txt")):
            print(a.stem, json.dumps(ler(paginas_txt(a)), ensure_ascii=False))
