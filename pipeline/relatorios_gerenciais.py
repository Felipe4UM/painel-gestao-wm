"""
Produtos › Monitoramento › Acompanhamento: prepara os relatórios do gestor para o resumo feito pelo chat
(skill .claude/skills/iago), gastando o mínimo de tokens na leitura.

Para cada fundo:
- lista no Fundos.NET os relatórios do gestor (FII: Relatório Gerencial; FIDC: Informe Trimestral / relatório do gestor),
  só os ativos, um por mês de referência (a versão entregue por último);
- baixa os PDFs (mesma pasta do pipeline: data/raw/fundosnet/{cnpj});
- extrai o texto por página e LIMPA o que se repete de um relatório para outro (cabeçalho, rodapé, disclaimer,
  glossário, equipe, "sobre o fundo"): uma linha que aparece em pelo menos metade dos relatórios do fundo sai,
  e uma página que ficou quase vazia depois disso também;
- grava o texto limpo em data/relatorios/{cnpj}/{AAAA-MM}.txt com marcas [p. N] (para citar a página) e
  um _indice.json com o tamanho antes e depois (estimativa de tokens = caracteres / 4).

Uso:
  py -m pipeline.relatorios_gerenciais 11728688000147 --meses 12      # prepara e mostra o que é novo
  py -m pipeline.relatorios_gerenciais 11728688000147 --dados         # dados do painel por trimestre (CVM)
"""

import argparse
import gzip
import json
import re
import sys

import requests
from collections import Counter
from datetime import datetime

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE
from pipeline import fundosnet as fn

DIR_TXT = RAW_DIR.parent / "relatorios"
DIR_RESUMOS = DIR_DADOS_SITE.parent / "acompanhamento"   # versionado: escrito pelo chat, não pelo pipeline do GitHub
# Tipos do Fundos.NET aceitos como "relatório do gestor", na ordem de preferência
TIPOS_RELATORIO = ("Relatório Gerencial", "Relatório do Gestor", "Informe Trimestral", "Relatório Trimestral")


def _mes(d):
    ref = d.get("dataReferencia") or d.get("dataEntrega", "")[:10]
    p = ref.split("/")
    if len(p) == 3:   # dd/mm/aaaa
        return f"{p[2][:4]}-{p[1]}"
    return f"{p[1][:4]}-{p[0].zfill(2)}" if len(p) == 2 else None   # mm/aaaa (informe trimestral)


MESES_NOME = {"jan": "01", "fev": "02", "mar": "03", "abr": "04", "mai": "05", "jun": "06", "jul": "07", "ago": "08", "set": "09", "out": "10",
              "nov": "11", "dez": "12"}


def _lista_b3_ao_vivo(cnpj):
    """Lista de documentos da B3 (pipeline/b3fundos.py) para um FI-Infra listado, no formato do arquivo fnet do painel."""
    a = DIR_DADOS_SITE / "estruturados" / "tickers.json"
    tk = (json.loads(a.read_text(encoding="utf-8")).get("tickers") or {}).get(cnpj) if a.exists() else None
    if not tk:
        return None
    from pipeline import b3fundos
    s = requests.Session()
    docs = b3fundos.listar(s, tk[:4])
    return {"fonte": "B3", "documentos": [{"id": x["id"], "link": x["url"], "categoria": x["categoriaDocumento"], "tipo": x["tipoDocumento"],
                                           "especie": x.get("especieDocumento"), "referencia": x.get("dataReferencia"), "entrega": x.get("dataEntrega")}
                                          for x in docs if x.get("situacaoDocumento") == "A"]}


