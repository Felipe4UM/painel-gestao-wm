"""
Servidor local do site (substitui o `python -m http.server`): serve a pasta site/ e recebe as inclusões e remoções
da lista de Monitoramento feitas na página (fundos e empresas).

A cada mudança na lista:
1. valida os CNPJs contra a base de fundos gerada pelo pipeline (fundos em geral, estruturados e ETFs da B3);
2. grava config/monitoramento.csv e site/dados/monitoramento/lista.json;
3. faz o commit e o push do config/monitoramento.csv na branch `ajuste-produto` (só nela: em outra branch não grava no git;
   a branch muda pela variável MONITORAMENTO_BRANCH);
4. dispara em segundo plano o histórico completo dos fundos (pipeline/monitoramento.py).

A lista de empresas (config/monitoramento_empresas.csv) segue o mesmo caminho, validada contra as empresas que têm
documentos da CVM no site (site/dados/eventos); não há histórico a buscar: os documentos já vêm do pipeline de eventos.

Enquanto está ligado, atualiza os fatos relevantes, comunicados e resultados das empresas (pipeline/eventos.py --intradia)
nos mesmos horários do GitHub: 07:30, 11:00, 14:30 e 18:00; ao ligar, recupera o último horário perdido.

Só atende o próprio computador (127.0.0.1): ninguém na rede consegue mudar a lista.
Uso: py -m pipeline.servidor_local [porta]   (padrão 8765)
"""

import base64
import csv
import gzip
import http.server
import urllib.parse
import urllib.request
import json
import re
import subprocess
import sys
import threading
from datetime import date, datetime, timedelta
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SITE = RAIZ / "site"
ARQ_LISTA = RAIZ / "config" / "monitoramento.csv"
ARQ_LISTA_SITE = SITE / "dados" / "monitoramento" / "lista.json"
# Branch em que a lista é salva (hoje a ajuste-produto, antiga frederico; para outra, basta definir MONITORAMENTO_BRANCH)
BRANCH = __import__("os").environ.get("MONITORAMENTO_BRANCH", "ajuste-produto")
# Previsibilidade da receita de cada empresa (aba Rating), marcada à mão na página: {ticker: "previsivel" | "nao_previsivel"}.
# Fica em site/config (versionado, ao contrário de site/dados), então vale também no site publicado (só leitura lá)
ARQ_PREVIS = SITE / "config" / "previsibilidade.json"
ARQ_EMPRESAS = RAIZ / "config" / "monitoramento_empresas.csv"
ARQ_EMPRESAS_SITE = SITE / "dados" / "monitoramento" / "empresas.json"
PYTHON = RAIZ / ".venv" / "Scripts" / "python.exe"
# Monitoramento offshore: só a agenda de verificação (não há dados automáticos desses ativos). Fica em site/config
# (versionado), então o site publicado também mostra a lista (só leitura lá)
ARQ_OFFSHORE = SITE / "config" / "monitoramento_offshore.json"
# Acompanhamento por classe (Produtos › Fundos › classe › Acompanhamento): fundos escolhidos à mão, além dos do
# Monitoramento. Não estão necessariamente na carteira. Versionado: o site publicado mostra só para leitura
ARQ_ACOMP = SITE / "config" / "acompanhamento_classes.json"
# Texto de acompanhamento escrito à mão (aba Acompanhamento dos fundos de ações do Monitoramento):
# {cnpj: {"texto", "atualizado_em"}}. Versionado: o site publicado mostra só para leitura
ARQ_TEXTO = SITE / "config" / "acompanhamento_texto.json"
CAMPOS_OFFSHORE = ("nome", "tipo", "identificador", "desde", "atualizacao", "prazo", "objetivo")
# Contatos das gestoras (nome, cargo, e-mail, telefone): dado pessoal, fica SÓ neste computador (fora do Git e do site publicado)
ARQ_CONTATOS = RAIZ / "config" / "contatos.local.json"
_gestoras_cache = {}

_trava = threading.Lock()
_estado = {"git": None, "historico": None}   # últimas mensagens para a página


