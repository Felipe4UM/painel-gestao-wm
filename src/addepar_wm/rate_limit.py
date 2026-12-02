"""Controle do orcamento de requisicoes da API Addepar.

Os limites da Addepar sao por empresa e valem para todas as credenciais ao
mesmo tempo:

- 500 requisicoes por janela deslizante de 15 minutos;
- 2.000 requisicoes por janela deslizante de 24 horas.

Limites elevados pelo suporte Addepar (antes 50 e 1.000). A reserva padrao de
100 requisicoes deixa o teto de trabalho em 400 na janela de 15 minutos: a cota
e da empresa inteira, e as outras integracoes precisam caber nela.

Trocar de chave nao aumenta a cota. Como os tres servicos deste repositorio
rodam em processos separados e disputam o mesmo orcamento, a contagem fica num
arquivo de estado compartilhado. Sem esse estado cada processo assume que tem a
janela inteira e os tres juntos estouram o limite.

GETs em ``/v1/jobs``, ``/v1/transaction_jobs``, ``/v1/users/me`` e
``/v1/imports`` sao isentos e nao entram na contagem. O download do resultado de
um job (``/download``) e contado: a isencao existe para o polling, e contar a
mais so deixa a rotina mais conservadora.

Variaveis de ambiente:

- ``ADDEPAR_RATELIMIT_ENABLED``: ``0`` desliga o controle (padrao ligado);
- ``ADDEPAR_RATELIMIT_15M`` / ``ADDEPAR_RATELIMIT_24H``: limites da empresa;
- ``ADDEPAR_RATELIMIT_RESERVA``: folga deixada para as outras integracoes;
- ``ADDEPAR_RATELIMIT_ESPERA_MAXIMA``: teto de espera por requisicao, em
  segundos. Acima disso a rotina falha em vez de dormir;
- ``ADDEPAR_RATELIMIT_STATE``: caminho do arquivo de estado.
"""

from __future__ import annotations

import json
import os
import tempfile
import time
from pathlib import Path
from typing import Any

JANELA_15M = 900
JANELA_24H = 86_400

LIMITE_15M_PADRAO = 500
LIMITE_24H_PADRAO = 2_000
RESERVA_PADRAO = 100
ESPERA_MAXIMA_PADRAO = 1_800

# Prefixos isentos apenas em GET. O sufixo /download fica de fora de proposito.
PREFIXOS_ISENTOS = (
    "/v1/jobs",
    "/v1/transaction_jobs",
    "/v1/users/me",
    "/v1/imports",
)


class OrcamentoAddeparEsgotado(RuntimeError):
    """Orcamento da empresa esgotado por mais tempo do que a espera tolerada."""

    def __init__(self, espera: float, detalhe: str) -> None:
        self.espera = espera
        super().__init__(detalhe)


def _int_env(nome: str, padrao: int) -> int:
    bruto = os.environ.get(nome, "").strip()
    if not bruto:
        return padrao
    try:
        return int(float(bruto))
    except ValueError:
        return padrao


def _caminho_estado_padrao() -> Path:
    definido = os.environ.get("ADDEPAR_RATELIMIT_STATE", "").strip()
    if definido:
        return Path(definido)
    perfil = os.environ.get("USERPROFILE") or os.environ.get("HOME")
    if perfil:
        return Path(perfil) / ".config" / "operacional" / "addepar_ratelimit.json"
    return Path(tempfile.gettempdir()) / "addepar_ratelimit.json"


def _parse_ratelimit(cabecalho: str) -> dict[str, int]:
    """Le o cabecalho proativo ``RateLimit: limit=1000, remaining=150, reset=3600``."""
    campos: dict[str, int] = {}
    for parte in cabecalho.split(","):
        parte = parte.strip()
        if "=" not in parte:
            continue
        chave, valor = parte.split("=", 1)
        try:
            campos[chave.strip().lower()] = int(float(valor.strip()))
        except ValueError:
            continue
    return campos


