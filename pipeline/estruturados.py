"""
Produtos → Fundos estruturados: pesquisa ampla de todas as classes de FII, FIDC, FIP e Fiagro registradas na CVM,
só com os dados abertos da CVM (https://dados.cvm.gov.br). Os documentos do Fundos.NET entram numa etapa seguinte.

Fontes (todas em "planilhão": um arquivo com todos os fundos por mês ou por ano):
- Cadastro (FI/CAD/DADOS/registro_fundo_classe.zip): nome, gestor, administrador, situação, público-alvo.
- FII: informe mensal (FII/DOC/INF_MENSAL, um ZIP por ano: geral, complemento e ativo/passivo).
  Categoria = segmento de atuação; também tipo de gestão e mandato (vazio desde 2026).
- FIDC: informe mensal (FIDC/DOC/INF_MENSAL, um ZIP por mês, tabelas I a X).
  Categoria = setor predominante da carteira de direitos creditórios (tabela II).
  Inadimplência = créditos vencidos e não pagos / direitos creditórios; subordinação = cotas não sênior / total de cotas.
- FIP: informe quadrimestral (FIP/DOC/INF_QUADRIMESTRAL, um CSV por ano). A CVM não informa a categoria:
  ela sai da denominação (multiestratégia, capital semente, empresas emergentes, infraestrutura, PD&I).
- Fiagro: informe mensal (FIAGRO/DOC/INF_MENSAL, um ZIP por mês). Categoria pelo ativo predominante
  (participações → Fiagro-FIP; créditos e títulos do agronegócio → Fiagro-FIDC; imóveis rurais → Fiagro-FII).
- Documentos eventuais e entregas (FI/DOC/EVENTUAL e FI/DOC/ENTREGA) e mudanças de cadastro, como nos fundos em geral.

Saída (gzip): site/dados/estruturados/indice.json.gz e site/dados/estruturados/f/{000-999}.json.gz
Uso: py -m pipeline.estruturados
"""

import json
import re
import unicodedata
from datetime import date, datetime

import numpy as np
import pandas as pd

from pipeline import DIR_DADOS_SITE
from pipeline import banco
from pipeline.fundos import (BASE, CAMPOS_CLASSE, CAMPOS_FUNDO, FUSO_BR, SITUACOES, _baixar, _documentos, _digitos, _entregas,
                             _gravar_gz, _horas_mes, _ler, _limpo, _meses, _mudancas_cadastro, _numero, _registro_sem_vazios)

DADOS = "https://dados.cvm.gov.br/dados"
DIR_SAIDA = DIR_DADOS_SITE / "estruturados"
TIPOS = {"Classes de Cotas de Fundos FII": "fii", "Classes de Cotas de Fundos FIDC": "fidc", "Classes de Cotas de Fundos FIP": "fip",
         "Classes de Cotas de Fundos FIP (FMIEE)": "fip", "Classes de Cotas de Fundos FIAGRO": "fiagro"}
MESES_SERIE = 24


def _sem_acento(s):
    return unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().upper()


def _ultima_versao(df, cnpj, data):
    if "Versao" in df.columns or "VERSAO" in df.columns:
        v = "Versao" if "Versao" in df.columns else "VERSAO"
        df = df.assign(_v=_numero(df[v])).sort_values("_v")
    return df.drop_duplicates([cnpj, data], keep="last")


def _serie(df, data, campos, meses):
    """{campo: [valores alinhados a meses]} a partir de linhas de um fundo com coluna de data AAAA-MM-DD."""
    g = df.assign(_m=df[data].str[:7]).drop_duplicates("_m", keep="last").set_index("_m").reindex(meses)
    return {k: [None if pd.isna(x) else _limpo(float(x)) for x in _numero(g[c])] for k, c in campos.items()}


def _ultimo(xs):
    return next((x for x in reversed(xs or []) if x is not None), None)


def _acum(rs):
    """Rentabilidade acumulada de uma lista de rentabilidades mensais (fração); None se faltar algum mês."""
    rs = [r for r in rs if r is not None]
    return float(np.prod([1 + r for r in rs]) - 1) if rs else None


# ---------------- cadastro ----------------
def _cadastro():
    partes = _ler(_baixar(f"{BASE}/CAD/DADOS/registro_fundo_classe.zip", 20))
    fundo = next(v for k, v in partes.items() if "registro_fundo" in k)
    classe = next(v for k, v in partes.items() if "registro_classe" in k)
    classe = classe[classe["Tipo_Classe"].isin(TIPOS) & classe["Situacao"].isin(SITUACOES)].copy()
    classe["cnpj"] = _digitos(classe["CNPJ_Classe"])
    classe["tipo"] = classe["Tipo_Classe"].map(TIPOS)
    fundo = fundo.rename(columns={c: f"F_{c}" for c in fundo.columns})
    return classe.merge(fundo, left_on="ID_Registro_Fundo", right_on="F_ID_Registro_Fundo", how="left").drop_duplicates("cnpj")


# ---------------- FII ----------------
COMPOSICAO_FII = ["Imoveis_Renda_Acabados", "Imoveis_Renda_Construcao", "Imoveis_Venda_Acabados", "Imoveis_Venda_Construcao", "Terrenos",
                  "Outros_Direitos_Reais", "CRI_CRA", "LCI_LCA", "LIG", "Letras_Hipotecarias", "FII", "FIP", "FDIC", "Fundo_Acoes",
                  "Outras_Cotas_FI", "Acoes", "Debentures", "Acoes_Sociedades_Atividades_FII", "Cotas_Sociedades_Atividades_FII", "CEPAC",
                  "Titulos_Publicos", "Titulos_Privados", "Fundos_Renda_Fixa", "Disponibilidades", "Outros_Valores_Mobliarios"]


