"""
Eventos das empresas (CVM, dados abertos IPE): todos os documentos eventuais entregues pela companhia (fatos relevantes,
comunicados, avisos, resultados, assembleias, reuniões da administração, negociações de administradores, partes
relacionadas, recuperação judicial, ofertas, dívida, governança etc.), com o link do documento oficial. As categorias
pequenas da CVM são agrupadas (GRUPOS_CVM); a categoria original vai em "categoria_cvm".
A lista de documentos recentes (Empresas › Fatos relevantes) e o Monitoramento usam só as 4 categorias principais.

O arquivo de dados abertos da CVM é trocado uma vez por dia (por volta das 07:00) e vai até o dia útil
anterior. Os documentos mais recentes vêm da consulta do ENET (sistema em que as companhias entregam os
documentos; não oficial como dados abertos), que mostra cada entrega minutos depois de feita. Se o ENET
falhar, fica só o arquivo de dados abertos.

Saídas: site/dados/eventos/{id}.json (últimos 3 anos por empresa) e
site/dados/eventos_recentes.json (documentos dos últimos 45 dias de todas, do mais recente ao mais antigo); copia a lista de empresas monitoradas
(config/monitoramento_empresas.csv, mantida pela página de Monitoramento) para site/dados/monitoramento/empresas.json.
Uso: py -m pipeline.eventos            (atualização diária: baixa de novo os arquivos da CVM)
     py -m pipeline.eventos --intradia (ao longo do dia: arquivos já baixados + ENET)
"""

import csv
import io
import json
import re
import sys
import zipfile
from datetime import date, datetime, timedelta, timezone

import pandas as pd
import requests

from config.config import RAW_DIR
from pipeline import DIR_DADOS_SITE, RAIZ
from src.screening import universo_perfis as universo_selecionado  # empresas + bancos listados

URL = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/IPE/DADOS/ipe_cia_aberta_{ano}.zip"
ENET = "https://www.rad.cvm.gov.br/ENET/"
LINK = ENET + "frmDownloadDocumento.aspx?Tela=ext&descTipo=IPE&CodigoInstituicao=1&numProtocolo={p}&numSequencia={s}&numVersao={v}"
CATEGORIAS = {"Fato Relevante": "fato", "Comunicado ao Mercado": "comunicado", "Aviso aos Acionistas": "aviso",
              "Dados Econômico-Financeiros": "resultados"}   # as 4 principais (documentos recentes e Monitoramento)
# Demais categorias do IPE: uma chave por categoria grande; as pequenas entram num grupo (o nome da CVM fica no documento)
GRUPOS_CVM = {
    "Assembleia": "assembleia", "Reunião da Administração": "reuniao",
    "Valores Mobiliários negociados e detidos (art. 11 da Instr. CVM nº 358)": "negociacao",
    "Comunicação sobre Transação entre Partes Relacionadas": "partes", "Calendário de Eventos Corporativos": "calendario",
    "Relatório Proventos": "proventos",
    "Informações de Companhias em Recuperação Judicial ou Extrajudicial": "recuperacao", "Informações Companhias em Falência": "recuperacao",
    "Sentença de Falência": "recuperacao", "Informações Companhias em Liquidação": "recuperacao",
    "Documentos de Oferta de Distribuição Pública": "ofertas", "OPA - Edital de Oferta Pública de Ações": "ofertas",
    "Escrituras e aditamentos de debêntures": "divida", "Aviso aos Debenturistas": "divida", "Termo de Emissão de Nota Comercial": "divida",
    "Termo de Securitização e Aditamentos de Direitos Creditórios": "divida",
    "Relatório de Sustentabilidade": "sustentabilidade", "Relato Integrado": "sustentabilidade",
    "Relatório de Informações Financeiras Relacionadas à Sustentabilidade - Padrão ISSB": "sustentabilidade",
}
GOVERNANCA = re.compile(r"^(Política|Regimento|Estatuto|Código de Conduta|Acordo de Acionistas|Informações sobre acordos|Contratos de Indenidade|"
                        r"Carta Anual de Governança|Plano de Remuneração|Convenção de grupos)", re.I)


def chave_categoria(cat):
    """Categoria do IPE → chave do painel (as 4 principais, as grandes, governança ou outros)."""
    if cat in CATEGORIAS:
        return CATEGORIAS[cat]
    if cat in GRUPOS_CVM:
        return GRUPOS_CVM[cat]
    return "governanca" if GOVERNANCA.match(cat or "") else "outros"


GRUPOS_MISTOS = {"recuperacao", "ofertas", "divida", "sustentabilidade", "governanca", "outros"}  # guardam o nome da CVM
ANOS = 3
DIAS_RECENTES = 45  # janela da tabela de documentos recentes (Empresas › Notícias e fatos relevantes)
DIAS_ENET = 10  # cobre fins de semana e feriados em que a CVM não troca o arquivo de dados abertos
DIR_EVENTOS = DIR_DADOS_SITE / "eventos"
DIR_RAW = RAW_DIR / "ipe"


