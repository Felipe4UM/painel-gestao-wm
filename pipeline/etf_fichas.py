"""
Produtos › Fundos líquidos › ETFs: ficha de cada ETF listado na B3 (sem tracking error, que fica só para os monitorados).

- Cota, patrimônio, cotistas, criação e resgate: informes diários do Fundos.NET (fim de cada mês dos últimos 37 meses e o
  mais recente), lidos por pipeline.etf_desempenho.cotas_etf (mesmos arquivos em data/raw/fundosnet/{cnpj}).
- Rentabilidade da cota patrimonial (último mês, ano, 12, 24 e 36 meses), sem índice de referência.
- Documentos entregues no Fundos.NET (lista com link; sem informes diários e balancetes).
- Carteira de cada mês desde o início (XML da Composição da Carteira, CDA): ativo, tipo e valor de mercado; a diferença para
  o patrimônio fica como "Caixa e outros".

Por enquanto roda para os ETFs de EXEMPLO e os do Monitoramento; para todos, chamar gerar(todos=True) (primeira carga longa: ~36 informes por ETF).

Saída: site/dados/etfs/f/{cnpj}.json.gz
Uso: py -m pipeline.etf_fichas [--todos]
"""

import gzip
import json
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime

from pipeline import DIR_DADOS_SITE
from pipeline.etf_desempenho import FUSO_BR, cotas_etf, medidas

DIR_SAIDA = DIR_DADOS_SITE / "etfs" / "f"
EXEMPLO = ["34606480000150"]   # BBOV11 (BB ETF Ibovespa)


SELIC = {"760199": "NTN-B", "950199": "NTN-F", "100000": "LTN", "210100": "LFT", "770100": "NTN-C"}


def _n(t):
    t = (t or "").strip()
    if not t:
        return None
    return float(t.replace(".", "").replace(",", ".")) if "," in t else float(t)


def _fechar(comp, pl, ativos):
    """Valores a pagar entram negativos; a diferença para o patrimônio vira "Caixa e outros"."""
    lista = sorted(([n, t, round(-v if "pagar" in n.lower() else v, 2)] for (n, t), v in ativos.items()), key=lambda x: -x[2])
    resto = (pl or 0) - sum(x[2] for x in lista)
    if pl and abs(resto) > 0.0005 * pl:
        lista.append(["Caixa e outros", "Caixa e outros", round(resto, 2)])
    return comp, pl, lista


def _ler_cda_antigo(raiz):
    """Formato antigo da CDA no Fundos.NET (até 2020): DadosEconomicoFinanceiros/Carteira/Aplicacoes."""
    tira = lambda e: e.tag.split("}")[-1]
    acha = lambda e, k: next(((x.text or "").strip() for x in e.iter() if tira(x) == k), "")
    comp = acha(raiz, "Competencia")
    if not re.fullmatch(r"\d{2}/\d{4}", comp):
        return None
    pl, ativos = _n(acha(raiz, "ValorPatrimonioLiquido")), {}
    for a in raiz.iter():
        if tira(a) != "Aplicacao":
            continue
        valor = _n(acha(a, "ValorMercado")) or 0
        desc, cod, venc, emis = acha(a, "DescricaoTipoAtivo"), acha(a, "CodigoAtivo"), acha(a, "DataInicioVigenciaAtivo"), acha(a, "DenominacaoSocialEmissorAtivo")
        if cod in SELIC or "blico" in desc:
            nome, tipo = f"{SELIC.get(cod, 'Título público')} {venc[-4:]}".strip(), "Título público"
        elif "Exterior" in desc:
            nome, tipo = emis or cod or "Ativo no exterior", "Exterior"
        elif desc in ("Ações", "Ativo listado") or re.fullmatch(r"[A-Z]{4}\d{1,2}B?", cod or ""):
            nome, tipo = cod, "Ativo listado"
        else:
            nome, tipo = cod or desc or "Outros", "Outros"
        if valor:
            ativos[(nome, tipo)] = ativos.get((nome, tipo), 0) + valor
    return _fechar(f"{comp[3:]}-{comp[:2]}", pl, ativos)