class ControleTaxaAddepar:
    """Contador compartilhado das duas janelas de limite da Addepar."""

    def __init__(
        self,
        *,
        limite_15m: int | None = None,
        limite_24h: int | None = None,
        reserva: int | None = None,
        espera_maxima: int | None = None,
        caminho_estado: Path | str | None = None,
    ) -> None:
        self.limite_15m = (
            limite_15m if limite_15m is not None else _int_env("ADDEPAR_RATELIMIT_15M", LIMITE_15M_PADRAO)
        )
        self.limite_24h = (
            limite_24h if limite_24h is not None else _int_env("ADDEPAR_RATELIMIT_24H", LIMITE_24H_PADRAO)
        )
        self.reserva = (
            reserva if reserva is not None else _int_env("ADDEPAR_RATELIMIT_RESERVA", RESERVA_PADRAO)
        )
        self.espera_maxima = (
            espera_maxima
            if espera_maxima is not None
            else _int_env("ADDEPAR_RATELIMIT_ESPERA_MAXIMA", ESPERA_MAXIMA_PADRAO)
        )
        self.caminho_estado = Path(caminho_estado) if caminho_estado else _caminho_estado_padrao()
        self._caminho_lock = self.caminho_estado.with_suffix(self.caminho_estado.suffix + ".lock")

    # ------------------------------------------------------------------ estado

    def _ler_estado(self) -> dict[str, Any]:
        try:
            with open(self.caminho_estado, "r", encoding="utf-8") as arquivo:
                estado = json.load(arquivo)
        except (OSError, ValueError):
            estado = {}
        if not isinstance(estado, dict):
            estado = {}
        requisicoes = estado.get("requisicoes")
        estado["requisicoes"] = [float(t) for t in requisicoes] if isinstance(requisicoes, list) else []
        estado["bloqueado_ate"] = float(estado.get("bloqueado_ate") or 0.0)
        servidor = estado.get("servidor")
        estado["servidor"] = servidor if isinstance(servidor, dict) else {}
        return estado

    def _gravar_estado(self, estado: dict[str, Any]) -> None:
        self.caminho_estado.parent.mkdir(parents=True, exist_ok=True)
        temporario = self.caminho_estado.with_suffix(self.caminho_estado.suffix + ".tmp")
        with open(temporario, "w", encoding="utf-8") as arquivo:
            json.dump(estado, arquivo)
        os.replace(temporario, self.caminho_estado)

    def _adquirir_lock(self, tempo_limite: float = 10.0) -> int | None:
        """Lock entre processos por arquivo exclusivo. Locks parados sao removidos."""
        limite = time.monotonic() + tempo_limite
        while True:
            try:
                self._caminho_lock.parent.mkdir(parents=True, exist_ok=True)
                return os.open(str(self._caminho_lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            except FileExistsError:
                try:
                    idade = time.time() - self._caminho_lock.stat().st_mtime
                    if idade > 30:
                        os.unlink(str(self._caminho_lock))
                        continue
                except OSError:
                    pass
                if time.monotonic() >= limite:
                    # Nao travar a rotina por causa do lock; seguir sem ele.
                    return None
                time.sleep(0.05)
            except OSError:
                return None

    def _liberar_lock(self, descritor: int | None) -> None:
        if descritor is None:
            return
        try:
            os.close(descritor)
        finally:
            try:
                os.unlink(str(self._caminho_lock))
            except OSError:
                pass

    @staticmethod
    def _podar(estado: dict[str, Any], agora: float) -> None:
        estado["requisicoes"] = [t for t in estado["requisicoes"] if t > agora - JANELA_24H]

    # ------------------------------------------------------------------ calculo

    def _espera_necessaria(self, estado: dict[str, Any], agora: float) -> tuple[float, str]:
        espera = 0.0
        motivo = ""
        for janela, limite, nome in (
            (JANELA_15M, self.limite_15m, "15 min"),
            (JANELA_24H, self.limite_24h, "24 h"),
        ):
            recentes = [t for t in estado["requisicoes"] if t > agora - janela]
            if len(recentes) < max(0, limite - self.reserva):
                continue
            candidata = (min(recentes) + janela) - agora + 1.0
            if candidata > espera:
                espera = candidata
                motivo = f"janela de {nome} cheia ({len(recentes)}/{limite})"
        bloqueio = float(estado.get("bloqueado_ate") or 0.0) - agora
        if bloqueio > espera:
            espera = bloqueio
            motivo = "bloqueio informado pela propria API (429 ou RateLimit)"
        return max(0.0, espera), motivo

    # ------------------------------------------------------------------ publico

    @staticmethod
    def isento(metodo: str, caminho: str) -> bool:
        if metodo.upper() != "GET":
            return False
        caminho = caminho.split("?", 1)[0]
        for marcador in ("/v1/", "/v2/"):
            posicao = caminho.find(marcador)
            if posicao >= 0:
                caminho = caminho[posicao:]
                break
        caminho = "/" + caminho.lstrip("/")
        if caminho.endswith("/download"):
            return False
        return any(
            caminho == prefixo or caminho.startswith(prefixo + "/") for prefixo in PREFIXOS_ISENTOS
        )

    def reservar(self, metodo: str, caminho: str) -> None:
        """Bloqueia ate haver orcamento e contabiliza a requisicao."""
        if self.isento(metodo, caminho):
            return
        restante = float(self.espera_maxima)
        while True:
            descritor = self._adquirir_lock()
            try:
                agora = time.time()
                estado = self._ler_estado()
                self._podar(estado, agora)
                espera, motivo = self._espera_necessaria(estado, agora)
                if espera <= 0:
                    estado["requisicoes"].append(agora)
                    self._gravar_estado(estado)
                    return
            finally:
                self._liberar_lock(descritor)
            if espera > restante:
                raise OrcamentoAddeparEsgotado(
                    espera,
                    f"Orcamento Addepar indisponivel por {espera:.0f}s ({motivo}). "
                    f"Espera maxima configurada: {self.espera_maxima}s. "
                    "Reduza o volume da execucao ou aumente ADDEPAR_RATELIMIT_ESPERA_MAXIMA.",
                )
            passo = min(espera, 30.0)
            print(f"Orcamento Addepar: aguardando {espera:.0f}s ({motivo}).", flush=True)
            time.sleep(passo)
            restante -= passo

    def registrar_resposta(self, resposta: Any) -> None:
        """Le os cabecalhos de limite e propaga bloqueios para os outros processos."""
        cabecalhos = getattr(resposta, "headers", None) or {}
        status = getattr(resposta, "status_code", None)
        bloqueio = 0.0
        agora = time.time()
        servidor: dict[str, Any] = {}

        if status == 429:
            bruto = cabecalhos.get("X-RateLimit-Retry-After") or cabecalhos.get("Retry-After")
            try:
                bloqueio = agora + max(5.0, float(bruto))
            except (TypeError, ValueError):
                bloqueio = agora + 60.0

        cabecalho_proativo = cabecalhos.get("RateLimit")
        if cabecalho_proativo:
            campos = _parse_ratelimit(str(cabecalho_proativo))
            servidor = {**campos, "lido_em": agora}
            restantes = campos.get("remaining")
            reset = campos.get("reset")
            if restantes is not None and restantes <= 0 and reset:
                bloqueio = max(bloqueio, agora + float(reset))
            elif restantes is not None and restantes < 10:
                # Backoff proativo dos ~85%, como recomenda a documentacao.
                bloqueio = max(bloqueio, agora + 5.0)

        if not bloqueio and not servidor:
            return

        descritor = self._adquirir_lock()
        try:
            estado = self._ler_estado()
            self._podar(estado, agora)
            if bloqueio:
                estado["bloqueado_ate"] = max(float(estado.get("bloqueado_ate") or 0.0), bloqueio)
            if servidor:
                estado["servidor"] = servidor
            self._gravar_estado(estado)
        finally:
            self._liberar_lock(descritor)

    def resumo(self) -> dict[str, Any]:
        """Fotografia do orcamento, para relatorio antes de uma execucao pesada."""
        agora = time.time()
        estado = self._ler_estado()
        self._podar(estado, agora)
        usadas_15m = len([t for t in estado["requisicoes"] if t > agora - JANELA_15M])
        usadas_24h = len([t for t in estado["requisicoes"] if t > agora - JANELA_24H])
        bloqueado_ate = float(estado.get("bloqueado_ate") or 0.0)
        return {
            "limite_15m": self.limite_15m,
            "usadas_15m": usadas_15m,
            "disponiveis_15m": max(0, self.limite_15m - self.reserva - usadas_15m),
            "limite_24h": self.limite_24h,
            "usadas_24h": usadas_24h,
            "disponiveis_24h": max(0, self.limite_24h - self.reserva - usadas_24h),
            "reserva": self.reserva,
            "bloqueado_por_segundos": max(0, int(bloqueado_ate - agora)),
            "servidor": estado.get("servidor") or {},
            "estado": str(self.caminho_estado),
        }


_controle_padrao: ControleTaxaAddepar | None = None


def controle_padrao() -> ControleTaxaAddepar | None:
    """Instancia compartilhada, ou ``None`` quando o controle esta desligado."""
    global _controle_padrao
    if os.environ.get("ADDEPAR_RATELIMIT_ENABLED", "1").strip().lower() in ("0", "false", "no"):
        return None
    if _controle_padrao is None:
        _controle_padrao = ControleTaxaAddepar()
    return _controle_padrao
