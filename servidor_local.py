"""
Servidor do Painel de Gestão para ver no próprio computador (aberto pelo Iniciar_App.bat).

Serve a pasta site/ em http://localhost:8765/ do mesmo jeito que o site publicado: troca o __VERSAO__ do
index.html por um número que muda sempre que um arquivo de site/assets muda (o navegador baixa o app.js e o
estilo.css novos em vez de reaproveitar os antigos) e pede para o navegador conferir cada arquivo
(Cache-Control: no-cache). Sem isso, o Chrome reaproveitava um app.js antigo e a página parava em "Carregando…".

Ao abrir, atualiza todos os dados em segundo plano (py -m pipeline.rodar, o mesmo da atualização diária) e depois
refaz as notícias a cada INTERVALO_NOTICIAS. O andamento fica em /atualizacao.json: a página mostra o aviso
"Atualizando dados…" e recarrega as telas quando cada etapa termina. --sem-atualizar só abre o site.

Modelos WM: a cada INTERVALO_MODELOS confere se as tabelas dos perfis no DB_Wealth mudaram (consulta leve) e, se sim,
refaz site/dados/modelos.json; o contador "modelos" de /atualizacao.json sobe e a aba aberta é redesenhada sozinha.

Uso: py servidor_local.py [porta] [--sem-atualizar]
"""

import http.server
import json
import os
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse, parse_qs

RAIZ = Path(__file__).resolve().parent
SITE = RAIZ / "site"
PORTA = 8765
INTERVALO_NOTICIAS = 10 * 60  # segundos
INTERVALO_MODELOS = 60  # segundos
LOG = RAIZ / "data" / "atualizacao_local.log"
ETAPAS_NOTICIAS = "from pipeline import noticias, offshore; noticias.gerar(); offshore.gerar_noticias_agenda()"

# andamento lido pela página; "versao" sobe a cada etapa concluída (a página relê os dados) e "noticias" a cada vez que elas são refeitas
ESTADO = {"rodando": False, "etapa": "", "concluidas": [], "versao": 0, "noticias": 0, "inicio": None, "fim": None,
          "modelos": 0}


