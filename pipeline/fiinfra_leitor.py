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
- BTG (BINC11): linha "Carteira ... 100,0%" (spread em bps sobre o CDI e duration); sem ela, a média dos ativos.
- Capitânia (CPTI11): ativos com % do PL, indexador, taxa MTM, spread e duration.
- Iridium (IRIF11): ativos com taxa MTM (IPCA + x / CDI + x), duration e % do PL.
- Suno (SNID11): ativos com spread, duration e % do PL.
- Exes (EXIF11): ativos com indexador, taxa, duration e % do portfólio.
- Bocaina (BODB11, BODI11): texto quebrado palavra a palavra; ativos com % da carteira, indexador, taxa, spread e duration.
- SulAmérica (SUIN11): quadro "Carrego Bruto da carteira" (CDI + x) e duration; % do PL na linha "Total de Crédito".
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


RATING = r"(?:AAA|AA|A|BBB|BB|B|CCC|CC|C|D)[+-]?"


def normalizar(pags):
    """Página de tabela que o PDF entrega quase uma palavra por linha (BDIF11 e CPTI11 desde out/2026): volta a uma linha por ativo."""
    out = []
    for t in pags:
        ls = [x for x in t.splitlines() if x.strip()]
        j = re.sub(r"\s+", " ", t)
        btg, cap = "Taxa Mercado" in j, "Spread Over B" in j and "% PL" in j
        if not (btg or cap) or len(ls) < 40 or sum(len(x.split()) for x in ls) / len(ls) > 3:
            out.append(t)
            continue
        j = re.sub(r"(\d) ?, ?(\d)", r"\1,\2", j)
        j = re.sub(r"(,\d+) %", r"\1%", j)
        if btg:
            j = re.sub(rf"({N}% {N} {RATING}) -(?= )", r"\1-", j)               # rating "AA -" → "AA-"
            j = re.sub(rf"({N}% {N}% {N} (?:{RATING}|-))(?= |$)", r"\1\n", j)
            j = re.sub(r" (?=Total Crédito |Total Ativos )", "\n", j)
            j = re.sub(rf"(Total Ativos [\d.,]+ 100% {N}% {N})", r"\1\n", j)
            j = re.sub(r"(Rating \(R\$ mi, %\) \( ?anos ?\))", r"\1\n", j)
        else:
            j = re.sub(rf"( {RATING}) - (?=(?:IPCA|CDI) )", r"\1- ", j)
            j = re.sub(rf"((?:IPCA|CDI) \+ {N}% {N}% {N})(?= |$)", r"\1\n", j)
            j = re.sub(r"(Duration \(Anos\))", r"\1\n", j)
        out.append("\n".join(x.strip() for x in j.split("\n")))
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
    for i, ln in _linhas(pags):
        m = re.match(rf"Total em Crédito ({N})% ({N})% ({N}) .*?({N})%$", ln)
        if m:
            sp = re.match(rf"Total em Crédito {N}% {N}% {N} ({N})% ({N})% ", ln)
            spread = f_(m.group(2)) if idx == "CDI" else (f_(sp.group(2)) if sp else None)
            return {"modelo": "Itaú", "origem": "total do gestor", "indexador": idx, "taxa": f_(m.group(2)), "duration": f_(m.group(3)), "spread": spread,
                    "cobertura": f_(m.group(4)), "pagina": i, "obs": "taxa MtM, spread MtM e duration do total em crédito"}
    return None


