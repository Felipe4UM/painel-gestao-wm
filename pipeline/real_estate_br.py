"""
Produtos › Real Estate › Brasil: mercado imobiliário físico brasileiro, só de fontes públicas e gratuitas.

Geografias: Brasil ("br") e as 56 cidades do Índice FipeZAP (config/real_estate_br_cidades.csv, código IBGE do município).
Fontes (endereços testados em 30/10/2026):

- FIPE — Índice FipeZAP (planilha oficial de séries históricas): preço anunciado de venda e de aluguel residencial
  (R$/m²), número-índice, variação no mês e em 12 meses, rental yield e os mesmos dados de imóveis comerciais;
  Brasil (índice composto) e 56 cidades. Os preços mensais são médias móveis de 3 meses (nota da própria FIPE);
- ABRAINC/FIPE — Indicadores Abrainc-Fipe (planilha oficial): lançamentos, vendas, entregas, distratos e oferta
  de unidades, e o valor (VGV) de lançamentos e vendas; nacional, mensal, por segmento (médio e alto padrão e
  MCMV), a partir das incorporadoras associadas à ABRAINC (não é o mercado inteiro);
- IBGE (API SIDRA): IPCA (tabela 1737), custo médio do m² do SINAPI por UF (2296), população estimada por município
  (6579), domicílios recenseados por espécie no Censo 2022 (4711: ocupados, vagos e de uso ocasional) e renda
  média domiciliar per capita da PNAD Contínua por UF (7395);
- Prefeitura de São Paulo — guias de ITBI pagas (planilhas anuais com uma aba por mês de pagamento): transações
  efetivas de compra e venda residencial na capital (quantidade, valor, mediana e R$/m² de área construída do IPTU)
  e retomadas de imóvel por alienação fiduciária.

Não integradas (sem arquivo para download automático): CBIC (painel montado no navegador) e Secovi-SP (notícias e
PDFs). Ficam registradas na página de Fontes.

Cálculos do painel (marcados como cálculo na página): VSO, meses de estoque, valorização real, yield anual e
preço sobre renda. Cada fonte que falhar fica com a versão anterior (registrada em "falhas").
Saída: site/dados/realestate/br.json.gz. Uso: py -m pipeline.real_estate_br
"""

import csv
import gzip
import io
import json
import re
from datetime import datetime, timedelta, timezone

try:  # rede com inspeção de certificados (máquina local): usa os certificados do sistema
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

import pandas as pd
import requests

from pipeline import DIR_DADOS_SITE, DIR_INTERMEDIARIO, RAIZ, sem_segredos

CABECALHO = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"}
FUSO_BR = timezone(timedelta(hours=-3))
ARQ = DIR_DADOS_SITE / "realestate" / "br.json.gz"
DIR_TMP = DIR_INTERMEDIARIO / "real_estate_br"


def _get(url, tentativas=3, timeout=180, **kw):
    ultimo = None
    for _ in range(tentativas):
        try:
            r = requests.get(url, headers=CABECALHO, timeout=timeout, **kw)
            r.raise_for_status()
            return r
        except requests.RequestException as e:
            ultimo = e
    status = getattr(getattr(ultimo, "response", None), "status_code", None)
    raise RuntimeError(f"{url.split('?')[0]}: " + (f"HTTP {status}" if status else type(ultimo).__name__)) from None


def _serie(s, casas=4):
    s = pd.Series(s, dtype="float64").dropna().sort_index()
    return {"datas": [d.strftime("%Y-%m-%d") for d in s.index], "valores": [round(float(v), casas) for v in s.values]}


def _num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _cidades():
    with open(RAIZ / "config" / "real_estate_br_cidades.csv", encoding="utf-8") as f:
        return list(csv.DictReader(f))


# ---------------- FIPE — Índice FipeZAP ----------------
URL_FIPEZAP = "https://downloads.fipe.org.br/indices/fipezap/fipezap-serieshistoricas.xlsx"
# coluna (0 = A) -> série; percentuais da planilha vêm em fração. Colunas "Total" de cada bloco
COLS_FIPEZAP = {2: ("venda_indice", 1), 7: ("venda_mes", 100), 12: ("venda_12m", 100), 17: ("venda_m2", 1),
                22: ("aluguel_indice", 1), 27: ("aluguel_mes", 100), 32: ("aluguel_12m", 100), 37: ("aluguel_m2", 1),
                42: ("yield", 1200),  # rental yield mensalizado -> % ao ano
                50: ("com_venda_m2", 1), 49: ("com_venda_12m", 100), 54: ("com_aluguel_m2", 1), 55: ("com_yield", 1200)}


