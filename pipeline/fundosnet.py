"""
Produtos › Monitoramento: documentos do Fundos.NET (CVM e B3) dos fundos estruturados em monitoramento
(FII, FIDC, FIP e Fiagro de config/monitoramento.csv), e da B3 dos FI-Infras listados e dos ETFs.

Todo dia:
- lista os documentos do fundo no Fundos.NET e fica só com os ATIVOS (versões substituídas e canceladas saem);
- de Regulamento e de Alteração do regulamento, só a versão mais recente;
- baixa só os documentos novos (os já baixados ficam em data/raw/fundosnet/{cnpj});
- extrai os dados: informe mensal estruturado (XML) por inteiro; dos PDFs, os trechos que interessam por tipo
  (relatório trimestral do gestor e verificação de lastro, ratings, emissões e remuneração das séries, deliberações de
  assembleia, fatos relevantes, parecer do auditor, relatórios gerenciais).

Os relatórios de agência de rating são protegidos por direitos autorais: deles só saem a agência, a data, a ação
(atribuído, elevado, rebaixado, afirmado, retirado) e as notas, sem o texto.

Saída: site/dados/monitoramento/fnet/{cnpj}.json.gz
Uso: py -m pipeline.fundosnet
"""

import base64
import gzip
import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from datetime import datetime

try:   # rede corporativa com inspeção de HTTPS: usa os certificados do Windows (no GitHub não faz diferença)
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

import requests

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE
from pipeline.fundos import FUSO_BR, _gravar_gz
from pipeline.monitoramento import ler_lista

BASE = "https://fnet.bmfbovespa.com.br/fnet/publico/"
DIR_RAW = RAW_DIR / "fundosnet"
PAG = ".pag.json.gz"   # texto do PDF por página, no lugar do PDF (ver paginas)
DIR_SAIDA = DIR_DADOS_SITE / "monitoramento" / "fnet"
SO_O_MAIS_RECENTE = ("Regulamento", "Instrumento Particular de Alteração do Regulamento",   # pedido do usuário
                     "Anexo do regulamento", "Apêndice do regulamento")

# Fundos que não entregam no Fundos.NET (muitos FIPs entregam pelo CVMWeb): os documentos vêm da lista de documentos
# eventuais da CVM, com o código do documento traduzido para a categoria e o tipo do Fundos.NET
DOCS_CVM = {
    "FATO RELEV": ("Fato Relevante", "Fato Relevante", None), "AGO": ("Assembleia", "AGO", "Ata da Assembleia"),
    "AGE": ("Assembleia", "AGE", "Ata da Assembleia"), "EDITAL AGO": ("Assembleia", "AGO", "Edital de Convocação"),
    "EDITAL AGE": ("Assembleia", "AGE", "Edital de Convocação"), "AGO PROPOST ADM": ("Assembleia", "AGO", "Proposta do Administrador"),
    "AGE PROPOST ADM": ("Assembleia", "AGE", "Proposta do Administrador"), "PROPOSTA ADMINI": ("Assembleia", "Proposta do Administrador", None),
    "REGUL FDO": ("Regulamento", "Regulamento", None), "SGF ANEXO": ("Regulamento", "Anexo do regulamento", None),
    "SGF APENDICE": ("Regulamento", "Apêndice do regulamento", None),
    "DF": ("Informes Periódicos", "Demonstrações Financeiras", None), "DF ANUAL FII": ("Informes Periódicos", "Demonstrações Financeiras", None),
    "DF ANUAL FIAGRO": ("Informes Periódicos", "Demonstrações Financeiras", None), "DEMONST CONTAB": ("Informes Periódicos", "Demonstrações Financeiras", None),
    "Demonst Trimest": ("Informes Periódicos", "Demonstrativo Trimestral", None), "PARECER AUD.": ("Informes Periódicos", "Demonstrações Financeiras", "Parecer do auditor"),
    "RELAT GERENCIAL": ("Relatórios", "Relatório Gerencial", None), "Rel. Rating": ("Relatórios", "Relatório de Agência de Rating", None),
    "AVISO MERCADO": ("Oferta Pública de Distribuição de Cotas", "Aviso ao Mercado", None),
    "AID": ("Oferta Pública de Distribuição de Cotas", "Anúncio de Início", None), "AED": ("Oferta Pública de Distribuição de Cotas", "Anúncio de Encerramento", None),
    "MIN PROSP DEF": ("Oferta Pública de Distribuição de Cotas", "Prospecto", "Definitivo"), "MIN PROSP PREL": ("Oferta Pública de Distribuição de Cotas", "Prospecto", "Preliminar"),
    "PROSPEC.DISTRIB": ("Oferta Pública de Distribuição de Cotas", "Prospecto", None),
    "ENCARG.DEBT.": ("Informes Periódicos", "Demonstração de encargos debitados", None), "INST.CUST.": ("Outros", "Documento do custodiante", None),
}


def _docs_cvm(cnpj):
    """Documentos eventuais da CVM do fundo (todos desde 2005 se ele já tem o histórico do Monitoramento), no formato do Fundos.NET."""
    lista = None
    for arq, chave in ((DIR_DADOS_SITE / "monitoramento" / "h" / f"{cnpj}.json.gz", "documentos"),
                       (DIR_DADOS_SITE / "estruturados" / "f" / f"{cnpj[:3]}.json.gz", None)):
        if arq.exists():
            d = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8"))
            lista = d.get("documentos") if chave else ((d.get("fundos") or {}).get(cnpj) or {}).get("documentos")
            if lista:
                break
    out = []
    for receb, comp, tp, link in lista or []:
        if not link or not receb:
            continue
        cat, tipo, esp = DOCS_CVM.get(tp, ("Outros", tp, None))
        out.append({"id": re.sub(r"\W", "", link.rsplit("/", 1)[-1].rsplit(".", 1)[0])[:40], "url": link, "categoriaDocumento": cat,
                    "tipoDocumento": tipo, "especieDocumento": esp, "situacaoDocumento": "A", "descricaoModalidade": None,
                    "dataReferencia": f"{comp[8:10]}/{comp[5:7]}/{comp[:4]}" if comp else None, "dataEntrega": f"{receb[8:10]}/{receb[5:7]}/{receb[:4]} 00:00"})
    return out
