"""
Modelos WM — carteiras-modelo dos Perfis I a V que a 4UM usa com os clientes do Wealth.

Fonte: DB_Wealth, tabelas WM.perfis_modelo (um registro por mês, mercado e perfil: desvio-padrão, retorno esperado e
duration da inflação) e WM.perfis_modelo_detalhe (peso e retorno esperado de cada classe, com a taxonomia 4UM).
Mercados: Onshore e Offshore (desde fev/2023) e Consolidado (abr/2022 a jan/2023, antes da separação).
Rodadas do otimizador por comitê quinzenal: schema alocacao (Onshore) e schema offshore (Offshore, desde dez/2026).

O banco fica na rede interna (VPN) e só abre com o login do Windows de quem roda (o mesmo de pipeline.comite_4um).
O arquivo vai só para site/dados/modelos.json, que não é versionado: a aba Modelos aparece no app local
(servidor_local.py) e não no site publicado, porque a carteira-modelo é informação interna da 4UM.

Uso (na raiz do repositório, com a VPN ligada):
    py -m pipeline.modelos_4um
"""

import json
import sys
from datetime import datetime

import pandas as pd

from pipeline import DIR_DADOS_SITE
from pipeline.comite_4um import _wealth

ARQ = DIR_DADOS_SITE / "modelos.json"
ORDEM_MERCADOS = ["Onshore", "Offshore", "Consolidado"]
LIMIAR = 0.005  # 0,5 p.p.: mudança relevante de alocação
MESES_ABREV = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]

# Grupo de cada classe (o "fator" que o comitê aumenta ou reduz: pós, pré, inflação, crédito, ações...)
GRUPOS = {
    "Onshore": {"IMA-S": "Pós-fixado", "IDA-DI": "Pós-fixado", "IRF-M": "Pré-fixado", "IMA-B 5": "Inflação",
                "IMA-B 5+": "Inflação", "IDA Infra": "Inflação", "MM": "Multimercado", "Ações BR": "Ações"},
    "Offshore": {"RF Governo US": "Treasuries", "RF Governo US ST": "Treasuries", "RF Governo US LT": "Treasuries",
                 "RF Crédito US": "Crédito IG", "RF Global IG": "Crédito IG", "RF Crédito Brasil": "Crédito HY",
                 "RF Global HY": "Crédito HY", "Ações Americanas": "Ações", "Ações Estrangeiras": "Ações",
                 "Equity": "Ações", "Equity Global": "Ações"},
    "Consolidado": {"Caixa e Liquidez": "Pós-fixado", "Crédito Privado": "Pós-fixado", "Pré-fixado": "Pré-fixado",
                    "Inflação Curta": "Inflação", "Inflação Longa": "Inflação", "Multimercado": "Multimercado",
                    "Ações Brasil": "Ações", "Ações Internacionais": "Internacional", "Alternativos": "Alternativos"},
}
ORDEM_GRUPOS = ["Pós-fixado", "Pré-fixado", "Inflação", "Treasuries", "Crédito IG", "Crédito HY", "Multimercado",
                "Ações", "Internacional", "Alternativos"]
# Público x privado (onshore): títulos públicos (IMA) x crédito privado (IDA)
TIPO_RF = {"Títulos Públicos": "Títulos públicos", "Créditos": "Crédito privado"}


def _num(v, casas=6):
    return None if v is None or pd.isna(v) else round(float(v), casas)


def ler():
    return _wealth(
        "SELECT p.mes_referencia AS data, p.mercado, p.perfil_numero, p.perfil, p.desvio_padrao, p.retorno_esperado, "
        "p.duration_inflacao, d.ordem, d.classe_modelo, d.peso, d.retorno_esperado_classe, d.classe_4um_n1, "
        "d.classe_4um_n2, d.classe_4um_n3, d.indice "
        "FROM WM.perfis_modelo p JOIN WM.perfis_modelo_detalhe d ON d.id_perfil_modelo = p.id_perfil_modelo")