def fipezap(cidades):
    df_abas = pd.read_excel(io.BytesIO(_get(URL_FIPEZAP).content), sheet_name=None, header=None, engine="openpyxl")
    nomes = {c["nome_fipezap"]: c["ibge"] for c in cidades}
    geo, falhas = {}, []
    for aba, df in df_abas.items():
        cod = "br" if aba.strip().lower() == "índice fipezap" else nomes.get(aba.strip())
        if not cod:
            continue
        datas = pd.to_datetime(df[1], errors="coerce", format="mixed")
        ok = datas.notna()
        series = {}
        for col, (chave, fator) in COLS_FIPEZAP.items():
            if col >= df.shape[1]:
                continue
            v = pd.to_numeric(df.loc[ok, col], errors="coerce") * fator
            s = pd.Series(v.values, index=datas[ok].dt.to_period("M").dt.to_timestamp()).dropna()
            if len(s):
                series[chave] = _serie(s, 4 if fator == 1200 else 2)
        if "venda_m2" not in series:
            falhas.append(f"FipeZAP: aba {aba} sem preço de venda")
            continue
        geo[cod] = series
    if "br" not in geo:
        raise RuntimeError("FipeZAP: aba do índice nacional não encontrada")
    falta = [c["nome_fipezap"] for c in cidades if c["ibge"] not in geo]
    if falta:
        falhas.append(f"FipeZAP: sem dados para {len(falta)} cidade(s): {', '.join(falta[:10])}")
    return {"geo": geo, "falhas": falhas}


# ---------------- ABRAINC/FIPE — mercado primário ----------------
URL_ABRAINC = "https://downloads.fipe.org.br/indices/abrainc/series-historicas-abraincfipe.xlsx"
# aba "Indicadores Abrainc-Fipe": coluna C = data; cada bloco começa na coluna do seu título (linha 4) e tem 4 colunas
# (Todos, MAP, MCMV, Outros). As colunas são localizadas pelo título, não pela posição
BLOCOS_ABRAINC = {"Unidades lançadas": "lancadas", "Unidades vendidas": "vendidas", "Unidades entregues": "entregues",
                  "Unidades distratadas": "distratos", "Unidades em oferta": "oferta"}
SEGMENTOS = ["total", "map", "mcmv", "outros"]
VALORES_ABRAINC = {"Valor nominal dos lançamentos": "vgl_nominal", "Valor nominal das vendas": "vgv_nominal",
                   "Valor real dos lançamentos": "vgl_real", "Valor das vendas": "vgv_real"}  # milhões de R$


def abrainc(cidades):
    df = pd.read_excel(io.BytesIO(_get(URL_ABRAINC).content), sheet_name="Indicadores Abrainc-Fipe", header=None,
                       usecols=lambda c: c < 40, engine="openpyxl")
    titulos = {i: " ".join(str(x).split()) for i, x in enumerate(df.iloc[3].tolist()) if isinstance(x, str)}
    col = lambda inicio: next((i for i, t in titulos.items() if t.startswith(inicio)), None)  # noqa: E731
    faltam = [t for t in [*BLOCOS_ABRAINC, *VALORES_ABRAINC] if col(t) is None]
    if faltam:
        raise RuntimeError(f"ABRAINC: a planilha mudou de formato (sem as colunas {faltam})")
    datas = pd.to_datetime(df[2], errors="coerce", format="mixed")
    ok = datas.notna()
    idx = datas[ok].dt.to_period("M").dt.to_timestamp()
    nac = {}
    for titulo, bloco in BLOCOS_ABRAINC.items():
        for s, seg in enumerate(SEGMENTOS):
            v = pd.Series(pd.to_numeric(df.loc[ok, col(titulo) + s], errors="coerce").values, index=idx).dropna()
            if len(v):
                nac[f"{bloco}_{seg}"] = _serie(v, 0)
    for titulo, chave in VALORES_ABRAINC.items():
        nac[chave] = _serie(pd.Series(pd.to_numeric(df.loc[ok, col(titulo)], errors="coerce").values, index=idx), 1)
    # cálculos: VSO do mês = vendas ÷ (oferta do fim do mês anterior + lançamentos do mês); meses de estoque =
    # oferta ÷ média de vendas dos últimos 12 meses
    for seg in SEGMENTOS:
        if f"vendidas_{seg}" not in nac or f"oferta_{seg}" not in nac:
            continue
        pt = lambda k: pd.Series(nac[k]["valores"], index=pd.to_datetime(nac[k]["datas"]))  # noqa: E731
        vend, ofer = pt(f"vendidas_{seg}"), pt(f"oferta_{seg}")
        lanc = pt(f"lancadas_{seg}") if f"lancadas_{seg}" in nac else 0
        base = ofer.shift(1) + lanc
        nac[f"vso_{seg}"] = _serie((vend / base * 100).where(base > 0), 2)
        media12 = vend.rolling(12, min_periods=12).mean()
        nac[f"meses_estoque_{seg}"] = _serie((ofer / media12).where(media12 > 0), 1)
    return {"nacional": nac, "falhas": []}