def _docs_b3(cnpj):
    """Documentos da B3 (FI-Infra e ETFs listados, que não entregam no Fundos.NET), já listados pelo pipeline em
    site/dados/monitoramento/fnet/{cnpj}.json.gz, no formato do Fundos.NET. A carta mensal do gestor conta como relatório."""
    arq = DIR_DADOS_SITE / "monitoramento" / "fnet" / f"{cnpj}.json.gz"
    d = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8")) if arq.exists() else None
    if not d:   # FI-Infra fora do Monitoramento (ex.: CDII11): consulta a B3 na hora, pelo código de negociação
        d = _lista_b3_ao_vivo(cnpj)
    if not d or d.get("fonte") != "B3":
        return []
    out = []
    for x in d.get("documentos") or []:
        if not x.get("link"):
            continue
        tipo, esp = str(x.get("tipo") or ""), str(x.get("especie") or "")
        nome = f"{tipo} {esp}".lower()
        if "carta do gestor" in nome or "relatório gerencial" in nome or "relatorio gerencial" in nome:
            tipo = "Relatório Gerencial" if "gerencial" in nome else "Relatório do Gestor"
        ref = (x.get("referencia") or x.get("entrega") or "")[:10]
        # mês de referência do relatório, não o da entrega ("Jul/26", "Julho/2026" ou "Julho 2026")
        m = re.search(r"\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\s*[/\-]?\s*(\d{4}|\d{2})\b", esp + " " + str(x.get("tipo")), re.I)
        ent = (x.get("entrega") or "")[:10].split("/")
        anterior = None
        if len(ent) == 3 and ent[1].isdigit():   # carta mensal sai no mês seguinte ao de referência
            a_, m_ = int(ent[2][:4]), int(ent[1]) - 1
            a_, m_ = (a_ - 1, 12) if m_ == 0 else (a_, m_)
            anterior = (a_, m_)
        if tipo.startswith("Relatório"):
            if m:
                ano = int(m.group(2) if len(m.group(2)) == 4 else "20" + m.group(2))
                mt = int(MESES_NOME[m.group(1).lower()[:3]])
                # título com o mês errado (IFRA11: carta de fevereiro publicada como "Janeiro 2026" em 11/03): vale o mês anterior à entrega
                if anterior and (anterior[0] * 12 + anterior[1]) - (ano * 12 + mt) >= 1:
                    ano, mt = anterior
                ref = f"01/{mt:02d}/{ano}"
            elif anterior:   # título sem mês: o mês anterior ao da entrega
                ref = f"01/{anterior[1]:02d}/{anterior[0]}"
        cat = {"Ata da Assembleia": "Assembleia"}.get(tipo, x.get("categoria"))
        out.append({"id": re.sub(r"\W", "", x["id"])[:60], "url": x["link"], "categoriaDocumento": cat, "tipoDocumento": tipo,
                    "especieDocumento": esp if esp != "None" else ("Ata da Assembleia" if "ata" in tipo.lower() else None),
                    "situacaoDocumento": "A", "dataReferencia": ref, "dataEntrega": x.get("entrega") if len(x.get("entrega") or "") > 10 else f"{ref} 00:00"})
    return out


def _todos_docs(s, cnpj):
    """Fundos.NET; se o fundo não entrega lá, a lista da CVM (FIP) e a da B3 (FI-Infra listado)."""
    # fundo que saiu do Fundos.NET para a B3 (KDIF11 em 2021) tem as duas listas: junta as duas
    return ([d for d in fn._listar(s, cnpj) if d.get("situacaoDocumento") == "A"] + _docs_b3(cnpj)) or fn._docs_cvm(cnpj)


def listar(cnpj, meses=12, tipos=TIPOS_RELATORIO):
    """Relatórios do gestor ativos, o mais recente entregue por mês de referência, dos últimos `meses` meses."""
    s = fn._sessao()
    docs = _todos_docs(s, cnpj)

    def prioridade(d):
        t = (fn._nome_tipo(d) or "").lower()
        if "estruturado" in t or "rating" in t or "parecer" in (d.get("especieDocumento") or "").lower():   # informes estruturados são XML (dados já no painel); rating tem direito autoral
            return None
        return next((i for i, x in enumerate(tipos) if x.lower() in t), None)
    por_mes = {}
    # por mês de referência: o tipo preferido e, dentro dele, a versão entregue por último
    for d in sorted((d for d in docs if prioridade(d) is not None), key=lambda d: (-prioridade(d), fn._data(d))):
        m = _mes(d)
        if m:
            por_mes[m] = d
    # janela de `meses` meses até o relatório mais recente (relatório mensal: `meses` relatórios; trimestral: meses / 3)
    if not por_mes:
        return s, []
    ult = max(por_mes)
    a, m = int(ult[:4]), int(ult[5:7]) - meses + 1
    while m < 1:
        a, m = a - 1, m + 12
    corte = f"{a}-{m:02d}"
    return s, sorted((k, v) for k, v in por_mes.items() if k >= corte)