def mercado(df, nome):
    df = df[df["mercado"] == nome].copy()
    meses = sorted(df["data"].dt.strftime("%Y-%m-%d").unique())
    df["mes"] = df["data"].dt.strftime("%Y-%m-%d")
    pos = {m: i for i, m in enumerate(meses)}
    grupos = GRUPOS.get(nome, {})

    # classes na ordem do modelo (a mais recente primeiro decide a ordem; as que saíram vêm depois)
    ordem = df.sort_values(["data", "ordem"], ascending=[False, True]).drop_duplicates("classe_modelo")
    classes = [{"nome": r.classe_modelo, "grupo": grupos.get(r.classe_modelo, r.classe_4um_n1 or "Outros"),
                "n1": r.classe_4um_n1, "n2": r.classe_4um_n2, "n3": r.classe_4um_n3, "indice": r.indice,
                "rf": TIPO_RF.get(r.classe_4um_n2)} for r in ordem.itertuples()]
    classes = [{k: v for k, v in c.items() if v is not None and not (isinstance(v, float) and pd.isna(v))} for c in classes]

    perfis = {}
    for (n, nome_p), g in df.groupby(["perfil_numero", "perfil"]):
        cab = g.drop_duplicates("mes").set_index("mes")
        pesos = {}
        for c, gc in g.groupby("classe_modelo"):
            v = [None] * len(meses)
            for r in gc.itertuples():
                v[pos[r.mes]] = _num(r.peso)
            pesos[c] = v
        perfis[str(int(n))] = {
            "nome": nome_p,
            "risco": [_num(cab["desvio_padrao"].get(m)) for m in meses],
            "retorno": [_num(cab["retorno_esperado"].get(m)) for m in meses],
            "duration": [_num(cab["duration_inflacao"].get(m), 3) for m in meses],
            "pesos": pesos,
        }

    # retorno esperado de cada classe (o mesmo em todos os perfis no mês)
    rc = df.groupby(["classe_modelo", "mes"])["retorno_esperado_classe"].mean()
    ret_classe = {c: [_num(rc.get((c, m))) for m in meses] for c in df["classe_modelo"].unique()}

    # meses com mudança relevante de alocação: alguma classe de algum perfil moveu 0,5 p.p. ou mais sobre o mês anterior
    # (abaixo disso é ajuste fino do otimizador)
    mudancas = []
    for i in range(1, len(meses)):
        if any(abs((p["pesos"][c][i] or 0) - (p["pesos"][c][i - 1] or 0)) >= LIMIAR for p in perfis.values() for c in p["pesos"]):
            mudancas.append(meses[i])
    return {"meses": meses, "classes": classes, "perfis": perfis, "retorno_classe": ret_classe, "mudancas": mudancas,
            "ordem_grupos": [g for g in ORDEM_GRUPOS if g in {c["grupo"] for c in classes}]}


# ---------- fronteira eficiente (Markowitz) ----------
# Vol e retorno esperado de cada classe (WM.perfis_modelo_classe) e covariância (WM.perfis_modelo_correlacao), mês a mês.
# Fronteira sem alavancagem nem venda a descoberto (pesos entre 0 e 1, somando 100%); no Onshore também com os tetos
# por classe do comitê (alocacao.premissas, os atuais, aplicados a todos os meses).
PONTOS_FRONTEIRA = 30


def _fronteira(mu, cov, tetos=None):
    import numpy as np
    from scipy.optimize import minimize
    n = len(mu)
    lim = [(0.0, float(t) if t is not None else 1.0) for t in (tetos or [None] * n)]
    if sum(b for _, b in lim) < 1 - 1e-9:
        return []
    soma = {"type": "eq", "fun": lambda w: w.sum() - 1}
    x0 = np.array([b for _, b in lim]); x0 = x0 / x0.sum()
    var = lambda w: w @ cov @ w

    def otimo(extra):
        r = minimize(var, x0, method="SLSQP", bounds=lim, constraints=[soma, *extra], options={"maxiter": 500, "ftol": 1e-12})
        return r.x if r.success else None

    w_min = otimo([])
    # retorno máximo possível: enche as classes de maior retorno até o teto
    resto, r_max = 1.0, 0.0
    for i in np.argsort(-mu):
        q = min(resto, lim[i][1]); r_max += q * mu[i]; resto -= q
    if w_min is None:
        return []
    pts = []
    for alvo in np.linspace(w_min @ mu, r_max - 1e-6, PONTOS_FRONTEIRA):
        w = otimo([{"type": "eq", "fun": lambda w, a=alvo: w @ mu - a}])
        if w is not None:
            pts.append([round(float(np.sqrt(max(var(w), 0))), 6), round(float(w @ mu), 6)])
    return pts


