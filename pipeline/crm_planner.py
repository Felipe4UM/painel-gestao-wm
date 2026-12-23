"""
Traz para o CRM do painel (data/crm) as tarefas exportadas do Planner da equipe (planos "CRM - WM" e "CRM - WM 2").

Lê um JSON com uma linha por tarefa e cliente: cliente, plano, tarefa, status, de (responsáveis), prazo, bucket, checklist.
A tarefa que já foi trazida não é tocada de novo, para não desfazer o que a equipe mudou no painel.
É uma cópia só de ida: nada volta para o Planner.

Uso: py -m pipeline.crm_planner <arquivo.json> [--gravar]   (sem --gravar, só mostra o que faria)
"""

import json
import re
import sys
import uuid
from pathlib import Path

from pipeline import crm

MESES = {m: i for i, m in enumerate(("jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"), 1)}
STATUS = {"Não iniciado": "a_fazer", "Em andamento": "andamento", "Concluída": "concluida"}


def _prazo(texto):
    m = re.match(r"(\d{1,2}) de (\w{3})\w*\.? de (\d{4})", texto or "")
    return f"{m.group(3)}-{MESES[m.group(2).lower()]:02d}-{int(m.group(1)):02d}" if m else ""


def converter(linhas):
    """Uma atividade por tarefa: a que o Planner liga a dois clientes vem repetida e fica no cliente citado no título."""
    grupos = {}
    for x in linhas:
        grupos.setdefault((x["plano"], x["tarefa"], x["de"], x["status"], x["prazo"], x["checklist"]), []).append(x["cliente"])
    saida = []
    for (plano, tarefa, de, status, prazo, checklist), clientes in grupos.items():
        citado = re.match(r"WM\d{3}", tarefa)
        cliente = citado.group(0) if citado and (citado.group(0) in clientes or not any(clientes)) else clientes[0]
        itens = [{"texto": t.strip(), "feito": f == "x"} for t, f in re.findall(r"(.+?) \[([ x])\](?:; |$)", checklist)]
        notas = [f"Trazida do Planner ({plano})."]
        if len(set(clientes)) > 1:
            notas.append(f"Também ligada a: {', '.join(sorted(set(clientes) - {cliente}))}.")
        if checklist and not itens:
            notas.append(f"Checklist no Planner: {checklist.replace('chk ', '').replace('/', ' de ')} itens feitos.")
        saida.append({"id": uuid.uuid5(uuid.NAMESPACE_URL, f"planner|{plano}|{tarefa}|{de}").hex, "titulo": tarefa,
                      "responsaveis": [n.strip() for n in de.split(",") if n.strip() and n.strip() != "Membro antigo"],
                      "cliente": cliente if re.fullmatch(r"WM\w+|\w{0,3}", cliente) else cliente.capitalize(), "tipo": "IA" if tarefa.startswith("IA - ") else "",
                      "prazo": _prazo(prazo), "status": STATUS[status], "checklist": itens, "observacoes": " ".join(notas)})
    ids = [a["id"] for a in saida]
    repetidos = {i for i in ids if ids.count(i) > 1}
    if repetidos:
        raise SystemExit(f"tarefas com o mesmo plano, título e responsáveis: {[a['titulo'] for a in saida if a['id'] in repetidos]}")
    return saida


def main():
    arq, gravar = Path(sys.argv[1]), "--gravar" in sys.argv
    tarefas = converter(json.loads(arq.read_text(encoding="utf-8")))
    existentes = crm._ler_todas()[0]
    novas = [t for t in tarefas if t["id"] not in existentes]
    print(f"{len(tarefas)} tarefas no arquivo, {len(novas)} novas ({sum(t['status'] != 'concluida' for t in novas)} abertas)")
    if gravar:
        for t in novas:
            crm.importar(t)
        print(f"gravadas em {crm.PASTA}")


if __name__ == "__main__":
    main()
