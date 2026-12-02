"""Cache em disco das respostas da API Addepar.

O bucket da firma e de 500 requisicoes por 15 minutos e 2.000 por 24 horas, e
vale para todas as credenciais ao mesmo tempo. Mesmo com o limite elevado, a
rotina diaria dos tres servicos chega perto do teto, entao continua valendo
parar de pedir duas vezes a mesma coisa - o cache e o que sobra de margem.

O cache fica no nivel do HTTP, dentro de `addepar.request`, e nao no nivel de
cada servico: toda chamada passa por ali, inclusive as paginas seguintes de uma
listagem paginada (`links.next`) e a view em CSV pedida com `raw=True`. Uma
resposta servida do disco e reconstruida como `requests.Response`, entao quem
chama nao percebe a diferenca.

So GET e as duas rotas de consulta que usam POST por exigencia da API
(`/v1/portfolio/query` e `/v1/transactions/query`) entram no cache. Nada mais
e cacheado: um POST de preco ou um PATCH de benchmark escreve no Addepar e
precisa ir para a rede sempre.

Escrita invalida leitura. Um POST em `/v1/entities/<id>/prices` derruba as
entradas daquela entidade e todas as consultas de portfolio/transacoes, porque
`price_per_share` muda junto. Um PATCH em `/v1/imported_benchmark_data/<id>`
derruba as entradas daquele benchmark.

Variaveis de ambiente:

- ``ADDEPAR_CACHE_ENABLED``: ``0`` desliga o cache (padrao ligado);
- ``ADDEPAR_CACHE_DIR``: diretorio do cache
  (padrao ``~/.config/operacional/addepar_cache``);
- ``ADDEPAR_CACHE_TTL_SECONDS``: validade padrao, em segundos (6 h);
- ``ADDEPAR_CACHE_TTL_PRECOS``: validade de ``/v1/entities/:id/prices`` (15 min,
  a mesma janela do rate limit: protege o re-run sem segurar historico velho);
- ``ADDEPAR_CACHE_TTL_VIEW``: validade dos resultados de portfolio view (1 h: a
  view e o cadastro, e uma correcao feita no Addepar precisa aparecer no re-run);
- ``ADDEPAR_CACHE_TTL_QUERY``: validade das queries de portfolio/transacoes (6 h);
- ``ADDEPAR_CACHE_TTL_BENCHMARKS``: validade de ``/v1/benchmarks`` (24 h).
"""

from __future__ import annotations

import atexit
import hashlib
import json
import os
import re
import time
from pathlib import Path
from typing import Any, Iterable

import requests
from requests.structures import CaseInsensitiveDict

PROJECT_ROOT = Path(__file__).resolve().parents[1]

TTL_PADRAO = 6 * 3600
TTL_PRECOS = 900
TTL_VIEW = 3600
TTL_QUERY = 6 * 3600
TTL_BENCHMARKS = 24 * 3600

# Rotas de consulta que a API so aceita por POST. Sao leituras: o payload
# descreve o recorte e a resposta nao muda nada do outro lado.
CONSULTAS_POST = ("/v1/portfolio/query", "/v1/transactions/query")

# Cabecalhos que nao podem voltar do disco. Content-Encoding e Content-Length
# descrevem o corpo como veio na rede; o que guardamos ja esta decodificado.
CABECALHOS_DESCARTADOS = {"content-encoding", "content-length", "transfer-encoding"}

_ENTIDADE = re.compile(r"/v1/entities/(\d+)/prices")
# O cadastro da entidade (ISIN, atributos 4UM...), sem sub-rota.
_REGISTRO_ENTIDADE = re.compile(r"/v1/entities/(\d+)/?$")
# A listagem e o PATCH em lote: a URL nao diz quais entidades mudaram.
_LISTA_ENTIDADES = re.compile(r"/v1/entities/?$")
_BENCHMARK_IMPORTADO = re.compile(r"/v1/imported_benchmark_data/([^/?]+)")

# Cada servico monta o seu proprio cliente, e main.py roda os tres no mesmo
# processo. O resumo e somado entre as instancias e sai uma vez so, no fim.
_INSTANCIAS: list["CacheAddepar"] = []
_RESUMO_REGISTRADO = False


def resumo_do_processo() -> str:
    acertos = sum(c.acertos for c in _INSTANCIAS)
    faltas = sum(c.faltas for c in _INSTANCIAS)
    invalidadas = sum(c.invalidadas for c in _INSTANCIAS)
    total = acertos + faltas
    if not total:
        return "Cache Addepar: nenhuma requisicao cacheavel nesta execucao."
    return (
        f"Cache Addepar: {acertos} respostas do disco, {faltas} da rede "
        f"({100.0 * acertos / total:.0f}% de requisicoes economizadas, "
        f"{invalidadas} invalidadas por escrita)."
    )