def kinea(pags):
    for i, ln in _linhas(pags):
        m = re.match(rf"[\d.]+ 100% Total (IPCA|CDI) \+ ({N})% ({N})(?: ({N})% ({N})%)?", ln)
        if m:
            return {"modelo": "Kinea", "origem": "total do gestor", "indexador": m.group(1), "taxa": f_(m.group(2)), "duration": f_(m.group(3)),
                    "spread": f_(m.group(5)) if m.group(5) else (f_(m.group(2)) if m.group(1) == "CDI" else None),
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
    L, pg, vist = [], None, set()
    for i, ln in _linhas(pags):
        if "Spread (bps.)" not in pags[i - 1]:
            continue
        m = re.match(rf"^Carteira (-?\d+) ({N}) [\d.,]+ 100,0%$", ln)
        if m:   # linha de total do gestor: não entra na média dos ativos
            sp = int(m.group(1)) / 100
            return {"modelo": "BTG (spread em bps sobre CDI)", "origem": "total do gestor", "indexador": "CDI", "taxa": sp, "spread": sp,
                    "duration": f_(m.group(2)), "cobertura": 100.0, "pagina": i, "referencia": "CDI", "obs": "spread e duration do total da carteira"}
        m = re.search(rf" (-?\d+) ({N}) [\d.,]+ ({N})%$", ln)
        if m and ln not in vist:
            vist.add(ln)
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


def sulamerica(pags):
    for i, t in enumerate(pags, 1):
        j = re.sub(r"\s+", " ", t)
        m = re.search(rf"(IPCA|CDI) ?\+ ?({N}) ?%? a\.a\. Carrego Bruto da carteira", j)
        if m and "Duration da carteira" in j:
            d = re.search(rf"Duration da carteira ({N}) anos", j)
            c = re.search(rf"Total de Crédito [\d.,]+ ({N})%", re.sub(r"\s+", " ", " ".join(pags)))
            return {"modelo": "SulAmérica", "origem": "total do gestor", "indexador": m.group(1), "taxa": f_(m.group(2)),
                    "duration": f_(d.group(1)) if d else None, "cobertura": f_(c.group(1)) if c else 100.0, "pagina": i,
                    "obs": "carrego bruto e duration da carteira informados pelo gestor"}
    return None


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
LEITORES = [itau, kinea, btg_total, btg_spread_ntnb, btg_bps, capitania, iridium, exes, bocaina, suno, sulamerica, sparta]


# carrego da carteira que o próprio gestor escreve no relatório (para conferir a conta do leitor)
DIVULGADO = [
    (r"(IPCA|CDI) ?\+ ?(\d+,\d+) ?% ?(?:\(?a\.a\.\)? )?Carrego da Carteira", "carteira"),                # Sparta, BTG (BINC)
    (r"[Cc]arrego da carteira:? (IPCA|CDI) ?\+ ?(\d+,\d+) ?%", "carteira"),                              # Suno, BTG
    (r"carrego bruto (?:encerrou o período em |de )(IPCA|CDI) ?\+ ?(\d+,\d+) ?%", "carteira"),           # Capitânia
    (r"taxa de carrego de (IPCA|CDI) ?\+ ?(\d+,\d+) ?%", "carteira"),                                    # Bocaina (carteira de crédito)
    (r"carteira de crédito[^%]{0,25}?(IPCA|CDI) ?\+ ?(\d+,\d+) ?%", "carteira"),                         # BTG (BIDB)
    (r"retorno médio dos ativos[- ]alvo[^%]{0,25}?(IPCA|CDI) ?\+ ?(\d+,\d+) ?%", "carteira"),            # Exes
    (r"(IPCA|CDI) ?\+ ?(\d+,\d+) ?% ?(?:de )?taxa líquida", "líquida de taxas"),                         # BTG (BDIF)
    (r"R\$ ?[\d.,]+ ?(IPCA|CDI) ?\+ ?(\d+,\d+) ?% ?\d+ Emissores", "carteira"),                         # BTG (BIDB, quadro de resumo)
    (r"(IPCA|CDI) ?\+ ?(\d+,\d+) ?% ?Retorno médio dos Ativos", "carteira"),                              # Exes (quadro de resumo)
]
DIVULGADO_PRE = r"(?<!\+ )(?<![\d,])(\d+,\d+) ?% ?Carrego da [Cc]arteira"   # Sparta prefixado (PREE11): taxa sem indexador


SPREAD_DIV = [
    (r"(\d+,\d+) ?% ?Spread de Crédito", 1),                       # Sparta (quadro de resumo)
    (r"spread de crédito de (\d+,\d+) ?% ?a\.a\.", 1),             # Sparta (texto)
    (r"Spread over B de (\d+) ?bps", 100),                          # Capitânia
    (r"spread (?:da carteira |médio )?(?:de |em )?(\d+,\d+) ?% ?(?:sobre|acima) (?:a|da) NTN", 1),
]


def spread_divulgado(pags, div=None):
    """Spread de crédito que o gestor escreve no relatório; nos fundos CDI, o "CDI + x" divulgado já é o spread."""
    t = re.sub(r"\s+", " ", " ".join(pags[:16]))
    t = re.sub(r"(\d) ?, ?(\d)", r"\1,\2", t)
    for rx, div_ in SPREAD_DIV:
        m = re.search(rx, t, re.I)
        if m:
            return {"spread": round(f_(m.group(1)) / div_, 2), "trecho": t[max(0, m.start() - 40):m.end() + 30]}
    if div and div.get("indexador") == "CDI" and div.get("taxa") is not None:
        return {"spread": div["taxa"], "trecho": div.get("trecho")}
    return None


def divulgado(pags):
    t = re.sub(r"\s+", " ", " ".join(pags[:16]))
    t = re.sub(r"(\d) ?, ?(\d)", r"\1,\2", t)
    for rx, base in DIVULGADO:
        m = re.search(rx, t)
        if m:
            return {"indexador": m.group(1), "taxa": f_(m.group(2)), "base": base, "trecho": t[max(0, m.start() - 40):m.end() + 30]}
    m = re.search(DIVULGADO_PRE, t) if "IDkA Pré" in t else None
    if m:
        r = {"indexador": "PRE", "taxa": f_(m.group(1)), "base": "carteira", "trecho": t[max(0, m.start() - 40):m.end() + 30]}
        d = re.search(r"(\d+,\d+) anos Duration do Risco de Mercado", t)
        return {**r, "duration_mercado": f_(d.group(1))} if d else r
    return None


def ler(pags):
    for f in LEITORES:
        try:
            r = f(pags)
        except (ValueError, AttributeError):
            r = None
        if r:
            if r["origem"] == "total do gestor":
                r["divulgado"] = {"indexador": r.get("indexador"), "taxa": r.get("taxa"), "base": "carteira", "trecho": "total da tabela de carteira"}
                r["divulgado_spread"] = {"spread": r["spread"], "trecho": "total da tabela de carteira"} if r.get("spread") is not None else spread_divulgado(pags)
            else:
                r["divulgado"] = divulgado(pags)
                r["divulgado_spread"] = spread_divulgado(pags, r["divulgado"])
            return r
    # sem tabela legível: fica o spread que o gestor escreve no relatório, se houver
    d = spread_divulgado(pags, divulgado(pags))
    if d:
        return {"modelo": "texto do relatório", "origem": "divulgado pelo gestor", "spread": d["spread"], "duration": None, "cobertura": 100.0,
                "divulgado_spread": d, "obs": "sem tabela de ativos legível; spread escrito pelo gestor"}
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
    import csv
    from pipeline import fiinfra_alertas as AL
    with open(raiz / "config" / "monitoramento.csv", encoding="utf-8") as fh:
        monit = {r["cnpj"] for r in csv.DictReader(fh, delimiter=";")}
    ativos_ant = json.loads(ATIVOS.read_text(encoding="utf-8")).get("fundos", {}) if ATIVOS.exists() else {}
    hoje = date.today()
    k = hoje.year * 12 + hoje.month - 1 - 13
    corte_at = f"{k // 12}-{k % 12 + 1:02d}"   # 13 meses de relatório: o mais antigo só serve de base para o 1º mês
    ativos_out = {}
    for tk, u in ult.items():
        if not u.get("url"):
            continue
        m = re.search(r"id=(\d+)", u["url"])
        did = m.group(1) if m else re.sub(r"\W", "", u["url"].rsplit("/", 1)[-1])[:60]
        try:
            pags = normalizar([p.extract_text() or "" for p in pypdf.PdfReader(str(fn._baixar(s, u["cnpj"], {"id": did, "url": None if m else u["url"]}))).pages])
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


POR_MODELO = {"Itaú": "itau", "Kinea": "kinea", "BTG (taxa a mercado)": "btg_total", "BTG (spread sobre NTN-B)": "btg_spread_ntnb",
              "BTG (spread em bps sobre CDI)": "btg_bps", "Capitânia": "capitania", "Iridium": "iridium", "Exes": "exes", "Bocaina": "bocaina",
              "Suno": "suno", "SulAmérica": "sulamerica", "Sparta": "sparta"}
MESES = {"jan": 1, "fev": 2, "mar": 3, "abr": 4, "mai": 5, "jun": 6, "jul": 7, "ago": 8, "set": 9, "out": 10, "nov": 11, "dez": 12}
HIST = Path(__file__).resolve().parent.parent / "site" / "config" / "fiinfra_carteira_hist.json"
# ativos de cada mês (FI-Infra do Monitoramento, últimos 13 meses) para Carteira › Alterações (entradas e saídas mês a mês)
ATIVOS = Path(__file__).resolve().parent.parent / "site" / "config" / "fiinfra_carteira_ativos.json"


def _mes_ref(nome, entrega):
    """Mês de referência AAAA-MM pelo nome do documento ("Setembro/2026", "Set/26"); sem isso, o mês anterior à entrega."""
    m = re.search(r"(?i)\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?\s*[/\-]?\s*(\d{4}|\d{2})\b", nome or "")
    if m:
        a = int(m.group(2))
        return f"{a + 2000 if a < 100 else a}-{MESES[m.group(1).lower()]:02d}"
    d = re.match(r"(\d{2})/(\d{2})/(\d{4})", entrega or "")
    if not d:
        return None
    mm, aa = int(d.group(2)) - 1, int(d.group(3))
    return f"{aa - 1}-12" if mm == 0 else f"{aa}-{mm:02d}"


def historico(meses=24):
    """Lê a tabela de carteira de cada relatório mensal (B3) dos FI-Infra com leitor e grava site/config/fiinfra_carteira_hist.json:
    {cnpj: {ticker, meses: {AAAA-MM: resultado do leitor + url}}}. Um relatório por mês (o último entregue, que inclui reapresentações)."""
    import gzip
    import json
    from datetime import date, datetime
    import pypdf
    from pipeline import fundosnet as fn
    try:
        import truststore
        truststore.inject_into_ssl()
    except ImportError:
        pass
    raiz = Path(__file__).resolve().parent.parent
    auto = json.loads(SAIDA.read_text(encoding="utf-8")).get("fundos", {})
    fi = {f["cnpj"]: f for f in json.loads(gzip.decompress((raiz / "site" / "dados" / "estruturados" / "fiinfra.json.gz").read_bytes()))["fundos"]}
    antigo = json.loads(HIST.read_text(encoding="utf-8")).get("fundos", {}) if HIST.exists() else {}
    corte = f"{date.today().year - meses // 12}-{date.today().month:02d}"
    rel = re.compile(r"(?i)relat[óo]rio (gerencial|mensal)|carta (do|ao)s? (gestor|cotistas)|carta mensal")
    s, out = fn._sessao(), {}
    import csv
    from pipeline import fiinfra_alertas as AL
    with open(raiz / "config" / "monitoramento.csv", encoding="utf-8") as fh:
        monit = {r["cnpj"] for r in csv.DictReader(fh, delimiter=";")}
    ativos_ant = json.loads(ATIVOS.read_text(encoding="utf-8")).get("fundos", {}) if ATIVOS.exists() else {}
    hoje = date.today()
    k = hoje.year * 12 + hoje.month - 1 - 13
    corte_at = f"{k // 12}-{k % 12 + 1:02d}"   # 13 meses de relatório: o mais antigo só serve de base para o 1º mês
    ativos_out = {}
    auto = {**auto, **{c: {"ticker": f["ticker"]} for c, f in fi.items() if c not in auto}}   # fundo que começou a publicar relatório
    for cnpj, a in auto.items():
        f = fi.get(cnpj) or {}
        por_mes = {}
        for x in f.get("documentos") or []:
            nome = f"{x.get('tipo') or ''} {x.get('especie') or ''}"
            if not rel.search(nome) or not x.get("link"):
                continue
            m = _mes_ref(x.get("especie") or x.get("tipo"), x.get("data"))
            if not m or m < corte:
                continue
            quando = datetime.strptime(x["data"][:10], "%d/%m/%Y") if x.get("data") else datetime(1900, 1, 1)
            # relatório ou carta do gestor antes da "Carta aos Cotistas" avulsa (convite, aviso); no mesmo tipo, o último entregue
            quando = (bool(re.search(r"(?i)relat[óo]rio (gerencial|mensal)|carta do gestor|carta mensal", nome)), quando)
            if m not in por_mes or quando > por_mes[m][0]:
                por_mes[m] = (quando, x)
        velho = (antigo.get(cnpj) or {}).get("meses", {})
        lidos = {}
        acomp = cnpj in monit and a.get("modelo") in (set(AL.PADROES) | {"Bocaina"})
        lista = {m: v for m, v in ((ativos_ant.get(cnpj) or {}).get("meses") or {}).items() if m >= corte_at}
        for m, (_, x) in sorted(por_mes.items()):
            falta_lista = acomp and m >= corte_at and (lista.get(m) or {}).get("url") != x["link"]
            if m in velho and velho[m].get("url") == x["link"] and "--reler" not in sys.argv and not falta_lista:
                lidos[m] = velho[m]
                continue
            did = re.sub(r"\W", "", x.get("id") or x["link"].rsplit("/", 1)[-1])[:60]
            try:
                pags = normalizar([p.extract_text() or "" for p in pypdf.PdfReader(str(fn._baixar(s, cnpj, {"id": did, "url": x["link"]}))).pages])
            except Exception as e:  # noqa: BLE001
                print(a["ticker"], m, "não abriu:", e.__class__.__name__)
                continue
            fx = next((f for f in LEITORES if f.__name__ == POR_MODELO.get(a.get("modelo"))), None)
            try:
                r = fx(pags) if fx else ler(pags)
            except (ValueError, AttributeError):
                r = None
            if r and "divulgado" not in r:
                r["divulgado"] = ({"indexador": r.get("indexador"), "taxa": r.get("taxa"), "base": "carteira", "trecho": "total da tabela de carteira"}
                                  if r.get("origem") == "total do gestor" else divulgado(pags))
                r["divulgado_spread"] = ({"spread": r["spread"], "trecho": "total da tabela de carteira"}
                                         if r.get("origem") == "total do gestor" and r.get("spread") is not None else spread_divulgado(pags, r["divulgado"]))
            # com muito caixa a tabela de ativos cobre menos do PL; vale quando a taxa é a que o gestor escreve para a carteira toda (prefixado)
            if r and ((r.get("cobertura") or 0) >= 70 or (r.get("divulgado") or {}).get("indexador") == "PRE"):
                lidos[m] = {**r, "url": x["link"], "relatorio": x.get("especie") or x.get("tipo")}
            if acomp and m >= corte_at:
                at = AL._ativos(pags, a["modelo"])
                if at:
                    lista[m] = {"url": x["link"], "pagina": r.get("pagina") if r else None,
                                "ativos": [[z.get("codigo"), (z.get("descricao") or "").strip(), z.get("peso"), z.get("rating")] for z in at]}
        if lidos or a.get("url"):
            out[cnpj] = {"ticker": a["ticker"], "meses": lidos}
        if acomp and lista:
            ativos_out[cnpj] = {"ticker": a["ticker"], "meses": dict(sorted(lista.items()))}
        print(a["ticker"], len(por_mes), "relatórios,", len(lidos), "lidos:", ", ".join(f"{m}:{(v.get('taxa') if v.get('taxa') is not None else v.get('spread'))}" for m, v in lidos.items()))
    HIST.write_text(json.dumps({"lido_em": date.today().isoformat(), "fonte": "tabela de carteira dos relatórios mensais (B3), pipeline/fiinfra_leitor.py",
                                "fundos": out}, ensure_ascii=False, indent=1), encoding="utf-8")
    ATIVOS.write_text(json.dumps({"lido_em": date.today().isoformat(), "fonte": "tabela de carteira dos relatórios mensais (B3), pipeline/fiinfra_leitor.py --historico",
                                  "colunas": ["código", "descrição", "% do PL", "rating"], "fundos": ativos_out}, ensure_ascii=False), encoding="utf-8")
    # o "último relatório" de cada fundo (fiinfra_carteira_auto.json, usado no carrego) passa a ser o mês mais recente lido
    # no histórico: assim o carrego acompanha sozinho cada carta nova, sem depender da lista fixa fiinfra_ultimos.json
    novos = 0
    for cnpj, h in out.items():
        if not h["meses"]:
            continue
        m = max(h["meses"])
        if (auto[cnpj].get("mes") or "") < m:
            auto[cnpj] = {"ticker": h["ticker"], "modelo": auto[cnpj].get("modelo"), "mes": m, **h["meses"][m]}
            novos += 1
    auto = {c: v for c, v in auto.items() if v.get("url")}   # fundo sem relatório legível não entra
    d = json.loads(SAIDA.read_text(encoding="utf-8"))
    d.update(fundos=auto, lido_em=date.today().isoformat())
    SAIDA.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"carteira mais recente atualizada em {novos} fundo(s)")
    return out


if __name__ == "__main__":
    import json
    sys.stdout.reconfigure(encoding="utf-8")
    if "--gravar" in sys.argv:
        gravar()
    elif "--historico" in sys.argv:
        historico()
    else:
        for a in sorted(Path(sys.argv[1]).glob("*.txt")):
            print(a.stem, json.dumps(ler(paginas_txt(a)), ensure_ascii=False))
