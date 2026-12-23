"""
Produtos › Fundos estruturados › FI-Infra: carrego da carteira sobre o preço de mercado (monitoramento de entrada).

Só os FI-Infra acompanhados: os do Monitoramento (config/monitoramento.csv) e os escolhidos na aba Acompanhamento
(site/config/acompanhamento_classes.json).
Para cada relatório mensal do gestor (pipeline.relatorios_gerenciais, texto em data/raw/fundosnet/{cnpj}):
- da tabela da carteira: spread de crédito e duration médios ponderados pelo % do PL, % alocado e caixa;
- referência no fim do mês: NTN-B de mesma duration (taxa do IMA-B 5 e do IMA-B, ANBIMA, interpoladas pela duration)
  para fundos IPCA+; CDI (Banco Central, SGS 4389) para fundos CDI;
- P/VP no fim do mês: fechamento na B3 ÷ cota patrimonial da CVM.
Medidas:
- taxa da carteira = referência + spread (antes da taxa de administração);
- taxa no preço = taxa da carteira ÷ P/VP (quem compra com desconto leva a mesma carteira pagando menos; supõe desconto constante);
- prêmio no preço = taxa no preço − referência;
- momento = prêmio de hoje contra a média, o mínimo e o máximo dos meses lidos.
Hoje: último relatório + P/VP e referência mais recentes.

Saída: site/dados/estruturados/fiinfra_carrego.json
Uso: py -m pipeline.fiinfra_carrego
"""

import csv
import gzip
import json
import re
from datetime import date
from pathlib import Path

import requests

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE
from pipeline import fundosnet as fn

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

RAIZ = DIR_DADOS_SITE.parent.parent
SAIDA = DIR_DADOS_SITE / "estruturados" / "fiinfra_carrego.json"
ARQ_ACOMP = DIR_DADOS_SITE.parent / "config" / "acompanhamento_classes.json"   # FI-Infra escolhidos à mão (aba Acompanhamento)
# linha da tabela de carteira dos relatórios da Sparta: "# tipo código emissor setor rating SPREAD% DURATION %PL%"
LINHA = re.compile(r"^\s*\d+\s+(.*?)\s+(-?\d+,\d+)%\s+(\d+,\d+)\s+(\d+,\d+)%\s*$")
f_ = lambda s: float(s.replace(",", "."))  # noqa: E731


def _fundos():
    fi = json.loads(gzip.decompress((DIR_DADOS_SITE / "estruturados" / "fiinfra.json.gz").read_bytes()).decode("utf-8"))["fundos"]
    infra = {f["cnpj"]: f for f in fi}
    with open(RAIZ / "config" / "monitoramento.csv", encoding="utf-8") as a:
        monit = {r["cnpj"] for r in csv.DictReader(a, delimiter=";")}
    extra = set((json.loads(ARQ_ACOMP.read_text(encoding="utf-8")).get("classes") or {}).get("fiinfra") or []) if ARQ_ACOMP.exists() else set()
    return {c: infra[c] for c in (monit | extra) if c in infra}


def _carteira(cnpj, ident):
    pasta = RAW_DIR / "fundosnet" / cnpj
    arq = next(pasta.glob(re.sub(r"\W", "", ident)[:60] + ".pdf"), None) or next(pasta.glob(ident[:40] + "*.pdf"), None)
    if not arq:
        return None
    linhas, caixa = [], 0.0
    texto = fn._texto_pdf(arq)
    from pipeline.fiinfra_leitor import divulgado
    div = divulgado([texto])
    for ln in texto.splitlines():
        m = LINHA.match(ln)
        if not m:
            continue
        nome, sp, du, pl = m.group(1), f_(m.group(2)), f_(m.group(3)), f_(m.group(4))
        if re.search(r"caixa", nome, re.I):
            caixa += pl
        else:
            linhas.append((sp, du, pl))
    w = sum(x[2] for x in linhas)
    if not w:
        return None
    return {"ativos": len(linhas), "alocado": round(w, 1), "caixa": round(caixa, 1),
            "spread": round(sum(x[0] * x[2] for x in linhas) / w, 2), "duration": round(sum(x[1] * x[2] for x in linhas) / w, 2), "divulgado": div}