def _ler_cda(arq, cnpj):
    """Carteira de um XML da CDA: (competência AAAA-MM, patrimônio, [[ativo, tipo, valor]])."""
    raiz = ET.fromstring(arq.read_bytes())
    tira = lambda e: e.tag.split("}")[-1]
    if tira(raiz) == "DadosEconomicoFinanceiros":
        return _ler_cda_antigo(raiz)
    filho = lambda e, k: next(((x.text or "").strip() for x in e if tira(x) == k), "")
    comp = next(((e.text or "").strip() for e in raiz.iter() if tira(e) == "DT_COMPT"), "")
    if not re.fullmatch(r"\d{2}/\d{4}", comp):
        return None
    for inf in raiz.iter():
        if tira(inf) != "INFORM" or re.sub(r"\D", "", filho(inf, "CNPJ_FDO")) not in ("", cnpj):
            continue
        pl, ativos = _n(filho(inf, "VL_PL")), {}
        for la in inf.iter():
            if tira(la) != "LISTA_ATIV":
                continue
            for a in la:
                t = tira(a)
                valor = sum(_n(x.text) or 0 for x in a.iter() if tira(x) == "MERC_POS_FIM")
                if t == "TIT_PUB":
                    v = filho(a, "DT_VENC")
                    nome, tipo = f"{SELIC.get(filho(a, 'COD_SELIC'), 'Título público')} {v[-4:]}".strip(), "Título público"
                elif t == "DEMAIS_CODIF":
                    nome, tipo = filho(a, "COD_ATIV"), "Ativo listado"
                elif t == "DEMAIS_N_CODIF":
                    nome, tipo = filho(a, "DESC") or "Outros", "Outros"
                elif t == "COTAS":
                    nome, tipo = f"Cotas de fundo {filho(a, 'CNPJ_FDO')}", "Cotas de fundo"
                elif t == "INV_EXT":
                    nome, tipo = filho(a, "NM_EMIS") or (f"Ativo no exterior (código {filho(a, 'COD_ATIVO_BV_MERC')})" if filho(a, "COD_ATIVO_BV_MERC") else "Ativo no exterior"), "Exterior"
                else:
                    nome, tipo = f"{t} {filho(a, 'DT_VENC')}".strip(), "Crédito privado"
                if valor:
                    k = (nome or tipo, tipo)
                    ativos[k] = ativos.get(k, 0) + valor
        return _fechar(f"{comp[3:]}-{comp[:2]}", pl, ativos)
    return None


def carteiras(s, cnpj):
    """Todas as carteiras mensais (CDA) entregues no Fundos.NET; a mais recente de cada competência."""
    from pipeline import fundosnet as fn
    docs = [d for d in fn._listar(s, cnpj) if "CDA" in fn._nome_tipo(d) and d.get("situacaoDocumento", "A") == "A"]
    docs.sort(key=fn._data)
    out = {}
    for d in docs:
        try:
            c = _ler_cda(fn._baixar(s, cnpj, d), cnpj)
        except Exception:
            c = None
        if c and c[2]:
            out[c[0]] = {"pl": c[1], "ativos": c[2], "link": f"{fn.BASE}exibirDocumento?id={d['id']}&cvm=true"}
    return dict(sorted(out.items()))


_PCT = r"(\d{1,2}(?:,\d{1,4})?) ?%"
# (rótulo, regex): procurados no texto do regulamento mais recente; o primeiro que achar vale
PADROES_TAXA = [
    ("global", r"TAXA (?:M[ÁA]XIMA )?GLOBAL Valor da Taxa: ?" + _PCT),
    ("administracao", r"TAXA (?:M[ÁA]XIMA )?DE ADMINISTRA[ÇC][ÃA]O Valor da Taxa: ?" + _PCT),
    ("gestao", r"TAXA (?:M[ÁA]XIMA )?DE GEST[ÃA]O Valor da Taxa: ?" + _PCT),
    ("custodia", r"TAXA M[ÁA]XIMA DE CUST[ÓO]DIA Valor da Taxa: ?" + _PCT),
    # quadro "Taxas % Valor Mínimo (R$) ... Administração 0,008 0 Gestão 0,192 0" (Bradesco)
    ("administracao", r"Taxas % Valor M[íi]nimo.{0,40}?Administra[çc][ãa]o (\d+,\d+)"),
    ("gestao", r"Taxas % Valor M[íi]nimo.{0,80}?Gest[ãa]o (\d+,\d+)"),
    # quadro/texto direto: "Taxa de Administração 0,0081% a.a." ou "A taxa de administração é 0,04% ... ao ano"
    ("administracao", r"(?i)taxa de administra[çc][ãa]o (?:é (?:de )?|ser[áa] de |de )?" + _PCT + r" ?(?:a\.a\.|ao ano|\()"),
    ("gestao", r"(?i)taxa de gest[ãa]o (?:é (?:de )?|ser[áa] de |de )?" + _PCT + r" ?(?:a\.a\.|ao ano|\()"),
    ("custodia", r"(?i)taxa m[áa]xima,? (?:anual, )?de cust[óo]dia[^.%]{0,60}?" + _PCT),
    # texto corrido: "taxa de administração ... de 0,30% ... ao ano"
    ("global", r"(?i)taxa global[^.%]{0,120}?" + _PCT + r"[^.]{0,60}?ao ano"),
    ("administracao", r"(?i)taxa de administra[çc][ãa]o[^.%]{0,160}?(?:de|equivalente a|correspondente a) " + _PCT + r"[^.]{0,60}?ao ano"),
    ("gestao", r"(?i)taxa de gest[ãa]o[^.%]{0,160}?(?:de|equivalente a|correspondente a) " + _PCT + r"[^.]{0,60}?ao ano"),
]