def _rodar(args, titulo):
    """Roda um comando do pipeline, acompanha as etapas ("=== nome ===") e guarda a saída no LOG."""
    ESTADO.update(rodando=True, etapa=titulo, concluidas=[], inicio=datetime.now().isoformat(timespec="seconds"), fim=None)
    LOG.parent.mkdir(exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as log:
        log.write(f"\n##### {ESTADO['inicio']} {titulo}\n")
        proc = subprocess.Popen([sys.executable, "-u", *args], cwd=RAIZ, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, encoding="utf-8", errors="replace", env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        for linha in proc.stdout:
            log.write(linha)
            log.flush()
            if linha.startswith("=== ") and linha.rstrip().endswith(" ==="):
                if ESTADO["etapa"] != titulo:
                    ESTADO["concluidas"].append(ESTADO["etapa"])
                    ESTADO["versao"] += 1
                    ESTADO["noticias"] += ESTADO["etapa"] == "noticias"
                ESTADO["etapa"] = linha.strip()[4:-4]
        proc.wait()
    ESTADO.update(rodando=False, etapa="", fim=datetime.now().isoformat(timespec="seconds"))
    ESTADO["versao"] += 1
    ESTADO["noticias"] += titulo == "noticias"


def atualizar():
    print("Atualizando todos os dados em segundo plano (o painel já pode ser usado; detalhes em data/atualizacao_local.log)", flush=True)
    _rodar(["-c", ETAPAS_NOTICIAS], "noticias")  # notícias primeiro: são rápidas e a atualização completa demora
    _rodar(["-m", "pipeline.comite_4um"], "banco_4um")  # banco de dados da 4UM (VPN): Focus, SGS, FRED, BLS, ETTJ... vale sobre as fontes públicas
    _rodar(["-m", "pipeline.modelos_4um"], "modelos")  # Modelos WM (DB_Wealth, VPN): só no app local, não vai para o site publicado
    _rodar(["-m", "pipeline.rodar"], "início")
    print(f"Dados atualizados ({ESTADO['fim']}). Notícias de novo a cada {INTERVALO_NOTICIAS // 60} minutos.", flush=True)
    while True:
        time.sleep(INTERVALO_NOTICIAS)
        _rodar(["-c", ETAPAS_NOTICIAS], "noticias")


def vigiar_modelos():
    """Refaz a aba Modelos WM sempre que o modelo for alterado no banco (sem VPN, só tenta de novo mais tarde)."""
    while True:
        try:
            r = subprocess.run([sys.executable, "-u", "-m", "pipeline.modelos_4um", "--se-mudou"], cwd=RAIZ, capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=600,
                               env={**os.environ, "PYTHONIOENCODING": "utf-8"})
            if r.returncode == 0 and "✅" in r.stdout:
                ESTADO["modelos"] += 1
                with open(LOG, "a", encoding="utf-8") as log:
                    log.write(f"\n##### {datetime.now().isoformat(timespec='seconds')} modelos (mudança no banco)\n{r.stdout}")
                print(f"Modelos WM atualizados ({datetime.now():%H:%M}).", flush=True)
        except Exception:
            pass
        time.sleep(INTERVALO_MODELOS)


# Carteiras (Addepar) — só no app local, com as credenciais do key.env. Guarda a
# resposta por (cliente, data) para não repetir consulta a cada clique na tela.
_CACHE_CARTEIRAS = {}


class Pagina(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _responder_json(self, obj, status=200):
        corpo = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def _api_carteiras(self, rota, query):
        """Endpoints locais da aba Carteiras. Importa o pipeline só quando chamado."""
        try:
            from pipeline import carteiras
        except Exception as e:
            return self._responder_json({"erro": f"módulo de carteiras indisponível: {e}"}, 500)
        try:
            if rota == "/api/carteiras/clientes":
                return self._responder_json({"clientes": carteiras.listar_clientes()})
            if rota == "/api/carteiras/painel":
                codigo = (query.get("codigo") or [""])[0].strip()
                data = (query.get("data") or [""])[0].strip() or None
                if not codigo:
                    return self._responder_json({"erro": "informe o código do cliente"}, 400)
                chave = ("painel", codigo.upper(), data or "ultimo")
                if (query.get("forcar") or [""])[0]:
                    _CACHE_CARTEIRAS.pop(chave, None)
                if chave not in _CACHE_CARTEIRAS:
                    _CACHE_CARTEIRAS[chave] = carteiras.painel(codigo, data)
                return self._responder_json(_CACHE_CARTEIRAS[chave])
            if rota in ("/api/carteiras/carteira", "/api/carteiras/detalhe"):
                codigo = (query.get("codigo") or [""])[0].strip()
                data = (query.get("data") or [""])[0].strip() or None
                if not codigo:
                    return self._responder_json({"erro": "informe o código do cliente"}, 400)
                detalhe = rota.endswith("/detalhe")
                chave = ("det" if detalhe else "res", codigo.upper(), data or "ultimo")
                if chave not in _CACHE_CARTEIRAS:
                    _CACHE_CARTEIRAS[chave] = carteiras.detalhe(codigo, data) if detalhe else carteiras.montar(codigo, data)
                return self._responder_json(_CACHE_CARTEIRAS[chave])
        except Exception as e:
            return self._responder_json({"erro": str(e)}, 500)
        return self._responder_json({"erro": "rota desconhecida"}, 404)

    def _api_crm(self, rota, corpo=None):
        """CRM (pipeline/crm.py). Só atende este computador: o servidor escuta em toda a rede e as atividades citam clientes."""
        origem = self.headers.get("Origin")
        if (self.client_address[0] != "127.0.0.1" or urlparse(f"//{self.headers.get('Host', '')}").hostname not in ("localhost", "127.0.0.1")
                or (origem and urlparse(origem).netloc != self.headers.get("Host"))):
            return self._responder_json({"erro": "o CRM só abre no próprio computador"}, 403)
        from pipeline import crm
        try:
            if corpo is None:
                return self._responder_json(crm.listar()) if rota == "/api/crm" else self._responder_json({"erro": "rota desconhecida"}, 404)
            acao = {"/api/crm/atividade": crm.salvar, "/api/crm/excluir": crm.excluir, "/api/crm/cadastro": crm.editar_cadastro}.get(rota)
            if not acao:
                return self._responder_json({"erro": "rota desconhecida"}, 404)
            acao(corpo)
            return self._responder_json({"ok": True})
        except crm.Invalido as e:
            return self._responder_json({"erro": str(e)}, 400)
        except crm.Conflito as e:
            return self._responder_json({"erro": str(e)}, 409)
        except Exception as e:
            return self._responder_json({"erro": f"não foi possível ler ou gravar em data/crm: {e}"}, 500)

    def do_POST(self):
        rota = urlparse(self.path).path
        if not rota.startswith("/api/crm/"):
            return self._responder_json({"erro": "rota desconhecida"}, 404)
        try:
            tamanho = int(self.headers.get("Content-Length") or 0)
            corpo = json.loads(self.rfile.read(tamanho)) if 0 < tamanho <= 100_000 else None
        except ValueError:
            corpo = None
        if not isinstance(corpo, dict) or "application/json" not in self.headers.get("Content-Type", ""):
            return self._responder_json({"erro": "pedido inválido"}, 400)
        return self._api_crm(rota, corpo)

    def do_GET(self):
        rota = urlparse(self.path).path
        if rota == "/api/crm":
            return self._api_crm(rota)
        if rota.startswith("/api/carteiras/"):
            return self._api_carteiras(rota, parse_qs(urlparse(self.path).query))
        if self.path.split("?")[0] == "/atualizacao.json":
            corpo = json.dumps(ESTADO).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)
            return
        if self.path.split("?")[0] not in ("/", "/index.html"):
            return super().do_GET()
        versao = str(int(max(p.stat().st_mtime for p in (SITE / "assets").iterdir())))
        corpo = (SITE / "index.html").read_text(encoding="utf-8").replace("__VERSAO__", f"local{versao}").encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)


if __name__ == "__main__":
    numeros = [a for a in sys.argv[1:] if a.isdigit()]
    porta = int(numeros[0]) if numeros else PORTA
    servidor = http.server.ThreadingHTTPServer(("", porta), Pagina)  # abre a porta antes de atualizar (porta ocupada -> erro já)
    if "--sem-atualizar" not in sys.argv:
        threading.Thread(target=atualizar, daemon=True).start()
    threading.Thread(target=vigiar_modelos, daemon=True).start()
    servidor.serve_forever()