def _ntnb():
    """{mês: (taxa IMA-B 5, duration anos, taxa IMA-B, duration anos)} das taxas ANBIMA guardadas pelo painel."""
    r = json.loads((DIR_DADOS_SITE / "indices_rf.json").read_text(encoding="utf-8"))
    out = {}
    for i, m in enumerate(r["meses"]):
        a, b = r["taxas"]["IMA-B 5"][i], r["taxas"]["IMA-B"][i]
        if a and b and a.get("taxa") and b.get("taxa"):
            out[m] = (a["taxa"], (a.get("duration") or 0) / 252, b["taxa"], (b.get("duration") or 0) / 252)
    return out, r["datas"][-1]


def _ref_ntnb(t, dur):
    a, da, b, db = t
    if db <= da:
        return a
    return a + (b - a) * (min(max(dur, da), db + 3) - da) / (db - da)   # interpola (e estende até 3 anos além) pela duration


IR = 0.15   # alíquota do IR na NTN-B/CDB para prazo acima de 720 dias (FI-Infra é isento para pessoa física)


def _implicita(anos):
    """Inflação implícita do Tesouro (prefixado × IPCA+) no prazo `anos`, interpolada; (taxa % a.a., data)."""
    t = json.loads((DIR_DADOS_SITE / "tesouro.json").read_text(encoding="utf-8"))["curvas"]["hoje"]
    c = sorted((x["anos"], x["taxa"]) for x in t.get("inflacao_implicita") or [])
    if not c:
        return None, None
    if anos <= c[0][0]:
        return c[0][1], t.get("data")
    for (a0, v0), (a1, v1) in zip(c, c[1:]):
        if a0 <= anos <= a1:
            return v0 + (v1 - v0) * (anos - a0) / (a1 - a0), t.get("data")
    return c[-1][1], t.get("data")


def _bruta(f, taxa, ref):
    """Taxa bruta equivalente (o que um título tributado precisaria pagar para render o mesmo líquido) e o prêmio bruto."""
    if taxa is None:
        return {}
    if f["tipo"] in ("CDI", "PRE"):
        b = taxa / (1 - IR)
        return {"taxa_bruta": round(b, 2), "premio_bruto": round(b - ref, 2)}
    pi, d = _implicita(f["hoje"]["duration"])
    if pi is None:
        return {}
    nominal = (1 + pi / 100) * (1 + taxa / 100) - 1
    b = ((1 + nominal / (1 - IR)) / (1 + pi / 100) - 1) * 100
    return {"taxa_bruta": round(b, 2), "premio_bruto": round(b - ref, 2), "inflacao_implicita": round(pi, 2), "implicita_data": d}


def _cdi():
    r = requests.get("https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados?formato=json&dataInicial=01/01/2024", timeout=60)
    r.raise_for_status()
    out = {}
    for x in r.json():
        d, mm, a = x["data"].split("/")
        out[f"{a}-{mm}"] = float(x["valor"])   # fica o último dia útil de cada mês
    return out, max(f"{x['data'][6:]}-{x['data'][3:5]}-{x['data'][:2]}" for x in r.json())


def _pvp_mensal(cnpj):
    c = json.loads(gzip.decompress((DIR_DADOS_SITE / "estruturados" / "cotacoes.json.gz").read_bytes()).decode("utf-8"))
    x = c["fundos"].get(cnpj) or {}
    fech = dict(zip(c["meses"], x.get("fech") or []))
    g = json.loads(gzip.decompress((DIR_DADOS_SITE / "fundos" / "f" / f"{cnpj[:3]}.json.gz").read_bytes()).decode("utf-8"))
    f = g["fundos"].get(cnpj) or {}
    cota = f.get("serie", {}).get("c") or []
    meses = g["meta"]["meses"][-len(cota):] if cota else []
    vp = dict(zip(meses, cota))
    pvp = {m: fech[m] / vp[m] for m in fech if m in vp and vp[m] and fech[m]}
    hoje = {"pvp": x.get("pvp"), "preco": (x.get("ult") or {}).get("preco"), "data": (x.get("ult") or {}).get("data"),
            "vp": (f.get("ind") or {}).get("cota"), "vp_data": (f.get("ind") or {}).get("data")}
    return pvp, hoje, ((f.get("anbima") or {}).get("Taxa global") or {}).get("valor")


def _num(v):
    return f"{v:.2f}".replace(".", ",")