def ler_lista():
    if not ARQ_LISTA.exists():
        return []
    with ARQ_LISTA.open(encoding="utf-8-sig", newline="") as f:
        return [{"cnpj": r["cnpj"].strip(), "nome": r.get("nome", "").strip(), "desde": r.get("desde", "").strip(),
                 "prazo": (r.get("prazo") or "").strip(), "objetivo": (r.get("objetivo") or "").strip(),
                 "monitoramento": (r.get("monitoramento") or "").strip(), "observacao": (r.get("observacao") or "").strip(),
                 "atualizacao": (r.get("atualizacao") or "").strip()}
                for r in csv.DictReader(f, delimiter=";") if r.get("cnpj", "").strip().isdigit()]


def gravar_lista(lista):
    ARQ_LISTA.parent.mkdir(parents=True, exist_ok=True)
    with ARQ_LISTA.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["cnpj", "nome", "desde", "atualizacao", "prazo", "objetivo", "monitoramento", "observacao"])
        for x in sorted(lista, key=lambda x: (x["desde"], x["nome"])):
            w.writerow([x["cnpj"], x["nome"], x["desde"], x.get("atualizacao", ""), x.get("prazo", ""), x.get("objetivo", ""), x.get("monitoramento", ""), x.get("observacao", "")])
    ARQ_LISTA_SITE.parent.mkdir(parents=True, exist_ok=True)
    ARQ_LISTA_SITE.write_text(json.dumps({"lista": lista}, ensure_ascii=False), encoding="utf-8")


def ler_empresas():
    if not ARQ_EMPRESAS.exists():
        return []
    with ARQ_EMPRESAS.open(encoding="utf-8-sig", newline="") as f:
        return [{"ticker": r["ticker"].strip().upper(), "nome": r.get("nome", "").strip(), "desde": r.get("desde", "").strip(),
                 "prazo": (r.get("prazo") or "").strip(), "objetivo": (r.get("objetivo") or "").strip(),
                 "monitoramento": (r.get("monitoramento") or "").strip(), "observacao": (r.get("observacao") or "").strip(),
                 "atualizacao": (r.get("atualizacao") or "").strip()}
                for r in csv.DictReader(f, delimiter=";") if r.get("ticker", "").strip()]


def gravar_empresas(lista):
    with ARQ_EMPRESAS.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["ticker", "nome", "desde", "atualizacao", "prazo", "objetivo", "monitoramento", "observacao"])
        for x in sorted(lista, key=lambda x: (x["desde"], x["ticker"])):
            w.writerow([x["ticker"], x["nome"], x["desde"], x.get("atualizacao", ""), x.get("prazo", ""), x.get("objetivo", ""), x.get("monitoramento", ""), x.get("observacao", "")])
    ARQ_EMPRESAS_SITE.parent.mkdir(parents=True, exist_ok=True)
    ARQ_EMPRESAS_SITE.write_text(json.dumps({"lista": lista}, ensure_ascii=False), encoding="utf-8")


def base_empresas():
    """{ticker: nome} das empresas com documentos da CVM no site (empresas e bancos listados)."""
    nomes = {}
    arq = SITE / "dados" / "empresas.json"
    if arq.exists():
        nomes = {e["id"]: e.get("nome") or e["id"] for e in json.loads(arq.read_text(encoding="utf-8"))}
    return {a.stem: nomes.get(a.stem, a.stem) for a in (SITE / "dados" / "eventos").glob("*.json")}


def base_fundos():
    """{cnpj: nome} das classes da pesquisa (fundos em geral, estruturados e ETFs)."""
    out = {}
    for arq in (SITE / "dados" / "fundos" / "indice.json.gz", SITE / "dados" / "estruturados" / "indice.json.gz",
                SITE / "dados" / "etfs" / "indice.json.gz"):   # ETFs listados na B3 (pipeline/etfs.py)
        if arq.exists():
            d = json.loads(gzip.decompress(arq.read_bytes()).decode("utf-8"))
            i_c, i_n = d["meta"]["colunas"].index("cnpj"), d["meta"]["colunas"].index("nome")
            out.update({f[i_c]: f[i_n] for f in d["fundos"]})
    return out