def ler_risco():
    classes = _wealth("SELECT mes_referencia AS data, mercado, classe_modelo, volatilidade, retorno_esperado, drawdown_maximo "
                      "FROM WM.perfis_modelo_classe")
    corr = _wealth("SELECT mes_referencia AS data, mercado, classe_i, classe_j, correlacao, covariancia FROM WM.perfis_modelo_correlacao")
    try:
        tetos = _wealth("SELECT data_referencia AS data, valor FROM alocacao.premissas WHERE premissa = 'tetos'")
        import ast
        tetos = ast.literal_eval(tetos.sort_values("data")["valor"].iloc[-1]) if len(tetos) else {}
    except Exception:
        tetos = {}
    return classes, corr, tetos


def risco_mercado(nome, M, df, classes, corr, tetos):
    """Para cada mês: classes (vol, retorno), fronteira sem e com tetos e o ponto de cada perfil (risco e retorno
    recalculados com a covariância do mês)."""
    import numpy as np
    saida = {}
    df = df[df["mercado"] == nome]
    for mes in M["meses"]:
        c = classes[(classes["mercado"] == nome) & (classes["data"].dt.strftime("%Y-%m-%d") == mes)].dropna(subset=["volatilidade", "retorno_esperado"])
        k = corr[(corr["mercado"] == nome) & (corr["data"].dt.strftime("%Y-%m-%d") == mes)]
        if len(c) < 2 or k.empty:
            continue
        nomes = list(c["classe_modelo"])
        vol = c.set_index("classe_modelo")["volatilidade"].astype(float)
        mu = c.set_index("classe_modelo")["retorno_esperado"].astype(float)
        cov = np.full((len(nomes), len(nomes)), np.nan)
        par = {(r.classe_i, r.classe_j): r for r in k.itertuples()}
        for a, x in enumerate(nomes):
            for b, y in enumerate(nomes):
                r = par.get((x, y)) or par.get((y, x))
                if r is None:
                    continue
                cv = r.covariancia if r.covariancia is not None and not pd.isna(r.covariancia) else None
                cov[a, b] = float(cv) if cv is not None else float(r.correlacao) * vol[x] * vol[y]
        if np.isnan(cov).any():
            continue
        cov = (cov + cov.T) / 2
        mu_v = mu[nomes].to_numpy()
        item = {"classes": [{"nome": x, "vol": round(float(vol[x]), 6), "ret": round(float(mu[x]), 6)} for x in nomes],
                "sem_tetos": _fronteira(mu_v, cov)}
        if nome == "Onshore" and tetos:
            item["com_tetos"] = _fronteira(mu_v, cov, [tetos.get(x) for x in nomes])
        perfis = {}
        for p, g in df[df["data"].dt.strftime("%Y-%m-%d") == mes].groupby("perfil_numero"):
            w = g.set_index("classe_modelo")["peso"].astype(float).reindex(nomes).fillna(0).to_numpy()
            perfis[str(int(p))] = [round(float(np.sqrt(w @ cov @ w)), 6), round(float(w @ mu_v), 6)]
        item["perfis"] = perfis
        saida[mes] = item
    return saida


def _comite(d):
    """Comitê quinzenal da data da rodada: 1º (dias 1 a 15) ou 2º (16 em diante)."""
    return 1 if d.day <= 15 else 2


# Otimizador por comitê: um schema por mercado, com as mesmas tabelas. O offshore não grava a fronteira nem a Selic
# esperada: a fronteira sai da covariância e do retorno esperado da rodada.
SCHEMAS_OTIMIZADOR = {"Onshore": "alocacao", "Offshore": "offshore"}


def _ler_opcional(sql, colunas):
    try:
        return _wealth(sql)
    except Exception:  # noqa: BLE001 - tabela ausente nesse schema
        return pd.DataFrame(columns=colunas)