INICIO_FII = 2016   # série do informe mensal de FII desde 2016 (pedido do usuário; dados no banco da 4UM)


def _fii(cnpjs, meses):
    ano = date.today().year
    # série própria dos FIIs, mais longa que a dos demais estruturados: vai junto no arquivo (serie["meses"])
    meses = [f"{a}-{m:02d}" for a in range(INICIO_FII, ano + 1) for m in range(1, 13) if f"{a}-{m:02d}" <= date.today().strftime("%Y-%m")]
    geral, comp, ativo = [], [], []
    for a in range(INICIO_FII, ano + 1):
        try:
            arq = _baixar(f"{DADOS}/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_{a}.zip", 20 if a == ano else 24 * 7 if a == ano - 1 else None)
        except FileNotFoundError:
            continue
        for n, df in _ler(arq).items():
            # informes antigos (antes da Resolução 175) usam CNPJ_Fundo e Nome_Fundo
            df = df.rename(columns={"CNPJ_Fundo": "CNPJ_Fundo_Classe", "Nome_Fundo": "Nome_Fundo_Classe"})
            df["cnpj"] = _digitos(df["CNPJ_Fundo_Classe"])
            df = df[df["cnpj"].isin(cnpjs)]
            (geral if "geral" in n else comp if "complemento" in n else ativo).append(df)
    geral = _ultima_versao(pd.concat(geral), "cnpj", "Data_Referencia").sort_values("Data_Referencia")
    comp = _ultima_versao(pd.concat(comp), "cnpj", "Data_Referencia").sort_values("Data_Referencia")
    ativo = _ultima_versao(pd.concat(ativo), "cnpj", "Data_Referencia").sort_values("Data_Referencia")
    out = {}
    for c, g in geral.groupby("cnpj"):
        u = g.iloc[-1]
        out[c] = {"categoria": _limpo(u.get("Segmento_Atuacao")) or "Não informado",
                  "geral": _registro_sem_vazios(u, fora=("cnpj", "CNPJ_Fundo_Classe", "Versao", "Logradouro", "Numero", "Complemento",
                                                         "Bairro", "CEP", "Telefone1", "Telefone2", "Telefone3"))}
    for c, g in comp.groupby("cnpj"):
        s = _serie(g, "Data_Referencia", {"pl": "Patrimonio_Liquido", "vp": "Valor_Patrimonial_Cotas", "cotistas": "Total_Numero_Cotistas",
                                         "rent": "Percentual_Rentabilidade_Efetiva_Mes", "rent_pat": "Percentual_Rentabilidade_Patrimonial_Mes",
                                         "dy": "Percentual_Dividend_Yield_Mes", "amort": "Percentual_Amortizacao_Cotas_Mes"}, meses)
        u = g.iloc[-1]
        o = out.setdefault(c, {"categoria": "Não informado"})
        o["serie"] = {**s, "meses": meses}
        o["ref"] = _limpo(u["Data_Referencia"])
        o["cotistas_tipo"] = {k.replace("Numero_Cotistas_", ""): _limpo(_numero(pd.Series([u[k]])).iloc[0])
                              for k in g.columns if k.startswith("Numero_Cotistas_") and _numero(pd.Series([u[k]])).iloc[0] > 0}
        o["despesas"] = {k: _limpo(u.get(k)) for k in ("Percentual_Despesas_Taxa_Administracao", "Percentual_Despesas_Agente_Custodiante")}
        # o informe sai com cerca de um mês de atraso: os indicadores usam os 12 últimos meses informados
        n = max((i for i, x in enumerate(s["pl"]) if x is not None), default=len(meses) - 1) + 1
        ult = s["rent"][max(0, n - 12):n]
        dys = [x for x in s["dy"][max(0, n - 12):n] if x is not None]
        o["m"] = {"pl": _ultimo(s["pl"]), "cotistas": _ultimo(s["cotistas"]), "vp": _ultimo(s["vp"]),
                  "rent12": _acum(ult), "dy12": sum(dys) if dys else None}
    for c, g in ativo.groupby("cnpj"):
        u = g.iloc[-1]
        comp_ = [[k.replace("_", " "), _limpo(float(_numero(pd.Series([u.get(k)])).iloc[0]))] for k in COMPOSICAO_FII if k in u
                 and _numero(pd.Series([u.get(k)])).iloc[0] > 0]
        out.setdefault(c, {"categoria": "Não informado"})["composicao"] = sorted(comp_, key=lambda x: -x[1])
        out[c]["ativo_passivo"] = _registro_sem_vazios(u, fora=("cnpj", "CNPJ_Fundo_Classe", "Versao", "Data_Referencia"))
    _fii_imoveis(cnpjs, out)
    for c, tx in banco.taxas_anbima(list(out)).items():   # taxa vigente do cadastro ANBIMA (banco da 4UM)
        out[c]["anbima"] = tx
    return out