TIPOS_ESTRUTURADOS = {"fii", "fidc", "fip", "fiagro"}


def _sessao():
    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0 (Painel de Gestao WM)"
    s.get(BASE + "abrirGerenciadorDocumentosCVM", timeout=60)
    return s


def _listar(s, cnpj):
    docs, ini = [], 0
    while True:
        r = s.get(BASE + "pesquisarGerenciadorDocumentosDados", params={
            "d": 1, "s": ini, "l": 200, "o[0][dataEntrega]": "desc", "cnpjFundo": cnpj, "idCategoriaDocumento": 0,
            "idTipoDocumento": 0, "idEspecieDocumento": 0, "isSession": "false"},
            headers={"X-Requested-With": "XMLHttpRequest", "Referer": BASE + "abrirGerenciadorDocumentosCVM"}, timeout=90)
        r.raise_for_status()
        j = r.json()
        docs += j.get("data") or []
        if not j.get("data") or len(docs) >= j.get("recordsTotal", 0):
            return docs
        ini += 200


def _data(d):
    return datetime.strptime(d["dataEntrega"], "%d/%m/%Y %H:%M")


def _nome_tipo(d):
    return (d.get("tipoDocumento") or "").strip() or (d.get("categoriaDocumento") or "").strip()


def _selecionar(docs):
    """Só os ativos; de regulamento e alteração do regulamento (e anexo/apêndice, na CVM), só o mais recente."""
    ativos = sorted([d for d in docs if d.get("situacaoDocumento") == "A"], key=_data, reverse=True)
    vistos, out = set(), []
    for d in ativos:
        t = _nome_tipo(d)
        chave = t if t in SO_O_MAIS_RECENTE else d.get("categoriaDocumento") if d.get("categoriaDocumento") in SO_O_MAIS_RECENTE else None
        if chave:
            if chave in vistos:
                continue
            vistos.add(chave)
        out.append(d)
    return out


def _existente(pasta, did):
    """Arquivo já baixado do documento: o texto do PDF (PAG) vale como baixado, pois o PDF é apagado depois de lido."""
    if not pasta.exists():
        return None
    for ext in (PAG, ".pdf", ".xml", ".zip", ".bin"):
        if (pasta / f"{did}{ext}").exists():
            return pasta / f"{did}{ext}"
    return next((a for a in pasta.glob(f"{did}.*") if a.suffix != ".txt"), None)


def _baixar(s, cnpj, d):
    pasta = DIR_RAW / cnpj
    existente = _existente(pasta, d["id"])
    if existente:
        return existente
    r = s.get(d["url"], timeout=180) if d.get("url") else s.get(BASE + "downloadDocumento", params={"id": d["id"]}, timeout=180)
    r.raise_for_status()
    b = r.content
    inicio = b[:200].strip(b'"')
    if inicio and re.fullmatch(rb"[A-Za-z0-9+/=\s]+", inicio):   # às vezes vem em base64
        try:
            b = base64.b64decode(b.strip(b'"'))
        except ValueError:
            pass
    ext = ".pdf" if b[:4] == b"%PDF" else ".xml" if b.lstrip()[:1] == b"<" else ".zip" if b[:2] == b"PK" else ".bin"
    pasta.mkdir(parents=True, exist_ok=True)
    arq = pasta / f"{d['id']}{ext}"
    arq.write_bytes(b)
    return arq


def eh_pdf(arq):
    return arq.suffix == ".pdf" or arq.name.endswith(PAG)


def paginas(arq):
    """Texto de cada página de um PDF do Fundos.NET (pypdf, extract_text).

    Na primeira leitura o texto vai para {id}.pag.json.gz e o PDF é apagado: o painel abre o documento pelo link da
    B3/CVM, e o PDF guardado só ocupava espaço (e sincronização do OneDrive). PDF que não abre fica onde está.
    """
    cache = arq if arq.name.endswith(PAG) else arq.with_name(arq.name.split(".")[0] + PAG)
    if cache.exists():
        return json.loads(gzip.decompress(cache.read_bytes()).decode("utf-8"))
    import pypdf
    pags = [p.extract_text() or "" for p in pypdf.PdfReader(str(arq)).pages]
    cache.write_bytes(gzip.compress(json.dumps(pags, ensure_ascii=False).encode("utf-8")))
    arq.unlink(missing_ok=True)
    arq.with_suffix(".txt").unlink(missing_ok=True)
    return pags


def _texto_pdf(arq):
    try:
        t = "\n".join(paginas(arq))
    except Exception:
        t = ""
    return t


def _limpo(t):
    return re.sub(r"\s+", " ", t or "").strip()


def _sem_acento(t):
    return unicodedata.normalize("NFD", t).encode("ascii", "ignore").decode().upper()


def _trecho(texto, inicio_regex, n=700):
    m = re.search(inicio_regex, texto, flags=re.I)
    return _limpo(texto[m.start():m.start() + n]) if m else None


# ---------------- informe mensal estruturado (FIDC, XML) ----------------
def _n(t):
    t = (t or "").strip()
    if not t:
        return None
    try:
        return float(t.replace(".", "").replace(",", ".")) if "," in t else float(t)
    except ValueError:
        return None


def _xml(arq):
    """Raiz do XML sem namespace (os informes antigos usam {urn:fidc} em todas as tags)."""
    r = ET.parse(arq).getroot()
    for e in r.iter():
        if isinstance(e.tag, str) and "}" in e.tag:
            e.tag = e.tag.split("}", 1)[1]
    return r


