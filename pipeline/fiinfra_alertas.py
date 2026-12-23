"""
FI-Infra: ativos da carteira com sinal de dificuldade (skill IAgo, monitoramento mensal).

Para cada FI-Infra com tabela de carteira legível (pipeline/fiinfra_leitor.py), lê cada ativo do último relatório
(código, descrição, % do PL, rating, taxa ou spread) e marca os que têm:
  1. rating baixo na tabela do gestor: B- ou pior (CCC, CC, C, D);
  2. taxa ou spread de mercado muito alto: spread de 5 p.p. ou mais, ou taxa de IPCA + 15% / CDI + 5% ou mais;
  3. balanço fraco do emissor ou do grupo, quando é empresa aberta com dados no painel (seção Empresas): patrimônio
     líquido negativo, EBITDA negativo, dívida líquida/EBITDA acima de 5x (fora energia e saneamento, regulados) ou prejuízo nos últimos 12 meses;
     o casamento é pelo radical do código da debênture (ex.: BRKM → BRKM5);
  4. fato relevante ou comunicado do emissor nos últimos 180 dias com recuperação judicial, vencimento antecipado,
     waiver, reestruturação, inadimplência ou rebaixamento de rating.

Saída: site/config/fiinfra_alertas.json (versionado; vai para a aba Carteira › Alertas da página do fundo).
Uso: py -m pipeline.fiinfra_alertas            (lê o último relatório de cada fundo, data/relatorios/fiinfra_ultimos.json)
     py -m pipeline.fiinfra_alertas data/relatorios/_txt   (teste com os textos já extraídos)
"""

import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

from pipeline import fiinfra_leitor as L

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "site" / "config" / "fiinfra_alertas.json"
N = r"-?\d+,\d+"
f_ = L.f_
RAT = r"(?:AAA|AA[+-]?|A[+-]?|BBB[+-]?|BB[+-]?|B[+-]?|CCC[+-]?|CC|C|D|S/R|Sem rating|SEM RATING|-)"
RUINS = re.compile(r"^(B-|CCC[+-]?|CC|C|D)$")
COD = re.compile(r"\b([A-Z]{4}[A-Z0-9]{1,3}\d{0,2}|\d{2}[A-Z]\d{7}|[0-9][A-Z0-9]{7,10})\b")

# uma linha da tabela de carteira por gestora: devolve {codigo, descricao, peso, rating, taxa, spread, idx}
PADROES = {
    "Itaú": [re.compile(rf"^(\S+) (?:Sim |Não )?(.+?) (?:{N}%|-) ({N}%|-) (?:{N}|-)(?: (?:{N}%|-) ({N}%|-))? ({RAT}) [\d.,]+ ({N})%$")],
    "Kinea": [re.compile(rf"^[\d.,]+ ({N})% (\S+) (.+?) (IPCA|CDI) \+ ({N})% {N} (.+?) \d+%$")],
    "BTG (taxa a mercado)": [re.compile(rf"^(.+?) ([A-Z0-9]{{5,9}}) [\d.,]+ ({N})% {N}% ({N})% {N} (\S+)$")],
    "BTG (spread sobre NTN-B)": [re.compile(rf"^(\S+) (.+?) ({RAT}) (?:SIM|NÃO|NAO) [\d.]+ ({N})% (IPCA|CDI) {N} (-?{N})%$")],
    "BTG (spread em bps sobre CDI)": [re.compile(rf"^(.+?) ([A-Z0-9]{{6,12}}) (.+) (SEM RATING|{RAT}) (-?\d+) {N} [\d.,]+ ({N})%$")],
    "Capitânia": [re.compile(rf"^(.+?) (\S+) (?:Debênture|CRI|CRA|FIDC|Nota Comercial|\S+) ({N})% (Sem rating|\S+) (IPCA|CDI) \+ ({N})% (-?{N})% {N}$")],
    "Iridium": [re.compile(rf"^\d+ \S+(?: 12\.431)? (\S+) (.+) ({RAT}) (IPCA|CDI) \+ ({N})% {N} ({N})%$")],
    "Suno": [re.compile(rf"^(\S+) (.+) (?:Incent\.|Normal) ({RAT}) (-?{N})% {N} ({N})%$")],
    "Sparta": [re.compile(rf"^\d+ \S+ (\S+) (.+) ({RAT}) (-?{N})% {N} ({N})%$")],
}


