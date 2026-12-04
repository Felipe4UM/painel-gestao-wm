"""
Confere se o computador está pronto para abrir o Painel de Gestão (rodado pelo Iniciar_App.bat antes do painel).

Itens: internet, banco da 4UM (VPN, login do key.env) e DB_Wealth (Modelos WM, login do Windows), pela conexão do
próprio painel (src/db.py; não precisa do plugin 4um-wealth). Mostra cada item com OK ou FALHOU e o que fazer.
Só informa: sai com 1 se algo falhou, mas o .bat abre o painel mesmo assim.

Uso: py verificar_conexao.py
"""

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


def banco_4um():
    from src.db import consultar
    consultar("SELECT 1 AS ok", "4UM_ANBIMA")


def db_wealth():
    from src.db import consultar
    consultar("SELECT 1 AS ok", "DB_Wealth")


ITENS = [
    ("Internet (fontes públicas)", internet, "Confira a internet do computador."),
    ("Banco da 4UM", banco_4um, "Conecte a VPN (GlobalProtect); se já estiver, confira DB_USER e DB_PASSWORD no key.env."),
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
    import pipeline  # noqa: F401 - carrega o key.env (DB_SERVER, DB_USER, DB_PASSWORD)
    sys.exit(main())
