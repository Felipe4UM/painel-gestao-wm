"""
Produtos › Monitoramento: documentos dos FI-Infras listados que entregam na B3 e não no Fundos.NET (ex.: JURO11).

- lista os FI-Infras da B3 e o CNPJ de cada um (CNPJ -> código de negociação, ex.: JURO);
- lista os documentos do fundo na B3 (todas as categorias, desde 2016), no mesmo formato do Fundos.NET;
- dos PDFs: distribuição de rendimentos (valor por cota, data-base e pagamento) e o resumo do relatório gerencial.

Uso: py -m pipeline.b3fundos 42730834000100
"""

import base64
import json
import re
import sys
import time
from datetime import date

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

import requests

BASE = "https://sistemaswebb3-listados.b3.com.br/fundsListedProxy/Search/"
URL_DOC = "https://documentos-fundos.b3.com.br/documents/d/guest/"
CATEGORIAS = ("Assembleia", "ComunicadoAoMercado", "DemonstrativosFinanceirosERelatorios", "OfertaPublicaDeDistribuicaoDeCotas",
              "OutrosDocumentos", "Regulamento")
H = {"User-Agent": "Mozilla/5.0 (Painel de Gestao WM)", "Content-Type": "application/json"}


def _b64(o):
    return base64.b64encode(json.dumps(o).encode()).decode()


def _pedir(s, metodo, url, **kw):
    """O servidor da B3 às vezes não responde: até 5 tentativas."""
    for t in range(5):
        try:
            r = s.request(metodo, url, headers=H, timeout=25, **kw)
            r.raise_for_status()
            return r.json() if r.text else {}
        except requests.exceptions.RequestException:
            if t == 4:
                raise
            time.sleep(2 + 2 * t)


def codigos(s, tipo="FI-INFRA"):
    """{cnpj: código} dos fundos listados do tipo."""
    siglas, pg = [], 1
    while True:
        j = _pedir(s, "GET", BASE + "GetListFunds/" + _b64({"language": "pt-br", "typeFund": tipo, "pageNumber": pg, "pageSize": 20}))
        siglas += [f["acronym"] for f in j.get("results") or []]
        if not j.get("results") or pg >= ((j.get("page") or {}).get("totalPages") or 1):
            break
        pg += 1
    out = {}
    for sg in siglas:
        d = _pedir(s, "GET", BASE + "GetDetailFund/" + _b64({"language": "pt-br", "idFNET": "27", "idCEM": sg, "typeFund": tipo}))
        if d.get("cnpj"):
            out[re.sub(r"\D", "", d["cnpj"]).zfill(14)] = sg
    return out


def _classificar(cat, assunto):
    """Categoria e tipo no padrão do Fundos.NET, pelo assunto do documento."""
    a = assunto or ""
    if re.search(r"relat[óo]rio (gerencial|mensal)", a, re.I):
        return "Relatórios", "Relatório Gerencial"
    if re.search(r"fato relevante", a, re.I):
        return "Fato Relevante", "Fato Relevante"
    if cat == "Assembleia" or re.search(r"assembleia|edital|\bAG[OE]\b|consulta formal|carta consulta|termo de apura", a, re.I):
        return "Assembleia", a or "Assembleia"
    if cat == "Regulamento" or re.search(r"^regulamento", a, re.I):
        return "Regulamento", "Regulamento"
    if re.search(r"rendimento|distribui", a, re.I):
        return "Comunicado ao Mercado", "Distribuição de rendimentos"
    if re.search(r"demonstra", a, re.I):
        return "Informes Periódicos", "Demonstrações Financeiras"
    if cat == "OfertaPublicaDeDistribuicaoDeCotas":
        return "Oferta Pública de Distribuição de Cotas", a or "Oferta"
    if re.search(r"carta (aos cotistas|do gestor)", a, re.I):
        return "Comunicado ao Mercado", "Carta aos cotistas"
    return "Comunicado ao Mercado", a or "Comunicado ao Mercado"


