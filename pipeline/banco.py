"""
Banco de dados da 4UM (SQL Server, só pela VPN) como fonte preferencial da aba Produtos.

Regra: o que o banco tem vem do banco; o que não tem (ou se o banco não responder) continua vindo das APIs e arquivos públicos,
exatamente como antes. Nada muda nos arquivos do site: o banco só substitui a origem dos dados.

- Arquivos da CVM (fundos, ETFs, estruturados): `arquivo_cvm()` remonta o mesmo arquivo (ZIP/CSV, mesmos nomes, cabeçalhos e
  separador) a partir do 4UM_CVM, e o pipeline lê como se tivesse baixado da CVM.
- Séries: `indice_b3()` (4UM_B3), `anbima_dia()` (4UM_ANBIMA), `sgs()` (4UM_MERCADO.bcb), `taxas_anbima()` (cadastro ANBIMA).

Credenciais: variáveis DB_SERVER, DB_USER, DB_PASSWORD (ambiente ou key.env na raiz, que nunca vai para o Git).
Desligar: PAINEL_SEM_BANCO=1.
"""

import csv
import io
import json
import os
import re
import zipfile
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
_CON = None
_FALHOU = False
USO = {}   # {fonte: "banco" | "api"} desta execução, para o registro de fontes


def _env():
    env = {k: os.environ[k] for k in ("DB_SERVER", "DB_USER", "DB_PASSWORD") if os.environ.get(k)}
    arq = RAIZ / "key.env"
    if arq.exists():
        for l in arq.read_text(encoding="utf-8", errors="ignore").splitlines():
            l = l.strip()
            if l and not l.startswith("#") and "=" in l:
                k, v = l.split("=", 1)
                env.setdefault(k.strip(), v.strip())
    return env


def conexao():
    """Conexão aberta (reaproveitada) ou None se o banco não estiver acessível (sem VPN, sem driver, desligado)."""
    global _CON, _FALHOU
    if _CON is not None or _FALHOU:
        return _CON
    if os.environ.get("PAINEL_SEM_BANCO"):
        _FALHOU = True
        return None
    env = _env()
    if not env.get("DB_SERVER"):
        _FALHOU = True
        return None
    try:
        import pyodbc
        cs = f"DRIVER={{SQL Server}};SERVER={env['DB_SERVER']};"
        cs += f"UID={env['DB_USER']};PWD={env['DB_PASSWORD']};" if env.get("DB_USER") else "Trusted_Connection=yes;"
        _CON = pyodbc.connect(cs, timeout=10)
        _CON.timeout = 900
    except Exception as e:   # noqa: BLE001 — qualquer falha = segue pela API
        print(f"  banco 4UM indisponível ({type(e).__name__}); usando as fontes públicas", flush=True)
        _FALHOU = True
    return _CON


def consulta(sql, *params):
    con = conexao()
    if con is None:
        return None
    cur = con.cursor()
    cur.execute(sql, *params)
    return [c[0] for c in cur.description], cur.fetchall()


def registrar(fonte, origem):
    USO[fonte] = origem


# ---------------- arquivos da CVM ----------------
def _fmt(v):
    if v is None:
        return ""
    if isinstance(v, Decimal):
        t = format(v, "f")
        return t.rstrip("0").rstrip(".") if "." in t else t
    if isinstance(v, float):
        return repr(v)
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, bool):
        return "S" if v else "N"
    return str(v)