def _ativos(pags, modelo):
    out = []
    if modelo == "Bocaina":
        vist = set()
        for t in pags:
            j = re.sub(r"\s+", " ", t)
            if "Spread atual" not in j and "Spread Atual" not in j:
                continue
            j = re.sub(rf"(?<= )({L.RATING}) -(?= )", r"\1-", j)   # o PDF separa o sinal: "AA -" é AA-, não "sem rating"
            for m in re.finditer(rf"([^%]{{1,60}}?) ({N})% (IPCA|CDI|-) ({N})% (-?{N})% {N} (.{{1,25}}?) ({RAT})(?= [A-Z0-9]|\s*$)", j):
                c = re.search(r"\b(?=[A-Z]*\d)([A-Z0-9]{6}) (.+)$", m.group(1))   # CRI e cota de FIDC vêm sem código: fica o nome
                cod, desc = c.groups() if c else (m.group(1).strip(), m.group(1).strip())
                if cod in vist:
                    continue
                vist.add(cod)
                out.append({"codigo": cod, "descricao": desc, "peso": f_(m.group(2)), "idx": m.group(3), "taxa": f_(m.group(4)),
                            "spread": f_(m.group(5)), "rating": m.group(7)})
        return out
    vist = set()
    for _, ln in L._linhas(pags):
        for rx in PADROES.get(modelo, []):
            m = rx.match(ln)
            if not m or ln in vist:
                continue
            vist.add(ln)
            g = m.groups()
            if modelo == "Itaú":
                a = {"codigo": g[0], "descricao": g[1], "taxa": f_(g[2].rstrip("%")) if g[2] != "-" else None,
                     "spread": f_(g[3].rstrip("%")) if g[3] and g[3] != "-" else None, "rating": g[4], "peso": f_(g[5])}
            elif modelo == "Kinea":
                a = {"peso": f_(g[0]), "codigo": g[1], "descricao": g[2], "idx": g[3], "taxa": f_(g[4]), "rating": g[5].split(":")[-1].strip()}
            elif modelo == "BTG (taxa a mercado)":
                a = {"descricao": g[0], "codigo": g[1], "peso": f_(g[2]), "taxa": f_(g[3]), "rating": g[4]}
            elif modelo == "BTG (spread sobre NTN-B)":
                a = {"codigo": g[0], "descricao": g[1], "rating": g[2], "peso": f_(g[3]), "idx": g[4], "spread": f_(g[5])}
            elif modelo == "BTG (spread em bps sobre CDI)":
                a = {"descricao": f"{g[0]} ({g[2]})", "codigo": g[1], "rating": g[3], "spread": int(g[4]) / 100, "peso": f_(g[5]), "idx": "CDI"}
            elif modelo == "Capitânia":
                # a taxa dos ativos CDI+ já vem convertida em IPCA+ pela Capitânia: o sinal usa só o spread
                a = {"descricao": g[0], "codigo": g[1], "peso": f_(g[2]), "rating": g[3], "idx": g[4], "taxa": f_(g[5]) if g[4] == "IPCA" else None, "spread": f_(g[6])}
            elif modelo == "Iridium":
                a = {"codigo": g[0], "descricao": g[1], "rating": g[2], "idx": g[3], "taxa": f_(g[4]), "peso": f_(g[5])}
            elif modelo == "Suno":
                a = {"codigo": g[0], "descricao": g[1], "rating": g[2], "spread": f_(g[3]), "peso": f_(g[4]), "idx": "CDI"}
            elif modelo == "Sparta":
                a = {"codigo": g[0], "descricao": g[1], "rating": g[2], "spread": f_(g[3]), "peso": f_(g[4])}
            else:
                continue
            if not re.search(r"(?i)\b(total|caixa)\b", a.get("descricao") or ""):
                out.append(a)
            break
    return out


def _empresas():
    """{radical do ticker (4 letras): empresa do painel} com os indicadores do último balanço."""
    e = json.loads((RAIZ / "site" / "dados" / "empresas.json").read_text(encoding="utf-8"))
    out = {}
    for x in e:
        for t in x.get("tickers") or [x.get("id")]:
            if t:
                out.setdefault(t[:4], x)
    return out


EVENTO_RUIM = re.compile(r"(?i)recupera[çc][ãa]o (judicial|extrajudicial)|vencimento antecipado|waiver|reestrutura[çc][ãa]o (de|da|das) d[íi]vida|reestrutura[çc][ãa]o financeira|inadimpl|default|"
                         r"rebaixamento|downgrade|fal[êe]ncia|covenant|mediaç[ãa]o|repactua")


def _eventos(ticker):
    a = RAIZ / "site" / "dados" / "eventos" / f"{ticker}.json"
    if not a.exists():
        return []
    corte = (date.today() - timedelta(days=180)).isoformat()
    ev = json.loads(a.read_text(encoding="utf-8")).get("eventos") or []
    return [x for x in ev if (x.get("data") or "") >= corte and EVENTO_RUIM.search(f"{x.get('assunto') or ''} {x.get('tipo') or ''}")]