def _fii_imoveis(cnpjs, out):
    """Imóveis e inquilinos do informe trimestral mais recente de cada FII (área, vacância, inadimplência, % das receitas)."""
    ano = date.today().year
    imov, inq = [], []
    for a in (ano - 1, ano):
        try:
            arq = _baixar(f"{DADOS}/FII/DOC/INF_TRIMESTRAL/DADOS/inf_trimestral_fii_{a}.zip", 20 if a == ano else 24 * 7)
        except FileNotFoundError:
            continue
        for n, df in _ler(arq).items():
            if re.search(r"_imovel_\d{4}\.csv$", n) or n.endswith(f"inquilino_{a}.csv"):
                df["cnpj"] = _digitos(df["CNPJ_Fundo_Classe"])
                (imov if "_imovel_" in n else inq).append(df[df["cnpj"].isin(cnpjs)])
    if not imov:
        return
    imov = pd.concat(imov)
    imov["Versao"] = pd.to_numeric(imov["Versao"], errors="coerce")
    ult = imov.groupby("cnpj")["Data_Referencia"].transform("max")
    imov = imov[imov["Data_Referencia"] == ult]
    imov = imov[imov["Versao"] == imov.groupby("cnpj")["Versao"].transform("max")]
    imov = imov[imov["Classe"].fillna("").str.strip().ne("")]   # linhas sem classe repetem imóveis já listados
    num = lambda v: _limpo(float(_numero(pd.Series([v])).iloc[0])) if str(v or "").strip() not in ("", "-") else None   # noqa: E731
    for c, g in imov.groupby("cnpj"):
        if c not in out:
            continue
        lista = [[_limpo(r.Nome_Imovel), _limpo(r.Classe), num(r.Area), num(r.Percentual_Vacancia), num(r.Percentual_Inadimplencia),
                  num(r.Percentual_Receitas_FII)] for r in g.itertuples()]
        lista.sort(key=lambda x: -(x[5] or 0))
        out[c]["imoveis"] = {"ref": _limpo(g["Data_Referencia"].iloc[0]), "lista": lista[:40], "n": len(lista)}
    if inq:
        inq = pd.concat(inq)
        inq = inq[inq["Data_Referencia"] == inq.groupby("cnpj")["Data_Referencia"].transform("max")]
        inq["p"] = _numero(inq["Percentual_Receitas_FII"])
        inq = inq[inq["Setor_Atuacao"].fillna("-").str.strip().ne("-")]
        for c, g in inq.groupby("cnpj"):
            if c in out and "imoveis" in out[c]:
                s = g.groupby("Setor_Atuacao")["p"].sum().sort_values(ascending=False)
                out[c]["imoveis"]["setores"] = [[_limpo(k), _limpo(float(v))] for k, v in s.head(8).items() if v > 0]


# ---------------- FIDC ----------------
SETORES_FIDC = {"TAB_II_A_VL_INDUST": "Industrial", "TAB_II_B_VL_IMOBIL": "Imobiliário", "TAB_II_C_VL_COMERC": "Comercial",
                "TAB_II_D_VL_SERV": "Serviços", "TAB_II_E_VL_AGRONEG": "Agronegócio", "TAB_II_F_VL_FINANC": "Financeiro",
                "TAB_II_G_VL_CREDITO": "Cartão de crédito", "TAB_II_H_VL_FACTOR": "Factoring", "TAB_II_I_VL_SETOR_PUBLICO": "Setor público",
                "TAB_II_J_VL_JUDICIAL": "Ações judiciais", "TAB_II_K_VL_MARCA": "Propriedade intelectual"}
SUB_SETORES_FIDC = {"TAB_II_C2_VL_VAREJO": "Varejo", "TAB_II_C3_VL_ARREND": "Arrendamento", "TAB_II_D2_VL_SERV_PUBLICO": "Serviços públicos",
                    "TAB_II_D3_VL_SERV_EDUC": "Educacionais", "TAB_II_D4_VL_ENTRET": "Entretenimento", "TAB_II_F1_VL_CRED_PESSOA": "Crédito pessoal",
                    "TAB_II_F2_VL_CRED_PESSOA_CONSIG": "Consignado", "TAB_II_F3_VL_CRED_CORP": "Crédito corporativo",
                    "TAB_II_F4_VL_MIDMARKET": "Middle market", "TAB_II_F5_VL_VEICULO": "Veículos", "TAB_II_F6_VL_IMOBIL_EMPRESA": "Imobiliário empresarial",
                    "TAB_II_F7_VL_IMOBIL_RESID": "Imobiliário residencial", "TAB_II_I1_VL_PRECAT": "Precatórios", "TAB_II_I2_VL_TRIBUT": "Créditos tributários",
                    "TAB_II_I3_VL_ROYALTIES": "Royalties"}


TABELAS_UMA_LINHA = {"I", "II", "III", "IV", "V", "VI", "VII", "IX", "X", "X_1_1", "X_5", "X_7"}  # as demais têm uma linha por classe/série


def _fidc_mes(am, cnpjs):
    arq = _baixar(f"{DADOS}/FIDC/DOC/INF_MENSAL/DADOS/inf_mensal_fidc_{am}.zip", _horas_mes(am))
    t = {}
    for n, df in _ler(arq).items():
        m = re.search(r"tab_([IVX_0-9]+)_\d{6}", n)
        if m:
            df["cnpj"] = _digitos(df["CNPJ_FUNDO_CLASSE"])
            df = df[df["cnpj"].isin(cnpjs)]
            if m.group(1) in TABELAS_UMA_LINHA:   # fundo e classe com o mesmo CNPJ: fica a linha da classe
                df = df.sort_values("TP_FUNDO_CLASSE").drop_duplicates("cnpj", keep="first")
            t[m.group(1)] = df
    return t