def _flag_env(nome: str, padrao: bool) -> bool:
    bruto = os.environ.get(nome, "").strip().lower()
    if not bruto:
        return padrao
    return bruto in ("1", "true", "yes", "sim")


def _int_env(nome: str, padrao: int) -> int:
    bruto = os.environ.get(nome, "").strip()
    if not bruto:
        return padrao
    try:
        return int(float(bruto))
    except ValueError:
        return padrao


def _caminho_padrao() -> Path:
    """Fora do repositorio, pelo mesmo motivo do `key.env`.

    O repositorio mora dentro do OneDrive; um cache de alguns MB ali vira
    sincronizacao continua e I/O lento a cada leitura. `~/.config/operacional`
    fica fora da pasta sincronizada e ja e onde os segredos moram.
    """
    definido = os.environ.get("ADDEPAR_CACHE_DIR", "").strip()
    if definido:
        return Path(definido)
    return Path(os.path.expanduser("~")) / ".config" / "operacional" / "addepar_cache"


def _canonico(valor: Any) -> str:
    """Texto estavel para params e payload, independente da ordem das chaves."""
    if valor is None:
        return ""
    try:
        return json.dumps(valor, sort_keys=True, ensure_ascii=False, default=str)
    except TypeError:
        return repr(valor)


def _caminho_sem_query(url: str) -> str:
    return url.split("?", 1)[0]


