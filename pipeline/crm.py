"""
CRM do Wealth: divisão das atividades da equipe (tela #/crm do painel, só no app local).

Os dados ficam em data/crm/ (fora do Git e do site publicado, porque citam clientes):
- equipe.json e tipos.json: os cadastros (quem recebe atividades e os tipos de demanda), editados na tela Cadastros;
- atividades/<id>.json: um arquivo por atividade. A pasta é sincronizada pelo OneDrive e cada pessoa usa o painel no
  próprio computador: com um arquivo só, duas edições ao mesmo tempo gerariam cópias em conflito da lista inteira.

Se mesmo assim o OneDrive criar uma cópia ("<id>-COMPUTADOR.json"), vale a versão gravada por último.
Excluir só marca a atividade como excluída; o arquivo continua na pasta.
"""

import getpass
import json
import os
import re
import threading
import time
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

PASTA = Path(__file__).resolve().parent.parent / "data" / "crm"
STATUS = ("a_fazer", "andamento", "aguardando", "concluida")
PRIORIDADES = ("alta", "media", "baixa")
CADASTROS = {"equipe": "essa pessoa", "tipos": "esse tipo"}
LIMITES = {"titulo": 200, "cliente": 120, "tipo": 60, "observacoes": 4000}
_trava = threading.Lock()


class Invalido(ValueError):
    """Pedido com dado faltando ou errado."""