def _cov_rodada(cv, cls, vol):
    """Matriz de covariância da rodada na ordem de cls (None se faltar algum par)."""
    import numpy as np
    par = {(r.classe_i, r.classe_j): r for r in cv.itertuples()}
    cov = np.full((len(cls), len(cls)), np.nan)
    for a, x in enumerate(cls):
        for b, y in enumerate(cls):
            r = par.get((x, y)) or par.get((y, x))
            if r is not None:
                cov[a, b] = float(r.covariancia) if not pd.isna(r.covariancia) else float(r.correlacao) * vol[x] * vol[y]
    return None if np.isnan(cov).any() else (cov + cov.T) / 2


def rodadas(df, nome="Onshore"):
    """Rodadas do otimizador (schema alocacao no Onshore, offshore no Offshore) tratadas como modelos de perfil, uma
    por comitê quinzenal (a última rodada da quinzena vale): pesos e retorno/risco da Média das alocações, retorno de
    cada classe e a fronteira (sem e com tetos), a que o próprio otimizador gravou ou, sem ela, a calculada pela
    covariância da rodada. Devolve as linhas no formato de ler(), o bloco de risco de cada rodada e os rótulos
    ("nov/26 · 2º comitê")."""
    sc = SCHEMAS_OTIMIZADOR[nome]
    pe = _ler_opcional(f"SELECT data_referencia AS data, modelo, perfil, classe, peso FROM {sc}.pesos_perfil",
                       ["data", "modelo", "perfil", "classe", "peso"])
    if pe.empty:
        return None, {}, {}
    rp = _wealth(f"SELECT data_referencia AS data, modelo, perfil, retorno_esperado, volatilidade FROM {sc}.resumo_perfil")
    re_ = _wealth(f"SELECT data_referencia AS data, classe, retorno_esperado FROM {sc}.retorno_esperado")
    rc = _wealth(f"SELECT data_referencia AS data, classe, volatilidade FROM {sc}.risco_classe")
    fr = _ler_opcional(f"SELECT data_referencia AS data, curva, ponto, volatilidade, retorno_esperado FROM {sc}.fronteira",
                       ["data", "curva", "ponto", "volatilidade", "retorno_esperado"])
    cvs = _ler_opcional(f"SELECT data_referencia AS data, classe_i, classe_j, covariancia, correlacao FROM {sc}.covariancia",
                        ["data", "classe_i", "classe_j", "covariancia", "correlacao"])
    te = _ler_opcional(f"SELECT data_referencia AS data, classe, teto FROM {sc}.tetos", ["data", "classe", "teto"])
    # premissas macro do comitê: Selic esperada ano a ano (curva pré, só no onshore) e as premissas numéricas
    se = _ler_opcional(f"SELECT data_referencia AS data, ano, spot_pre, termo_1a FROM {sc}.selic_esperada",
                       ["data", "ano", "spot_pre", "termo_1a"])
    pm = _ler_opcional(f"SELECT data_referencia AS data, premissa, valor FROM {sc}.premissas", ["data", "premissa", "valor"])
    media = lambda m: m.str.lower().str.contains("dia") & m.str.lower().str.contains("aloca")  # "Média das Alocações"
    pe, rp = pe[media(pe["modelo"])], rp[media(rp["modelo"])]
    # uma rodada por comitê: a mais recente de cada quinzena
    por_comite = {}
    for d in sorted(pd.Timestamp(x) for x in pe["data"].unique()):
        por_comite[(d.year, d.month, _comite(d))] = d
    # taxonomia e ordem das classes e nome dos perfis: do modelo mensal mais recente do mesmo mercado
    on = df[df["mercado"] == nome].sort_values("data")
    meta = on.drop_duplicates("classe_modelo", keep="last").set_index("classe_modelo")
    nomes = on.drop_duplicates("perfil_numero", keep="last").set_index("perfil_numero")["perfil"]
    linhas, risco, rotulos = [], {}, {}
    for (a, m, c), d in sorted(por_comite.items()):
        chave = d.strftime("%Y-%m-%d")
        rotulos[chave] = f"{MESES_ABREV[m - 1]}/{str(a)[2:]} · {c}º comitê"
        p, r = pe[pe["data"] == d], rp[rp["data"] == d]
        mu = re_[re_["data"] == d].set_index("classe")["retorno_esperado"].astype(float)
        vol = rc[rc["data"] == d].set_index("classe")["volatilidade"].astype(float)
        for x in p.itertuples():
            n = int(str(x.perfil).split()[-1])
            cab = r[r["perfil"] == x.perfil]
            mt = meta.loc[x.classe] if x.classe in meta.index else None
            linhas.append({"data": d, "mercado": nome, "perfil_numero": n, "perfil": nomes.get(n, x.perfil),
                           "desvio_padrao": float(cab["volatilidade"].iloc[0]) if len(cab) else None,
                           "retorno_esperado": float(cab["retorno_esperado"].iloc[0]) if len(cab) else None,
                           "duration_inflacao": None, "ordem": mt["ordem"] if mt is not None else 99,
                           "classe_modelo": x.classe, "peso": float(x.peso) if abs(x.peso) > 1e-9 else 0.0,
                           "retorno_esperado_classe": mu.get(x.classe),
                           **{k: (mt[k] if mt is not None else None) for k in ("classe_4um_n1", "classe_4um_n2", "classe_4um_n3", "indice")}})
        cls = [x for x in vol.index if x in mu.index]
        tetos = {x.classe: round(float(x.teto), 4) for x in te[te["data"] == d].itertuples()}
        f = fr[fr["data"] == d]
        curva = lambda nc: f[f["curva"].str.upper() == nc].sort_values("ponto")[["volatilidade", "retorno_esperado"]].astype(float).round(6).values.tolist()
        sem, com = curva("SEM_TETOS"), curva("COM_TETOS")
        if not sem and len(cls) >= 2:  # o otimizador não gravou a fronteira (offshore): calcula pela covariância da rodada
            cov = _cov_rodada(cvs[cvs["data"] == d], cls, vol)
            if cov is not None:
                mu_v = mu[cls].to_numpy()
                sem = _fronteira(mu_v, cov)
                if any(tetos.get(x, 1.0) < 1 for x in cls):
                    com = _fronteira(mu_v, cov, [tetos.get(x) for x in cls])
        item = {"classes": [{"nome": x, "vol": round(float(vol[x]), 6), "ret": round(float(mu[x]), 6)} for x in cls],
                "sem_tetos": sem,
                "perfis": {str(int(str(x.perfil).split()[-1])): [round(float(x.volatilidade), 6), round(float(x.retorno_esperado), 6)] for x in r.itertuples()},
                "rodada": chave}
        if len(com):
            item["com_tetos"] = com
        if tetos:
            item["tetos"] = tetos
        macro = {}
        sx = se[se["data"] == d].sort_values("ano")
        if len(sx):
            macro["selic"] = [[int(x.ano), round(float(x.spot_pre), 6), round(float(x.termo_1a), 6)] for x in sx.itertuples()]
        prem = {}
        for x in pm[pm["data"] == d].itertuples():
            try:
                prem[x.premissa] = float(x.valor)
            except (TypeError, ValueError):  # textos e dicionários (fonte da curva, perfis, tetos) ficam de fora
                pass
        if prem:
            macro["premissas"] = prem
        if macro:
            item["macro"] = macro
        risco[chave] = item
    return pd.DataFrame(linhas), risco, rotulos


