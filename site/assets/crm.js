"use strict";
/* ============ CRM: divisão das atividades do Wealth ============ */
// Só no app local (servidor_local.py → /api/crm, gravado em data/crm). Carregado antes do app.js, que chama paginaCrm e usa CRM_SECOES no menu.
const CRM_SECOES = [["resumo", "Resumo"], ["clientes", "Por cliente"], ["responsavel", "Por responsável"], ["prazos", "Por prazo"], ["andamento", "Por andamento"], ["prioridade", "Por prioridade"], ["tipo", "Por tipo de demanda"], ["concluidas", "Concluídas"], ["cadastros", "Cadastros"]];
const CRM_STATUS = [["a_fazer", "A fazer"], ["andamento", "Em andamento"], ["aguardando", "Aguardando"], ["concluida", "Concluída"]];
const CRM_PRIORIDADES = [["alta", "Alta"], ["media", "Média"], ["baixa", "Baixa"]];
const CRM_FILTRO = { q: "", cliente: "", responsavel: "", tipo: "", prioridade: "", status: "", prazo: "" };  // continua ao trocar de seção
const CRM_SEM = "Sem responsável", CRM_SEM_CLIENTE = "Sem cliente";
const CRM_GERAL = "Addepar";  // demanda da própria Addepar, que vale para todos os clientes
let CRM = null, CRM_CODIGOS = [];  // códigos dos clientes cadastrados na Addepar

async function crmApi(rota = "", corpo = null) {
  const r = await fetch(`/api/crm${rota}`, corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({ erro: `HTTP ${r.status}` }));
  if (!r.ok || j.erro) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status });
  return j;
}

const crmDia = (soma = 0) => { const d = new Date(); d.setDate(d.getDate() + soma); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const crmAberta = (a) => a.status !== "concluida";
const crmAtrasada = (a) => crmAberta(a) && !!a.prazo && a.prazo < crmDia();
const crmVenceLogo = (a) => crmAberta(a) && !!a.prazo && a.prazo >= crmDia() && a.prazo <= crmDia(7);
const crmNome = (lista, k) => (lista.find(([id]) => id === k) || [k, k])[1];
const crmNormal = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// cadastro + quem (ou o tipo que) já saiu dele mas ainda aparece em alguma atividade
const crmPessoas = () => [...new Set([...CRM.equipe, ...CRM.atividades.flatMap((a) => a.responsaveis)])];
const crmTipos = () => [...new Set([...CRM.tipos, ...CRM.atividades.map((a) => a.tipo).filter(Boolean)])];
// nome curto nos cartões: o primeiro nome, ou o nome todo quando há dois iguais
const crmCurto = (n) => { const p = n.split(" ")[0]; return crmPessoas().filter((x) => x.split(" ")[0] === p).length > 1 ? n : p; };
const crmResp = (a) => a.responsaveis.map(crmCurto).join(", ") || CRM_SEM;
const crmFeitos = (a) => (a.checklist.length ? `${a.checklist.filter((i) => i.feito).length}/${a.checklist.length}` : "");
const crmClientes = () => [CRM_GERAL, ...[...new Set([...CRM_CODIGOS, ...CRM.atividades.map((a) => a.cliente)])].filter((c) => c && c !== CRM_GERAL).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }))];
const crmNomeCliente = (c) => (c === CRM_GERAL ? "Addepar (todos os clientes)" : c || CRM_SEM_CLIENTE);
const crmOpcoes = (lista, atual) => lista.map(([v, t]) => `<option value="${esc(v)}" ${v === atual ? "selected" : ""}>${esc(t)}</option>`).join("");

function crmFiltradas() {
  const q = crmNormal(CRM_FILTRO.q.trim()), F = CRM_FILTRO;
  const peso = { alta: 0, media: 1, baixa: 2 };
  return CRM.atividades.filter((a) => (!q || crmNormal(`${a.titulo} ${a.cliente} ${a.observacoes} ${a.checklist.map((i) => i.texto).join(" ")}`).includes(q))
    && (!F.responsavel || (F.responsavel === CRM_SEM ? !a.responsaveis.length : a.responsaveis.includes(F.responsavel)))
    && (!F.cliente || (F.cliente === CRM_SEM_CLIENTE ? !a.cliente : a.cliente === F.cliente))
    && (!F.tipo || a.tipo === F.tipo) && (!F.prioridade || a.prioridade === F.prioridade) && (!F.status || a.status === F.status)
    && (!F.prazo || (F.prazo === "atrasadas" ? crmAtrasada(a) : F.prazo === "sem" ? !a.prazo : crmVenceLogo(a))))
    .sort((a, b) => (a.prazo || "9999").localeCompare(b.prazo || "9999") || peso[a.prioridade] - peso[b.prioridade] || a.titulo.localeCompare(b.titulo));
}