def _paginas(arq):
    try:
        import pypdf
        return [_remontar(p.extract_text() or "") for p in pypdf.PdfReader(str(arq)).pages]
    except Exception:
        return []


def _remontar(t):
    """PDF que sai com quase uma palavra por linha (BTG: "R$\\n 0\\n,\\n41"): junta as linhas curtas em frases, para os
    números ficarem no texto. Páginas com linhas normais ficam como estão."""
    ls = [l for l in t.splitlines() if l.strip()]
    if not ls or sum(len(l.strip()) for l in ls) / len(ls) > 14:
        return t
    s = " ".join(l.strip() for l in ls)
    s = re.sub(r"\s+([,.;:%)/²])", r"\1", s)
    s = re.sub(r"(\d)[,.] (\d)", lambda m: m.group(0).replace(" ", ""), s)
    s = re.sub(r"([($]) ", r"\1", s)
    s = re.sub(r"R \$", "R$", s)
    # quebra em frases (uma por linha) para a limpeza da moldura continuar funcionando
    return re.sub(r"(?<=[.!?:]) (?=[A-ZÀ-Ú])", "\n", s)


def _norm(linha):
    """Chave da linha para achar a moldura repetida. Linha com número fica como está: a frase que se repete todo mês
    só trocando o número ("encerrou o mês com 9,5% de alavancagem") é informação, não moldura."""
    t = re.sub(r"\s+", " ", linha).strip().lower()
    return t if re.search(r"\d", re.sub(r"^\d+\s*", "", t)) else re.sub(r"^\d+\s*", "", t)


# Linhas que nunca ajudam no resumo: chamadas de link, notas do glossário e o texto legal do fim do relatório
RUIDO = re.compile(r"^\d*\s*(clique aqui|\*?termos e defini|para (acessar|saber mais|ver)|copyright|leia o regulamento|esta publicidade|"
                   r"description automatically generated|a (black|white|logo)\b)", re.I)
# Páginas inteiras que saem: aviso legal, panorama do mercado (não é sobre o fundo) e instruções de voto
PAGINA_FORA = re.compile(r"car[aá]ter meramente informativo|n[aã]o constitui (oferta|recomenda)|rentabilidade passada n[aã]o|"
                         r"^\s*(resumo do cen[aá]rio[^\n]*\n[^\n]*\n)?panorama d[eo]|passo a passo via|saiba como votar", re.I)
MESES_ABREV = re.compile(r"\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\b", re.I)


def _util(linha):
    """Sai resto de gráfico (eixos e rótulos só com números, meses e %) e chamada de link; tabela com nome fica."""
    if RUIDO.search(linha):
        return False
    return len(re.findall(r"[A-Za-zÀ-ÿ]", MESES_ABREV.sub("", linha))) >= 3