def listar(s, codigo, tipo="FI-INFRA"):
    """Documentos do fundo na B3, no formato do Fundos.NET (pipeline/fundosnet.py)."""
    docs = []
    for cat in CATEGORIAS:
        pg = 1
        while True:
            j = _pedir(s, "POST", BASE + "GetListDocsFunds", data=json.dumps({
                "dateInitial": "2016-01-01", "dateFinal": f"{date.today().year}-12-31", "language": "pt-br", "idCEM": codigo,
                "category": cat, "typeFund": tipo, "pageNumber": pg, "pageSize": 100, "keyword": ""}))
            for d in j.get("results") or []:
                c, t = _classificar(cat, d.get("subject"))
                hora = re.search(r"T(\d{2})-(\d{2})", d.get("urlReport") or "")
                docs.append({"id": d["urlReport"], "url": URL_DOC + d["urlReport"], "categoriaDocumento": c, "tipoDocumento": t,
                             "especieDocumento": d.get("subject") if t != d.get("subject") else None,
                             "situacaoDocumento": "A" if d.get("status") == "Ativo" else "I", "descricaoModalidade": None,
                             "dataReferencia": d.get("referenceDateFormat"),
                             "dataEntrega": f"{d['deliveryDateFormat']} {hora.group(1)}:{hora.group(2)}" if hora else f"{d['deliveryDateFormat']} 00:00"})
            if pg >= ((j.get("page") or {}).get("totalPages") or 1):
                break
            pg += 1
    return docs


def _n(t):
    t = (t or "").strip().replace(".", "").replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return None


def _iso(d):
    return f"{d[6:10]}-{d[3:5]}-{d[:2]}" if d else None


def _data_extenso(s):
    """"31/08/2026" ou "31 de agosto de 2026" -> ISO."""
    if not s:
        return None
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", s.strip())
    if m:
        return f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
    m = re.fullmatch(r"(\d{1,2})º? de (\w+) de (\d{4})", s.strip(), re.I)
    if m and m.group(2).lower() in MESES:
        return f"{m.group(3)}-{MESES[m.group(2).lower()]:02d}-{int(m.group(1)):02d}"
    return None


DATA = r"(\d{2}/\d{2}/\d{4}|\d{1,2}º? de [a-zç]+ de \d{4})"


def rendimento(texto, codigo):
    """Comunicado de distribuição: [data-base, código, valor por cota, pagamento, None, "Rendimento"] (formato de _proventos).
    Formatos: Intrag/Bradesco ("Valor por cota: R$ 1,15"), tabela do BNY Mellon (ticker, competência, rendimento/cota),
    texto corrido (BTG, XP, Sparta: "R$ 0,85 (...) por cota", "R$0,75 / cota")."""
    t = re.sub(r"\s+", " ", texto or "")
    # comunicado de outra subclasse/código (ex.: IFRI19 no IFRI11): não é deste papel
    codigos = set(re.findall(rf"\b({codigo}\d{{2}})\b", t))
    if codigos and f"{codigo}11" not in codigos:
        return []
    num = r"(\d{1,3}(?:\.\d{3})*,(?:\s?\d)+|\d+)"   # "0,8 5": o PDF às vezes separa os dígitos
    v = (re.search(rf"Valor (?:bruto )?por cota:?\s*R\$\s*{num}", t, re.I)
         or re.search(rf"{codigo}11\s+[A-Za-zç]+/\d{{2,4}}\s+{num}\s+R\$", t)
         or re.search(rf"montante de R\$\s*{num}\s*\([^)]*\)\s*por cota", t, re.I)
         or re.search(rf"R\$\s*{num}\s*(?:\([^)]*\)\s*)?(?:por|/)\s*cota", t, re.I))
    if not v:
        return []
    valor = _n(re.sub(r"\s", "", v.group(1)))
    if valor is None or not 0 < valor < 30:   # valor por cota de um mês; acima disso é cota, montante ou total do ano
        return []
    base = (re.search(rf"Data[- ]base:?\s*{DATA}", t, re.I) or re.search(rf"Data[- ]Com:?\s*{DATA}", t, re.I)
            or re.search(rf"fechamento d[oe]s? (?:mercados? )?(?:d[oe] )?dia {DATA}", t, re.I))
    tab = re.search(rf"{codigo}11\s+[A-Za-zç]+/\d{{2,4}}\s+{num}\s+R\$\s*[\d.,]+\s+(\d{{2}}/\d{{2}}/\d{{4}})\s+(\d{{2}}/\d{{2}}/\d{{4}})", t)
    pag = (re.search(rf"Data (?:para|de) pagamento:?\s*{DATA}", t, re.I) or re.search(rf"No dia {DATA},? ser[áa] realizad", t, re.I)
           or re.search(rf"(?:por|/)\s*cota,? (?:no dia|em) {DATA}", t, re.I) or re.search(rf"(?:No dia|em) {DATA} ser[áa] realizad", t, re.I))
    data_base = _data_extenso(tab.group(2)) if tab else _data_extenso(base.group(1)) if base else None
    data_pag = _data_extenso(tab.group(3)) if tab else _data_extenso(pag.group(1)) if pag else None
    return [[data_base, f"{codigo}11", valor, data_pag, None, "Rendimento"]]