# ---------------- IBGE (API SIDRA) ----------------
URL_SIDRA = "https://apisidra.ibge.gov.br/values"


def _sidra(caminho):
    """Consulta a API SIDRA e devolve linhas com período, código e nome do território, variável e categoria."""
    linhas = _get(f"{URL_SIDRA}/{caminho}", timeout=120).json()
    if not isinstance(linhas, list) or len(linhas) < 2:
        raise RuntimeError(f"SIDRA {caminho}: resposta vazia")
    cab = linhas[0]
    acha = lambda *pal: next((k for k, v in cab.items() if k.endswith("C") and any(p in v for p in pal)), None)  # noqa: E731
    k_per, k_geo = acha("Mês (", "Ano ("), acha("Brasil (", "Unidade da Federação (", "Município (")
    k_var, k_cat = acha("Variável ("), acha("Espécie (")
    saida = []
    for l in linhas[1:]:
        v = pd.to_numeric(l.get("V"), errors="coerce")
        if pd.isna(v):
            continue
        per = l[k_per]
        data = pd.Timestamp(int(per[:4]), int(per[4:6]) if len(per) == 6 else 7, 1)
        saida.append({"data": data, "geo": l[k_geo], "nome": l.get(k_geo[:-1] + "N"), "var": l[k_var],
                      "cat": l.get(k_cat) if k_cat else None, "valor": float(v)})
    return saida


def ibge(cidades):
    codigos = ",".join(c["ibge"] for c in cidades)
    nac, uf, geo, falhas = {}, {}, {}, []

    def junta(destino, chave, linhas, casas=2):
        por = {}
        for l in linhas:
            por.setdefault(l["geo"], {})[l["data"]] = l["valor"]
        for g, pts in por.items():
            destino.setdefault(g, {})[chave] = _serie(pd.Series(pts), casas)
        return por

    def ipca():
        ls = _sidra("t/1737/n1/all/v/63,2265/p/all")
        for chave, var in (("ipca_mes", "63"), ("ipca_12m", "2265")):
            nac[chave] = _serie(pd.Series({l["data"]: l["valor"] for l in ls if l["var"] == var}), 2)

    def sinapi():
        ls = _sidra("t/2296/n1/all/n3/all/v/48,1198/p/all")
        for chave, var in (("sinapi_m2", "48"), ("sinapi_12m", "1198")):
            junta(uf, chave, [l for l in ls if l["var"] == var])

    def domicilios():
        ls = _sidra(f"t/4711/n1/all/n6/{codigos}/v/617/p/all/c3/2504,59998,60002,60003")
        for chave, cat in (("dom_permanentes", "2504"), ("dom_ocupados", "59998"), ("dom_vagos", "60002"), ("dom_ocasional", "60003")):
            junta(geo, chave, [l for l in ls if l["cat"] == cat], 0)

    def populacao():
        # Só as estimativas de 2024 em diante, comparáveis entre si: as anteriores usavam a base de 2010 (São Paulo: 12,4 mi em 2021
        # contra 11,5 mi no Censo) e as novas incluem o ajuste de cobertura do Censo (Brasil: 203 mi no Censo, 212 mi em 2024).
        # Do Censo 2022 ficam a contagem e a taxa de crescimento anual 2010–2022
        censo = _sidra(f"t/4709/n1/all/n6/{codigos}/v/93,10605/p/all")
        junta(geo, "populacao", [l for l in _sidra(f"t/6579/n1/all/n6/{codigos}/v/9324/p/all") if l["data"].year >= 2024], 0)
        junta(geo, "pop_censo2022", [l for l in censo if l["var"] == "93"], 0)
        junta(geo, "pop_cresc_2010_2022", [l for l in censo if l["var"] == "10605"], 2)

    etapas = [("IPCA", ipca), ("SINAPI", sinapi), ("população", populacao),
              ("Censo 2022 (domicílios)", domicilios),
              ("renda (PNAD)", lambda: junta(uf, "renda_pc", _sidra("t/7395/n1/all/n3/all/v/4196/p/all"), 0))]
    feitas = 0
    for nome, f in etapas:
        try:
            f()
            feitas += 1
        except Exception as e:  # noqa: BLE001
            falhas.append(f"IBGE {nome}: {e}"[:200])
    if not feitas:
        raise RuntimeError("; ".join(falhas))
    # nível Brasil vem com o código "1"; os municípios, com o código IBGE de 7 dígitos; as UFs, com o código de 2 dígitos
    for d in (uf, geo):
        if "1" in d:
            d["br"] = d.pop("1")
    siglas = {"11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI", "23": "CE",
              "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES", "33": "RJ", "35": "SP",
              "41": "PR", "42": "SC", "43": "RS", "50": "MS", "51": "MT", "52": "GO", "53": "DF"}  # códigos de UF do IBGE
    uf = {siglas.get(k, k): v for k, v in uf.items()}
    return {"nacional": nac, "uf": uf, "geo": geo, "falhas": falhas}