function crmCartao(a, secao, origem = "") {
  const prazo = a.prazo ? `<span class="${crmAtrasada(a) ? "neg" : ""}">${crmAtrasada(a) ? "Atrasada · " : ""}${dataBR(a.prazo)}</span>` : `<span>Sem prazo</span>`;
  return `<article class="crm-cartao crm-${a.prioridade}" draggable="true" data-id="${a.id}" data-origem="${esc(origem)}">
    <button type="button" class="crm-abrir" data-editar="${a.id}">${esc(a.titulo)}</button>
    <div class="crm-det">${[a.cliente, a.tipo].filter(Boolean).map((t) => `<span class="etiqueta">${esc(t)}</span>`).join("")}${crmFeitos(a) ? `<span class="etiqueta" title="Itens feitos da checklist">✓ ${crmFeitos(a)}</span>` : ""}${a.prioridade === "alta" ? `<span class="etiqueta etiqueta-fato">Prioridade alta</span>` : ""}</div>
    <div class="crm-pe">${prazo}<span>${esc([crmResp(a), secao === "andamento" ? "" : crmNome(CRM_STATUS, a.status)].filter(Boolean).join(" · "))}</span></div>
  </article>`;
}

// colunas de cada quadro: campo gravado ao soltar o cartão (sem campo, não arrasta), [valor, nome] e em que coluna a atividade cai
function crmColunas(secao) {
  if (secao === "responsavel") return { campo: "responsaveis", dica: "trocar uma pessoa por outra", colunas: [["", CRM_SEM], ...crmPessoas().map((n) => [n, n])], coluna: (a, v) => (v ? a.responsaveis.includes(v) : !a.responsaveis.length) };
  if (secao === "prioridade") return { campo: "prioridade", dica: "mudar a prioridade", colunas: CRM_PRIORIDADES };
  if (secao === "tipo") return { campo: "tipo", dica: "mudar o tipo", colunas: [...crmTipos().map((n) => [n, n]), ["", "Sem tipo"]] };
  if (secao === "prazos") return { colunas: [["atrasada", "Atrasadas"], ["hoje", "Vencem hoje"], ["semana", "Próximos 7 dias"], ["depois", "Mais adiante"], ["sem", "Sem prazo"]],
    coluna: (a, v) => v === (!a.prazo ? "sem" : a.prazo < crmDia() ? "atrasada" : a.prazo === crmDia() ? "hoje" : a.prazo <= crmDia(7) ? "semana" : "depois") };
  return { campo: "status", dica: "mudar o andamento", colunas: CRM_STATUS };
}

function crmQuadro(secao) {
  const { campo, dica, colunas, coluna = (a, v) => a[campo] === v } = crmColunas(secao), porStatus = campo === "status";
  // só o quadro por andamento mostra concluídas, e só as dos últimos 30 dias (o resto fica em Concluídas)
  const lista = crmFiltradas().filter((a) => crmAberta(a) || (porStatus && a.concluida_em >= crmDia(-30)));
  return `<div class="crm-quadro">${colunas.map(([v, nome]) => {
    const itens = lista.filter((a) => coluna(a, v));
    return `<section class="crm-coluna" ${campo ? `data-campo="${campo}" data-valor="${esc(v)}"` : ""} aria-label="${esc(nome)}">
      <h2>${esc(nome)} <span class="sub">${itens.length}</span></h2>
      ${itens.map((a) => crmCartao(a, secao, v)).join("") || `<p class="crm-vazio">Nenhuma atividade</p>`}</section>`;
  }).join("")}</div>
  <p class="nota secao">${campo ? `Arraste o cartão para outra coluna para ${dica}, ou clique` : "Clique"} no título para editar.${porStatus ? " Concluídas: últimos 30 dias." : ""}</p>`;
}