def _mensal_fidc(arq):
    r = _xml(arq)
    g = lambda caminho: _n(r.findtext(caminho))
    dc = g(".//APLIC_ATIVO/DICRED/VL_DICRED") or 0
    venc = g(".//APLIC_ATIVO/DICRED/VL_DICRED_EXISTE_VENC_INAD") or 0
    setores = {}
    for e in r.iter():
        if e.tag.startswith("VL_") and e.text and re.match(r"VL_(COMERC|SERV|AGRONEG|INDUST|IMOBIL|FINANC_\w+|FACTOR\w*|SETOR_PUBL\w*|JUDIC\w*|MARCA\w*|CARTAO\w*|VAREJO|ARREND\w*)$", e.tag):
            v = _n(e.text)
            if v:
                setores[e.tag[3:]] = setores.get(e.tag[3:], 0) + v
    bloco = r.find(".//COMPMT_DICRED_SEM_AQUIS")
    prazos = {e.tag.replace("VL_PRAZO_VENC_", ""): _n(e.text) for e in (list(bloco) if bloco is not None else []) if e.tag.startswith("VL_PRAZO_VENC_")}
    series = {}
    for tipo, rotulo in (("SENIOR", "Sênior"), ("SUBORD", "Subordinada/mezanino")):
        for e in r.iter(f"DESC_SERIE_CLASSE_{tipo}"):
            q, v = _n(e.findtext("QT_COTAS")), _n(e.findtext("VL_COTAS"))
            if q and v:
                series.setdefault(rotulo, []).append([e.findtext("SERIE"), q, v, q * v])
    rent = {}
    for tipo, rotulo in (("SENIOR", "Sênior"), ("SUBORDINADA", "Subordinada/mezanino"), ("SUBORD", "Subordinada/mezanino")):
        for e in r.iter(f"RENT_CLASSE_{tipo}"):
            p = _n(e.findtext("PR_APURADA"))
            if p:
                rent.setdefault(rotulo, {})[e.findtext("SERIE")] = p
    sen = sum(x[3] for x in series.get("Sênior", []))
    sub = sum(x[3] for x in series.get("Subordinada/mezanino", []))
    cedentes = [[e.findtext("NR_PF_PJ_CEDENT"), _n(e.findtext("PR_CEDENT"))] for e in r.iter("CEDENT")]
    cotistas, cotistas_tipo = {}, {}
    for desc in r.iter("NUM_COTISTAS_DESC"):
        for cls in desc:
            nome = cls.tag.replace("CLS_", "").title()
            cotistas[nome] = sum((_n(x.text) or 0) for x in cls)
            cotistas_tipo[nome] = {x.tag: _n(x.text) for x in cls if _n(x.text)}

    folhas = lambda caminho: {e.tag: _n(e.text) for e in (list(r.find(caminho)) if r.find(caminho) is not None else []) if not list(e)}
    # situação dos direitos creditórios: com e sem aquisição substancial dos riscos e benefícios
    com, sem = folhas(".//APLIC_ATIVO/CRED_EXISTE"), folhas(".//APLIC_ATIVO/DICRED")
    # vencimento (a vencer) e atraso (inadimplentes) por faixa, nos dois grupos
    faixas = {}
    for grupo, cam in (("com", ".//COMPMT_DICRED_AQUIS"), ("sem", ".//COMPMT_DICRED_SEM_AQUIS")):
        f = folhas(cam)
        faixas[grupo] = {"a_vencer": {k.replace("VL_PRAZO_VENC_", ""): v for k, v in f.items() if k.startswith("VL_PRAZO_VENC_")},
                         "atraso": {k.replace("VL_INAD_VENC_", ""): v for k, v in f.items() if k.startswith("VL_INAD_VENC_")},
                         "total_a_vencer": f.get("VL_SOM_PRAZO_VENC"), "total_atraso": f.get("VL_SOM_INAD_VENC")}
    atraso = {}
    for grupo in faixas.values():
        for k, v in grupo["atraso"].items():
            atraso[k] = (atraso.get(k) or 0) + (v or 0)
    # negociação no mês: compras, vendas/recompras/substituições e taxas de desconto
    negoc = r.find(".//NEGOC_DICRED_MES")
    aquis = {"qt": _n(r.findtext(".//NEGOC_DICRED_MES/AQUISICOES/QT_DICRED_AQUIS")), "vl": _n(r.findtext(".//NEGOC_DICRED_MES/AQUISICOES/VL_DICRED_AQUIS"))}
    alien = {}
    for e in (negoc.iter() if negoc is not None else []):
        if e.tag.startswith("DICRED_MES_ALIEN"):
            tipo = {"DICRED_MES_ALIEN": "total", "DICRED_MES_ALIEN_CEDENT": "cedente", "DICRED_MES_ALIEN_PREST": "prestadores",
                    "DICRED_MES_ALIEN_TERCR": "terceiros", "DICRED_MES_ALIEN_SUBST": "substituição", "DICRED_MES_ALIEN_RECOMP": "recompra"}.get(e.tag, e.tag)
            alien[tipo] = {"qt": _n(e.findtext("QT_DICRED_ALIEN")), "vl": _n(e.findtext("VL_DICRED_ALIEN")), "vl_contabil": _n(e.findtext("VL_DICRED_ALIEN_CONTAB"))}
    taxas = {}
    for e in r.iter():   # o bloco das taxas fica ao lado de NEGOC_DICRED_MES, não dentro
        if e.tag.startswith("TAXA_NEGOC") and e.find("TX_MEDIO") is not None:
            taxas[e.tag.replace("TAXA_NEGOC_DICRED_MES_", "")] = {k: _n(e.findtext(k)) for k in ("TX_MIN", "TX_MEDIO", "TX_MAXIMO")}
    # cotas: captação, resgate, resgate solicitado e amortização por série; desempenho esperado x realizado
    movimento = {}
    for bloco_ in ("CAPT_MES", "RESG_MES", "RESG_SOLIC", "AMORT"):
        for p in r.iter(bloco_):
            for e in p:
                v = _n(e.findtext("VL_TOTAL")) or _n(e.findtext("VL_PAGO"))
                if e.tag in ("CLASSE_SENIOR", "CLASSE_SUBORD") and v:
                    rot = " · ".join(x for x in (e.findtext("TIPO"), e.findtext("SERIE")) if x)
                    movimento.setdefault(bloco_, []).append(["Sênior" if e.tag == "CLASSE_SENIOR" else "Subordinada/mezanino", rot, v,
                                                             _n(e.findtext("QT_COTAS")), _n(e.findtext("VL_COTA"))])
    desemp = []
    for bloco_ in r.iter("DESEMP"):
        for e in bloco_:
            esp, real = _n(e.findtext("DESEMP_ESP")), _n(e.findtext("DESEMP_REAL"))
            if esp or real:
                desemp.append(["Sênior" if e.tag == "CLASSE_SENIOR" else "Subordinada/mezanino",
                               " · ".join(x for x in (e.findtext("TIPO"), e.findtext("SERIE")) if x), esp, real])
    soma = lambda chave: sum(x[2] for x in movimento.get(chave, []))
    scr = {}
    for cam, nome in ((".//RES_INF_PRST_SCR/VLR_TOTAL_DIR_CRD_DEVD", "devedor"), (".//RES_INF_PRST_SCR/VLR_TOTAL_DIR_CRD_OP", "operacao")):
        scr[nome] = {k.replace("VL_", ""): v for k, v in folhas(cam).items() if v}
    scr_total = sum(scr.get("devedor", {}).values())
    return {"competencia": r.findtext(".//CAB_INFORM/DT_COMPT"), "pl": g(".//PATRLIQ/VL_PATRIM_LIQ"), "pl_medio": g(".//PATRLIQ/VL_PATRIM_LIQ_MEDIO"),
            "carteira": g(".//APLIC_ATIVO/VL_CARTEIRA"), "direitos_creditorios": dc or None, "inadimplencia": venc / dc if dc else None,
            "subordinacao": sub / (sen + sub) if sen + sub else None, "setores": setores, "prazos": prazos, "cedentes": cedentes,
            "series": series, "rentabilidade_mes": rent, "cotistas": cotistas, "cotistas_tipo": cotistas_tipo,
            # ativo e passivo
            "ativo": {"disponibilidades": g(".//APLIC_ATIVO/VL_DISPONIB"), "carteira": g(".//APLIC_ATIVO/VL_CARTEIRA"),
                      "direitos_creditorios_com_risco": com.get("VL_SOM_DICRED_AQUIS"), "direitos_creditorios_sem_risco": sem.get("VL_DICRED"),
                      "valores_mobiliarios": g(".//APLIC_ATIVO/VALORES_MOB/VL_SOM_VALORES_MOB"), "cotas_fif": g(".//APLIC_ATIVO/VALORES_MOB/VL_CLS_COTA_FIF"),
                      "titulos_publicos": g(".//APLIC_ATIVO/VL_TITPUB_FED"), "cdb": g(".//APLIC_ATIVO/VL_CDB"), "compromissadas": g(".//APLIC_ATIVO/VL_APLIC_OPER_COMPSS"),
                      "outros_ativos": g(".//APLIC_ATIVO/OUTROS_ATIVOS/VL_SOM_OUTROS_ATIVOS"), "total": g(".//APLIC_ATIVO/VL_SOM_APLIC_ATIVO")},
            "passivo": g(".//PASSIV/VL_SOM_PASSIV"),
            "situacao": {"com": com, "sem": sem}, "faixas": faixas, "atraso_total": atraso,
            "a_vencer": sum(v or 0 for v in (faixas["com"]["total_a_vencer"], faixas["sem"]["total_a_vencer"])) or None,
            "vencidos": sum(v or 0 for v in (com.get("VL_CRED_EXISTE_VENC_INAD"), sem.get("VL_DICRED_EXISTE_VENC_INAD"), com.get("VL_CRED_EXISTE_INAD"))) or None,
            "provisao": sum(v or 0 for v in (com.get("VL_CRED_PROVIS_REDUC_RECUP"), sem.get("VL_DICRED_PROVIS_REDUC_RECUP"))) or None,
            "aquisicoes": aquis, "alienacoes": alien, "taxas": taxas,
            "movimento": movimento, "captacao": soma("CAPT_MES"), "resgates": soma("RESG_MES"), "amortizacoes": soma("AMORT"),
            "desempenho": desemp, "scr": scr, "scr_a": (scr.get("devedor", {}).get("AA", 0) + scr.get("devedor", {}).get("A", 0)) / scr_total if scr_total else None,
            "liquidez": folhas(".//LIQUIDEZ"), "garantias": folhas(".//GARANTIA")}