def _fidc(cnpjs, meses):
    out, hist, subcl, idsub = {}, {}, {}, {}
    try:   # data de início de cada subclasse (registro de fundos, classes e subclasses da CVM)
        reg = next(v for k, v in _ler(_baixar(f"{BASE}/CAD/DADOS/registro_fundo_classe.zip", 20)).items() if "subclasse" in k)
        inicio_sub = dict(zip(reg["ID_Subclasse"], reg["Data_Inicio"].fillna(reg["Data_Constituicao"])))
    except Exception:   # noqa: BLE001
        inicio_sub = {}
    ams = sorted(_meses(MESES_SERIE + 1))
    ultimo = None
    for am in ams:
        try:
            t = _fidc_mes(am, cnpjs)
        except FileNotFoundError:
            continue
        ultimo = (am, t)
        mes = f"{am[:4]}-{am[4:]}"
        I = t["I"].set_index("cnpj")
        dc = _numero(I["TAB_I2A_VL_DIRCRED_RISCO"]).fillna(0) + _numero(I["TAB_I2B_VL_DIRCRED_SEM_RISCO"]).fillna(0)
        venc = _numero(I["TAB_I2A2_VL_CRED_VENC_INAD"]).fillna(0) + _numero(I["TAB_I2B2_VL_CRED_VENC_INAD"]).fillna(0)
        pl = _numero(t["IV"].set_index("cnpj")["TAB_IV_A_VL_PL"])
        cotas = t["X_2"].assign(v=_numero(t["X_2"]["TAB_X_QT_COTA"]) * _numero(t["X_2"]["TAB_X_VL_COTA"]),
                                senior=t["X_2"]["TAB_X_CLASSE_SERIE"].map(_sem_acento).str.contains("SENIOR"))
        tot = cotas.groupby("cnpj")["v"].sum()
        # subordinação por nível: sênior protegida por mezanino + júnior; mezanino protegida pela júnior (ambas em % do total de cotas)
        cotas["tipo"] = cotas["TAB_X_CLASSE_SERIE"].map(_sem_acento).map(lambda x: "mez" if "MEZ" in x else "sen" if "SENIOR" in x else "sub")
        so_jun = cotas[cotas["tipo"] == "sub"].groupby("cnpj")["v"].sum()
        tem_mez = set(cotas.loc[cotas["tipo"] == "mez", "cnpj"])
        # concentração de cedentes (tabela I: % dos direitos creditórios de cada um dos 9 maiores)
        def _conc(row):
            for g in ("I2A12", "I2B12"):
                ps = sorted([float(v) for v in _numero(pd.Series([row.get(f"TAB_{g}_PR_CEDENTE_{i}") for i in range(1, 10)])).dropna() if v > 0], reverse=True)
                if ps:
                    return ps[0] / 100, sum(ps[:5]) / 100, sum(ps[:9]) / 100
            return None, None, None
        conc = {c: _conc(row) for c, row in I.iterrows()}
        # inadimplentes por faixa de atraso (tabelas V e VI, bloco B), em % dos direitos creditórios
        FAIXAS = {"30": "a30", "60": "a90", "90": "a90", "120": "a180", "150": "a180", "180": "a180", "360": "a360", "720": "amais", "1080": "amais", "MAIOR_1080": "amais"}
        atraso = {}
        for tb in ("V", "VI"):
            if tb in t:
                for rr in t[tb].to_dict("records"):
                    for k, v in rr.items():
                        if "_VL_INAD_" in k:
                            fx = FAIXAS.get(k.split("_VL_INAD_")[1])
                            x = _numero(pd.Series([v])).iloc[0]
                            if fx and pd.notna(x):
                                atraso.setdefault(rr["cnpj"], {}).setdefault(fx, 0.0)
                                atraso[rr["cnpj"]][fx] += float(x)
        nao_sen = cotas[~cotas["senior"]].groupby("cnpj")["v"].sum()
        rent = t["X_3"].assign(senior=t["X_3"]["TAB_X_CLASSE_SERIE"].map(_sem_acento).str.contains("SENIOR"), r=_numero(t["X_3"]["TAB_X_VL_RENTAB_MES"]))
        # séries sênior já resgatadas informam rentabilidade 0: vale a mediana das séries com rentabilidade no mês
        rent_sen = rent[rent["senior"] & rent["r"].fillna(0).ne(0)].groupby("cnpj")["r"].median()
        cotst = _numero(t["X_1"]["TAB_X_NR_COTST"]).groupby(t["X_1"]["cnpj"]).sum() if "X_1" in t else pd.Series(dtype=float)
        # rentabilidade por tipo de cota (mediana das séries com rentabilidade no mês)
        rent["tipo"] = rent["TAB_X_CLASSE_SERIE"].map(_sem_acento).map(lambda x: "mez" if "MEZ" in x else "sen" if "SENIOR" in x else "sub")
        rent_tipo = rent[rent["r"].fillna(0).ne(0)].groupby(["cnpj", "tipo"])["r"].median()
        if "X_1" in t and "ID_SUBCLASSE" in t["X_1"]:   # série -> subclasse registrada na CVM (para achar a mais antiga)
            for rr in t["X_1"].dropna(subset=["ID_SUBCLASSE"]).itertuples():
                idsub.setdefault(rr.cnpj, {})[str(rr.TAB_X_CLASSE_SERIE).strip()] = rr.ID_SUBCLASSE
        for rr in rent[rent["tipo"] == "sub"].itertuples():   # rentabilidade de cada cota subordinada, pelo nome da série
            if pd.notna(rr.r):
                subcl.setdefault(rr.cnpj, {}).setdefault(mes, {})[str(rr.TAB_X_CLASSE_SERIE).strip()] = float(rr.r) / 100
        # movimento das cotas no mês (tabela X_4): captações, resgates pagos e amortizações
        mov = pd.Series(dtype=float)
        if "X_4" in t:
            x4 = t["X_4"].assign(op=t["X_4"]["TAB_X_TP_OPER"].map(_sem_acento), v=_numero(t["X_4"]["TAB_X_VL_TOTAL"]))
            x4["k"] = x4["op"].map(lambda o: "capt" if "CAPTA" in o else "resg" if "RESGATES NO" in o else "amort" if "AMORTIZ" in o else None)
            mov = x4.dropna(subset=["k"]).groupby(["cnpj", "k"])["v"].sum()
        for c in I.index:
            h = hist.setdefault(c, {})
            h[mes] = {"pl": pl.get(c), "cotistas": cotst.get(c), "dc": float(dc.get(c, 0)) or None, "inad": float(venc.get(c, 0) / dc[c]) if dc.get(c) else None,
                      "sub": float(nao_sen.get(c, 0) / tot[c]) if tot.get(c) else None,
                      "sub_mez": float(so_jun.get(c, 0) / tot[c]) if tot.get(c) and c in tem_mez else None,
                      **{f"atr_{fx}": (atraso.get(c, {}).get(fx, 0.0) / dc[c] if dc.get(c) and c in atraso else None) for fx in ("a30", "a90", "a180", "a360", "amais")},
                      "ced1": conc.get(c, (None,) * 3)[0], "ced5": conc.get(c, (None,) * 3)[1], "ced9": conc.get(c, (None,) * 3)[2],
                      "rent_sen": float(rent_sen[c]) / 100 if c in rent_sen.index and pd.notna(rent_sen[c]) else None,
                      **{f"rent_{k}": (float(rent_tipo[(c, k)]) / 100 if (c, k) in rent_tipo.index else None) for k in ("mez", "sub")},
                      **{k: (float(mov[(c, k)]) if (c, k) in mov.index else None) for k in ("capt", "resg", "amort")}}
    rot = meses

    def _junior(c, sc):
        """Cota de referência do FIDC: a subordinada (não mezanino); com mais de uma, a mais antiga —
        pela data de início da subclasse na CVM; sem ela, a que aparece primeiro nos informes; empate, o menor número."""
        nomes = {x for d in sc.values() for x in d}
        if len(nomes) <= 1:
            return next(iter(nomes), None)
        primeira = {x: min(m for m, d in sc.items() if x in d) for x in nomes}
        ids = idsub.get(c, {})
        num = lambda x: int(re.search(r"(\d+)", x).group(1)) if re.search(r"(\d+)", x) else 999   # noqa: E731
        return min(nomes, key=lambda x: (inicio_sub.get(ids.get(x)) or "9999", primeira[x], num(x), x))

    for c, h in hist.items():
        s = {k: [_limpo(h.get(m, {}).get(k)) for m in rot] for k in ("pl", "cotistas", "dc", "inad", "sub", "sub_mez", "atr_a30", "atr_a90", "atr_a180", "atr_a360", "atr_amais", "ced1", "ced5", "ced9", "rent_sen", "rent_mez", "rent_sub", "capt", "resg", "amort")}
        sc = subcl.get(c, {})
        jr = _junior(c, sc)
        s["rent_jun"] = [_limpo(sc.get(m, {}).get(jr)) for m in rot] if jr else [None] * len(rot)
        n = max((i for i, x in enumerate(s["pl"]) if x is not None), default=len(rot) - 1) + 1
        out[c] = {"serie": s, "m": {"pl": _ultimo(s["pl"]), "cotistas": _ultimo(s["cotistas"]), "inad": _ultimo(s["inad"]),
                                    "sub": _ultimo(s["sub"]), "rent12": _acum(s["rent_jun"][max(0, n - 12):n]), "cota_jun": jr}}
    if ultimo:
        am, t = ultimo
        II = t["II"].set_index("cnpj")
        I = t["I"].set_index("cnpj")
        for c in II.index:
            r = II.loc[c]
            setores = sorted([[n, float(_numero(pd.Series([r[k]])).iloc[0] or 0)] for k, n in SETORES_FIDC.items() if k in r], key=lambda x: -x[1])
            sub = sorted([[n, float(_numero(pd.Series([r[k]])).iloc[0] or 0)] for k, n in SUB_SETORES_FIDC.items() if k in r], key=lambda x: -x[1])
            o = out.setdefault(c, {})
            o["categoria"] = setores[0][0] if setores and setores[0][1] > 0 else "Sem carteira de direitos creditórios"
            o["setores"] = [x for x in setores if x[1] > 0]
            o["subsetores"] = [x for x in sub if x[1] > 0]
            o["ref"] = f"{am[:4]}-{am[4:]}-01"
        if "V" in t:   # direitos creditórios a vencer por prazo
            for rr in t["V"].to_dict("records"):
                pr = [[k.split("PRAZO_VENC_")[1], _limpo(float(_numero(pd.Series([rr[k]])).iloc[0] or 0))] for k in rr if "_VL_PRAZO_VENC_" in k]
                if any(v for _, v in pr):
                    out.setdefault(rr["cnpj"], {})["prazos"] = pr
        for c in I.index:
            r = I.loc[c]
            ced = [[r.get(f"TAB_I2A12_CPF_CNPJ_CEDENTE_{i}"), _limpo(_numero(pd.Series([r.get(f"TAB_I2A12_PR_CEDENTE_{i}")])).iloc[0])]
                   for i in range(1, 10) if pd.notna(r.get(f"TAB_I2A12_CPF_CNPJ_CEDENTE_{i}"))]
            o = out.setdefault(c, {"categoria": "Sem carteira de direitos creditórios"})
            o["cedentes"] = ced
            o["geral"] = {k: _limpo(r.get(k)) for k in ("CLASSE_UNICA", "ADMIN", "CLASSE", "CONDOM", "FUNDO_EXCLUSIVO", "PRAZO_CONVERSAO_COTA",
                                                         "TP_PRAZO_CONVERSAO_COTA", "PRAZO_PAGTO_RESGATE", "TP_PRAZO_PAGTO_RESGATE")}
        for chave, tab in (("liquidez", "X_5"), ("rating", "X"), ("garantias", "X_7"), ("cotistas", "X_1_1")):
            if tab in t:
                for r in t[tab].to_dict("records"):
                    out.setdefault(r["cnpj"], {"categoria": "Sem carteira de direitos creditórios"})[chave] = _registro_sem_vazios(
                        r, fora=("cnpj", "TP_FUNDO_CLASSE", "CNPJ_FUNDO_CLASSE", "DENOM_SOCIAL", "DT_COMPTC"))
        if "X_2" in t:
            for c, g in t["X_2"].groupby("cnpj"):
                rr = t["X_3"][t["X_3"]["cnpj"] == c].set_index("TAB_X_CLASSE_SERIE")["TAB_X_VL_RENTAB_MES"] if "X_3" in t else pd.Series(dtype=str)
                out.setdefault(c, {})["classes"] = [[_limpo(x.TAB_X_CLASSE_SERIE), _limpo(_numero(pd.Series([x.TAB_X_QT_COTA])).iloc[0]),
                                                     _limpo(_numero(pd.Series([x.TAB_X_VL_COTA])).iloc[0]), _limpo(_numero(pd.Series([rr.get(x.TAB_X_CLASSE_SERIE)])).iloc[0])]
                                                    for x in g.itertuples()]
    for c, tx in banco.taxas_anbima(list(out)).items():   # taxa vigente do cadastro ANBIMA (banco da 4UM)
        out[c]["anbima"] = tx
    return out