# nome do arquivo (sem período) -> (tabela, filtro extra, coluna de data)
REGRAS = [
    (r"cda_fi_BLC_(\d)", lambda m: ("fi.cda_fi_blc", f"blc_id = {int(m[1])}", "dt_comptc")),
    (r"cda_fi_PL", lambda m: ("fi.cda_pl", None, "dt_comptc")),
    (r"cda_fi_CONFID", lambda m: ("fi.cda_fi_confid", None, "dt_comptc")),
    (r"cda_fie_CONFID", lambda m: ("fi.cda_fie_confid", None, "dt_comptc")),
    (r"cda_fie", lambda m: ("fi.cda_fie", None, "dt_comptc")),
    (r"inf_diario_fi", lambda m: ("fi.inf_diario_fi", None, "dt_comptc")),
    (r"lamina_fi", lambda m: ("fi.lamina", None, "dt_comptc")),
    (r"lamina_fi_(carteira|rentab_ano|rentab_mes)", lambda m: (f"fi.lamina_{m[1]}", None, "dt_comptc")),
    (r"perfil_mensal_fi", lambda m: ("fi.perfil_mensal", None, "dt_comptc")),
    # extrato_fi: o banco guarda o histórico de todos os extratos, a CVM publica só o vigente -> continua da CVM
    (r"eventual_fi", lambda m: ("fi.eventual", None, "dt_comptc")),
    (r"fi_entrega_documento", lambda m: ("fi.entrega_documento", None, "data_inicio_competencia")),
    (r"fi_entrega_documento_diario", lambda m: ("fi.entrega_documento_diario", None, "data_inicio_competencia")),
    (r"registro_(fundo|classe|subclasse)", lambda m: (f"fi.registro_{m[1]}", None, None)),
    (r"inf_(mensal|trimestral|anual)_fii_(\w+)", lambda m: (f"fii.inf_{m[1]}_{m[2]}", None, "data_referencia")),
    (r"inf_mensal_fidc_(tab_\w+)", lambda m: (f"fidc.inf_mensal_{m[1].lower()}", None, "dt_comptc")),
    (r"inf_mensal_fiagro", lambda m: ("fiagro.inf_mensal", None, "data_referencia")),
    (r"inf_mensal_fiagro_subclasse", lambda m: ("fiagro.inf_mensal_subclasse", None, "data_referencia")),
    (r"inf_quadrimestral_fip", lambda m: ("fip.inf_periodico", None, "dt_comptc")),
    (r"(fre|fca)_cia_aberta", lambda m: (f"cia_aberta.{m[1]}", None, "dt_refer")),
    (r"(fre|fca)_cia_aberta_(\w+)", lambda m: (f"cia_aberta.{m[1]}_{m[2].lower()}", None, "data_referencia")),
    (r"(dfp|itr)_cia_aberta", lambda m: (f"cia_aberta.{m[1]}", None, "dt_refer")),
    (r"(dfp|itr)_cia_aberta_(\w+)", lambda m: (f"cia_aberta.{m[1]}_{m[2].lower()}", None, "dt_refer")),
]
# arquivos que só existem por inteiro (sem período no nome)
SEM_PERIODO = {"registro_fundo_classe", "registro_fundo", "registro_classe", "registro_subclasse"}


def _tabela(base):
    for padrao, f in REGRAS:
        m = re.fullmatch(padrao, base)
        if m:
            return f(m)
    return None


def _periodo(nome):
    m = re.search(r"_(\d{6}|\d{4})$", nome)
    return (nome[:m.start()], m[1]) if m else (nome, None)


def _intervalo(p):
    if len(p) == 4:
        return date(int(p), 1, 1), date(int(p) + 1, 1, 1)
    a, m = int(p[:4]), int(p[4:])
    return date(a, m, 1), date(a + (m == 12), m % 12 + 1, 1)


def _modelo(destino):
    """[(membro, cabeçalho)] de um arquivo do mesmo tipo já baixado da CVM (qualquer período), com o período trocado."""
    nome, per = _periodo(destino.stem)
    candidatos = [destino] if destino.exists() else []
    if per:
        candidatos += sorted(destino.parent.glob(f"{nome}_{'?' * len(per)}{destino.suffix}"), reverse=True)
    for arq in candidatos:
        try:
            _, per_mod = _periodo(arq.stem)
            if arq.suffix == ".zip":
                z = zipfile.ZipFile(arq)
                out = []
                for n in z.namelist():
                    cab = z.open(n).readline().decode("latin1").strip().split(";")
                    out.append((n.replace(per_mod, per) if per_mod and per else n, cab))
                return out
            cab = arq.open("rb").readline().decode("latin1").strip().split(";")
            return [(destino.name, cab)]
        except (zipfile.BadZipFile, OSError):
            continue
    return None