ATIVOS_FII = ("ImoveisRendaAcabados", "ImoveisRendaConstrucao", "ImoveisVendaAcabados", "ImoveisVendaConstrucao", "Terrenos", "OutrosDireitosReais",
              "AcoesSociedadesAtivFII", "CotasSociedadesAtivFII", "FII", "CRI", "LCI", "LIG", "CEPAC", "FundosRendaFixa", "TitulosPublicos", "TitulosPrivados",
              "Acoes", "Debentures", "FIA", "FIP", "FDIC", "OutrasCotasFI", "NotasPromissorias", "NotasComerciais", "Disponibilidades")
COTISTAS_FII = ("PessoaFisica", "PJNaoFinanceira", "BancoComercial", "CorretoraDistribuidora", "OutrasPJFinanceiras", "InvestidoresNaoResidentes",
                "EntidadeAbertaPrevCompl", "EntidadeFechadaPrevCompl", "RegimeProprioPrevServPub", "SociedadeSeguradora", "SociedadeCapitalizacao",
                "FundosInvImobiliario", "OutrosFundosInv", "DistribuidoresFundo", "OutrosTipos")


def _mensal_fii(arq):
    """Informe mensal estruturado de FII (DadosEconomicoFinanceiros)."""
    r = _xml(arq)
    v = {e.tag: (e.text or "").strip() for e in r.iter() if not list(e) and (e.text or "").strip()}
    if "PatrimonioLiquido" not in v:
        return None
    comp = v.get("Competencia", "")
    cot = {k: _n(v[k]) for k in COTISTAS_FII if _n(v.get(k))}
    return {"competencia": f"{comp[5:7]}/{comp[:4]}" if re.match(r"\d{4}-\d{2}", comp) else None,
            "pl": _n(v.get("PatrimonioLiquido")), "ativo": _n(v.get("Ativo")), "vp": _n(v.get("ValorPatrCotas")), "cotas": _n(v.get("NumCotasEmitidas")),
            "rent": _n(v.get("RentPatrimonialMes")), "dy": _n(v.get("DividendYieldMes")), "taxa_adm": _n(v.get("DespesasTxAdministracao")),
            "cotistas": sum(cot.values()) if cot else None, "cotistas_tipo": cot,
            "composicao": sorted([[k, _n(v[k])] for k in ATIVOS_FII if _n(v.get(k))], key=lambda x: -x[1]),
            "passivo": {k: _n(v[k]) for k in PASSIVO_FII if _n(v.get(k))}, "total_passivo": _n(v.get("TotalPassivo")),
            "receber": {k: _n(v[k]) for k in ("Alugueis", "VendaImoveis", "OutrosValores", "ValoresReceber") if _n(v.get(k))},
            "amortizacao": _n(v.get("AmortizAcoesCotas")), "taxa_custodia": _n(v.get("DespesasAgCustodiante")),
            "imoveis_vl": sum(_n(v.get(k)) or 0 for k in ("ImoveisRendaAcabados", "ImoveisRendaConstrucao", "ImoveisVendaAcabados", "ImoveisVendaConstrucao", "Terrenos", "OutrosDireitosReais")) or None,
            "participacoes_vl": sum(_n(v.get(k)) or 0 for k in ("AcoesSociedadesAtivFII", "CotasSociedadesAtivFII")) or None,
            "fiis_vl": _n(v.get("FII")), "credito_vl": sum(_n(v.get(k)) or 0 for k in ("CRI", "CRI_CRA", "LCI", "LCI_LCA", "LIG", "Debentures", "NotasPromissorias", "NotasComerciais")) or None,
            "caixa_vl": sum(_n(v.get(k)) or 0 for k in ("Disponibilidades", "FundosRendaFixa", "TitulosPublicos", "TitulosPrivados")) or None,
            "segmento": v.get("SegmentoAtuacao"), "classificacao": v.get("Classificacao") or v.get("Mandato"), "gestao": v.get("TipoGestao")}