def ler_previs():
    try:
        return json.loads(ARQ_PREVIS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def ler_acomp():
    try:
        return json.loads(ARQ_ACOMP.read_text(encoding="utf-8")).get("classes", {})
    except (OSError, ValueError):
        return {}


def ler_textos():
    try:
        return json.loads(ARQ_TEXTO.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


# Baixar documentos das Informações relevantes (Monitoramento), um arquivo por documento: só destas fontes públicas
HOSTS_DOCS = ("documentos-fundos.b3.com.br", "fnet.bmfbovespa.com.br", "sistemas.cvm.gov.br", "web.cvm.gov.br",
              "www.rad.cvm.gov.br", "rad.cvm.gov.br")


def _url_arquivo(url):
    """Link de exibição → link do arquivo (Fundos.NET e RAD da CVM abrem um visualizador, não o PDF)."""
    u = urllib.parse.urlparse(url)
    q = urllib.parse.parse_qs(u.query)
    if u.netloc == "fnet.bmfbovespa.com.br" and u.path.endswith("/exibirDocumento") and q.get("id"):
        return f"https://fnet.bmfbovespa.com.br/fnet/publico/downloadDocumento?id={q['id'][0]}"
    if u.netloc.endswith("rad.cvm.gov.br") and "frmExibirArquivoIPEExterno" in u.path and q.get("NumeroProtocoloEntrega"):
        return ("https://www.rad.cvm.gov.br/ENET/frmDownloadDocumento.aspx?Tela=ext&descTipo=IPE&CodigoInstituicao=1"
                f"&numProtocolo={q['NumeroProtocoloEntrega'][0]}")
    return url


def _baixar_doc(url):
    """(bytes, extensão) do documento."""
    pedido = urllib.request.Request(_url_arquivo(url), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(pedido, timeout=60) as r:
        b, tipo, disp = r.read(), r.headers.get("Content-Type") or "", r.headers.get("Content-Disposition") or ""
    if not b.startswith(b"%PDF") and "fnet" in url:   # o Fundos.NET às vezes entrega o PDF em base64
        try:
            d = base64.b64decode(b, validate=True)
            if d.startswith(b"%PDF"):
                b = d
        except ValueError:
            pass
    m = re.search(r'filename="?[^";]*\.([A-Za-z0-9]{2,4})"?', disp)
    ext = "pdf" if b.startswith(b"%PDF") else (m.group(1).lower() if m else "xml" if b.lstrip().startswith(b"<?xml")
                                               else "html" if "html" in tipo else "bin")
    if ext in ("html", "htm"):
        raise ValueError("a fonte devolveu uma página no lugar do documento")
    return b, ext


def _nome_arquivo(nome):
    n = re.sub(r'[\\/:*?"<>|\r\n\t]+', " ", str(nome or "documento"))
    return re.sub(r"\s+", " ", n).strip(" .")[:120] or "documento"


def ler_offshore():
    try:
        return json.loads(ARQ_OFFSHORE.read_text(encoding="utf-8")).get("lista", [])
    except (OSError, ValueError):
        return []


def gravar_offshore(lista):
    ARQ_OFFSHORE.parent.mkdir(parents=True, exist_ok=True)
    lista = sorted(lista, key=lambda x: (x.get("tipo", ""), x.get("nome", "").upper()))
    ARQ_OFFSHORE.write_text(json.dumps({"lista": lista}, ensure_ascii=False, indent=1), encoding="utf-8")


def _id_offshore(nome):
    import re
    import unicodedata
    t = unicodedata.normalize("NFD", nome).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:60]


def ler_contatos():
    try:
        return json.loads(ARQ_CONTATOS.read_text(encoding="utf-8")).get("lista", [])
    except (OSError, ValueError):
        return []


def gravar_contatos(lista):
    ARQ_CONTATOS.parent.mkdir(parents=True, exist_ok=True)
    ARQ_CONTATOS.write_text(json.dumps({"lista": lista}, ensure_ascii=False, indent=1), encoding="utf-8")


def gestoras():
    """[[cnpj, nome]] das gestoras dos fundos do painel (fundos líquidos e estruturados), pelo cadastro da CVM; cache por arquivo."""
    arqs = sorted((SITE / "dados" / "fundos" / "f").glob("*.json.gz")) + sorted((SITE / "dados" / "estruturados" / "f").glob("*.json.gz"))
    marca = sum(a.stat().st_mtime for a in arqs)
    if _gestoras_cache.get("marca") == marca:
        return _gestoras_cache["lista"]
    nomes = {}
    for a in arqs:
        try:
            for f in json.loads(gzip.decompress(a.read_bytes()).decode("utf-8")).get("fundos", {}).values():
                fu = f.get("fundo") or {}
                c, n = "".join(ch for ch in str(fu.get("CPF_CNPJ_Gestor") or "") if ch.isdigit()), (fu.get("Gestor") or "").strip()
                if len(c) == 14 and n:
                    nomes.setdefault(c, n)
        except (OSError, ValueError):
            continue
    lista = sorted(([c, n] for c, n in nomes.items()), key=lambda x: x[1].upper())
    _gestoras_cache.update(marca=marca, lista=lista)
    return lista


def _git(*args):
    return subprocess.run(["git", *args], cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", errors="replace")


def salvar_no_git(mensagem, arq=ARQ_LISTA):
    """Commit + push só da lista (config/monitoramento.csv ou config/monitoramento_empresas.csv), e só na branch BRANCH."""
    branch = _git("branch", "--show-current").stdout.strip()
    if branch != BRANCH:
        _estado["git"] = f"lista salva só neste computador: a branch atual é '{branch}', não '{BRANCH}'"
        return
    _git("add", str(arq.relative_to(RAIZ)))
    c = _git("commit", "-m", f"{mensagem}\n\nAtualizado pela página do painel (pipeline/servidor_local.py).",
             "--", str(arq.relative_to(RAIZ)))
    if c.returncode != 0 and "nothing to commit" not in (c.stdout + c.stderr):
        _estado["git"] = f"commit não feito: {(c.stderr or c.stdout).strip()[:200]}"
        return
    for tentativa in range(3):   # o GitHub às vezes recusa com erro passageiro (500)
        p = _git("push", "origin", BRANCH)
        if p.returncode == 0:
            break
        __import__("time").sleep(10 * (tentativa + 1))
    _estado["git"] = f"salvo na branch {BRANCH}" if p.returncode == 0 else f"commit feito, push falhou: {p.stderr.strip()[:200]}"


_job = {"proc": None, "pendente": False}


def disparar_historico():
    """Roda pipeline/monitoramento.py em segundo plano; se já houver um rodando, roda de novo quando ele terminar."""
    with _trava:
        if _job["proc"] and _job["proc"].poll() is None:
            _job["pendente"] = True
            return
        py = str(PYTHON) if PYTHON.exists() else sys.executable
        log = (RAIZ / "data" / "pipeline" / "monitoramento.log").open("w", encoding="utf-8")
        _job["proc"] = subprocess.Popen([py, "-m", "pipeline.monitoramento"], cwd=RAIZ, stdout=log, stderr=subprocess.STDOUT,
                                        env={**__import__("os").environ, "PYTHONUTF8": "1"})
        _estado["historico"] = "buscando o histórico completo dos fundos"

    def esperar(proc):
        proc.wait()
        _estado["historico"] = "histórico atualizado" if proc.returncode == 0 else "a busca do histórico falhou (ver data/pipeline/monitoramento.log)"
        if _job["pendente"]:
            _job["pendente"] = False
            disparar_historico()
    threading.Thread(target=esperar, args=(_job["proc"],), daemon=True).start()


def _editar(lista, editar, chave):
    """Prazo, objetivo, monitoramento e observação, editados na página: {id: {"prazo": ..., ...}}. Devolve os ids alterados."""
    alterados = []
    for x in lista:
        novo = (editar or {}).get(x[chave])
        if not isinstance(novo, dict):
            continue
        mudou = False
        for k in ("atualizacao", "prazo", "objetivo", "monitoramento", "observacao"):
            if k in novo and str(novo[k] or "").strip()[:300] != x.get(k, ""):
                x[k] = str(novo[k] or "").strip()[:300]
                mudou = True
        if mudou:
            alterados.append(x[chave])
    return alterados


class Servidor(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(SITE), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, obj, status=200):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith("/api/baixar_doc?"):
            return self._baixar_doc()
        if self.path.startswith("/api/previsibilidade"):
            return self._json({"marcas": ler_previs(), "git": _estado["git"]})
        if self.path.startswith("/api/monitoramento_empresas"):
            return self._json({"lista": ler_empresas(), "git": _estado["git"]})
        if self.path.startswith("/api/monitoramento_offshore"):
            return self._json({"lista": ler_offshore(), "git": _estado["git"]})
        if self.path.startswith("/api/texto_fundo"):
            return self._json({"textos": ler_textos(), "git": _estado["git"]})
        if self.path.startswith("/api/acompanhamento"):
            return self._json({"classes": ler_acomp(), "git": _estado["git"]})
        if self.path.startswith("/api/contatos"):
            return self._json({"lista": ler_contatos()})
        if self.path.startswith("/api/gestoras"):
            return self._json({"lista": gestoras()})
        if self.path.startswith("/api/monitoramento"):
            rodando = bool(_job["proc"] and _job["proc"].poll() is None)
            return self._json({"lista": ler_lista(), "git": _estado["git"], "historico": _estado["historico"], "rodando": rodando})
        return super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/previsibilidade"):
            try:
                corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0) or 0)) or b"{}")
            except ValueError:
                return self._json({"erro": "pedido inválido"}, 400)
            ticker, valor = str(corpo.get("ticker", "")).strip().upper(), corpo.get("valor")
            if not ticker or valor not in ("previsivel", "nao_previsivel", None):
                return self._json({"erro": "pedido inválido"}, 400)
            with _trava:
                marcas = ler_previs()
                if valor:
                    marcas[ticker] = valor
                else:
                    marcas.pop(ticker, None)
                ARQ_PREVIS.write_text(json.dumps(dict(sorted(marcas.items())), ensure_ascii=False, indent=1), encoding="utf-8")
            rotulo = {"previsivel": "receita previsível", "nao_previsivel": "receita não previsível", None: "sem marcação"}[valor]
            threading.Thread(target=salvar_no_git, args=(f"Rating: {ticker} com {rotulo}", ARQ_PREVIS), daemon=True).start()
            return self._json({"marcas": marcas})
        if self.path.startswith("/api/contatos"):
            try:
                corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0) or 0)) or b"{}")
            except ValueError:
                return self._json({"erro": "pedido inválido"}, 400)
            return self._contatos(corpo)
        if self.path.startswith("/api/texto_fundo"):
            try:
                corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0) or 0)) or b"{}")
            except ValueError:
                return self._json({"erro": "pedido inválido"}, 400)
            return self._texto(corpo)
        if self.path.startswith("/api/acompanhamento"):
            try:
                corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0) or 0)) or b"{}")
            except ValueError:
                return self._json({"erro": "pedido inválido"}, 400)
            return self._acomp(corpo)
        if not self.path.startswith("/api/monitoramento"):
            return self._json({"erro": "endereço desconhecido"}, 404)
        try:
            corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0) or 0)) or b"{}")
        except ValueError:
            return self._json({"erro": "pedido inválido"}, 400)
        if self.path.startswith("/api/monitoramento_empresas"):
            return self._empresas(corpo)
        if self.path.startswith("/api/monitoramento_offshore"):
            return self._offshore(corpo)
        so_digitos = lambda xs: [("".join(ch for ch in str(x) if ch.isdigit())).zfill(14) for x in (xs or [])]
        adicionar, remover = so_digitos(corpo.get("adicionar")), set(so_digitos(corpo.get("remover")))
        with _trava:
            lista = ler_lista()
            ja = {x["cnpj"] for x in lista}
            base = base_fundos() if adicionar else {}
            novos = [c for c in dict.fromkeys(adicionar) if c not in ja and c in base]
            recusados = [c for c in adicionar if c not in base and c not in ja]
            repetidos = [c for c in adicionar if c in ja]
            removidos = [x["cnpj"] for x in lista if x["cnpj"] in remover]
            editados = _editar(lista, corpo.get("editar"), "cnpj")
            if novos or removidos or editados:
                hoje = date.today().isoformat()
                lista = [x for x in lista if x["cnpj"] not in remover] + [{"cnpj": c, "nome": base[c], "desde": hoje, "prazo": "", "objetivo": "", "monitoramento": "", "observacao": ""} for c in novos]
                gravar_lista(lista)
        if novos or removidos or editados:
            partes = ([f"adiciona {len(novos)}"] if novos else []) + ([f"remove {len(removidos)}"] if removidos else []) + ([f"edita {len(editados)}"] if editados else [])
            threading.Thread(target=salvar_no_git, args=(f"Monitoramento: {' e '.join(partes)} fundo(s)",), daemon=True).start()
            if novos:
                disparar_historico()
        return self._json({"lista": lista, "novos": novos, "removidos": removidos, "recusados": recusados, "repetidos": repetidos})


    def _empresas(self, corpo):
        tickers = lambda xs: [str(x).strip().upper() for x in (xs or []) if str(x).strip()]
        adicionar, remover = list(dict.fromkeys(tickers(corpo.get("adicionar")))), set(tickers(corpo.get("remover")))
        with _trava:
            lista = ler_empresas()
            ja = {x["ticker"] for x in lista}
            base = base_empresas() if adicionar else {}
            novos = [t for t in adicionar if t not in ja and t in base]
            recusados = [t for t in adicionar if t not in base and t not in ja]
            repetidos = [t for t in adicionar if t in ja]
            removidos = [x["ticker"] for x in lista if x["ticker"] in remover]
            editados = _editar(lista, corpo.get("editar"), "ticker")
            if novos or removidos or editados:
                hoje = date.today().isoformat()
                lista = [x for x in lista if x["ticker"] not in remover] + [{"ticker": t, "nome": base[t], "desde": hoje, "prazo": "", "objetivo": "", "monitoramento": "", "observacao": ""} for t in novos]
                gravar_empresas(lista)
        if novos or removidos or editados:
            partes = ([f"adiciona {', '.join(novos)}"] if novos else []) + ([f"remove {', '.join(removidos)}"] if removidos else []) + ([f"edita {', '.join(editados)}"] if editados else [])
            threading.Thread(target=salvar_no_git, args=(f"Monitoramento de empresas: {' e '.join(partes)}", ARQ_EMPRESAS), daemon=True).start()
        return self._json({"lista": lista, "novos": novos, "removidos": removidos, "recusados": recusados, "repetidos": repetidos})


    def _acomp(self, corpo):
        """{classe, adicionar: [cnpj], remover: [cnpj]}"""
        classe = re.sub(r"[^a-z]", "", str(corpo.get("classe") or ""))[:20]
        if not classe:
            return self._json({"erro": "classe faltando"}, 400)
        with _trava:
            cl = ler_acomp()
            atual = cl.get(classe, [])
            novos = [c for c in ("".join(ch for ch in str(x) if ch.isdigit()).zfill(14) for x in corpo.get("adicionar") or []) if c not in atual and c != "0" * 14]
            fora = {"".join(ch for ch in str(x) if ch.isdigit()).zfill(14) for x in corpo.get("remover") or []}
            cl[classe] = sorted([c for c in atual if c not in fora] + novos)
            if novos or fora:
                ARQ_ACOMP.parent.mkdir(parents=True, exist_ok=True)
                ARQ_ACOMP.write_text(json.dumps({"classes": cl}, ensure_ascii=False, indent=1), encoding="utf-8")
        if novos or fora:
            threading.Thread(target=salvar_no_git, args=(f"Acompanhamento {classe}: {len(novos)} incluído(s), {len(fora)} retirado(s)", ARQ_ACOMP), daemon=True).start()
        return self._json({"classes": ler_acomp()})

    def _baixar_doc(self):
        """GET /api/baixar_doc?url=…&nome=…: busca o documento na fonte e devolve como arquivo (nada fica gravado)."""
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        url, nome = (q.get("url") or [""])[0], (q.get("nome") or [""])[0]
        if urllib.parse.urlparse(url).netloc not in HOSTS_DOCS:
            return self._json({"erro": "fonte não permitida"}, 400)
        try:
            b, ext = _baixar_doc(url)
        except Exception as e:   # noqa: BLE001
            return self._json({"erro": str(e)[:200]}, 502)
        arq = f"{_nome_arquivo(nome)}.{ext}"
        self.send_response(200)
        self.send_header("Content-Type", "application/pdf" if ext == "pdf" else "application/octet-stream")
        self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{urllib.parse.quote(arq)}")
        self.send_header("X-Arquivo", urllib.parse.quote(arq))
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _texto(self, corpo):
        """{cnpj, texto}: grava o texto de acompanhamento do fundo (texto vazio apaga)."""
        cnpj = "".join(ch for ch in str(corpo.get("cnpj") or "") if ch.isdigit())
        texto = str(corpo.get("texto") or "").replace("\r\n", "\n").strip()
        if len(cnpj) != 14 or len(texto) > 50000:
            return self._json({"erro": "pedido inválido"}, 400)
        with _trava:
            textos = ler_textos()
            if (textos.get(cnpj) or {}).get("texto", "") == texto:
                return self._json({"textos": textos, "mudou": False})
            if texto:
                textos[cnpj] = {"texto": texto, "atualizado_em": date.today().isoformat()}
            else:
                textos.pop(cnpj, None)
            ARQ_TEXTO.parent.mkdir(parents=True, exist_ok=True)
            ARQ_TEXTO.write_text(json.dumps(dict(sorted(textos.items())), ensure_ascii=False, indent=1), encoding="utf-8")
        threading.Thread(target=salvar_no_git, args=(f"Acompanhamento: texto do fundo {cnpj}", ARQ_TEXTO), daemon=True).start()
        return self._json({"textos": textos, "mudou": True})

    def _offshore(self, corpo):
        """{adicionar: [{nome, tipo, identificador, prazo, objetivo}], remover: [id], editar: {id: {campo: valor}}}"""
        with _trava:
            lista = ler_offshore()
            ja = {x["id"] for x in lista}
            hoje = date.today().isoformat()
            novos, repetidos = [], []
            for a in corpo.get("adicionar") or []:
                nome = str((a or {}).get("nome", "")).strip()[:200]
                if not nome:
                    continue
                i = _id_offshore(nome)
                if i in ja:
                    repetidos.append(nome)
                    continue
                item = {"id": i, "nome": nome, "desde": hoje, **{k: str(a.get(k, "") or "").strip()[:300] for k in CAMPOS_OFFSHORE if k not in ("nome", "desde")}}
                lista.append(item); ja.add(i); novos.append(nome)
            remover = {str(x) for x in corpo.get("remover") or []}
            removidos = [x["nome"] for x in lista if x["id"] in remover]
            lista = [x for x in lista if x["id"] not in remover]
            editados = []
            for x in lista:
                novo = (corpo.get("editar") or {}).get(x["id"])
                if isinstance(novo, dict):
                    for k in ("tipo", "identificador", "atualizacao", "prazo", "objetivo"):
                        if k in novo and str(novo[k] or "").strip()[:300] != x.get(k, ""):
                            x[k] = str(novo[k] or "").strip()[:300]
                            editados.append(x["nome"])
            if novos or removidos or editados:
                gravar_offshore(lista)
        if novos or removidos or editados:
            partes = ([f"adiciona {len(novos)}"] if novos else []) + ([f"remove {len(removidos)}"] if removidos else []) + ([f"edita {len(set(editados))}"] if editados else [])
            threading.Thread(target=salvar_no_git, args=(f"Monitoramento offshore: {' e '.join(partes)} ativo(s)", ARQ_OFFSHORE), daemon=True).start()
        return self._json({"lista": ler_offshore(), "novos": novos, "removidos": removidos, "repetidos": repetidos})


    def _contatos(self, corpo):
        """{adicionar: [{nome, cargo, email, telefone, gestora_id, gestora_nome, lado}], remover: [id], editar: {id: {...}}}. Só local, sem Git."""
        import uuid
        campos = ("nome", "cargo", "email", "telefone", "gestora_id", "gestora_nome", "lado")
        with _trava:
            lista = ler_contatos()
            for a in corpo.get("adicionar") or []:
                if str((a or {}).get("nome", "")).strip() and str(a.get("gestora_id", "")).strip():
                    lista.append({"id": uuid.uuid4().hex[:12], **{k: str(a.get(k, "") or "").strip()[:200] for k in campos}})
            remover = {str(x) for x in corpo.get("remover") or []}
            lista = [x for x in lista if x["id"] not in remover]
            for x in lista:
                novo = (corpo.get("editar") or {}).get(x["id"])
                if isinstance(novo, dict):
                    x.update({k: str(novo[k] or "").strip()[:200] for k in campos if k in novo})
            gravar_contatos(lista)
        return self._json({"lista": lista})


