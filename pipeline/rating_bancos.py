"""
Rating interno dos bancos: filtros de instituição e dados digitados à mão (Política de Crédito 4UM 2025).

- no_painel(): filtros da Política (p. 16 e 17). S1 e S2 sempre ficam no painel; só não entram no cálculo do FGC.
- config/rating_bancos.csv: o que o IF.data não traz e o rating pede (liquidez corrente e imediata, ALM, renegociados,
  10 maiores devedores), mais o suporte de grupo e a nota do analista. Uma linha por instituição e trimestre.
  Percentuais em % (3,5 = 3,5%); liquidez corrente e imediata em número (1,25). Linha com dado e sem fonte não entra.

Saída: site/dados/rating_bancos.json
Uso: py -m pipeline.rating_bancos            (lê a planilha e atualiza o site)
     py -m pipeline.rating_bancos --linhas   (acrescenta linhas em branco para o trimestre mais recente)
"""

import csv
import io
import json
import re
import sys

from config.config import BASE_DIR
from pipeline import DIR_DADOS_SITE

ARQUIVO = BASE_DIR / "config" / "rating_bancos.csv"
SAIDA = DIR_DADOS_SITE / "rating_bancos.json"
TIPOS_RATING = {"B1", "B2", "B4", "N1"}  # fora: B3C e B3S (cooperativas), N2 (mercado de capitais) e N4 (pagamento)
PL_MINIMO = 40e6
BASILEIA_MINIMA = 0.08
# coluna da planilha -> (chave no site, divisor, mínimo, máximo)
CAMPOS = {"liquidez_corrente": ("lc", 1, 0, None), "liquidez_imediata": ("li", 1, 0, None), "alm_pct": ("alm", 100, 0, None),
          "renegociado_pct": ("reneg", 100, 0, 1), "dez_maiores_pct": ("dez", 100, 0, 1),
          "suporte_grupo_pontos": ("suporte", 1, 0, 25), "nota_analista_pontos": ("analista", 1, -10, 10)}
COLUNAS = ["id", "instituicao", "data_base", *CAMPOS, "fonte", "observacao"]


def no_painel(i):
    if i.get("segmento") in ("S1", "S2"):
        return True
    return (i.get("tipo_cod") in TIPOS_RATING and "FOMENTO" not in (i.get("nome") or "").upper()
            and (i.get("pl") or 0) >= PL_MINIMO and (i.get("basileia") or 0) > BASILEIA_MINIMA)


def _ler():
    if not ARQUIVO.exists():
        return []
    bruto = ARQUIVO.read_bytes()
    try:
        texto = bruto.decode("utf-8-sig")
    except UnicodeDecodeError:  # salvo pelo Excel como CSV comum
        texto = bruto.decode("cp1252")
    return list(csv.DictReader(io.StringIO(texto), delimiter=";"))


def _data(x):
    x = (x or "").strip()
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", x)
    return f"{m[3]}-{m[2]}-{m[1]}" if m else x if re.fullmatch(r"\d{4}-\d{2}-\d{2}", x) else None


def _numero(x):
    x = (x or "").strip().replace("%", "").replace(" ", "")
    if not x:
        return None
    return float(x.replace(".", "").replace(",", ".") if "," in x else x)


def gerar():
    saida, n = {}, 0
    for linha, l in enumerate(_ler(), start=2):
        try:
            valores = {}
            for coluna, (chave, div, minimo, maximo) in CAMPOS.items():
                v = _numero(l.get(coluna))
                if v is None:
                    continue
                v = v / div
                if v < minimo or (maximo is not None and v > maximo):
                    raise ValueError(f"{coluna} fora do intervalo")
                valores[chave] = round(v, 6)
            if not valores:
                continue
            data = _data(l.get("data_base"))
            if not data:
                raise ValueError("data_base inválida")
            if not (l.get("fonte") or "").strip():
                raise ValueError("sem fonte")
        except ValueError as e:
            print(f"   ⚠️ rating_bancos.csv, linha {linha} ({l.get('instituicao')}): {e}; linha ignorada")
            continue
        saida.setdefault((l.get("id") or "").strip().lower(), {})[data] = {
            **valores, "fonte": l["fonte"].strip(), "obs": (l.get("observacao") or "").strip()}
        n += 1
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ rating_bancos: {n} linhas preenchidas")
    return n


def acrescentar_linhas():
    b = json.loads((DIR_DADOS_SITE / "bancos.json").read_text(encoding="utf-8"))
    linhas = _ler()
    tem = {((l.get("id") or "").strip().lower(), _data(l.get("data_base"))) for l in linhas}
    novas = [{"id": i["id"], "instituicao": i["nome"], "data_base": b["data_base"]} for i in b["instituicoes"]
             if no_painel(i) and (i["id"], b["data_base"]) not in tem]
    with ARQUIVO.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, COLUNAS, delimiter=";", extrasaction="ignore")
        w.writeheader()
        w.writerows(linhas + novas)
    print(f"✅ {ARQUIVO.name}: {len(novas)} linhas novas para {b['data_base']}")


if __name__ == "__main__":
    if "--linhas" in sys.argv:
        acrescentar_linhas()
    gerar()