# ---------------- FIP ----------------
CATEGORIAS_FIP = [("MULTIESTRAT", "Multiestratégia"), ("CAPITAL SEMENTE", "Capital semente"), ("EMPRESAS EMERGENTES", "Empresas emergentes"),
                  ("INFRAESTRUTURA", "Infraestrutura (FIP-IE)"), (r"\bFIP[- ]IE\b", "Infraestrutura (FIP-IE)"), ("PD&I", "PD&I"),
                  ("PRODUCAO ECONOMICA INTENSIVA", "PD&I"), ("CADEIAS PRODUTIVAS AGROINDUSTRIAIS", "Fiagro")]


def _categoria_fip(nome):
    n = _sem_acento(nome)
    return next((c for p, c in CATEGORIAS_FIP if re.search(p, n)), "Não informada na denominação")


def _fip(cnpjs, meses_):
    ano = date.today().year
    partes = []
    for a in range(2017, ano + 1):   # histórico desde 2017 (informe quadrimestral é leve; vem do banco da 4UM)
        try:
            partes.append(next(iter(_ler(_baixar(f"{DADOS}/FIP/DOC/INF_QUADRIMESTRAL/DADOS/inf_quadrimestral_fip_{a}.csv",
                                                 20 if a == ano else 24 * 7 if a == ano - 1 else None)).values())))
        except FileNotFoundError:
            continue
    df = pd.concat(partes, ignore_index=True)
    df["cnpj"] = _digitos(df["CNPJ_FUNDO_CLASSE"])
    df = df[df["cnpj"].isin(cnpjs)].sort_values("DT_COMPTC")
    out = {}
    for c, g in df.groupby("cnpj"):
        por_data = g.drop_duplicates("DT_COMPTC", keep="last")
        datas = por_data["DT_COMPTC"].tolist()
        u = por_data.iloc[-1]
        ult = g[g["DT_COMPTC"] == u["DT_COMPTC"]]
        comprom, integr = _numero(pd.Series([u["VL_CAP_COMPROM"]])).iloc[0], _numero(pd.Series([u["VL_CAP_INTEGR"]])).iloc[0]
        out[c] = {"ref": _limpo(u["DT_COMPTC"]),
                  "serie_q": {"datas": datas, "pl": [_limpo(x) for x in _numero(por_data["VL_PATRIM_LIQ"])],
                              "comprom": [_limpo(x) for x in _numero(por_data["VL_CAP_COMPROM"])],
                              "integr": [_limpo(x) for x in _numero(por_data["VL_CAP_INTEGR"])],
                              "subscr": [_limpo(x) for x in _numero(por_data["VL_CAP_SUBSCR"])],
                              "vp": [_limpo(x) for x in _numero(por_data["VL_PATRIM_COTA"])],
                              "cotas": [_limpo(x) for x in _numero(por_data["QT_COTA"])],
                              "cotistas": [_limpo(x) for x in _numero(por_data["NR_TOTAL_COTST_SUBSCR"])]},
                  "classes": [[_limpo(x.CLASSE_COTA), _limpo(_numero(pd.Series([x.NR_COTST_SUBSCR_CLASSE])).iloc[0]),
                               _limpo(_numero(pd.Series([x.QT_COTA_INTEGR_CLASSE])).iloc[0]), _limpo(_numero(pd.Series([x.VL_QUOTA_CLASSE])).iloc[0]),
                               _limpo(x.DIREITO_POLIT_CLASSE), _limpo(x.DIREITO_ECON_CLASSE)] for x in ult.itertuples()],
                  "cotistas_tipo": {k.replace("NR_COTST_SUBSCR_", ""): [_limpo(float(u[k])), _limpo(_numero(pd.Series([u.get(k.replace("NR_COTST", "PR_COTA"))])).iloc[0])]
                                    for k in g.columns if k.startswith("NR_COTST_SUBSCR_") and k != "NR_COTST_SUBSCR_CLASSE" and (_numero(pd.Series([u[k]])).iloc[0] or 0) > 0},
                  "geral": {k: _limpo(u.get(k)) for k in ("ENTID_INVEST", "PUBLICO_ALVO")},
                  "m": {"pl": _limpo(_numero(pd.Series([u["VL_PATRIM_LIQ"]])).iloc[0]), "comprom": _limpo(comprom),
                        "integr_pct": _limpo(integr / comprom) if comprom else None, "integr": _limpo(integr),
                        "subscr": _limpo(_numero(pd.Series([u["VL_CAP_SUBSCR"]])).iloc[0]), "vp": _limpo(_numero(pd.Series([u["VL_PATRIM_COTA"]])).iloc[0]),
                        "cotistas": _limpo(_numero(pd.Series([u["NR_TOTAL_COTST_SUBSCR"]])).iloc[0])}}
    for c, tx in banco.taxas_anbima(list(out)).items():   # taxa vigente do cadastro ANBIMA (banco da 4UM)
        out[c]["anbima"] = tx
    return out