PASSIVO_FII = ("RendimentosDistribuir", "TxAdministracaoPagar", "TxPerformancePagar", "ObrigacoesAquisicaoImov", "AdiantamentoVendaImov",
               "AdiantamentoAlugueis", "ObrigacoesSecRecebiveis", "InstrumentosFinancDerivativos", "ProvisoesContigencias", "OutrosValoresPagar")


def _trimestral_fii(arq):
    """Informe trimestral estruturado de FII: imóveis (área, vacância, inadimplência, % das receitas, inquilinos por setor),
    ativos financeiros (FIIs, SPEs e outros), liquidez e distribuição do resultado."""
    r = _xml(arq)
    imoveis = []
    reais = r.find(".//InfoTipoAtivo/DireitosReaisImoveis")
    for grupo in (reais.iter() if reais is not None else []):
        for im in [x for x in grupo if x.tag == "Imovel"]:
            inq = [[i.findtext("SetorAtuacao"), _n(i.findtext("PercentReceitaImovel")), _n(i.findtext("PercentReceitasFII"))] for i in im.iter("Inquilino")]
            imoveis.append({"tipo": re.sub(r"^Lst", "", grupo.tag), "nome": im.findtext("Nome"), "endereco": im.findtext("Endereco"), "area": _n(im.findtext("Area")),
                            "unidades": _n(im.findtext("NumUnidades")), "vacancia": _n(im.findtext("PercentVacancia")), "inadimplencia": _n(im.findtext("PercentInadimplencia")),
                            "receitas_fii": _n(im.findtext("PercentReceitasFII")), "inquilinos": inq})
    area = sum(i["area"] or 0 for i in imoveis)
    pond = lambda campo, peso: (sum((i[campo] or 0) * (i[peso] or 0) for i in imoveis) / sum(i[peso] or 0 for i in imoveis)) if sum(i[peso] or 0 for i in imoveis) else None
    setores = {}
    for i in imoveis:
        for s, _, p in i["inquilinos"]:
            if s and p:
                setores[s] = setores.get(s, 0) + p
    financeiros = []
    fin = r.find(".//InfoTipoAtivo/AtivosFinanceiros")
    for e in (fin.iter() if fin is not None else []):
        nome = e.findtext("Fundo") or e.findtext("Sociedade") or e.findtext("Emissor") or e.findtext("Nome")
        if nome and e.findtext("Valor") is not None and e.find("Valor") in list(e):
            financeiros.append([e.tag, nome, e.findtext("CNPJ"), _n(e.findtext("Quantidade")), _n(e.findtext("Valor"))])
    bloco_liq = r.find(".//InfoTipoAtivo/AtivosNecessidadeLiquidez")
    liq = {e.tag: _n(e.text) for e in (list(bloco_liq) if bloco_liq is not None else []) if _n(e.text)}
    dist = r.find(".//DistrResultadoAcumulado")
    resultado = {e.tag: _n(e.text) for e in (dist.iter() if dist is not None else []) if not list(e) and _n(e.text) is not None}
    fim = r.findtext(".//DataEncerTrimestre") or ""
    return {"competencia": f"{fim[5:7]}/{fim[:4]}" if re.match(r"\d{4}-\d{2}", fim) else r.findtext(".//Competencia"),
            "imoveis": sorted(imoveis, key=lambda i: -(i["receitas_fii"] or 0)), "n_imoveis": len(imoveis), "area": area or None,
            "vacancia": pond("vacancia", "area"), "inadimplencia": pond("inadimplencia", "receitas_fii"),
            "setores_inquilinos": sorted(setores.items(), key=lambda x: -x[1]), "financeiros": sorted(financeiros, key=lambda x: -(x[4] or 0)),
            "liquidez": liq, "resultado": resultado}