def preparar(cnpj, meses=12, tipos=TIPOS_RELATORIO):
    s, escolhidos = listar(cnpj, meses, tipos)
    pasta = DIR_TXT / cnpj
    pasta.mkdir(parents=True, exist_ok=True)
    brutos = {}
    for m, d in escolhidos:
        arq = fn._baixar(s, cnpj, d)
        if arq.suffix == ".pdf":
            brutos[m] = (d, _paginas(arq))
    # linhas que se repetem em pelo menos metade dos relatórios (com os números trocados por 0) = moldura do documento
    cont = Counter()
    for _, pags in brutos.values():
        cont.update({_norm(l) for p in pags for l in p.splitlines() if len(l.strip()) > 3})
    corte = max(2, (len(brutos) + 1) // 2)
    repetidas = {l for l, n in cont.items() if n >= corte}
    indice = {}
    for m, (d, pags) in brutos.items():
        saida, bruto = [], sum(len(p) for p in pags)
        # Formulário regulatório (informe trimestral do FIDC: verificação de lastro e perguntas I a VIII do gestor):
        # as tabelas são só números e as respostas curtas ("Não.") se repetem de propósito. Ficam as linhas com número,
        # as respostas e o começo de cada pergunta; sai só o texto padrão longo que se repete.
        form = "informe trimestral" in fn._nome_tipo(d).lower()

        def fica(l):
            if form:
                if re.match(r"^[IVX]+\s*[-–]", l):
                    return True
                if re.search(r"\d", l):
                    return not RUIDO.search(l)
                return not (_norm(l) in repetidas and len(l) > 60) and not RUIDO.search(l)
            # linha curta repetida fica: em PDF que quebra o texto quase palavra por palavra (BTG), tirar as palavras
            # repetidas ("vacância", "locação") deixava o texto ilegível
            return (len(l) < 30 or _norm(l) not in repetidas) and _util(l)
        for i, p in enumerate(pags, 1):
            linhas = [re.sub(r"[ \t]+", " ", l).strip() for l in p.splitlines()]
            linhas = [(l[:110] + "…" if form and re.match(r"^[IVX]+\s*[-–]", l) and len(l) > 110 else l) for l in linhas if l and fica(l)]
            texto = "\n".join(linhas)
            if PAGINA_FORA.search(texto):
                continue
            if len(texto) < 120:   # página que só tinha moldura, capa ou gráfico sem texto
                continue
            saida.append(f"[p. {i}]\n{texto}")
        limpo = "\n\n".join(saida)
        (pasta / f"{m}.txt").write_text(limpo, encoding="utf-8")
        indice[m] = {"id": d["id"], "tipo": fn._nome_tipo(d), "referencia": d.get("dataReferencia"), "entrega": d.get("dataEntrega"),
                     "paginas": len(pags), "caracteres_brutos": bruto, "caracteres_limpos": len(limpo),
                     "tokens_estimados": len(limpo) // 4,
                     "url": d.get("url") or f"{fn.BASE}exibirDocumento?id={d['id']}&cvm=true"}
    (pasta / "_indice.json").write_text(json.dumps(indice, ensure_ascii=False, indent=1), encoding="utf-8")
    return indice


TIPOS_EVENTUAIS = ("Fato Relevante", "Assembleia", "Comunicado ao Mercado")


def eventuais(cnpj, meses=12):
    """Fatos relevantes, atas e editais de assembleia e comunicados ao mercado da janela: completam o relatório do gestor
    (no FIDC o informe trimestral é quase só formulário). Texto limpo em data/relatorios/{cnpj}/eventuais/."""
    s = fn._sessao()
    # aviso de distribuição de rendimentos sai: o valor já está nos dados do painel
    docs = [d for d in _todos_docs(s, cnpj) if d.get("categoriaDocumento") in TIPOS_EVENTUAIS
            and not re.search(r"rendimento|amortiza", f"{d.get('tipoDocumento')} {d.get('especieDocumento')}", re.I)
            and not str(d.get("tipoDocumento") or "").startswith("Relatório")]   # a carta do gestor já é o relatório
    hoje = datetime.now()
    a, m = hoje.year, hoje.month - meses
    while m < 1:
        a, m = a - 1, m + 12
    corte = datetime(a, m, 1)
    pasta = DIR_TXT / cnpj / "eventuais"
    pasta.mkdir(parents=True, exist_ok=True)
    lista, brutos = [], []
    for d in sorted((d for d in docs if fn._data(d) >= corte), key=fn._data):
        arq = fn._baixar(s, cnpj, d)
        if arq.suffix == ".pdf":
            pags = _paginas(arq)
            if len(pags) > 25:   # prospecto, laudo, regulamento inteiro: só o começo (o que é e o que muda)
                pags = pags[:3] + [f"[documento de {len(pags)} páginas: só as 3 primeiras foram extraídas]"]
            brutos.append((d, pags))
    # o texto padrão da administradora (qualificação, endereço, e-mail) se repete em todo fato relevante e ata: sai a linha
    # sem número que aparece em pelo menos 3 documentos da mesma categoria
    cont = {}
    for d, pags in brutos:
        cont.setdefault(d.get("categoriaDocumento"), Counter()).update({_norm(l) for p in pags for l in p.splitlines() if len(l.strip()) > 3})
    for d, pags in brutos:
        c = cont[d.get("categoriaDocumento")]

        def fica(l):
            return l and not RUIDO.search(l) and not (c[_norm(l)] >= 3 and not re.search(r"\d", l) and len(l) > 25)
        texto = "\n\n".join(f"[p. {i}]\n" + "\n".join(l for l in (re.sub(r"[ \t]+", " ", x).strip() for x in p.splitlines()) if fica(l))
                            for i, p in enumerate(pags, 1) if p.strip())
        # ata: só a presença e as deliberações (da "ordem do dia" ao "encerramento"); sai a mesa, as declarações e as assinaturas
        if d.get("categoriaDocumento") == "Assembleia" and "ata" in (d.get("especieDocumento") or "").lower():
            ini = re.search(r"ordem do dia|delibera[çc][õo]es", texto, re.I)
            fim = re.search(r"encerramento\s*:", texto[ini.start():] if ini else "", re.I)
            if ini:
                pres = re.search(r"[^\n]*(comparecimento|presen[çc]a)[^\n]*\n[^\n]*\n[^\n]*", texto[:ini.start()], re.I)
                pag = re.findall(r"\[p\. \d+\]", texto[:ini.start()])
                texto = ((pres.group(0) + "\n") if pres else "") + (pag[-1] + "\n" if pag else "") + texto[ini.start():ini.start() + fim.start() if fim else None]
        nome = f"{fn._data(d):%Y-%m-%d}_{re.sub(r'[^A-Za-z]', '', d.get('categoriaDocumento'))[:12]}_{d['id']}.txt"
        (pasta / nome).write_text(texto, encoding="utf-8")
        lista.append({"arquivo": nome, "data": f"{fn._data(d):%Y-%m-%d}", "categoria": d.get("categoriaDocumento"),
                      "tipo": fn._nome_tipo(d), "especie": d.get("especieDocumento"), "paginas": len(pags), "tokens_estimados": len(texto) // 4,
                      "url": d.get("url") or f"{fn.BASE}exibirDocumento?id={d['id']}&cvm=true"})
    (pasta / "_indice.json").write_text(json.dumps(lista, ensure_ascii=False, indent=1), encoding="utf-8")
    return lista


def pendentes(cnpj, indice):
    """Meses preparados que ainda não têm resumo no arquivo do painel."""
    arq = DIR_RESUMOS / f"{cnpj}.json"
    feitos = set()
    if arq.exists():
        feitos = {r["mes"] for r in json.loads(arq.read_text(encoding="utf-8")).get("relatorios", [])}
    return [m for m in sorted(indice) if m not in feitos]


def _dados_trimestre_liquido(cnpj):
    """Fundo líquido e FI-Infra (informe diário da CVM, histórico do Monitoramento): cota, PL, cotistas no fim do
    trimestre, retorno da cota no trimestre e captação líquida somada no trimestre."""
    arq = DIR_DADOS_SITE / "monitoramento" / "h" / f"{cnpj}.json.gz"
    s = (json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8")).get("serie") or {}) if arq.exists() else {}
    if not s.get("meses"):   # sem histórico do Monitoramento (FI-Infra listado): os 3 anos da pesquisa de fundos
        a = DIR_DADOS_SITE / "fundos" / "f" / f"{cnpj[:3]}.json.gz"
        if not a.exists():
            return None
        g = json.loads(gzip.decompress(a.read_bytes()).decode("utf-8"))
        s = dict(((g.get("fundos") or {}).get(cnpj) or {}).get("serie") or {})
        n = len(s.get("c") or [])
        s["meses"] = (g.get("meta") or {}).get("meses", [])[-n:] if n else []
    ms = s.get("meses") or []
    pos = {m: i for i, m in enumerate(ms)}
    tri = [i for i, m in enumerate(ms) if m[5:7] in ("03", "06", "09", "12")][-8:]
    linhas = []
    for i in tri:
        j = pos.get(ms[i][:5] + f"{int(ms[i][5:7]) - 3:02d}") if int(ms[i][5:7]) > 3 else pos.get(f"{int(ms[i][:4]) - 1}-12")
        c, c0 = (s.get("c") or [None])[i], (s.get("c") or [None])[j] if j is not None else None
        capt = [x for x in (s.get("l") or [])[(j + 1 if j is not None else i):i + 1] if x is not None]
        linhas.append({"mes": ms[i], "vp": c, "pl": (s.get("p") or [None])[i], "cotistas": (s.get("n") or [None])[i],
                       "rent_tri": c / c0 - 1 if c and c0 else None, "capt_tri": sum(capt) if capt else None})
    return {"tipo": "liquido", "campos": ["vp", "pl", "cotistas", "rent_tri", "capt_tri"], "linhas": linhas}


def dados_trimestre(cnpj):
    """Dados do painel (informe mensal da CVM) no fim de cada trimestre, para a tabela que acompanha o resumo."""
    arq = DIR_DADOS_SITE / "estruturados" / "f" / f"{cnpj[:3]}.json.gz"
    g = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8")) if arq.exists() else {}
    f = (g.get("fundos") or {}).get(cnpj)
    if not f:
        return _dados_trimestre_liquido(cnpj)
    if not f.get("serie") and f.get("serie_q"):   # FIP: informe quadrimestral (abr, ago, dez)
        q = f["serie_q"]
        campos = [k for k, v in q.items() if k != "datas" and isinstance(v, list) and any(x is not None for x in v)]
        return {"tipo": f.get("tipo"), "campos": campos, "linhas": [{"mes": dt[:7], **{k: q[k][i] for k in campos}} for i, dt in enumerate(q["datas"])][-8:]}
    serie = f.get("serie") or {}
    meses = serie.get("meses") or (g.get("meta") or {}).get("meses") or []   # FII tem meses próprios; os demais, os do arquivo
    campos = [k for k, v in serie.items() if k != "meses" and isinstance(v, list) and len(v) == len(meses)]
    tri = [i for i, m in enumerate(meses) if m[5:7] in ("03", "06", "09", "12")][-8:]
    return {"tipo": f.get("tipo"), "campos": campos,
            "linhas": [{"mes": meses[i], **{k: serie[k][i] for k in campos}} for i in tri]}


def movimentos_carteira(cnpj, meses=3):
    """Fundo líquido sem carta pública: movimentações da carteira pela composição mensal da CVM (histórico do
    Monitoramento). Entradas, saídas e as maiores variações por ativo (tipo + emissor + vencimento) entre o mês final
    e `meses` meses antes; alocação por tipo de ativo nas duas datas. Ativo sob sigilo não entra."""
    arq = DIR_DADOS_SITE / "monitoramento" / "h" / f"{cnpj}.json.gz"
    if not arq.exists():
        return None
    h = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8"))
    am = (h.get("carteira_hist") or {}).get("ativos_mes") or {}
    ks = sorted(am)
    if len(ks) <= meses:
        return None
    a, b = ks[-1 - meses], ks[-1]
    chave = lambda x: f"{x[0]} | {x[1]}" + (f" | venc. {x[2]}" if x[2] else "")
    va = {chave(x): x[3] or 0 for x in am[a]["ativos"] if "sigilo" not in str(x[1])}
    vb = {chave(x): x[3] or 0 for x in am[b]["ativos"] if "sigilo" not in str(x[1])}
    tb = am[b]["total"] or 1
    entradas = sorted(([k, vb[k], vb[k] / tb] for k in vb.keys() - va.keys()), key=lambda x: -x[1])
    saidas = sorted(([k, va[k], va[k] / (am[a]["total"] or 1)] for k in va.keys() - vb.keys()), key=lambda x: -x[1])
    var = sorted(([k, vb[k] - va[k], vb[k] / tb] for k in vb.keys() & va.keys()), key=lambda x: -abs(x[1]))
    tipos = (h.get("carteira_hist") or {}).get("tipos") or {}
    ms = (h.get("carteira_hist") or {}).get("meses") or []
    ia, ib = (ms.index(a) if a in ms else None), (ms.index(b) if b in ms else None)
    aloc = {t: [v[ia] if ia is not None else None, v[ib] if ib is not None else None] for t, v in tipos.items()}
    return {"de": a, "ate": b, "total": [am[a]["total"], am[b]["total"]], "n": [am[a]["n"], am[b]["n"]],
            "entradas": entradas[:12], "saidas": saidas[:12], "variacoes": var[:10], "alocacao": aloc}


ROTULO_TRI = {"03": "1T", "06": "2T", "09": "3T", "12": "4T"}


def gravar_dados(cnpj):
    """Grava no arquivo de resumos a tabela trimestral do painel: informe mensal da CVM (PL, cota patrimonial, cotistas,
    rendimento do mês) e cotação de fechamento da B3 no último pregão do trimestre (P/VP só onde faz sentido)."""
    arq = DIR_RESUMOS / f"{cnpj}.json"
    r = json.loads(arq.read_text(encoding="utf-8"))
    d = dados_trimestre(cnpj)
    if not d:
        return r
    cot = {}
    a = DIR_DADOS_SITE / "estruturados" / "cotacoes.json.gz"
    if a.exists():
        c = json.loads(gzip.decompress(a.read_bytes()).decode("utf-8"))
        x = (c.get("fundos") or {}).get(cnpj)
        if x:
            cot = dict(zip(c["meses"], x.get("fech") or []))
    linhas = []
    for l in d["linhas"]:
        m = l["mes"]
        fech = cot.get(m)
        vp = l.get("vp")
        # todos os campos da série do painel (FIDC: subordinação, inadimplência por faixa, cedentes, rentabilidade por
        # subclasse, captação etc.); o painel escolhe as colunas pelo tipo do fundo
        linhas.append({**l, "tri": f"{ROTULO_TRI[m[5:7]]}{m[2:4]}" if m[5:7] in ROTULO_TRI else f"{m[5:7]}/{m[2:4]}", "dy_mes": l.get("dy"),
                       "rend_cota": (l["dy"] * vp) if l.get("dy") is not None and vp else None, "rent_mes": l.get("rent"), "cotacao": fech,
                       "pvp": fech / vp if fech and vp and vp > 0 and d["tipo"] not in ("fidc", "fip") else None})
    r["dados_trimestre"] = {"tipo": d["tipo"], "fonte": ("CVM (informe diário)" if d["tipo"] == "liquido" else "CVM (informe quadrimestral)" if d["tipo"] == "fip" else "CVM (informe mensal)") + (" e B3 (fechamento do último pregão do mês)" if cot else ""),
                            "linhas": linhas}
    arq.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return r


def main():
    a = argparse.ArgumentParser()
    a.add_argument("cnpj")
    a.add_argument("--meses", type=int, default=12)
    a.add_argument("--dados", action="store_true", help="mostra os dados trimestrais do painel")
    a.add_argument("--gravar-dados", action="store_true", help="grava a tabela trimestral no arquivo de resumos")
    a.add_argument("--df", action="store_true", help="usa as demonstrações financeiras como relatório (FIP, que não tem relatório gerencial)")
    a.add_argument("--eventuais", action="store_true", help="também fatos relevantes, assembleias e comunicados da janela")
    o = a.parse_args()
    cnpj = re.sub(r"\D", "", o.cnpj)
    if o.dados:
        print(json.dumps(dados_trimestre(cnpj), ensure_ascii=False))
        return
    if o.gravar_dados:
        r = gravar_dados(cnpj)
        print(f"tabela trimestral gravada: {len((r.get('dados_trimestre') or {}).get('linhas', []))} trimestres")
        return
    indice = preparar(cnpj, o.meses, TIPOS_RELATORIO + ("Demonstrações Financeiras",) if o.df else TIPOS_RELATORIO)
    b = sum(x["caracteres_brutos"] for x in indice.values())
    l = sum(x["caracteres_limpos"] for x in indice.values())
    for m, x in sorted(indice.items()):
        print(f"{m}  {x['paginas']:>3} p.  {x['caracteres_brutos'] // 4:>7} → {x['tokens_estimados']:>6} tokens  {x['tipo']}")
    print(f"total: {b // 4} → {l // 4} tokens ({(1 - l / b) * 100 if b else 0:.0f}% a menos)")
    print("pendentes:", ", ".join(pendentes(cnpj, indice)) or "nenhum")
    if o.eventuais:
        ev = eventuais(cnpj, o.meses)
        for x in ev:
            print(f"{x['data']}  {x['paginas']:>3} p.  {x['tokens_estimados']:>6} tokens  {x['categoria']} {x['especie'] or ''}".rstrip())
        print(f"eventuais: {len(ev)} documentos, {sum(x['tokens_estimados'] for x in ev)} tokens")
    print("pasta:", DIR_TXT / cnpj)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