// um bloco por cliente com demanda aberta (Addepar primeiro); os clientes sem demanda ficam numa lista no fim
function crmPorCliente() {
  const lista = crmFiltradas().filter(crmAberta), todos = [...crmClientes(), ""];
  const grupos = todos.map((c) => [c, lista.filter((a) => a.cliente === c)]).filter(([, l]) => l.length);
  const ocupados = new Set(CRM.atividades.filter(crmAberta).map((a) => a.cliente)), livres = todos.filter((c) => c && !ocupados.has(c));
  const t = (v, cls = "") => `<td class="${cls}" style="text-align:left;white-space:normal">${v}</td>`;
  return `${grupos.map(([c, l]) => { const atr = l.filter(crmAtrasada).length; return `<div class="painel crm-cliente"><h2>${esc(crmNomeCliente(c))} <span class="sub">${l.length} ${l.length === 1 ? "aberta" : "abertas"}${atr ? ` · <span class="neg">${atr} ${atr === 1 ? "atrasada" : "atrasadas"}</span>` : ""}</span></h2>
    <div class="rolagem"><table class="tabela"><thead><tr>${["Demanda", "Responsável", "Tipo", "Prioridade", "Andamento", "Prazo"].map((x) => `<th style="text-align:left">${x}</th>`).join("")}</tr></thead>
    <tbody>${l.map((a) => `<tr>${t(`<button type="button" class="crm-abrir" data-editar="${a.id}">${esc(a.titulo)}</button>${crmFeitos(a) ? ` <span class="etiqueta" title="Itens feitos da checklist">✓ ${crmFeitos(a)}</span>` : ""}`)}${t(esc(crmResp(a)))}${t(esc(a.tipo || "—"))}${t(crmNome(CRM_PRIORIDADES, a.prioridade), a.prioridade === "alta" ? "neg" : "")}${t(crmNome(CRM_STATUS, a.status))}${t(dataBR(a.prazo), crmAtrasada(a) ? "neg" : "")}</tr>`).join("")}</tbody></table></div>
    ${c ? `<button type="button" class="botao-remover crm-mais" data-novo-cliente="${esc(c)}">+ Demanda</button>` : ""}</div>`; }).join("") || `<p class="crm-vazio">Nenhuma demanda aberta${Object.values(CRM_FILTRO).some(Boolean) ? " com esses filtros" : ""}.</p>`}
    ${livres.length ? `<div class="painel"><h2>Sem demanda aberta (${livres.length})</h2><p class="nota">Clique num cliente para criar uma demanda para ele.</p>
      <div class="seletor">${livres.map((c) => `<button type="button" data-novo-cliente="${esc(c)}">${esc(crmNomeCliente(c))}</button>`).join("")}</div></div>` : ""}`;
}