MESES = {m: i + 1 for i, m in enumerate(("janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro",
                                          "novembro", "dezembro"))}


def relatorio_gerencial(texto, assunto=""):
    """Resumo do mês do relatório gerencial: valores logo antes (ou logo depois) de cada rótulo."""
    t = texto or ""
    out = {}
    m = re.search(r"(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s*/\s*(\d{4})", f"{assunto} {t[:600]}", re.I)
    if m:
        out["competencia"] = f"{MESES[m.group(1).lower()]:02d}/{m.group(2)}"
    rotulos = {"dy12": r"Dividend Yield em 12m", "cota_patrimonial": r"Cota Patrimonial", "cota_mercado": r"Cota de Mercado",
               "carrego": r"Carrego da Carteira", "duration": r"Duration\s*\n", "spread": r"Spread de Cr[ée]dito \(", "duration_spread": r"Duration do Spread",
               "cotistas": r"Cotistas\s*\n", "pl_texto": r"Patrim[ôo]nio L[íi]quido\s*\n"}
    for k, rot in rotulos.items():
        v = re.search(rf"\n([^\n]*\d[^\n]{{0,25}})\n\s*{rot}", t)
        if v:
            out[k] = v.group(1).strip()
    for k in ("cota_patrimonial", "cota_mercado"):
        if k in out:
            out[k] = _n(re.sub(r"[^\d.,]", "", out[k]))
    if "cotistas" in out:
        out["cotistas"] = _n(re.sub(r"[^\d.]", "", out["cotistas"]).replace(".", ""))
    for k in ("dy12", "spread"):
        if k in out:
            p = re.search(r"-?[\d,]+(?=\s*%)", out[k])
            out[k] = _n(p.group(0)) / 100 if p else None
    for k in ("duration", "duration_spread"):
        if k in out:
            p = re.search(r"[\d,]+", out[k])
            out[k] = _n(p.group(0)) if p else None
    # tabela de rentabilidade: fundo, diferença e índice de referência (mês, ano, 12 meses, desde o início, PL em R$ mi)
    r = re.search(r"M[êe]s Ano 12m In[íi]cio[^\n]*\n([^\n]+)\n(?:dif[^\n]*\n)?([^\n]+)", t)
    if r:
        pcts = lambda l: [_n(x) / 100 for x in re.findall(r"(-?[\d,]+)%", l)]
        f, b = pcts(r.group(1)), pcts(r.group(2))
        out.update({"rent_mes": f[0] if f else None, "rent_ano": f[1] if len(f) > 1 else None, "rent_12m": f[2] if len(f) > 2 else None,
                    "rent_inicio": f[3] if len(f) > 3 else None, "indice": re.sub(r"\s*-?[\d,]+%.*", "", r.group(2)).strip(),
                    "indice_mes": b[0] if b else None, "indice_12m": b[2] if len(b) > 2 else None})
        pl = re.findall(r"%\s+([\d.]+)\s+([\d.]+)\s*$", r.group(1))
        if pl:
            out["pl"] = _n(pl[0][0]) * 1e6
    return out


if __name__ == "__main__":
    s = requests.Session()
    cnpj = sys.argv[1]
    cods = codigos(s)
    print(len(cods), "FI-Infras listados;", cnpj, "->", cods.get(cnpj))
    if cods.get(cnpj):
        docs = listar(s, cods[cnpj])
        print(len(docs), "documentos")
        for d in docs[:5]:
            print(d["dataEntrega"], d["categoriaDocumento"], "|", d["tipoDocumento"], "|", d["especieDocumento"])
