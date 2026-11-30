"""
Confere se o computador está pronto para abrir o Painel de Gestão (rodado pelo Iniciar_App.bat antes do painel).

Itens: internet, plugin 4um-wealth, banco da 4UM (VPN) e DB_Wealth (Modelos WM). Mostra cada item com OK ou FALHOU
e o que fazer. Sai com código 0 só se tudo estiver conectado; senão, 1 (o .bat não abre o painel e testa de novo).

Uso: py verificar_conexao.py
"""

import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def internet():
    import requests
    try:
        import truststore  # rede da 4UM inspeciona os certificados HTTPS
        truststore.inject_into_ssl()
    except ImportError:
        pass
    r = requests.get("https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados/ultimos/1?formato=json", timeout=10)
    r.raise_for_status()


def plugin():
    from pipeline import comite_4um
    if not (comite_4um.PLUGIN / "src" / "db.py").exists():
        raise RuntimeError("plugin 4um-wealth não encontrado: no Claude, rode /4um-wealth:configurar")


def banco_4um():
    import contextlib
    import io
    from pipeline import comite_4um
    db = comite_4um._banco()
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):  # o plugin imprime o erro
        db.executar_query("SELECT 1 AS ok", database="4UM_ANBIMA")


def db_wealth():
    import socket
    import pyodbc
    servidor = os.environ.get("DB_SERVER", "tprb22018")
    try:  # sem VPN o ODBC demora ~30 s para desistir; o socket falha em segundos
        socket.create_connection((servidor, 1433), timeout=5).close()
    except OSError:
        raise ConnectionError(f"servidor {servidor} não responde na rede") from None
    with pyodbc.connect(f"DRIVER={{ODBC Driver 17 for SQL Server}};SERVER={servidor};DATABASE=DB_Wealth;"
                        "Trusted_Connection=yes;", timeout=10) as cn:
        cn.cursor().execute("SELECT 1").fetchone()


ITENS = [
    ("Internet (fontes públicas)", internet, "Confira a internet do computador."),
    ("Plugin 4um-wealth", plugin, "No Claude, rode /4um-wealth:configurar."),
    ("Banco da 4UM", banco_4um, "Conecte a VPN (GlobalProtect)."),
    ("DB_Wealth (Modelos WM)", db_wealth, "Conecte a VPN (GlobalProtect); se já estiver, peça acesso ao DB_Wealth."),
]


def main():
    falhas = 0
    for nome, teste, dica in ITENS:
        try:
            teste()
            print(f"  [OK]      {nome}")
        except Exception as e:  # noqa: BLE001 - qualquer erro é "não conectado"
            falhas += 1
            msg = str(e).strip().splitlines()[0][:150] if str(e).strip() else type(e).__name__
            print(f"  [FALHOU]  {nome}\n            -> {dica}\n            ({msg})")
    return 0 if falhas == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