def _csv_membro(membro, cabecalho, per):
    base, _ = _periodo(Path(membro).stem)
    t = _tabela(base)
    if not t:
        return None
    tabela, extra, col_data = t
    sch, nm = tabela.split(".")
    _, tipos = consulta("SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM [4UM_CVM].INFORMATION_SCHEMA.COLUMNS "
                        "WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?", sch, nm)
    disp = {c.lower(): (c, t, n) for c, t, n in tipos}

    def col(h):
        if h.lower() not in disp:
            return "NULL"
        c, t, n = disp[h.lower()]
        if t in ("varchar", "nvarchar", "char", "nchar") and (n is None or n < 0 or n > 4000):
            return f"CAST([{c}] AS NVARCHAR(4000))"   # o driver antigo não lê textos longos
        if t in ("datetime2", "datetimeoffset", "datetime"):
            return f"CONVERT(VARCHAR(19), [{c}], 120)"
        return f"[{c}]"
    sel = ", ".join(col(h) for h in cabecalho)
    onde, params = [], []
    if extra:
        onde.append(extra)
    if per and col_data:
        ini, fim = _intervalo(per)
        onde.append(f"[{col_data}] >= ? AND [{col_data}] < ?")
        params += [ini.isoformat(), fim.isoformat()]
    sql = f"SELECT {sel} FROM [4UM_CVM].{tabela}" + (f" WHERE {' AND '.join(onde)}" if onde else "")
    _, linhas = consulta(sql, *params)
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", lineterminator="\n", quoting=csv.QUOTE_MINIMAL)
    w.writerow(cabecalho)
    for l in linhas:
        w.writerow([_fmt(v).replace("\r", " ").replace("\n", " ") for v in l])
    return buf.getvalue(), len(linhas)


# arquivos em que o mês corrente é naturalmente parcial (informe diário, entregas): não comparar com o mês anterior
PARCIAL_OK = {"inf_diario_fi", "fi_entrega_documento"}


def _anterior(per):
    a, m = int(per[:4]), int(per[4:])
    return f"{a - (m == 1)}{(m - 2) % 12 + 1:02d}"


def _contar(membro, per):
    tabela, extra, col_data = _tabela(_periodo(Path(membro).stem)[0])
    ini, fim = _intervalo(per)
    onde = [f"[{col_data}] >= ? AND [{col_data}] < ?"] + ([extra] if extra else [])
    return consulta(f"SELECT COUNT(*) FROM [4UM_CVM].{tabela} WHERE {' AND '.join(onde)}", ini.isoformat(), fim.isoformat())[1][0][0]


def arquivo_cvm(destino):
    """Remonta `destino` (mesmo nome do arquivo da CVM) a partir do 4UM_CVM. True se gravou; False = siga pelo download."""
    if conexao() is None:
        return False
    destino = Path(destino)
    base, per = _periodo(destino.stem)
    if per is None and base not in SEM_PERIODO:
        return False
    modelo = _modelo(destino)
    if not modelo:
        return False
    try:
        partes, total = [], 0
        for membro, cab in modelo:
            r = _csv_membro(membro, cab, per)
            if r is None:
                return False
            partes.append((membro, r[0]))
            total += r[1]
        if total == 0:
            return False   # o banco ainda não tem o período: CVM
        if per and len(per) == 6 and base not in PARCIAL_OK:
            ant = _anterior(per)
            n_ant = sum(_contar(m.replace(per, ant), ant) for m, _ in modelo)
            if n_ant and total < 0.5 * n_ant:
                print(f"  {destino.name}: banco com {total} linhas contra {n_ant} no mês anterior (carga incompleta); CVM", flush=True)
                return False
        tmp = destino.with_suffix(destino.suffix + ".tmp")
        if destino.suffix == ".zip":
            with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
                for membro, texto in partes:
                    z.writestr(membro, texto.encode("utf-8"))
        else:
            tmp.write_bytes(partes[0][1].encode("utf-8"))
        tmp.replace(destino)
        registrar(f"CVM {base}", "banco")
        print(f"  {destino.name}: 4UM_CVM ({total:,} linhas)".replace(",", "."), flush=True)
        return True
    except Exception as e:   # noqa: BLE001
        print(f"  {destino.name}: banco falhou ({str(e)[:120]}); baixando da CVM", flush=True)
        return False


# ---------------- séries ----------------
ALIAS_B3 = {"IBOV": "IBOVESPA"}


def indice_b3(codigo, desde):
    """{AAAA-MM: (data, fechamento do último dia útil do mês)} do 4UM_B3, ou None."""
    r = consulta("SELECT data, cota_indice FROM [4UM_B3].dbo.indices_b3_historico WHERE indice = ? AND data >= ? ORDER BY data",
                 ALIAS_B3.get(codigo, codigo), desde.isoformat())
    if not r or not r[1] or date.fromisoformat(str(r[1][0][0])[:10]) > desde + timedelta(days=40):
        return None   # sem o índice ou sem o começo do período: B3
    out = {}
    for d, v in r[1]:
        d = str(d)[:10]
        out[d[:7]] = (d, float(v))
    registrar(f"B3 índice {codigo}", "banco")
    return out