// Resumo: indicadores, prazos e distribuição das atividades abertas, sempre dentro dos filtros escolhidos
function crmResumo() {
  const todas = crmFiltradas(), ab = todas.filter(crmAberta), feitas = todas.filter((a) => !crmAberta(a));
  const n = (f) => ab.filter(f).length, pct = (x, t) => (t ? `${Math.round((x / t) * 100)}%` : "—");
  const itens = ab.flatMap((a) => a.checklist), ok = itens.filter((i) => i.feito).length;
  const recentes = feitas.filter((a) => a.concluida_em >= crmDia(-30)).length, semData = feitas.filter((a) => !a.concluida_em).length;
  const cartao = (r, v, d, alerta) => `<div class="cartao"><div class="rotulo">${r}</div><div class="valor ${alerta ? "neg" : ""}">${v}</div><div class="det">${d}</div></div>`;
  const cartoes = [
    cartao("Abertas", ab.length, `de ${todas.length} no total`),
    cartao("Concluídas", pct(feitas.length, todas.length), `${feitas.length} de ${todas.length}`),
    cartao("Atrasadas", n(crmAtrasada), "prazo já passou", n(crmAtrasada)),
    cartao("Vencem em 7 dias", n(crmVenceLogo), "contando hoje"),
    cartao("Sem prazo", n((a) => !a.prazo), `${pct(n((a) => !a.prazo), ab.length)} das abertas`),
    cartao("Sem responsável", n((a) => !a.responsaveis.length), "falta dividir"),
    cartao("Itens de checklist", itens.length ? `${ok}/${itens.length}` : "—", itens.length ? `${pct(ok, itens.length)} feitos nas abertas` : "nenhum nas abertas"),
    cartao("Concluídas em 30 dias", recentes, semData ? `${semData} concluídas sem data` : "pela data de conclusão")].join("");

  // [nome, atividades, seção que abre, filtro, valor]
  const barras = (titulo, linhas, nota = "", cls = "") => {
    const vivas = linhas.filter(([, l]) => l.length), max = Math.max(1, ...vivas.map(([, l]) => l.length));
    return `<div class="painel ${cls}"><h2>${titulo}</h2>${vivas.map(([nome, l, ir, filtro = "", valor = ""]) => { const atr = l.filter(crmAtrasada).length;
      return `<button type="button" class="crm-barra" data-ir="${ir}" data-filtro="${filtro}" data-valor="${esc(valor)}"><span class="crm-barra-nome">${esc(nome)}</span>
        <span class="crm-trilho"><i class="crm-barra-atr" style="width:${(atr / max) * 100}%"></i><i style="width:${((l.length - atr) / max) * 100}%"></i></span>
        <span class="crm-barra-n"><b>${l.length}</b>${atr && ir !== "prazos" ? ` <span class="neg">${atr} atras.</span>` : ""}</span></button>`; }).join("") || `<p class="crm-vazio">Nenhuma atividade aberta.</p>`}
      ${nota ? `<p class="nota">${nota}</p>` : ""}</div>`;
  };
  const maior = (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "pt-BR", { numeric: true });
  const pessoas = crmPessoas().map((p) => [p, ab.filter((a) => a.responsaveis.includes(p)), "responsavel", "responsavel", p]).sort(maior);
  const clientes = [...crmClientes(), ""].map((c) => [crmNomeCliente(c), ab.filter((a) => a.cliente === c), "clientes", "cliente", c || CRM_SEM_CLIENTE]).sort(maior);
  const { colunas, coluna } = crmColunas("prazos");

  const dias = (a) => { const d = Math.round((Date.parse(a.prazo) - Date.parse(crmDia())) / 864e5); return d < 0 ? `${-d} ${d === -1 ? "dia" : "dias"} de atraso` : d === 0 ? "Vence hoje" : `Em ${d} ${d === 1 ? "dia" : "dias"}`; };
  const tabela = (titulo, l, comPrazo, vazio) => { const t = (v, cls = "") => `<td class="${cls}" style="text-align:left;white-space:normal">${v}</td>`;
    return `<div class="painel largo"><h2>${titulo} (${l.length})</h2>${l.length ? `<div class="rolagem"><table class="tabela"><thead><tr>${["Atividade", "Cliente", "Responsável", "Andamento", ...(comPrazo ? ["Prazo", "Situação"] : [])].map((x) => `<th style="text-align:left">${x}</th>`).join("")}</tr></thead>
      <tbody>${l.map((a) => { const cor = crmAtrasada(a) ? "neg" : ""; return `<tr>${t(`<button type="button" class="crm-abrir" data-editar="${a.id}">${esc(a.titulo)}</button>`)}${t(esc(a.cliente || "—"))}${t(esc(crmResp(a)))}${t(crmNome(CRM_STATUS, a.status))}${comPrazo ? t(dataBR(a.prazo), cor) + t(dias(a), cor) : ""}</tr>`; }).join("")}</tbody></table></div>` : `<p class="crm-vazio">${vazio}</p>`}</div>`; };

  return `<div class="grade-cartoes crm-kpis">${cartoes}</div><div class="grade">
    ${tabela("Prazos", ab.filter((a) => a.prazo), true, "Nenhuma atividade aberta tem prazo.")}
    ${barras("Abertas por responsável", [...pessoas, [CRM_SEM, ab.filter((a) => !a.responsaveis.length), "responsavel", "responsavel", CRM_SEM]], "Uma atividade com vários responsáveis conta para cada um deles.", "largo")}
    <div class="crm-pilha">${barras("Abertas por cliente", clientes)}</div>
    <div class="crm-pilha">${barras("Situação dos prazos", colunas.map(([v, nome]) => [nome, ab.filter((a) => coluna(a, v)), "prazos"]))}
    ${barras("Andamento", CRM_STATUS.map(([v, nome]) => [nome, ab.filter((a) => a.status === v), "andamento", "status", v]))}
    ${barras("Prioridade", CRM_PRIORIDADES.map(([v, nome]) => [nome, ab.filter((a) => a.prioridade === v), "prioridade", "prioridade", v]))}
    ${barras("Tipo de demanda", [...crmTipos().map((v) => [v, ab.filter((a) => a.tipo === v), "tipo", "tipo", v]).sort(maior), ["Sem tipo", ab.filter((a) => !a.tipo), "tipo"]])}</div>
    ${tabela("Sem responsável", ab.filter((a) => !a.responsaveis.length), false, "Todas as atividades abertas têm responsável.")}
  </div><p class="nota secao">Clique numa barra para abrir as atividades, ou num título para editar.</p>`;
}