# ---------------- Fiagro ----------------
COMPOSICAO_FIAGRO = ["Imoveis_Rurais", "Participacoes_Societarias", "Acoes_Certificados_Deposito", "Debentures", "Notas_Comerciais", "CPR_Financeira",
                     "CPR_Fisica", "CDCA", "CDA_WA", "Outros_Titulos_Credito_Agronegocio", "Direitos_Creditorios_Agronegocio",
                     "Direitos_Creditorios_Imoveis_Rurais", "Demais_Direitos_Creditorios", "CRA", "CRI", "Outros_Titulos_Securitizacao", "LCA", "LCI",
                     "FIF", "FIDC", "FII", "FIP", "FIIM", "FIAGRO", "Fundos_Renda_Fixa", "Titulos_Renda_Fixa", "Creditos_Carbono_Agronegocio"]
GRUPO_FIAGRO = {"Imoveis_Rurais": "Fiagro-FII (imóveis rurais)", "FII": "Fiagro-FII (imóveis rurais)", "Direitos_Creditorios_Imoveis_Rurais": "Fiagro-FII (imóveis rurais)",
                "Participacoes_Societarias": "Fiagro-FIP (participações)", "Acoes_Certificados_Deposito": "Fiagro-FIP (participações)", "FIP": "Fiagro-FIP (participações)"}