def _proventos(arq):
    """Aviso aos cotistas estruturado (FII): [data-base, código, valor por cota, pagamento, isento de IR, tipo]."""
    try:
        r = _xml(arq)
    except ET.ParseError:
        return []
    out = []
    for p in r.iter("Provento"):
        cod = (p.findtext("CodNegociacao") or p.findtext("CodISIN") or "").strip()
        for tipo in ("Rendimento", "Amortizacao"):
            for e in p.iter(tipo):
                v = _n(e.findtext("ValorProvento"))
                if v:
                    out.append([e.findtext("DataBase"), cod, v, e.findtext("DataPagamento"), e.findtext("RendimentoIsentoIR"), tipo])
    return out


def _mensal_generico(arq):
    """Informe mensal de outro tipo (FII etc.): campos de patrimônio, rentabilidade, dividendos e cotistas."""
    try:
        r = _xml(arq)
    except ET.ParseError:
        return None
    out = {}
    for e in r.iter():
        if not list(e) and e.text and re.search(r"PATRIM|RENTAB|DIVIDEND|COTIST|VALOR_ATIVO|VACANC|INADIMP|COMPETENCIA|DATA_REF", e.tag, re.I):
            v = _n(e.text)
            out.setdefault(e.tag, v if v is not None else e.text.strip())
    return out or None


# ---------------- PDFs: trechos por tipo ----------------
RATING = r"\b(?:br|BR|AA|A{1,3}|B{1,3}|C{1,3})[A-Z]{0,3}[+-]?\s?\((?:sf|bra|fe)\)|\b[A-D]{1,3}[+-]?\.br\b|\bbr[A-D]{1,3}[+-]?\b"


def _resumo_pdf(d, texto):
    t, tl = _nome_tipo(d), _limpo(texto)
    tu = _sem_acento(tl)
    if not tl:
        return {"aviso": "PDF sem texto legível"}
    if "Rating" in t:
        acao = next((a for a, p in (("retirado", "RETIRA"), ("rebaixado", "REBAIX"), ("elevado", "ELEVA"), ("afirmado", "AFIRMA"),
                                    ("atribuído", "ATRIBU")) if p in tu[:1500]), None)
        agencia = next((a for a, p in (("S&P", "S&P"), ("Fitch", "FITCH"), ("Moody's", "MOODY"), ("Austin Rating", "AUSTIN"), ("Liberum", "LIBERUM"))
                        if p in tu[:3000]), None)
        notas = sorted(set(m.group(0).strip() for m in re.finditer(RATING, tl[:4000])))[:8]
        return {"agencia": agencia, "acao": acao, "notas": notas}
    if t in ("Informe Trimestral",) or "TRIMESTRAL" in tu[:200]:
        # perguntas do relatório do gestor (art. 27 da RCVM 175): "I - Houve ...? [instruções] resposta"
        respostas = []
        inicio = r"(?:Houve|Há|Descreva)"
        romano = r"\b(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\s*[-–]\s*"
        instrucao = re.compile(r"^(Se sim|Inclua|Descrever|Detalhar|descrever|informar|Informar|Descri[çc][ãa]o da altera|caso )")
        for m in re.finditer(rf"{romano}({inicio}[^?]*\?)(.*?)(?={romano}{inicio}|Atenciosamente|$)", tl):
            frases = [f.strip() for f in re.split(r"(?<=[.:?])\s+", m.group(2)) if f.strip()]
            resposta = " ".join(f for f in frases if not instrucao.match(f)).strip(" :")
            respostas.append([m.group(1)[:240], resposta[:600]])
        lastro = {}
        for rotulo, padrao in (("adimplentes", r"Créditos adimplentes na data\s+de verificação \(Estoque\)\s+(\d+)\s+R\$\s*([\d.,]+)\s+R\$\s*([\d.,]+)\s+([\d.,]+)%"),
                               ("vencidos", r"Créditos vencidos na data\s+de verificação \(Estoque\)\s+(\d+)\s+R\$\s*([\d.,]+)\s+R\$\s*([\d.,]+)\s+([\d.,]+)%"),
                               ("sem_lastro", r"sem evidência de\s+Lastro\(s\)\s+(\d+)\s+R\$\s*([\d.,]+)")):
            m = re.search(padrao, tl, flags=re.I)
            if m:
                lastro[rotulo] = list(m.groups())
        return {"respostas_gestor": respostas, "lastro": lastro}
    if "Emiss" in t or "Anúncio" in t or "Lâmina de Oferta" in t or "Prospecto" in t or "Aviso" in t:
        remun = sorted(set(_limpo(m.group(0)) for m in re.finditer(r"(?:CDI|DI)\s*\+\s*[\d,]+\s*%\s*(?:a\.?\s?a\.?|ao ano)?|[\d,]+\s*%\s*do\s*(?:CDI|DI)|IPCA\s*\+\s*[\d,]+\s*%", tl)))[:6]
        series = sorted(set(_limpo(m.group(0)) for m in re.finditer(r"\d{1,3}ª\s*\([^)]{3,30}\)\s*[Ss]érie\s+(?:de\s+cotas\s+)?(?:da\s+subclasse\s+)?(?:S[êe]nior|Mezanino|Subordinada)\w*|\d{1,3}ª\s*[Ss]érie\s+(?:de\s+cotas\s+)?(?:S[êe]nior|Mezanino|Subordinada)\w*", tl)))[:6]
        valor = re.search(r"(?:montante|valor total)[^R]{0,60}R\$\s*([\d.,]+)", tl, flags=re.I)
        return {"remuneracao": remun, "series": series, "montante": valor.group(1) if valor else None}
    if "Fato Relevante" in t or "FATO RELEVANTE" in tu[:600]:
        # o texto útil vem depois da apresentação padrão do administrador ("... o quanto segue:")
        for p in (r"o quanto segue\s*:?", r"comunicar aos cotistas[^:.]*[:.]", r"vem,? por meio deste[^:.]*[:.]"):
            m = re.search(p, tl, flags=re.I)
            if m:
                return {"trecho": _limpo(tl[m.end():m.end() + 650])}
        return {"trecho": _trecho(tl, r"FATO RELEVANTE", 650)}
    if d.get("categoriaDocumento") == "Assembleia" or re.search(r"\bATA\b", tu[:300]):   # "ATA" sozinho (não "DATA")
        return {"trecho": _trecho(tl, r"DELIBERA[ÇC][ÕO]ES|deliberaram|aprovad", 800)}
    if "Demonstra" in t:
        ressalva = "com ressalva" if "COM RESSALVA" in tu or "OPINIAO COM RESSALVA" in tu else "adversa" if "OPINIAO ADVERSA" in tu else \
            "abstenção" if "ABSTENCAO DE OPINIAO" in tu else "sem ressalva"
        auditor = next((a for a, p in (("BDO", "BDO"), ("KPMG", "KPMG"), ("PwC", "PRICEWATERHOUSE"), ("Deloitte", "DELOITTE"), ("EY", "ERNST"), ("Grant Thornton", "GRANT THORNTON"))
                        if p in tu[:6000]), None)
        return {"parecer": ressalva, "auditor": auditor}
    if "Relatório Gerencial" in t or "Relatórios" == d.get("categoriaDocumento"):
        return {"trecho": tl[:900]}
    if "Regulamento" in t or "Regulamento" in (d.get("categoriaDocumento") or ""):
        taxa = re.search(r"Taxa de Administra[çc][ãa]o[^.%]{0,200}?([\d,]+\s*%)", tl, flags=re.I)
        return {"taxa_administracao": taxa.group(1) if taxa else None}
    return {}