HORARIOS_EVENTOS = ("07:30", "11:00", "14:30", "18:00")
ARQ_EVENTOS = SITE / "dados" / "eventos_recentes.json"


def _ultima_atualizacao_eventos():
    try:
        d = json.loads(ARQ_EVENTOS.read_text(encoding="utf-8"))
        if not d.get("enet"):  # a consulta ao ENET falhou: conta como não atualizado, para tentar de novo
            return datetime.min
        return datetime.fromisoformat(d["atualizado_em"]).astimezone().replace(tzinfo=None)  # hora local
    except Exception:  # noqa: BLE001
        return datetime.min


ARQ_FUNDOS_ULTIMA = RAIZ / "data" / "pipeline" / "fundosnet_ultima_local.txt"


def _ultima_atualizacao_fundos():
    try:
        return datetime.fromisoformat(ARQ_FUNDOS_ULTIMA.read_text(encoding="utf-8").strip())
    except Exception:  # noqa: BLE001
        return datetime.min


def _ultimo_horario(agora):
    """Último horário de atualização já passado (hoje ou ontem)."""
    horarios = [datetime.combine(agora.date() - timedelta(days=d), datetime.strptime(h, "%H:%M").time())
                for d in (0, 1) for h in HORARIOS_EVENTOS]
    return max(h for h in horarios if h <= agora)