# tabelas lidas pela aba: qualquer linha incluída, apagada ou alterada muda a assinatura
TABELAS = ["WM.perfis_modelo", "WM.perfis_modelo_detalhe", "WM.perfis_modelo_classe", "WM.perfis_modelo_correlacao",
           "alocacao.pesos_perfil", "alocacao.fronteira", "alocacao.resumo_perfil", "alocacao.risco_classe",
           "alocacao.retorno_esperado", "alocacao.tetos", "alocacao.premissas", "alocacao.selic_esperada",
           "offshore.pesos_perfil", "offshore.resumo_perfil", "offshore.risco_classe", "offshore.retorno_esperado",
           "offshore.covariancia", "offshore.tetos", "offshore.premissas"]


def assinatura():
    """Contagem e checksum de cada tabela (consulta leve, sem trazer os dados)."""
    from src.db import conectar
    partes = []
    cn = conectar("DB_Wealth")
    try:
        cur = cn.cursor()
        for t in TABELAS:
            try:
                cur.execute(f"SELECT COUNT(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM {t}")
                n, ck = cur.fetchone()
                partes.append(f"{t}:{n}:{ck}")
            except Exception:  # noqa: BLE001 - tabela ausente ou sem acesso
                partes.append(f"{t}:-")
    finally:
        cn.close()
    return "|".join(partes)


