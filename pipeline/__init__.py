"""
Pipeline da plataforma Painel de Gestão WM: baixa CVM, B3, Banco Central e Tesouro e
gera os arquivos estáticos que o site (pasta site/) lê.

Saídas:
- data/pipeline/   intermediários (Parquet), não versionados
- site/dados/      JSON consumidos pelo site
- site/downloads/  Excel padrão pronto de cada empresa
"""

from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DIR_INTERMEDIARIO = RAIZ / "data" / "pipeline"
DIR_DADOS_SITE = RAIZ / "site" / "dados"
DIR_DOWNLOADS_SITE = RAIZ / "site" / "downloads"

for _d in (DIR_INTERMEDIARIO, DIR_DADOS_SITE, DIR_DOWNLOADS_SITE):
    _d.mkdir(parents=True, exist_ok=True)


def _carregar_chaves(arq=RAIZ / "key.env"):
    """Chaves do app local (key.env na raiz, fora do Git): NOME=valor por linha. Variável já definida no ambiente
    (Secrets do GitHub Actions) vale sobre o arquivo; chave vazia é ignorada."""
    import os
    try:
        linhas = arq.read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return
    for linha in linhas:
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        nome, valor = (x.strip() for x in linha.split("=", 1))
        valor = valor.strip("\"'")
        if nome and valor and not os.environ.get(nome):
            os.environ[nome] = valor


_carregar_chaves()

# Na rede da empresa o proxy troca os certificados HTTPS: com o truststore o Python confia nos certificados do Windows
# (sem ele, quase todos os jornais e várias APIs falhavam com SSLCertVerificationError no app local)
try:
    import truststore as _truststore
    _truststore.inject_into_ssl()
except ImportError:
    pass

# Cliente de internet único (ritmo por servidor, espera em recusas, conexão reaproveitada): pipeline/rede.py
from pipeline import rede as _rede  # noqa: E402

_rede.instalar()


# ---------------- Chaves de acesso nunca vão para arquivos publicados ----------------
# Algumas APIs repetem a chave na mensagem de erro (o BLS: "The key:XXXX provided by the User is invalid";
# o requests: o endereço com ?api_key=XXXX). Todo texto de erro que vai para site/ ou para o alerta passa por aqui.
NOMES_SEGREDOS = ("FRED_API_KEY", "BLS_API_KEY", "SEC_USER_AGENT", "CENSUS_API_KEY", "TRADING_ECONOMICS_KEY", "PORTAL_TRANSPARENCIA_KEY")


def sem_segredos(texto):
    import os
    import re
    if not isinstance(texto, str):
        return texto
    for nome in NOMES_SEGREDOS:
        valor = os.environ.get(nome, "")
        if len(valor) >= 6:
            texto = texto.replace(valor, "[chave oculta]")
    texto = re.sub(r"(?i)(api_key=)[^&\s'\"]+", r"\1[chave oculta]", texto)
    texto = re.sub(r"(?i)(registrationkey['\"]?\s*[:=]\s*['\"]?)[^'\"\s,}]+", r"\1[chave oculta]", texto)
    texto = re.sub(r"(?i)(the key\s*:?\s*)[0-9a-f]{16,}", r"\1[chave oculta]", texto)
    return texto
