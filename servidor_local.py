"""
Servidor do Painel de Gestão para ver no próprio computador (aberto pelo Iniciar_App.bat).

Serve a pasta site/ em http://localhost:8765/ do mesmo jeito que o site publicado: troca o __VERSAO__ do
index.html por um número que muda sempre que um arquivo de site/assets muda (o navegador baixa o app.js e o
estilo.css novos em vez de reaproveitar os antigos) e pede para o navegador conferir cada arquivo
(Cache-Control: no-cache). Sem isso, o Chrome reaproveitava um app.js antigo e a página parava em "Carregando…".

Uso: py servidor_local.py [porta]
"""

import http.server
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent / "site"
PORTA = 8765


class Pagina(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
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
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else PORTA
    http.server.ThreadingHTTPServer(("", porta), Pagina).serve_forever()
