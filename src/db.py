"""
Conexão do painel com o SQL Server da 4UM (rede interna, VPN), sem depender do plugin 4um-wealth.

- Bancos 4UM_* (ANBIMA, MERCADO, DDM, B3): login SQL do key.env (DB_USER/DB_PASSWORD).
- DB_Wealth: login do Windows de quem roda (o usuário do key.env não tem acesso a esse banco).

Caminho principal: pymssql (pip install, já traz o cliente do SQL Server e dispensa driver ODBC e administrador).
Reserva: pyodbc com o driver ODBC que existir no computador (18, 17 ou o "SQL Server" que já vem no Windows).

Servidor: DB_SERVER do key.env (padrão tprb22018). As variáveis são carregadas por pipeline/__init__.py.
"""

import os
import socket
import warnings

import pandas as pd

BANCOS_LOGIN_SQL = ("4UM_ANBIMA", "4UM_MERCADO", "4UM_DDM", "4UM_B3")
DRIVERS_ODBC = ("ODBC Driver 18 for SQL Server", "ODBC Driver 17 for SQL Server", "SQL Server")


class VPNDesligada(ConnectionError):
    """O servidor do banco não responde na rede: quase sempre é a VPN desligada."""


def servidor():
    return os.environ.get("DB_SERVER", "").strip() or "tprb22018"


def checar_rede(timeout=5):
    """Sem VPN o login do banco demora ~30 s para desistir; a conexão TCP falha em segundos."""
    host, _, porta = servidor().removeprefix("tcp:").partition(",")
    try:
        socket.create_connection((host, int(porta) if porta.strip().isdigit() else 1433), timeout=timeout).close()
    except OSError:
        raise VPNDesligada(f"servidor {host} não responde na rede: conecte a VPN (GlobalProtect)") from None


def _credenciais(database):
    """(usuário, senha) do key.env para os bancos 4UM_*; (None, None) = login do Windows."""
    if database.upper() in BANCOS_LOGIN_SQL:
        usuario, senha = os.environ.get("DB_USER", "").strip(), os.environ.get("DB_PASSWORD", "").strip()
        if usuario and senha:
            return usuario, senha
    return None, None


def _pymssql(database, usuario, senha, timeout):
    import pymssql
    host, _, porta = servidor().removeprefix("tcp:").partition(",")
    args = dict(server=host, port=porta.strip() or "1433", database=database, login_timeout=timeout, charset="UTF-8")
    if usuario:
        args.update(user=usuario, password=senha)
    return pymssql.connect(**args)  # sem usuário: login integrado do Windows


def _pyodbc(database, usuario, senha, timeout):
    import pyodbc
    driver = next((d for d in DRIVERS_ODBC if d in pyodbc.drivers()), None)
    if driver is None:
        raise RuntimeError("nenhum driver ODBC do SQL Server instalado")
    auth = f"UID={usuario};PWD={senha};" if usuario else "Trusted_Connection=yes;"
    extra = "TrustServerCertificate=yes;" if driver != "SQL Server" else ""
    return pyodbc.connect(f"DRIVER={{{driver}}};SERVER={servidor()};DATABASE={database};{auth}{extra}", timeout=timeout)


def conectar(database, timeout=30):
    """Conexão DB-API aberta com o banco (use com `with` ou feche depois)."""
    checar_rede()
    usuario, senha = _credenciais(database)
    erros = []
    for tentativa in (_pymssql, _pyodbc):
        try:
            return tentativa(database, usuario, senha, timeout)
        except ImportError as e:
            erros.append(f"{tentativa.__name__[1:]}: não instalado ({e.name})")
        except Exception as e:  # noqa: BLE001 - tenta o próximo caminho
            erros.append(f"{tentativa.__name__[1:]}: {e}"[:300])
    raise ConnectionError(f"não conectou em {database}: " + " | ".join(erros))


def consultar(sql, database):
    """Resultado da consulta como DataFrame."""
    cn = conectar(database)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # pandas avisa que prefere SQLAlchemy
            return pd.read_sql(sql, cn)
    finally:
        cn.close()


class DB:
    """Mesma interface usada pelos pipelines: DB("4UM_ANBIMA").executar_query(sql, database=...)."""

    def __init__(self, default_database="4UM_ANBIMA"):
        self.default_database = default_database

    def executar_query(self, query, database=None):
        return consultar(query, database or self.default_database)
