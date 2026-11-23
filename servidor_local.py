"""
Servidor do Painel de Gestão para ver no próprio computador (aberto pelo Iniciar_App.bat).

Serve a pasta site/ em http://localhost:8765/ do mesmo jeito que o site publicado: troca o __VERSAO__ do
index.html por um número que muda sempre que um arquivo de site/assets muda (o navegador baixa o app.js e o
estilo.css novos em vez de reaproveitar os antigos) e pede para o navegador conferir cada arquivo
(Cache-Control: no-cache). Sem isso, o Chrome reaproveitava um app.js antigo e a página parava em "Carregando…".

Ao abrir, atualiza todos os dados em segundo plano (py -m pipeline.rodar, o mesmo da atualização diária) e depois
refaz as notícias a cada INTERVALO_NOTICIAS. O andamento fica em /atualizacao.json: a página mostra o aviso
"Atualizando dados…" e recarrega as telas quando cada etapa termina. --sem-atualizar só abre o site.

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

RAIZ = Path(__file__).resolve().parent
SITE = RAIZ / "site"
PORTA = 8765
INTERVALO_NOTICIAS = 10 * 60  # segundos
LOG = RAIZ / "data" / "atualizacao_local.log"
ETAPAS_NOTICIAS = "from pipeline import noticias, offshore; noticias.gerar(); offshore.gerar_noticias_agenda()"

# andamento lido pela página; "versao" sobe a cada etapa concluída (a página relê os dados) e "noticias" a cada vez que elas são refeitas
ESTADO = {"rodando": False, "etapa": "", "concluidas": [], "versao": 0, "noticias": 0, "inicio": None, "fim": None}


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


class Pagina(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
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
    servidor.serve_forever()
