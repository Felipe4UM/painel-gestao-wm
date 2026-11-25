"""
Produtos › Monitoramento › Acompanhamento: prepara os relatórios do gestor para o resumo feito pelo chat
(skill .claude/skills/resumo-gerencial), gastando o mínimo de tokens na leitura.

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


def listar(cnpj, meses=12, tipos=TIPOS_RELATORIO):
    """Relatórios do gestor ativos, o mais recente entregue por mês de referência, dos últimos `meses` meses."""
    s = fn._sessao()
    docs = [d for d in fn._listar(s, cnpj) if d.get("situacaoDocumento") == "A"] or fn._docs_cvm(cnpj)
    def prioridade(d):
        t = (fn._nome_tipo(d) or "").lower()
        if "estruturado" in t or "rating" in t:   # informes estruturados são XML (dados já no painel); rating tem direito autoral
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
        return [(p.extract_text() or "") for p in pypdf.PdfReader(str(arq)).pages]
    except Exception:
        return []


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


def preparar(cnpj, meses=12):
    s, escolhidos = listar(cnpj, meses)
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
            return _norm(l) not in repetidas and _util(l)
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
    docs = [d for d in fn._listar(s, cnpj) if d.get("situacaoDocumento") == "A" and d.get("categoriaDocumento") in TIPOS_EVENTUAIS]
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
            brutos.append((d, _paginas(arq)))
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


def dados_trimestre(cnpj):
    """Dados do painel (informe mensal da CVM) no fim de cada trimestre, para a tabela que acompanha o resumo."""
    arq = DIR_DADOS_SITE / "estruturados" / "f" / f"{cnpj[:3]}.json.gz"
    if not arq.exists():
        return None
    g = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8"))
    f = (g.get("fundos") or {}).get(cnpj)
    if not f:
        return None
    serie = f.get("serie") or {}
    meses = serie.get("meses") or (g.get("meta") or {}).get("meses") or []   # FII tem meses próprios; os demais, os do arquivo
    campos = [k for k, v in serie.items() if k != "meses" and isinstance(v, list) and len(v) == len(meses)]
    tri = [i for i, m in enumerate(meses) if m[5:7] in ("03", "06", "09", "12")][-8:]
    return {"tipo": f.get("tipo"), "campos": campos,
            "linhas": [{"mes": meses[i], **{k: serie[k][i] for k in campos}} for i in tri]}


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
        linhas.append({**l, "tri": f"{ROTULO_TRI[m[5:7]]}{m[2:4]}", "dy_mes": l.get("dy"),
                       "rend_cota": (l["dy"] * vp) if l.get("dy") is not None and vp else None, "rent_mes": l.get("rent"), "cotacao": fech,
                       "pvp": fech / vp if fech and vp and vp > 0 and d["tipo"] not in ("fidc", "fip") else None})
    r["dados_trimestre"] = {"tipo": d["tipo"], "fonte": "CVM (informe mensal)" + (" e B3 (fechamento do último pregão do mês)" if cot else ""),
                            "linhas": linhas}
    arq.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return r


def main():
    a = argparse.ArgumentParser()
    a.add_argument("cnpj")
    a.add_argument("--meses", type=int, default=12)
    a.add_argument("--dados", action="store_true", help="mostra os dados trimestrais do painel")
    a.add_argument("--gravar-dados", action="store_true", help="grava a tabela trimestral no arquivo de resumos")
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
    indice = preparar(cnpj, o.meses)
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