def _abrir(link):
    """Link que abre o documento no navegador (o frmDownloadDocumento força o download do arquivo)."""
    m = re.search(r"numProtocolo=(\d+)", link or "")
    return f"{ENET}frmExibirArquivoIPEExterno.aspx?NumeroProtocoloEntrega={m[1]}" if m else link


ARQ_EMPRESAS_MONIT = RAIZ / "config" / "monitoramento_empresas.csv"


def baixar_ano(ano, usar_guardado=False):
    """ZIP anual da CVM; guarda uma cópia para as atualizações ao longo do dia não baixarem de novo."""
    arq = DIR_RAW / f"ipe_cia_aberta_{ano}.zip"
    if usar_guardado and arq.exists():
        conteudo = arq.read_bytes()
    else:
        r = requests.get(URL.format(ano=ano), timeout=120)
        if r.status_code == 404:
            return pd.DataFrame()
        r.raise_for_status()
        conteudo = r.content
        DIR_RAW.mkdir(parents=True, exist_ok=True)
        arq.write_bytes(conteudo)
    with zipfile.ZipFile(io.BytesIO(conteudo)) as z:
        return pd.read_csv(z.open(z.namelist()[0]), sep=";", encoding="latin1", dtype=str)


def _sem_tags(v):
    return re.sub(r"<[^>]+>", "", v or "").strip()