FAIXAS_FIAGRO = {"Vencidos_Ate30Dias": "a30", "Vencidos_31a60Dias": "a90", "Vencidos_61a90Dias": "a90", "Vencidos_91a120Dias": "a180",
                 "Vencidos_121a180Dias": "a180", "Vencidos_181a360Dias": "a360", "Vencidos_361a720Dias": "amais", "Vencidos_721a1080Dias": "amais",
                 "Vencidos_Acima1080Dias": "amais"}


def _fiagro_atraso(r):
    """Títulos vencidos por faixa de atraso, em % dos ativos com prazo de vencimento (informe mensal de Fiagro)."""
    tot = _numero(pd.Series([r.get("Total_Ativos_Prazo_Vencimento")])).iloc[0]
    if not tot or pd.isna(tot):
        return {}
    out = {}
    for k, fx in FAIXAS_FIAGRO.items():
        v = _numero(pd.Series([r.get(k)])).iloc[0]
        out[f"atr_{fx}"] = out.get(f"atr_{fx}", 0.0) + (float(v) if pd.notna(v) else 0.0) / float(tot)
    return out


def _fiagro(cnpjs, meses):
    out, hist, ultimo = {}, {}, None
    for am in sorted(_meses(MESES_SERIE + 1)):
        try:
            partes = _ler(_baixar(f"{DADOS}/FIAGRO/DOC/INF_MENSAL/DADOS/inf_mensal_fiagro_{am}.zip", _horas_mes(am)))
        except FileNotFoundError:
            continue
        df = next(v for k, v in partes.items() if "subclasse" not in k)
        df["cnpj"] = _digitos(df["CNPJ_Classe"])
        df = _ultima_versao(df[df["cnpj"].isin(cnpjs)], "cnpj", "Data_Referencia")
        ultimo = df
        for r in df.to_dict("records"):
            # a CVM publica rentabilidade e dividend yield do Fiagro em % (o FII vem em fração)
            hist.setdefault(r["cnpj"], {})[r["Data_Referencia"][:7]] = {
                "pl": _numero(pd.Series([r["Patrimonio_Liquido"]])).iloc[0], "vp": _numero(pd.Series([r["Valor_Patrimonial_Cotas"]])).iloc[0],
                "cotistas": _numero(pd.Series([r["Numero_Cotistas"]])).iloc[0],
                "rent": (_numero(pd.Series([r["Rentabilidade_Efetiva_Mes"]])).iloc[0] or 0) / 100,
                "dy": (_numero(pd.Series([r["Dividend_Yield_Mes"]])).iloc[0] or 0) / 100,
                **_fiagro_atraso(r)}
    for c, h in hist.items():
        s = {k: [_limpo(h.get(m, {}).get(k)) for m in meses] for k in ("pl", "vp", "cotistas", "rent", "dy", "atr_a30", "atr_a90", "atr_a180", "atr_a360", "atr_amais")}
        n = max((i for i, x in enumerate(s["pl"]) if x is not None), default=len(meses) - 1) + 1
        out[c] = {"serie": s, "m": {"pl": _ultimo(s["pl"]), "cotistas": _ultimo(s["cotistas"]), "vp": _ultimo(s["vp"]),
                                    "rent12": _acum(s["rent"][max(0, n - 12):n]), "dy12": sum(x for x in s["dy"][max(0, n - 12):n] if x is not None)}}
    if ultimo is not None:
        for r in ultimo.to_dict("records"):
            comp = sorted([[k.replace("_", " "), float(_numero(pd.Series([r.get(k)])).iloc[0])] for k in COMPOSICAO_FIAGRO
                           if k in r and (_numero(pd.Series([r.get(k)])).iloc[0] or 0) > 0], key=lambda x: -x[1])
            maior = next((k for k in COMPOSICAO_FIAGRO if comp and k.replace("_", " ") == comp[0][0]), None)
            o = out.setdefault(r["cnpj"], {})
            o["categoria"] = GRUPO_FIAGRO.get(maior, "Fiagro-FIDC (crédito do agronegócio)") if maior else "Sem carteira informada"
            o["composicao"] = comp
            o["ref"] = _limpo(r["Data_Referencia"])
            o["geral"] = _registro_sem_vazios(r, fora=("cnpj", "CNPJ_Classe", "Versao", "Data_Referencia") + tuple(COMPOSICAO_FIAGRO))
    for c, tx in banco.taxas_anbima(list(out)).items():   # taxa vigente do cadastro ANBIMA (banco da 4UM)
        out[c]["anbima"] = tx
    return out