def agendar_eventos():
    """Fio em segundo plano: roda a atualização dos documentos das empresas e dos fundos monitorados quando um horário passa sem ela."""
    import time

    def laco():
        while True:
            if _ultima_atualizacao_eventos() < _ultimo_horario(datetime.now()):
                print("Atualizando documentos das empresas (ENET da CVM)...", flush=True)
                r = subprocess.run([str(PYTHON), "-m", "pipeline.eventos", "--intradia"], cwd=RAIZ, capture_output=True,
                                   text=True, encoding="utf-8", errors="replace", env={**__import__("os").environ, "PYTHONUTF8": "1"})
                print((r.stdout or r.stderr).strip().splitlines()[-1:] or "sem saída", flush=True)
                if r.returncode:
                    time.sleep(1800)  # ENET fora do ar: tenta de novo em meia hora
            # fundos monitorados: documentos do Fundos.NET, da B3 (FI-Infras) e da CVM, nos mesmos horários
            if _ultima_atualizacao_fundos() < _ultimo_horario(datetime.now()):
                print("Atualizando documentos dos fundos monitorados (Fundos.NET, B3, CVM)...", flush=True)
                r = subprocess.run([str(PYTHON), "-m", "pipeline.fundosnet"], cwd=RAIZ, capture_output=True,
                                   text=True, encoding="utf-8", errors="replace", env={**__import__("os").environ, "PYTHONUTF8": "1"})
                print((r.stdout or r.stderr).strip().splitlines()[-1:] or "sem saída", flush=True)
                if r.returncode == 0:
                    ARQ_FUNDOS_ULTIMA.parent.mkdir(parents=True, exist_ok=True)
                    ARQ_FUNDOS_ULTIMA.write_text(datetime.now().isoformat(timespec="minutes"), encoding="utf-8")
                else:
                    time.sleep(1800)  # fonte fora do ar: tenta de novo em meia hora
            time.sleep(60)

    threading.Thread(target=laco, daemon=True).start()


def main():
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    if ARQ_LISTA.exists():
        gravar_lista(ler_lista())   # mantém a cópia do site igual ao arquivo
    if ARQ_EMPRESAS.exists():
        gravar_empresas(ler_empresas())
    agendar_eventos()
    s = http.server.ThreadingHTTPServer(("127.0.0.1", porta), Servidor)
    print(f"Site em http://localhost:{porta} (lista de monitoramento: {ARQ_LISTA})", flush=True)
    s.serve_forever()


if __name__ == "__main__":
    main()