function crmConcluidas() {
  const lista = crmFiltradas().filter((a) => !crmAberta(a)).sort((a, b) => b.concluida_em.localeCompare(a.concluida_em));
  const t = (v) => `<td style="text-align:left;white-space:normal">${v}</td>`;
  return `<div class="painel"><h2>Concluídas (${lista.length})</h2><div class="rolagem"><table class="tabela">
    <thead><tr>${["Atividade", "Responsável", "Cliente", "Tipo", "Prazo", "Concluída em"].map((c) => `<th style="text-align:left">${c}</th>`).join("")}</tr></thead>
    <tbody>${lista.map((a) => `<tr>${t(`<button type="button" class="crm-abrir" data-editar="${a.id}">${esc(a.titulo)}</button>`)}${t(esc(crmResp(a)))}${t(esc(a.cliente || "—"))}${t(esc(a.tipo || "—"))}${t(dataBR(a.prazo))}${t(dataBR(a.concluida_em))}</tr>`).join("")
      || `<tr><td colspan="6" class="sub">Nenhuma atividade concluída.</td></tr>`}</tbody></table></div></div>`;
}

// Cadastros: pessoas e tipos de demanda, com incluir, renomear e remover
function crmCadastros() {
  const abertas = CRM.atividades.filter(crmAberta);
  const bloco = (cadastro, titulo, lista, usa, rotulo, nota) => `<div class="painel"><h2>${titulo} (${lista.length})</h2>
    ${lista.map((n) => `<form class="crm-cad" data-cadastro="${cadastro}" data-de="${esc(n)}"><input class="filtro" name="nome" maxlength="${cadastro === "tipos" ? 60 : 120}" required value="${esc(n)}" aria-label="Nome">
      <span class="sub">${abertas.filter((a) => usa(a, n)).length} abertas</span><button class="botao-remover crm-renomear">Renomear</button>
      <button type="button" class="botao-remover" data-cadastro="${cadastro}" data-tirar="${esc(n)}">Remover</button></form>`).join("") || `<p class="crm-vazio">Nada cadastrado ainda.</p>`}
    <form class="crm-cad crm-cad-novo" data-cadastro="${cadastro}"><input class="filtro" name="nome" maxlength="${cadastro === "tipos" ? 60 : 120}" required placeholder="${rotulo}" aria-label="${rotulo}"><button class="botao">Incluir</button></form>
    <p class="nota">${nota}</p></div>`;
  return `<div class="grade">${bloco("equipe", "Pessoas", CRM.equipe, (a, n) => a.responsaveis.includes(n), "Nome da pessoa", "Renomear troca o nome em todas as atividades. Remover não apaga nada: as atividades da pessoa continuam no nome dela.")}
    ${bloco("tipos", "Tipos de demanda", CRM.tipos, (a, n) => a.tipo === n, "Novo tipo de demanda", "Renomear troca o tipo em todas as atividades. Remover não apaga nada: as atividades continuam com o tipo antigo.")}</div>`;
}