# ---------------- montagem ----------------
COLUNAS = ["cnpj", "nome", "gestor", "tipo", "categoria", "publico", "exclusivo", "situacao", "pl", "cotistas", "a", "b"]
# "a" e "b": indicadores próprios de cada tipo, para a tabela da pesquisa
INDICADORES = {"fii": ("rent12", "dy12"), "fiagro": ("rent12", "dy12"), "fidc": ("inad", "sub"), "fip": ("comprom", "integr_pct")}


def gerar():
    classe = _cadastro()
    meses = [f"{m[:4]}-{m[4:]}" for m in sorted(_meses(MESES_SERIE))]
    avisos, dados = {}, {}
    for tipo, f in (("fii", _fii), ("fidc", _fidc), ("fip", _fip), ("fiagro", _fiagro)):
        cnpjs = set(classe.loc[classe["tipo"] == tipo, "cnpj"])
        print(f"  {tipo}: {len(cnpjs)} classes no cadastro", flush=True)
        try:
            dados[tipo] = f(cnpjs, meses)
        except Exception as e:   # um tipo que falhar não derruba os outros
            avisos[tipo] = repr(e)[:300]
            dados[tipo] = {}
    todos = set(classe["cnpj"])
    extra = {}
    try:
        extra["mudancas"] = _mudancas_cadastro(classe, "estruturados")
    except Exception as e:
        avisos["mudancas"] = repr(e)[:300]
        extra["mudancas"] = {}
    for nome, f in (("documentos", _documentos), ("entregas", _entregas)):
        try:
            extra[nome] = f(todos)
        except Exception as e:
            avisos[nome] = repr(e)[:300]
            extra[nome] = {}
    indice, grupos = [], {}
    for r in classe.to_dict("records"):
        c, tipo = r["cnpj"], r["tipo"]
        d = dados[tipo].get(c, {})
        if tipo == "fip":
            d.setdefault("categoria", _categoria_fip(r.get("Denominacao_Social")))
        m = d.get("m", {})
        ia, ib = INDICADORES[tipo]
        pl = m.get("pl") if m.get("pl") is not None else _limpo(_numero(pd.Series([r.get("Patrimonio_Liquido")])).iloc[0])
        indice.append([c, _limpo(r.get("Denominacao_Social")), _limpo(r.get("F_Gestor")), tipo, d.get("categoria") or "Não informado",
                       _limpo(r.get("Publico_Alvo")), _limpo(r.get("Exclusivo")), SITUACOES.get(r.get("Situacao")), pl, m.get("cotistas"),
                       _limpo(m.get(ia)), _limpo(m.get(ib))])
        det = {"tipo": tipo, "classe": {k: _limpo(r.get(k)) for k in CAMPOS_CLASSE}, "fundo": {k: _limpo(r.get(f"F_{k}")) for k in CAMPOS_FUNDO}, **d}
        for k in ("documentos", "entregas", "mudancas"):
            if c in extra[k]:
                det[k] = extra[k][c]
        grupos.setdefault(c[:3], {})[c] = det
    meta = {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"), "meses": meses, "avisos": avisos, "n": len(indice), "colunas": COLUNAS}
    for arq in (DIR_SAIDA / "f").glob("*.json.gz"):
        if arq.name[:3] not in grupos:
            arq.unlink()
    for prefixo, g in grupos.items():
        _gravar_gz(DIR_SAIDA / "f" / f"{prefixo}.json.gz", {"meta": {"meses": meses}, "fundos": g})
    _gravar_gz(DIR_SAIDA / "indice.json.gz", {"meta": meta, "fundos": indice})
    if avisos:
        raise RuntimeError(f"estruturados gerados, mas com partes faltando: {avisos}")
    return meta


if __name__ == "__main__":
    m = gerar()
    print(json.dumps({k: m[k] for k in ("n", "avisos", "gerado_em")}, ensure_ascii=False))