def _data_enet(v):
    m = re.search(r"<spanOrder>(\d{4})(\d{2})(\d{2})</spanOrder>", v or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def documentos_enet(dias=DIAS_ENET):
    """Documentos IPE entregues nos últimos dias, nas mesmas colunas do arquivo de dados abertos."""
    s = requests.Session()
    h = {"User-Agent": "Mozilla/5.0 (Painel de Gestao WM)", "Content-Type": "application/json; charset=utf-8",
         "X-Requested-With": "XMLHttpRequest"}
    s.get(ENET + "frmConsultaExternaCVM.aspx", headers=h, timeout=30)  # abre a sessão da consulta
    hoje = date.today()
    corpo = {"dataDe": (hoje - timedelta(days=dias)).strftime("%d/%m/%Y"), "dataAte": hoje.strftime("%d/%m/%Y"), "empresa": "",
             "setorAtividade": "-1", "categoriaEmissor": "-1", "situacaoEmissor": "-1", "tipoParticipante": "1", "dataReferencia": "",
             "categoria": "IPE_-1_-1_-1", "periodo": "2", "horaIni": "", "horaFim": "", "palavraChave": "", "ultimaDtRef": "false",
             "tipoEmpresa": "0", "token": "", "versaoCaptcha": ""}
    r = s.post(ENET + "frmConsultaExternaCVM.aspx/ListarDocumentos", headers=h, data=json.dumps(corpo), timeout=90)
    r.raise_for_status()
    d = r.json()["d"]
    if d.get("temErro") or d.get("SolicitarCaptcha") == "S":
        raise RuntimeError(f"ENET recusou a consulta: {d.get('msgErro') or 'pediu captcha'}")
    linhas = []
    # cada documento: código CVM, empresa, categoria, tipo, assunto/espécie, referência, entrega, situação, versão, modalidade,
    # ações (com os números do documento), assunto, (vazio)
    for l in (x.split("$&") for x in d.get("dados", "").split("&*") if x):
        if len(l) < 12 or not l[2]:
            continue
        ids = re.search(r"OpenDownloadDocumentos\('(\d+)','(\d+)','(\d+)'", l[10])
        if not ids:
            continue
        seq, versao, prot = ids.groups()
        especie = re.sub(r"^\s*-\s*", "", re.sub(r"<spanOrder>.*?</spanOrder>", "", l[4])).strip()
        linhas.append({"Codigo_CVM": l[0].replace("-", "").lstrip("0"), "Categoria": l[2], "Tipo": _sem_tags(l[3]).strip(" -") or None,
                       "Especie": especie or None, "Assunto": _sem_tags(l[11]) or None, "Data_Referencia": _data_enet(l[5]),
                       "Data_Entrega": _data_enet(l[6]), "Versao": versao, "Link_Download": LINK.format(p=prot, s=seq, v=versao)})
    return pd.DataFrame(linhas)


def publicar_empresas_monitoradas():
    lista = []
    if ARQ_EMPRESAS_MONIT.exists():
        with ARQ_EMPRESAS_MONIT.open(encoding="utf-8-sig", newline="") as f:
            lista = [{"ticker": r["ticker"].strip().upper(), "nome": (r.get("nome") or "").strip(), "desde": (r.get("desde") or "").strip()}
                     for r in csv.DictReader(f, delimiter=";") if (r.get("ticker") or "").strip()]
    (DIR_DADOS_SITE / "monitoramento").mkdir(parents=True, exist_ok=True)
    (DIR_DADOS_SITE / "monitoramento" / "empresas.json").write_text(json.dumps({"lista": lista}, ensure_ascii=False), encoding="utf-8")


def _texto(v):
    return v.strip() if isinstance(v, str) and v.strip() else None


def gerar(intradia=False):
    publicar_empresas_monitoradas()
    universo = universo_selecionado()
    id_por_cnpj = {c: ts[0] for c, ts in zip(universo["CNPJ_CIA"], universo["tickers_lista"])}
    hoje = date.today()
    partes = [baixar_ano(a, usar_guardado=intradia) for a in range(hoje.year - ANOS + 1, hoje.year + 1)]
    df = pd.concat([p for p in partes if not p.empty], ignore_index=True)
    falha_enet = None
    try:
        enet = documentos_enet()
        # o ENET traz o código CVM; o CNPJ vem dos próprios arquivos da CVM
        cnpj_por_codigo = dict(zip(df["Codigo_CVM"].str.lstrip("0"), df["CNPJ_Companhia"]))
        enet["CNPJ_Companhia"] = enet["Codigo_CVM"].map(cnpj_por_codigo) if not enet.empty else None
        df = pd.concat([df, enet.dropna(subset=["CNPJ_Companhia"])], ignore_index=True)
    except Exception as e:  # noqa: BLE001
        falha_enet = repr(e)[:300]
        print("⚠️ ENET:", falha_enet)
    df = df[df["Categoria"].notna() & df["CNPJ_Companhia"].isin(id_por_cnpj)].copy()
    # Mesma entrega reapresentada aparece com versões diferentes (e o mesmo documento vem dos dados abertos e do ENET):
    # fica a versão mais recente de cada número de protocolo
    df["Numero"] = pd.to_numeric(df["Link_Download"].str.extract(r"numProtocolo=(\d+)")[0], errors="coerce")
    df["Versao"] = pd.to_numeric(df["Versao"], errors="coerce").fillna(1)
    df = df.sort_values("Versao").drop_duplicates("Numero", keep="last")
    df = df.sort_values(["Data_Entrega", "Numero"], ascending=False)

    DIR_EVENTOS.mkdir(parents=True, exist_ok=True)
    recentes = []
    for cnpj, grupo in df.groupby("CNPJ_Companhia"):
        id_ = id_por_cnpj[cnpj]
        eventos = [{
            "data": r.Data_Entrega[:10], "referencia": _texto(r.Data_Referencia),
            "categoria": chave_categoria(r.Categoria), "tipo": _texto(r.Tipo), "especie": _texto(r.Especie),
            "assunto": _texto(r.Assunto) or _texto(r.Tipo) or r.Categoria, "link": _abrir(_texto(r.Link_Download)),
            **({"categoria_cvm": r.Categoria} if chave_categoria(r.Categoria) in GRUPOS_MISTOS else {}),
        } for r in grupo.itertuples()]
        (DIR_EVENTOS / f"{id_}.json").write_text(json.dumps({"id": id_, "eventos": eventos}, ensure_ascii=False,
                                                            separators=(",", ":")), encoding="utf-8")
        recentes += [(e["data"], n, {"id": id_, **e}) for e, n in zip(eventos, grupo["Numero"])
                     if e["data"] >= str(hoje - timedelta(days=DIAS_RECENTES)) and e["categoria"] in CATEGORIAS.values()]

    # do mais recente ao mais antigo; no mesmo dia, pelo número do protocolo (ordem de entrega)
    recentes = [e for _, _, e in sorted(recentes, key=lambda x: (x[0], x[1] if x[1] == x[1] else 0), reverse=True)]
    (DIR_DADOS_SITE / "eventos_recentes.json").write_text(json.dumps(
        {"gerado_em": hoje.isoformat(), "atualizado_em": datetime.now(timezone.utc).isoformat(timespec="minutes"),
         "enet": falha_enet is None, "dias": DIAS_RECENTES, "eventos": recentes}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ eventos: {df['CNPJ_Companhia'].nunique()} empresas, {len(df)} documentos "
          f"({(df['Categoria'] == 'Fato Relevante').sum()} fatos relevantes; último em {df['Data_Entrega'].max()[:10]})")
    if falha_enet and intradia:
        raise RuntimeError(f"ENET indisponível: {falha_enet}")
    return len(df)


def intradia():
    """Atualização ao longo do dia; registra no status.json para aparecer na página Status dos dados."""
    inicio = datetime.now(timezone.utc)
    erro = None
    try:
        gerar(intradia=True)
    except Exception as e:  # noqa: BLE001
        erro = repr(e)[:300]
        print("❌", erro)
    arq = DIR_DADOS_SITE / "status.json"
    status = json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else {"etapas": {}}
    status.setdefault("etapas", {})["eventos_intradia"] = {
        "ok": erro is None, "segundos": round((datetime.now(timezone.utc) - inicio).total_seconds()),
        "em": datetime.now(timezone.utc).isoformat(timespec="minutes"), **({"erro": erro} if erro else {})}
    arq.write_text(json.dumps(status, ensure_ascii=False, indent=1), encoding="utf-8")
    if erro:
        sys.exit(1)


if __name__ == "__main__":
    intradia() if "--intradia" in sys.argv else gerar()