def fred(codigo, desde):
    """{data ISO: valor} de uma série do FRED guardada no 4UM_MERCADO, ou None."""
    r = consulta("SELECT data, valor FROM [4UM_MERCADO].fred.raw_indices_fred WHERE indice = ? AND data >= ? ORDER BY data",
                 codigo, desde.isoformat())
    if not r or not r[1]:
        return None
    registrar(f"FRED {codigo}", "banco")
    return {str(d)[:10]: float(v) for d, v in r[1] if v is not None}


def anbima_indice(nome, desde):
    """{AAAA-MM: (data, número-índice no último dia útil do mês)} de um índice ANBIMA no banco (IMA_RESULTADOS ou IDKA_RESULTADOS), ou None."""
    for sql in ("SELECT data_referencia, numero_indice FROM [4UM_ANBIMA].dbo.IMA_RESULTADOS WHERE indice = ? AND data_referencia >= ? ORDER BY data_referencia",
                "SELECT data_referencia, numero_indice FROM [4UM_ANBIMA].dbo.IDKA_RESULTADOS WHERE nome = ? AND data_referencia >= ? ORDER BY data_referencia"):
        r = consulta(sql, nome, desde.isoformat())
        if r and r[1]:
            registrar(f"ANBIMA {nome}", "banco")
            return {str(d)[:7]: (str(d)[:10], float(v)) for d, v in r[1] if v is not None}
    return None


def liquidez_b3(tickers):
    """{ticker: {data, preco, vol21, neg21}}: último fechamento e volume médio diário dos últimos 21 pregões (COTAHIST no banco)."""
    if conexao() is None or not tickers:
        return {}
    _, dias = consulta("SELECT DISTINCT TOP 21 data_pregao FROM [4UM_B3].dbo.cotacoes_vista ORDER BY data_pregao DESC")
    d0 = min(str(d[0])[:10] for d in dias)
    lista = ",".join(f"'{t}'" for t in tickers)
    _, rec = consulta(f"SELECT codneg, data_pregao, preult, voltot FROM [4UM_B3].dbo.cotacoes_vista WHERE codneg IN ({lista}) AND tpmerc = '010' AND data_pregao >= ?", d0)
    out = {}
    for t, d, p, v in rec:
        o = out.setdefault(t, {"data": None, "preco": None, "vol": []})
        if o["data"] is None or str(d)[:10] > o["data"]:
            o["data"], o["preco"] = str(d)[:10], float(p)
        o["vol"].append(float(v or 0))
    registrar("B3 liquidez de ETFs", "banco")
    return {t: {"data": o["data"], "preco": o["preco"], "vol21": round(sum(o["vol"]) / 21), "neg21": len(o["vol"])} for t, o in out.items()}


def sgs(codigo, inicio):
    """Série SGS do Banco Central (4UM_MERCADO.bcb.raw_indices_bcb) como pandas.Series indexada por data, ou None."""
    r = consulta("SELECT data, valor FROM [4UM_MERCADO].bcb.raw_indices_bcb WHERE indice = ? AND data >= ? ORDER BY data",
                 str(codigo), f"{inicio}-01-01")
    if not r or not r[1]:
        return None
    import pandas as pd
    registrar(f"BCB SGS {codigo}", "banco")
    return pd.Series({pd.Timestamp(str(d)[:10]): float(v) for d, v in r[1] if v is not None}).sort_index()


IMA_BANCO = {"IMA-B": "IMA-B", "IMA-B 5": "IMA-B 5", "IMA-B 5+": "IMA-B 5+", "IMA-S": "IMA-S", "IRF-M 1": "IRF-M 1", "IRF-M 1+": "IRF-M 1+"}
IDA_BANCO = {"IDA-GERAL": "IDA-Geral", "IDA-DI": "IDA-DI", "IDA-IPCA": "IDA-IPCA", "IDA-IPCA_INFRAESTRUTURA": "IDA-IPCA Infra",
             "IDA-IPCA_EX_INFRAESTRUTURA": "IDA-IPCA ex-Infra"}