def _do_leitor(r, b, ntnb_hoje):
    """Resultado do leitor de carteira → registro no formato de config/fiinfra_carteira.json (taxa em nível IPCA+ ou spread CDI+)."""
    simples = "CDI" if b.get("simples") == "CDI" else "PRE" if b.get("simples") == "Pré" else "IPCA" if b.get("simples") else None
    if r.get("modelo") == "texto do relatório":   # sem tabela de ativos: fica a leitura manual
        return None
    dur, idx, taxa = r.get("duration"), r.get("indexador"), r.get("taxa")
    if idx == "misto":   # carteira mista: fica a parte dominante
        idx, p = max(r["partes"].items(), key=lambda kv: kv[1]["peso"])
        taxa, dur = p["taxa"], p.get("duration") or dur
    if taxa is None and r.get("spread") is not None:
        ref = r.get("referencia") or ("CDI" if simples == "CDI" else "NTN-B")
        dv = r.get("divulgado") or {}
        if r.get("modelo") == "Bocaina" and dv.get("indexador") in ("CDI", "IPCA") and dv.get("taxa") is not None:
            # carteira mista (IPCA e CDI): a Bocaina converte tudo para o indexador do fundo; a média da tabela misturaria referências
            idx, taxa = dv["indexador"], dv["taxa"]
        elif simples == "PRE":   # prefixado (Sparta): a taxa que o gestor escreve no relatório
            if dv.get("indexador") != "PRE":
                return None
            idx, taxa = "PRE", dv["taxa"]
        elif ref == "CDI":
            idx, taxa = "CDI", r["spread"]
        elif dv.get("indexador") == "IPCA" and dv.get("taxa") is not None:
            idx, taxa = "IPCA", dv["taxa"]
        else:
            return None
    if taxa is None or idx not in ("IPCA", "CDI", "PRE"):
        return None
    txt = f"{'CDI' if idx == 'CDI' else 'IPCA'} + {_num(taxa)}%" if idx != "PRE" else f"{_num(taxa)}%"
    if r.get("spread") is not None and r.get("taxa") is None:
        txt += f" (spread médio de {_num(r['spread'])}% sobre o CDI)" if idx == "CDI" else " (taxa da carteira divulgada pelo gestor)"
    txt += f", duration {_num(dur)} anos" if dur else ""
    txt += f"; leitor automático, {r['modelo']}, {r['origem']}, {r.get('ativos') or ''}{' ativos, ' if r.get('ativos') else ''}{_num(r['cobertura'])}% do PL lido"
    return {"ticker": r.get("ticker"), "indexador": idx, "taxa": taxa, "duration": dur, "base": "carteira", "liquida": False,
            "pagina": r.get("pagina"), "texto": txt, "url": r.get("url"), "relatorio": r.get("relatorio"), "automatico": True,
            "divulgado": r.get("divulgado")}