# ---------------- montagem ----------------
def _tipos():
    out = {}
    arq = DIR_DADOS_SITE / "estruturados" / "indice.json.gz"
    if arq.exists():
        d = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8"))
        col = d["meta"]["colunas"]
        out = {f[col.index("cnpj")]: f[col.index("tipo")] for f in d["fundos"]}
    return out


def gerar():
    tipos = _tipos()
    monitorados = [x["cnpj"] for x in ler_lista()]
    fundos = [c for c in monitorados if tipos.get(c) in TIPOS_ESTRUTURADOS]
    # FI-Infras listados (ex.: JURO11, KDIF11) entregam os documentos na B3, não no Fundos.NET
    s_b3, cods_b3, tipos_b3 = None, {}, {}
    resto = [c for c in monitorados if c not in fundos]
    if resto:
        from pipeline import b3fundos
        s_b3 = requests.Session()
        s_b3.headers.update(b3fundos.H)
        try:
            cods_b3 = {c: v for c, v in b3fundos.codigos(s_b3).items() if c in resto}
        except Exception as e:
            print(f"  B3 (FI-Infras listados) indisponível: {e!r}"[:300], flush=True)
        for c in cods_b3:
            tipos[c] = "fi-infra"
        # ETFs (renda variável e renda fixa): também entregam os documentos na B3 (base de pipeline/etfs.py)
        from pipeline.etfs import codigos_monitorados
        for c, (sigla, tipo_b3) in codigos_monitorados(set(resto) - set(cods_b3)).items():
            cods_b3[c], tipos_b3[c], tipos[c] = sigla, tipo_b3, "etf"
        fundos += list(cods_b3)
    DIR_SAIDA.mkdir(parents=True, exist_ok=True)
    for arq in DIR_SAIDA.glob("*.json.gz"):
        if arq.name[:14] not in fundos:
            arq.unlink()
    if not fundos:
        return {"n": 0}
    s = _sessao()
    avisos = {}
    for cnpj in fundos:
        try:
            if tipos[cnpj] == "etf":
                # ETFs: o Fundos.NET tem tudo (inclusive os de renda fixa, que não estão na B3); sem os informes diários e
                # balancetes (milhares por ETF), que não são novidade para o monitoramento
                todos, fonte = [d for d in _listar(s, cnpj) if _nome_tipo(d) not in ("Informe Diário", "Balancete")], "Fundos.NET"
                if not todos:
                    todos, fonte = b3fundos.listar(s_b3, cods_b3[cnpj], tipos_b3[cnpj]), "B3"
            elif cnpj in cods_b3:
                todos, fonte = b3fundos.listar(s_b3, cods_b3[cnpj], tipos_b3.get(cnpj, "FI-INFRA")), "B3"
            else:
                todos, fonte = _listar(s, cnpj), "Fundos.NET"
            if not todos:   # fundo que entrega pelo CVMWeb (ex.: muitos FIPs)
                todos, fonte = _docs_cvm(cnpj), "CVM"
            docs = _selecionar(todos)
            saida, mensal, proventos, trimestral = [], [], [], []
            for d in docs:
                item = {"id": d["id"], "categoria": d.get("categoriaDocumento"), "tipo": _nome_tipo(d), "especie": (d.get("especieDocumento") or "").strip() or None,
                        "referencia": d.get("dataReferencia"), "entrega": d.get("dataEntrega"), "modalidade": d.get("descricaoModalidade"),
                        "link": d.get("url") or f"{BASE}exibirDocumento?id={d['id']}&cvm=true"}
                # B3: só os PDFs dos últimos dois anos são baixados e resumidos; os mais antigos ficam só na lista, com o link
                if fonte == "B3" and _data(d).year < datetime.now().year - 1:
                    saida.append(item)
                    continue
                try:
                    arq = _baixar(s_b3 if fonte == "B3" else s, cnpj, d)
                    if arq.suffix == ".xml" and "Mensal" in item["tipo"]:
                        m = _mensal_fidc(arq) if tipos[cnpj] == "fidc" else (_mensal_fii(arq) or _mensal_generico(arq)) if tipos[cnpj] in ("fii", "fiagro") else _mensal_generico(arq)
                        if m:   # informes antigos não trazem a competência no cabeçalho: vale a data de referência do documento
                            ref = d.get("dataReferencia") or ""
                            if not m.get("competencia") and re.fullmatch(r"(\d{2}/)?\d{2}/\d{4}", ref):
                                m["competencia"] = ref[-7:]
                            mensal.append({**m, "id": d["id"]})
                    elif arq.suffix == ".xml" and "Trimestral" in item["tipo"] and tipos[cnpj] in ("fii", "fiagro"):
                        try:
                            trimestral.append({**_trimestral_fii(arq), "id": d["id"]})
                        except ET.ParseError:
                            pass
                    elif arq.suffix == ".xml" and "Rendimentos" in item["tipo"]:
                        item["proventos"] = _proventos(arq)
                        proventos += item["proventos"]
                    elif eh_pdf(arq) and fonte == "B3" and "rendimentos" in item["tipo"].lower():
                        item["proventos"] = b3fundos.rendimento(_texto_pdf(arq), cods_b3[cnpj])
                        proventos += [p for p in item["proventos"] if p[2] is not None]
                    elif eh_pdf(arq):
                        item["resumo"] = _resumo_pdf(d, _texto_pdf(arq))
                except Exception as e:   # um documento com problema não derruba os outros
                    item["erro"] = repr(e)[:200]
                saida.append(item)
            comp = lambda m: datetime.strptime(m["competencia"], "%m/%Y") if m.get("competencia") and re.fullmatch(r"\d{2}/\d{4}", m["competencia"]) else datetime.min
            mensal.sort(key=comp)
            if tipos[cnpj] == "fidc":
                taxa = lambda m: ((m.get("taxas") or {}).get("SEM_AQUIS_DESC_COMPRA") or (m.get("taxas") or {}).get("AQUIS_DESC_COMPRA") or {}).get("TX_MEDIO")
                serie = {"meses": [m.get("competencia") for m in mensal],
                         **{k: [m.get(k) for m in mensal] for k in ("pl", "pl_medio", "direitos_creditorios", "a_vencer", "vencidos", "provisao", "inadimplencia",
                                                                    "subordinacao", "captacao", "resgates", "amortizacoes", "scr_a")},
                         "maior_cedente": [max((c[1] or 0) for c in m.get("cedentes") or [[None, None]]) if m.get("cedentes") else None for m in mensal],
                         "atraso": {f: [(m.get("atraso_total") or {}).get(f) for m in mensal] for f in ("30", "31_60", "61_90", "91_120", "121_150", "151_180",
                                                                                                         "181_360", "361_720", "721_1080", "1080")},
                         "compras_vl": [(m.get("aquisicoes") or {}).get("vl") for m in mensal], "compras_qt": [(m.get("aquisicoes") or {}).get("qt") for m in mensal],
                         # taxa de desconto média: valores acima de 100% são erro de preenchimento do administrador
                         "taxa_media": [t if t is not None and 0 <= t <= 100 else None for t in map(taxa, mensal)],
                         "recompras_vl": [((m.get("alienacoes") or {}).get("recompra") or {}).get("vl") for m in mensal],
                         "substituicoes_vl": [((m.get("alienacoes") or {}).get("substituição") or {}).get("vl") for m in mensal],
                         "vendas_vl": [sum((v or {}).get("vl") or 0 for k, v in (m.get("alienacoes") or {}).items() if k not in ("recompra", "substituição", "total")) or None
                                       for m in mensal],
                         "cotistas": [sum((m.get("cotistas") or {}).values()) or None for m in mensal]}
            else:
                serie = {"meses": [m.get("competencia") for m in mensal],
                         **{k: [m.get(k) for m in mensal] for k in ("pl", "ativo", "vp", "rent", "dy", "cotistas", "amortizacao", "taxa_adm", "total_passivo",
                                                                    "imoveis_vl", "participacoes_vl", "fiis_vl", "credito_vl", "caixa_vl")},
                         "rendimentos_distribuir": [(m.get("passivo") or {}).get("RendimentosDistribuir") for m in mensal]}
            _gravar_gz(DIR_SAIDA / f"{cnpj}.json.gz", {
                "gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "tipo": tipos[cnpj], "fonte": fonte,
                "total_documentos": len(todos), "ativos": sum(1 for d in todos if d.get("situacaoDocumento") == "A"),
                "documentos": saida, "mensal_atual": mensal[-1] if mensal else None, "serie_mensal": serie if mensal else None,
                "proventos": sorted({tuple(p) for p in proventos}, key=lambda p: (p[0] or "", p[1] or "")),
                "trimestral_atual": max(trimestral, key=lambda t: comp(t)) if trimestral else None,
                "serie_trimestral": {"trimestres": [t["competencia"] for t in sorted(trimestral, key=comp)],
                                     **{k: [t.get(k) for t in sorted(trimestral, key=comp)] for k in ("vacancia", "inadimplencia", "area", "n_imoveis")}} if trimestral else None})
            print(f"  {cnpj} ({fonte}): {len(saida)} documentos, {len(mensal)} informes mensais", flush=True)
        except Exception as e:
            avisos[cnpj] = repr(e)[:300]
    if avisos:
        raise RuntimeError(f"Fundos.NET com falhas: {avisos}")
    return {"n": len(fundos)}


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