# ---------------- Prefeitura de São Paulo — ITBI ----------------
PAG_ITBI = "https://prefeitura.sp.gov.br/web/fazenda/w/acesso_a_informacao/31501"
ARQ_CACHE_ITBI = DIR_TMP / "itbi_sp_meses.json"
MESES = {"JAN": 1, "FEV": 2, "MAR": 3, "ABR": 4, "MAI": 5, "JUN": 6, "JUL": 7, "AGO": 8, "SET": 9, "OUT": 10, "NOV": 11, "DEZ": 12}
ANO_INICIAL_ITBI = 2022


# posição das colunas quando a aba vem sem cabeçalho (arquivos até 2024): mesma ordem das abas com cabeçalho
POSICAO_ITBI = {"nat": 7, "val": 8, "area": 22, "pad": 26}


def _resumo_mes(df):
    """Uma aba (mês de pagamento da guia): compra e venda residencial e retomadas por alienação fiduciária."""
    primeira = [str(x) for x in df.iloc[0].tolist()]
    if any("Natureza de Transa" in x for x in primeira):
        df = df.iloc[1:].set_axis([f"{i}:{n}" for i, n in enumerate(primeira)], axis=1)  # há títulos repetidos
        acha = lambda *pal: next((c for c in df.columns if any(p.lower() in c.lower() for p in pal)), None)  # noqa: E731
        c_nat, c_val, c_area = acha("Natureza de Transa"), acha("Valor de Transa"), acha("Área Constru")
        # erro de digitação em algumas abas da prefeitura ("pardão"); em outras o título da coluna veio trocado ("ACC")
        c_pad = acha("Descrição do pad", "Descrição do pard") or df.columns[POSICAO_ITBI["pad"]]
    else:
        c_nat, c_val, c_area, c_pad = (df.columns[POSICAO_ITBI[k]] for k in ("nat", "val", "area", "pad"))
    if not all((c_nat, c_val, c_pad)) or not df[c_nat].astype(str).str.match(r"^\d+\.").mean() > 0.9:
        raise RuntimeError("ITBI: colunas esperadas não encontradas")
    nat = df[c_nat].astype(str)
    valor = pd.to_numeric(df[c_val], errors="coerce")
    resid = df[c_pad].astype(str).str.upper().str.startswith("RESIDENCIAL")
    cv = nat.str.startswith("1.") & resid & (valor > 0)
    area = pd.to_numeric(df[c_area], errors="coerce") if c_area else pd.Series(dtype=float)
    m2 = (valor / area)[cv & (area >= 15)]
    vert = cv & df[c_pad].astype(str).str.upper().str.contains("VERTICAL")
    return {"qtd": int(cv.sum()), "valor": float(valor[cv].sum()), "mediana": float(valor[cv].median()) if cv.any() else None,
            "m2_mediana": float(m2.median()) if len(m2) else None, "qtd_vertical": int(vert.sum()),
            "retomadas": int(nat.str.startswith("17.").sum())}