def gerar(assin=None):
    if assin is None:
        try:
            assin = assinatura()
        except Exception:
            assin = None
    df = ler()
    # rodadas do otimizador (comitês quinzenais) entram como modelos de cada mercado (alocacao.* no Onshore,
    # offshore.* no Offshore), ao lado dos meses do WM.perfis_modelo
    base = df
    risco_rod, rotulos = {}, {}
    for nome in SCHEMAS_OTIMIZADOR:
        try:
            rod, risco_rod[nome], rotulos[nome] = rodadas(base, nome)
            if rod is not None and len(rod):
                rod = rod[df.columns].astype({"duration_inflacao": float})  # rodada não tem duration: coluna vazia, mas numérica
                df = pd.concat([df, rod], ignore_index=True)
                print(f"   comitês {nome} (otimizador): " + ", ".join(rotulos[nome].values()))
        except Exception as e:
            print(f"   ⚠️ rodadas do otimizador {nome}: {e}"[:200])
            assin = None  # parte falhou: sem assinatura, a próxima conferência refaz tudo
    mercados = {m: mercado(df, m) for m in ORDEM_MERCADOS if (df["mercado"] == m).any()}
    for m, rt in rotulos.items():
        if m in mercados and rt:
            mercados[m]["rotulos"] = rt
    try:
        classes, corr, tetos = ler_risco()
        for m, M in mercados.items():
            M["risco"] = risco_mercado(m, M, df, classes, corr, tetos)
            M["risco"].update(risco_rod.get(m) or {})
            if m == "Onshore" and tetos:
                M["tetos"] = tetos
        print("   fronteira: " + ", ".join(f"{m} {len(M.get('risco', {}))} modelos" for m, M in mercados.items()))
    except Exception as e:  # sem scipy ou sem as tabelas de risco: o resto da aba continua
        print(f"   ⚠️ fronteira eficiente: {e}"[:200])
        for m, rr in risco_rod.items():
            if m in mercados and rr:
                mercados[m]["risco"] = rr
        assin = None
    pacote = {"gerado_em": datetime.now().isoformat(timespec="minutes"), "assinatura": assin,
              "fonte": "DB_Wealth · WM.perfis_modelo, perfis_modelo_detalhe, perfis_modelo_classe, perfis_modelo_correlacao "
                       "e rodadas do otimizador por comitê (alocacao.* no onshore, offshore.* no offshore; Média das alocações) "
                       "· banco 4UM", "mercados": mercados}
    ARQ.parent.mkdir(parents=True, exist_ok=True)
    tmp = ARQ.with_suffix(".tmp")  # troca de uma vez: a página nunca lê o arquivo pela metade
    tmp.write_text(json.dumps(pacote, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(ARQ)
    resumo = ", ".join(f"{m} {v['meses'][0][:7]} a {v.get('rotulos', {}).get(v['meses'][-1], v['meses'][-1][:7])}" for m, v in mercados.items())
    print(f"✅ modelos WM: {resumo} em site/dados/modelos.json")
    return ARQ


if __name__ == "__main__":
    for fluxo in (sys.stdout, sys.stderr):
        try:
            fluxo.reconfigure(errors="replace")
        except AttributeError:
            pass
    if "--se-mudou" in sys.argv:
        nova = assinatura()
        try:
            antiga = json.loads(ARQ.read_text(encoding="utf-8")).get("assinatura")
        except Exception:
            antiga = None
        if nova == antiga:
            print("modelos WM: sem mudança no banco")
            sys.exit(0)
        gerar(nova)
    else:
        gerar()
