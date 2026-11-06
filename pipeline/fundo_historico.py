"""
Fundos estruturados: histórico completo (desde o início) de FIIs escolhidos, com tudo o que os informes da CVM trazem,
e a lista completa de documentos do Fundos.NET.

- Informe mensal (FII/DOC/INF_MENSAL): PL, cota, cotas, cotistas, rentabilidade, dividend yield, amortização e o
  ativo/passivo de cada mês.
- Informe trimestral (FII/DOC/INF_TRIMESTRAL): ativos da carteira (com emissor e valor) e resultado contábil/financeiro.
- Informe anual (FII/DOC/INF_ANUAL): valor contábil x valor justo dos ativos, prestadores de serviço, distribuição dos
  cotistas e os textos do administrador (resultado do exercício, conjuntura, perspectivas, programa de investimentos).
  Dados pessoais do diretor responsável (CPF etc.) ficam de fora.
- Fundos.NET: todos os documentos já entregues, desde o registro.

Saída: site/dados/estruturados/historico/{cnpj}.json
Uso: py -m pipeline.fundo_historico
"""

import json
from datetime import date

import pandas as pd

from pipeline import DIR_DADOS_SITE
from pipeline.fundos import _baixar, _digitos, _ler, _limpo, _numero

FUNDOS = {"33354650000194": "AVM FII"}
DADOS = "https://dados.cvm.gov.br/dados/FII/DOC"
INICIO = 2016
DIR_SAIDA = DIR_DADOS_SITE / "estruturados" / "historico"
FORA = {"CNPJ_Fundo_Classe", "Versao", "cnpj", "Logradouro", "Numero", "Complemento", "Bairro", "CEP", "Telefone1", "Telefone2",
        "Telefone3", "Data_Referencia"}


def _tabelas(tipo):
    """{parte: DataFrame só com os fundos escolhidos, todos os anos, última versão de cada data}."""
    hoje = date.today().year
    partes = {}
    for a in range(INICIO, hoje + 1):
        try:
            arq = _baixar(f"{DADOS}/{tipo}/DADOS/{tipo.lower()}_fii_{a}.zip", 20 if a >= hoje - 1 else None)
        except FileNotFoundError:
            continue
        for nome, df in _ler(arq).items():
            col = next((c for c in df.columns if c.startswith("CNPJ_Fundo")), None)
            if not col:
                continue
            df = df.assign(cnpj=_digitos(df[col]))
            df = df[df["cnpj"].isin(FUNDOS)]
            parte = nome.split(f"{tipo.lower()}_fii_")[-1].rsplit("_", 1)[0]
            partes.setdefault(parte, []).append(df)
    out = {}
    for p, dfs in partes.items():
        df = pd.concat(dfs)
        if "Versao" in df.columns:
            v = _numero(df["Versao"]).fillna(0)
            df = df.assign(_v=v)
            maxv = df.groupby(["cnpj", "Data_Referencia"])["_v"].transform("max")
            df = df[df["_v"] == maxv].drop(columns="_v")
        out[p] = df.sort_values("Data_Referencia")
    return out


def _num(x):
    try:
        v = float(_numero(pd.Series([x])).iloc[0])
        return None if pd.isna(v) else _limpo(v)
    except Exception:
        return None


def _registro(linha, numeros=True):
    """Campos preenchidos (e, se numéricos, diferentes de zero)."""
    out = {}
    for k, v in linha.items():
        if k in FORA or v is None or (isinstance(v, float) and pd.isna(v)) or str(v).strip() in ("", "nan"):
            continue
        n = _num(v) if numeros else None
        if n is not None and k not in ("Codigo_ISIN",):
            if n != 0:
                out[k] = n
        else:
            out[k] = _limpo(str(v).strip())
    return out


def _mensal(T, cnpj):
    comp = T.get("complemento", pd.DataFrame())
    comp = comp[comp["cnpj"] == cnpj] if len(comp) else comp
    ap = T.get("ativo_passivo", pd.DataFrame())
    ap = ap[ap["cnpj"] == cnpj] if len(ap) else ap
    campos = {"pl": "Patrimonio_Liquido", "ativo": "Valor_Ativo", "vp": "Valor_Patrimonial_Cotas", "cotas": "Cotas_Emitidas",
              "cotistas": "Total_Numero_Cotistas", "rent": "Percentual_Rentabilidade_Efetiva_Mes",
              "rent_pat": "Percentual_Rentabilidade_Patrimonial_Mes", "dy": "Percentual_Dividend_Yield_Mes",
              "amort": "Percentual_Amortizacao_Cotas_Mes", "taxa_adm": "Percentual_Despesas_Taxa_Administracao"}
    meses = sorted(set(comp["Data_Referencia"].str[:7]) | set(ap["Data_Referencia"].str[:7] if len(ap) else []))
    c = comp.assign(_m=comp["Data_Referencia"].str[:7]).drop_duplicates("_m", keep="last").set_index("_m").reindex(meses)
    serie = {k: [_num(x) for x in c[col]] if col in c else [None] * len(meses) for k, col in campos.items()}
    a = ap.assign(_m=ap["Data_Referencia"].str[:7]).drop_duplicates("_m", keep="last").set_index("_m") if len(ap) else None
    ativo_passivo = [(_registro(a.loc[m].to_dict()) if a is not None and m in a.index else {}) for m in meses]
    for r in ativo_passivo:
        r.pop("cnpj", None)
    return {"meses": meses, "serie": serie, "ativo_passivo": ativo_passivo}