def itbi_sp(cidades):
    html = _get(PAG_ITBI, timeout=90).text
    links = sorted({l.replace(" ", "%20") for l in re.findall(r'href="([^"]+\.xlsx)"', html, re.I) if "itbi" in l.lower()})
    # só os arquivos recentes (o nome traz o ano ou a data de publicação, ex.: "(30092026)")
    recentes = [l for l in links if any(int(a) >= ANO_INICIAL_ITBI for a in re.findall(r"20\d\d", l.rsplit("/", 1)[-1]))]
    if not recentes:
        raise RuntimeError("ITBI SP: nenhuma planilha recente na página da prefeitura")
    DIR_TMP.mkdir(parents=True, exist_ok=True)
    cache = json.loads(ARQ_CACHE_ITBI.read_text(encoding="utf-8")) if ARQ_CACHE_ITBI.exists() else {}
    meses, falhas = {}, []
    for url in recentes:
        try:
            tamanho = requests.head(url, headers=CABECALHO, timeout=60, allow_redirects=True).headers.get("Content-Length")
            if url in cache and tamanho and cache[url].get("tamanho") == tamanho:
                resumo = cache[url]["meses"]  # arquivo igual ao já processado
            else:
                abas = pd.read_excel(io.BytesIO(_get(url, timeout=600).content), sheet_name=None, header=None, engine="openpyxl")
                resumo = {}
                for aba, df in abas.items():
                    m = re.fullmatch(r"([A-Z]{3})-(\d{4})", aba.strip().upper())
                    if m and m.group(1) in MESES:
                        resumo[f"{m.group(2)}-{MESES[m.group(1)]:02d}-01"] = _resumo_mes(df)
                cache[url] = {"tamanho": tamanho, "meses": resumo}
            for mes, r in resumo.items():
                meses[mes] = r  # arquivos mais novos (ordem dos links) substituem os anteriores
        except Exception as e:  # noqa: BLE001
            falhas.append(f"ITBI SP {url.rsplit('/', 1)[-1]}: {e}"[:200])
    ARQ_CACHE_ITBI.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    if not meses:
        raise RuntimeError("; ".join(falhas) or "ITBI SP: nenhum mês lido")
    idx = sorted(meses)
    s = lambda k, casas=0: _serie(pd.Series({pd.Timestamp(m): meses[m][k] for m in idx if meses[m].get(k) is not None}), casas)  # noqa: E731
    sp = {"itbi_qtd": s("qtd"), "itbi_valor": s("valor"), "itbi_mediana": s("mediana"), "itbi_m2": s("m2_mediana"),
          "itbi_qtd_vertical": s("qtd_vertical"), "itbi_retomadas": s("retomadas")}
    return {"geo": {"3550308": sp}, "falhas": falhas}


# ---------------- geração ----------------
FONTES = {
    "fipezap": ("FIPE — Índice FipeZAP", fipezap), "abrainc": ("ABRAINC/FIPE — Indicadores", abrainc),
    "ibge": ("IBGE — SIDRA", ibge), "itbi_sp": ("Prefeitura de São Paulo — ITBI", itbi_sp),
}


def _anterior():
    try:
        return json.loads(gzip.decompress(ARQ.read_bytes()))
    except Exception:  # noqa: BLE001
        return {}


def gerar():
    cidades = _cidades()
    anterior = _anterior().get("fontes", {})
    blocos, falhas = {}, []
    for chave, (nome, funcao) in FONTES.items():
        print(f"  {nome}…", flush=True)
        try:
            b = funcao(cidades)
            falhas += b.pop("falhas", [])
            b["atualizado_em"] = datetime.now(FUSO_BR).date().isoformat()
            blocos[chave] = b
        except Exception as e:  # noqa: BLE001
            falhas.append(f"{nome}: {e!r}"[:300])
            if chave in anterior:
                blocos[chave] = anterior[chave]  # fica a versão anterior
    falhas = [sem_segredos(f) for f in falhas]
    saida = {"gerado_em": datetime.now(FUSO_BR).isoformat(timespec="minutes"),
             "cidades": [{"ibge": c["ibge"], "nome": c["nome_fipezap"], "uf": c["uf"]} for c in cidades],
             "fontes": blocos, "falhas": falhas}
    ARQ.parent.mkdir(parents=True, exist_ok=True)
    ARQ.write_bytes(gzip.compress(json.dumps(saida, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0))
    print(f"✅ real estate Brasil: {', '.join(blocos)}; falhas: {falhas or 'nenhuma'} ({ARQ.stat().st_size // 1024} KB)")
    if not blocos:
        raise RuntimeError("nenhuma fonte de real estate do Brasil respondeu")
    return ARQ


if __name__ == "__main__":
    gerar()