async function paginaCrm(secao = "resumo") {
  const cab = (extra = "") => `<div class="cabecalho"><div><h1>CRM</h1><div class="sub">Atividades do Wealth · ${esc(crmNome(CRM_SECOES, secao))}</div></div>${extra}</div>`;
  const minha = NAVEGACAO;
  try {
    const d = await crmApi();
    if (minha !== NAVEGACAO) return;
    CRM = d;
  } catch (e) {
    if (minha !== NAVEGACAO) return;
    app.innerHTML = `${cab()}<div class="painel"><p>O CRM só aparece no <b>app local</b>: as atividades citam clientes e não vão para o site publicado.</p>
      <p class="sub">Abra o painel pelo <code>Iniciar_App.bat</code>. Detalhe técnico: ${esc(e.message)}.</p></div>`;
    return;
  }
  if (CRM_FILTRO.responsavel && CRM_FILTRO.responsavel !== CRM_SEM && !crmPessoas().includes(CRM_FILTRO.responsavel)) CRM_FILTRO.responsavel = "";
  if (CRM_FILTRO.tipo && !crmTipos().includes(CRM_FILTRO.tipo)) CRM_FILTRO.tipo = "";
  const F = CRM_FILTRO, filtro = (k, rotulo, opcoes) => `<select class="filtro" data-f="${k}" aria-label="${rotulo}">${crmOpcoes(opcoes, F[k])}</select>`;
  if (secao === "concluidas") F.prazo = F.status = "";
  const opClientes = () => [["", "Todos os clientes"], ...crmClientes().map((c) => [c, crmNomeCliente(c)]), [CRM_SEM_CLIENTE, CRM_SEM_CLIENTE]];
  app.innerHTML = `${cab(`<button type="button" class="botao" id="crm-nova">Nova atividade</button>`)}
    <div id="crm-aviso" class="aviso" role="status" hidden></div>
    <div class="grade-cartoes" id="crm-resumo"></div>
    ${secao === "cadastros" ? "" : `<div class="filtros-fundos crm-filtros">
      <input class="filtro" type="search" data-f="q" value="${esc(F.q)}" placeholder="Buscar atividade ou cliente" aria-label="Buscar atividade ou cliente">
      ${filtro("cliente", "Cliente", opClientes())}
      ${filtro("responsavel", "Responsável", [["", "Todos os responsáveis"], [CRM_SEM, CRM_SEM], ...crmPessoas().map((n) => [n, n])])}
      ${filtro("tipo", "Tipo de demanda", [["", "Todos os tipos"], ...crmTipos().map((n) => [n, n])])}
      ${filtro("prioridade", "Prioridade", [["", "Todas as prioridades"], ...CRM_PRIORIDADES])}
      ${secao === "concluidas" ? "" : filtro("status", "Andamento", [["", "Qualquer andamento"], ...CRM_STATUS]) + filtro("prazo", "Prazo", [["", "Qualquer prazo"], ["atrasadas", "Atrasadas"], ["semana", "Vencem em 7 dias"], ["sem", "Sem prazo"]])}</div>`}
    <div id="crm-corpo"></div>`;
  const aviso = (texto) => { const el = document.getElementById("crm-aviso"); if (el) { el.textContent = texto; el.hidden = !texto; } };

  function desenhar() {
    if (secao === "resumo") { document.getElementById("crm-corpo").innerHTML = crmResumo(); return; }
    const ab = CRM.atividades.filter(crmAberta), cartao = (r, n, d) => `<div class="cartao"><div class="rotulo">${r}</div><div class="valor">${n}</div><div class="det">${d}</div></div>`;
    document.getElementById("crm-resumo").innerHTML = cartao("Abertas", ab.length, "ainda não concluídas") + cartao("Atrasadas", ab.filter(crmAtrasada).length, "prazo já passou")
      + cartao("Vencem em 7 dias", ab.filter(crmVenceLogo).length, "contando hoje") + cartao("Sem responsável", ab.filter((a) => !a.responsaveis.length).length, "falta dividir");
    document.getElementById("crm-corpo").innerHTML = secao === "concluidas" ? crmConcluidas() : secao === "cadastros" ? crmCadastros() : secao === "clientes" ? crmPorCliente() : crmQuadro(secao);
  }
  const falhasLeitura = () => aviso(CRM.ilegiveis.length ? `Não foi possível ler ${CRM.ilegiveis.length} arquivo(s) em data/crm/atividades: ${CRM.ilegiveis.join(", ")}.` : "");
  // grava, relê a lista e redesenha; devolve a mensagem de erro (vazia se deu certo)
  async function gravar(rota, corpo) {
    let erro = "";
    try { await crmApi(rota, corpo); } catch (e) { erro = e.message; if (e.status !== 409) return erro; }
    try { CRM = await crmApi(); if (minha === NAVEGACAO) { desenhar(); falhasLeitura(); } } catch (e) { erro = erro || `Gravado, mas a lista não recarregou: ${e.message}`; }
    return erro;
  }
  desenhar();
  falhasLeitura();

  document.getElementById("crm-nova").addEventListener("click", () => crmFormulario(null, gravar));
  // a lista de clientes vem da Addepar e pode demorar: a tela abre antes e recebe os códigos depois (sem ela, dá para digitar o código)
  if (!CRM_CODIGOS.length) apiCarteiras("/api/carteiras/clientes").then((d) => {
    CRM_CODIGOS = (d.clientes || []).map((c) => c.codigo);
    if (minha !== NAVEGACAO) return;
    const s = app.querySelector("[data-f=cliente]");
    if (s) s.innerHTML = crmOpcoes(opClientes(), F.cliente);
    if (secao === "clientes") desenhar();
  }).catch(() => aviso("A lista de clientes da Addepar não carregou. O CRM funciona, e o código do cliente pode ser digitado."));
  app.querySelector(".crm-filtros")?.addEventListener("input", (ev) => { CRM_FILTRO[ev.target.dataset.f] = ev.target.value; desenhar(); });
  const corpo = document.getElementById("crm-corpo");
  corpo.addEventListener("click", async (ev) => {
    const ed = ev.target.closest("[data-editar]"), tirar = ev.target.closest("[data-tirar]"), novo = ev.target.closest("[data-novo-cliente]");
    const barra = ev.target.closest("[data-ir]");
    if (barra) { if (barra.dataset.filtro) CRM_FILTRO[barra.dataset.filtro] = barra.dataset.valor; location.hash = `#/crm/${barra.dataset.ir}`; }
    if (novo) crmFormulario(null, gravar, { cliente: novo.dataset.novoCliente });
    if (ed) crmFormulario(CRM.atividades.find((a) => a.id === ed.dataset.editar), gravar);
    if (tirar) aviso(await gravar("/cadastro", { cadastro: tirar.dataset.cadastro, remover: tirar.dataset.tirar }));
  });
  corpo.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const f = ev.target, nome = f.elements.nome.value;
    aviso(await gravar("/cadastro", { cadastro: f.dataset.cadastro, ...(f.dataset.de ? { renomear: f.dataset.de, para: nome } : { adicionar: nome }) }));
  });
  let arrastado = null, origem = "";
  const soltar = () => corpo.querySelectorAll(".alvo").forEach((c) => c.classList.remove("alvo"));
  corpo.addEventListener("dragstart", (ev) => {
    const c = ev.target.closest?.(".crm-cartao");
    if (!c) return;
    arrastado = c.dataset.id; origem = c.dataset.origem; ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", arrastado);
  });
  corpo.addEventListener("dragend", () => { arrastado = null; soltar(); });
  corpo.addEventListener("dragover", (ev) => {
    const c = ev.target.closest(".crm-coluna");
    if (!c || !arrastado || !c.dataset.campo) return;
    ev.preventDefault(); soltar(); c.classList.add("alvo");
  });
  corpo.addEventListener("drop", async (ev) => {
    const c = ev.target.closest(".crm-coluna"), a = CRM.atividades.find((x) => x.id === arrastado);
    soltar();
    if (!c || !a || !c.dataset.campo) return;
    ev.preventDefault();
    const { campo, valor } = c.dataset;
    if (origem === valor) return;
    // no quadro por responsável, troca só a pessoa da coluna de origem: os outros responsáveis continuam
    const novo = campo !== "responsaveis" ? valor : valor ? [...a.responsaveis.filter((n) => n !== origem && n !== valor), valor] : [];
    const erro = await gravar("/atividade", { id: a.id, base: a.atualizado_em, campos: { [campo]: novo } });
    if (erro) aviso(erro);
  });
}