def anbima_dia(d):
    """Mesmo formato de indices_rf._dia() para a data `d`, lido do 4UM_ANBIMA; None se o banco não tem a data."""
    r = consulta("SELECT indice, numero_indice, variacao_mensal, variacao_anual, variacao_ult12m, variacao_ult24m, yield, duration "
                 "FROM [4UM_ANBIMA].dbo.IMA_RESULTADOS WHERE data_referencia = ?", d.isoformat())
    if not r or not r[1]:
        return None
    f = lambda v: float(v) if v is not None else None   # noqa: E731
    out = {"indices": {}, "taxas": {}, "resumo": {}}
    for ind, num, vm, va, v12, v24, y, du in r[1]:
        nome = IMA_BANCO.get(ind)
        if nome:
            out["indices"][nome] = f(num)
            out["resumo"][nome] = {"mes": f(vm), "ano": f(va), "m12": f(v12), "m24": f(v24)}
            if nome in ("IMA-B 5", "IMA-B 5+", "IMA-B"):
                out["taxas"][nome] = {"taxa": f(y), "duration": f(du)}
    for ind, num, vm, va, v12, v24 in consulta(
            "SELECT indice, numero_indice, variacao_mensal, variacao_anual, variacao_ult12m, variacao_ult24m "
            "FROM [4UM_ANBIMA].dbo.IDA_RESULTADOS WHERE data_referencia = ?", d.isoformat())[1]:
        nome = IDA_BANCO.get(ind)
        if nome:
            out["indices"][nome] = f(num)
            out["resumo"][nome] = {"mes": f(vm), "ano": f(va), "m12": f(v12), "m24": f(v24)}
    for nm, num, vm, va, v12, tx in consulta(
            "SELECT nome, numero_indice, variacao_mensal, variacao_anual, variacao_ult12m, tx_venda "
            "FROM [4UM_ANBIMA].dbo.IDKA_RESULTADOS WHERE data_referencia = ?", d.isoformat())[1]:
        if nm in ("IDkA IPCA 2A", "IDkA IPCA 3A", "IDkA IPCA 5A"):
            out["indices"][nm] = f(num)
            out["taxas"][nm] = {"taxa": f(tx)}
            out["resumo"][nm] = {"mes": f(vm), "ano": f(va), "m12": f(v12), "m24": None}
    if not out["indices"]:
        return None
    registrar("ANBIMA IMA/IDA/IDkA", "banco")
    return out


def taxas_anbima(cnpjs):
    """{cnpj: {"Administração/Global": "0,10% a.a.", ...}} vigentes no cadastro ANBIMA (classe ou subclasse), ou {}."""
    if conexao() is None or not cnpjs:
        return {}
    lista = ",".join(f"'{re.sub(r'[^0-9]', '', c)}'" for c in cnpjs)
    r = consulta(f"""SELECT f.identificador_fundo, t.tipo_taxa, t.perfil_taxa, t.unidade_taxa, t.valor_percentual,
                            t.valor_percentual_taxa_maxima, t.data_inicio_vigencia
                     FROM [4UM_ANBIMA].dbo.CAD_FUNDOS f JOIN [4UM_ANBIMA].dbo.CAD_FUNDOS_TAXAS t ON t.codigo_fundo = f.codigo_fundo
                     WHERE f.identificador_fundo IN ({lista}) AND t.data_fim_vigencia IS NULL""")
    out = {}
    for cnpj, tipo, perfil, un, pct, pmax, ini in r[1]:
        if pct is None and pmax is None:
            continue
        txt = (f"{_fmt(pct).replace('.', ',')}% a.a." if pct is not None else "") + \
              (f" (máx. {_fmt(pmax).replace('.', ',')}%)" if pmax is not None else "")
        out.setdefault(cnpj, {})[f"Taxa {str(tipo).lower()}"] = {"valor": txt.strip(), "desde": _fmt(ini)}
    registrar("ANBIMA taxas", "banco")
    return out


def salvar_registro(arq):
    """Acrescenta as fontes usadas nesta execução ao registro (data/pipeline/fontes_banco.json)."""
    arq = Path(arq)
    atual = json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else {}
    agora = datetime.now().isoformat(timespec="minutes")
    for k, v in USO.items():
        atual[k] = {"origem": v, "em": agora}
    arq.parent.mkdir(parents=True, exist_ok=True)
    arq.write_text(json.dumps(atual, ensure_ascii=False, indent=1), encoding="utf-8")


__all__ = ["conexao", "arquivo_cvm", "indice_b3", "sgs", "anbima_dia", "taxas_anbima", "salvar_registro", "timedelta"]