def gerar():
    bench = json.loads((DIR_DADOS_SITE.parent / "config" / "fiinfra_benchmark.json").read_text(encoding="utf-8"))["fundos"]
    ntnb, ntnb_data = _ntnb()
    cdi, cdi_data = _cdi()
    saida = {"gerado_em": date.today().isoformat(), "fontes": {
        "carteira": "tabela de carteira do relatório mensal do gestor (spread, duration e % do PL de cada ativo)",
        "ntnb": f"taxas do IMA-B 5 e do IMA-B (ANBIMA), interpoladas pela duration; última em {ntnb_data}",
        "cdi": f"CDI anual (Banco Central, SGS 4389); último em {cdi_data}", "pvp": "fechamento na B3 ÷ cota patrimonial da CVM",
        "bruta": "taxa no preço ÷ (1 − 15% de IR); fundos IPCA+: sobre a taxa nominal com a inflação implícita do Tesouro no prazo da duration"},
        "fundos": {}}
    for cnpj, fi in _fundos().items():
        b = bench.get(cnpj) or {}
        tipo = "CDI" if b.get("simples") == "CDI" else "IPCA+"
        a = RAW_DIR.parent / "relatorios" / cnpj / "_indice.json"
        if not a.exists():
            continue
        idx = json.loads(a.read_text(encoding="utf-8"))
        pvp, hoje, taxa_adm = _pvp_mensal(cnpj)
        meses = []
        for m, x in sorted(idx.items()):
            cart = _carteira(cnpj, x["id"])
            if not cart:
                continue
            ref = (cdi.get(m) if tipo == "CDI" else (_ref_ntnb(ntnb[m], cart["duration"]) if m in ntnb else None))
            p = pvp.get(m)
            linha = {"mes": m, **cart, "ref": round(ref, 2) if ref else None, "pvp": round(p, 3) if p else None, "url": x.get("url")}
            # CDI: CDI do fim do mês + spread. IPCA: a taxa da carteira que o gestor divulga (sem NTN-B estimada)
            dv = cart.get("divulgado") or {}
            taxa_m = (ref + cart["spread"]) if tipo == "CDI" and ref is not None else (dv.get("taxa") if dv.get("indexador") == "IPCA" else None)
            if taxa_m is not None:
                linha["taxa"] = round(taxa_m, 2)
                if p and ref is not None:
                    linha["taxa_preco"] = round(linha["taxa"] / p, 2)
                    linha["premio"] = round(linha["taxa_preco"] - ref, 2)
            meses.append(linha)
        if not meses:
            continue
        u = meses[-1]
        ref_hoje = cdi[max(cdi)] if tipo == "CDI" else _ref_ntnb(ntnb[max(ntnb)], u["duration"])
        h = {"ref": round(ref_hoje, 2), "ref_data": cdi_data if tipo == "CDI" else ntnb_data, **hoje, "relatorio": u["mes"],
             "spread": u["spread"], "duration": u["duration"], "caixa": u["caixa"]}
        taxa_hoje = (ref_hoje + u["spread"]) if tipo == "CDI" else u.get("taxa")   # IPCA: a do último relatório, fixa até o próximo
        if hoje.get("pvp") and taxa_hoje is not None:
            h["taxa"] = round(taxa_hoje, 2)
            h["taxa_preco"] = round(h["taxa"] / hoje["pvp"], 2)
            h["premio"] = round(h["taxa_preco"] - ref_hoje, 2)
            hist = [x["premio"] for x in meses if x.get("premio") is not None]
            if hist:
                h["premio_media"] = round(sum(hist) / len(hist), 2)
                h["premio_min"], h["premio_max"] = min(hist), max(hist)
                h["percentil"] = round(sum(1 for v in hist if v <= h["premio"]) / len(hist) * 100)
        reg = {"ticker": fi["ticker"], "nome": fi["nome"], "tipo": tipo, "benchmark": b.get("benchmark"), "taxa_adm": taxa_adm, "hoje": h, "meses": meses}
        h.update(_bruta(reg, h.get("taxa_preco"), ref_hoje))
        saida["fundos"][cnpj] = reg
        print(fi["ticker"], tipo, h)
    # Demais FI-Infra: taxa e duration lidas no último relatório de cada gestora (site/config/fiinfra_carteira.json, leitura
    # do chat), sem histórico. base "carteira": taxa sobre a cota patrimonial; "mercado": o gestor já informa sobre a cota de mercado
    man = json.loads((DIR_DADOS_SITE.parent / "config" / "fiinfra_carteira.json").read_text(encoding="utf-8")).get("fundos", {})
    # leitura automática da tabela de carteira (pipeline/fiinfra_leitor.py) tem prioridade sobre a leitura manual
    arq_auto = DIR_DADOS_SITE.parent / "config" / "fiinfra_carteira_auto.json"
    auto = json.loads(arq_auto.read_text(encoding="utf-8")).get("fundos", {}) if arq_auto.exists() else {}
    for cnpj, r in auto.items():
        conv = _do_leitor(r, bench.get(cnpj) or {}, ntnb[max(ntnb)])
        if conv:
            man[cnpj] = conv
    pre = json.loads((DIR_DADOS_SITE / "tesouro.json").read_text(encoding="utf-8"))["curvas"]["hoje"].get("prefixado") or []
    todos = {f["cnpj"]: f for f in json.loads(gzip.decompress((DIR_DADOS_SITE / "estruturados" / "fiinfra.json.gz").read_bytes()).decode("utf-8"))["fundos"]}
    for cnpj, x in man.items():
        if cnpj in saida["fundos"] or cnpj not in todos:
            continue
        fi = todos[cnpj]
        try:
            _, hoje, taxa_adm = _pvp_mensal(cnpj)
        except (OSError, ValueError):
            hoje, taxa_adm = {}, None
        reg = {"ticker": fi["ticker"], "nome": fi["nome"], "benchmark": (bench.get(cnpj) or {}).get("benchmark"), "taxa_adm": taxa_adm, "meses": [],
               "fonte_carteira": {k: x.get(k) for k in ("relatorio", "url", "pagina", "texto", "base", "liquida", "mes", "divulgado")}}
        if x.get("sem_taxa"):
            reg.update(tipo=None, hoje={**hoje, "sem_taxa": x["sem_taxa"]})
            saida["fundos"][cnpj] = reg
            continue
        tipo = {"CDI": "CDI", "IPCA": "IPCA+", "PRE": "PRE"}[x["indexador"]]
        dur = x.get("duration")
        if tipo == "CDI":
            ref, ref_data = cdi[max(cdi)], cdi_data
        elif tipo == "IPCA+":
            ref, ref_data = _ref_ntnb(ntnb[max(ntnb)], dur or 5.0), ntnb_data
        else:
            c = sorted((y["anos"], y["taxa"]) for y in pre)
            alvo = (x.get("divulgado") or {}).get("duration_mercado") or dur or 2.0   # prazo de juros do fundo, não o de crédito
            ref = next((v0 + (v1 - v0) * (alvo - a0) / (a1 - a0) for (a0, v0), (a1, v1) in zip(c, c[1:]) if a0 <= alvo <= a1), c[0][1] if c else None)
            ref_data = ntnb_data
        h = {"ref": round(ref, 2) if ref else None, "ref_data": ref_data, **hoje, "relatorio": x.get("mes"), "duration": dur, "duration_estimada": dur is None}
        p = hoje.get("pvp")
        nivel = (cdi[max(cdi)] + x["taxa"]) if tipo == "CDI" else x["taxa"]   # taxa em nível: CDI + x vira a taxa nominal
        if p and ref is not None:
            if x["base"] == "mercado":
                h["taxa_preco"], h["taxa"] = round(nivel, 2), round(nivel * p, 2)
            else:
                h["taxa"], h["taxa_preco"] = round(nivel, 2), round(nivel / p, 2)
            h["premio"] = round(h["taxa_preco"] - ref, 2)
        reg.update(tipo=tipo, hoje=h)
        if h.get("taxa_preco") is not None:
            h.update(_bruta(reg if dur else {**reg, "hoje": {**h, "duration": 5.0}}, h["taxa_preco"], ref))
        saida["fundos"][cnpj] = reg
        print(fi["ticker"], tipo, {k: h.get(k) for k in ("ref", "pvp", "taxa", "taxa_preco", "premio", "taxa_bruta", "premio_bruto")})
    # histórico mês a mês dos fundos com leitor de carteira (site/config/fiinfra_carteira_hist.json, pipeline.fiinfra_leitor --historico)
    arq_h = DIR_DADOS_SITE.parent / "config" / "fiinfra_carteira_hist.json"
    hist = json.loads(arq_h.read_text(encoding="utf-8")).get("fundos", {}) if arq_h.exists() else {}
    for cnpj, hx in hist.items():
        reg = saida["fundos"].get(cnpj)
        if not reg or reg.get("meses"):
            continue
        try:
            pvp, _, _ = _pvp_mensal(cnpj)
        except (OSError, ValueError):
            pvp = {}
        meses = []
        for m, r in sorted(hx["meses"].items()):
            if m not in ntnb and m not in cdi:
                continue
            conv = _do_leitor(r, bench.get(cnpj) or {}, ntnb.get(m) or ntnb[max(ntnb)])
            if not conv or conv["indexador"] == "PRE":
                continue
            dur = conv.get("duration")
            if conv["indexador"] == "CDI":
                if m not in cdi:
                    continue
                ref = cdi[m]
                nivel = ref + conv["taxa"]
            else:
                if m not in ntnb:
                    continue
                ref = _ref_ntnb(ntnb[m], dur or 5.0)
                nivel = conv["taxa"]
            linha = {"mes": m, "duration": dur, "spread": round(nivel - ref, 2), "ref": round(ref, 2), "taxa": round(nivel, 2),
                     "cobertura": r.get("cobertura"), "url": r.get("url"), "indexador": conv["indexador"], "divulgado": r.get("divulgado")}
            p = pvp.get(m)
            if p:
                linha["pvp"] = round(p, 3)
                linha["taxa_preco"] = round(nivel / p, 2)
                linha["premio"] = round(linha["taxa_preco"] - ref, 2)
            meses.append(linha)
        reg["meses"] = meses
        h = reg.get("hoje") or {}
        hp = [x["premio"] for x in meses if x.get("premio") is not None]
        if hp and h.get("premio") is not None:
            h["premio_media"] = round(sum(hp) / len(hp), 2)
            h["premio_min"], h["premio_max"] = min(hp), max(hp)
            h["percentil"] = round(sum(1 for v in hp if v <= h["premio"]) / len(hp) * 100)
        print(reg["ticker"], "histórico:", len(meses), "meses")
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False, indent=1), encoding="utf-8")
    return saida


if __name__ == "__main__":
    gerar()