const crmItem = (i) => `<div class="crm-item"><input type="checkbox" aria-label="Feito" ${i.feito ? "checked" : ""}><input type="text" maxlength="500" aria-label="Item da checklist" value="${esc(i.texto)}"><button type="button" class="botao-remover" data-item-tirar aria-label="Remover item">✕</button></div>`;

function crmFormulario(a, gravar, inicial = {}) {
  const m = document.getElementById("modal"), v = a || { titulo: "", responsaveis: [], checklist: [], cliente: "", tipo: "", prioridade: "media", prazo: "", status: "a_fazer", observacoes: "", ...inicial };
  m.innerHTML = `<div class="modal-caixa" role="dialog" aria-modal="true" aria-labelledby="crm-form-titulo">
    <div class="modal-topo"><h1 id="crm-form-titulo">${a ? "Editar atividade" : "Nova atividade"}</h1><button type="button" data-fechar aria-label="Fechar">✕</button></div>
    <form class="crm-form">
      <label class="crm-largo">Atividade<input name="titulo" maxlength="200" required value="${esc(v.titulo)}"></label>
      <fieldset class="crm-largo crm-pessoas"><legend>Responsáveis</legend>
        ${crmPessoas().map((n) => `<label class="marcar"><input type="checkbox" name="resp" value="${esc(n)}" ${v.responsaveis.includes(n) ? "checked" : ""}>${esc(n)}</label>`).join("")}
        <input name="respNovo" maxlength="120" placeholder="Outra pessoa (entra no cadastro)" aria-label="Outra pessoa"></fieldset>
      <label>Cliente<input name="cliente" maxlength="120" list="crm-clientes" placeholder="WM001 ou Addepar" value="${esc(v.cliente)}"><datalist id="crm-clientes">${crmClientes().map((c) => `<option value="${esc(c)}">${esc(crmNomeCliente(c))}</option>`).join("")}</datalist></label>
      <label>Tipo de demanda<select name="tipo">${crmOpcoes([["", "Sem tipo"], ...crmTipos().map((n) => [n, n])], v.tipo)}</select><input name="tipoNovo" maxlength="60" placeholder="ou escreva um tipo novo" aria-label="Tipo novo"></label>
      <label>Prazo<input name="prazo" type="date" value="${esc(v.prazo)}"></label>
      <label>Andamento<select name="status">${crmOpcoes(CRM_STATUS, v.status)}</select></label>
      <label>Prioridade<select name="prioridade">${crmOpcoes(CRM_PRIORIDADES, v.prioridade)}</select></label>
      <fieldset class="crm-largo crm-check"><legend>Checklist</legend><div class="crm-itens">${v.checklist.map(crmItem).join("")}</div>
        <button type="button" class="botao-remover" data-item-novo>+ Item</button></fieldset>
      <label class="crm-largo">Observações<textarea name="observacoes" rows="4" maxlength="4000">${esc(v.observacoes)}</textarea></label>
      <p class="erro crm-largo" role="alert" hidden></p>
      <div class="crm-largo crm-acoes"><button class="botao">Salvar</button>${a ? `<button type="button" class="botao-remover" data-excluir>Excluir</button>` : ""}
        ${a ? `<span class="nota">Alterada por ${esc(a.atualizado_por)} em ${new Date(a.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>` : ""}</div>
    </form></div>`;
  m.hidden = false;
  const form = m.querySelector("form"), botoes = form.querySelectorAll("button");
  form.elements.titulo.focus();
  async function enviar(rota, corpo) {
    botoes.forEach((b) => { b.disabled = true; });
    const erro = await gravar(rota, corpo);
    if (!form.isConnected) return;
    if (!erro) return fecharModal();
    botoes.forEach((b) => { b.disabled = false; });
    const p = form.querySelector(".erro");
    p.textContent = erro; p.hidden = false;
  }
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    enviar("/atividade", { ...(a ? { id: a.id, base: a.atualizado_em } : {}), campos: campos() });
  });
  function campos() {
    const { resp, respNovo, tipoNovo, ...c } = Object.fromEntries(new FormData(form));
    c.responsaveis = [...new FormData(form).getAll("resp"), respNovo.trim()].filter(Boolean);
    if (tipoNovo.trim()) c.tipo = tipoNovo.trim();
    c.checklist = [...form.querySelectorAll(".crm-item")].map((el) => { const [f, t] = el.querySelectorAll("input"); return { feito: f.checked, texto: t.value }; });
    return c;
  }
  const itens = form.querySelector(".crm-itens");
  const itemNovo = () => { itens.insertAdjacentHTML("beforeend", crmItem({ texto: "", feito: false })); itens.lastElementChild.querySelector("[type=text]").focus(); };
  form.querySelector("[data-item-novo]").addEventListener("click", itemNovo);
  itens.addEventListener("click", (ev) => ev.target.closest("[data-item-tirar]")?.parentElement.remove());
  itens.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.type === "text") { ev.preventDefault(); itemNovo(); } });
  const ex = form.querySelector("[data-excluir]");
  if (ex) ex.addEventListener("click", () => {  // dois cliques: o primeiro só pede a confirmação
    if (!ex.dataset.certeza) { ex.dataset.certeza = "1"; ex.textContent = "Confirmar exclusão"; return; }
    enviar("/excluir", { id: a.id, base: a.atualizado_em });
  });
}