def _trimestral(T, cnpj):
    so = lambda p: T[p][T[p]["cnpj"] == cnpj] if p in T else pd.DataFrame()
    ativos, res = so("ativo"), so("resultado_contabil_financeiro")
    datas = sorted(set(ativos.get("Data_Referencia", [])) | set(res.get("Data_Referencia", [])))
    out = []
    for d in datas:
        lista = []
        for _, l in ativos[ativos["Data_Referencia"] == d].iterrows():
            lista.append({k: v for k, v in _registro(l.to_dict()).items() if k != "cnpj"})
        r = res[res["Data_Referencia"] == d]
        out.append({"data": d, "ativos": lista, "resultado": {k: v for k, v in _registro(r.iloc[-1].to_dict()).items() if k != "cnpj"}
                    if len(r) else {}})
    return out


def _anual(T, cnpj):
    so = lambda p: T[p][T[p]["cnpj"] == cnpj] if p in T else pd.DataFrame()
    partes = {"ativo_valor_contabil": "ativos", "ativo_adquirido": "adquiridos", "ativo_transacao": "transacoes",
              "complemento": "complemento", "distribuicao_cotistas": "cotistas", "prestador_servico": "prestadores",
              "processo": "processos"}
    datas = sorted(set().union(*[set(so(p).get("Data_Referencia", [])) for p in partes]))
    out = []
    for d in datas:
        o = {"data": d}
        for p, k in partes.items():
            df = so(p)
            if not len(df):
                continue
            ls = [{a: b for a, b in _registro(l.to_dict(), numeros=(p != "complemento")).items() if a != "cnpj"}
                  for _, l in df[df["Data_Referencia"] == d].iterrows()]
            ls = [x for x in ls if x]
            if ls:
                o[k] = ls[0] if p in ("complemento", "distribuicao_cotistas") else ls
        out.append(o)
    return out


def _documentos(cnpj):
    from pipeline.fundosnet import _listar, _sessao, BASE
    docs = _listar(_sessao(), cnpj)
    out = []
    for d in docs:
        out.append({"entrega": d.get("dataEntrega"), "referencia": d.get("dataReferencia"),
                    "categoria": (d.get("categoriaDocumento") or "").strip(), "tipo": (d.get("tipoDocumento") or "").strip(),
                    "especie": (d.get("especieDocumento") or "").strip(), "complemento": (d.get("informacoesAdicionais") or "").strip(),
                    "ativo": d.get("situacaoDocumento") == "A", "url": f"{BASE}exibirDocumento?id={d['id']}&cvm=true"})
    chave = lambda x: (x["entrega"] or "")[6:10] + (x["entrega"] or "")[3:5] + (x["entrega"] or "")[0:2] + (x["entrega"] or "")[11:]
    return sorted(out, key=chave, reverse=True)


def gerar():
    DIR_SAIDA.mkdir(parents=True, exist_ok=True)
    M, Tr, A = _tabelas("INF_MENSAL"), _tabelas("INF_TRIMESTRAL"), _tabelas("INF_ANUAL")
    res = {}
    for cnpj, nome in FUNDOS.items():
        o = {"cnpj": cnpj, "nome": nome, "gerado_em": date.today().isoformat(), "mensal": _mensal(M, cnpj),
             "trimestral": _trimestral(Tr, cnpj), "anual": _anual(A, cnpj)}
        try:
            o["documentos"] = _documentos(cnpj)
        except Exception as e:
            print(f"  Fundos.NET {cnpj}: {e!r}"[:200], flush=True)
            antigo = DIR_SAIDA / f"{cnpj}.json"
            o["documentos"] = json.loads(antigo.read_text(encoding="utf-8")).get("documentos", []) if antigo.exists() else []
        (DIR_SAIDA / f"{cnpj}.json").write_text(json.dumps(o, ensure_ascii=False), encoding="utf-8")
        res[nome] = {"meses": len(o["mensal"]["meses"]), "trimestres": len(o["trimestral"]), "anos": len(o["anual"]),
                     "documentos": len(o["documentos"])}
    return res


if __name__ == "__main__":
    print(json.dumps(gerar(), ensure_ascii=False))
