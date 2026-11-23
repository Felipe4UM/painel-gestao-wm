"""
Modelos WM — carteiras-modelo dos Perfis I a V que a 4UM usa com os clientes do Wealth.

Fonte: DB_Wealth, tabelas WM.perfis_modelo (um registro por mês, mercado e perfil: desvio-padrão, retorno esperado e
duration da inflação) e WM.perfis_modelo_detalhe (peso e retorno esperado de cada classe, com a taxonomia 4UM).
Mercados: Onshore e Offshore (desde fev/2023) e Consolidado (abr/2022 a jan/2023, antes da separação).

O banco fica na rede interna (VPN) e só abre com o login do Windows de quem roda (o mesmo de pipeline.comite_4um).
O arquivo vai só para site/dados/modelos.json, que não é versionado: a aba Modelos aparece no app local
(servidor_local.py) e não no site publicado, porque a carteira-modelo é informação interna da 4UM.

Uso (na raiz do repositório, com a VPN ligada):
    "%LOCALAPPDATA%\\4um-wealth\\venv\\Scripts\\python.exe" -m pipeline.modelos_4um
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


def proposta():
    """Rodada mais recente do otimizador (schema alocacao, Onshore): fronteiras e os perfis dos três métodos."""
    fr = _wealth("SELECT data_referencia AS data, curva, ponto, volatilidade, retorno_esperado FROM alocacao.fronteira")
    rp = _wealth("SELECT data_referencia AS data, modelo, perfil, vol_alvo, retorno_esperado, volatilidade FROM alocacao.resumo_perfil")
    rc = _wealth("SELECT data_referencia AS data, classe, volatilidade FROM alocacao.risco_classe")
    re_ = _wealth("SELECT data_referencia AS data, classe, retorno_esperado FROM alocacao.retorno_esperado")
    if fr.empty:
        return None
    d = fr["data"].max()
    fr, rp, rc, re_ = (x[x["data"] == d] for x in (fr, rp, rc, re_))
    cl = rc.merge(re_, on=["data", "classe"])
    return {"data": d.strftime("%Y-%m-%d"),
            "curvas": {c: g.sort_values("ponto")[["volatilidade", "retorno_esperado"]].round(6).values.tolist() for c, g in fr.groupby("curva")},
            "modelos": {m: {r.perfil: [round(float(r.volatilidade), 6), round(float(r.retorno_esperado), 6)] for r in g.itertuples()}
                        for m, g in rp.groupby("modelo")},
            "classes": [{"nome": r.classe, "vol": round(float(r.volatilidade), 6), "ret": round(float(r.retorno_esperado), 6)} for r in cl.itertuples()]}


def gerar():
    df = ler()
    mercados = {m: mercado(df, m) for m in ORDEM_MERCADOS if (df["mercado"] == m).any()}
    try:
        classes, corr, tetos = ler_risco()
        for m, M in mercados.items():
            M["risco"] = risco_mercado(m, M, df, classes, corr, tetos)
            if m == "Onshore" and tetos:
                M["tetos"] = tetos
        print(f"   fronteira: " + ", ".join(f"{m} {len(M.get('risco', {}))} meses" for m, M in mercados.items()))
    except Exception as e:  # sem scipy ou sem as tabelas de risco: o resto da aba continua
        print(f"   ⚠️ fronteira eficiente: {e}"[:200])
    try:
        p = proposta()
        if p and "Onshore" in mercados:
            mercados["Onshore"]["proposta"] = p
    except Exception as e:
        print(f"   ⚠️ proposta do otimizador: {e}"[:200])
    pacote = {"gerado_em": datetime.now().isoformat(timespec="minutes"),
              "fonte": "DB_Wealth · WM.perfis_modelo, perfis_modelo_detalhe, perfis_modelo_classe, perfis_modelo_correlacao "
                       "e alocacao.* (banco 4UM)", "mercados": mercados}
    ARQ.parent.mkdir(parents=True, exist_ok=True)
    ARQ.write_text(json.dumps(pacote, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    resumo = ", ".join(f"{m} {v['meses'][0][:7]} a {v['meses'][-1][:7]}" for m, v in mercados.items())
    print(f"✅ modelos WM: {resumo} em site/dados/modelos.json")
    return ARQ


if __name__ == "__main__":
    for fluxo in (sys.stdout, sys.stderr):
        try:
            fluxo.reconfigure(errors="replace")
        except AttributeError:
            pass
    gerar()