def sinais(a, emp):
    s = []
    rat = re.sub(r"(?i)^(moody's|fitch|s&p):\s*", "", (a.get("rating") or "").strip())
    if RUINS.match(rat):
        s.append({"tipo": "rating", "t": f"rating {rat} na tabela do gestor"})
    sp, tx, idx = a.get("spread"), a.get("taxa"), a.get("idx")
    if sp is not None and sp >= 5:
        s.append({"tipo": "taxa", "t": f"spread de mercado de {sp:.2f}%".replace(".", ",")})
    elif tx is not None and ((idx == "CDI" and tx >= 5) or (idx != "CDI" and tx >= 15)):
        s.append({"tipo": "taxa", "t": f"taxa de mercado de {'CDI' if idx == 'CDI' else 'IPCA'} + {tx:.2f}%".replace(".", ",")})
    x = emp.get((a.get("codigo") or "")[:4])
    if x:
        b = []
        if (x.get("pl") or 0) < 0:
            b.append("patrimônio líquido negativo")
        if (x.get("ebitda_ltm") or 0) < 0:
            b.append("EBITDA negativo em 12 meses")
        if (x.get("dl_ebitda") or 0) > 5 and not re.search(r"(?i)energia|el[ée]tric|saneamento|transmiss|distribui", f"{x.get('setor')} {x.get('nome')}"):
            b.append(f"dívida líquida/EBITDA de {x['dl_ebitda']:.1f}x".replace(".", ","))
        if (x.get("lucro_ltm") or 0) < 0:
            b.append("prejuízo em 12 meses")
        if b:
            s.append({"tipo": "balanco", "t": f"{x['nome'].title()} ({x.get('id')}, balanço de {x.get('ultimo_periodo')}): " + ", ".join(b),
                      "empresa": x.get("id")})
        for ev in _eventos(x.get("id"))[:3]:
            s.append({"tipo": "evento", "t": f"{ev['data']}: {ev.get('assunto') or ev.get('tipo')}", "url": ev.get("link"), "empresa": x.get("id")})
    return s


def gerar(pasta_txt=None):
    emp = _empresas()
    auto = json.loads((RAIZ / "site" / "config" / "fiinfra_carteira_auto.json").read_text(encoding="utf-8")).get("fundos", {})
    textos = {}
    if pasta_txt:
        for a in Path(pasta_txt).glob("*.txt"):
            textos[a.stem] = L.paginas_txt(a)
    else:
        import pypdf
        from pipeline import fundosnet as fn
        try:
            import truststore
            truststore.inject_into_ssl()
        except ImportError:
            pass
        s = fn._sessao()
        for cnpj, r in auto.items():
            u = r.get("url") or ""
            m = re.search(r"id=(\d+)", u)
            did = m.group(1) if m else re.sub(r"\W", "", u.rsplit("/", 1)[-1])[:60]
            try:
                textos[r["ticker"]] = [p.extract_text() or "" for p in pypdf.PdfReader(str(fn._baixar(s, cnpj, {"id": did, "url": None if m else u}))).pages]
            except Exception as e:  # noqa: BLE001
                print(r["ticker"], "não abriu:", e.__class__.__name__)
    out = {}
    for cnpj, r in auto.items():
        pags = textos.get(r["ticker"])
        if not pags or r.get("modelo") not in PADROES and r.get("modelo") != "Bocaina":
            continue
        ativos = _ativos(pags, r["modelo"])
        alertas = []
        for a in ativos:
            sg = sinais(a, emp)
            if sg:
                alertas.append({**a, "sinais": sg})
        alertas.sort(key=lambda a: -(a.get("peso") or 0))
        out[cnpj] = {"ticker": r["ticker"], "relatorio": r.get("relatorio"), "url": r.get("url"), "modelo": r["modelo"],
                     "ativos_lidos": len(ativos), "peso_lido": round(sum(a.get("peso") or 0 for a in ativos), 1),
                     "peso_alerta": round(sum(a.get("peso") or 0 for a in alertas), 1), "alertas": alertas}
        print(f"{r['ticker']}: {len(ativos)} ativos ({out[cnpj]['peso_lido']}% do PL), {len(alertas)} com alerta ({out[cnpj]['peso_alerta']}% do PL)")
    SAIDA.write_text(json.dumps({"gerado_em": date.today().isoformat(), "criterios": __doc__.split("Saída:")[0].strip(), "fundos": out},
                                ensure_ascii=False, indent=1), encoding="utf-8")
    return out


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    gerar(sys.argv[1] if len(sys.argv) > 1 else None)