class Conflito(Exception):
    """A atividade mudou desde que a tela foi carregada."""


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _gravar(arq, obj):
    arq.parent.mkdir(parents=True, exist_ok=True)
    tmp = arq.with_name(f"{arq.name}.{uuid.uuid4().hex[:6]}.tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
    for tentativa in range(5):  # o OneDrive pode estar com o arquivo aberto por um instante
        try:
            os.replace(tmp, arq)
            return
        except PermissionError:
            if tentativa == 4:
                tmp.unlink(missing_ok=True)
                raise
            time.sleep(0.2)


def _ler_todas():
    """({id: atividade}, [arquivos que não deu para ler]), com as excluídas."""
    todas, ilegiveis = {}, []
    for arq in sorted((PASTA / "atividades").glob("*.json")):
        try:
            a = json.loads(arq.read_text(encoding="utf-8"))
            ident, quando = a["id"], a["atualizado_em"]
        except (OSError, ValueError, KeyError, TypeError):
            ilegiveis.append(arq.name)
            continue
        if ident not in todas or quando > todas[ident]["atualizado_em"]:
            todas[ident] = a
    return todas, ilegiveis


def _ler_cadastro(nome):
    arq = PASTA / f"{nome}.json"
    return json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else []


def listar():
    todas, ilegiveis = _ler_todas()
    return {"equipe": _ler_cadastro("equipe"), "tipos": _ler_cadastro("tipos"),
            "atividades": [a for a in todas.values() if not a.get("excluida")], "ilegiveis": ilegiveis}


def _validar(campos):
    if not isinstance(campos, dict):
        raise Invalido("dados da atividade faltando")
    limpo = {}
    for k, limite in LIMITES.items():
        if k in campos:
            limpo[k] = str(campos[k] or "").strip()[:limite]
    if limpo.get("cliente"):  # "wm 1" e "WM001" são o mesmo cliente
        m = re.fullmatch(r"wm\s*0*(\d+)", limpo["cliente"], re.IGNORECASE)
        limpo["cliente"] = f"WM{int(m.group(1)):03d}" if m else "Addepar" if limpo["cliente"].casefold() == "addepar" else limpo["cliente"]
    if "titulo" in limpo and not limpo["titulo"]:
        raise Invalido("escreva o título da atividade")
    for k, validos in (("status", STATUS), ("prioridade", PRIORIDADES)):
        if k in campos:
            if campos[k] not in validos:
                raise Invalido(f"{k} inválido")
            limpo[k] = campos[k]
    if "responsaveis" in campos:
        if not isinstance(campos["responsaveis"], list):
            raise Invalido("responsáveis inválidos")
        limpo["responsaveis"] = list(dict.fromkeys(n for n in (str(x or "").strip()[:120] for x in campos["responsaveis"][:30]) if n))
    if "checklist" in campos:
        itens = campos["checklist"]
        if not isinstance(itens, list) or not all(isinstance(i, dict) for i in itens):
            raise Invalido("checklist inválida")
        limpo["checklist"] = [{"texto": str(i.get("texto") or "").strip()[:500], "feito": bool(i.get("feito"))}
                              for i in itens[:100] if str(i.get("texto") or "").strip()]
    if "prazo" in campos:
        limpo["prazo"] = str(campos["prazo"] or "")
        if limpo["prazo"]:
            try:
                limpo["prazo"] = date.fromisoformat(limpo["prazo"]).isoformat()
            except ValueError:
                raise Invalido("prazo inválido") from None
    return limpo


def _atual(todas, ident, base):
    if not re.fullmatch(r"[0-9a-f]{32}", str(ident)) or ident not in todas:
        raise Invalido("atividade não encontrada")
    a = todas[ident]
    if a["atualizado_em"] != base:
        raise Conflito("Esta atividade foi alterada por outra pessoa. A lista foi recarregada; refaça a mudança.")
    return a


def salvar(corpo):
    """{campos} cria; {id, base, campos} edita (base = atualizado_em que a tela tinha)."""
    campos = _validar(corpo.get("campos"))
    with _trava:
        if corpo.get("id"):
            a = _atual(_ler_todas()[0], corpo["id"], corpo.get("base"))
        else:
            if "titulo" not in campos:
                raise Invalido("escreva o título da atividade")
            a = {"id": uuid.uuid4().hex, "titulo": "", "responsaveis": [], "checklist": [], "cliente": "", "tipo": "", "prioridade": "media", "prazo": "",
                 "status": "a_fazer", "observacoes": "", "concluida_em": "", "criado_em": _agora(), "criado_por": getpass.getuser()}
        antes = a["status"] if corpo.get("id") else ""
        # nome novo escrito no formulário entra no cadastro; o que a atividade já tinha não volta para quem o removeu
        novos = {"equipe": [n for n in campos.get("responsaveis", []) if n not in a["responsaveis"]],
                 "tipos": [campos["tipo"]] if campos.get("tipo") and campos["tipo"] != a["tipo"] else []}
        a.update(campos)
        if a["status"] != "concluida":
            a["concluida_em"] = ""
        elif antes != "concluida":
            a["concluida_em"] = date.today().isoformat()
        a.update(atualizado_em=_agora(), atualizado_por=getpass.getuser())
        _gravar(PASTA / "atividades" / f"{a['id']}.json", a)
        for nome, valores in novos.items():
            atual = _ler_cadastro(nome)
            faltam = [v for v in valores if v not in atual]
            if faltam:
                _gravar(PASTA / f"{nome}.json", atual + faltam)
    return a


def excluir(corpo):
    with _trava:
        a = _atual(_ler_todas()[0], corpo.get("id"), corpo.get("base"))
        a.update(excluida=True, atualizado_em=_agora(), atualizado_por=getpass.getuser())
        _gravar(PASTA / "atividades" / f"{a['id']}.json", a)


def editar_cadastro(corpo):
    """{cadastro: "equipe" | "tipos"} com {adicionar: nome}, {remover: nome} ou {renomear: nome, para: nome novo}.

    Remover não mexe nas atividades que já usam o nome; renomear troca o nome em todas elas.
    """
    qual = corpo.get("cadastro")
    if qual not in CADASTROS:
        raise Invalido("cadastro inválido")
    limpar = lambda k: str(corpo.get(k) or "").strip()[:120 if qual == "equipe" else LIMITES["tipo"]]
    novo, sai, de, para = limpar("adicionar"), limpar("remover"), limpar("renomear"), limpar("para")
    with _trava:
        lista = _ler_cadastro(qual)
        entra = novo or para
        if not (novo or sai or (de and para)):
            raise Invalido("escreva o nome")
        if entra and entra.casefold() in (n.casefold() for n in lista if n != de):
            raise Invalido(f"{CADASTROS[qual]} já está no cadastro")
        if de:
            for a in _ler_todas()[0].values():
                if qual == "tipos" and a["tipo"] == de:
                    a["tipo"] = para
                elif qual == "equipe" and de in a["responsaveis"]:
                    a["responsaveis"] = list(dict.fromkeys(para if n == de else n for n in a["responsaveis"]))
                else:
                    continue
                a.update(atualizado_em=_agora(), atualizado_por=getpass.getuser())
                _gravar(PASTA / "atividades" / f"{a['id']}.json", a)
        lista = [para if n == de else n for n in lista if n != sai] + ([novo] if novo else [])
        _gravar(PASTA / f"{qual}.json", lista)


def importar(tarefa):
    """Grava uma tarefa vinda de fora, com o id já definido. A data de conclusão fica vazia: a origem não informa."""
    campos = _validar({k: v for k, v in tarefa.items() if k != "id"})
    with _trava:
        _gravar(PASTA / "atividades" / f"{tarefa['id']}.json",
                {"prioridade": "media", **campos, "id": tarefa["id"], "concluida_em": "", "criado_em": _agora(), "criado_por": "planner",
                 "atualizado_em": _agora(), "atualizado_por": "planner"})