class CacheAddepar:
    """Cache de respostas por (metodo, url, params, payload, Accept)."""

    def __init__(
        self,
        *,
        diretorio: Path | str | None = None,
        habilitado: bool | None = None,
        ttl_padrao: int | None = None,
    ) -> None:
        self.habilitado = (
            habilitado if habilitado is not None else _flag_env("ADDEPAR_CACHE_ENABLED", True)
        )
        self.diretorio = Path(diretorio) if diretorio is not None else _caminho_padrao()
        self.ttl_padrao = (
            ttl_padrao if ttl_padrao is not None else _int_env("ADDEPAR_CACHE_TTL_SECONDS", TTL_PADRAO)
        )
        self.ttl_precos = _int_env("ADDEPAR_CACHE_TTL_PRECOS", TTL_PRECOS)
        self.ttl_view = _int_env("ADDEPAR_CACHE_TTL_VIEW", TTL_VIEW)
        self.ttl_query = _int_env("ADDEPAR_CACHE_TTL_QUERY", TTL_QUERY)
        self.ttl_benchmarks = _int_env("ADDEPAR_CACHE_TTL_BENCHMARKS", TTL_BENCHMARKS)
        self.acertos = 0
        self.faltas = 0
        self.invalidadas = 0
        self._resumo_registrado = False
        # escopo -> chaves. Montado uma vez por processo: a carga de cotas faz
        # uma centena de POSTs seguidos e varrer o diretorio a cada um deles
        # custaria mais do que a requisicao economizada.
        self._indice: dict[str, set[str]] | None = None

    # ------------------------------------------------------------- classificacao
    def ttl_da_rota(self, metodo: str, url: str) -> int | None:
        """Validade em segundos, ou None quando a rota nao pode ser cacheada."""
        caminho = _caminho_sem_query(url)
        metodo = metodo.upper()

        if metodo == "POST":
            if any(caminho.endswith(rota) or rota in caminho for rota in CONSULTAS_POST):
                return self.ttl_query
            return None
        if metodo != "GET":
            return None

        if _ENTIDADE.search(caminho):
            return self.ttl_precos
        if "/v1/portfolio/views/" in caminho:
            return self.ttl_view
        if "/v1/imported_benchmark_data/" in caminho:
            return self.ttl_precos
        if caminho.rstrip("/").endswith("/v1/benchmarks"):
            return self.ttl_benchmarks
        return self.ttl_padrao

    @staticmethod
    def escopos_da_url(metodo: str, url: str) -> list[str]:
        """Rotulos usados para derrubar leituras quando uma escrita passa.

        Uma consulta de portfolio ou de transacoes le `price_per_share`; gravar
        preco muda o que ela responde, entao as duas ficam no escopo `consulta`
        e caem juntas.
        """
        caminho = _caminho_sem_query(url)
        escopos: list[str] = []
        entidade = _ENTIDADE.search(caminho)
        if entidade:
            escopos.append(f"entidade:{entidade.group(1)}")
        benchmark = _BENCHMARK_IMPORTADO.search(caminho)
        if benchmark:
            escopos.append(f"benchmark:{benchmark.group(1)}")
        if any(rota in caminho for rota in CONSULTAS_POST):
            escopos.append("consulta")
        registro = _REGISTRO_ENTIDADE.search(caminho)
        if registro:
            escopos.append(f"registro:{registro.group(1)}")
        if _LISTA_ENTIDADES.search(caminho):
            escopos.append("entidades")
        if "/v1/portfolio/views/" in caminho:
            escopos.append("view")
        return escopos

    def chave(
        self,
        metodo: str,
        url: str,
        *,
        params: Any = None,
        payload: Any = None,
        headers: dict[str, str] | None = None,
    ) -> str:
        accept = ""
        if headers:
            accept = next(
                (v for k, v in headers.items() if k.lower() == "accept"),
                "",
            )
        bruto = "\n".join(
            (
                metodo.upper(),
                url,
                _canonico(params),
                _canonico(payload),
                accept,
            )
        )
        return hashlib.sha256(bruto.encode("utf-8")).hexdigest()

    # -------------------------------------------------------------------- disco
    def _meta(self, chave: str) -> Path:
        return self.diretorio / f"{chave}.json"

    def _corpo(self, chave: str) -> Path:
        return self.diretorio / f"{chave}.body"

    def _escrever_atomico(self, destino: Path, conteudo: bytes) -> None:
        destino.parent.mkdir(parents=True, exist_ok=True)
        temporario = destino.with_suffix(destino.suffix + f".tmp{os.getpid()}")
        temporario.write_bytes(conteudo)
        os.replace(temporario, destino)

    def _remover(self, chave: str) -> None:
        for caminho in (self._meta(chave), self._corpo(chave)):
            try:
                caminho.unlink()
            except OSError:
                pass
        if self._indice is not None:
            for chaves in self._indice.values():
                chaves.discard(chave)

    def _carregar_indice(self) -> dict[str, set[str]]:
        if self._indice is not None:
            return self._indice
        indice: dict[str, set[str]] = {}
        if self.diretorio.exists():
            for meta_path in self.diretorio.glob("*.json"):
                try:
                    meta = json.loads(meta_path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                for escopo in meta.get("escopos") or []:
                    indice.setdefault(escopo, set()).add(meta_path.stem)
        self._indice = indice
        return indice

    def _indexar(self, chave: str, escopos: Iterable[str]) -> None:
        if self._indice is None:
            return
        for escopo in escopos:
            self._indice.setdefault(escopo, set()).add(chave)

    # -------------------------------------------------------------------- leitura
    def resposta_cacheada(
        self,
        metodo: str,
        url: str,
        *,
        params: Any = None,
        payload: Any = None,
        headers: dict[str, str] | None = None,
    ) -> requests.Response | None:
        if not self.habilitado:
            return None
        ttl = self.ttl_da_rota(metodo, url)
        if ttl is None or ttl <= 0:
            return None

        chave = self.chave(metodo, url, params=params, payload=payload, headers=headers)
        meta_path = self._meta(chave)
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            corpo = self._corpo(chave).read_bytes()
        except (OSError, ValueError):
            return None

        # vale o TTL da rota agora, e nao o que estava valendo quando a entrada
        # foi gravada: baixar ADDEPAR_CACHE_TTL_* tem de fazer efeito na hora
        idade = time.time() - float(meta.get("criado_em") or 0)
        if idade > ttl:
            self._remover(chave)
            return None

        self.acertos += 1
        self._registrar_resumo()
        return self._reconstruir(meta, corpo)

    @staticmethod
    def _reconstruir(meta: dict[str, Any], corpo: bytes) -> requests.Response:
        resposta = requests.Response()
        resposta.status_code = int(meta.get("status") or 200)
        resposta.url = str(meta.get("url") or "")
        resposta.reason = str(meta.get("reason") or "OK")
        resposta.encoding = meta.get("encoding") or None
        resposta.headers = CaseInsensitiveDict(meta.get("headers") or {})
        resposta.headers["X-Addepar-Cache"] = "HIT"
        resposta._content = corpo
        resposta._content_consumed = True
        return resposta

    # -------------------------------------------------------------------- escrita
    def armazenar(
        self,
        metodo: str,
        url: str,
        resposta: requests.Response,
        *,
        params: Any = None,
        payload: Any = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        if not self.habilitado:
            return
        ttl = self.ttl_da_rota(metodo, url)
        if ttl is None or ttl <= 0:
            return
        if resposta.status_code >= 300:
            return

        self.faltas += 1
        chave = self.chave(metodo, url, params=params, payload=payload, headers=headers)
        cabecalhos = {
            nome: valor
            for nome, valor in resposta.headers.items()
            if nome.lower() not in CABECALHOS_DESCARTADOS
        }
        meta = {
            "metodo": metodo.upper(),
            "url": url,
            "status": resposta.status_code,
            "reason": resposta.reason or "OK",
            "encoding": resposta.encoding,
            "headers": cabecalhos,
            "escopos": self.escopos_da_url(metodo, url),
            "criado_em": time.time(),
            "ttl": ttl,
            "tamanho": len(resposta.content or b""),
        }
        try:
            self._escrever_atomico(self._corpo(chave), resposta.content or b"")
            self._escrever_atomico(
                self._meta(chave),
                json.dumps(meta, ensure_ascii=False).encode("utf-8"),
            )
            self._indexar(chave, meta["escopos"])
        except OSError:
            # cache indisponivel nao pode derrubar a rotina
            self._remover(chave)
        self._registrar_resumo()

    # --------------------------------------------------------------- invalidacao
    def invalidar_escrita(self, metodo: str, url: str) -> int:
        """Derruba o que a escrita acabou de tornar obsoleto."""
        if not self.habilitado:
            return 0
        if metodo.upper() in ("GET", "HEAD", "OPTIONS"):
            return 0
        caminho = _caminho_sem_query(url)
        if any(rota in caminho for rota in CONSULTAS_POST):
            return 0

        alvos: set[str] = set()
        entidade = _ENTIDADE.search(caminho)
        if entidade:
            alvos.add(f"entidade:{entidade.group(1)}")
            alvos.add("consulta")
        benchmark = _BENCHMARK_IMPORTADO.search(caminho)
        if benchmark:
            alvos.add(f"benchmark:{benchmark.group(1)}")
        # PATCH no cadastro muda o GET da propria entidade e o que as views e
        # consultas mostram dela (ISIN, atributos 4UM); sem isso a releitura
        # logo depois do PATCH devolvia o valor antigo do disco
        registro = _REGISTRO_ENTIDADE.search(caminho)
        if registro:
            alvos.update({f"registro:{registro.group(1)}", "consulta", "view", "entidades"})
        # PATCH em lote (classificacao): sem os ids na URL, cai toda listagem
        if _LISTA_ENTIDADES.search(caminho):
            alvos.update({"entidades", "consulta", "view"})
        if not alvos:
            return 0
        removidas = self.invalidar_escopos(alvos)
        self.invalidadas += removidas
        return removidas

    def invalidar_escopos(self, escopos: Iterable[str]) -> int:
        alvos = set(escopos)
        if not alvos:
            return 0
        indice = self._carregar_indice()
        chaves: set[str] = set()
        for escopo in alvos:
            chaves.update(indice.get(escopo, ()))
        for chave in chaves:
            self._remover(chave)
        return len(chaves)

    def limpar(self) -> int:
        """Apaga o cache inteiro. Devolve quantas entradas sairam."""
        if not self.diretorio.exists():
            return 0
        removidas = 0
        for meta_path in list(self.diretorio.glob("*.json")):
            self._remover(meta_path.stem)
            removidas += 1
        self._indice = None
        return removidas

    def expirar(self) -> int:
        """Apaga so o que ja passou do TTL gravado."""
        if not self.diretorio.exists():
            return 0
        agora = time.time()
        removidas = 0
        for meta_path in list(self.diretorio.glob("*.json")):
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                self._remover(meta_path.stem)
                removidas += 1
                continue
            if agora - float(meta.get("criado_em") or 0) > float(meta.get("ttl") or 0):
                self._remover(meta_path.stem)
                removidas += 1
        return removidas

    # ------------------------------------------------------------------- resumo
    def resumo(self) -> str:
        """Resumo somado de todas as instancias deste processo."""
        return resumo_do_processo()

    def _registrar_resumo(self) -> None:
        global _RESUMO_REGISTRADO
        if self._resumo_registrado:
            return
        self._resumo_registrado = True
        _INSTANCIAS.append(self)
        if not _RESUMO_REGISTRADO:
            _RESUMO_REGISTRADO = True
            atexit.register(lambda: print(resumo_do_processo(), flush=True))


__all__ = [
    "CacheAddepar",
    "TTL_PADRAO",
    "TTL_PRECOS",
    "TTL_QUERY",
    "TTL_VIEW",
    "resumo_do_processo",
]