def taxas(s, cnpj):
    """Taxas do regulamento mais recente no Fundos.NET: {taxas: {rótulo: % a.a.}, trechos, documento, entrega}."""
    import logging
    from pipeline import fundosnet as fn
    logging.getLogger("fontTools").setLevel(logging.ERROR)
    docs = [d for d in fn._listar(s, cnpj) if fn._nome_tipo(d) == "Regulamento"]
    if not docs:
        return None
    d = max(docs, key=fn._data)
    out = {"documento": f"{fn.BASE}exibirDocumento?id={d['id']}&cvm=true", "entrega": d.get("dataEntrega"), "taxas": {}, "trechos": {}}
    try:
        arq = fn._baixar(s, cnpj, d)
        texto = re.sub(r"\s+", " ", fn._texto_pdf(arq)) if arq.suffix == ".pdf" else ""
    except Exception as e:
        out["erro"] = repr(e)[:200]
        return out
    if len(texto) < 3000:
        out["erro"] = "PDF sem texto legível (documento escaneado)"
        return out
    for rotulo, rx in PADROES_TAXA:
        if rotulo in out["taxas"]:
            continue
        m = re.search(rx, texto)
        if m:
            out["taxas"][rotulo] = float(m.group(1).replace(",", "."))
            out["trechos"][rotulo] = texto[max(0, m.start() - 60):m.end() + 60]
    return out


def _ficha(s, cnpj):
    from pipeline import fundosnet as fn
    cotas = cotas_etf(s, cnpj)
    out = {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "fonte": "Fundos.NET"}
    if cotas:
        out.update({k: v for k, v in medidas(cotas, None).items() if k not in ("indice_mensal", "te12", "te36")})
        out["atual"] = {k: cotas[-1][k] for k in ("data", "cota", "pl", "cotistas")}
        # fim de cada mês: patrimônio e cotistas; criação/resgate só do dia do informe (não é o total do mês)
        out["serie"] = {"datas": [c["data"] for c in cotas], "pl": [c["pl"] for c in cotas], "cotistas": [c["cotistas"] for c in cotas]}
    out["carteiras"] = carteiras(s, cnpj)
    out["regulamento"] = taxas(s, cnpj)
    docs = [d for d in fn._listar(s, cnpj) if fn._nome_tipo(d) not in ("Informe Diário", "Balancete")]
    docs.sort(key=fn._data, reverse=True)
    out["documentos"] = [{"id": d["id"], "categoria": d.get("categoriaDocumento"), "tipo": fn._nome_tipo(d),
                          "especie": (d.get("especieDocumento") or "").strip() or None, "referencia": d.get("dataReferencia"),
                          "entrega": d.get("dataEntrega"), "link": f"{fn.BASE}exibirDocumento?id={d['id']}&cvm=true"} for d in docs]
    return out


def gerar(todos=False):
    from pipeline import fundosnet as fn
    if todos:
        idx = json.loads(gzip.open(DIR_DADOS_SITE / "etfs" / "indice.json.gz").read())
        cnpjs = [f[0] for f in idx["fundos"]]
    else:
        from pipeline.etfs import codigos_monitorados
        from pipeline.monitoramento import ler_lista
        cnpjs = EXEMPLO + sorted(set(codigos_monitorados({x["cnpj"] for x in ler_lista()})) - set(EXEMPLO))
    DIR_SAIDA.mkdir(parents=True, exist_ok=True)
    s = fn._sessao()
    ok, avisos = 0, {}
    for c in cnpjs:
        try:
            dados = _ficha(s, c)
            with gzip.open(DIR_SAIDA / f"{c}.json.gz", "wt", encoding="utf-8") as f:
                json.dump(dados, f, ensure_ascii=False)
            ok += 1
        except Exception as e:
            avisos[c] = repr(e)[:200]
    return {"etfs": ok, "avisos": avisos}


if __name__ == "__main__":
    print(json.dumps(gerar("--todos" in sys.argv), ensure_ascii=False))
