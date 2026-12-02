"use strict";

/* ============ utilidades ============ */
const COR = {
  // Design by 4UM: verde #8CC63F, preto #1A1A1A, cinza #9D9D9D e a escala verde; vermelho só para valor negativo
  // tema escuro do 4UM Intelligence: a série "preta" virou o tom claro (#EDEFE9) e eixos/grades os cinzas do Intel
  ambar: "#8CC63F", verde: "#5E9021", vermelho: "#F0876A", azul: "#EDEFE9", ciano: "#7A8177",
  roxo: "#9D9D9D", cinza: "#6E7268", eixo: "#8B8F84", texto: "#D5D8CF", borda: "#2E3229", grade: "#24271F",
};
const PALETA_DATAS = ["#8CC63F", "#EDEFE9", "#9D9D9D", "#5E9021", "#7A8177", "#C3E29B"];
// tema escuro do 4UM Intelligence aplicado a todos os gráficos (vale onde o gráfico não define a própria cor)
if (window.echarts) {
  const eixoIntel = { axisLabel: { color: "#8B8F84" }, axisLine: { lineStyle: { color: "#2E3229" } }, axisTick: { lineStyle: { color: "#2E3229" } },
    splitLine: { lineStyle: { color: "#24271F" } }, nameTextStyle: { color: "#8B8F84" } };
  echarts.registerTheme("intel", {
    backgroundColor: "transparent", textStyle: { color: "#D5D8CF" },
    title: { textStyle: { color: "#EDEFE9" }, subtextStyle: { color: "#8B8F84" } },
    legend: { textStyle: { color: "#D5D8CF" }, pageTextStyle: { color: "#8B8F84" }, pageIconColor: "#A6D468", pageIconInactiveColor: "#2E3229" },
    tooltip: { backgroundColor: "#1E211B", borderColor: "#2E3229", textStyle: { color: "#EDEFE9" }, extraCssText: "box-shadow: 0 8px 24px rgba(0,0,0,.6); border-radius: 8px;" },
    categoryAxis: eixoIntel, valueAxis: eixoIntel, timeAxis: eixoIntel, logAxis: eixoIntel,
    dataZoom: { borderColor: "#2E3229", textStyle: { color: "#8B8F84" }, fillerColor: "rgba(140,198,63,.18)", handleStyle: { color: "#8B8F84" } },
    visualMap: { textStyle: { color: "#8B8F84" } },
  });
  const initOriginal = echarts.init;
  echarts.init = (el, tema, opcoes) => initOriginal(el, tema || "intel", opcoes);
}
const cache = {};
const graficos = [];
let app = document.getElementById("app");  // let: abas que juntam duas páginas desenham a segunda dentro da primeira (juntarPaginas)

const ARQUIVOS_PAGINA = new Set();  // arquivos de dados usados pela tela aberta (para o ⓘ dizer de onde vem cada gráfico)
async function dados(caminho) {
  if (caminho !== "dados/atualizacoes.json") ARQUIVOS_PAGINA.add(caminho);
  if (!cache[caminho]) {
    // uma segunda tentativa (o app local pode estar regravando o arquivo); a falha não fica guardada no cache
    const ler = () => fetch(caminho, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
      return r.json();
    });
    cache[caminho] = ler().catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(ler))
      .catch((e) => { delete cache[caminho]; throw e; });
  }
  return cache[caminho];
}

const num = (v, casas = 1) =>
  v == null || !isFinite(v) ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

let MOEDA = "R$";  // as páginas das empresas do Mundo trocam para US$ (volta a R$ a cada navegação)
function reais(v, casas = 1) {
  if (v == null || !isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e12) return `${MOEDA} ${num(v / 1e12, casas)} tri`;
  if (a >= 1e9) return `${MOEDA} ${num(v / 1e9, casas)} bi`;
  if (a >= 1e6) return `${MOEDA} ${num(v / 1e6, casas)} mi`;
  if (a >= 1e3) return `${MOEDA} ${num(v / 1e3, casas)} mil`;
  return `${MOEDA} ${num(v, 2)}`;
}
const pct = (v, casas = 1) => (v == null || !isFinite(v) ? "—" : `${num(v * 100, casas)}%`);
const pctPronto = (v, casas = 2) => (v == null || !isFinite(v) ? "—" : `${num(v, casas)}%`);
// Quantidades (casas vendidas, anúncios, licenças): 282,4 mil; 1,5 mi
function qtd(v, casas = 1) {
  if (v == null || !isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e6) return `${num(v / 1e6, casas)} mi`;
  if (a >= 1e4) return `${num(v / 1e3, casas)} mil`;
  return num(v, 0);
}
const vezes = (v) => (v == null || !isFinite(v) ? "—" : `${num(v, 2)}x`);
const classeSinal = (v) => (v == null ? "" : v >= 0 ? "pos" : "neg");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dataBR = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function rotuloPeriodo(iso, visao, mesFim = 12) {
  const [a, m] = iso.split("-").map(Number);
  if (visao === "anual") return mesFim === 12 ? String(a) : `${MESES[m - 1]}/${String(a).slice(2)}`;
  return `${MESES[m - 1]}/${String(a).slice(2)}`;
}

// Régua de datas do Painel (barra de cima): vale para todos os gráficos com eixo de datas da página aberta
let PERIODO_ATIVO = false;      // a página aberta é do Painel (tem a régua)
let AO_MUDAR_PERIODO = null;    // páginas que recortam os dados pelo período (Gráficos) redesenham por conta própria
const zoomPeriodo = (inicioTempo) => (PERIODO_ATIVO
  ? { startValue: JANELA_COMITE.ini, ...(JANELA_COMITE.fim ? { endValue: JANELA_COMITE.fim } : {}) }
  : { startValue: inicioTempo });
// troca de período: a página é redesenhada no período novo, no mesmo ponto da rolagem
async function aplicarPeriodo() {
  if (AO_MUDAR_PERIODO) return AO_MUDAR_PERIODO();
  const y = window.scrollY;
  await rotear();
  window.scrollTo(0, y);
}

function limparGraficos() {
  while (graficos.length) graficos.pop().dispose();
}
window.addEventListener("resize", () => graficos.forEach((g) => g.resize()));

/* ============ gráficos ============ */
// Escala compacta dos eixos: 250 mil, 1,5 mi, 2 bi, 1,2 tri; abaixo de mil, até 2 casas sem zeros à direita (0,5; 10; 12,25)
function compacto(v, apartir = 1e3) {
  if (v == null || !isFinite(v)) return "—";
  const f = (x) => x.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const a = Math.abs(v);
  if (a >= 1e12) return `${f(v / 1e12)} tri`;
  if (a >= 1e9) return `${f(v / 1e9)} bi`;
  if (a >= 1e6) return `${f(v / 1e6)} mi`;
  if (a >= apartir) return `${f(v / 1e3)} mil`;
  return f(v);
}
// unidade em que a série já vem, lida do parêntese do título: "(mil)", "(US$ bi constantes)", "(R$ milhões)" → multiplica antes de abreviar
const escalaDoTitulo = (t) => {
  const u = ((String(t || "").match(/\(([^)]*)\)/) || [])[1] || "").toLowerCase();
  return /\b(tri|trilhões)\b/.test(u) ? 1e12 : /\b(bi|bilhões)\b/.test(u) ? 1e9 : /\b(mi|milhões)\b/.test(u) ? 1e6 : /\bmil\b/.test(u) ? 1e3 : 1;
};
function eixoValor(tipo, posicao, escala = 1) {
  const fmt = {
    reais: (v) => compacto(v * escala),
    pct: (v) => `${num(v * 100, 0)}%`,
    pctPronto: (v) => `${num(v, 1)}%`,
    pp: (v) => `${num(v, 1)} p.p.`,
    vezes: (v) => `${num(v, 1)}x`,
    preco: (v) => compacto(v * escala, 1e4),  // preços e índices: até 9.999 sem abreviar
    numero: (v) => compacto(v * escala),
    qtd: (v) => compacto(v * escala),
  }[tipo];
  return {
    type: "value", position: posicao,
    axisLabel: { color: COR.eixo, formatter: fmt, fontFamily: "Montserrat" },
    splitLine: { show: posicao === "left", lineStyle: { color: COR.grade } },
    axisLine: { show: true, lineStyle: { color: COR.borda } }, scale: tipo !== "reais" && tipo !== "qtd",
  };
}

function formatar(tipo, v, escala = 1) {
  if (escala !== 1 && (tipo === "numero" || tipo === "qtd") && v != null && isFinite(v)) return compacto(v * escala);
  return { reais: reais, pct: pct, pctPronto: pctPronto, pp: (x) => (x == null || !isFinite(x) ? "—" : `${num(x, 2)} p.p.`), vezes: vezes,
    preco: (x) => num(x, 2), numero: (x) => (x != null && Math.abs(x) >= 1e6 ? compacto(x) : num(x, x != null && Math.abs(x) >= 1e3 ? 0 : 2)), qtd: (x) => qtd(x) }[tipo](v);
}

/**
 * series: [{nome, valores, tipo:"bar"|"line", eixo:"esq"|"dir", cor}]
 * eixoEsq/eixoDir: "reais" | "pct" | "pctPronto" | "pp" | "vezes" | "preco" | "numero"
 */
// Opções de série (médias móveis de 3 e 12 meses e variação em 12 meses em p.p. ou %) sobre o histórico todo; linhas de
// referência (metas, médias, desvios: ref) saem com a variação e não ganham média móvel. Usado em todos os gráficos de datas.
function transformarSeries(series, eixo, dir, o) {
  if (o.varia) {
    series = series.filter((x) => !x.ref).map((x) => ({ ...x, valores: variacao12(x.valores, o.varia), pilha: undefined, area: false }));
    eixo = o.varia === "pp" ? (eixo === "pctPronto" ? "pp" : "numero") : "pctPronto";
    if (dir) dir = o.varia === "pp" ? (dir === "pctPronto" ? "pp" : "numero") : "pctPronto";
  }
  const mms = [o.mm3 && 3, o.mm12 && 12].filter(Boolean);
  if (mms.length) {
    series = [...series, ...series.filter((x) => !x.ref).flatMap((x) => mms.map((n) => ({ nome: `${x.nome} · MM ${n}m`, valores: mediaMovelMeses(x.valores, n),
      tipo: "line", eixo: x.eixo, cor: x.tipo === "bar" || x.tipo === undefined ? (n === 3 ? COR.azul : COR.vermelho) : x.cor, tracejado: n === 3, pontilhado: n === 12 })))];
  }
  return { series, eixo, dir, mms };
}
// Gráficos de datas desenhados fora das listas do Comitê ganham os mesmos botões (MM 3m, MM 12m, Δ 12m p.p., Δ 12m %):
// o grafico() guarda as opções originais no elemento e redesenha com as séries transformadas
const pares = (v) => Array.isArray(v) && v.every((p) => Array.isArray(p));
function botoesOpcoesTempo(el) {
  const painel = el.closest(".painel");
  if (!painel || painel.querySelector(".janela-graf, .opcoes-tempo")) return;
  const o = el.__estado || {};
  const html = `<div class="janela-graf opcoes-tempo"><div class="seletor opcoes-graf">${OPCOES_BOTOES.map(([k, r, dica]) =>
    `<button data-ot="${k}" title="${dica}" class="${(k === "pp" || k === "pct" ? o.varia === k : o[k]) ? "ativo" : ""}">${r}</button>`).join("")}</div></div>`;
  const titulo = painel.querySelector(":scope > .cabecalho") || painel.querySelector(":scope > h2");
  if (titulo) titulo.insertAdjacentHTML("afterend", html); else painel.insertAdjacentHTML("afterbegin", html);
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest(".opcoes-tempo button[data-ot]"); if (!b) return;
  const painel = b.closest(".painel"), k = b.dataset.ot;
  painel.querySelectorAll(".grafico").forEach((el) => {
    if (!el.__base) return;
    const o = el.__estado || (el.__estado = { mm3: false, mm12: false, varia: "" });
    if (k === "pp" || k === "pct") o.varia = o.varia === k ? "" : k; else o[k] = !o[k];
    const velho = echarts.getInstanceByDom(el);
    if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
    grafico(el, el.__base);
  });
  const o = (painel.querySelector(".grafico") || {}).__estado || {};
  painel.querySelectorAll(".opcoes-tempo button").forEach((x) => x.classList.toggle("ativo", !!(x.dataset.ot === "pp" || x.dataset.ot === "pct" ? o.varia === x.dataset.ot : o[x.dataset.ot])));
});

function grafico(el, opcoes) {
  // gráfico de datas com séries em pares [data, valor]: guarda as opções e aplica as médias/variação escolhidas no painel
  if (opcoes.xTempo && opcoes.series && opcoes.series.length && opcoes.series.every((s) => pares(s.valores))) {
    el.__base = opcoes;
    const o = el.__estado;
    if (o && (o.mm3 || o.mm12 || o.varia)) {
      const t = transformarSeries(opcoes.series, opcoes.eixoEsq || "reais", opcoes.eixoDir || null, o);
      opcoes = { ...opcoes, series: t.series.filter((x) => x.valores.length), eixoEsq: t.eixo, eixoDir: t.dir };
    }
    setTimeout(() => botoesOpcoesTempo(el), 0);  // o painel pode ainda não estar no lugar
  }
  return graficoBase(el, opcoes);
}
function graficoBase(el, { rotulos, series, eixoEsq = "reais", eixoDir = null, xTempo = false, xNome = null, degrau = false,
  janela = 24, inicioTempo = null, deslizante = false, limitesEsq = null, escala = null }) {
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g);
  // unidade da série pelo título do painel ("(mil)", "(US$ bi)"): o eixo esquerdo abrevia o valor já na unidade certa
  if (escala == null) { const h = el.closest(".painel")?.querySelector("h2"); escala = escalaDoTitulo(h ? h.firstChild?.textContent : ""); }
  const eixosY = [{ ...eixoValor(eixoEsq, "left", escala), ...(limitesEsq ? { min: limitesEsq[0], max: limitesEsq[1], scale: false } : {}) }];
  if (eixoDir) eixosY.push(eixoValor(eixoDir, "right"));
  // só barras num eixo de datas: as datas viram categorias, sem os vãos entre uma data e a seguinte
  let datasBarra = null;
  if (xTempo && series.length && series.every((s) => (s.tipo || "bar") === "bar")) {
    const iso = (d) => (typeof d === "string" ? d : new Date(d).toISOString()).slice(0, 10);
    datasBarra = [...new Set(series.flatMap((s) => s.valores.map((p) => iso(p[0]))))].sort();
    series = series.map((s) => { const m = new Map(s.valores.map((p) => [iso(p[0]), p[1]])); return { ...s, valores: datasBarra.map((d) => m.get(d) ?? null) }; });
  }
  const diario = datasBarra && datasBarra.length > 1 && (new Date(datasBarra.at(-1)) - new Date(datasBarra[0])) / 864e5 / datasBarra.length < 20;
  // janela em datas (startValue/endValue) convertida para as posições das categorias
  const zoom = (z) => {
    if (!datasBarra) return z;
    const ini = z.startValue ? datasBarra.findIndex((d) => d >= z.startValue) : 0;
    const fim = z.endValue ? datasBarra.findLastIndex((d) => d <= z.endValue) : datasBarra.length - 1;
    return { startValue: Math.max(0, ini), endValue: fim < 0 ? datasBarra.length - 1 : fim };
  };
  g.setOption({
    backgroundColor: "transparent",
    textStyle: { fontFamily: "Montserrat" },
    grid: { left: 64, right: eixoDir ? 64 : 24, top: 36, bottom: deslizante ? 70 : 48 },
    legend: { top: 0, type: "scroll", textStyle: { color: COR.texto, fontSize: 11 }, itemHeight: 8, itemGap: 14, pageTextStyle: { color: COR.eixo } },
    tooltip: {
      trigger: "axis", backgroundColor: "#1E211B", borderColor: COR.borda, textStyle: { color: "#EDEFE9", fontSize: 12 }, extraCssText: "box-shadow: 0 8px 24px rgba(0,0,0,.6); border-radius: 6px;",
      valueFormatter: undefined,
      formatter: (itens) => {
        const cab = datasBarra ? dataBR(itens[0].axisValue) : xTempo ? dataBR(new Date(itens[0].axisValue).toISOString().slice(0, 10)) : itens[0].axisValueLabel;
        // do maior para o menor valor; sem valor no ponto, no fim
        const valorDe = (i) => { const v = Array.isArray(i.value) ? i.value[1] : i.value; return v == null || !isFinite(v) ? -Infinity : Number(v); };
        itens = [...itens].sort((a, b) => valorDe(b) - valorDe(a));
        return [cab, ...itens.map((i) => {
          const s = series[i.seriesIndex];
          const v = Array.isArray(i.value) ? i.value[1] : i.value;
          return `${i.marker} ${s.nome}: <b>${formatar(s.eixo === "dir" ? eixoDir : eixoEsq, v, s.eixo === "dir" ? 1 : escala)}</b>`;
        })].join("<br>");
      },
    },
    xAxis: datasBarra
      ? { type: "category", data: datasBarra, axisLabel: { color: COR.eixo, hideOverlap: true, formatter: (d) => (diario ? dataBR(d) : rotuloPeriodo(d, "mensal")) },
          axisLine: { lineStyle: { color: COR.borda } } }
      : xTempo
      ? { type: "time", axisLabel: { color: COR.eixo }, axisLine: { lineStyle: { color: COR.borda } }, splitLine: { show: false } }
      : xNome
        ? { type: "value", name: xNome, nameLocation: "middle", nameGap: 28, nameTextStyle: { color: COR.eixo }, axisLabel: { color: COR.eixo }, axisLine: { lineStyle: { color: COR.borda } }, splitLine: { show: false }, scale: true }
        : { type: "category", data: rotulos, axisLabel: { color: COR.eixo, hideOverlap: true }, axisLine: { lineStyle: { color: COR.borda } } },
    yAxis: eixosY,
    dataZoom: xTempo
      ? (inicioTempo ? [{ type: "inside", ...zoom(zoomPeriodo(inicioTempo)) },
        ...(deslizante ? [{ type: "slider", ...zoom(zoomPeriodo(inicioTempo)), height: 16, bottom: 30, borderColor: COR.borda, textStyle: { color: COR.eixo },
          fillerColor: "rgba(140,198,63,.20)", dataBackground: { lineStyle: { color: COR.eixo }, areaStyle: { color: "#24271F" } } }] : [])] : [])
      : rotulos && rotulos.length > janela && !xNome ? [{ type: "inside", start: Math.max(0, 100 - (janela / rotulos.length) * 100), end: 100 }] : [],
    series: series.map((s) => ({
      name: s.nome, type: s.tipo || "bar", data: s.valores, yAxisIndex: s.eixo === "dir" ? 1 : 0,
      itemStyle: { color: s.cor }, lineStyle: { color: s.cor, width: s.fina ? 1.5 : 2, type: s.pontilhado ? "dotted" : s.tracejado ? "dashed" : "solid" },
      symbol: s.tipo === "line" && !xTempo && s.valores.length < 40 ? "circle" : "none", symbolSize: 4,
      connectNulls: true, barMaxWidth: 28, step: degrau && s.tipo === "line" ? "end" : false, smooth: false, stack: s.pilha,
      ...(s.area ? { areaStyle: { color: s.cor, opacity: 0.85 }, lineStyle: { width: 0 } } : {}),
    })),
  });
  if (series.length >= MUITAS_SERIES) botaoTodasSeries(el);
  return g;
}

// Gráficos com muitas séries: botão ☑ para desmarcar todas (e escolher na legenda) ou marcar todas de novo
const MUITAS_SERIES = 6;
function botaoTodasSeries(el) {
  const painel = el.closest(".painel"), titulo = painel && painel.querySelector("h2");
  if (!titulo || painel.querySelector('[data-acao="todas"]')) return;
  let caixa = titulo.querySelector(".ferramentas");
  if (!caixa) { titulo.insertAdjacentHTML("beforeend", '<span class="ferramentas"></span>'); caixa = titulo.querySelector(".ferramentas"); }
  caixa.insertAdjacentHTML("afterbegin", '<button data-acao="todas" title="Desmarcar todas as séries (depois escolha na legenda) ou marcar todas de novo">☑</button>');
}
function alternarTodasSeries(painel) {
  painel.querySelectorAll(".grafico").forEach((el) => {
    const g = echarts.getInstanceByDom(el); if (!g) return;
    const op = g.getOption(), marcadas = (op.legend && op.legend[0] && op.legend[0].selected) || {};
    const todas = op.series.every((s) => marcadas[s.name] !== false);
    g.dispatchAction({ type: todas ? "legendInverseSelect" : "legendAllSelect" });
  });
}

/* ============ ferramentas dos painéis: explicativo, download e tela cheia ============ */
// Todo painel com gráfico ganha os botões ⤓ (CSV) e ⛶ (tela cheia); com data-info, também o ⓘ
function decorarPaineis(raiz = app) {
  raiz.querySelectorAll(".painel").forEach((p) => {
    if (p.dataset.decorado) return;
    const titulo = p.querySelector("h2");
    const temGrafico = p.querySelector(".grafico");
    const temInfo = p.dataset.info && window.EXPLICATIVOS && window.EXPLICATIVOS[p.dataset.info];
    if (!titulo || (!temGrafico && !temInfo)) return;
    p.dataset.decorado = "1";
    const botoes = [];
    if (temInfo) botoes.push(`<button data-acao="info" title="O que é e como é calculado">ⓘ</button>`);
    if (temGrafico) botoes.push(`<button data-acao="csv" title="Baixar a série histórica completa (CSV, abre no Excel)">⤓</button>`,
      `<button data-acao="tela" title="Tela cheia (Esc para sair)">⛶</button>`);
    const caixa = titulo.querySelector(".ferramentas");
    if (caixa) caixa.insertAdjacentHTML("beforeend", botoes.join(""));
    else titulo.insertAdjacentHTML("beforeend", `<span class="ferramentas">${botoes.join("")}</span>`);
  });
}

// Painel que fica sozinho na sua linha (numa grade de 2 colunas) ocupa a largura toda
function ajustarGrades(raiz = app) {
  raiz.querySelectorAll(".grade").forEach((g) => {
    if (g.matches(".grade-3, .grade-empilhada, .grade-noticias")) return;
    const itens = [...g.children].filter((el) => el.classList.contains("painel") && getComputedStyle(el).display !== "none");
    let aberto = null;  // painel na 1ª coluna esperando par
    itens.forEach((el) => {
      el.classList.remove("sozinho");
      if (el.classList.contains("largo")) { if (aberto) aberto.classList.add("sozinho"); aberto = null; return; }
      aberto = aberto ? null : el;
    });
    if (aberto) aberto.classList.add("sozinho");
  });
}

/* ============ Painel: gráficos de cada aba agrupados em subtópicos ============ */
// Cada aba do Painel (região › tema) mostra os gráficos em blocos por subtópico, todos abertos, na ordem do dado "duro"
// (PIB, preços, produção, emprego) para o "mole" (confiança, sondagens, expectativas). Dentro de cada bloco, as decomposições
// vêm primeiro. A classificação é pelo título do gráfico; o que não se encaixa vai para "Outros", no fim.
const SUBTOPICOS = {
  "Crescimento": ["PIB e contas nacionais", "Indicadores mensais de atividade", "Mercado de trabalho", "Setor imobiliário", "Confiança e sondagens", "Projeções"],
  "Inflação": ["Índice cheio e decomposição", "Grupos", "Núcleos", "Inflação ao produtor e IGPs", "Expectativas e inflação implícita"],
  "Emprego": ["Emprego e vagas", "Desemprego", "Salários e custo do trabalho", "Seguro-desemprego"],
  "Política monetária": ["Taxa básica e juro real", "Curva nominal", "Curva real", "Inflação implícita", "Inclinação e spreads", "Expectativas de juros", "Câmbio"],
  "Política fiscal": ["Resultado (primário e nominal)", "Receitas", "Despesas", "Dívida", "Expectativas"],
  "Crédito": ["Saldo e concessões", "Juros, spread e custo", "Inadimplência", "Endividamento das famílias", "Financiamento por instrumento", "Crédito corporativo (mercado de capitais)"],
  "Câmbio": ["Câmbio realizado", "Expectativas"],
  "Setor externo": ["Transações correntes", "Balança comercial", "Fluxo de investimento", "Reservas"],
  "Expectativas (Focus)": ["Resumo das revisões", "Por indicador"],
  "Renda variável": ["Índices e retornos", "Lucros", "Valuation e prêmio de risco", "Volatilidade"],
  "Mercados": ["Índices e retornos", "Volatilidade"],
};
const SUB_PAISES = "Comparação entre países", SUB_OUTROS = "Outros";
const DECOMPOSICAO = /decomposi|contribui/i;
function subtopico(regiao, tema, t) {
  const T = (re) => re.test(t);
  if (regiao === "Mundo" && T(/^Mapa dos países|\sx\s/i)) return SUB_PAISES;
  switch (tema) {
    case "Crescimento":
      if (T(/desemprego|caged|força de trabalho|informal|ocupad|empregad|rendimento|custo unitário do trabalho|payroll|vagas|sahm|mercado de trabalho/i)) return "Mercado de trabalho";
      if (T(/confian|sentimento|pesquisas industriais|ISM|PMI|antecedente/i)) return "Confiança e sondagens";
      if (T(/casas|imob|licenças de construção/i)) return "Setor imobiliário";
      if (T(/esperad|Focus|FOMC|expectativa/i)) return "Projeções";
      if (T(/IBC-Br|produção|veículos|motocicletas|tráfego|varejo|industrial|comércio exterior/i)) return "Indicadores mensais de atividade";
      if (T(/PIB|lucro/i)) return "PIB e contas nacionais";
      break;
    case "Inflação":
      if (T(/esperad|Focus|implícita|breakeven/i)) return "Expectativas e inflação implícita";
      if (T(/núcleo/i)) return "Núcleos";
      if (T(/PPI|IGP|INCC|produtor/i)) return "Inflação ao produtor e IGPs";
      if (T(/decomposi/i)) return "Índice cheio e decomposição";
      if (T(/grupo|segmento|alimenta|habitação|artigos|vestuário|transportes|saúde|despesas pessoais|educação|comunicação|serviços|energia|bens/i)) return "Grupos";
      if (T(/dólar/i)) break;
      return "Índice cheio e decomposição";
    case "Emprego": return T(/desemprego/i) ? "Desemprego" : "Emprego e vagas";
    case "Política monetária":  // inclui os gráficos de juros (curvas), que ficam nesta aba
      if (T(/^Sobre os dados/i)) break;
      if (T(/câmbio/i)) return "Câmbio";
      if (T(/esperad|Focus|FOMC/i)) return "Expectativas de juros";
      if (T(/implícita|breakeven/i)) return "Inflação implícita";
      if (T(/inclinação|diferença para/i)) return "Inclinação e spreads";
      if (T(/Fed Funds|BCE|básico|PBoC|Selic|ex-post|incerteza|juros? real no Brasil/i)) return "Taxa básica e juro real";
      if (T(/real|IPCA|TIPS/i)) return "Curva real";
      return "Curva nominal";
    case "Política fiscal":
      if (T(/esperad|Focus|questionário/i)) return "Expectativas";
      if (T(/dívida|endividamento|indexador|prazo médio|duration|tesouro direto/i)) return "Dívida";
      if (T(/receita e despesa|resultado|déficit|juros nominais|caminho do dinheiro/i)) return "Resultado (primário e nominal)";
      if (T(/receit|arrecada|imposto|dividendos|tributo/i)) return "Receitas";
      if (T(/despesa|subsíd|juros a|obrigatórias|investimento do governo/i)) return "Despesas";
      break;
    case "Crédito":
      if (T(/inadimpl|atraso/i)) return "Inadimplência";
      if (T(/IDEX|high yield|grau de investimento|spreads? de crédito|yield to worst|retornos e yields|rating/i)) return "Crédito corporativo (mercado de capitais)";
      if (T(/comprometimento|famílias/i)) return "Endividamento das famílias";
      if (T(/financiamento/i)) return "Financiamento por instrumento";
      if (T(/juros|spread|custo|ICC/i)) return "Juros, spread e custo";
      return "Saldo e concessões";
    case "Câmbio": return T(/esperad|Focus/i) ? "Expectativas" : "Câmbio realizado";
    case "Setor externo":
      if (T(/reservas/i)) return "Reservas";
      if (T(/transações/i)) return "Transações correntes";
      if (T(/investimento|IDP/i)) return "Fluxo de investimento";
      return "Balança comercial";
    case "Expectativas (Focus)": return T(/mapa/i) ? "Resumo das revisões" : "Por indicador";
    case "Renda variável": case "Mercados":
      if (T(/VIX|volatil/i)) return "Volatilidade";
      if (T(/preço\/lucro|prêmio/i)) return "Valuation e prêmio de risco";
      if (T(/lucro/i)) return "Lucros";
      return "Índices e retornos";
    case "Projeções do FMI": return "Crescimento do PIB por país";
    default: break;
  }
  return SUB_OUTROS;
}
const tituloPainel = (p) => {
  const h = p.querySelector("h2");
  return h ? [...h.childNodes].filter((n) => !(n.classList && n.classList.contains("ferramentas"))).map((n) => n.textContent).join("").trim() : "";
};
// junta os painéis das grades da página num bloco #subtopicos; quando uma lista é redesenhada (troca de período),
// os painéis novos substituem os antigos de mesmo título
function organizarPainel() {
  if (!PERIODO_ATIVO) return;
  const pos = posicaoPainel(location.hash);
  if (!pos.n) return;
  const regiao = (PAINEL().find(([l]) => l === pos.l) || [])[1], tema = pos.n;
  const raiz = document.getElementById("app");  // `app` pode estar apontando para a página embutida (juntarPaginas)
  const fora = (p) => !p.closest("#subtopicos") && !p.parentElement.closest(".painel");
  // chave do painel: gráfico ou tabela + título sem unidade (ex.: "Taxa de desemprego" = "Taxa de desemprego (%)")
  const chave = (p) => `${p.querySelector(".grafico") || p.dataset.i != null ? "g" : "t"}:${tituloPainel(p).toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9à-ú]+/g, " ").trim()}`;
  const grades = [...raiz.querySelectorAll(".grade")].filter((g) => !g.closest("#subtopicos"));
  const candidatos = [...raiz.querySelectorAll(".grade > .painel")].filter(fora);
  if (!candidatos.length) return;
  // origem = grade onde o painel nasceu: um painel redesenhado na mesma grade (troca de período) substitui o antigo;
  // o mesmo gráfico vindo da outra página juntada (juntarPaginas) é repetido e sai
  candidatos.forEach((p) => { if (!p.dataset.origem) p.dataset.origem = p.parentElement.id || `grade-${grades.indexOf(p.parentElement)}`; });
  const substitui = new Set(candidatos.map((p) => `${p.dataset.origem}|${chave(p)}`));
  let caixa = document.getElementById("subtopicos");
  if (!caixa) {
    caixa = document.createElement("div"); caixa.id = "subtopicos";
    candidatos[0].parentElement.before(caixa);
  }
  const antigos = [...caixa.querySelectorAll(".grade > .painel")].filter((p) => !substitui.has(`${p.dataset.origem}|${chave(p)}`));
  const vistos = new Set(antigos.map(chave));
  const novos = candidatos.filter((p) => { const k = chave(p); if (!vistos.has(k)) { vistos.add(k); return true; } p.remove(); return false; });
  const ordem = [...(regiao === "Mundo" ? [SUB_PAISES] : []), ...(SUBTOPICOS[tema] || [])];
  // blocos começam fechados; os que a pessoa abriu continuam abertos quando a página se reorganiza (troca de período)
  const abertos = new Set([...caixa.querySelectorAll("details.subtopico[open]")].map((d) => d.dataset.nome));
  const grupos = new Map();
  [...antigos, ...novos].forEach((p) => {
    const s = subtopico(regiao, tema, tituloPainel(p));
    if (!grupos.has(s)) grupos.set(s, []);
    grupos.get(s).push(p);
  });
  const nomes = [...grupos.keys()].sort((a, b) => (a === SUB_OUTROS) - (b === SUB_OUTROS)
    || (ordem.indexOf(a) < 0 ? 99 : ordem.indexOf(a)) - (ordem.indexOf(b) < 0 ? 99 : ordem.indexOf(b)));
  // grade velha (painéis antigos substituídos ficam fora e são descartados)
  const blocos = nomes.map((s) => {
    const itens = grupos.get(s);
    const det = document.createElement("details");
    det.className = "subtopico"; det.dataset.nome = s; det.open = abertos.has(s);
    det.innerHTML = `<summary>${esc(s)} <span class="sub">· ${itens.length} gráfico${itens.length > 1 ? "s" : ""}</span></summary><div class="grade"></div>`;
    const grade = det.querySelector(".grade");
    // painel marcado como "topo" (o caminho do dinheiro, na Política fiscal) abre o bloco; depois as decomposições
    const topo = itens.filter((p) => p.dataset.topo), resto = itens.filter((p) => !p.dataset.topo), dec = resto.filter((p) => DECOMPOSICAO.test(tituloPainel(p)));
    [...topo, ...dec, ...resto.filter((p) => !dec.includes(p))].forEach((p) => grade.appendChild(p));
    // gráfico que estava num bloco fechado ganha o tamanho certo ao abrir
    det.addEventListener("toggle", () => { if (det.open) det.querySelectorAll(".grafico").forEach((el) => { const g = echarts.getInstanceByDom(el); if (g) g.resize(); }); });
    return det;
  });
  caixa.querySelectorAll(".grade > .painel").forEach((p) => { if (!blocos.some((b) => b.contains(p))) {
    p.querySelectorAll(".grafico").forEach((el) => { const g = echarts.getInstanceByDom(el); if (g) { graficos.splice(graficos.indexOf(g), 1); g.dispose(); } }); } });
  caixa.replaceChildren(...blocos);
  // grades de origem que ficaram vazias (e o título da seção delas) somem
  raiz.querySelectorAll(".grade").forEach((g) => {
    if (g.closest("#subtopicos") || g.closest(".painel") || g.children.length) return;
    g.hidden = true;
    const sec = g.closest(".secao-graf");
    if (sec && ![...sec.querySelectorAll(".grade")].some((x) => !x.hidden)) sec.hidden = true;
  });
}

function redimensionar(painel) {
  requestAnimationFrame(() => painel.querySelectorAll(".grafico").forEach((el) => { const g = echarts.getInstanceByDom(el); if (g) g.resize(); }));
}

function alternarTelaCheia(painel) {
  const ativo = painel.classList.toggle("tela-cheia");
  document.body.classList.toggle("sem-rolagem", ativo);
  const b = painel.querySelector('[data-acao="tela"]');
  if (b) b.textContent = ativo ? "✕" : "⛶";
  redimensionar(painel);
}

function fecharTelaCheia() {
  document.querySelectorAll(".painel.tela-cheia").forEach(alternarTelaCheia);
}

function nomeArquivo(texto) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").toLowerCase() || "serie";
}

// Exporta todas as séries do gráfico (histórico completo, não só a janela visível), separador ";" e vírgula decimal
function baixarCsv(painel) {
  const titulo = ((painel.querySelector("h2") || {}).firstChild || {}).textContent || "serie";
  const blocos = [];
  painel.querySelectorAll(".grafico").forEach((el) => {
    const g = echarts.getInstanceByDom(el);
    if (!g) return;
    const op = g.getOption(), eixo = op.xAxis ? op.xAxis[0] : { type: "category" };  // mapas não têm eixo: uma linha por região
    const series = op.series.filter((s) => s.data && s.data.length);
    const nomeX = !op.xAxis ? "Região" : eixo.type === "time" ? "Data" : eixo.type === "value" ? eixo.name || "x" : "Período";
    const linhas = new Map();
    series.forEach((s, j) => s.data.forEach((ponto, i) => {
      const par = Array.isArray(ponto) ? ponto : [eixo.data ? eixo.data[i] : ponto && ponto.name != null ? ponto.name : i, ponto && typeof ponto === "object" ? ponto.value : ponto];
      if (!linhas.has(par[0])) linhas.set(par[0], []);
      linhas.get(par[0])[j] = par[1];
    }));
    const chaves = [...linhas.keys()];
    if (eixo.type !== "category") chaves.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const fmt = (v) => (v == null || v === "" || !isFinite(v) ? "" : String(v).replace(".", ","));
    blocos.push([[nomeX, ...series.map((s) => s.name)].join(";"),
      ...chaves.map((x) => [typeof x === "number" ? fmt(x) : x, ...series.map((_, j) => fmt(linhas.get(x)[j]))].join(";"))].join("\r\n"));
  });
  if (!blocos.length) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + blocos.join("\r\n\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `${nomeArquivo(titulo.trim())}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Data mais recente com valor nos gráficos do painel (eixo de tempo); `mensal`/`trimestral` pelo espaçamento das datas
function dadoMaisRecente(painel) {
  let max = null;
  const datas = new Set(), pontos = [];
  painel.querySelectorAll(".grafico").forEach((el) => {
    const g = echarts.getInstanceByDom(el);
    if (!g) return;
    const op = g.getOption();
    const eixo = op.xAxis && op.xAxis[0];
    // eixo de tempo ([data, valor]) ou de categorias que são datas (rótulos AAAA-MM-DD)
    const rotulosData = eixo && eixo.type === "category" && (eixo.data || []).length && /^\d{4}-\d{2}-\d{2}/.test(String(eixo.data[eixo.data.length - 1]));
    if (!eixo || (eixo.type !== "time" && !rotulosData)) return;
    op.series.forEach((s) => (s.data || []).forEach((p0, i) => {
      const p = rotulosData ? [eixo.data[i], p0 && typeof p0 === "object" && !Array.isArray(p0) ? p0.value : p0] : p0;
      if (!Array.isArray(p) || p[1] == null || p[0] == null) return;
      const d = typeof p[0] === "number" ? new Date(p[0]).toISOString().slice(0, 10) : String(p[0]).slice(0, 10);
      datas.add(d);
      pontos.push([d, p[1]]);
      if (!max || d > max) max = d;
    }));
  });
  if (!max) return null;
  const valores = pontos.filter((p) => p[0] === max).map((p) => p[1]);
  const todas = [...datas];
  const dia1 = todas.length > 2 && todas.every((d) => d.slice(8, 10) === "01");
  const tri = dia1 && todas.every((d) => ["01", "04", "07", "10"].includes(d.slice(5, 7)));
  const mes = Number(max.slice(5, 7));
  const rotulo = tri ? `${Math.floor((mes - 1) / 3) + 1}º tri/${max.slice(0, 4)}` : dia1 ? `${MESES[mes - 1]}/${max.slice(0, 4)}` : dataBR(max);
  return { data: max, rotulo, valores };
}

// Se o arquivo tem uma série que termina na data `d` com um dos `valores` do gráfico (para saber de qual arquivo
// veio o gráfico quando dois arquivos da tela terminam na mesma data)
function contemSerie(obj, d, valores, nivel = 0) {
  if (!obj || typeof obj !== "object" || nivel > 6) return false;
  if (!Array.isArray(obj)) {
    const eixo = ["datas", "periodos"].find((e) => Array.isArray(obj[e]) && obj[e].length);
    if (eixo && String(obj[eixo][obj[eixo].length - 1]).slice(0, 10) === d) {
      const n = obj[eixo].length;
      const listas = Object.values(obj).flatMap((v) => (Array.isArray(v) ? [v] : v && typeof v === "object" ? Object.values(v).filter(Array.isArray) : []));
      // o gráfico pode mostrar o valor em outra escala (ex.: US$ milhões do arquivo × 1 milhão no gráfico)
      const igual = (a, x) => [1, 1e3, 1e6, 1e9, 100, 0.01].some((k) => Math.abs(a * k - x) <= 1e-6 * Math.max(1, Math.abs(x)));
      if (listas.some((l) => l.length === n && typeof l[n - 1] === "number" && valores.some((x) => igual(l[n - 1], x)))) return true;
    }
  }
  return Object.values(obj).some((v) => v && typeof v === "object" && contemSerie(v, d, valores, nivel + 1));
}

const ARQUIVO_POR_PREFIXO = [["externo_", "setor_externo.json"], ["credito_", "credito.json"], ["fiscal_", "macro.json"]];

// Gráficos sem eixo de datas (curvas de juros por prazo): arquivo de origem e data de referência da curva
const FONTE_CURVAS = { curva_di: "curva_di.json", di_ipca: "curva_di.json", tesouro_ipca: "tesouro.json", tesouro_pre: "tesouro.json",
  inflacao_implicita: "tesouro.json", ust_curva: "offshore.json", ust_real: "offshore.json", curva_euro: "offshore.json",
  fiscal_dpf_vencimentos: "fiscal.json" };
function referenciaDaCurva(j, chave) {
  if (!j) return null;
  if (chave === "fiscal_dpf_vencimentos") return (j.vencimentos_dpf || {}).data || null;
  if (j.data_base) return j.data_base;
  if (j.curvas && j.curvas.hoje) return j.curvas.hoje.data;
  const T = j.treasuries || {}, C = (j.bce || {}).curva || {};
  if (chave.startsWith("ust")) return ((T[chave === "ust_real" ? "real" : "nominal"] || {}).hoje || {}).data || null;
  return (C.hoje || {}).data || C.data || null;
}

// Data e hora no horário de Brasília (o pipeline grava em UTC ou com fuso; só a data quando não há hora)
function dataHoraCompleta(iso) {
  if (!iso) return "—";
  if (iso.length <= 10) return dataBR(iso);
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit" }).format(d).replace(",", " às");
}
// Etapa da atualização que gera cada arquivo (status.json registra se ela consultou a fonte com sucesso)
const etapaDoArquivo = (a) => (a.startsWith("tesouro") ? "tesouro" : a.startsWith("proventos/") ? "mercado"
  : a.startsWith("mundo_empresas") ? "empresas_mundo" : a.startsWith("fundos/") ? "fundos" : a.startsWith("estruturados/") ? "estruturados" : a.replace(/\.json$/, ""));

// Bloco "Atualização" do ⓘ: dado mais recente do gráfico, quando chegou ao site e quando a fonte foi verificada.
// Fora: demonstrativos e formulários (empresas e bancos), que mudam poucas vezes por ano.
async function blocoAtualizacao(painel) {
  if (!painel) return "";
  const naEmpresa = /^#\/(on|off)\/(empresa|banco)\//.test(location.hash);
  if (naEmpresa && !/cotac|provento/.test(painel.dataset.info || "")) return "";
  let ult = dadoMaisRecente(painel), arq = null, achado = null;
  const reg = await dados("dados/atualizacoes.json").catch(() => null);
  if (!ult) {
    const fonte = FONTE_CURVAS[painel.dataset.info];
    if (!fonte) return "";
    const ref = referenciaDaCurva(await dados(`dados/${fonte}`).catch(() => null), painel.dataset.info);
    ult = { data: ref, rotulo: ref ? dataBR(ref) : "—" };
    arq = fonte;
  } else {
    const usados = [...ARQUIVOS_PAGINA].map((c) => c.replace(/^dados\//, "")).filter((c) => reg && reg.chegadas[c]);
    const candidatos = usados.filter((a) => ult.data in reg.chegadas[a]);
    for (const a of candidatos) {
      if (candidatos.length === 1 || contemSerie(await dados(`dados/${a}`).catch(() => null), ult.data, ult.valores)) { achado = a; break; }
    }
    if (!achado && candidatos.length) {
      // gráfico com valores calculados (somas, acumulados): o arquivo sai do nome do explicativo; na dúvida, sem "chegou"
      const pref = (ARQUIVO_POR_PREFIXO.find(([p]) => (painel.dataset.info || "").startsWith(p)) || [])[1];
      achado = candidatos.includes(pref) ? pref : null;
    }
    arq = achado || (usados.length === 1 ? usados[0] : null);
  }
  let verificacao = "";
  if (arq) {
    const st = await dados("dados/status.json").catch(() => null);
    const etapa = etapaDoArquivo(arq);
    const info = st && st.etapas ? st.etapas[etapa] : null;
    const intradia = st && st.etapas ? st.etapas[`${etapa}_intradia`] : null;  // Tesouro e notícias: 3x por dia útil
    let quando = info && info.ok ? st.atualizado_em : null;
    if (intradia && intradia.ok && (!quando || new Date(intradia.em) > new Date(quando))) quando = intradia.em;
    if (quando) verificacao = `<li>Última verificação na fonte: <b>${dataHoraCompleta(quando)}</b></li>`;
    else if (info) verificacao = `<li>A fonte não respondeu na última atualização (${dataHoraCompleta(st.atualizado_em)}): o gráfico mostra o último dado recebido</li>`;
  }
  const chegou = achado && reg ? reg.chegadas[achado][ult.data] : undefined;
  const linhas = [`<li>Dado mais recente: <b>${ult.rotulo}</b></li>`];
  if (chegou !== undefined) linhas.push(`<li>Chegou ao site: <b>${chegou ? dataHoraCompleta(chegou) : `antes de ${dataBR(reg.desde.slice(0, 10))}`}</b></li>`);
  if (verificacao) linhas.push(verificacao);
  return `<h3>Atualização</h3><ul>${linhas.join("")}</ul>`;
}

async function abrirExplicativo(chave, painel = null) {
  const e = (window.EXPLICATIVOS || {})[chave];
  if (!e) return;
  const m = document.getElementById("modal");
  m.innerHTML = `<div class="modal-caixa" role="dialog" aria-modal="true" aria-label="${esc(e.titulo)}">
    <div class="modal-topo"><h2>${esc(e.titulo)}</h2><button data-fechar title="Fechar (Esc)">✕</button></div>
    <div class="resumo">${e.html}<div class="atualizacao"></div></div></div>`;
  m.hidden = false;
  const alvo = m.querySelector(".atualizacao");
  try { alvo.innerHTML = await blocoAtualizacao(painel); } catch (_) { /* sem o bloco, o explicativo continua */ }
}
function fecharModal() { document.getElementById("modal").hidden = true; }

app.addEventListener("click", (ev) => {
  const b = ev.target.closest(".ferramentas button");
  if (!b) return;
  ev.stopPropagation();
  const painel = b.closest(".painel");
  if (b.dataset.acao === "info") abrirExplicativo(painel.dataset.info, painel);
  else if (b.dataset.acao === "csv") baixarCsv(painel);
  else if (b.dataset.acao === "tela") alternarTelaCheia(painel);
  else if (b.dataset.acao === "todas") alternarTodasSeries(painel);
});
document.getElementById("modal").addEventListener("click", (ev) => {
  if (ev.target.id === "modal" || ev.target.closest("[data-fechar]")) fecharModal();
});
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { fecharModal(); fecharTelaCheia(); abrirMenu(false); } });

/* ============ busca / comando ============ */
let INDICE = [];
async function iniciarBusca() {
  INDICE = await dados("dados/empresas.json").catch(() => []);  // também usado pelas páginas de Empresas
  const entrada = document.getElementById("comando");
  const caixa = document.getElementById("sugestoes");
  if (!entrada || !caixa) return;  // a busca saiu do topo; volta sozinha se o campo for recolocado no index.html
  let sel = 0, achados = [];
  const normal = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  function mostrar() {
    const q = normal(entrada.value.trim());
    if (!q) { caixa.classList.remove("aberta"); return; }
    const nota = (e) => (e.tickers.some((t) => t === q) ? 0 : e.tickers.some((t) => t.startsWith(q)) ? 1 : normal(e.nome).startsWith(q) ? 2 : 3);
    achados = INDICE.filter((e) => e.tickers.some((t) => t.startsWith(q)) || normal(e.nome).includes(q))
      .sort((a, b) => nota(a) - nota(b) || a.nome.localeCompare(b.nome)).slice(0, 12);
    sel = 0;
    caixa.innerHTML = achados.map((e, i) =>
      `<div data-id="${esc(e.id)}" class="${i === 0 ? "sel" : ""}"><span>${esc(e.tickers.join(" / "))}</span><small>${esc(e.nome)}</small></div>`).join("");
    caixa.classList.toggle("aberta", achados.length > 0);
  }
  function ir(id) { entrada.value = ""; caixa.classList.remove("aberta"); location.hash = `#/on/empresa/${id}`; }
  entrada.addEventListener("input", mostrar);
  entrada.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      sel = (sel + (ev.key === "ArrowDown" ? 1 : -1) + achados.length) % Math.max(achados.length, 1);
      [...caixa.children].forEach((d, i) => d.classList.toggle("sel", i === sel));
    } else if (ev.key === "Enter" && achados[sel]) ir(achados[sel].id);
    else if (ev.key === "Escape") caixa.classList.remove("aberta");
  });
  caixa.addEventListener("mousedown", (ev) => { const d = ev.target.closest("[data-id]"); if (d) ir(d.dataset.id); });
  entrada.addEventListener("blur", () => setTimeout(() => caixa.classList.remove("aberta"), 150));
}

/* ============ roteamento ============ */
// Mesmas seções, na mesma ordem, nos dois lados: #/on/<seção>/<detalhe> e #/off/<seção>/<detalhe>
// Brasil e Mundo abrem em Notícias e agenda (a antiga página Início repetia o que vem nas seções); "noticias" fica como endereço
const SECOES = [["", "Notícias e agenda"], ["macro", "Macro"], ["juros", "Juros"], ["empresas", "Empresas"], ["downloads", "Downloads"]];
const ROTAS = {
  on: { banco: (p) => paginaBanco(p), "": () => irPara("#/cons/noticias/brasil"),
    noticias: (p) => irPara(p === "eleicoes" ? "#/cons/noticias/eleicoes" : "#/cons/noticias/brasil"), macro: paginaMacro, juros: paginaJuros, empresas: paginaEmpresas, empresa: paginaEmpresa, downloads: paginaDownloads },
  off: Object.fromEntries(SECOES.map(([k]) => [k, (p) => paginaOffshore(k, p)])),
};
// Consolidado abre em Notícias e agenda; "noticias" fica como endereço antigo
// Consolidado: Notícias e agenda + Gráficos (Países, EUA e Brasil por tema, com os gráficos do Comitê de Alocação);
// endereços antigos (Comitê, atividade, inflação, juros) abrem os Gráficos
const SECOES_CONS = [["", "Notícias e agenda"], ["graficos", "Gráficos"]];
// Notícias e agenda ficam no Consolidado, com abas Todas, Brasil, Mundo (e Eleições, quando ativas)
ROTAS.cons = { "": () => paginaNoticias("cons"),
  noticias: (p) => (p === "brasil" ? paginaNoticias("on") : p === "mundo" ? paginaNoticias("off") : p === "eleicoes" ? paginaEleicoes() : paginaNoticias("cons")),
  // Gráficos: EUA (recorte global) e Países ficam no Painel; o recorte do Brasil abre a aba equivalente do Brasil
  graficos: (p) => {
    const [tema = "crescimento", recorte = ""] = String(p || "").split("-");
    if (recorte === "paises" && tema === "juros") return irPara("#/off/juros/mundo");  // os juros dos países ficam na Política monetária do Mundo
    if (recorte === "paises" && tema !== "rv") return paginaGraficos(p);
    if (recorte === "local" && tema !== "rv") return irPara(`#/on/macro/${{ crescimento: "atividade", juros: "monetaria" }[tema] || tema}`);
    // os gráficos do Comitê (EUA · Panorama Global) ficam nos temas dos EUA
    if (recorte === "global") return irPara(`#/off/macro/eua/${{ crescimento: "atividade", juros: "monetaria" }[tema] || tema}`);
    return irPara(`#/cons/graficos/${tema === "rv" ? "crescimento" : tema}-paises`);
  }, comite: (p) => irPara(doComite(p)),
  atividade: () => irPara("#/cons/graficos/crescimento"), inflacao: () => irPara("#/cons/graficos/inflacao"), juros: () => irPara("#/cons/graficos/juros") };
ROTAS.off.noticias = () => irPara("#/cons/noticias/mundo");
ROTAS.off[""] = () => irPara("#/cons/noticias/mundo");
async function irPara(endereco) { location.replace(endereco); }  // endereço antigo -> novo (o hashchange abre a página)
ROTAS.off.empresas = () => paginaEmpresasMundo();
// Abas que juntam duas páginas: Juros fica dentro da Política monetária e Emprego dentro de Crescimento. A segunda página é
// desenhada logo abaixo da primeira, sem o cabeçalho dela; os gráficos das duas entram nos mesmos subtópicos (organizarPainel).
// Endereços antigos (Juros, Emprego) redirecionam.
async function juntarPaginas(principal, juros, levarCartoes = true) {
  await principal();
  const raiz = app, caixa = document.createElement("div");
  caixa.className = "pagina-embutida";
  raiz.appendChild(caixa);
  app = caixa;
  try { await juros(); } finally { app = raiz; }
  const cartoes = raiz.querySelector(".grade-cartoes");
  caixa.querySelectorAll(".grade-cartoes").forEach((g) => {
    if (levarCartoes && cartoes) {  // os cartões da segunda página sobem para a fileira de cartões da aba, sem repetir rótulo
      const rot = (c) => (c.querySelector(".rotulo") || c).textContent.trim();
      const tem = new Set([...cartoes.children].map(rot));
      [...g.children].forEach((c) => { if (!tem.has(rot(c))) cartoes.appendChild(c); });
    }
    g.remove();
  });
}
ROTAS.on.macro = (p) => (p === "expectativas" ? irPara("#/on/macro/monetaria") : p === "monetaria" ? juntarPaginas(() => paginaMacro("monetaria"), () => paginaJuros()) : paginaMacro(p));
ROTAS.on.juros = () => irPara("#/on/macro/monetaria");
// Mundo · Política monetária: juros básicos dos bancos centrais (BIS) + comparação de juros entre os países
ROTAS.off.juros = (p) => {
  if (p && p !== "mundo") return irPara(`#/off/macro/${p}/monetaria`);
  ABA_JUROS_OFF = "mundo";
  return juntarPaginas(() => paginaOffshore("juros"), () => paginaGraficos("juros-paises"), false);
};
// #/off/macro/<região>/<tema> (EUA, Europa, China); Global e Mercados ficam em Mundo
ROTAS.off.macro = (p) => {
  const tema = location.hash.split("/")[4];
  if (["eua", "euro", "china"].includes(p) && !tema) return irPara(`#/off/macro/${p}/atividade`);
  if (["eua", "euro", "china"].includes(p) && tema === "emprego") return irPara(`#/off/macro/${p}/atividade`);
  if (["eua", "euro", "china"].includes(p) && tema === "atividade")
    return juntarPaginas(() => paginaOffshore("macro", p, "atividade"), () => paginaOffshore("macro", p, "emprego"));
  if (["eua", "euro", "china"].includes(p) && tema === "monetaria")
    return juntarPaginas(() => paginaOffshore("macro", p, tema), () => { ABA_JUROS_OFF = p; return paginaOffshore("juros"); });
  return p ? paginaOffshore("macro", p, tema) : irPara("#/off/macro/eua/atividade");
};
ROTAS.off[""] = () => irPara("#/off/macro/eua/atividade");
ROTAS.off.empresa = (p) => paginaEmpresaMundo(p);
const ROTAS_ANTIGAS = { agenda: "noticias" };  // endereços de antes da divisão Onshore/Offshore

// A navegação fica só no menu lateral (o topo tem apenas a marca, que abre o menu, e a busca)
function desenharNav(lado, secao) {
  document.body.dataset.lado = lado || "";
  desenharMenuLateral(lado, secao);
  desenharSeletorLado(lado, secao);
}

// Painel em duas divisões só: região (Brasil, EUA, Europa, China e Mundo) e, dentro de cada uma, os temas sempre na mesma ordem
// (ORDEM_TEMAS: Crescimento com o emprego, Política fiscal, Crédito, Inflação, Política monetária com os juros, Câmbio, Setor externo...).
// Mundo = gráficos que comparam os países. Cada aba é um endereço próprio (dá para mandar o link).
const ORDEM_TEMAS = ["Crescimento", "Política fiscal", "Crédito", "Inflação", "Política monetária", "Câmbio", "Setor externo",
  "Expectativas (Focus)", "Renda variável", "Projeções do FMI", "Mercados"];
const emOrdem = (abas) => [...abas].sort(([a], [b]) => ORDEM_TEMAS.indexOf(a) - ORDEM_TEMAS.indexOf(b));
const ABAS_REGIAO_OFF = (r) => [["Crescimento", `#/off/macro/${r}/atividade`], ["Inflação", `#/off/macro/${r}/inflacao`],
  ["Política monetária", `#/off/macro/${r}/monetaria`]];
const PAINEL = () => [  // função: usa SUBS_MACRO, definido mais abaixo
  ["on", "Brasil", emOrdem(["atividade", "inflacao", "monetaria", "fiscal", "credito", "cambio", "externo"].map((k) =>
    [SUBS_MACRO.find(([s]) => s === k)[1], `#/on/macro/${k}`]))],
  ["eua", "EUA", emOrdem([...ABAS_REGIAO_OFF("eua"), ["Política fiscal", "#/off/macro/eua/fiscal"], ["Crédito", "#/off/macro/eua/credito"], ["Renda variável", "#/off/macro/eua/rv"]])],
  ["euro", "Europa", emOrdem(ABAS_REGIAO_OFF("euro"))],
  ["china", "China", emOrdem(ABAS_REGIAO_OFF("china"))],
  ["mundo", "Mundo", emOrdem([["Crescimento", "#/cons/graficos/crescimento-paises"], ["Inflação", "#/cons/graficos/inflacao-paises"],
    ["Política monetária", "#/off/juros/mundo"], ["Política fiscal", "#/cons/graficos/fiscal-paises"],
    ["Crédito", "#/cons/graficos/credito-paises"], ["Projeções do FMI", "#/off/macro/global"], ["Mercados", "#/off/macro/mercados"]])],
];
const NOME_REGIAO = { eua: "EUA", euro: "Europa", china: "China", mundo: "Mundo" };
const emPainel = (lado, secao) => ((lado === "on" || lado === "off") && ["macro", "juros", "downloads"].includes(secao)) || (lado === "cons" && secao === "graficos");
function posicaoPainel(hash) {
  for (const [l, , abas] of PAINEL()) for (const [n, h] of abas) if (hash === h || hash.startsWith(`${h}/`)) return { l, n, h };
  return { l: hash.startsWith("#/off") ? "mundo" : "on", n: null, h: null };
}
// barra do Painel (fica no topo ao rolar): região, régua de datas e Downloads; embaixo os temas da região
function desenharSeletorLado(lado, secao) {
  let caixa = document.getElementById("seletor-lado");
  if (!caixa) { caixa = document.createElement("div"); caixa.id = "seletor-lado"; app.before(caixa); }
  PERIODO_ATIVO = emPainel(lado, secao);
  caixa.hidden = !PERIODO_ATIVO;
  if (caixa.hidden) { caixa.innerHTML = ""; return; }
  caixa.style.top = `${(document.querySelector(".topo") || {}).offsetHeight || 0}px`;  // gruda logo abaixo do cabeçalho (também fixo)
  const pos = posicaoPainel(location.hash);
  if (secao !== "downloads") lembrar("painel:ultimo", location.hash);
  const [, , abas] = PAINEL().find(([l]) => l === pos.l);
  // cada região abre no mesmo tema em que se está (ex.: Inflação do Brasil -> Inflação dos EUA), senão no primeiro
  const destino = (a) => (a.find(([n]) => n === pos.n) || a[0])[1];
  caixa.innerHTML = `<div class="seletor seletor-lados">${PAINEL().map(([l, n, a]) => `<a href="${destino(a)}" class="${l === pos.l ? "ativo" : ""}">${n}</a>`).join("")}</div>
    ${reguaPeriodo("regua-painel", JANELA_COMITE)}
    <a class="botao" href="#/${pos.l === "on" ? "on" : "off"}/downloads">Downloads</a>
    <div class="abas abas-painel">${abas.map(([n, h]) => `<a href="${h}" class="${n === pos.n ? "ativo" : ""}">${n}</a>`).join("")}</div>`;
  ligarRegua(document.getElementById("regua-painel"), (j) => { JANELA_COMITE = j; lembrar("painel:periodo", JSON.stringify(j)); aplicarPeriodo(); });
}
// preferências do navegador (última aba do Painel e período da régua); sem armazenamento, nada muda
function lembrar(chave, valor) { try { localStorage.setItem(chave, valor); } catch { /* sem armazenamento */ } }
function lembrado(chave) { try { return localStorage.getItem(chave); } catch { return null; } }

/* ============ menu lateral: Gestão (Consolidado, Brasil e Mundo, com as seções de cada um) e Produtos ============ */
// Empresas (Brasil e Mundo) ficam em Produtos no menu; os endereços continuam #/on/empresas e #/off/empresas
const SECOES_GESTAO = SECOES.filter(([k]) => !["empresas", "", "downloads"].includes(k));  // notícias: Consolidado; empresas: Produtos; downloads: fim do menu
const LADOS_MENU = [["cons", "Consolidado", SECOES_CONS], ["on", "Brasil", SECOES_GESTAO], ["off", "Mundo", SECOES_GESTAO]];

function desenharMenuLateral(lado, secao) {
  const atual = secao === "noticias" ? "" : secao;
  const emEmpresas = atual === "empresas";
  // Gestão: Notícias e agenda e o Painel (Brasil | Mundo, Macro, Juros, Gráficos e Downloads escolhidos na barra do próprio Painel)
  const noPainel = emPainel(lado, atual);
  const grupos = `<div class="lateral-grupo"><a href="#/cons" class="lateral-lado ${lado === "cons" && !noPainel ? "ativo" : ""}">Notícias e agenda</a></div>
    <div class="lateral-grupo"><a href="${lembrado("painel:ultimo") || "#/on/macro/atividade"}" class="lateral-lado ${noPainel ? "ativo" : ""}">Painel</a></div>
    <div class="lateral-grupo"><a href="#/modelos" class="lateral-lado ${lado === "modelos" ? "ativo" : ""}">Modelos WM</a></div>
    <div class="lateral-grupo"><a href="#/addepar/carteiras" class="lateral-lado ${lado === "addepar" ? "ativo" : ""}">Addepar</a>
      <a href="#/addepar/carteiras" class="lateral-item ${lado === "addepar" && secao === "carteiras" ? "ativo" : ""}">Carteiras</a></div>`;
  // como no Intel: as abas do topo escolhem a área (Gestão ou Produtos) e a navegação à esquerda mostra só as páginas dela
  const emProdutos = lado === "produtos" || emEmpresas || secao === "empresa";
  const abasTopo = document.getElementById("abas-topo");
  if (abasTopo) abasTopo.innerHTML = `<a href="#/cons" class="${emProdutos ? "" : "ativo"}">Gestão</a>`
    + `<a href="#/produtos" class="${emProdutos ? "ativo" : ""}">Produtos</a>`;
  const navGestao = `<nav class="lateral-secao"><h3>Gestão</h3>${grupos}</nav>`;
  document.getElementById("menu-lateral").innerHTML = `
    <div class="lateral-topo"><span class="marca-texto"><b>4UM</b> INTELLIGENCE</span>
      <button type="button" data-fechar-menu aria-label="Fechar o menu">✕</button></div>
    ${emProdutos ? "" : navGestao}
    <nav class="lateral-secao" ${emProdutos ? "" : "hidden"}><h3>Produtos</h3>
      <div class="lateral-grupo"><a href="#/produtos/monitoramento" class="lateral-lado ${lado === "produtos" && secao === "monitoramento" ? "ativo" : ""}">Monitoramento</a></div>
      <div class="lateral-grupo"><a href="#/produtos/indices" class="lateral-lado ${lado === "produtos" && secao === "indices" ? "ativo" : ""}">Índices</a></div>
      <div class="lateral-grupo"><a href="#/produtos" class="lateral-lado ${lado === "produtos" && (!secao || secao === "fundo") ? "ativo" : ""}">Fundos líquidos</a>
        ${CLASSES_PRODUTOS.map(([k, s]) => `<a href="#/produtos/${k}" class="lateral-item ${lado === "produtos" && k === secao ? "ativo" : ""}">${s}</a>`).join("")}</div>
      <div class="lateral-grupo"><a href="#/produtos/estruturados" class="lateral-lado ${lado === "produtos" && (secao === "estruturados" || secao === "estruturado") ? "ativo" : ""}">Fundos estruturados</a>
        ${TIPOS_ESTRUTURADOS.map(([k, s]) => `<a href="#/produtos/estruturados/${k}" class="lateral-item">${s}</a>`).join("")}</div>
      <div class="lateral-grupo"><a href="#/on/empresas" class="lateral-lado ${emEmpresas ? "ativo" : ""}">Empresas</a>
        ${[["on", "Brasil"], ["off", "Mundo"]].map(([l, s]) => `<a href="#/${l}/empresas" class="lateral-item ${emEmpresas && l === lado ? "ativo" : ""}">${s}</a>`).join("")}</div>
      ${(() => {  // Real Estate › Brasil e EUA, cada um com País, Regiões e Fontes
        const h = location.hash.split("/"), emRe = lado === "produtos" && secao === "realestate";
        const pais = h[3] === "br" ? "br" : "eua", sub = ["br", "eua"].includes(h[3]) ? h[4] || "pais" : h[3] || "pais";
        return `<div class="lateral-grupo"><a href="#/produtos/realestate/br" class="lateral-lado ${emRe ? "ativo" : ""}">Real Estate</a>
          ${[["br", "Brasil", "Regiões (cidades)"], ["eua", "EUA", "Regiões (MSAs)"]].map(([p, n, reg]) =>
            `<a href="#/produtos/realestate/${p}" class="lateral-item lateral-pais ${emRe && pais === p ? "ativo" : ""}">${n}</a>
            ${[["pais", "País"], ["regioes", reg], ["fontes", "Fontes"]].map(([k, t]) => `<a href="#/produtos/realestate/${p}${k === "pais" ? "" : `/${k}`}"
              class="lateral-subitem ${emRe && pais === p && sub === k ? "ativo" : ""}">${t}</a>`).join("")}`).join("")}</div>`;
      })()}
    </nav>
    <nav class="lateral-rodape">
      <a href="#/status" class="${location.hash.startsWith("#/status") ? "ativo" : ""}">status dos dados</a>
      <a href="#/on/downloads" class="${lado === "on" && secao === "downloads" ? "ativo" : ""}">downloads · brasil</a>
      <a href="#/off/downloads" class="${lado === "off" && secao === "downloads" ? "ativo" : ""}">downloads · mundo</a>
    </nav>`;
  recolherSubtopicos(document.getElementById("menu-lateral"));
}

// Subtópicos ficam recolhidos embaixo do tópico; clicar no tópico abre ou fecha (fica aberto o que contém a página atual)
function recolherSubtopicos(menu) {
  const agrupar = (topo, filhos) => {
    if (!filhos.length) return;
    const caixa = document.createElement("div");
    caixa.className = "lateral-filhos";
    topo.after(caixa);
    caixa.append(...filhos);
    const aberto = topo.classList.contains("ativo") || !!caixa.querySelector(".ativo");
    topo.classList.add("tem-filhos");
    topo.setAttribute("aria-expanded", String(aberto));
    caixa.hidden = !aberto;
  };
  menu.querySelectorAll(".lateral-grupo").forEach((g) => {
    const [topo, ...resto] = [...g.children];
    resto.filter((a) => a.classList.contains("lateral-pais")).forEach((pais) => {
      const subs = [];
      for (let n = pais.nextElementSibling; n && n.classList.contains("lateral-subitem"); n = n.nextElementSibling) subs.push(n);
      agrupar(pais, subs);
    });
    agrupar(topo, [...g.children].slice(1));
  });
}

function abrirMenu(abrir = true) {
  document.getElementById("menu-lateral").hidden = !abrir;
  document.getElementById("menu-fundo").hidden = !abrir;
  document.getElementById("abrir-menu").setAttribute("aria-expanded", String(abrir));
  if (abrir) document.querySelector("#menu-lateral a.ativo, #menu-lateral a")?.focus();
}
// tela larga: a navegação já fica fixa à esquerda e a seta da marca só a recolhe; tela estreita: abre como gaveta
const NAV_FIXA = window.matchMedia("(min-width: 1100px)");
document.getElementById("abrir-menu").addEventListener("click", () => {
  if (NAV_FIXA.matches) {
    const recolhida = document.body.classList.toggle("lateral-recolhida");
    lembrar("menu:recolhido", recolhida ? "1" : "");
    graficos.forEach((g) => g && !g.isDisposed?.() && g.resize());
    return;
  }
  abrirMenu(document.getElementById("menu-lateral").hidden);
});
if (lembrado("menu:recolhido")) document.body.classList.add("lateral-recolhida");
// Ctrl K (ou /) leva à busca, como no Intel
document.addEventListener("keydown", (ev) => {
  const campo = document.getElementById("comando");
  if (!campo) return;
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); campo.focus(); campo.select(); }
  else if (ev.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) { ev.preventDefault(); campo.focus(); }
});
document.getElementById("menu-fundo").addEventListener("click", () => abrirMenu(false));
document.getElementById("menu-lateral").addEventListener("click", (ev) => {
  const topo = ev.target.closest("a.tem-filhos");
  if (topo) {  // tópico com subtópicos: só abre ou fecha a lista
    ev.preventDefault();
    const aberto = topo.getAttribute("aria-expanded") !== "true";
    const mudar = (a, v) => { a.setAttribute("aria-expanded", String(v)); a.nextElementSibling.hidden = !v; };
    if (aberto) {  // abrir um fecha os outros do mesmo nível
      const nivel = topo.classList.contains("lateral-lado") ? ev.currentTarget.querySelectorAll("a.lateral-lado.tem-filhos")
        : topo.parentElement.querySelectorAll(":scope > a.tem-filhos");
      nivel.forEach((a) => a !== topo && mudar(a, false));
    }
    mudar(topo, aberto);
    return;
  }
  if (ev.target.closest("a, [data-fechar-menu]")) abrirMenu(false);
});

/* ============ Produtos: pesquisa de fundos (CVM, dados abertos) — pipeline/fundos.py ============ */
// Arquivos .json.gz: o navegador descompacta (DecompressionStream); se o servidor já entregar descompactado, lê direto
async function dadosGz(caminho) {
  ARQUIVOS_PAGINA.add(caminho);
  if (!cache[caminho]) {
    cache[caminho] = fetch(caminho, { cache: "no-cache" }).then(async (r) => {
      if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
      const b = new Uint8Array(await r.arrayBuffer());
      const texto = b[0] === 0x1f && b[1] === 0x8b
        ? await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
        : new TextDecoder().decode(b);
      return JSON.parse(texto);
    });
  }
  return cache[caminho];
}

// Fundos em geral por classe CVM (sem Cambial e FGTS); a classe ANBIMA subdivide cada seção
const CLASSES_PRODUTOS = [["rf", "Renda Fixa"], ["multi", "Multimercado"], ["acoes", "Ações"]];
const SECOES_PRODUTOS = [["", "Todos"], ...CLASSES_PRODUTOS, ["estruturados", "Fundos estruturados"]];
const abasProdutos = (ativa) => `<div class="abas">${SECOES_PRODUTOS.map(([k, n]) =>
  `<a href="#/produtos${k ? `/${k}` : ""}" class="${k === ativa ? "ativo" : ""}">${n}</a>`).join("")}</div>`;
const cnpjBR = (c) => (c && c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c || "—");
const SITUACAO_FUNDO = { N: "Em funcionamento", P: "Pré-operacional", L: "Em liquidação" };
const FILTRO_FUNDOS = { q: "", anbima: "", publico: "", exclusivos: false, todas: false, ordem: "pl", limite: 100 };

async function paginaProdutos(secao = "") {
  const { meta, fundos: todos } = await dadosGz("dados/fundos/indice.json.gz");
  const C = Object.fromEntries(meta.colunas.map((c, i) => [c, i]));
  const nomeClasse = Object.fromEntries(CLASSES_PRODUTOS)[secao];
  const validas = new Set(CLASSES_PRODUTOS.map(([, n]) => n));
  const fundos = todos.filter((f) => (nomeClasse ? f[C.classe] === nomeClasse : validas.has(f[C.classe])));
  if (FILTRO_FUNDOS.secao !== secao) { FILTRO_FUNDOS.secao = secao; FILTRO_FUNDOS.anbima = ""; FILTRO_FUNDOS.limite = 100; }
  const opcoes = (col) => [...new Set(fundos.map((f) => f[C[col]]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const sel = (id, col, rotulo) => `<select class="filtro" id="${id}"><option value="">${rotulo}</option>
    ${opcoes(col).map((o) => `<option ${FILTRO_FUNDOS[id] === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  app.innerHTML = `<div class="cabecalho"><div><h1>${nomeClasse ? `Fundos de ${esc(nomeClasse)}` : "Produtos"}</h1>
      <div class="sub">Pesquisa de fundos da CVM · ${num(fundos.length, 0)} classes ativas${nomeClasse ? "" : " de Renda Fixa, Multimercado e Ações"}
      · informe diário até ${dataBR(meta.diario_ate)} · fonte: dados abertos da CVM (cadastro, informe diário, perfil mensal, carteira, lâmina, extrato e documentos)</div></div></div>
    ${abasProdutos(secao)}
    ${nomeClasse ? `<div class="seletor categorias-fundos" id="categorias" style="margin-bottom:12px"></div>` : ""}
    <div class="painel" style="margin-bottom:14px"><div class="filtros-fundos">
      <input class="filtro" id="q" type="search" placeholder="Nome, CNPJ ou gestor" value="${esc(FILTRO_FUNDOS.q)}">
      ${nomeClasse ? "" : sel("anbima", "anbima", "Classe ANBIMA: todas")}${sel("publico", "publico", "Público-alvo: todos")}
      <select class="filtro" id="ordem">${[["pl", "Maior patrimônio"], ["m12", "Maior rentabilidade em 12 meses"], ["ano", "Maior rentabilidade no ano"],
        ["cotistas", "Mais cotistas"], ["nome", "Nome (A-Z)"]].map(([k, n]) => `<option value="${k}" ${FILTRO_FUNDOS.ordem === k ? "selected" : ""}>${n}</option>`).join("")}</select>
      <label class="marcar"><input type="checkbox" id="exclusivos" ${FILTRO_FUNDOS.exclusivos ? "checked" : ""}> Incluir exclusivos</label>
      <label class="marcar"><input type="checkbox" id="todas" ${FILTRO_FUNDOS.todas ? "checked" : ""}> Incluir pré-operacionais e em liquidação</label>
    </div></div>
    <div class="painel"><h2 id="titulo-fundos">Fundos</h2><div class="rolagem"><table class="tabela tabela-fundos"><thead><tr>
      <th style="text-align:left">Fundo</th><th>CNPJ</th><th style="text-align:left">Gestor</th><th style="text-align:left">Classe ANBIMA</th>
      <th>Patrimônio</th><th>No ano</th><th>12 meses</th><th>Cotistas</th></tr></thead><tbody id="corpo-fundos"></tbody></table></div>
      <div id="mais-fundos" style="margin-top:10px"></div>
      ${Object.keys(meta.avisos || {}).length ? `<div class="sub" style="margin-top:8px">Partes que não atualizaram nesta rodada: ${esc(Object.keys(meta.avisos).join(", "))}.</div>` : ""}</div>`;
  const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const textos = fundos.map((f) => normal(`${f[C.nome]} ${f[C.gestor]} ${f[C.cnpj]} ${cnpjBR(f[C.cnpj])}`));
  const desenhar = () => {
    const F = FILTRO_FUNDOS, q = normal(F.q.trim()).split(/\s+/).filter(Boolean);
    // filtros sem a classe ANBIMA: base das contagens dos botões de categoria
    const base = fundos.map((f, i) => [f, i]).filter(([f, i]) => (F.exclusivos || f[C.exclusivo] !== "S") && (F.todas || f[C.situacao] === "N")
      && (!F.publico || f[C.publico] === F.publico) && q.every((p) => textos[i].includes(p))).map(([f]) => f);
    let lista = base.filter((f) => !F.anbima || (F.anbima === "Sem classe ANBIMA" ? !f[C.anbima] : f[C.anbima] === F.anbima));
    const cats = document.getElementById("categorias");
    if (cats) {
      const n = {};
      base.forEach((f) => { const k = f[C.anbima] || "Sem classe ANBIMA"; n[k] = (n[k] || 0) + 1; });
      cats.innerHTML = [`<button data-anbima="" class="${!F.anbima ? "ativo" : ""}">Todas (${num(base.length, 0)})</button>`,
        ...Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) =>
          `<button data-anbima="${esc(k)}" class="${F.anbima === k ? "ativo" : ""}">${esc(k)} (${num(c, 0)})</button>`)].join("");
    }
    const k = { pl: C.pl, m12: C.m12, ano: C.ano, cotistas: C.cotistas }[F.ordem];
    lista.sort(F.ordem === "nome" ? (a, b) => String(a[C.nome]).localeCompare(String(b[C.nome]), "pt-BR")
      : (a, b) => (b[k] ?? -Infinity) - (a[k] ?? -Infinity));
    document.getElementById("titulo-fundos").textContent = `Fundos (${num(lista.length, 0)})`;
    document.getElementById("corpo-fundos").innerHTML = lista.slice(0, F.limite).map((f) => `<tr>
      <td style="text-align:left"><a href="#/produtos/fundo/${f[C.cnpj]}">${esc(f[C.nome])}</a>${f[C.exclusivo] === "S" ? '<span class="etiqueta">exclusivo</span>' : ""}
        ${f[C.situacao] !== "N" ? `<span class="etiqueta">${SITUACAO_FUNDO[f[C.situacao]] || ""}</span>` : ""}</td>
      <td class="sub" style="white-space:nowrap">${cnpjBR(f[C.cnpj])}</td><td style="text-align:left">${esc(f[C.gestor] || "—")}</td>
      <td style="text-align:left">${esc(f[C.anbima] || f[C.classe] || "—")}</td><td>${reais(f[C.pl])}</td>
      <td class="${classeSinal(f[C.ano])}">${pct(f[C.ano])}</td><td class="${classeSinal(f[C.m12])}">${pct(f[C.m12])}</td>
      <td>${num(f[C.cotistas], 0)}</td></tr>`).join("") || `<tr><td colspan="8" class="sub">Nenhum fundo com esses filtros.</td></tr>`;
    document.getElementById("mais-fundos").innerHTML = lista.length > F.limite
      ? `<div class="seletor"><button id="botao-mais">Mostrar mais ${num(Math.min(100, lista.length - F.limite), 0)} (de ${num(lista.length, 0)})</button></div>` : "";
  };
  desenhar();
  const filtros = app.querySelector(".filtros-fundos");
  filtros.addEventListener("input", (ev) => {
    const el = ev.target;
    FILTRO_FUNDOS[el.id] = el.type === "checkbox" ? el.checked : el.value;
    FILTRO_FUNDOS.limite = 100;
    desenhar();
  });
  document.getElementById("mais-fundos").addEventListener("click", (ev) => {
    if (ev.target.id === "botao-mais") { FILTRO_FUNDOS.limite += 100; desenhar(); }
  });
  document.getElementById("categorias")?.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-anbima]"); if (!b) return;
    FILTRO_FUNDOS.anbima = b.dataset.anbima;
    FILTRO_FUNDOS.limite = 100;
    desenhar();
  });
}

/* ---------- Fundos estruturados (FII, FIDC, FIP, Fiagro) — pipeline/estruturados.py ---------- */
const TIPOS_ESTRUTURADOS = [["fii", "FII"], ["fidc", "FIDC"], ["fip", "FIP"], ["fiagro", "Fiagro"], ["fiinfra", "FI-Infra"]];
const NOME_TIPO_EST = Object.fromEntries(TIPOS_ESTRUTURADOS);
// colunas "a" e "b" da pesquisa: indicador próprio de cada tipo
const COLUNAS_EST = {
  fii: [["Rentab. 12m", (v) => pct(v)], ["Dividend yield 12m", (v) => pct(v)]],
  fiagro: [["Rentab. 12m", (v) => pct(v)], ["Dividend yield 12m", (v) => pct(v)]],
  fiinfra: [["Rentab. 12m", (v) => pct(v)], ["Dividend yield 12m", (v) => pct(v)]],
  fidc: [["Inadimplência", (v) => pct(v)], ["Subordinação", (v) => pct(v)]],
  fip: [["Capital comprometido", (v) => reais(v)], ["% integralizado", (v) => pct(v)]],
};
const FILTRO_EST = { q: "", categoria: "", publico: "", exclusivos: false, todas: false, ordem: "pl", limite: 100 };
const abasEstruturados = (ativa) => `<div class="abas">${[["", "Todos"], ...TIPOS_ESTRUTURADOS].map(([k, n]) =>
  `<a href="#/produtos/estruturados${k ? `/${k}` : ""}" class="${k === ativa ? "ativo" : ""}">${n}</a>`).join("")}</div>`;

/* ---------- Produtos › Monitoramento: fundos monitorados pelo time ----------
   A lista fica no navegador de quem usa (localStorage); Exportar/Importar levam a lista para outra pessoa ou computador. */
const CHAVE_MONITORAMENTO = "monitoramento_fundos";
const ABAS_MONITORAMENTO = [["monitoramento", "Monitoramento"], ["lista", "Fundos sob monitoramento"], ["empresas", "Empresas sob monitoramento"]];
let ABA_MONITORAMENTO = "monitoramento";
const FILTRO_NOVIDADES = { dias: 30, cat: "", fundo: "" };

function lerMonitorados() {
  try { const l = JSON.parse(localStorage.getItem(CHAVE_MONITORAMENTO) || "[]"); return Array.isArray(l) ? l.filter((x) => x && /^\d{14}$/.test(x.cnpj)) : []; }
  catch (e) { return []; }
}
function gravarMonitorados(lista) {
  try { localStorage.setItem(CHAVE_MONITORAMENTO, JSON.stringify(lista)); return true; } catch (e) { return false; }
}
// De onde vem a lista: com o servidor local (pipeline/servidor_local.py) é o config/monitoramento.csv do projeto, e cada
// mudança é salva no git e dispara o histórico completo sozinha; no site publicado (sem servidor) a lista do projeto é
// só leitura; sem nenhuma das duas, fica neste navegador.
let MODO_MONIT = "local", ESTADO_MONIT = {};
async function listaMonitorados() {
  try {
    const r = await fetch("/api/monitoramento", { cache: "no-store" });
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) {
      ESTADO_MONIT = await r.json(); MODO_MONIT = "servidor";
      return ESTADO_MONIT.lista.map((x) => ({ cnpj: x.cnpj, desde: x.desde }));
    }
  } catch (e) { /* sem servidor local */ }
  try {
    const r = await fetch("dados/monitoramento/lista.json", { cache: "no-cache" });
    if (r.ok) {
      const j = await r.json();
      if ((j.lista || []).length) { MODO_MONIT = "publicado"; return j.lista.map((x) => ({ cnpj: x.cnpj, desde: x.desde })); }
    }
  } catch (e) { /* sem lista publicada */ }
  MODO_MONIT = "local";
  return lerMonitorados();
}
async function alterarMonitorados({ adicionar = [], remover = [] }, base, datas = {}) {
  if (MODO_MONIT === "servidor") {
    const r = await fetch("/api/monitoramento", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adicionar, remover }) });
    return r.json();
  }
  if (MODO_MONIT === "publicado") return { erro: "No site publicado a lista do projeto é só para leitura.", novos: [], recusados: [], repetidos: [], removidos: [] };
  const atual = lerMonitorados(), ja = new Set(atual.map((x) => x.cnpj)), hoje = new Date().toISOString().slice(0, 10);
  const novos = adicionar.filter((c) => !ja.has(c) && base[c]), recusados = adicionar.filter((c) => !ja.has(c) && !base[c]), repetidos = adicionar.filter((c) => ja.has(c));
  const removidos = atual.filter((x) => remover.includes(x.cnpj)).map((x) => x.cnpj);
  const salvo = gravarMonitorados([...atual.filter((x) => !remover.includes(x.cnpj)), ...novos.map((c) => ({ cnpj: c, desde: datas[c] || hoje }))]);
  return { novos, recusados, repetidos, removidos, erro: salvo ? null : "Este navegador não permitiu salvar a lista (modo anônimo ou bloqueio de dados do site)." };
}
// Empresas monitoradas (fatos relevantes, comunicados e avisos da CVM): mesma lógica da lista de fundos, com o ticker no lugar
// do CNPJ. Servidor local -> config/monitoramento_empresas.csv; site publicado -> só leitura; sem os dois -> este navegador.
const CHAVE_MONIT_EMPRESAS = "monitoramento_empresas";
let MODO_MONIT_EMP = "local";
function lerEmpresasLocal() {
  try { const l = JSON.parse(localStorage.getItem(CHAVE_MONIT_EMPRESAS) || "[]"); return Array.isArray(l) ? l.filter((x) => x && x.ticker) : []; }
  catch (e) { return []; }
}
async function listaEmpresasMonit() {
  try {
    const r = await fetch("/api/monitoramento_empresas", { cache: "no-store" });
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) { MODO_MONIT_EMP = "servidor"; return (await r.json()).lista; }
  } catch (e) { /* sem servidor local */ }
  try {
    const r = await fetch("dados/monitoramento/empresas.json", { cache: "no-cache" });
    if (r.ok) { const j = await r.json(); if ((j.lista || []).length) { MODO_MONIT_EMP = "publicado"; return j.lista; } }
  } catch (e) { /* sem lista publicada */ }
  MODO_MONIT_EMP = "local";
  return lerEmpresasLocal();
}
async function alterarEmpresasMonit({ adicionar = [], remover = [] }) {
  if (MODO_MONIT_EMP === "servidor") {
    const r = await fetch("/api/monitoramento_empresas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adicionar, remover }) });
    return r.json();
  }
  if (MODO_MONIT_EMP === "publicado") return { erro: "No site publicado a lista do projeto é só para leitura.", novos: [], recusados: [], repetidos: [], removidos: [] };
  const atual = lerEmpresasLocal(), ja = new Set(atual.map((x) => x.ticker)), hoje = new Date().toISOString().slice(0, 10);
  const existe = new Set(INDICE.map((e) => e.id));
  const novos = adicionar.filter((t) => !ja.has(t) && existe.has(t)), recusados = adicionar.filter((t) => !ja.has(t) && !existe.has(t)), repetidos = adicionar.filter((t) => ja.has(t));
  const removidos = atual.filter((x) => remover.includes(x.ticker)).map((x) => x.ticker);
  const nomeEmp = (t) => (INDICE.find((e) => e.id === t) || {}).nome || t;
  let salvo = true;
  try { localStorage.setItem(CHAVE_MONIT_EMPRESAS, JSON.stringify([...atual.filter((x) => !remover.includes(x.ticker)), ...novos.map((t) => ({ ticker: t, nome: nomeEmp(t), desde: hoje }))])); }
  catch (e) { salvo = false; }
  return { novos, recusados, repetidos, removidos, erro: salvo ? null : "Este navegador não permitiu salvar a lista (modo anônimo ou bloqueio de dados do site)." };
}
// Tickers de um texto livre (ex.: "RAIZ4, PETR4 vale3")
const tickersDoTexto = (t) => [...new Set((String(t).toUpperCase().match(/\b[A-Z]{4}\d{1,2}\b/g) || []))];

// CNPJs de um texto livre (com ou sem pontuação, separados por vírgula, espaço, ponto e vírgula ou linha)
const cnpjsDoTexto = (t) => [...new Set((String(t).match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{14}/g) || []).map((c) => c.replace(/\D/g, "")))];

// Tipo de documento da CVM -> categoria das novidades
const CATEGORIAS_NOVIDADE = [["fato", "Fatos relevantes"], ["comunicado", "Comunicados ao mercado"], ["aviso", "Avisos aos acionistas"], ["resultados", "Resultados"], ["assembleia", "Assembleias"], ["regulamento", "Regulamento"], ["demonstracoes", "Demonstrações"],
  ["informes", "Informes periódicos"], ["ofertas", "Ofertas e emissões"],
  ["relatorios", "Relatórios"], ["cadastro", "Cadastro"], ["entregas", "Reapresentações"], ["outros", "Outros"]];
const NOME_CATEGORIA_NOVIDADE = Object.fromEntries(CATEGORIAS_NOVIDADE);
// Nomes legíveis dos códigos de documento da CVM (o código original aparece ao lado)
const NOMES_DOCUMENTO_CVM = {
  "FATO RELEV": "Fato relevante", "RELAT GERENCIAL": "Relatório gerencial", "REGUL FDO": "Regulamento", "SGF ANEXO": "Anexo do regulamento",
  "SGF APENDICE": "Apêndice do regulamento", "DEMONST CONTAB": "Demonstrações contábeis", "Demonst Trimest": "Demonstrativo trimestral",
  "DF": "Demonstrações financeiras", "DF ANUAL FII": "Demonstrações financeiras anuais", "DF ANUAL FIAGRO": "Demonstrações financeiras anuais",
  "AGO": "Ata de assembleia geral ordinária", "AGE": "Ata de assembleia geral extraordinária", "EDITAL AGO": "Convocação de assembleia ordinária",
  "EDITAL AGE": "Convocação de assembleia extraordinária", "AGO PROPOST ADM": "Proposta do administrador (AGO)", "AGE PROPOST ADM": "Proposta do administrador (AGE)",
  "PROPOSTA ADMINI": "Proposta do administrador", "AVISO MERCADO": "Aviso ao mercado", "AID": "Anúncio de início de distribuição",
  "AED": "Anúncio de encerramento de distribuição", "Rel. Rating": "Relatório de rating", "MIN PROSP DEF": "Prospecto definitivo",
  "MIN PROSP PREL": "Prospecto preliminar", "PROSPEC.DISTRIB": "Prospecto de distribuição", "PARECER AUD.": "Parecer do auditor",
  "CDA": "Composição da carteira", "INFORM MENSAL": "Informe mensal", "EXT.INF.S.FDO": "Extrato de informações", "MATERIAL DIVULG": "Material de divulgação",
  "COMP.BAIX.CNPJ": "Comprovante de baixa do CNPJ", "TERM.ENCER.ADM": "Termo de encerramento da administração", "OUTROS": "Outros documentos",
};
const nomeDocumento = (t) => (NOMES_DOCUMENTO_CVM[t] ? `${NOMES_DOCUMENTO_CVM[t]} <span class="sub">(${esc(t)})</span>` : esc(t));
function categoriaDocumento(tipo) {
  const t = String(tipo || "").toUpperCase();
  if (t.startsWith("FATO")) return "fato";
  if (/^(AGO|AGE|EDITAL|AGE PROPOST|AGO PROPOST|PROPOSTA)/.test(t)) return "assembleia";
  if (/^(REGUL|SGF ANEXO|SGF APENDICE)/.test(t)) return "regulamento";
  if (/^(DEMONST|DF|PARECER)/.test(t)) return "demonstracoes";
  if (/^(RELAT|REL\.)/.test(t)) return "relatorios";
  return "outros";
}

async function paginaMonitoramento() {
  const [geral, est] = await Promise.all([dadosGz("dados/fundos/indice.json.gz").catch(() => null), dadosGz("dados/estruturados/indice.json.gz").catch(() => null)]);
  const base = {};   // cnpj -> {grupo: "geral" | "est", linha, C}
  for (const [grupo, ind] of [["geral", geral], ["est", est]]) {
    if (!ind) continue;
    const C = Object.fromEntries(ind.meta.colunas.map((c, i) => [c, i]));
    // FI-Infras aparecem na pesquisa de estruturados, mas na CVM são fundos líquidos: ficam no grupo "geral"
    ind.fundos.forEach((l) => { if (!(grupo === "est" && l[C.tipo] === "fiinfra" && base[l[C.cnpj]])) base[l[C.cnpj]] = { grupo, linha: l, C }; });
  }
  const nome = (c) => (base[c] ? base[c].linha[base[c].C.nome] : null);
  const linkFundo = (c) => (c.startsWith("emp:") ? `#/on/empresa/${c.slice(4)}` : `#/produtos/${base[c] && base[c].grupo === "est" ? "estruturado" : "fundo"}/${c}`);
  const curto = (c) => {
    if (c.startsWith("emp:")) return c.slice(4);   // empresa: o ticker
    let s = String(nome(c) || cnpjBR(c)).replace(/\s*-?\s*RESP(ONSABILIDADE)?\.?\s+LIMITADA\.?/i, "").trim();
    const corte = s.search(/\s-?\s?(FUNDO|FIF|FIC|FII|FIDC|FIP|FIAGRO|FIA)\b/);
    if (corte > 3) s = s.slice(0, corte);
    else s = s.replace(/^FUNDO DE INVESTIMENTO( EM| DE)?( COTAS DE FUNDOS DE INVESTIMENTO)?( EM)?( DIREITOS CREDIT[ÓO]RIOS| PARTICIPA[ÇC][ÕO]ES| A[ÇC][ÕO]ES)?\s*(DO |DA |DE )?/i, "");
    return s.length > 40 ? `${s.slice(0, 38)}…` : s;
  };
  app.innerHTML = `<div class="cabecalho"><div><h1>Monitoramento</h1>
      <div class="sub">Monitoramento dos produtos da carteira pelo time.</div></div></div>
    <div class="abas" id="abas-monit">${ABAS_MONITORAMENTO.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_MONITORAMENTO ? "ativo" : ""}">${n}</button>`).join("")}</div>
    <div id="aba-monit"></div>`;
  const area = () => document.getElementById("aba-monit");
  const vazio = `<div class="painel"><p class="sub">Nenhum fundo ou empresa em monitoramento. Adicione os CNPJs na aba <b>Fundos sob monitoramento</b>
    ou os tickers na aba <b>Empresas sob monitoramento</b>.</p></div>`;

  const desenhar = {
    monitoramento: async () => {
      const [todos, empresas] = await Promise.all([listaMonitorados(), listaEmpresasMonit()]);
      const lista = todos.filter((x) => base[x.cnpj]);
      if (!todos.length && !empresas.length) { area().innerHTML = vazio; return; }
      area().innerHTML = `<p class="carregando">Carregando os fundos…</p>`;
      // detalhe de cada fundo (arquivos agrupados pelos 3 primeiros dígitos do CNPJ)
      const det = {}, metaGeral = {};
      await Promise.all([...new Set(lista.map((x) => `${base[x.cnpj].grupo === "est" ? "estruturados" : "fundos"}/f/${x.cnpj.slice(0, 3)}`))]
        .map((p) => dadosGz(`dados/${p}.json.gz`).then((g) => { Object.assign(det, g.fundos); if (p.startsWith("fundos")) Object.assign(metaGeral, g.meta); }).catch(() => null)));
      // estruturados: documentos do Fundos.NET (pipeline/fundosnet.py), mais completos que os eventuais da CVM
      // empresas: fatos relevantes, comunicados e avisos da CVM (pipeline/eventos.py, 4x ao dia)
      const evEmp = {};
      await Promise.all(empresas.map((e) => dados(`dados/eventos/${e.ticker}.json`).then((j) => { evEmp[e.ticker] = j.eventos || []; }).catch(() => { evEmp[e.ticker] = []; })));
      if (!INDICE.length) INDICE = await dados("dados/empresas.json").catch(() => []);
      const setorEmp = Object.fromEntries(INDICE.map((e) => [e.id, e.setor]));
      const fnet = {};
      await Promise.all(lista.map((x) =>  // estruturados (Fundos.NET) e FI-Infras listados (B3)
        dadosGz(`dados/monitoramento/fnet/${x.cnpj}.json.gz`).then((j) => { fnet[x.cnpj] = j; }).catch(() => null)));
      const hoje = new Date().toISOString().slice(0, 10);
      const diasAtras = (d) => (d ? (new Date(hoje) - new Date(d.slice(0, 10))) / 86400000 : Infinity);

      // ---- novidades: documentos publicados na CVM, mudanças de cadastro e reapresentações ----
      const novidades = [];
      lista.forEach(({ cnpj: c }) => {
        const f = det[c] || {};
        (fnet[c] ? fnet[c].documentos : []).forEach((d) => novidades.push({ data: dataFnet(d.entrega), c, cat: categoriaFnet(d), link: d.link, fonte: fnet[c].fonte === "B3" ? "B3" : "Fundos.NET",
          texto: `${esc(d.tipo || d.categoria)}${d.especie ? ` <span class="sub">(${esc(d.especie)})</span>` : ""}${d.referencia ? ` <span class="sub">· referência ${esc(d.referencia)}</span>` : ""}
            ${resumoFnet(d) ? `<div class="sub">${esc(resumoFnet(d))}</div>` : ""}` }));
        (fnet[c] ? [] : f.documentos || []).forEach(([receb, comp, tipo, link]) => novidades.push({ data: receb, c, cat: categoriaDocumento(tipo),
          texto: `${nomeDocumento(tipo)}${comp && comp !== receb ? ` <span class="sub">· competência ${dataBR(comp)}</span>` : ""}`, link }));
        (f.mudancas || []).forEach(([data, campo, antes, depois]) => novidades.push({ data, c, cat: "cadastro",
          texto: `${esc(campo)}: <span class="sub">${esc(antes ?? "—")}</span> → <b>${esc(depois ?? "—")}</b>` }));
        ((f.entregas || {}).docs || []).filter((d) => String(d[3] || "").startsWith("Rea")).forEach(([tipo, comp, entregue]) =>
          novidades.push({ data: (entregue || "").slice(0, 10), c, cat: "entregas", texto: `Reapresentou ${nomeDocumento(tipo)}${comp ? ` <span class="sub">· competência ${dataBR(comp)}</span>` : ""}` }));
      });
      empresas.forEach(({ ticker: t }) => (evEmp[t] || []).forEach((d) => novidades.push({ data: d.data, c: `emp:${t}`, cat: d.categoria, link: d.link,
        texto: `${esc(d.assunto)}${d.tipo && d.tipo !== d.assunto ? ` <span class="sub">(${esc(d.tipo)})</span>` : ""}` })));
      novidades.sort((a, b) => String(b.data).localeCompare(String(a.data)));
      const em = (dias, cat) => novidades.filter((n) => diasAtras(n.data) <= dias && (!cat || n.cat === cat)).length;

      // ---- pontos de atenção (sem rentabilidade) ----
      const alertas = [];
      const ultMesEst = lista.map(({ cnpj: c }) => (det[c] || {}).ref).filter(Boolean).sort().pop();
      lista.forEach(({ cnpj: c }) => {
        const f = det[c] || {}, cl = f.classe || {};
        if (cl.Situacao && cl.Situacao !== "Em Funcionamento Normal") alertas.push([c, `Situação na CVM: ${esc(cl.Situacao)}`]);
        if ((f.mudancas || []).some((m) => diasAtras(m[0]) <= 30)) alertas.push([c, "Mudança de cadastro nos últimos 30 dias"]);
        if ((f.documentos || []).some((d) => categoriaDocumento(d[2]) === "fato" && diasAtras(d[0]) <= 30)) alertas.push([c, "Fato relevante nos últimos 30 dias"]);
        if (base[c].grupo === "geral") {
          const I = f.ind || {};
          if (I.capt12 != null && I.pl && I.capt12 < -0.2 * I.pl) alertas.push([c, `Resgates líquidos de ${reais(-I.capt12)} em 12 meses (${pct(-I.capt12 / I.pl, 0)} do patrimônio)`]);
          if (I.data && metaGeral.diario_ate && diasAtras(I.data) - diasAtras(metaGeral.diario_ate) > 7) alertas.push([c, `Informe diário parado desde ${dataBR(I.data)}`]);
        } else {
          const m = f.m || {};
          if (f.tipo === "fidc" && m.inad != null && m.inad >= 0.05) alertas.push([c, `Inadimplência de ${pct(m.inad, 1)} dos direitos creditórios`]);
          if (f.ref && ultMesEst && diasAtras(f.ref) - diasAtras(ultMesEst) > 40) alertas.push([c, `Último informe na CVM é de ${mesAno(f.ref)}`]);
        }
      });

      empresas.forEach(({ ticker: t }) => {
        const f = (evEmp[t] || []).filter((d) => d.categoria === "fato" && diasAtras(d.data) <= 30);
        if (f.length) alertas.push([`emp:${t}`, `${f.length === 1 ? "Fato relevante" : `${f.length} fatos relevantes`} nos últimos 30 dias (último em ${dataBR(f[0].data)}: ${esc(f[0].assunto)})`]);
      });
      const gerais = lista.filter((x) => base[x.cnpj].grupo === "geral").length;
      area().innerHTML = `<div class="grade-cartoes">
          ${cartao("Fundos monitorados", num(lista.length, 0), `${gerais} em geral · ${lista.length - gerais} estruturados`)}
          ${cartao("Empresas monitoradas", num(empresas.length, 0), "fatos, comunicados, avisos e resultados")}
          ${cartao("Informações em 7 dias", num(em(7), 0), "documentos novos e mudanças")}
          ${cartao("Fatos relevantes", num(em(30, "fato"), 0), "nos últimos 30 dias")}
          ${cartao("Assembleias", num(em(30, "assembleia"), 0), "convocações e atas em 30 dias")}
          ${cartao("Pontos de atenção", `<span class="${alertas.length ? "neg" : "pos"}">${alertas.length}</span>`, alertas.length ? "veja a lista abaixo" : "nenhum no momento")}</div>
        <div class="grade">
          <div class="painel largo"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Informações relevantes</h2>
              <div class="seletor" id="nov-dias">${[[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [400, "Tudo"]].map(([d, r]) =>
                `<button data-d="${d}" class="${d === FILTRO_NOVIDADES.dias ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
            <div class="filtros-fundos" style="margin-bottom:10px">
              <div class="seletor" id="nov-cat"></div>
              <select class="filtro" id="nov-fundo"><option value="">Todos os fundos e empresas</option>${lista.length ? `<optgroup label="Fundos">${lista.map(({ cnpj: c }) =>
                `<option value="${c}" ${FILTRO_NOVIDADES.fundo === c ? "selected" : ""}>${esc(curto(c))}</option>`).join("")}</optgroup>` : ""}
                ${empresas.length ? `<optgroup label="Empresas">${empresas.map(({ ticker: t }) =>
                `<option value="emp:${t}" ${FILTRO_NOVIDADES.fundo === `emp:${t}` ? "selected" : ""}>${esc(t)}</option>`).join("")}</optgroup>` : ""}</select></div>
            <div id="nov-lista"></div>
            <div class="sub" style="margin-top:8px">Atualizado todo dia pelo pipeline: documentos do Fundos.NET (fundos estruturados; só os ativos), documentos
              eventuais da CVM (demais fundos), reapresentações e mudanças de cadastro (gestor, administrador, situação, classe etc.). Empresas: fatos relevantes,
              comunicados ao mercado, avisos aos acionistas e resultados (releases e demonstrações) da CVM, com os do dia pela consulta do ENET (4 vezes ao dia). Os documentos entregues nos últimos
              7 dias aparecem como <span class="etiqueta etiqueta-novo">novo</span>.
              Última leitura da CVM: ${dataHoraCompleta((geral && geral.meta.gerado_em) || (est && est.meta.gerado_em))}.</div></div>
          <div class="painel largo"><h2>Pontos de atenção</h2>
            ${alertas.length ? `<ul class="lista-alertas">${alertas.map(([c, t]) => `<li><a href="${linkFundo(c)}">${esc(curto(c))}</a> — ${t}</li>`).join("")}</ul>`
              : '<p class="sub">Nenhum ponto de atenção nos dados mais recentes.</p>'}
            <div class="sub">Regras: situação diferente de "em funcionamento"; mudança de cadastro ou fato relevante nos últimos 30 dias; resgates líquidos acima de
              20% do patrimônio em 12 meses; informe parado; FIDC com inadimplência de 5% ou mais.</div></div>
          <div class="painel largo"><h2>Fundos monitorados (${lista.length})</h2><div class="rolagem"><table class="tabela tabela-fundos">
            <tr><th style="text-align:left">Fundo</th><th style="text-align:left">Tipo / classe</th><th style="text-align:left">Gestor</th><th>Patrimônio</th><th>Cotistas</th>
              <th>Dados até</th><th>Novidades em 30 dias</th></tr>
            ${lista.map(({ cnpj: c }) => { const f = det[c] || {}, b = base[c], est_ = b.grupo === "est";
              const pl = est_ ? (f.m || {}).pl : (f.ind || {}).pl, cot = est_ ? (f.m || {}).cotistas : (f.ind || {}).cotst;
              const ate = est_ ? (f.ref ? mesAno(f.ref) : "—") : dataBR((f.ind || {}).data);
              const tipo = est_ ? `${NOME_TIPO_EST[f.tipo] || ""} · ${f.categoria || ""}` : ((f.classe || {}).Classificacao_Anbima || (f.classe || {}).Classificacao || "");
              const n30 = novidades.filter((n) => n.c === c && diasAtras(n.data) <= 30).length;
              return `<tr><td style="text-align:left"><a href="${linkFundo(c)}">${esc(nome(c))}</a><div class="sub">${cnpjBR(c)}</div></td>
                <td style="text-align:left">${esc(tipo)}</td><td style="text-align:left">${esc((f.fundo || {}).Gestor || "—")}</td><td>${reais(pl)}</td><td>${num(cot, 0)}</td>
                <td>${ate}</td><td>${n30 ? `<b>${n30}</b>` : "—"}</td></tr>`; }).join("")}</table></div></div>
          ${empresas.length ? `<div class="painel largo"><h2>Empresas monitoradas (${empresas.length})</h2><div class="rolagem"><table class="tabela tabela-fundos">
            <tr><th style="text-align:left">Empresa</th><th style="text-align:left">Setor</th><th style="text-align:left">Último fato relevante</th><th>Novidades em 30 dias</th></tr>
            ${empresas.map(({ ticker: t, nome: n }) => { const ev = evEmp[t] || [], fato = ev.find((d) => d.categoria === "fato");
              const n30 = ev.filter((d) => diasAtras(d.data) <= 30).length;
              return `<tr><td style="text-align:left"><a href="#/on/empresa/${esc(t)}">${esc(t)}</a><div class="sub">${esc(n || "")}</div></td>
                <td style="text-align:left">${esc(setorEmp[t] || "—")}</td>
                <td style="text-align:left;white-space:normal">${fato ? `${dataBR(fato.data)} · ${fato.link ? `<a href="${esc(fato.link)}" target="_blank" rel="noopener">${esc(fato.assunto)}</a>` : esc(fato.assunto)}` : "—"}</td>
                <td>${n30 ? `<b>${n30}</b>` : "—"}</td></tr>`; }).join("")}</table></div></div>` : ""}</div>`;

      const desenharNovidades = () => {
        const F = FILTRO_NOVIDADES;
        const base_ = novidades.filter((n) => diasAtras(n.data) <= F.dias && (!F.fundo || n.c === F.fundo));
        const n = {}; base_.forEach((x) => { n[x.cat] = (n[x.cat] || 0) + 1; });
        document.getElementById("nov-cat").innerHTML = [`<button data-cat="" class="${!F.cat ? "ativo" : ""}">Todas (${base_.length})</button>`,
          ...CATEGORIAS_NOVIDADE.filter(([k]) => n[k]).map(([k, r]) => `<button data-cat="${k}" class="${F.cat === k ? "ativo" : ""}">${r} (${n[k]})</button>`)].join("");
        const itens = base_.filter((x) => !F.cat || x.cat === F.cat);
        document.getElementById("nov-lista").innerHTML = itens.length ? `<div class="rolagem rolagem-y" style="max-height:520px"><table class="tabela tabela-novidades">
          <tr><th>Data</th><th style="text-align:left">Fundo / empresa</th><th style="text-align:left">Tipo</th><th style="text-align:left">Novidade</th><th></th></tr>
          ${itens.map((x) => `<tr><td>${dataBR(x.data)}</td><td style="text-align:left"><a href="${linkFundo(x.c)}">${esc(curto(x.c))}</a></td>
            <td style="text-align:left"><span class="etiqueta etiqueta-${x.cat}">${NOME_CATEGORIA_NOVIDADE[x.cat]}</span>${diasAtras(x.data) <= 7 ? ' <span class="etiqueta etiqueta-novo">novo</span>' : ""}</td>
            <td style="text-align:left">${x.texto}</td><td>${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">abrir</a>` : ""}</td></tr>`).join("")}</table></div>`
          : `<p class="sub">Nenhuma novidade no período para ${F.fundo ? (F.fundo.startsWith("emp:") ? "esta empresa" : "este fundo") : "os fundos e empresas monitorados"}.</p>`;
      };
      desenharNovidades();
      document.getElementById("nov-dias").addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        FILTRO_NOVIDADES.dias = Number(b.dataset.d); FILTRO_NOVIDADES.cat = "";
        document.querySelectorAll("#nov-dias button").forEach((x) => x.classList.toggle("ativo", x === b));
        desenharNovidades();
      });
      document.getElementById("nov-cat").addEventListener("click", (ev) => {
        const b = ev.target.closest("button[data-cat]"); if (!b) return;
        FILTRO_NOVIDADES.cat = b.dataset.cat; desenharNovidades();
      });
      document.getElementById("nov-fundo").addEventListener("change", (ev) => { FILTRO_NOVIDADES.fundo = ev.target.value; FILTRO_NOVIDADES.cat = ""; desenharNovidades(); });
    },
    lista: async () => {
      const lista = await listaMonitorados();
      const editavel = MODO_MONIT !== "publicado";
      const origem = {
        servidor: "Lista do projeto (config/monitoramento.csv), a mesma para todo o time. Cada inclusão ou remoção é salva sozinha na branch e o histórico completo dos fundos novos é buscado em seguida.",
        publicado: "Lista do projeto (config/monitoramento.csv), só para leitura no site publicado.",
        local: "Lista salva neste navegador (o servidor local do projeto não está rodando). Use Exportar e Importar para levá-la a outra pessoa ou computador.",
      }[MODO_MONIT];
      area().innerHTML = `${editavel ? `<div class="painel" style="margin-bottom:14px"><h2>Adicionar fundos</h2>
          <p class="sub" style="margin-top:0">Cole um ou mais CNPJs (com ou sem pontuação), separados por vírgula, espaço ou um por linha. Vale para fundos líquidos e estruturados.</p>
          <textarea id="monit-cnpjs" class="filtro monit-texto" rows="4" placeholder="Cole aqui os CNPJs"></textarea>
          <div class="seletor" style="margin-top:10px"><button id="monit-adicionar" class="ativo">Adicionar ao monitoramento</button></div>
          <div id="monit-resultado" style="margin-top:10px"></div></div>` : ""}
        <div class="painel"><div class="cabecalho" style="margin-bottom:8px"><div><h2 style="margin:0">Fundos sob monitoramento (${lista.length})</h2>
            <div class="sub">${origem}</div><div class="sub" id="monit-estado"></div></div>
          <div class="seletor"><button id="monit-exportar" ${lista.length ? "" : "disabled"}>Exportar lista (CSV)</button>
            ${editavel ? '<button id="monit-importar">Importar lista</button><input type="file" id="monit-arquivo" accept=".csv,.txt" hidden>' : ""}</div></div>
        ${lista.length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Fundo</th><th>CNPJ</th><th>Tipo</th><th>Monitorado desde</th><th></th></tr>
          ${lista.map((x) => { const b = base[x.cnpj];
            const tipo = !b ? "—" : b.grupo === "est" ? NOME_TIPO_EST[b.linha[b.C.tipo]] : b.linha[b.C.classe];
            return `<tr><td style="text-align:left">${b ? `<a href="${linkFundo(x.cnpj)}">${esc(nome(x.cnpj))}</a>` : '<span class="sub">sem dados na base atual</span>'}</td>
              <td style="white-space:nowrap">${cnpjBR(x.cnpj)}</td><td>${esc(tipo || "—")}</td><td>${dataBR(x.desde)}</td>
              <td>${editavel ? `<button class="botao-remover" data-cnpj="${x.cnpj}">Remover</button>` : ""}</td></tr>`; }).join("")}</table></div>`
          : `<p class="sub">A lista está vazia.${editavel ? " Adicione fundos na caixa acima ou importe uma lista exportada." : ""}</p>`}
        <div class="sub" id="monit-aviso" style="margin-top:8px"></div></div>`;
      const aviso = (t) => { document.getElementById("monit-aviso").textContent = t; };
      // servidor: mostra o que aconteceu no git e no histórico, e acompanha enquanto a busca do histórico roda
      const estado = () => {
        const el = document.getElementById("monit-estado");
        if (!el || MODO_MONIT !== "servidor") return;
        el.textContent = [ESTADO_MONIT.git, ESTADO_MONIT.historico].filter(Boolean).join(" · ");
        if (ESTADO_MONIT.rodando) setTimeout(async () => {
          if (!document.getElementById("monit-estado")) return;
          try { ESTADO_MONIT = await (await fetch("/api/monitoramento", { cache: "no-store" })).json(); } catch (e) { return; }
          estado();
        }, 4000);
      };
      estado();
      document.getElementById("monit-exportar").addEventListener("click", () => {
        const linhas = [["cnpj", "nome", "monitorado_desde"], ...lista.map((x) => [cnpjBR(x.cnpj), nome(x.cnpj) || "", x.desde || ""])];
        const csv = "﻿" + linhas.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\r\n");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        a.download = `monitoramento_fundos_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
      if (!editavel) return;
      area().querySelectorAll(".botao-remover").forEach((b) => b.addEventListener("click", async () => {
        b.disabled = true;
        await alterarMonitorados({ remover: [b.dataset.cnpj] }, base);
        await desenhar.lista();
      }));
      document.getElementById("monit-adicionar").addEventListener("click", async (ev) => {
        const cnpjs = cnpjsDoTexto(document.getElementById("monit-cnpjs").value);
        if (!cnpjs.length) { document.getElementById("monit-resultado").innerHTML = '<p class="neg">Nenhum CNPJ encontrado no texto.</p>'; return; }
        ev.target.disabled = true;
        const r = await alterarMonitorados({ adicionar: cnpjs }, base);
        const resultado = `${r.erro ? `<p class="neg">${esc(r.erro)}</p>` : ""}
          ${(r.novos || []).length ? `<p class="pos">Adicionados (${r.novos.length}): ${r.novos.map((c) => esc(curto(c))).join(" · ")}</p>` : ""}
          ${(r.repetidos || []).length ? `<p class="sub">Já estavam na lista: ${r.repetidos.map(cnpjBR).join(" · ")}</p>` : ""}
          ${(r.recusados || []).length ? `<p class="neg">Não encontrados entre os fundos ativos da pesquisa (não adicionados): ${r.recusados.map(cnpjBR).join(" · ")}</p>` : ""}`;
        await desenhar.lista();
        document.getElementById("monit-resultado").innerHTML = resultado;
        if (!(r.novos || []).length) document.getElementById("monit-cnpjs").value = cnpjs.map(cnpjBR).join("\n");
      });
      const arquivo = document.getElementById("monit-arquivo");
      document.getElementById("monit-importar").addEventListener("click", () => arquivo.click());
      arquivo.addEventListener("change", async () => {
        const f = arquivo.files[0]; if (!f) return;
        const texto = await f.text();
        const datas = {};   // mantém a data "monitorado desde" do arquivo exportado (na lista do navegador)
        texto.split(/\r?\n/).forEach((l) => { const c = cnpjsDoTexto(l)[0], d = (l.match(/\d{4}-\d{2}-\d{2}/) || [])[0]; if (c && d) datas[c] = d; });
        const r = await alterarMonitorados({ adicionar: cnpjsDoTexto(texto) }, base, datas);
        await desenhar.lista();
        aviso(`${(r.novos || []).length} fundo(s) importado(s)${(r.novos || []).length ? "" : " (todos já estavam na lista ou não foram encontrados)"}.`);
      });
    },
    empresas: async () => {
      if (!INDICE.length) INDICE = await dados("dados/empresas.json").catch(() => []);
      const lista = await listaEmpresasMonit();
      const editavel = MODO_MONIT_EMP !== "publicado";
      const porId = Object.fromEntries(INDICE.map((e) => [e.id, e]));
      const origem = {
        servidor: "Lista do projeto (config/monitoramento_empresas.csv), a mesma para todo o time. Cada inclusão ou remoção é salva sozinha na branch.",
        publicado: "Lista do projeto (config/monitoramento_empresas.csv), só para leitura no site publicado.",
        local: "Lista salva neste navegador (o servidor local do projeto não está rodando).",
      }[MODO_MONIT_EMP];
      area().innerHTML = `${editavel ? `<div class="painel" style="margin-bottom:14px"><h2>Adicionar empresas</h2>
          <p class="sub" style="margin-top:0">Digite um ou mais tickers (ex.: RAIZ4, PETR4), separados por vírgula ou espaço. Vale para as empresas
            e instituições financeiras da seção Empresas. Os fatos relevantes, comunicados ao mercado, avisos aos acionistas e resultados (releases e demonstrações) passam a aparecer em
            <b>Informações relevantes</b>, na aba Monitoramento.</p>
          <input id="monit-tickers" class="filtro" list="monit-sugestoes" placeholder="Tickers" style="min-width:260px">
          <datalist id="monit-sugestoes">${INDICE.map((e) => `<option value="${esc(e.id)}">${esc(e.nome)}</option>`).join("")}</datalist>
          <div class="seletor" style="margin-top:10px"><button id="monit-adicionar-emp" class="ativo">Adicionar ao monitoramento</button></div>
          <div id="monit-resultado-emp" style="margin-top:10px"></div></div>` : ""}
        <div class="painel"><h2 style="margin:0">Empresas sob monitoramento (${lista.length})</h2><div class="sub" style="margin-bottom:8px">${origem}</div>
        ${lista.length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Empresa</th><th>Ticker</th><th style="text-align:left">Setor</th><th>Monitorada desde</th><th></th></tr>
          ${lista.map((x) => `<tr><td style="text-align:left"><a href="#/on/empresa/${esc(x.ticker)}">${esc(x.nome || (porId[x.ticker] || {}).nome || x.ticker)}</a></td>
            <td>${esc(x.ticker)}</td><td style="text-align:left">${esc((porId[x.ticker] || {}).setor || "—")}</td><td>${dataBR(x.desde)}</td>
            <td>${editavel ? `<button class="botao-remover" data-ticker="${esc(x.ticker)}">Remover</button>` : ""}</td></tr>`).join("")}</table></div>`
          : `<p class="sub">A lista está vazia.${editavel ? " Adicione empresas na caixa acima." : ""}</p>`}</div>`;
      if (!editavel) return;
      area().querySelectorAll(".botao-remover").forEach((b) => b.addEventListener("click", async () => {
        b.disabled = true;
        await alterarEmpresasMonit({ remover: [b.dataset.ticker] });
        await desenhar.empresas();
      }));
      document.getElementById("monit-adicionar-emp").addEventListener("click", async (ev) => {
        const tickers = tickersDoTexto(document.getElementById("monit-tickers").value);
        if (!tickers.length) { document.getElementById("monit-resultado-emp").innerHTML = '<p class="neg">Nenhum ticker encontrado no texto.</p>'; return; }
        ev.target.disabled = true;
        const r = await alterarEmpresasMonit({ adicionar: tickers });
        const resultado = `${r.erro ? `<p class="neg">${esc(r.erro)}</p>` : ""}
          ${(r.novos || []).length ? `<p class="pos">Adicionadas (${r.novos.length}): ${r.novos.map(esc).join(" · ")}</p>` : ""}
          ${(r.repetidos || []).length ? `<p class="sub">Já estavam na lista: ${r.repetidos.map(esc).join(" · ")}</p>` : ""}
          ${(r.recusados || []).length ? `<p class="neg">Não encontradas entre as empresas do painel (não adicionadas): ${r.recusados.map(esc).join(" · ")}</p>` : ""}`;
        await desenhar.empresas();
        document.getElementById("monit-resultado-emp").innerHTML = resultado;
      });
    },
  };
  if (!desenhar[ABA_MONITORAMENTO]) ABA_MONITORAMENTO = "monitoramento";
  await desenhar[ABA_MONITORAMENTO]();
  document.getElementById("abas-monit").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_MONITORAMENTO = b.dataset.k;
    document.querySelectorAll("#abas-monit button").forEach((x) => x.classList.toggle("ativo", x === b));
    limparGraficos();
    await desenhar[ABA_MONITORAMENTO]();
  });
}

async function paginaEstruturados(tipo = "") {
  const { meta, fundos: todos } = await dadosGz("dados/estruturados/indice.json.gz");
  const C = Object.fromEntries(meta.colunas.map((c, i) => [c, i]));
  const fundos = todos.filter((f) => !tipo || f[C.tipo] === tipo);
  // ticker na B3 dos fundos listados (pipeline/tickers_fundos.py; FI-Infra também de pipeline/fiinfra.py)
  const [tk, fi] = await Promise.all([dados("dados/estruturados/tickers.json").catch(() => null), dadosGz("dados/estruturados/fiinfra.json.gz").catch(() => null)]);
  const TICKER = { ...Object.fromEntries(((fi || {}).fundos || []).map((x) => [x.cnpj, x.ticker])), ...((tk || {}).tickers || {}) };
  if (FILTRO_EST.tipo !== tipo) { FILTRO_EST.tipo = tipo; FILTRO_EST.categoria = ""; FILTRO_EST.limite = 100; }
  const publicos = [...new Set(fundos.map((f) => f[C.publico]).filter(Boolean))].sort();
  const cols = tipo ? COLUNAS_EST[tipo] : null;
  app.innerHTML = `<div class="cabecalho"><div><h1>${tipo ? `Fundos estruturados · ${NOME_TIPO_EST[tipo]}` : "Fundos estruturados"}</h1>
      <div class="sub">Pesquisa de fundos da CVM · ${num(fundos.length, 0)} classes ativas · fonte: dados abertos da CVM (cadastro, informes mensais
      e quadrimestrais, documentos)${!tipo || tipo === "fiinfra" ? "; FI-Infra: os listados na B3, com rendimentos e documentos da B3" : ""}.</div></div></div>
    ${abasProdutos("estruturados")}${abasEstruturados(tipo)}
    <div class="seletor categorias-fundos" id="categorias" style="margin-bottom:12px"></div>
    <div class="painel" style="margin-bottom:14px"><div class="filtros-fundos">
      <input class="filtro" id="q" type="search" placeholder="Nome, CNPJ, gestor ou ticker" value="${esc(FILTRO_EST.q)}">
      <select class="filtro" id="publico"><option value="">Público-alvo: todos</option>${publicos.map((o) =>
        `<option ${FILTRO_EST.publico === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>
      <select class="filtro" id="ordem">${[["pl", "Maior patrimônio"], ["cotistas", "Mais cotistas"], ...(cols ? [["a", `Maior ${cols[0][0].toLowerCase()}`], ["b", `Maior ${cols[1][0].toLowerCase()}`]] : []),
        ["nome", "Nome (A-Z)"]].map(([k, n]) => `<option value="${k}" ${FILTRO_EST.ordem === k ? "selected" : ""}>${n}</option>`).join("")}</select>
      <label class="marcar"><input type="checkbox" id="exclusivos" ${FILTRO_EST.exclusivos ? "checked" : ""}> Incluir exclusivos</label>
      <label class="marcar"><input type="checkbox" id="todas" ${FILTRO_EST.todas ? "checked" : ""}> Incluir pré-operacionais e em liquidação</label>
    </div></div>
    <div class="painel"><h2 id="titulo-fundos">Fundos</h2><div class="rolagem"><table class="tabela tabela-fundos"><thead><tr>
      <th style="text-align:left">Fundo</th><th style="text-align:left">Ticker</th><th>CNPJ</th><th style="text-align:left">Gestor</th>${tipo ? "" : "<th>Tipo</th>"}<th style="text-align:left">Categoria</th>
      <th>Patrimônio</th><th>Cotistas</th>${cols ? cols.map(([n]) => `<th>${n}</th>`).join("") : ""}</tr></thead><tbody id="corpo-fundos"></tbody></table></div>
      <div id="mais-fundos" style="margin-top:10px"></div>
      ${Object.keys(meta.avisos || {}).length ? `<div class="sub" style="margin-top:8px">Partes que não atualizaram nesta rodada: ${esc(Object.keys(meta.avisos).join(", "))}.</div>` : ""}</div>`;
  const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const textos = fundos.map((f) => normal(`${f[C.nome]} ${f[C.gestor]} ${f[C.cnpj]} ${cnpjBR(f[C.cnpj])} ${TICKER[f[C.cnpj]] || ""}`));
  const desenhar = () => {
    const F = FILTRO_EST, q = normal(F.q.trim()).split(/\s+/).filter(Boolean);
    const base = fundos.map((f, i) => [f, i]).filter(([f, i]) => (F.exclusivos || f[C.exclusivo] !== "S") && (F.todas || f[C.situacao] === "N")
      && (!F.publico || f[C.publico] === F.publico) && q.every((p) => textos[i].includes(p))).map(([f]) => f);
    const chaveCat = (f) => (tipo ? f[C.categoria] : NOME_TIPO_EST[f[C.tipo]]);
    const lista = base.filter((f) => !F.categoria || chaveCat(f) === F.categoria);
    const n = {};
    base.forEach((f) => { const k = chaveCat(f) || "Não informado"; n[k] = (n[k] || 0) + 1; });
    document.getElementById("categorias").innerHTML = [`<button data-cat="" class="${!F.categoria ? "ativo" : ""}">Todas (${num(base.length, 0)})</button>`,
      ...Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => `<button data-cat="${esc(k)}" class="${F.categoria === k ? "ativo" : ""}">${esc(k)} (${num(c, 0)})</button>`)].join("");
    const k = { pl: C.pl, cotistas: C.cotistas, a: C.a, b: C.b }[F.ordem];
    lista.sort(F.ordem === "nome" ? (x, y) => String(x[C.nome]).localeCompare(String(y[C.nome]), "pt-BR") : (x, y) => (y[k] ?? -Infinity) - (x[k] ?? -Infinity));
    document.getElementById("titulo-fundos").textContent = `Fundos (${num(lista.length, 0)})`;
    document.getElementById("corpo-fundos").innerHTML = lista.slice(0, F.limite).map((f) => `<tr>
      <td style="text-align:left"><a href="#/produtos/${f[C.tipo] === "fiinfra" ? "fundo" : "estruturado"}/${f[C.cnpj]}">${esc(f[C.nome])}</a>${f[C.exclusivo] === "S" ? '<span class="etiqueta">exclusivo</span>' : ""}
        ${f[C.situacao] !== "N" ? `<span class="etiqueta">${SITUACAO_FUNDO[f[C.situacao]] || ""}</span>` : ""}</td>
      <td style="text-align:left"><b>${esc(TICKER[f[C.cnpj]] || "—")}</b></td>
      <td class="sub" style="white-space:nowrap">${cnpjBR(f[C.cnpj])}</td><td style="text-align:left">${esc(f[C.gestor] || "—")}</td>
      ${tipo ? "" : `<td>${NOME_TIPO_EST[f[C.tipo]]}</td>`}<td style="text-align:left">${esc(f[C.categoria] || "—")}</td>
      <td>${reais(f[C.pl])}</td><td>${num(f[C.cotistas], 0)}</td>
      ${cols ? cols.map(([, fmt], j) => `<td>${fmt(f[j ? C.b : C.a])}</td>`).join("") : ""}</tr>`).join("")
      || `<tr><td colspan="9" class="sub">Nenhum fundo com esses filtros.</td></tr>`;
    document.getElementById("mais-fundos").innerHTML = lista.length > F.limite
      ? `<div class="seletor"><button id="botao-mais">Mostrar mais ${num(Math.min(100, lista.length - F.limite), 0)} (de ${num(lista.length, 0)})</button></div>` : "";
  };
  desenhar();
  app.querySelector(".filtros-fundos").addEventListener("input", (ev) => {
    const el = ev.target;
    FILTRO_EST[el.id] = el.type === "checkbox" ? el.checked : el.value;
    FILTRO_EST.limite = 100;
    desenhar();
  });
  document.getElementById("mais-fundos").addEventListener("click", (ev) => { if (ev.target.id === "botao-mais") { FILTRO_EST.limite += 100; desenhar(); } });
  document.getElementById("categorias").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-cat]"); if (!b) return;
    FILTRO_EST.categoria = b.dataset.cat; FILTRO_EST.limite = 100; desenhar();
  });
}

// ---------- página de um fundo estruturado ----------
// ---------- Fundos.NET (fundos estruturados monitorados) — pipeline/fundosnet.py ----------
// Categoria de cada documento do Fundos.NET nas Informações relevantes do Monitoramento
function categoriaFnet(d) {
  const c = d.categoria || "", t = d.tipo || "";
  if (/Fato Relevante/.test(c)) return "fato";
  if (/Assembleia/.test(c)) return "assembleia";
  if (/Regulamento/.test(c) || /Regulamento/.test(t)) return "regulamento";
  if (/Demonstra/.test(t)) return "demonstracoes";
  if (/Rating|Relatório/.test(t) || /Relatórios/.test(c)) return "relatorios";
  if (/Informes Peri/.test(c)) return "informes";
  if (/Oferta|Emissão/.test(c + t)) return "ofertas";
  return "outros";
}
const dataFnet = (s) => (s && /^\d{2}\/\d{2}\/\d{4}/.test(s) ? `${s.slice(6, 10)}-${s.slice(3, 5)}-${s.slice(0, 2)}` : null);   // "21/10/2026 17:37" -> ISO
function resumoFnet(d) {
  const r = d.resumo || {};
  const partes = [];
  if (r.acao || r.notas) partes.push([r.agencia, r.acao, (r.notas || []).join(", ")].filter(Boolean).join(" · "));
  if ((r.remuneracao || []).length) partes.push(`remuneração ${r.remuneracao.join("; ")}`);
  if ((r.series || []).length) partes.push(r.series.join("; "));
  if (r.parecer) partes.push(`parecer ${r.parecer}${r.auditor ? ` (${r.auditor})` : ""}`);
  if (r.taxa_administracao) partes.push(`taxa de administração ${r.taxa_administracao}`);
  if (r.trecho) partes.push(r.trecho.slice(0, 220) + (r.trecho.length > 220 ? "…" : ""));
  return partes.join(" · ");
}
const NOMES_SETOR_FIDC = { COMERC: "Comercial", SERV: "Serviços", AGRONEG: "Agronegócio", INDUST: "Industrial", IMOBIL: "Imobiliário",
  FINANC_CRED_CORPOR: "Crédito corporativo", FINANC_OUTRO: "Financeiro (outros)", FINANC_CRED_PESSOA: "Financeiro · crédito pessoal",
  FINANC_CRED_CONSIG: "Financeiro · consignado", FINANC_MIDMARKET: "Financeiro · middle market", FINANC_VEICULO: "Financeiro · veículos",
  FACTOR: "Factoring", VAREJO: "Varejo", ARREND: "Arrendamento" };
const NOMES_PRAZO = { 30: "até 30 dias", "31_60": "31 a 60", "61_90": "61 a 90", "91_120": "91 a 120", "121_150": "121 a 150", "151_180": "151 a 180",
  "181_360": "181 a 360", "361_720": "1 a 2 anos", "721_1080": "2 a 3 anos", 1080: "acima de 3 anos" };

// ---------- Relatórios: FII (informes mensal e trimestral do Fundos.NET) ----------
const NOMES_ATIVO_FII = { ImoveisRendaAcabados: "Imóveis para renda", ImoveisRendaConstrucao: "Imóveis em construção", ImoveisVendaAcabados: "Imóveis para venda",
  ImoveisVendaConstrucao: "Imóveis para venda em construção", Terrenos: "Terrenos", OutrosDireitosReais: "Outros direitos reais",
  AcoesSociedadesAtivFII: "Participações em SPE", CotasSociedadesAtivFII: "Cotas de sociedades", FII: "Cotas de FII", CRI: "CRI", LCI: "LCI", LIG: "LIG",
  CEPAC: "CEPAC", FundosRendaFixa: "Fundos de renda fixa", TitulosPublicos: "Títulos públicos", TitulosPrivados: "Títulos privados", Acoes: "Ações",
  Debentures: "Debêntures", FIA: "FIA", FIP: "FIP", FDIC: "FIDC", OutrasCotasFI: "Outros fundos", NotasPromissorias: "Notas promissórias",
  NotasComerciais: "Notas comerciais", Disponibilidades: "Caixa" };
const NOMES_PASSIVO_FII = { RendimentosDistribuir: "Rendimentos a distribuir", TxAdministracaoPagar: "Taxa de administração a pagar", TxPerformancePagar: "Taxa de performance a pagar",
  ObrigacoesAquisicaoImov: "Obrigações por aquisição de imóveis", AdiantamentoVendaImov: "Adiantamento por venda de imóveis", AdiantamentoAlugueis: "Aluguéis adiantados",
  ObrigacoesSecRecebiveis: "Obrigações por securitização de recebíveis", InstrumentosFinancDerivativos: "Derivativos", ProvisoesContigencias: "Provisões para contingências",
  OutrosValoresPagar: "Outros valores a pagar" };
const NOMES_COTISTA_FII = { PessoaFisica: "Pessoa física", PJNaoFinanceira: "PJ não financeira", BancoComercial: "Banco comercial", CorretoraDistribuidora: "Corretora/distribuidora",
  OutrasPJFinanceiras: "Outras PJ financeiras", InvestidoresNaoResidentes: "Investidor não residente", EntidadeAbertaPrevCompl: "Previdência aberta",
  EntidadeFechadaPrevCompl: "Previdência fechada", RegimeProprioPrevServPub: "RPPS", SociedadeSeguradora: "Seguradora", SociedadeCapitalizacao: "Capitalização",
  FundosInvImobiliario: "FII", OutrosFundosInv: "Outros fundos", DistribuidoresFundo: "Distribuidores", OutrosTipos: "Outros" };
const NOMES_RESULTADO_FII = { ResultadoFinanLiqAcumulado: "Resultado financeiro líquido acumulado", PercentResultFinanLiqAcumulado: "95% do resultado (mínimo a distribuir)",
  ResultadoFinanceiroExcedeMinimo: "Resultado que excede o mínimo", RendimentosDeclarados: "Rendimentos declarados", RendimentosPagosAntec: "Rendimentos já pagos",
  RendimentoPagar: "Rendimentos a pagar", ParcelaDistribuidaTriSeguinte: "Parcela distribuída no trimestre seguinte", LucroContabil: "Lucro contábil",
  ResultadoLiquidoDeclarado: "Resultado declarado / resultado" };

function htmlFii(FN, A, S, codPrincipal, provPrincipal, dy12) {
  const T = FN.trimestral_atual, ST = FN.serie_trimestral;
  const rent12 = S ? S.rent.slice(-12).filter((v) => v != null).reduce((a, r) => a * (1 + r), 1) - 1 : null;
  const tab = (linhas, cab) => `<div class="rolagem">${tabelaPares(linhas, cab)}</div>`;
  return `<div class="grade-cartoes">
      ${cartao("Patrimônio", reais(A.pl), `informe mensal de ${esc(A.competencia)}`)}${cartao("Valor patrimonial da cota", `R$ ${num(A.vp, 2)}`)}
      ${cartao("Cotistas", num(A.cotistas, 0))}${cartao("Dividend yield 12 meses", pct(dy12, 2), `${pct(A.dy, 2)} no mês`)}
      ${cartao("Rentabilidade patrimonial 12m", `<span class="${classeSinal(rent12)}">${pct(rent12, 2)}</span>`, `${pct(A.rent, 2)} no mês`)}
      ${provPrincipal.length ? cartao(`Último rendimento (${esc(codPrincipal)})`, `R$ ${num(provPrincipal[provPrincipal.length - 1][2], 2)}`, `por cota · pago em ${dataBR(provPrincipal[provPrincipal.length - 1][3])}`) : ""}
      ${T ? `${cartao("Vacância física", pct(T.vacancia, 1), `média ponderada pela área · ${esc(T.competencia)}`)}${cartao("Inadimplência", pct(T.inadimplencia, 1), "ponderada pelas receitas")}
        ${cartao("Imóveis", num(T.n_imoveis, 0), `${num(T.area, 0)} m² de área`)}` : ""}</div>
    <div class="grade">
      <div class="grupo-fnet"><h3>Patrimônio e cotas</h3></div>
      <div class="painel"><h2>Patrimônio e cotistas</h2><div class="grafico" id="fn-fii-pl"></div></div>
      <div class="painel"><h2>Valor patrimonial da cota</h2><div class="grafico" id="fn-fii-vp"></div></div>
      <div class="grupo-fnet"><h3>Rendimentos</h3></div>
      ${provPrincipal.length ? `<div class="painel"><h2>Rendimento por cota (${esc(codPrincipal)})</h2><div class="grafico" id="fn-fii-prov"></div></div>` : ""}
      <div class="painel"><h2>Dividend yield e rentabilidade patrimonial no mês</h2><div class="grafico" id="fn-fii-dy"></div></div>
      <div class="grupo-fnet"><h3>Ativos e passivo</h3></div>
      <div class="painel"><h2>Composição dos ativos</h2><div class="sub">SPE: participações em sociedades; crédito: CRI, LCI e outros títulos; caixa: disponibilidades e renda fixa.</div><div class="grafico" id="fn-fii-ativos"></div></div>
      <div class="painel"><h2>Passivo e rendimentos a distribuir</h2><div class="grafico" id="fn-fii-passivo"></div></div>
      ${ST ? `<div class="grupo-fnet"><h3>Imóveis (informe trimestral ${esc(T.competencia)})</h3></div>
        <div class="painel"><h2>Vacância física e inadimplência por trimestre</h2><div class="grafico" id="fn-fii-vac"></div></div>
        <div class="painel"><h2>Receita por setor dos inquilinos</h2><div class="grafico" id="fn-fii-setor"></div></div>
        <div class="painel"><h2>Maiores imóveis (% das receitas do fundo)</h2><div class="grafico" id="fn-fii-imoveis"></div></div>
        <div class="painel"><h2>Área e número de imóveis</h2><div class="grafico" id="fn-fii-area"></div></div>
        <div class="painel largo"><h2>Imóveis (${num(T.n_imoveis, 0)})</h2><div class="rolagem rolagem-y" style="max-height:520px"><table class="tabela tabela-novidades">
          <tr><th style="text-align:left">Imóvel</th><th style="text-align:left">Endereço</th><th>Área (m²)</th><th>Vacância</th><th>Inadimplência</th><th>% das receitas</th><th style="text-align:left">Inquilinos (setor)</th></tr>
          ${T.imoveis.map((i) => `<tr><td style="text-align:left"><b>${esc(i.nome)}</b><div class="sub">${esc((i.tipo || "").replace(/^Imov/, "Imóveis ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase())}</div></td>
            <td style="text-align:left" class="sub">${esc(i.endereco)}</td><td>${num(i.area, 0)}</td><td class="${i.vacancia > 0 ? "neg" : ""}">${pct(i.vacancia, 1)}</td>
            <td class="${i.inadimplencia > 0 ? "neg" : ""}">${pct(i.inadimplencia, 1)}</td><td>${pct(i.receitas_fii, 2)}</td>
            <td style="text-align:left" class="sub">${esc((i.inquilinos || []).map(([s, p]) => `${s} ${pct(p, 0)}`).join(" · "))}</td></tr>`).join("")}</table></div></div>
        ${T.financeiros.length ? `<div class="painel"><h2>Ativos financeiros (FIIs, SPEs e outros)</h2><div class="rolagem rolagem-y" style="max-height:420px">${tabelaPares(T.financeiros.map(([t, n, c, q, v]) =>
          [esc(n), esc(c ? cnpjBR(String(c).replace(/\D/g, "").padStart(14, "0")) : "—"), num(q, 0), reais(v)]), ["Ativo", "CNPJ", "Quantidade", "Valor"])}</div></div>` : ""}
        <div class="painel"><h2>Distribuição do resultado (acumulado no semestre)</h2>${tab(Object.entries(T.resultado || {}).map(([k, v]) =>
          [esc(NOMES_RESULTADO_FII[k] || k), k === "ResultadoLiquidoDeclarado" ? pct(v, 1) : reais(v)]), ["Item", "Valor"])}</div>` : ""}
      <div class="grupo-fnet"><h3>Retrato do mês (${esc(A.competencia)})</h3></div>
      <div class="painel"><h2>Ativos</h2>${tab((A.composicao || []).map(([k, v]) => [esc(NOMES_ATIVO_FII[k] || k), reais(v)]), ["Ativo", "Valor"])}</div>
      <div class="painel"><h2>Passivo</h2>${tab([...Object.entries(A.passivo || {}).map(([k, v]) => [esc(NOMES_PASSIVO_FII[k] || k), reais(v)]),
        ["<b>Total do passivo</b>", reais(A.total_passivo)], ["<b>Patrimônio líquido</b>", reais(A.pl)]], ["Item", "Valor"])}</div>
      <div class="painel"><h2>Cotistas por tipo</h2>${tab(Object.entries(A.cotistas_tipo || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [esc(NOMES_COTISTA_FII[k] || k), num(v, 0)]), ["Tipo", "Cotistas"])}</div>
      <div class="painel"><h2>Despesas e classificação</h2>${tab([["Taxa de administração no mês", pct(A.taxa_adm, 3)], ["Custódia no mês", pct(A.taxa_custodia, 4)],
        ["Segmento", esc(A.segmento || "—")], ["Classificação", esc(A.classificacao || "—")], ["Gestão", esc(A.gestao || "—")]], ["Item", ""])}</div>`;
}

function graficosFii(FN, A, S, rotS, provPrincipal) {
  const T = FN.trimestral_atual, ST = FN.serie_trimestral;
  grafico(document.getElementById("fn-fii-pl"), { rotulos: rotS, eixoEsq: "reais", eixoDir: "numero", janela: 1000,
    series: [{ nome: "Patrimônio", tipo: "bar", cor: COR.roxo, valores: S.pl }, { nome: "Cotistas", tipo: "line", eixo: "dir", cor: COR.azul, valores: S.cotistas }] });
  grafico(document.getElementById("fn-fii-vp"), { rotulos: rotS, eixoEsq: "preco", janela: 1000, series: [{ nome: "Valor patrimonial da cota (R$)", tipo: "line", cor: COR.ambar, valores: S.vp }] });
  if (provPrincipal.length) grafico(document.getElementById("fn-fii-prov"), { rotulos: provPrincipal.map((p) => mesAno(p[0])), eixoEsq: "preco", janela: 1000,
    series: [{ nome: "Rendimento por cota (R$)", tipo: "bar", cor: COR.ambar, valores: provPrincipal.map((p) => p[2]) }] });
  grafico(document.getElementById("fn-fii-dy"), { rotulos: rotS, eixoEsq: "pct", janela: 1000,
    series: [{ nome: "Dividend yield", tipo: "bar", cor: COR.ambar, valores: S.dy }, { nome: "Rentab. patrimonial", tipo: "line", cor: COR.azul, valores: S.rent }] });
  grafico(document.getElementById("fn-fii-ativos"), { rotulos: rotS, eixoEsq: "reais", janela: 1000,
    series: [["Imóveis", S.imoveis_vl, COR.ambar], ["SPE", S.participacoes_vl, "#5E9021"], ["FII", S.fiis_vl, COR.azul],
      ["Crédito", S.credito_vl, COR.ciano], ["Caixa", S.caixa_vl, COR.cinza]]
      .filter(([, v]) => v && v.some((x) => x)).map(([nome, valores, cor]) => ({ nome, tipo: "bar", pilha: "a", cor, valores })) });
  grafico(document.getElementById("fn-fii-passivo"), { rotulos: rotS, eixoEsq: "reais", janela: 1000,
    series: [{ nome: "Passivo total", tipo: "bar", cor: COR.roxo, valores: S.total_passivo }, { nome: "Rendimentos a distribuir", tipo: "line", cor: COR.ambar, valores: S.rendimentos_distribuir }] });
  if (!ST) return;
  const rotT = ST.trimestres.map((t) => (t && /^\d{2}\/\d{4}$/.test(t) ? `${Math.ceil(Number(t.slice(0, 2)) / 3)}T${t.slice(5)}` : t));
  grafico(document.getElementById("fn-fii-vac"), { rotulos: rotT, eixoEsq: "pct", janela: 1000,
    series: [{ nome: "Vacância física", tipo: "line", cor: COR.vermelho, valores: ST.vacancia }, { nome: "Inadimplência", tipo: "line", cor: COR.azul, valores: ST.inadimplencia }] });
  const set = (T.setores_inquilinos || []).slice(0, 12);
  const g1 = grafico(document.getElementById("fn-fii-setor"), { rotulos: set.map(([s]) => s), eixoEsq: "pct",
    series: [{ nome: "% das receitas do fundo", tipo: "bar", cor: COR.ambar, valores: set.map(([, v]) => v) }] });
  g1.setOption({ xAxis: { axisLabel: { interval: 0, rotate: 30, fontSize: 10 } }, grid: { bottom: 90 } });
  const top = (T.imoveis || []).slice(0, 12);
  const g2 = grafico(document.getElementById("fn-fii-imoveis"), { rotulos: top.map((i) => i.nome), eixoEsq: "pct",
    series: [{ nome: "% das receitas", tipo: "bar", cor: COR.azul, valores: top.map((i) => i.receitas_fii) }] });
  g2.setOption({ xAxis: { axisLabel: { interval: 0, rotate: 30, fontSize: 10 } }, grid: { bottom: 90 } });
  grafico(document.getElementById("fn-fii-area"), { rotulos: rotT, eixoEsq: "numero", eixoDir: "numero", janela: 1000,
    series: [{ nome: "Área (m²)", tipo: "bar", cor: COR.ambar, valores: ST.area }, { nome: "Imóveis", tipo: "line", eixo: "dir", cor: COR.azul, valores: ST.n_imoveis }] });
}

// ---------- Relatórios: FIP (informe quadrimestral da CVM e documentos de governança) ----------
function htmlFip(FN, f) {
  const q = f.serie_q || { datas: [] }, m = f.m || {}, docs = FN.documentos || [];
  const dfs = docs.filter((d) => /Demonstra/.test(d.tipo || ""));
  const ags = docs.filter((d) => d.categoria === "Assembleia");
  const ultDF = dfs.find((d) => d.resumo && d.resumo.parecer);
  const ag12 = ags.filter((d) => { const x = dataFnet(d.entrega); return x && (new Date() - new Date(x)) / 86400000 <= 365; }).length;
  const classePrincipal = (f.classes || []).slice().sort((a, b) => (b[2] || 0) * (b[3] || 0) - (a[2] || 0) * (a[3] || 0))[0];
  // valor da classe = cotas × valor da cota; quando passa muito do patrimônio, o administrador informou valor no campo de quantidade
  const valorClasse = (qt, v) => { const x = (qt || 0) * (v || 0); return m.pl && x > 2 * m.pl ? null : x; };
  return `<div class="grade-cartoes">
      ${cartao("Patrimônio", reais(m.pl), f.ref ? `informe de ${mesAno(f.ref)}` : "")}${cartao("Capital comprometido", reais(m.comprom))}
      ${cartao("Integralizado", pct(m.integr_pct, 1), "do capital comprometido")}${cartao("Cotistas", num(m.cotistas, 0))}
      ${classePrincipal ? cartao(`Cota da classe ${esc(classePrincipal[0])}`, `R$ ${num(classePrincipal[3], 2)}`, `${num(classePrincipal[2], 0)} cotas integralizadas`) : ""}
      ${cartao("Assembleias em 12 meses", num(ag12, 0), `${num(ags.length, 0)} no histórico`)}
      ${ultDF ? cartao("Última demonstração", esc(ultDF.resumo.parecer), `${esc(ultDF.resumo.auditor || "auditor não identificado")} · ${dataBR(dataFnet(ultDF.entrega))}`) : ""}</div>
    <div class="grade">
      ${q.datas.length ? `<div class="grupo-fnet"><h3>Patrimônio e capital (informe ${q.datas.length > 8 ? "trimestral e quadrimestral" : "quadrimestral"} da CVM)</h3></div>
        <div class="painel"><h2>Patrimônio, capital comprometido e integralizado</h2><div class="grafico" id="fn-fip-pl"></div></div>
        <div class="painel"><h2>% do capital integralizado e cotistas</h2><div class="grafico" id="fn-fip-integr"></div></div>` : ""}
      <div class="grupo-fnet"><h3>Cotas e cotistas</h3></div>
      <div class="painel"><h2>Classes de cotas</h2><div class="rolagem">${tabelaPares((f.classes || []).map(([c, n, qt, v, p, e]) =>
        [esc(c), num(n, 0), num(qt, 0), `R$ ${num(v, 2)}`, valorClasse(qt, v) == null ? '<span class="sub">inconsistente</span>' : reais(valorClasse(qt, v)), valorFundo("", p), valorFundo("", e)]),
        ["Classe", "Cotistas", "Cotas integralizadas", "Valor da cota", "Valor da classe", "Direitos políticos especiais", "Direitos econômicos distintos"])}</div></div>
      <div class="painel"><h2>Cotistas por tipo</h2><div class="rolagem">${tabelaPares(Object.entries(f.cotistas_tipo || {}).map(([k, v]) =>
        [esc(k.replace(/_/g, " ").toLowerCase()), num(v[0], 0), v[1] == null ? "—" : `${num(v[1], 2)}%`]), ["Tipo de cotista", "Cotistas", "% das cotas"])}</div></div>
      <div class="grupo-fnet"><h3>Governança</h3></div>
      <div class="painel largo"><h2>Assembleias (${ags.length})</h2><div class="rolagem rolagem-y" style="max-height:460px"><table class="tabela tabela-novidades">
        <tr><th>Data</th><th style="text-align:left">Documento</th><th style="text-align:left">Deliberações</th><th></th></tr>
        ${ags.map((d) => `<tr><td>${dataBR(dataFnet(d.entrega))}</td><td style="text-align:left">${esc(d.tipo)}${d.especie ? ` <span class="sub">(${esc(d.especie)})</span>` : ""}</td>
          <td style="text-align:left">${esc(((d.resumo || {}).trecho || "").slice(0, 400)) || '<span class="sub">—</span>'}</td><td><a href="${esc(d.link)}" target="_blank" rel="noopener">abrir</a></td></tr>`).join("")
          || '<tr><td colspan="4" class="sub">Nenhuma assembleia.</td></tr>'}</table></div></div>
      <div class="painel"><h2>Demonstrações financeiras (${dfs.length})</h2><div class="rolagem">${tabelaPares(dfs.map((d) => [dataBR(dataFnet(d.entrega)),
        esc(d.especie || d.tipo), esc((d.resumo || {}).parecer || ((d.resumo || {}).aviso ? "sem texto legível" : "—")), esc((d.resumo || {}).auditor || "—"),
        `<a href="${esc(d.link)}" target="_blank" rel="noopener">abrir</a>`]), ["Entregue", "Documento", "Parecer", "Auditor", ""])}</div></div>
      <div class="painel"><h2>Dados do informe quadrimestral</h2>${tabelaCampos(f.geral)}</div>`;
}

function graficosFip(f) {
  const q = f.serie_q || { datas: [] };
  if (!q.datas.length) return;
  const rot = q.datas.map((d) => mesAno(d));
  grafico(document.getElementById("fn-fip-pl"), { rotulos: rot, eixoEsq: "reais", janela: 1000,
    series: [{ nome: "Patrimônio", tipo: "bar", cor: COR.roxo, valores: q.pl }, { nome: "Comprometido", tipo: "line", cor: COR.azul, valores: q.comprom },
      { nome: "Integralizado", tipo: "line", cor: COR.ambar, valores: q.integr }] });
  grafico(document.getElementById("fn-fip-integr"), { rotulos: rot, eixoEsq: "pct", eixoDir: "numero", janela: 1000,
    series: [{ nome: "% integralizado", tipo: "line", cor: COR.ambar, valores: q.comprom.map((c, i) => (c && q.integr[i] != null ? q.integr[i] / c : null)) },
      { nome: "Cotistas", tipo: "line", eixo: "dir", cor: COR.azul, valores: q.cotistas }] });
}

function desenharFnet(area, FN, tipo, f = {}) {
  const A = FN.mensal_atual || {}, S = FN.serie_mensal, docs = FN.documentos || [];
  const porCat = (cat) => docs.filter((d) => categoriaFnet(d) === cat);
  const rotS = S ? S.meses.map((m) => (m && /^\d{2}\/\d{4}$/.test(m) ? rotuloPeriodo(`${m.slice(3)}-${m.slice(0, 2)}-01`, "mensal") : m)) : [];
  const trimestral = docs.find((d) => d.tipo === "Informe Trimestral" && d.resumo);
  const linhaDoc = (d) => `<tr><td>${dataBR(dataFnet(d.entrega))}</td><td style="text-align:left">${esc(d.tipo || d.categoria)}${d.especie ? ` <span class="sub">(${esc(d.especie)})</span>` : ""}</td>
    <td style="text-align:left">${esc(resumoFnet(d)) || '<span class="sub">—</span>'}</td><td><a href="${esc(d.link)}" target="_blank" rel="noopener">abrir</a></td></tr>`;
  const tabelaDocs = (lista, vazio) => (lista.length ? `<div class="rolagem rolagem-y" style="max-height:420px"><table class="tabela tabela-novidades">
    <tr><th>Entregue</th><th style="text-align:left">Documento</th><th style="text-align:left">Destaques</th><th></th></tr>${lista.map(linhaDoc).join("")}</table></div>` : `<p class="sub">${vazio}</p>`);
  const fidc = tipo === "fidc" && A.competencia;
  const maiorCed = fidc && (A.cedentes || []).length ? Math.max(...A.cedentes.map((c) => c[1] || 0)) : null;
  const nSeries = fidc ? Object.values(A.series || {}).reduce((n, l) => n + l.length, 0) : 0;
  const regs = docs.filter((d) => categoriaFnet(d) === "regulamento");
  // FII e Fiagro: informe mensal estruturado (patrimônio, cota patrimonial, rentabilidade, dividend yield, cotistas, ativos) e proventos
  const fii = (tipo === "fii" || tipo === "fiagro") && A.competencia && A.pl != null;
  const provs = FN.proventos || [];
  const codPrincipal = provs.length ? Object.entries(provs.reduce((c, p) => ({ ...c, [p[1]]: (c[p[1]] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0][0] : null;
  const provPrincipal = provs.filter((p) => p[1] === codPrincipal && p[5] === "Rendimento").sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const dy12 = fii && S ? S.dy.slice(-12).filter((v) => v != null).reduce((a, b) => a + b, 0) : null;
  const gerenciais = docs.filter((d) => /Gerencial/.test(d.tipo || ""));
  const fip = tipo === "fip";
  area.innerHTML = `
    ${fii ? htmlFii(FN, A, S, codPrincipal, provPrincipal, dy12) : fip ? htmlFip(FN, f) : ""}
    ${fidc ? `<div class="grade-cartoes">
      ${cartao("Patrimônio", reais(A.pl), `informe mensal de ${esc(A.competencia)}`)}${cartao("Direitos creditórios", reais(A.direitos_creditorios), `${reais(A.a_vencer)} a vencer`)}
      ${cartao("Inadimplência", pct(A.inadimplencia, 2), `${reais(A.vencidos)} vencidos e não pagos`)}
      ${cartao("Provisão para perdas", reais(A.provisao), A.direitos_creditorios ? `${pct((A.provisao || 0) / A.direitos_creditorios, 3)} dos direitos creditórios` : "")}
      ${cartao("Subordinação", pct(A.subordinacao, 1), "cotas não sênior / total")}${cartao("Maior cedente", maiorCed == null ? "—" : `${num(maiorCed, 1)}%`, "da carteira")}
      ${cartao("Compras no mês", reais((A.aquisicoes || {}).vl), `${num((A.aquisicoes || {}).qt, 0)} créditos`)}
      ${cartao("Risco A (SCR)", pct(A.scr_a, 1), "dos direitos creditórios nas notas AA e A")}
      ${cartao("Séries ativas", num(nSeries, 0), `${num(Object.values(A.cotistas || {}).reduce((a, b) => a + b, 0), 0)} cotistas`)}</div>` : ""}
    ${fii || fip ? "" : '<div class="grade">'}
      ${S && fidc ? `
        <div class="grupo-fnet"><h3>Carteira e risco de crédito</h3></div>
        <div class="painel"><h2>Patrimônio e direitos creditórios</h2><div class="grafico" id="fn-pl"></div></div>
        <div class="painel"><h2>Inadimplência e provisão (% dos direitos creditórios)</h2><div class="grafico" id="fn-inad"></div></div>
        <div class="painel"><h2>Inadimplentes por faixa de atraso</h2><div class="grafico" id="fn-atraso"></div></div>
        <div class="painel"><h2>Proteção e concentração</h2><div class="grafico" id="fn-protecao"></div></div>
        <div class="grupo-fnet"><h3>Compra e venda de direitos creditórios</h3></div>
        <div class="painel"><h2>Compras no mês e taxa de desconto média</h2><div class="grafico" id="fn-compras"></div>
          <div class="sub">Taxa média informada pelo administrador; valores acima de 100% foram descartados como erro de preenchimento.</div></div>
        <div class="painel"><h2>Recompras, substituições e vendas</h2><div class="grafico" id="fn-recompras"></div></div>
        <div class="grupo-fnet"><h3>Cotas</h3></div>
        <div class="painel"><h2>Captação, resgates e amortizações</h2><div class="grafico" id="fn-cotas"></div></div>
        <div class="painel"><h2>Cotistas</h2><div class="grafico" id="fn-cotistas"></div></div>
        <div class="grupo-fnet"><h3>Retrato do mês (${esc(A.competencia)})</h3></div>
        <div class="painel"><h2>Carteira por setor</h2><div class="grafico" id="fn-setor"></div></div>
        <div class="painel"><h2>Vencimento dos créditos a vencer</h2><div class="grafico" id="fn-prazo"></div></div>
        <div class="painel"><h2>Risco dos devedores (escala do Banco Central, % da carteira)</h2><div class="grafico" id="fn-scr"></div></div>
        <div class="painel"><h2>Ativo e passivo</h2><div class="rolagem">${tabelaPares([
          ["Créditos sem aquisição dos riscos", A.ativo.direitos_creditorios_sem_risco], ["Créditos com aquisição dos riscos", A.ativo.direitos_creditorios_com_risco],
          ["Cotas de fundos (FIF)", A.ativo.cotas_fif], ["Outros valores mobiliários", (A.ativo.valores_mobiliarios || 0) - (A.ativo.cotas_fif || 0) || null],
          ["Operações compromissadas", A.ativo.compromissadas], ["Títulos públicos", A.ativo.titulos_publicos], ["CDB", A.ativo.cdb],
          ["Outros ativos", A.ativo.outros_ativos], ["Disponibilidades", A.ativo.disponibilidades], ["Total do ativo", A.ativo.total],
          ["Passivo", A.passivo], ["Patrimônio líquido", A.pl], ["Patrimônio médio do mês", A.pl_medio]]
          .filter(([, v]) => v).map(([k, v]) => [esc(k), reais(v)]), ["Item", "Valor"])}</div></div>
        <div class="painel largo"><h2>Situação dos direitos creditórios</h2><div class="rolagem">${tabelaSituacaoFidc(A)}</div></div>
        <div class="painel"><h2>Cotistas por classe e tipo</h2>${tabelaPares(Object.entries(A.cotistas_tipo || {}).flatMap(([cls, t]) =>
          Object.entries(t).map(([k, v]) => [esc(cls), esc(NOMES_COTISTA_FIDC[k] || k), num(v, 0)])), ["Classe", "Tipo de cotista", "Cotistas"])}</div>
        <div class="painel largo"><h2>Séries de cotas</h2><div class="rolagem rolagem-y" style="max-height:460px"><table class="tabela">
          <tr><th style="text-align:left">Classe</th><th style="text-align:left">Série</th><th>Quantidade</th><th>Valor da cota</th><th>Patrimônio da série</th>
            <th>Rentab. no mês</th><th>Desempenho esperado</th><th>Desempenho realizado</th></tr>
          ${linhasSeriesFidc(A)}</table></div></div>
        <div class="painel largo"><h2>Movimento das cotas no mês</h2><div class="rolagem rolagem-y" style="max-height:420px">${tabelaPares(Object.entries(A.movimento || {}).flatMap(([b, l]) => l.map(([cls, s, v, q, vc]) =>
          [esc({ CAPT_MES: "Captação", RESG_MES: "Resgate", RESG_SOLIC: "Resgate solicitado", AMORT: "Amortização" }[b] || b), esc(cls), esc(s), reais(v),
            vc ? `R$ ${num(vc, 4)}` : q ? num(q, 0) : "—"])), ["Movimento", "Classe", "Série", "Valor", "Por cota / cotas"])}</div></div>` : ""}
      ${fii ? `<div class="grupo-fnet"><h3>Relatórios e documentos</h3></div><div class="painel"><h2>Relatórios gerenciais (${gerenciais.length})</h2>${tabelaDocs(gerenciais, "Nenhum relatório gerencial.")}</div>` : ""}
      ${!fidc && !fii && A && Object.keys(A).length > 2 ? `<div class="painel"><h2>Informe mensal estruturado (Fundos.NET)</h2>${tabelaCampos(Object.fromEntries(Object.entries(A).filter(([k]) => k !== "id")))}</div>` : ""}
      ${trimestral ? `<div class="painel largo"><h2>Relatório trimestral do gestor (${esc(trimestral.referencia || "")})</h2>
        ${trimestral.resumo.lastro && Object.keys(trimestral.resumo.lastro).length ? `<p class="sub" style="margin-top:0">Verificação de lastro: ${[
          trimestral.resumo.lastro.adimplentes ? `${trimestral.resumo.lastro.adimplentes[3]}% da carteira adimplente (${num(Number(trimestral.resumo.lastro.adimplentes[0]), 0)} créditos)` : "",
          trimestral.resumo.lastro.vencidos ? `${trimestral.resumo.lastro.vencidos[3]}% vencidos` : "",
          trimestral.resumo.lastro.sem_lastro ? `${trimestral.resumo.lastro.sem_lastro[0]} crédito(s) sem evidência de lastro` : ""].filter(Boolean).join(" · ")}</p>` : ""}
        ${(trimestral.resumo.respostas_gestor || []).length ? `<table class="tabela tabela-campos">${trimestral.resumo.respostas_gestor.map(([p, r]) =>
          `<tr><td>${esc(p)}</td><td>${esc(r)}</td></tr>`).join("")}</table>` : '<p class="sub">Sem respostas do gestor no texto.</p>'}
        <div class="sub" style="margin-top:6px"><a href="${esc(trimestral.link)}" target="_blank" rel="noopener">abrir o relatório</a></div></div>` : ""}
      <div class="painel"><h2>Ratings</h2>${tabelaDocs(porCat("relatorios").filter((d) => /Rating/.test(d.tipo)), "Nenhum relatório de rating no Fundos.NET.")}</div>
      <div class="painel"><h2>Ofertas e emissões</h2>${tabelaDocs(porCat("ofertas"), "Nenhuma oferta ou emissão.")}</div>
      <div class="painel"><h2>Fatos relevantes</h2>${tabelaDocs(porCat("fato"), "Nenhum fato relevante.")}</div>
      ${fip ? "" : `<div class="painel"><h2>Assembleias</h2>${tabelaDocs(porCat("assembleia"), "Nenhuma assembleia.")}</div>`}
      <div class="painel"><h2>Regulamento vigente</h2>${tabelaDocs(regs, "Sem regulamento no Fundos.NET.")}</div>
      ${fip ? "" : `<div class="painel"><h2>Demonstrações financeiras</h2>${tabelaDocs(porCat("demonstracoes"), "Sem demonstrações financeiras.")}</div>`}
      <div class="painel largo"><h2>Todos os documentos ativos (${docs.length})</h2>${tabelaDocs(docs, "Nenhum documento.")}</div></div>
    <div class="sub" style="margin-top:8px">Fonte: ${FN.fonte === "CVM" ? "documentos entregues à CVM pelo CVMWeb (este fundo não publica no Fundos.NET)" : FN.fonte === "B3" ? "documentos publicados na B3 (FI-Infra listado)" : "Fundos.NET (CVM e B3)"},
      só documentos ativos; de regulamento e alteração do regulamento, só o mais recente.
      ${FN.ativos != null ? `${FN.ativos} ativos de ${FN.total_documentos} publicados.` : ""} Lido em ${dataHoraCompleta(FN.gerado_em)}.</div>`;
  if (fii && S) { graficosFii(FN, A, S, rotS, provPrincipal); return; }
  if (fip) { graficosFip(f); return; }
  if (!(S && fidc)) return;
  const pctDe = (a, b) => a.map((v, i) => (v != null && b[i] ? v / b[i] : null));
  // percentuais começam quando o fundo passa de R$ 50 mi: nos primeiros meses, com a carteira pequena, eles distorcem a escala
  const i0 = Math.max(0, S.pl.findIndex((v) => v != null && v >= 5e7));
  const corta = (xs) => xs.slice(i0), rotP = rotS.slice(i0);
  const t1 = document.querySelector("#fn-inad")?.closest(".painel")?.querySelector("h2"), t2 = document.querySelector("#fn-protecao")?.closest(".painel")?.querySelector("h2");
  if (i0 > 0) [t1, t2].forEach((t) => t && t.insertAdjacentHTML("afterend", `<div class="sub">Desde ${rotS[i0]}, quando o patrimônio passou de R$ 50 mi.</div>`));
  const somaF = (...fs) => S.meses.map((_, i) => { const xs = fs.map((f) => (S.atraso[f] || [])[i]).filter((v) => v != null); return xs.length ? xs.reduce((a, b) => a + b, 0) : null; });
  grafico(document.getElementById("fn-pl"), { rotulos: rotS, eixoEsq: "reais", janela: 1000,
    series: [{ nome: "Patrimônio", tipo: "bar", cor: COR.roxo, valores: S.pl }, { nome: "Direitos creditórios", tipo: "line", cor: COR.ambar, valores: S.direitos_creditorios }] });
  grafico(document.getElementById("fn-inad"), { rotulos: rotP, eixoEsq: "pct", janela: 1000,
    series: [{ nome: "Inadimplência", tipo: "line", cor: COR.vermelho, valores: corta(S.inadimplencia) },
      { nome: "Provisão", tipo: "line", cor: COR.azul, valores: corta(pctDe(S.provisao, S.direitos_creditorios)) }] });
  grafico(document.getElementById("fn-atraso"), { rotulos: rotS, eixoEsq: "reais", janela: 1000,
    series: [["≤30d", ["30"], "#C3E29B"], ["31-60d", ["31_60"], COR.ambar], ["61-90d", ["61_90"], "#5E9021"], ["91-180d", ["91_120", "121_150", "151_180"], COR.ciano],
      ["181-360d", ["181_360"], COR.azul], [">360d", ["361_720", "721_1080", "1080"], COR.vermelho]]
      .map(([nome, fs, cor]) => ({ nome, tipo: "bar", pilha: "atraso", cor, valores: somaF(...fs) })) });
  grafico(document.getElementById("fn-protecao"), { rotulos: rotP, eixoEsq: "pct", janela: 1000, limitesEsq: [0, 1],
    series: [{ nome: "Subordinação", tipo: "line", cor: COR.azul, valores: corta(S.subordinacao) },
      { nome: "Maior cedente", tipo: "line", cor: COR.ambar, valores: corta(S.maior_cedente.map((v) => (v == null ? null : v / 100))) },
      { nome: "Notas AA/A", tipo: "line", cor: "#5E9021", tracejado: true, valores: corta(S.scr_a) }] });
  grafico(document.getElementById("fn-compras"), { rotulos: rotS, eixoEsq: "reais", eixoDir: "pctPronto", janela: 1000,
    series: [{ nome: "Compras", tipo: "bar", cor: COR.ambar, valores: S.compras_vl }, { nome: "Taxa média (%)", tipo: "line", eixo: "dir", cor: COR.azul, valores: S.taxa_media }] });
  grafico(document.getElementById("fn-recompras"), { rotulos: rotS, eixoEsq: "reais", janela: 1000,
    series: [{ nome: "Recompras", tipo: "bar", pilha: "s", cor: COR.ambar, valores: S.recompras_vl },
      { nome: "Substituições", tipo: "bar", pilha: "s", cor: COR.azul, valores: S.substituicoes_vl }, { nome: "Outras vendas", tipo: "bar", pilha: "s", cor: COR.ciano, valores: S.vendas_vl }] });
  grafico(document.getElementById("fn-cotas"), { rotulos: rotS, eixoEsq: "reais", janela: 1000,
    series: [{ nome: "Captação", tipo: "bar", cor: "#5E9021", valores: S.captacao }, { nome: "Amortizações", tipo: "bar", cor: COR.ciano, valores: S.amortizacoes.map((v) => (v == null ? null : -v)) },
      { nome: "Resgates", tipo: "bar", cor: COR.vermelho, valores: S.resgates.map((v) => (v == null ? null : -v)) }] });
  grafico(document.getElementById("fn-cotistas"), { rotulos: rotS, eixoEsq: "numero", janela: 1000, series: [{ nome: "Cotistas", tipo: "line", cor: COR.azul, valores: S.cotistas }] });
  const setores = Object.entries(A.setores || {}).filter(([k]) => !/^SOM_/.test(k)).sort((a, b) => b[1] - a[1]);
  const inclinar = (g) => g.setOption({ xAxis: { axisLabel: { interval: 0, rotate: 25, fontSize: 10 } }, grid: { bottom: 90 } });
  inclinar(grafico(document.getElementById("fn-setor"), { rotulos: setores.map(([k]) => NOMES_SETOR_FIDC[k] || k.replace(/_/g, " ").toLowerCase()), eixoEsq: "reais",
    series: [{ nome: "Direitos creditórios", tipo: "bar", cor: COR.ambar, valores: setores.map(([, v]) => v) }] }));
  const ordemPrazo = ["30", "31_60", "61_90", "91_120", "121_150", "151_180", "181_360", "361_720", "721_1080", "1080"];
  const fonteP = ((A.faixas || {}).sem || {}).a_vencer || A.prazos || {};
  const prazos = ordemPrazo.filter((k) => fonteP[k] != null).map((k) => [k, fonteP[k]]);
  inclinar(grafico(document.getElementById("fn-prazo"), { rotulos: prazos.map(([k]) => NOMES_PRAZO[k] || k), eixoEsq: "reais",
    series: [{ nome: "A vencer", tipo: "bar", cor: COR.azul, valores: prazos.map(([, v]) => v) }] }));
  const notas = ["AA", "A", "B", "C", "D", "E", "F", "G", "H"];
  const partSCR = (grupo) => { const g = (A.scr || {})[grupo] || {}, t = Object.values(g).reduce((a, b) => a + b, 0); return notas.map((n) => (t && g[n] ? g[n] / t : null)); };
  grafico(document.getElementById("fn-scr"), { rotulos: notas, eixoEsq: "pct", limitesEsq: [0, 1],
    series: [{ nome: "Por devedor", tipo: "bar", cor: COR.ambar, valores: partSCR("devedor") }, { nome: "Por operação", tipo: "bar", cor: COR.azul, valores: partSCR("operacao") }] });
}

// Tabelas do FIDC na aba Relatórios
const NOMES_COTISTA_FIDC = { QNT_PSS_FSC: "Pessoa física", PSS_JRD_NAO_FNC: "PJ não financeira", BNC_CMR: "Banco comercial", CRT_DST: "Corretora/distribuidora",
  OTR_PSS_JRD_FNC: "Outras PJ financeiras", INV_NAO_RSD: "Investidor não residente", ENT_ABT_PRV_CMP: "Previdência aberta", ENT_FCH_PRV_CMP: "Previdência fechada",
  RGM_PRP_PRV: "RPPS", SCD_SGR: "Seguradora", SCD_CPT_ARR: "Capitalização/arrendamento", FND_INV_COTA: "Fundo de cotas de FIDC", OTR_FND_INV: "Outros fundos",
  CLB_INV: "Clube de investimento", CAMOTR: "Outros" };
function tabelaSituacaoFidc(A) {
  const c = (A.situacao || {}).com || {}, s = (A.situacao || {}).sem || {};
  const linhas = [["Total", c.VL_SOM_DICRED_AQUIS, s.VL_DICRED], ["A vencer (em dia)", (A.faixas || {}).com && A.faixas.com.total_a_vencer, (A.faixas || {}).sem && A.faixas.sem.total_a_vencer],
    ["Vencidos e não pagos", (c.VL_CRED_EXISTE_VENC_INAD || 0) + (c.VL_CRED_EXISTE_INAD || 0) || null, s.VL_DICRED_EXISTE_VENC_INAD],
    ["Parcelas vencidas e não pagas", c.VL_CRED_TOTAL_VENC_INAD, s.VL_DICRED_TOTAL_VENC_INAD], ["Créditos de devedores inadimplentes", null, s.VL_DICRED_EXISTE_INAD],
    ["Provisão para perdas", c.VL_CRED_PROVIS_REDUC_RECUP, s.VL_DICRED_PROVIS_REDUC_RECUP], ["Créditos de cedentes", null, s.VL_DICRED_CEDENT],
    ["Em ação judicial", c.VL_CRED_ACAO_JUDIC, s.VL_DICRED_ACAO_JUDIC], ["Em recuperação judicial / falência", c.VL_CRED_ORIGEM_EMP_PROC_RECUP, s.VL_DICRED_ORIGEM_EMP_PROC_RECUP],
    ["Vencidos pendentes de cessão", c.VL_CRED_VENC_PEND, s.VL_DICRED_VENC_PEND]].filter(([, a, b]) => a || b);
  const atraso = Object.entries(A.atraso_total || {}).filter(([, v]) => v);
  return `${tabelaPares(linhas.map(([k, a, b]) => [esc(k), a ? reais(a) : "—", b ? reais(b) : "—"]), ["", "Com aquisição dos riscos", "Sem aquisição dos riscos"])}
    ${atraso.length ? `<h2 style="margin-top:14px">Inadimplentes por faixa de atraso</h2>${tabelaPares(atraso.map(([k, v]) => [esc(NOMES_PRAZO[k] || k), reais(v)]), ["Atraso", "Valor"])}` : ""}`;
}
function linhasSeriesFidc(A) {
  const desemp = Object.fromEntries((A.desempenho || []).map(([cls, s, e, r]) => [`${cls}|${s}`, [e, r]]));
  return Object.entries(A.series || {}).flatMap(([cls, l]) => l.map(([s, q, v, pl]) => {
    const rent = (A.rentabilidade_mes || {})[cls] && A.rentabilidade_mes[cls][s];
    const d = desemp[`${cls}|${s}`] || Object.entries(desemp).find(([k]) => k.startsWith(`${cls}|`) && k.endsWith(s))?.[1] || [];
    return `<tr><td style="text-align:left">${esc(cls)}</td><td style="text-align:left">${esc(s)}</td><td>${num(q, 0)}</td><td>${num(v, 4)}</td><td>${reais(pl)}</td>
      <td>${rent != null ? `${num(rent, 2)}%` : "—"}</td><td>${d[0] != null ? `${num(d[0], 2)}%` : "—"}</td>
      <td class="${d[0] != null && d[1] != null && d[1] < d[0] ? "neg" : ""}">${d[1] != null ? `${num(d[1], 2)}%` : "—"}</td></tr>`;
  })).join("");
}

const ABAS_EST = [["resumo", "Resumo"], ["carteira", "Carteira e cotas"], ["cadastro", "Cadastro"], ["documentos", "Documentos"]];
let ABA_EST = "resumo";
const tabelaPares = (linhas, cab) => (linhas && linhas.length ? `<table class="tabela"><tr>${cab.map((c, i) => `<th${i ? "" : ' style="text-align:left"'}>${c}</th>`).join("")}</tr>
  ${linhas.map((l) => `<tr>${l.map((v, i) => `<td${i ? "" : ' style="text-align:left"'}>${v}</td>`).join("")}</tr>`).join("")}</table>` : '<p class="sub">Sem dados.</p>');

async function paginaEstruturado(cnpj) {
  cnpj = String(cnpj || "").replace(/\D/g, "").padStart(14, "0");
  const grupo = await dadosGz(`dados/estruturados/f/${cnpj.slice(0, 3)}.json.gz`);
  const f = grupo.fundos[cnpj];
  if (!f) { app.innerHTML = `${abasProdutos("estruturados")}<p class="erro">Fundo ${cnpjBR(cnpj)} não encontrado entre os estruturados ativos da CVM.</p>`; return; }
  const cl = f.classe, fu = f.fundo, m = f.m || {}, tipo = f.tipo;
  // fundo monitorado: séries completas dos informes da CVM (pipeline/monitoramento.py)
  const hist = await dadosGz(`dados/monitoramento/h/${cnpj}.json.gz`).catch(() => null);
  if (hist && hist.serie && hist.serie.meses && hist.serie.meses.length) f.serie = hist.serie;
  if (hist && hist.serie_q && hist.serie_q.datas && hist.serie_q.datas.length) f.serie_q = hist.serie_q;
  if (hist && hist.documentos) f.documentos = hist.documentos;
  // histórico completo desde o início (pipeline/fundo_historico.py): todos os informes e todos os documentos do Fundos.NET
  const H = await dados(`dados/estruturados/historico/${cnpj}.json`).catch(() => null);
  if (H && H.mensal.meses.length) { f.serie = { ...H.mensal.serie, meses: H.mensal.meses }; }
  const FN = await dadosGz(`dados/monitoramento/fnet/${cnpj}.json.gz`).catch(() => null);
  let abasEst = FN ? [...ABAS_EST.slice(0, 1), ["fnet", FN.fonte === "CVM" ? "Relatórios (CVM)" : FN.fonte === "B3" ? "Relatórios (B3)" : "Relatórios (Fundos.NET)"], ...ABAS_EST.slice(1)] : ABAS_EST;
  if (H) abasEst = [...abasEst.slice(0, -1), ["informes", "Informes (histórico)"], ["documentos", `Documentos (${H.documentos.length})`]];
  if (!abasEst.some(([k]) => k === ABA_EST)) ABA_EST = "resumo";
  const meses = H && H.mensal.meses.length ? H.mensal.meses : hist && hist.serie && hist.serie.meses ? hist.serie.meses : grupo.meta.meses, JAN = hist || H ? 1000 : 40;
  const rot = meses.map((x) => rotuloPeriodo(`${x}-01`, "mensal"));
  app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos/estruturados">Fundos estruturados</a> ›
        <a href="#/produtos/estruturados/${tipo}">${NOME_TIPO_EST[tipo]}</a></div>
      <h1>${esc(cl.Denominacao_Social)}</h1>
      ${hist || H ? `<span class="etiqueta etiqueta-cadastro">Histórico completo${H ? ` desde ${mesAno(H.mensal.meses[0] + "-01")}` : ""}</span>` : ""}
      <div class="sub">${cnpjBR(cnpj)} · ${NOME_TIPO_EST[tipo]} · ${esc(f.categoria || "categoria não informada")} · gestor ${esc(fu.Gestor || (H && H.anual.length && (H.anual[H.anual.length - 1].complemento || {}).Nome_Gestor) || "—")} ·
        administrador ${esc(fu.Administrador || "—")}${f.ref ? ` · informe de ${mesAno(f.ref)}` : ""}</div></div>
      <div class="seletor"><a class="botao" href="${URL_CVMWEB}" target="_blank" rel="noopener">CVMWeb</a>
        <a class="botao" href="${URL_SGF}" target="_blank" rel="noopener">SGF (regulamento)</a></div></div>
    <div class="abas" id="abas-est">${abasEst.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_EST ? "ativo" : ""}">${n}</button>`).join("")}</div>
    <div id="aba-est"></div>`;
  const area = () => document.getElementById("aba-est");
  const g = (id, titulo) => `<div class="painel"><h2>${titulo}</h2><div class="grafico" id="${id}"></div></div>`;
  const resumo = {
    fii: () => {
      area().innerHTML = `<div class="grade-cartoes">${cartao("Patrimônio", reais(m.pl))}${cartao("Valor patrimonial da cota", num(m.vp, 2))}
          ${cartao("Cotistas", num(m.cotistas, 0))}${cartao("Rentabilidade 12m", pct(m.rent12, 2), "efetiva, pelo informe mensal")}
          ${cartao("Dividend yield 12m", pct(m.dy12, 2), "soma dos 12 meses")}${cartao("Segmento", esc(f.categoria || "—"))}</div>
        <div class="grade">${g("g1", "Patrimônio e cotistas")}${g("g2", "Rentabilidade e dividend yield no mês")}${g("g3", "Valor patrimonial da cota")}</div>`;
      if (!f.serie) return;
      const s = f.serie;
      grafico(document.getElementById("g1"), { rotulos: rot, eixoEsq: "reais", eixoDir: "numero", janela: JAN,
        series: [{ nome: "Patrimônio", tipo: "bar", cor: COR.roxo, valores: s.pl }, { nome: "Cotistas", tipo: "line", eixo: "dir", cor: COR.azul, valores: s.cotistas }] });
      grafico(document.getElementById("g2"), { rotulos: rot, eixoEsq: "pct", janela: JAN,
        series: [{ nome: "Rentabilidade efetiva", tipo: "bar", cor: COR.ambar, valores: s.rent }, { nome: "Dividend yield", tipo: "line", cor: COR.azul, valores: s.dy }] });
      grafico(document.getElementById("g3"), { rotulos: rot, eixoEsq: "preco", janela: JAN, series: [{ nome: "Valor patrimonial da cota", tipo: "line", cor: COR.ambar, valores: s.vp }] });
    },
    fiagro: () => resumo.fii(),
    fidc: () => {
      area().innerHTML = `<div class="grade-cartoes">${cartao("Patrimônio", reais(m.pl))}${cartao("Inadimplência", pct(m.inad, 2), "vencidos e não pagos / direitos creditórios")}
          ${cartao("Subordinação", pct(m.sub, 2), "cotas não sênior / total")}${cartao("Rentab. sênior 12m", pct(m.rent12, 2))}
          ${cartao("Setor predominante", esc(f.categoria || "—"))}</div>
        <div class="grade">${g("g1", "Patrimônio e direitos creditórios")}${g("g2", "Inadimplência e subordinação")}${g("g3", "Rentabilidade da cota sênior no mês")}</div>`;
      if (!f.serie) return;
      const s = f.serie;
      grafico(document.getElementById("g1"), { rotulos: rot, eixoEsq: "reais", janela: JAN,
        series: [{ nome: "Patrimônio", tipo: "bar", cor: COR.roxo, valores: s.pl }, { nome: "Direitos creditórios", tipo: "line", cor: COR.ambar, valores: s.dc }] });
      grafico(document.getElementById("g2"), { rotulos: rot, eixoEsq: "pct", janela: JAN,
        series: [{ nome: "Inadimplência", tipo: "line", cor: COR.vermelho, valores: s.inad }, { nome: "Subordinação", tipo: "line", cor: COR.azul, valores: s.sub }] });
      grafico(document.getElementById("g3"), { rotulos: rot, eixoEsq: "pct", janela: JAN, series: [{ nome: "Cota sênior", tipo: "bar", cor: COR.ambar, valores: s.rent_sen }] });
    },
    fip: () => {
      const q = f.serie_q || { datas: [] };
      area().innerHTML = `<div class="grade-cartoes">${cartao("Patrimônio", reais(m.pl))}${cartao("Capital comprometido", reais(m.comprom))}
          ${cartao("Integralizado", pct(m.integr_pct, 1), "do capital comprometido")}${cartao("Cotistas", num(m.cotistas, 0))}
          ${cartao("Categoria", esc(f.categoria || "—"), "pela denominação do fundo")}</div>
        <div class="grade">${g("g1", "Patrimônio e capital (informe quadrimestral)")}</div>`;
      if (!q.datas.length) return;
      grafico(document.getElementById("g1"), { rotulos: q.datas.map((d) => mesAno(d)), eixoEsq: "reais",
        series: [{ nome: "Patrimônio", tipo: "bar", cor: COR.roxo, valores: q.pl }, { nome: "Capital comprometido", tipo: "line", cor: COR.azul, valores: q.comprom },
          { nome: "Capital integralizado", tipo: "line", cor: COR.ambar, valores: q.integr }] });
    },
  };
  const carteira = () => {
    const comp = f.composicao ? tabelaPares(f.composicao.map(([k, v]) => [esc(k), reais(v)]), ["Ativo", "Valor"]) : "";
    const cot = f.cotistas_tipo ? tabelaPares(Object.entries(f.cotistas_tipo).map(([k, v]) => Array.isArray(v)
      ? [esc(k.replace(/_/g, " ").toLowerCase()), num(v[0], 0), v[1] == null ? "—" : `${num(v[1], 2)}%`] : [esc(k.replace(/_/g, " ").toLowerCase()), num(v, 0)]),
      tipo === "fip" ? ["Tipo de cotista", "Cotistas", "% das cotas"] : ["Tipo de cotista", "Cotistas"]) : "";
    const blocos = {
      fii: `<div class="painel"><h2>Composição dos ativos</h2>${comp}</div><div class="painel"><h2>Cotistas por tipo</h2>${cot}</div>
        <div class="painel"><h2>Ativo e passivo (informe mensal)</h2>${tabelaCampos(f.ativo_passivo)}</div>`,
      fiagro: `<div class="painel"><h2>Composição dos ativos</h2>${comp}</div><div class="painel"><h2>Demais campos do informe mensal</h2>${tabelaCampos(f.geral)}</div>`,
      fidc: `<div class="painel"><h2>Direitos creditórios por setor</h2>${tabelaPares((f.setores || []).map(([k, v]) => [esc(k), reais(v)]), ["Setor", "Valor"])}
          ${(f.subsetores || []).length ? `<h2 style="margin-top:14px">Detalhe</h2>${tabelaPares(f.subsetores.map(([k, v]) => [esc(k), reais(v)]), ["Segmento", "Valor"])}` : ""}</div>
        <div class="painel"><h2>Classes e séries de cotas</h2>${tabelaPares((f.classes || []).map(([n, q, v, r]) => [esc(n), num(q, 0), num(v, 4), r == null ? "—" : `${num(r, 2)}%`]),
          ["Classe / série", "Quantidade", "Valor da cota", "Rentab. no mês"])}</div>
        <div class="painel"><h2>Maiores cedentes (% dos direitos creditórios)</h2>${tabelaPares((f.cedentes || []).map(([c, p]) => [esc(cnpjBR(String(c).replace(/\D/g, "").padStart(14, "0"))), p == null ? "—" : `${num(p, 2)}%`]), ["Cedente", "%"])}</div>
        <div class="painel"><h2>Liquidez dos ativos</h2>${tabelaCampos(f.liquidez)}</div>
        <div class="painel"><h2>Risco dos devedores e operações (escala do Banco Central)</h2>${tabelaCampos(f.rating)}</div>
        <div class="painel"><h2>Garantias e cotistas</h2>${tabelaCampos({ ...(f.garantias || {}), ...(f.cotistas || {}) })}</div>`,
      fip: `<div class="painel"><h2>Classes de cotas</h2>${tabelaPares((f.classes || []).map(([c, n, q, v, p, e]) => [esc(c), num(n, 0), num(q, 0), num(v, 2), valorFundo("", p), valorFundo("", e)]),
          ["Classe", "Cotistas", "Cotas integralizadas", "Valor da cota", "Direitos políticos especiais", "Direitos econômicos distintos"])}</div>
        <div class="painel"><h2>Cotistas por tipo</h2>${cot}</div>`,
    };
    area().innerHTML = `<div class="grade">${blocos[tipo]}</div>`;
  };
  const desenhar = {
    resumo: () => resumo[tipo](),
    fnet: () => desenharFnet(area(), FN, tipo, f),
    carteira,
    cadastro: () => {
      area().innerHTML = `<div class="grade"><div class="painel"><h2>Classe</h2>${tabelaCampos(cl)}</div><div class="painel"><h2>Fundo</h2>${tabelaCampos(fu)}</div>
        ${f.geral && tipo !== "fiagro" ? `<div class="painel"><h2>Informe ${tipo === "fip" ? "quadrimestral" : "mensal"}: dados gerais</h2>${tabelaCampos(f.geral)}</div>` : ""}</div>`;
    },
    informes: () => desenharInformesHist(area(), H),
    documentos: () => {
      if (H) return desenharDocumentosHist(area(), H);
      const docs = f.documentos || [], ent = f.entregas || { docs: [], reap_diario: 0 };
      area().innerHTML = `<div class="grade">
        <div class="painel"><h2>Documentos (${docs.length})</h2>${docs.length ? `<div class="rolagem"><table class="tabela"><tr><th>Recebido</th><th>Competência</th><th style="text-align:left">Tipo</th><th></th></tr>
          ${docs.map(([r, c, t, l]) => `<tr><td>${dataBR(r)}</td><td>${dataBR(c)}</td><td style="text-align:left">${esc(t)}</td>
            <td>${l ? `<a href="${esc(l)}" target="_blank" rel="noopener">abrir</a>` : ""}</td></tr>`).join("")}</table></div>` : '<p class="sub">Nenhum documento eventual na CVM neste ano e no anterior.</p>'}
          <div class="sub" style="margin-top:8px">Documentos eventuais da CVM. Relatórios gerenciais e demais documentos do Fundos.NET entram na próxima etapa.</div></div>
        <div class="painel"><h2>Entregas à CVM (últimos meses)</h2>${ent.docs.length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Documento</th><th>Competência</th><th>Entregue em</th><th>Apresentação</th></tr>
          ${ent.docs.map(([t, c, e, a]) => `<tr><td style="text-align:left">${esc(t)}</td><td>${dataBR(c)}</td><td>${esc(e ? `${dataBR(e.slice(0, 10))} ${e.slice(11)}` : "—")}</td><td>${esc(a)}</td></tr>`).join("")}</table></div>`
          : '<p class="sub">Nenhuma entrega registrada no período.</p>'}</div></div>`;
    },
  };
  desenhar[ABA_EST]();
  document.getElementById("abas-est").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_EST = b.dataset.k;
    document.querySelectorAll("#abas-est button").forEach((x) => x.classList.toggle("ativo", x === b));
    limparGraficos(); desenhar[ABA_EST](); decorarPaineis();
  });
}

// ---------- fundo estruturado com histórico completo (pipeline/fundo_historico.py) ----------
const rotuloInforme = (k) => k.replace(/_/g, " ").replace(/\bDepesas\b/, "Despesas").replace(/ Contabil$/, " (contábil)").replace(/ Financeiro$/, " (financeiro)")
  .replace(/^./, (c) => c.toUpperCase());
const valorInforme = (k, v) => (typeof v === "number" ? (/Percentual|^Taxa_|Valorizacao/.test(k) && Math.abs(v) < 5 ? pct(v, 2)
  : /CNPJ/.test(k) ? cnpjBR(String(Math.round(v)).padStart(14, "0")) : /Quantidade|Numero/.test(k) ? num(v, 0) : reais(v))
  : /^\d{4}-\d{2}-\d{2}$/.test(v) ? dataBR(v) : v === "S" ? "Sim" : v === "N" ? "Não" : esc(v));
const tabelaInforme = (obj, fora = []) => {
  const l = Object.entries(obj || {}).filter(([k]) => !fora.includes(k));
  return l.length ? `<table class="tabela tabela-campos">${l.map(([k, v]) => `<tr><td>${esc(rotuloInforme(k))}</td><td>${valorInforme(k, v)}</td></tr>`).join("")}</table>`
    : '<p class="sub">Sem dados neste informe.</p>';
};
const trimestreBR = (d) => `${Math.ceil(+d.slice(5, 7) / 3)}T${d.slice(2, 4)}`;

function desenharInformesHist(el, H) {
  const M = H.mensal, s = M.serie, n = M.meses.length;
  const opcoes = (xs, rot) => xs.map((x, i) => `<option value="${i}" ${i === xs.length - 1 ? "selected" : ""}>${rot(x)}</option>`).join("");
  el.innerHTML = `<div class="grade">
    <div class="painel largo"><h2>Informe mensal · todos os meses (${n})</h2>
      <div class="rolagem" style="max-height:420px"><table class="tabela"><thead><tr><th style="text-align:left">Mês</th><th>Patrimônio</th><th>Ativo total</th>
        <th>Cota (VP)</th><th>Cotas</th><th>Cotistas</th><th>Rentab. efetiva</th><th>Rentab. patrimonial</th><th>Dividend yield</th><th>Amortização</th></tr></thead><tbody>
      ${M.meses.map((m, i) => i).reverse().map((i) => `<tr><td style="text-align:left">${mesAno(M.meses[i] + "-01")}</td><td>${reais(s.pl[i])}</td><td>${reais(s.ativo[i])}</td>
        <td>${num(s.vp[i], 2)}</td><td>${num(s.cotas[i], 0)}</td><td>${num(s.cotistas[i], 0)}</td><td class="${classeSinal(s.rent[i])}">${pct(s.rent[i], 2)}</td>
        <td class="${classeSinal(s.rent_pat[i])}">${pct(s.rent_pat[i], 2)}</td><td>${pct(s.dy[i], 2)}</td><td>${pct(s.amort[i], 2)}</td></tr>`).join("")}</tbody></table></div>
      <div class="nota">Fonte: informe mensal estruturado (CVM). Percentuais do mês, como entregues pelo administrador.</div></div>
    <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Ativo e passivo</h2>
      <select id="hist-mes">${opcoes(M.meses, (m) => mesAno(m + "-01"))}</select></div><div id="hist-ap"></div></div>
    <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Informe trimestral</h2>
      <select id="hist-tri">${opcoes(H.trimestral.map((t) => t.data), trimestreBR)}</select></div><div id="hist-tri-c"></div></div>
    <div class="painel largo"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Informe anual</h2>
      <select id="hist-ano">${opcoes(H.anual.map((a) => a.data), (d) => d.slice(0, 4))}</select></div><div id="hist-ano-c"></div></div>
  </div>`;
  const mes = () => { document.getElementById("hist-ap").innerHTML = tabelaInforme(M.ativo_passivo[+document.getElementById("hist-mes").value]); };
  const tri = () => {
    const t = H.trimestral[+document.getElementById("hist-tri").value];
    if (!t) { document.getElementById("hist-tri-c").innerHTML = '<p class="sub">Sem informe trimestral.</p>'; return; }
    document.getElementById("hist-tri-c").innerHTML = `<h3>Ativos (${dataBR(t.data)})</h3>
      ${t.ativos.length ? `<table class="tabela"><tr><th style="text-align:left">Tipo</th><th style="text-align:left">Ativo / emissor</th><th>Quantidade</th><th>Valor</th></tr>
        ${t.ativos.map((a) => `<tr><td style="text-align:left">${esc(a.Tipo || "—")}</td><td style="text-align:left;white-space:normal">${esc(a.Nome_Ativo || a.Emissor || "—")}
          ${a.CNPJ_Emissor ? `<span class="sub">${cnpjBR(String(Math.round(a.CNPJ_Emissor)).padStart(14, "0"))}</span>` : ""}</td>
          <td>${num(a.Quantidade, 0)}</td><td>${reais(a.Valor)}</td></tr>`).join("")}</table>` : '<p class="sub">Sem ativos informados.</p>'}
      <h3>Resultado do trimestre</h3>${tabelaInforme(t.resultado)}`;
  };
  const ano = () => {
    const a = H.anual[+document.getElementById("hist-ano").value];
    if (!a) { document.getElementById("hist-ano-c").innerHTML = '<p class="sub">Sem informe anual.</p>'; return; }
    const c = a.complemento || {};
    const textos = [["Resultado_Exercicio_Findo", "Resultado do exercício"], ["Programa_Investimentos_Exercicio_Seguinte", "Programa de investimentos"],
      ["Conjuntura_Economica_Periodo_Findo", "Conjuntura econômica"], ["Perspectiva_Periodo_Seguinte", "Perspectivas"], ["Criterios_Avaliacao", "Critérios de avaliação"]]
      .filter(([k]) => c[k]);
    const prest = ["Gestor", "Custodiante", "Auditor_Independente", "Formador_Mercado", "Distribuidor_Cotas", "Consultor_Especializado", "Empresa_Locacao"]
      .filter((k) => c[`Nome_${k}`]).map((k) => [k.replace(/_/g, " "), c[`Nome_${k}`], c[`CNPJ_${k}`]]);
    const lista = (xs, cols) => (xs && xs.length ? `<table class="tabela"><tr>${cols.map(([, r]) => `<th>${r}</th>`).join("")}</tr>
      ${xs.map((x) => `<tr>${cols.map(([k]) => `<td style="white-space:normal">${x[k] == null ? "—" : valorInforme(k, x[k])}</td>`).join("")}</tr>`).join("")}</table>` : "");
    document.getElementById("hist-ano-c").innerHTML = `<div class="grade">
      <div class="painel"><h3>Ativos: valor contábil e valor justo</h3>${lista(a.ativos, [["Nome_Ativo", "Ativo"], ["Valor", "Valor"], ["Valor_Justo", "A valor justo"],
        ["Percentual_Valorizacao_Desvalorizacao", "Valorização no ano"]]) || '<p class="sub">Sem dados.</p>'}
        ${a.adquiridos ? `<h3>Ativos adquiridos no ano</h3>${tabelaInforme(a.adquiridos[0])}` : ""}
        ${a.transacoes ? `<h3>Transações</h3>${a.transacoes.map((t) => tabelaInforme(t)).join("")}` : ""}
        <h3>Prestadores de serviço</h3>${prest.length ? `<table class="tabela">${prest.map(([f, nm, cn]) => `<tr><td>${esc(f)}</td><td style="white-space:normal">${esc(nm)}</td>
          <td>${cn ? cnpjBR(String(cn).replace(/\D/g, "").padStart(14, "0")) : ""}</td></tr>`).join("")}</table>` : '<p class="sub">Sem dados.</p>'}
        ${a.cotistas ? `<h3>Distribuição dos cotistas</h3>${tabelaInforme(a.cotistas)}` : ""}</div>
      <div class="painel"><h3>Comentários do administrador</h3>${textos.map(([k, r]) => `<p><b>${r}.</b> ${esc(c[k])}</p>`).join("") || '<p class="sub">Sem comentários.</p>'}
        ${c.Meio_Comunicacao_Cotistas ? `<p class="sub">Comunicação com cotistas: ${esc(c.Meio_Comunicacao_Cotistas)}</p>` : ""}</div></div>`;
  };
  mes(); tri(); ano();
  document.getElementById("hist-mes").addEventListener("change", mes);
  document.getElementById("hist-tri").addEventListener("change", tri);
  document.getElementById("hist-ano").addEventListener("change", ano);
}

function desenharDocumentosHist(el, H) {
  const docs = H.documentos, nome = (d) => d.tipo || d.categoria;
  const tipos = [...new Set(docs.map(nome))].sort();
  const anos = [...new Set(docs.map((d) => (d.entrega || "").slice(6, 10)))].sort().reverse();
  el.innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Documentos do Fundos.NET desde o registro (${docs.length})</h2>
      <div class="seletor"><select id="doc-tipo"><option value="">Todos os tipos</option>${tipos.map((t) => `<option>${esc(t)}</option>`).join("")}</select>
        <select id="doc-ano"><option value="">Todos os anos</option>${anos.map((a) => `<option>${a}</option>`).join("")}</select>
        <label class="sub"><input type="checkbox" id="doc-estr"> sem informes estruturados</label></div></div>
    <div class="rolagem" id="doc-lista"></div>
    <div class="nota">Fonte: Fundos.NET (B3/CVM). Documentos cancelados ou substituídos aparecem riscados.</div></div>`;
  const filtrar = () => {
    const t = document.getElementById("doc-tipo").value, a = document.getElementById("doc-ano").value, e = document.getElementById("doc-estr").checked;
    const xs = docs.filter((d) => (!t || nome(d) === t) && (!a || (d.entrega || "").slice(6, 10) === a) && (!e || !/Estruturado/.test(nome(d))));
    document.getElementById("doc-lista").innerHTML = `<table class="tabela"><tr><th>Entrega</th><th>Referência</th><th style="text-align:left">Categoria</th>
      <th style="text-align:left">Tipo</th><th style="text-align:left">Complemento</th><th></th></tr>
      ${xs.map((d) => `<tr style="${d.ativo ? "" : "text-decoration:line-through;opacity:.6"}"><td>${esc((d.entrega || "").slice(0, 10))}</td><td>${esc(d.referencia || "")}</td>
        <td style="text-align:left">${esc(d.categoria)}</td><td style="text-align:left">${esc(d.tipo)}${d.especie ? ` <span class="sub">(${esc(d.especie)})</span>` : ""}</td>
        <td style="text-align:left;white-space:normal">${esc(d.complemento)}</td><td><a href="${esc(d.url)}" target="_blank" rel="noopener">abrir</a></td></tr>`).join("")}</table>
      <div class="sub">${xs.length} documentos</div>`;
  };
  filtrar();
  ["doc-tipo", "doc-ano", "doc-estr"].forEach((id) => document.getElementById(id).addEventListener("change", filtrar));
}

// ---------- página de um fundo ----------
const ABAS_FUNDO = [["resumo", "Resumo"], ["cadastro", "Cadastro"], ["risco", "Risco e cotistas"], ["carteira", "Carteira"],
  ["condicoes", "Condições"], ["documentos", "Documentos"]];
let ABA_FUNDO = "resumo";
const ROTULOS_FUNDO = {
  Codigo_CVM: "Código CVM", Data_Registro: "Registro", Data_Constituicao: "Constituição", Data_Inicio: "Início", Tipo_Classe: "Tipo",
  Denominacao_Social: "Nome", Situacao: "Situação", Data_Inicio_Situacao: "Situação desde", Classificacao: "Classe CVM",
  Indicador_Desempenho: "Benchmark", Classe_Cotas: "Classe de cotas (FIC)", Classificacao_Anbima: "Classe ANBIMA",
  Tributacao_Longo_Prazo: "Tributação de longo prazo", Entidade_Investimento: "Entidade de investimento",
  Permitido_Aplicacao_CemPorCento_Exterior: "Pode aplicar 100% no exterior", Classe_ESG: "ESG", Forma_Condominio: "Condomínio",
  Exclusivo: "Exclusivo", Publico_Alvo: "Público-alvo", Patrimonio_Liquido: "Patrimônio no cadastro", Data_Patrimonio_Liquido: "Data do patrimônio",
  CNPJ_Auditor: "CNPJ do auditor", Auditor: "Auditor", CNPJ_Custodiante: "CNPJ do custodiante", Custodiante: "Custodiante",
  CNPJ_Controlador: "CNPJ do controlador", Controlador: "Controlador", CNPJ_Fundo: "CNPJ do fundo", Tipo_Fundo: "Tipo de fundo",
  Data_Adaptacao_RCVM175: "Adaptação à RCVM 175", Data_Inicio_Exercicio_Social: "Início do exercício", Data_Fim_Exercicio_Social: "Fim do exercício",
  Diretor: "Diretor responsável", CNPJ_Administrador: "CNPJ do administrador", Administrador: "Administrador", Tipo_Pessoa_Gestor: "Gestor (PF/PJ)",
  CPF_CNPJ_Gestor: "CNPJ do gestor", Gestor: "Gestor",
  // perfil mensal
  PR_VAR_CARTEIRA: "VaR da carteira (% do PL)", MOD_VAR: "Modelo de VaR", PRAZO_CARTEIRA_TITULO: "Prazo médio dos títulos (dias úteis)",
  PR_VARIACAO_DIARIA_COTA: "Variação diária da cota no cenário de estresse (%)", PR_VARIACAO_DIARIA_COTA_ESTRESSE: "Variação diária da cota no pior cenário (%)",
  FPR: "Fator primitivo de risco", PR_ATIVO_CRED_PRIV: "Crédito privado (% do PL)", PR_COLATERAL_DERIV: "Margem em derivativos (% do PL)",
  VL_CONTRATO_COMPRA_DOLAR: "Contratos de dólar comprados (R$)", VL_CONTRATO_VENDA_DOLAR: "Contratos de dólar vendidos (R$)",
  VEDAC_TAXA_PERFM: "Vedação de taxa de performance",
  // lâmina e extrato
  NM_FANTASIA: "Nome fantasia", ENDER_ELETRONICO: "Site", PUBLICO_ALVO: "Público-alvo", RESTR_INVEST: "Restrições", OBJETIVO: "Objetivo",
  POLIT_INVEST: "Política de investimento", PR_PL_ATIVO_EXTERIOR: "Limite no exterior (%)", PR_PL_ATIVO_CRED_PRIV: "Limite em crédito privado (%)",
  PR_PL_ALAVANC: "Alavancagem máxima (%)", INVEST_INICIAL_MIN: "Aplicação inicial mínima", INVEST_ADIC: "Aplicação adicional mínima",
  RESGATE_MIN: "Resgate mínimo", HORA_APLIC_RESGATE: "Horário para aplicação e resgate", VL_MIN_PERMAN: "Saldo mínimo", QT_DIA_CAREN: "Carência (dias)",
  CONVERSAO_COTA_COMPRA: "Conversão na aplicação", QT_DIA_CONVERSAO_COTA_COMPRA: "Dias para conversão na aplicação",
  CONVERSAO_COTA_CANC: "Conversão no resgate", QT_DIA_CONVERSAO_COTA_RESGATE: "Dias para conversão no resgate",
  QT_DIA_PAGTO_RESGATE: "Dias para pagamento do resgate", TP_DIA_PAGTO_RESGATE: "Tipo de dia (resgate)", TAXA_ADM: "Taxa de administração (%)",
  TAXA_ADM_MIN: "Taxa de administração mínima (%)", TAXA_ADM_MAX: "Taxa de administração máxima (%)", TAXA_ENTR: "Taxa de entrada (%)",
  TAXA_SAIDA: "Taxa de saída (%)", TAXA_PERFM: "Taxa de performance", PR_PL_DESPESA: "Taxa total de despesas (% do PL)",
  CLASSE_RISCO_ADMIN: "Classe de risco (1 a 5)", PR_RENTAB_FUNDO_5ANO: "Rentabilidade em 5 anos (%)", INDICE_REFER: "Índice de referência",
  PR_VARIACAO_INDICE_REFER_5ANO: "Índice de referência em 5 anos (%)", QT_ANO_PERDA: "Anos com perda (em 5)", VL_PATRIM_LIQ: "Patrimônio",
  DT_COMPTC: "Data de referência", CONDOM: "Condomínio", NEGOC_MERC: "Negociado em bolsa", TP_PRAZO: "Prazo", REG_ANBIMA: "Registro ANBIMA",
  CLASSE_ANBIMA: "Classe ANBIMA", DISTRIB: "Distribuição", APLIC_MIN: "Aplicação mínima", ATUALIZ_DIARIA_COTA: "Cota diária",
  COTA_EMISSAO: "Cota de emissão", COTA_PL: "Cota usada", QT_DIA_CONVERSAO_COTA: "Dias para conversão", TAXA_CUSTODIA_MAX: "Custódia máxima (%)",
  EXISTE_TAXA_PERFM: "Tem taxa de performance", EXISTE_TAXA_INGRESSO: "Tem taxa de ingresso", EXISTE_TAXA_SAIDA: "Tem taxa de saída",
  OPER_DERIV: "Opera derivativos", FINALIDADE_OPER_DERIV: "Finalidade dos derivativos", INVEST_EXTERIOR: "Investe no exterior",
  APLIC_MAX_ATIVO_EXTERIOR: "Máximo no exterior (%)", ATIVO_CRED_PRIV: "Crédito privado",
};
const rotuloFundo = (k) => ROTULOS_FUNDO[k] || k.replace(/^(PR|VL|QT|NR|TP|DT)_/, "").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
const mesCvm = (am) => (am ? mesAno(`${am.slice(0, 4)}-${am.slice(4, 6)}-01`) : "");  // "202609" -> "set/26"
const valorFundo = (k, v) => (v == null || v === "" ? "—" : /^\d{4}-\d{2}-\d{2}$/.test(v) ? dataBR(v)
  : k === "Patrimonio_Liquido" || k === "VL_PATRIM_LIQ" ? reais(Number(v))
  : /^-?\d+\.\d+$/.test(v) ? num(Number(v), Math.abs(Number(v)) < 1 ? 4 : 2)
  : /(^|_)CNPJ/.test(k) && /^\d{14}$/.test(String(v).replace(/\D/g, "")) ? cnpjBR(String(v).replace(/\D/g, ""))
  : v === "S" ? "Sim" : v === "N" ? "Não" : esc(v));
const tabelaCampos = (obj, fora = []) => {
  const linhas = Object.entries(obj || {}).filter(([k, v]) => v != null && v !== "" && !fora.includes(k));
  return linhas.length ? `<table class="tabela tabela-campos">${linhas.map(([k, v]) =>
    `<tr><td>${esc(rotuloFundo(k))}</td><td>${valorFundo(k, v)}</td></tr>`).join("")}</table>` : `<p class="sub">Sem dados.</p>`;
};
const URL_CVMWEB = "https://cvmweb.cvm.gov.br/swb/default.asp?sg_sistema=fundosreg";
const URL_SGF = "https://web.cvm.gov.br/app/fundosweb/#/consultaPublica";

// FI-Infra listado na B3 (pipeline/fiinfra.py): página do fundo líquido + rendimentos e documentos da B3 no fim
async function paginaFundo(cnpj) {
  await paginaFundoCvm(cnpj);
  cnpj = String(cnpj || "").replace(/\D/g, "").padStart(14, "0");
  const D = await dadosGz("dados/estruturados/fiinfra.json.gz").catch(() => null);
  const f = D && D.fundos.find((x) => x.cnpj === cnpj);
  if (!f) return;
  const g = f.gerencial || {};
  const html = `<div class="painel"><h2>FI-Infra listado na B3 · ${esc(f.ticker)}</h2>
    <div class="grade-cartoes">${cartao("Rendimentos 12m (por cota)", f.rend_12m != null ? `R$ ${num(f.rend_12m, 2)}` : "—", `${f.proventos.length} distribuições`)}
      ${cartao("Cotas emitidas", f.cotas != null ? num(f.cotas, 0) : "—", "B3")}
      ${g.link ? cartao("Último relatório gerencial", `<a href="${g.link}" target="_blank" rel="noopener">${esc(g.data)}</a>`,
        [g.dy12 != null ? `DY 12m ${pct(g.dy12)}` : "", g.carrego ? `carrego ${esc(g.carrego)}` : "", g.duration != null ? `duration ${num(g.duration, 1)}` : ""].filter(Boolean).join(" · ")) : ""}</div>
    ${f.proventos.length ? `<h3>Rendimentos (últimos 12 meses)</h3><table class="tabela"><thead><tr><th style="text-align:left">Data-base</th><th>Valor por cota</th><th>Pagamento</th></tr></thead><tbody>
      ${f.proventos.slice().reverse().map((p) => `<tr><td style="text-align:left">${dataBR(p[0])}</td><td>R$ ${num(p[2], 4)}</td><td>${p[3] ? dataBR(p[3]) : "—"}</td></tr>`).join("")}</tbody></table>` : ""}
    <h3>Documentos (últimos 12 meses)</h3><table class="tabela"><tbody>${f.documentos.map((d) =>
      `<tr><td style="text-align:left">${esc(d.data.slice(0, 10))}</td><td style="text-align:left">${esc(d.categoria)}</td>
       <td style="text-align:left;white-space:normal">${esc(d.tipo)}${d.especie ? ` <span class="sub">(${esc(d.especie)})</span>` : ""}</td>
       <td><a href="${d.link}" target="_blank" rel="noopener">abrir</a></td></tr>`).join("") || `<tr><td class="sub">Sem documentos nos últimos 12 meses.</td></tr>`}</tbody></table>
    <div class="sub" style="margin-top:8px">Fonte: B3 (fundos listados), ${f.total_documentos} documentos no total.</div></div>`;
  // aba própria "B3 (JURO11)" ao lado das abas do fundo
  const abas = document.getElementById("abas-fundo");
  if (!abas) return;
  const bt = document.createElement("button");
  bt.textContent = `B3 (${f.ticker})`;
  abas.appendChild(bt);
  bt.addEventListener("click", (ev) => {
    ev.stopPropagation();
    abas.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", x === bt));
    limparGraficos();
    document.getElementById("aba-fundo").innerHTML = html;
  });
}

async function paginaFundoCvm(cnpj) {
  cnpj = String(cnpj || "").replace(/\D/g, "").padStart(14, "0");
  const grupo = await dadosGz(`dados/fundos/f/${cnpj.slice(0, 3)}.json.gz`);
  const f = grupo.fundos[cnpj];
  if (!f) {
    app.innerHTML = `${abasProdutos("")}<p class="erro">Fundo ${cnpjBR(cnpj)} não encontrado entre as classes FIF ativas da CVM.</p>`;
    return;
  }
  const M = grupo.meta, cl = f.classe, fu = f.fundo, I = f.ind || {};
  // fundo monitorado: histórico completo desde o início disponível na CVM (pipeline/monitoramento.py)
  const hist = await dadosGz(`dados/monitoramento/h/${cnpj}.json.gz`).catch(() => null), H = hist && hist.serie;
  app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos">Produtos</a> › Fundos líquidos</div>
      <h1>${esc(cl.Denominacao_Social)}</h1>
      ${hist ? '<span class="etiqueta etiqueta-cadastro">Fundo monitorado · histórico completo</span>' : ""}
      <div class="sub">${cnpjBR(cnpj)} · ${esc(cl.Classificacao_Anbima || cl.Classificacao || "")} · gestor ${esc(fu.Gestor || (H && H.anual.length && (H.anual[H.anual.length - 1].complemento || {}).Nome_Gestor) || "—")} ·
        administrador ${esc(fu.Administrador || "—")} · ${esc(cl.Situacao || "")}</div></div>
      <div class="seletor"><a class="botao" href="${URL_CVMWEB}" target="_blank" rel="noopener">CVMWeb</a>
        <a class="botao" href="${URL_SGF}" target="_blank" rel="noopener">SGF (regulamento)</a></div></div>
    <div class="abas" id="abas-fundo">${ABAS_FUNDO.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_FUNDO ? "ativo" : ""}">${n}</button>`).join("")}</div>
    <div id="aba-fundo"></div>`;
  const area = () => document.getElementById("aba-fundo");
  const desenhar = {
    resumo: () => {
      area().innerHTML = `<div class="grade-cartoes">
          ${cartao("Cota", num(I.cota, 6), I.data ? `em ${dataBR(I.data)}` : "")}${cartao("Patrimônio", reais(I.pl), "")}
          ${cartao("Cotistas", num(I.cotst, 0), "")}${cartao("No mês", `<span class="${classeSinal(I.mes)}">${pct(I.mes, 2)}</span>`, "")}
          ${cartao("No ano", `<span class="${classeSinal(I.ano)}">${pct(I.ano, 2)}</span>`, "")}
          ${cartao("12 meses", `<span class="${classeSinal(I.m12)}">${pct(I.m12, 2)}</span>`, "")}
          ${cartao("24 meses", `<span class="${classeSinal(I.m24)}">${pct(I.m24, 2)}</span>`, "")}
          ${cartao("36 meses", `<span class="${classeSinal(I.m36)}">${pct(I.m36, 2)}</span>`, "")}
          ${cartao("Volatilidade 12m", pct(I.vol12, 2), "anualizada")}${cartao("Maior queda", pct(I.queda, 2), "desde o início da série")}
          ${cartao("Captação líquida 12m", `<span class="${classeSinal(I.capt12)}">${reais(I.capt12)}</span>`, "")}
          ${H ? `${cartao("Desde o início", `<span class="${classeSinal(H.ret_total)}">${pct(H.ret_total, 1)}</span>`, `desde ${dataBR(H.inicio)}${H.ret_anual != null ? ` · ${pct(H.ret_anual, 2)} ao ano` : ""}`)}
            ${cartao("Maior queda histórica", pct(H.queda, 2), "desde o início")}` : ""}</div>
        ${H || f.serie ? `<div class="grade">
          <div class="painel" data-info="fundo_cota"><h2>Cota (base 100)</h2><div class="grafico" id="g-cota"></div></div>
          <div class="painel"><h2>Patrimônio e captação líquida no mês</h2><div class="grafico" id="g-pl"></div></div>
          <div class="painel"><h2>Rentabilidade mensal</h2><div class="grafico" id="g-mensal"></div></div>
          <div class="painel"><h2>Cotistas</h2><div class="grafico" id="g-cotistas"></div></div></div>` : `<div class="painel"><p class="sub">Sem informe diário nos últimos 36 meses.</p></div>`}
        <div class="sub" style="margin-top:8px">Rentabilidade pela variação da cota (já líquida de taxas). Séries mensais com a cota do último dia útil
          de cada mês; informe diário da CVM até ${dataBR(M.diario_ate)}.${H ? ` Histórico completo desde ${dataBR(H.inicio)} (fundo monitorado).` : ""}</div>`;
      if (!H && !f.serie) return;
      const s = H || f.serie, rot = (H ? H.meses : M.meses).map((m) => rotuloPeriodo(`${m}-01`, "mensal")), JAN = H ? 1000 : 40;
      const c0 = s.c.find((v) => v != null);
      grafico(document.getElementById("g-cota"), { rotulos: rot, eixoEsq: "numero", janela: JAN,
        series: [{ nome: "Cota (base 100)", tipo: "line", cor: COR.ambar, valores: s.c.map((v) => (v == null ? null : (v / c0) * 100)) }] });
      grafico(document.getElementById("g-pl"), { rotulos: rot, eixoEsq: "reais", eixoDir: "reais", janela: JAN,
        series: [{ nome: "Captação líquida", tipo: "bar", cor: COR.roxo, valores: s.l },
          { nome: "Patrimônio", tipo: "line", eixo: "dir", cor: COR.azul, valores: s.p }] });
      grafico(document.getElementById("g-mensal"), { rotulos: rot, eixoEsq: "pct", janela: JAN,
        series: [{ nome: "Rentabilidade no mês", tipo: "bar", cor: COR.ambar,
          valores: s.c.map((v, i) => (i && v != null && s.c[i - 1] ? v / s.c[i - 1] - 1 : null)) }] });
      grafico(document.getElementById("g-cotistas"), { rotulos: rot, eixoEsq: "numero", janela: JAN,
        series: [{ nome: "Cotistas", tipo: "line", cor: COR.azul, valores: s.n }] });
    },
    cadastro: () => {
      area().innerHTML = `<div class="grade">
        <div class="painel"><h2>Classe</h2>${tabelaCampos(cl)}</div>
        <div class="painel"><h2>Fundo</h2>${tabelaCampos(fu)}</div>
        ${f.subclasses.length ? `<div class="painel largo"><h2>Subclasses (${f.subclasses.length})</h2><div class="rolagem"><table class="tabela">
          <tr><th style="text-align:left">Subclasse</th><th style="text-align:left">Nome</th><th>Situação</th><th>Público-alvo</th><th>Exclusivo</th><th>Previdenciário</th><th>Início</th></tr>
          ${f.subclasses.map((x) => `<tr><td style="text-align:left">${esc(x.ID_Subclasse)}</td><td style="text-align:left">${esc(x.Denominacao_Social)}</td>
            <td>${esc(x.Situacao)}</td><td>${esc(x.Publico_Alvo)}</td><td>${valorFundo("", x.Exclusivo)}</td><td>${valorFundo("", x.Previdenciario)}</td>
            <td>${dataBR(x.Data_Inicio)}</td></tr>`).join("")}</table></div></div>` : ""}</div>
        <div class="sub" style="margin-top:8px">Fonte: cadastro de fundos da CVM (registro de fundos, classes e subclasses), atualizado todo dia.</div>`;
    },
    risco: () => {
      const p = f.perfil || {};
      const cotistas = Object.keys(p).filter((k) => k.startsWith("NR_COTST_")).map((k) => {
        const tipo = k.replace("NR_COTST_", "");
        return [tipo, Number(p[k]), Number(p[`PR_PL_COTST_${tipo}`] || 0)];
      }).sort((a, b) => b[2] - a[2]);
      const emissores = [1, 2, 3].filter((i) => p[`CPF_CNPJ_EMISSOR_${i}`]).map((i) => [p[`CPF_CNPJ_EMISSOR_${i}`], p[`EMISSOR_LIGADO_${i}`], p[`PR_EMISSOR_${i}`]]);
      const usados = new Set(Object.keys(p).filter((k) => /^(NR_COTST_|PR_PL_COTST_|CPF_CNPJ_EMISSOR_|EMISSOR_LIGADO_|PR_EMISSOR_|PF_PJ_EMISSOR_)/.test(k)));
      const principais = ["PR_VAR_CARTEIRA", "MOD_VAR", "PR_VARIACAO_DIARIA_COTA", "PR_VARIACAO_DIARIA_COTA_ESTRESSE", "PR_ATIVO_CRED_PRIV",
        "PRAZO_CARTEIRA_TITULO", "PR_COLATERAL_DERIV", "VL_CONTRATO_COMPRA_DOLAR", "VL_CONTRATO_VENDA_DOLAR"];
      area().innerHTML = !f.perfil ? `<div class="painel"><p class="sub">Sem perfil mensal de ${mesCvm(M.perfil_mes)} para este fundo.</p></div>` : `<div class="grade">
        <div class="painel"><h2>Risco (perfil mensal ${mesCvm(M.perfil_mes)})</h2>${tabelaCampos(Object.fromEntries(principais.filter((k) => p[k]).map((k) => [k, p[k]])))}</div>
        <div class="painel"><h2>Cotistas por tipo</h2>${cotistas.length ? `<table class="tabela"><tr><th style="text-align:left">Tipo</th><th>Cotistas</th><th>% do PL</th></tr>
          ${cotistas.map(([t, n, pc]) => `<tr><td style="text-align:left">${esc(t.replace(/_/g, " ").toLowerCase())}</td><td>${num(n, 0)}</td><td>${num(pc, 2)}%</td></tr>`).join("")}</table>` : '<p class="sub">Sem dados.</p>'}</div>
        ${emissores.length ? `<div class="painel"><h2>Maiores emissores de crédito</h2><table class="tabela"><tr><th style="text-align:left">CNPJ/CPF</th><th>Ligado ao gestor</th><th>% do PL</th></tr>
          ${emissores.map(([c, l, pc]) => `<tr><td style="text-align:left">${esc(c)}</td><td>${valorFundo("", l)}</td><td>${num(Number(pc), 2)}%</td></tr>`).join("")}</table></div>` : ""}
        <div class="painel"><h2>Demais campos do perfil mensal</h2>${tabelaCampos(Object.fromEntries(Object.entries(p).filter(([k]) => !usados.has(k) && !principais.includes(k))))}</div></div>`;
      const P = hist && hist.perfil_hist;
      if (P && P.meses.length) {
        area().insertAdjacentHTML("afterbegin", `<div class="painel" style="margin-bottom:14px"><h2>VaR e cenário de estresse desde ${mesAno(`${P.meses[0]}-01`)}</h2>
          <div class="grafico" id="g-perfil"></div></div>`);
        grafico(document.getElementById("g-perfil"), { rotulos: P.meses.map((m) => rotuloPeriodo(`${m}-01`, "mensal")), eixoEsq: "pctPronto", janela: 1000,
          series: [{ nome: "VaR (% do PL)", tipo: "line", cor: COR.ambar, valores: P.var }, { nome: "Variação da cota no estresse (%)", tipo: "line", cor: COR.vermelho, valores: P.estresse }] });
      }
    },
    carteira: () => {
      const ct = f.carteira || {};
      const total = (ct.tipos || []).reduce((a, t) => a + (t[1] > 0 ? t[1] : 0), 0);
      const linhaFundo = ([c, n, v]) => `<tr><td style="text-align:left">${c ? `<a href="#/produtos/fundo/${c}">${esc(n || cnpjBR(c))}</a>` : esc(n)}</td>
        <td class="sub">${cnpjBR(c)}</td><td>${reais(v)}</td></tr>`;
      area().innerHTML = !f.carteira ? `<div class="painel"><p class="sub">Sem carteira (CDA) de ${mesCvm(M.carteira_mes)} para este fundo.</p></div>` : `<div class="grade">
        <div class="painel"><h2>Composição por tipo de aplicação (${mesCvm(M.carteira_mes)})</h2>
          ${ct.sigilo_ate ? `<div class="sub" style="margin-bottom:8px">Parte dos ativos está sob sigilo até ${dataBR(ct.sigilo_ate)}: entra só no total do tipo (marcado com 🔒).</div>` : ""}
          <table class="tabela"><tr><th style="text-align:left">Tipo</th><th>Valor</th><th>% dos ativos</th></tr>
          ${(ct.tipos || []).map(([t, v, s]) => `<tr><td style="text-align:left">${esc(t)}${s ? " 🔒" : ""}</td><td>${reais(v)}</td><td>${v > 0 && total ? pct(v / total) : "—"}</td></tr>`).join("")}</table></div>
        <div class="painel"><h2>Maiores ativos abertos</h2>${(ct.ativos || []).length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Ativo</th><th style="text-align:left">Tipo</th><th>Vencimento</th><th>Valor</th></tr>
          ${ct.ativos.map(([t, d, ve, v]) => `<tr><td style="text-align:left">${esc(d || "—")}</td><td style="text-align:left" class="sub">${esc(t)}</td><td>${dataBR(ve)}</td><td>${reais(v)}</td></tr>`).join("")}</table></div>`
          : '<p class="sub">Nenhum ativo aberto (todos sob sigilo ou carteira vazia).</p>'}</div>
        ${ct.investe_em ? `<div class="painel"><h2>Fundos em que investe</h2><table class="tabela"><tr><th style="text-align:left">Fundo</th><th>CNPJ</th><th>Valor</th></tr>${ct.investe_em.map(linhaFundo).join("")}</table></div>` : ""}
        ${ct.investidores ? `<div class="painel"><h2>Fundos que investem nele (${num(ct.investidores.n, 0)} · ${reais(ct.investidores.total)})</h2>
          <table class="tabela"><tr><th style="text-align:left">Fundo</th><th>CNPJ</th><th>Valor</th></tr>${ct.investidores.lista.map(linhaFundo).join("")}</table></div>` : ""}</div>
        <div class="sub" style="margin-top:8px">Fonte: composição e diversificação das aplicações (CDA) da CVM, mensal.</div>`;
      const CH = hist && hist.carteira_hist;
      if (CH && CH.meses.length) {
        area().insertAdjacentHTML("afterbegin", `<div class="painel" style="margin-bottom:14px"><h2>Composição da carteira desde ${mesAno(`${CH.meses[0]}-01`)}</h2>
          <div class="sub">Valor por tipo de aplicação em cada mês (inclui os ativos sob sigilo, que a CVM informa só no total do tipo).</div>
          <div class="grafico alto" id="g-carteira-hist"></div></div>`);
        grafico(document.getElementById("g-carteira-hist"), { rotulos: CH.meses.map((m) => rotuloPeriodo(`${m}-01`, "mensal")), eixoEsq: "reais", janela: 1000,
          series: Object.entries(CH.tipos).map(([t, v], i) => ({ nome: t, tipo: "bar", pilha: "c", cor: PALETA_GRAF[i % PALETA_GRAF.length], valores: v })) });
      }
    },
    condicoes: () => {
      const L = f.lamina;
      const anosL = L && L.anos ? [...L.anos].sort((a, b) => b[0] - a[0]) : [];
      // fundo monitorado: rentabilidade anual de todas as lâminas desde 2014 (cada uma traz até 10 anos)
      const anosH = hist && hist.lamina_anos ? hist.lamina_anos.map(([a, r, b]) => [a, r, b, null]) : [];
      const anos = anosH.length > anosL.length ? anosH : anosL;
      area().innerHTML = `<div class="grade">
        ${L && L.dados ? `<div class="painel"><h2>Lâmina (${mesCvm(M.lamina_mes)})</h2>${tabelaCampos(L.dados)}</div>` : ""}
        ${anos.length ? `<div class="painel"><h2>Rentabilidade por ano (lâmina)</h2><table class="tabela"><tr><th>Ano</th><th>Fundo</th><th>Benchmark</th><th>% do benchmark</th></tr>
          ${anos.map(([a, r, b, pf]) => `<tr><td>${esc(a)}</td><td>${r == null ? "—" : `${num(Number(r), 2)}%`}</td><td>${b == null ? "—" : `${num(Number(b), 2)}%`}</td>
            <td>${pf == null ? "—" : `${num(Number(pf), 2)}%`}</td></tr>`).join("")}</table></div>` : ""}
        ${L && L.carteira ? `<div class="painel"><h2>Carteira na lâmina</h2><table class="tabela"><tr><th style="text-align:left">Tipo de ativo</th><th>% do PL</th></tr>
          ${L.carteira.map(([t, v]) => `<tr><td style="text-align:left">${esc(t)}</td><td>${num(Number(v), 2)}%</td></tr>`).join("")}</table></div>` : ""}
        <div class="painel"><h2>Extrato de informações${f.extrato && f.extrato.DT_COMPTC ? ` (${dataBR(f.extrato.DT_COMPTC)})` : ""}</h2>
          ${f.extrato ? `<div class="sub" style="margin-bottom:8px">Documento anual; pode ser anterior à adaptação à RCVM 175 e estar desatualizado.</div>${tabelaCampos(f.extrato, ["DT_COMPTC"])}` : '<p class="sub">Sem extrato.</p>'}</div>
        ${!L ? `<div class="painel"><h2>Lâmina</h2><p class="sub">Sem lâmina: só os fundos oferecidos ao público em geral entregam (masters e exclusivos não têm).</p></div>` : ""}</div>`;
    },
    documentos: () => {
      const docs = (hist && hist.documentos) || f.documentos || [], ent = f.entregas || { docs: [], reap_diario: 0 };
      area().innerHTML = `<div class="grade">
        <div class="painel"><h2>Documentos (${docs.length})</h2>${docs.length ? `<div class="rolagem rolagem-y" style="max-height:640px"><table class="tabela"><tr><th>Recebido</th><th>Competência</th><th style="text-align:left">Tipo</th><th></th></tr>
          ${docs.map(([r, c, t, l]) => `<tr><td>${dataBR(r)}</td><td>${dataBR(c)}</td><td style="text-align:left">${esc(t)}</td>
            <td>${l ? `<a href="${esc(l)}" target="_blank" rel="noopener">abrir</a>` : ""}</td></tr>`).join("")}</table></div>` : '<p class="sub">Nenhum documento eventual neste ano e no anterior.</p>'}
          <div class="sub" style="margin-top:8px">Regulamento, anexos, demonstrações, assembleias, fatos relevantes e outros (documentos eventuais da CVM,
            ${hist && hist.documentos ? "todos desde 2005: fundo monitorado" : "ano corrente e anterior"}).</div></div>
        <div class="painel"><h2>Entregas à CVM (últimos meses)</h2>
          ${ent.reap_diario ? `<div class="sub" style="margin-bottom:8px">Informe diário reapresentado ${num(ent.reap_diario, 0)} vez(es) no período.</div>` : ""}
          ${ent.docs.length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Documento</th><th>Competência</th><th>Entregue em</th><th>Apresentação</th></tr>
          ${ent.docs.map(([t, c, e, a]) => `<tr><td style="text-align:left">${esc(t)}</td><td>${dataBR(c)}</td><td>${esc(e ? `${dataBR(e.slice(0, 10))} ${e.slice(11)}` : "—")}</td><td>${esc(a)}</td></tr>`).join("")}</table></div>`
          : '<p class="sub">Nenhuma entrega além do informe diário.</p>'}</div></div>`;
    },
  };
  desenhar[ABA_FUNDO]();
  document.getElementById("abas-fundo").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_FUNDO = b.dataset.k;
    document.querySelectorAll("#abas-fundo button").forEach((x) => x.classList.toggle("ativo", x === b));
    limparGraficos();
    desenhar[ABA_FUNDO]();
    decorarPaineis();
  });
}

/* ============ Produtos › Real Estate — pipeline/real_estate.py ============ */
// Duas partes: País (EUA, todas as fontes) e Regiões (MSAs, só o que existe por MSA). Mesma ordem de leitura em tudo:
// Preços → Vendas e oferta → Construção → Crédito (inadimplência, nas regiões) → Aluguel.
const ABAS_RE_PAIS = [["precos", "Preços"], ["oferta", "Vendas e oferta"], ["construcao", "Construção"], ["credito", "Crédito"], ["aluguel", "Aluguel"]];
const ABAS_RE_REG = [["ranking", "Ranking das MSAs"], ["precos", "Preços"], ["oferta", "Vendas e oferta"],
  ["construcao", "Construção"], ["credito", "Crédito"], ["aluguel", "Aluguel"]];  // da 2ª em diante: a MSA escolhida contra os EUA
let RE_ABA_PAIS = "precos", RE_ABA_REG = "ranking", RE_GEO = "35620", RE_ORDEM = { col: "hpi12", desc: true };

// séries: datas ISO + valores; comparações por data (mensal, trimestral ou semanal)
const reAlvo = (iso, meses) => { const d = new Date(`${iso}T12:00:00`); d.setMonth(d.getMonth() - meses); return d.toISOString().slice(0, 10); };
function reValorEm(s, iso, folgaDias = 45) {  // último valor até a data, se não estiver longe demais
  if (!s || !s.datas) return null;
  let i = s.datas.length - 1;
  while (i >= 0 && s.datas[i] > iso) i--;
  if (i < 0 || (new Date(iso) - new Date(s.datas[i])) / 864e5 > folgaDias) return null;
  return s.valores[i];
}
function reVar(s, meses) {  // variação % do último valor contra N meses antes
  const u = ultimo(s);
  if (u.valor == null) return null;
  const a = reValorEm(s, reAlvo(u.data, meses));
  return a ? (u.valor / a - 1) * 100 : null;
}
function reDif(s, meses) {  // diferença em pontos do último valor contra N meses antes
  const u = ultimo(s);
  if (u.valor == null) return null;
  const a = reValorEm(s, reAlvo(u.data, meses));
  return a == null ? null : u.valor - a;
}
const reMedia = (s, anos = null) => {
  if (!s || !s.valores.length) return null;
  const ini = anos ? reAlvo(ultimo(s).data, anos * 12) : "";
  const v = s.valores.filter((x, i) => s.datas[i] > ini && x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const reSerieVar = (s, meses = 12) => (s ? s.datas.map((d, i) => { const a = reValorEm(s, reAlvo(d, meses)); return [d, a ? (s.valores[i] / a - 1) * 100 : null]; }).filter((p) => p[1] != null) : []);
const reSoma12 = (s) => (s ? s.datas.map((d, i) => (i >= 11 && s.datas[i - 11] === reAlvo(d, 11) ? [d, s.valores.slice(i - 11, i + 1).reduce((a, b) => a + b, 0)] : null)).filter(Boolean) : []);
const reVarSoma12 = (s) => { const p = reSoma12(s); return p.length < 13 ? null : (p[p.length - 1][1] / p[p.length - 13][1] - 1) * 100; };
const reRef = (s) => { const d = ultimo(s).data; return d ? mesAno(d) : "—"; };
const reRefTri = (s) => { const d = ultimo(s).data; return d ? `${Math.ceil(Number(d.slice(5, 7)) / 3)}º tri/${d.slice(0, 4)}` : "—"; };
const reSinal = (v, casas = 1, suf = "%") => (v == null || !isFinite(v) ? "—" : `<span class="${classeSinal(v)}">${v > 0 ? "+" : ""}${num(v, casas)}${suf}</span>`);
const reBps = (v) => (v == null || !isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${num(v * 100, 0)} bps`);
const reUsd = (v, casas = 1) => (v == null || !isFinite(v) ? "—" : v < 1e4 ? `US$ ${num(v, 0)}` : usd(v, casas));
const reL = (nome, s, cor, extra = {}) => ({ nome, valores: Array.isArray(s) ? s : Pares(s), tipo: "line", cor, ...extra });
const reB = (nome, s, cor, extra = {}) => ({ nome, valores: Array.isArray(s) ? s : Pares(s), tipo: "bar", cor, ...extra });
const reFixa = (s, v, nome, cor = COR.cinza) => ({ nome, valores: s && s.datas && v != null ? s.datas.map((d) => [d, v]) : [], tipo: "line", cor, tracejado: true });
const reT = (anos, extra) => ({ xTempo: true, inicioTempo: desde(anos), deslizante: true, ...extra });

async function reCarregar() {
  const D = await dadosGz("dados/realestate/eua.json.gz");
  MOEDA = "US$";
  const F = D.fontes || {};
  const S = (fonte, chave, geo) => (((F[fonte] || {}).geo || {})[geo] || {})[chave] || null;
  const N = (fonte, chave) => ((F[fonte] || {}).nacional || {})[chave] || null;
  return { D, F, S, N };
}

// Página em blocos: título do bloco, cartões e, logo abaixo, os gráficos na mesma ordem dos cartões
function reDesenhar({ titulo, sub, abas, aba, idAbas, topo = "", blocos, rodape = "", trilha = "EUA" }) {
  const graficosPagina = [];
  const corpo = blocos.map((b) => {
    const ids = (b.graficos || []).map((g) => { graficosPagina.push(g); return `gre-${graficosPagina.length - 1}`; });
    return `<div class="re-bloco"><h3>${b.titulo}</h3></div>
      ${b.aviso ? `<div class="aviso">${b.aviso}</div>` : ""}
      ${b.cartoes && b.cartoes.length ? `<div class="grade-cartoes">${b.cartoes.join("")}</div>` : ""}
      ${ids.length ? `<div class="grade">${b.graficos.map((g, i) => painelG(ids[i], g.t, g.info, "", g.largo ? "largo" : "")).join("")}</div>` : ""}
      ${b.html ? `<div class="grade">${b.html}</div>` : ""}`;
  }).join("");
  app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos">Produtos</a> › Real Estate › ${trilha}</div><h1>${titulo}</h1>
      <div class="sub">${sub}</div></div></div>
    <div class="seletor seletor-editoria" id="${idAbas}" style="margin:0 0 12px">${abas.map(([k, n]) => `<button data-k="${k}" class="${k === aba ? "ativo" : ""}">${n}</button>`).join("")}</div>
    ${topo}${corpo}${rodape}`;
  graficosPagina.forEach((g, i) => grafico(document.getElementById(`gre-${i}`), g.op));
}

function reRodape(D, nomes) {
  const falhas = (D.falhas || []).filter((f) => nomes.some((n) => f.startsWith(n)));
  return `<div class="nota secao">Coleta de ${dataBR(String(D.gerado_em || "").slice(0, 10))}. Cada cartão traz o período de referência do dado; as fontes
    publicam com defasagens diferentes.${falhas.length ? ` Fontes com problema na última coleta (ficou a versão anterior, se havia): ${falhas.map(esc).join(" · ")}` : ""}</div>`;
}

// ---------- País (EUA): todas as fontes ----------
async function paginaRealEstatePais() {
  const { D, S, N } = await reCarregar();
  const us = (fonte, chave) => S(fonte, chave, "us");
  const hpi = us("fhfa", "hpi"), preco = us("redfin", "preco_mediano"), vendas = us("redfin", "vendas"), meses = us("redfin", "meses_oferta");
  const estoque = us("realtor", "estoque"), permits = us("fred", "permits_total"), hip = N("fred", "hipoteca30"), hip15 = N("fred", "hipoteca15");
  const acess = us("acessibilidade", "acessibilidade"), prest = us("acessibilidade", "prestacao");
  const renda = us("acs", "renda") || N("fred", "renda_cps");
  const inad90 = us("cfpb_inadimplencia", "inad_90"), inad30 = us("cfpb_inadimplencia", "inad_30_89"), zori = us("zillow", "zori");
  const origQ = N("cfpb_originacoes", "originacoes_qtd"), origV = N("cfpb_originacoes", "originacoes_vol");
  const cs = us("fred", "cs"), cs20 = us("fred", "cs20"), pend = us("redfin", "pendentes"), starts = us("fred", "starts_total");
  const spread = N("fred", "spread_30_10"), t10 = N("fred", "treasury10"), vac = N("fred", "vacancia_aluguel"), prop = N("fred", "propriedade");
  const nm = (k) => us("nmdb_perf", k);
  const milAnual = (x) => (ultimo(x).valor == null ? "—" : `${num(ultimo(x).valor, 0)} mil`);
  const C = {
    hpi12: cartao("Preços (FHFA HPI) em 12 meses", reSinal(reVar(hpi, 12)), `índice ${num(ultimo(hpi).valor, 1)} · ${reRef(hpi)} · dessaz.`),
    preco: cartao("Preço mediano de venda", reUsd(ultimo(preco).valor), `12m: ${reSinal(reVar(preco, 12))} · ${reRef(preco)} · Redfin`),
    vendas: cartao("Casas vendidas no mês", qtd(ultimo(vendas).valor), `12m: ${reSinal(reVar(vendas, 12))} · ${reRef(vendas)} · Redfin`),
    pend: cartao("Vendas pendentes", qtd(ultimo(pend).valor), `contratos assinados · 12m: ${reSinal(reVar(pend, 12))} · ${reRef(pend)} · Redfin`),
    cs: cartao("Case-Shiller Nacional em 12 meses", reSinal(reVar(cs, 12)), `índice ${num(ultimo(cs).valor, 1)} · ${reRef(cs)} · S&P CoreLogic`),
    starts: cartao("Construções iniciadas", milAnual(starts), `housing starts, anualizado · 12m: ${reSinal(reVar(starts, 12))} · ${reRef(starts)} · Census`),
    spread: cartao("Spread hipoteca × Treasury 10a", spread ? `${num(ultimo(spread).valor, 2)} p.p.` : "—", `média desde 2000: ${num(reMedia(spread), 2)} p.p. · ${dataBR(ultimo(spread).data)}`),
    vac: cartao("Vacância de aluguel", pctPronto(ultimo(vac).valor, 1), `12m: ${reSinal(reDif(vac, 12), 1, " p.p.")} · ${reRefTri(vac)} · Census HVS`),
    meses: cartao("Months of supply", num(ultimo(meses).valor, 1), `meses · 12m: ${reSinal(reDif(meses, 12), 1, "")} · ${reRef(meses)} · Redfin`),
    estoque: cartao("Estoque ativo", qtd(ultimo(estoque).valor), `anúncios · 12m: ${reSinal(reVar(estoque, 12))} · ${reRef(estoque)} · Realtor.com`),
    permits: cartao("Licenças de construção", ultimo(permits).valor == null ? "—" : `${num(ultimo(permits).valor, 0)} mil`, `unidades, anualizado e dessaz. · 12m: ${reSinal(reVar(permits, 12))} · ${reRef(permits)} · Census`),
    hip: cartao("Hipoteca 30 anos", pctPronto(ultimo(hip).valor), `52 semanas: ${reBps(reDif(hip, 12))} · ${dataBR(ultimo(hip).data)} · Freddie Mac`),
    acess: cartao("Acessibilidade", acess ? `${num(ultimo(acess).valor, 1)}%` : "—", `prestação ÷ renda · ${reUsd(ultimo(prest).valor)}/mês · ${reRef(acess)}`),
    inad90: cartao("Inadimplência 90+ dias", pctPronto(ultimo(inad90).valor, 1), `12m: ${reBps(reDif(inad90, 12))} · ${reRef(inad90)} · CFPB`),
    zori: cartao("Aluguel (Zillow ZORI)", reUsd(ultimo(zori).valor), `por mês · 12m: ${reSinal(reVar(zori, 12))} · ${reRef(zori)}`),
  };
  const A = {
    precos: [{ titulo: "Preços", cartoes: [
      cartao("HPI em 3 meses", reSinal(reVar(hpi, 3)), reRef(hpi)), cartao("HPI em 6 meses", reSinal(reVar(hpi, 6)), "FHFA purchase-only"),
      cartao("HPI em 12 meses", reSinal(reVar(hpi, 12)), "dessazonalizado"), cartao("Acumulado 3 anos", reSinal(reVar(hpi, 36)), ""),
      cartao("Acumulado 5 anos", reSinal(reVar(hpi, 60)), ""), cartao("Acumulado 10 anos", reSinal(reVar(hpi, 120)), ""), C.cs,
      cartao("Case-Shiller 20 cidades em 12 meses", reSinal(reVar(cs20, 12)), `${reRef(cs20)} · S&P CoreLogic`), C.preco], graficos: [
      { t: "Índice de preços FHFA (purchase-only, dessaz.)", info: "re_hpi", op: reT(20, { eixoEsq: "numero", series: [reL("HPI (1991 = 100)", hpi, COR.ambar)] }) },
      { t: "Valorização em 12 meses: FHFA × Case-Shiller", info: "re_case_shiller", op: reT(20, { eixoEsq: "pctPronto", series: [
        reL("FHFA HPI", reSerieVar(hpi), COR.ambar), reL("Case-Shiller Nacional", reSerieVar(cs), COR.azul), reL("Case-Shiller 20 cidades", reSerieVar(cs20), COR.cinza, { tracejado: true })] }) },
      { t: "Preço mediano de venda (Redfin)", info: "re_preco", largo: true, op: reT(14, { eixoEsq: "reais", eixoDir: "pctPronto", series: [
        reB("Preço mediano (US$)", preco, COR.ambar), reL("Variação em 12 meses (eixo direito)", reSerieVar(preco), COR.azul, { eixo: "dir" })] }) }] }],
    oferta: [{ titulo: "Vendas e oferta", cartoes: [C.vendas, C.pend, C.meses, C.estoque,
      cartao("Estoque × média histórica", reSinal(ultimo(estoque).valor != null ? (ultimo(estoque).valor / reMedia(estoque) - 1) * 100 : null), `média desde ${estoque ? mesAno(estoque.datas[0]) : "—"} · Realtor.com`),
      cartao("Novos anúncios", qtd(ultimo(us("redfin", "novos_anuncios")).valor), `12m: ${reSinal(reVar(us("redfin", "novos_anuncios"), 12))} · Redfin`),
      cartao("Anúncios com redução de preço", pctPronto(ultimo(us("realtor", "reducao_preco")).valor, 1), `12m: ${reSinal(reDif(us("realtor", "reducao_preco"), 12), 1, " p.p.")} · Realtor.com`),
      cartao("Dias no mercado (mediana)", num(ultimo(us("redfin", "dias_mercado")).valor, 0), `venda ÷ preço pedido: ${pctPronto(ultimo(us("redfin", "venda_lista")).valor, 1)} · Redfin`)], graficos: [
      { t: "Casas vendidas (Redfin)", info: "re_vendas", op: reT(10, { eixoEsq: "qtd", eixoDir: "pctPronto", series: [
        reB("Vendidas no mês", vendas, COR.ambar), reL("Variação em 12 meses (eixo direito)", reSerieVar(vendas), COR.azul, { eixo: "dir" })] }) },
      { t: "Vendas pendentes × concluídas (Redfin)", info: "re_pendentes", op: reT(10, { eixoEsq: "qtd", series: [
        reL("Pendentes (contratos assinados no mês)", pend, COR.ambar), reL("Concluídas (fechamento)", vendas, COR.azul)] }) },
      { t: "Months of supply (Redfin)", info: "re_oferta", op: reT(10, { eixoEsq: "numero", series: [reL("Meses para vender o estoque", meses, COR.ambar), reFixa(meses, reMedia(meses), "Média da série")] }) },
      { t: "Estoque ativo e novos anúncios (Realtor.com)", info: "re_estoque", op: reT(10, { eixoEsq: "qtd", series: [
        reL("Anúncios ativos", estoque, COR.ambar), reFixa(estoque, reMedia(estoque), "Média da série"), reL("Novos anúncios no mês", us("realtor", "novos_anuncios_rdc"), COR.azul, { tracejado: true })] }) },
      { t: "Redução de preço, venda ÷ preço pedido e dias no mercado", info: "re_dinamica", op: reT(10, { eixoEsq: "pctPronto", eixoDir: "numero", series: [
        reL("Anúncios com redução de preço (%)", us("realtor", "reducao_preco"), COR.ambar), reL("Venda ÷ preço pedido (%)", us("redfin", "venda_lista"), COR.verde),
        reL("Dias no mercado (eixo direito)", us("redfin", "dias_mercado"), COR.azul, { eixo: "dir", tracejado: true })] }) }] }],
    construcao: [{ titulo: "Construção", cartoes: [C.permits,
      cartao("Unifamiliar (1 unidade)", ultimo(us("fred", "permits_1")).valor == null ? "—" : `${num(ultimo(us("fred", "permits_1")).valor, 0)} mil`, `12m: ${reSinal(reVar(us("fred", "permits_1"), 12))}`),
      cartao("2 a 4 unidades", ultimo(us("fred", "permits_2a4")).valor == null ? "—" : `${num(ultimo(us("fred", "permits_2a4")).valor, 0)} mil`, `12m: ${reSinal(reVar(us("fred", "permits_2a4"), 12))}`),
      cartao("Multifamily (5+ unidades)", ultimo(us("fred", "permits_5")).valor == null ? "—" : `${num(ultimo(us("fred", "permits_5")).valor, 0)} mil`, `12m: ${reSinal(reVar(us("fred", "permits_5"), 12))}`),
      C.starts, cartao("Iniciadas: unifamiliar", milAnual(us("fred", "starts_1")), `12m: ${reSinal(reVar(us("fred", "starts_1"), 12))}`),
      cartao("Iniciadas: 5+ unidades", milAnual(us("fred", "starts_5")), `12m: ${reSinal(reVar(us("fred", "starts_5"), 12))}`)], graficos: [
      { t: "Licenças de construção por tipo — unidades, anualizado e dessaz. (mil)", info: "re_permits", largo: true, op: reT(20, { eixoEsq: "numero", series: [
        reL("1 unidade (unifamiliar)", us("fred", "permits_1"), COR.ambar), reL("5+ unidades (multifamily)", us("fred", "permits_5"), COR.azul),
        reL("2 a 4 unidades", us("fred", "permits_2a4"), COR.cinza), reL("Total", permits, COR.verde, { tracejado: true })] }) },
      { t: "Licenças × construções iniciadas (mil, anualizado e dessaz.)", info: "re_starts", op: reT(20, { eixoEsq: "numero", series: [
        reL("Licenças (total)", permits, COR.ambar), reL("Iniciadas (total)", starts, COR.azul)] }) },
      { t: "Construções iniciadas por tipo (mil, anualizado e dessaz.)", info: "re_starts", op: reT(20, { eixoEsq: "numero", series: [
        reL("Unifamiliar", us("fred", "starts_1"), COR.ambar), reL("5+ unidades (multifamily)", us("fred", "starts_5"), COR.azul)] }) }] }],
    credito: [
      { titulo: "Custo do financiamento e acessibilidade", cartoes: [C.hip,
        cartao("30 anos × média de 5 anos", reBps(ultimo(hip).valor != null && reMedia(hip, 5) != null ? ultimo(hip).valor - reMedia(hip, 5) : null), `média: ${pctPronto(reMedia(hip, 5))}`),
        cartao("30 anos × média de 10 anos", reBps(ultimo(hip).valor != null && reMedia(hip, 10) != null ? ultimo(hip).valor - reMedia(hip, 10) : null), `média: ${pctPronto(reMedia(hip, 10))}`),
        cartao("Hipoteca 15 anos", pctPronto(ultimo(hip15).valor), "Freddie Mac"),
        cartao("Treasury de 10 anos", pctPronto(ultimo(t10).valor), "média da semana da PMMS"), C.spread, C.acess,
        cartao("Renda mediana dos domicílios", reUsd(ultimo(renda).valor), `por ano · ${ultimo(renda).data ? ultimo(renda).data.slice(0, 4) : "—"} · ${us("acs", "renda") ? "Census ACS" : "Census CPS"}`)], graficos: [
        { t: "Taxa de hipoteca (Freddie Mac PMMS)", info: "re_hipoteca", op: reT(15, { eixoEsq: "pctPronto", series: [
          reL("30 anos", hip, COR.ambar), reL("15 anos", hip15, COR.azul), reFixa(hip, reMedia(hip, 5), "Média de 5 anos (30a)"), reFixa(hip, reMedia(hip, 10), "Média de 10 anos (30a)", COR.roxo)] }) },
        { t: "Spread da hipoteca de 30 anos sobre o Treasury de 10 anos", info: "re_spread", op: reT(15, { eixoEsq: "pctPronto", eixoDir: "pctPronto", series: [
          reB("Spread (p.p., eixo direito)", spread, COR.cinza, { eixo: "dir" }), reL("Hipoteca 30 anos", hip, COR.ambar), reL("Treasury 10 anos", t10, COR.azul)] }) },
        { t: "Acessibilidade: prestação ÷ renda mediana", info: "re_acessibilidade", op: reT(14, { eixoEsq: "pctPronto", eixoDir: "reais", series: [
          reL("% da renda", acess, COR.ambar), reL("Prestação mensal (eixo direito)", prest, COR.azul, { eixo: "dir", tracejado: true })] }) }] },
      { titulo: "Concessão e estoque de hipotecas", cartoes: [
        cartao("Originações de hipotecas", qtd(ultimo(origQ).valor), `no mês, dessaz. · 12m: ${reSinal(reVar(origQ, 12))} · ${reRef(origQ)} · CFPB`),
        cartao("Volume originado", usd(ultimo(origV).valor), `no mês, dessaz. · 12m: ${reSinal(reVar(origV, 12))} · CFPB`),
        cartao("Saldo de hipotecas", usd((ultimo(N("nmdb", "nmdb_saldo")).valor || NaN) * 1e9), `${num((ultimo(N("nmdb", "nmdb_qtd")).valor || NaN) / 1e3, 1)} mi de contratos · ${reRefTri(N("nmdb", "nmdb_saldo"))} · FHFA NMDB`),
        cartao("Juro médio do estoque", pctPronto(ultimo(N("nmdb", "nmdb_juro")).valor, 1), `${pctPronto(ultimo(N("nmdb", "nmdb_juro6")).valor, 1)} dos contratos a 6% ou mais`),
        cartao("LTV médio (a mercado)", pctPronto(ultimo(N("nmdb", "nmdb_ltv")).valor, 1), "saldo ÷ valor atual do imóvel")], graficos: [
        { t: "Originações de hipotecas (CFPB, dessaz.)", info: "re_originacoes", op: reT(15, { eixoEsq: "qtd", eixoDir: "reais", series: [
          reB("Contratos no mês", origQ, COR.ambar), reL("Volume em US$ (eixo direito)", origV, COR.azul, { eixo: "dir" })] }) },
        { t: "Estoque de hipotecas (FHFA NMDB)", info: "re_nmdb", op: reT(15, { eixoEsq: "reais", eixoDir: "pctPronto", series: [
          reB("Saldo devedor", N("nmdb", "nmdb_saldo") ? Pares(N("nmdb", "nmdb_saldo")).map(([d, v]) => [d, v * 1e9]) : [], COR.ambar),
          reL("Juro médio (eixo direito)", N("nmdb", "nmdb_juro"), COR.azul, { eixo: "dir" }),
          reL("% abaixo de 3% (eixo direito)", N("nmdb", "nmdb_juro3"), COR.verde, { eixo: "dir", tracejado: true }),
          reL("% a 6% ou mais (eixo direito)", N("nmdb", "nmdb_juro6"), COR.vermelho, { eixo: "dir", tracejado: true })] }) }] },
      { titulo: "Inadimplência", cartoes: [
        cartao("Atraso 90+ (NMDB)", pctPronto(ultimo(nm("inad_90")).valor, 1), `30–89: ${pctPronto(ultimo(nm("inad_30_89")).valor, 1)} · ${reRefTri(nm("inad_90"))} · FHFA NMDB`),
        cartao("Em execução (foreclosure)", pctPronto(ultimo(nm("execucao")).valor, 1), `12m: ${reBps(reDif(nm("execucao"), 12))} · FHFA NMDB`),
        cartao("Em carência (forbearance)", pctPronto(ultimo(nm("carencia")).valor, 1), `${reRefTri(nm("carencia"))} · FHFA NMDB`), C.inad90,
        cartao("Atraso de 30 a 89 dias", pctPronto(ultimo(inad30).valor, 1), `12m: ${reBps(reDif(inad30, 12))} · ${reRef(inad30)}`),
        cartao("90+ × média histórica", reBps(ultimo(inad90).valor != null ? ultimo(inad90).valor - reMedia(inad90) : null), `média desde 2008: ${pctPronto(reMedia(inad90), 1)}`),
        cartao("30–89 × média histórica", reBps(ultimo(inad30).valor != null ? ultimo(inad30).valor - reMedia(inad30) : null), `média desde 2008: ${pctPronto(reMedia(inad30), 1)}`)], graficos: [
        { t: "Hipotecas em atraso (CFPB)", info: "re_inadimplencia", largo: true, op: reT(20, { eixoEsq: "pctPronto", series: [
          reL("90 dias ou mais", inad90, COR.vermelho), reL("30 a 89 dias", inad30, COR.ambar),
          reFixa(inad90, reMedia(inad90), "Média histórica 90+"), reFixa(inad30, reMedia(inad30), "Média histórica 30–89", COR.roxo)] }) },
        { t: "Atraso, execução e carência (FHFA NMDB, trimestral)", info: "re_nmdb_perf", largo: true, op: reT(24, { eixoEsq: "pctPronto", series: [
          reL("30 a 89 dias", nm("inad_30_89"), COR.ambar), reL("90 dias ou mais", nm("inad_90"), COR.vermelho),
          reL("Em execução (foreclosure)", nm("execucao"), COR.azul), reL("Em carência (forbearance)", nm("carencia"), COR.cinza, { tracejado: true })] }) }] },
    ],
    aluguel: [{ titulo: "Aluguel", cartoes: [C.zori,
      cartao("Aluguel no mês", reSinal(reVar(zori, 1), 2), reRef(zori)), cartao("Aluguel em 12 meses", reSinal(reVar(zori, 12)), "rent growth"),
      cartao("Acumulado 3 anos", reSinal(reVar(zori, 36)), ""), cartao("Acumulado 5 anos", reSinal(reVar(zori, 60)), ""),
      cartao("Aluguel − preço (12 meses)", reSinal(reVar(zori, 12) != null && reVar(hpi, 12) != null ? reVar(zori, 12) - reVar(hpi, 12) : null, 1, " p.p."), "ZORI 12m menos FHFA HPI 12m"),
      C.vac, cartao("Taxa de propriedade", pctPronto(ultimo(prop).valor, 1), `domicílios donos do imóvel · ${reRefTri(prop)} · Census HVS`)], graficos: [
      { t: "Aluguel observado — Zillow ZORI (US$ por mês)", info: "re_zori", op: reT(12, { eixoEsq: "reais", series: [reL("ZORI", zori, COR.ambar)] }) },
      { t: "Vacância de aluguel e taxa de propriedade (Census HVS)", info: "re_vacancia", op: reT(24, { eixoEsq: "pctPronto", eixoDir: "pctPronto", series: [
        reL("Vacância de aluguel", vac, COR.ambar), reL("Taxa de propriedade (eixo direito)", prop, COR.azul, { eixo: "dir" })] }) },
      { t: "Rent growth × valorização dos imóveis (12 meses)", info: "re_zori", op: reT(12, { eixoEsq: "pctPronto", series: [
        reL("Aluguel (ZORI)", reSerieVar(zori), COR.ambar), reL("Preço (FHFA HPI)", reSerieVar(hpi), COR.azul)] }) },
      { t: "Rent growth mensal (ZORI)", info: "re_zori", largo: true, op: reT(5, { eixoEsq: "pctPronto", series: [reB("Variação no mês", reSerieVar(zori, 1), COR.ambar)] }) }] }],
  };
  if (!A[RE_ABA_PAIS]) RE_ABA_PAIS = "precos";
  reDesenhar({ titulo: "Real Estate · Estados Unidos", idAbas: "re-abas", abas: ABAS_RE_PAIS, aba: RE_ABA_PAIS, blocos: A[RE_ABA_PAIS],
    sub: "Mercado imobiliário residencial do país · FHFA, Redfin, Realtor.com, Census, Freddie Mac, CFPB e Zillow · para comparar as regiões metropolitanas, veja <a href=\"#/produtos/realestate/eua/regioes\">Regiões (MSAs)</a>",
    rodape: reRodape(D, ["FHFA", "Redfin", "Realtor", "FRED", "Census", "CFPB", "Zillow"]) });
  document.getElementById("re-abas").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    RE_ABA_PAIS = b.dataset.k; limparGraficos(); paginaRealEstatePais().then(() => decorarPaineis());
  });
}

// ---------- Regiões (MSAs): só fontes com dado por MSA, sempre comparadas com os EUA ----------
async function paginaRealEstateRegioes() {
  const { D, S } = await reCarregar();
  if (!D.msas.some((m) => m.cbsa === RE_GEO)) RE_GEO = D.msas[0].cbsa;
  const hpiG = (g) => S("fhfa", "hpi_tri", g);  // trimestral nas MSAs e nos EUA, para comparar na mesma base
  const redesenhar = () => { limparGraficos(); paginaRealEstateRegioes().then(() => decorarPaineis()); };

  function linhaMsa(g, nome) {
    return { cbsa: g, nome, hpi12: reVar(hpiG(g), 12), hpi5a: reVar(hpiG(g), 60), preco: ultimo(S("redfin", "preco_mediano", g)).valor,
      preco12: reVar(S("redfin", "preco_mediano", g), 12), vendas12: reVar(S("redfin", "vendas", g), 12), meses: ultimo(S("redfin", "meses_oferta", g)).valor,
      estoque12: reVar(S("realtor", "estoque", g), 12), permits: g === "us" ? null : (reSoma12(S("census_bps", "permits_total", g)).slice(-1)[0] || [])[1],
      permits12: g === "us" ? reVar(S("fred", "permits_total", "us"), 12) : reVarSoma12(S("census_bps", "permits_total", g)),
      inad90: ultimo(S("nmdb_perf", "inad_90", g) || S("cfpb_inadimplencia", "inad_90", g)).valor, zori: ultimo(S("zillow", "zori", g)).valor, zori12: reVar(S("zillow", "zori", g), 12) };
  }
  // colunas na ordem dos blocos: preços → vendas e oferta → construção → inadimplência → aluguel
  const COLS = [["hpi12", "HPI 12m", (v) => reSinal(v)], ["hpi5a", "HPI 5 anos", (v) => reSinal(v)], ["preco", "Preço mediano", (v) => reUsd(v)],
    ["preco12", "Preço 12m", (v) => reSinal(v)], ["vendas12", "Vendas 12m", (v) => reSinal(v)], ["meses", "Months of supply", (v) => num(v, 1)],
    ["estoque12", "Estoque 12m", (v) => reSinal(v)], ["permits", "Licenças 12m", (v) => qtd(v)], ["permits12", "Licenças var. 12m", (v) => reSinal(v)],
    ["inad90", "Atraso 90+", (v) => pctPronto(v, 1)], ["zori", "Aluguel (ZORI)", (v) => reUsd(v)], ["zori12", "Aluguel 12m", (v) => reSinal(v)]];
  const GRUPOS = [["Preços", 4], ["Vendas e oferta", 3], ["Construção", 2], ["Crédito", 1], ["Aluguel", 2]];

  function tabelaRanking() {
    const linhas = D.msas.map((m) => linhaMsa(m.cbsa, m.nome)).sort((a, b) => {
      const va = a[RE_ORDEM.col], vb = b[RE_ORDEM.col];
      if (RE_ORDEM.col === "nome") return RE_ORDEM.desc ? vb.localeCompare(va) : va.localeCompare(vb);
      return (va == null) - (vb == null) || (RE_ORDEM.desc ? vb - va : va - vb);
    });
    const us = linhaMsa("us", "Estados Unidos");
    return `<div class="painel largo" data-info="re_comparar"><h2>As 50 maiores regiões metropolitanas</h2><div class="rolagem"><table class="tabela tabela-re">
      <tr><th></th>${GRUPOS.map(([g, n]) => `<th colspan="${n}" style="text-align:center;border-bottom:2px solid var(--verde-marca)">${g}</th>`).join("")}</tr>
      <tr><th style="text-align:left;cursor:pointer" data-col="nome">MSA${RE_ORDEM.col === "nome" ? (RE_ORDEM.desc ? " ▼" : " ▲") : ""}</th>${COLS.map(([k, n]) =>
        `<th style="cursor:pointer" data-col="${k}">${n}${RE_ORDEM.col === k ? (RE_ORDEM.desc ? " ▼" : " ▲") : ""}</th>`).join("")}</tr>
      <tr class="sub"><td style="text-align:left"><b>Estados Unidos</b></td>${COLS.map(([k, , f]) => `<td>${f(us[k])}</td>`).join("")}</tr>
      ${linhas.map((l) => `<tr data-geo="${l.cbsa}" style="cursor:pointer"><td style="text-align:left">${esc(l.nome)}</td>${COLS.map(([k, , f]) => `<td>${f(l[k])}</td>`).join("")}</tr>`).join("")}
    </table></div><div class="nota">Clique no título da coluna para ordenar e na linha para abrir a MSA. HPI: FHFA, trimestral (nas metrópoles divididas,
      a divisão principal). Preço, vendas e months of supply: Redfin. Estoque: Realtor.com. Licenças: Census, soma dos últimos 12 meses (EUA: só a variação
      da série anualizada). Atraso 90+: FHFA NMDB, trimestral (nas metrópoles divididas, a divisão principal). Aluguel: Zillow ZORI.</div></div>`;
  }

  let blocos, topo = "";
  if (RE_ABA_REG === "ranking") {
    blocos = [{ titulo: "Ranking das MSAs", html: tabelaRanking() }];
  } else {
    const g = RE_GEO, m = D.msas.find((x) => x.cbsa === g);
    const s = (fonte, chave) => S(fonte, chave, g), u = (fonte, chave) => S(fonte, chave, "us");
    const hpi = hpiG(g), hpiUs = hpiG("us"), preco = s("redfin", "preco_mediano"), vendas = s("redfin", "vendas"), meses = s("redfin", "meses_oferta");
    const estoque = s("realtor", "estoque"), red = s("realtor", "reducao_preco"), bps = s("census_bps", "permits_total");
    const inad90 = s("cfpb_inadimplencia", "inad_90"), inad30 = s("cfpb_inadimplencia", "inad_30_89"), zori = s("zillow", "zori");
    const csM = s("fred", "cs"), pend = s("redfin", "pendentes"), nm = (k, geo = g) => S("nmdb_perf", k, geo);
    const vsUs = (v, vu, suf = "%", casas = 1) => `EUA: ${reSinal(vu, casas, suf)}`;
    const EUA = (nome, serie) => reL(`EUA — ${nome}`, serie, COR.cinza, { tracejado: true });
    const p12 = reSoma12(bps), p1 = reSoma12(s("census_bps", "permits_1")), p5 = reSoma12(s("census_bps", "permits_5"));
    const somaUlt = (p) => (p.length ? p[p.length - 1][1] : null);
    topo = `<div class="painel" style="margin-bottom:12px"><div class="filtros-fundos">
        <label class="sub" for="re-geo">Região metropolitana</label>
        <select class="filtro" id="re-geo">${[...D.msas].sort((x, y) => x.nome.localeCompare(y.nome)).map((x) =>
          `<option value="${x.cbsa}" ${x.cbsa === g ? "selected" : ""}>${esc(x.nome)}</option>`).join("")}</select></div></div>
      ${m.fhfa ? `<div class="aviso">Nesta metrópole o FHFA e o Redfin publicam só a <b>divisão principal</b> (${esc(m.fhfa)}), e não a MSA inteira:
        valem para HPI, preço mediano, vendas, vendas pendentes, months of supply, dias no mercado e a inadimplência do NMDB. Os demais indicadores são da MSA.</div>` : ""}`;
    const B = {
      precos: [{ titulo: "Preços", cartoes: [
        cartao("HPI em 12 meses", reSinal(reVar(hpi, 12)), `${vsUs(null, reVar(hpiUs, 12))} · ${reRefTri(hpi)} · FHFA`),
        cartao("HPI acumulado 5 anos", reSinal(reVar(hpi, 60)), vsUs(null, reVar(hpiUs, 60))),
        cartao("HPI acumulado 10 anos", reSinal(reVar(hpi, 120)), vsUs(null, reVar(hpiUs, 120))),
        ...(csM ? [cartao("Case-Shiller em 12 meses", reSinal(reVar(csM, 12)), `Nacional: ${reSinal(reVar(u("fred", "cs"), 12))} · ${reRef(csM)} · S&P CoreLogic`)] : []),
        cartao("Preço mediano de venda", reUsd(ultimo(preco).valor), `12m: ${reSinal(reVar(preco, 12))} · EUA: ${reUsd(ultimo(u("redfin", "preco_mediano")).valor)} · ${reRef(preco)} · Redfin`)], graficos: [
        { t: "Valorização em 12 meses (FHFA, trimestral)", info: "re_hpi", op: reT(20, { eixoEsq: "pctPronto", series: [
          reL("MSA", reSerieVar(hpi), COR.ambar), EUA("HPI 12m", reSerieVar(hpiUs))] }) },
        ...(csM ? [{ t: "Case-Shiller em 12 meses (mensal)", info: "re_case_shiller", op: reT(20, { eixoEsq: "pctPronto", series: [
          reL("MSA", reSerieVar(csM), COR.ambar), EUA("Case-Shiller Nacional", reSerieVar(u("fred", "cs")))] }) }] : []),
        { t: "Preço mediano de venda (Redfin)", info: "re_preco", op: reT(14, { eixoEsq: "reais", series: [
          reL("MSA", preco, COR.ambar), EUA("preço mediano", u("redfin", "preco_mediano"))] }) }] }],
      oferta: [{ titulo: "Vendas e oferta", cartoes: [
        cartao("Casas vendidas no mês", qtd(ultimo(vendas).valor), `12m: ${reSinal(reVar(vendas, 12))} · ${vsUs(null, reVar(u("redfin", "vendas"), 12))} · Redfin`),
        cartao("Vendas pendentes", qtd(ultimo(pend).valor), `12m: ${reSinal(reVar(pend, 12))} · ${vsUs(null, reVar(u("redfin", "pendentes"), 12))} · Redfin`),
        cartao("Months of supply", num(ultimo(meses).valor, 1), `EUA: ${num(ultimo(u("redfin", "meses_oferta")).valor, 1)} · ${reRef(meses)} · Redfin`),
        cartao("Estoque ativo", qtd(ultimo(estoque).valor), `12m: ${reSinal(reVar(estoque, 12))} · × média: ${reSinal(ultimo(estoque).valor != null ? (ultimo(estoque).valor / reMedia(estoque) - 1) * 100 : null)} · Realtor.com`),
        cartao("Anúncios com redução de preço", pctPronto(ultimo(red).valor, 1), `EUA: ${pctPronto(ultimo(u("realtor", "reducao_preco")).valor, 1)} · Realtor.com`),
        cartao("Dias no mercado (mediana)", num(ultimo(s("redfin", "dias_mercado")).valor, 0), `EUA: ${num(ultimo(u("redfin", "dias_mercado")).valor, 0)} · Redfin`)], graficos: [
        { t: "Casas vendidas (Redfin)", info: "re_vendas", op: reT(10, { eixoEsq: "qtd", eixoDir: "pctPronto", series: [
          reB("Vendidas no mês", vendas, COR.ambar), reL("Variação em 12 meses (eixo direito)", reSerieVar(vendas), COR.azul, { eixo: "dir" })] }) },
        { t: "Vendas pendentes × concluídas (Redfin)", info: "re_pendentes", op: reT(10, { eixoEsq: "qtd", series: [
          reL("Pendentes", pend, COR.ambar), reL("Concluídas", vendas, COR.azul)] }) },
        { t: "Months of supply (Redfin)", info: "re_oferta", op: reT(10, { eixoEsq: "numero", series: [reL("MSA", meses, COR.ambar), EUA("months of supply", u("redfin", "meses_oferta"))] }) },
        { t: "Estoque ativo (Realtor.com)", info: "re_estoque", op: reT(10, { eixoEsq: "qtd", series: [reL("Anúncios ativos", estoque, COR.ambar), reFixa(estoque, reMedia(estoque), "Média da série")] }) },
        { t: "Anúncios com redução de preço (Realtor.com)", info: "re_dinamica", op: reT(10, { eixoEsq: "pctPronto", series: [reL("MSA", red, COR.ambar), EUA("redução de preço", u("realtor", "reducao_preco"))] }) }] }],
      construcao: [{ titulo: "Construção", aviso: "Licenças por MSA: arquivos mensais do Census por CBSA, publicados desde jan/2024 (unidades no mês, sem ajuste sazonal).", cartoes: [
        cartao("Licenças em 12 meses", qtd(somaUlt(p12)), `unidades · var.: ${reSinal(reVarSoma12(bps))} · até ${reRef(bps)} · Census`),
        cartao("Unifamiliar em 12 meses", qtd(somaUlt(p1)), `${somaUlt(p12) ? num(somaUlt(p1) / somaUlt(p12) * 100, 0) : "—"}% do total`),
        cartao("Multifamily (5+) em 12 meses", qtd(somaUlt(p5)), `${somaUlt(p12) ? num(somaUlt(p5) / somaUlt(p12) * 100, 0) : "—"}% do total`)], graficos: [
        { t: "Licenças de construção — unidades autorizadas no mês", info: "re_permits", largo: true, op: reT(3, { eixoEsq: "qtd", series: [
          reB("1 unidade (unifamiliar)", s("census_bps", "permits_1"), COR.ambar, { pilha: "p" }), reB("2 a 4 unidades", s("census_bps", "permits_2a4"), COR.cinza, { pilha: "p" }),
          reB("5+ unidades (multifamily)", s("census_bps", "permits_5"), COR.azul, { pilha: "p" })] }) }] }],
      credito: [{ titulo: "Crédito — inadimplência", cartoes: [
        cartao("Atraso 90+ (NMDB)", pctPronto(ultimo(nm("inad_90")).valor, 1), `EUA: ${pctPronto(ultimo(nm("inad_90", "us")).valor, 1)} · ${reRefTri(nm("inad_90"))} · FHFA NMDB`),
        cartao("Atraso 30–89 (NMDB)", pctPronto(ultimo(nm("inad_30_89")).valor, 1), `EUA: ${pctPronto(ultimo(nm("inad_30_89", "us")).valor, 1)}`),
        cartao("Em execução (foreclosure)", pctPronto(ultimo(nm("execucao")).valor, 1), `EUA: ${pctPronto(ultimo(nm("execucao", "us")).valor, 1)} · FHFA NMDB`),
        cartao("Inadimplência 90+ (CFPB)", pctPronto(ultimo(inad90).valor, 1), `EUA: ${pctPronto(ultimo(u("cfpb_inadimplencia", "inad_90")).valor, 1)} · ${reRef(inad90)} · CFPB`),
        cartao("Atraso de 30 a 89 dias", pctPronto(ultimo(inad30).valor, 1), `EUA: ${pctPronto(ultimo(u("cfpb_inadimplencia", "inad_30_89")).valor, 1)}`),
        cartao("90+ × média histórica", reBps(ultimo(inad90).valor != null ? ultimo(inad90).valor - reMedia(inad90) : null), `média desde 2008: ${pctPronto(reMedia(inad90), 1)}`)], graficos: [
        { t: "Atraso de 90 dias ou mais (FHFA NMDB, trimestral)", info: "re_nmdb_perf", op: reT(24, { eixoEsq: "pctPronto", series: [
          reL("MSA", nm("inad_90"), COR.vermelho), EUA("90+", nm("inad_90", "us"))] }) },
        { t: "Em execução — foreclosure (FHFA NMDB, trimestral)", info: "re_nmdb_perf", op: reT(24, { eixoEsq: "pctPronto", series: [
          reL("MSA", nm("execucao"), COR.azul), EUA("execução", nm("execucao", "us"))] }) },
        { t: "Hipotecas em atraso de 90 dias ou mais (CFPB, mensal)", info: "re_inadimplencia", op: reT(20, { eixoEsq: "pctPronto", series: [
          reL("MSA", inad90, COR.vermelho), EUA("90+", u("cfpb_inadimplencia", "inad_90"))] }) },
        { t: "Hipotecas em atraso de 30 a 89 dias (CFPB)", info: "re_inadimplencia", op: reT(20, { eixoEsq: "pctPronto", series: [
          reL("MSA", inad30, COR.ambar), EUA("30–89", u("cfpb_inadimplencia", "inad_30_89"))] }) }] }],
      aluguel: [{ titulo: "Aluguel", cartoes: [
        cartao("Aluguel (Zillow ZORI)", reUsd(ultimo(zori).valor), `por mês · EUA: ${reUsd(ultimo(u("zillow", "zori")).valor)} · ${reRef(zori)}`),
        cartao("Aluguel em 12 meses", reSinal(reVar(zori, 12)), vsUs(null, reVar(u("zillow", "zori"), 12))),
        cartao("Acumulado 5 anos", reSinal(reVar(zori, 60)), vsUs(null, reVar(u("zillow", "zori"), 60))),
        cartao("Aluguel − preço (12 meses)", reSinal(reVar(zori, 12) != null && reVar(hpi, 12) != null ? reVar(zori, 12) - reVar(hpi, 12) : null, 1, " p.p."), "ZORI 12m menos FHFA HPI 12m")], graficos: [
        { t: "Rent growth em 12 meses (ZORI)", info: "re_zori", op: reT(10, { eixoEsq: "pctPronto", series: [reL("MSA", reSerieVar(zori), COR.ambar), EUA("aluguel 12m", reSerieVar(u("zillow", "zori")))] }) },
        { t: "Aluguel × preço na MSA (12 meses)", info: "re_zori", op: reT(10, { eixoEsq: "pctPronto", series: [
          reL("Aluguel (ZORI)", reSerieVar(zori), COR.ambar), reL("Preço (FHFA HPI)", reSerieVar(hpi), COR.azul)] }) }] }],
    };
    if (!B[RE_ABA_REG]) RE_ABA_REG = "precos";
    blocos = B[RE_ABA_REG];
  }
  const nomeMsa = RE_ABA_REG !== "ranking" ? ` — ${esc((D.msas.find((x) => x.cbsa === RE_GEO) || {}).nome || "")}` : "";
  reDesenhar({ titulo: `Real Estate · EUA · Regiões${nomeMsa}`, idAbas: "re-abas", abas: ABAS_RE_REG, aba: RE_ABA_REG, topo, blocos,
    sub: "As 50 maiores regiões metropolitanas (MSA) dos EUA, comparadas com o país · só indicadores publicados por MSA (FHFA, S&P CoreLogic Case-Shiller nas 20 do índice, Redfin, Realtor.com, Census, CFPB e Zillow) · juros, acessibilidade, originações e estoque de hipotecas estão em <a href=\"#/produtos/realestate/eua\">País (EUA)</a>",
    rodape: reRodape(D, ["FHFA H", "FHFA NMDB —", "NMDB performance", "Redfin", "Realtor", "Census —", "CFPB — M", "Zillow"]) });
  document.getElementById("re-abas").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    RE_ABA_REG = b.dataset.k; redesenhar();
  });
  const sel = document.getElementById("re-geo");
  if (sel) sel.addEventListener("change", (ev) => { RE_GEO = ev.target.value; redesenhar(); });
  app.querySelectorAll(".tabela-re").forEach((tab) => tab.addEventListener("click", (ev) => {
    const th = ev.target.closest("th[data-col]");
    if (th) { RE_ORDEM = { col: th.dataset.col, desc: RE_ORDEM.col === th.dataset.col ? !RE_ORDEM.desc : th.dataset.col !== "nome" }; return redesenhar(); }
    const tr = ev.target.closest("tr[data-geo]");
    if (tr) { RE_GEO = tr.dataset.geo; RE_ABA_REG = "precos"; window.scrollTo(0, 0); redesenhar(); }
  }));
}

// ---------- Fontes: quem produz cada dado ----------
const FONTES_RE = [
  { fonte: "FHFA House Price Index (HPI)", entidade: "Federal Housing Finance Agency (FHFA)", tipo: "Agência federal independente",
    quem: "Regula e supervisiona Fannie Mae, Freddie Mac e os Federal Home Loan Banks; o índice usa as hipotecas compradas ou garantidas por Fannie Mae e Freddie Mac (vendas repetidas do mesmo imóvel).",
    usa: "Índice de preços: EUA mensal; MSAs trimestral (purchase-only)", geo: "EUA, estados, MSAs", freq: "Mensal (EUA) e trimestral", onde: "País e Regiões", link: "https://www.fhfa.gov/data/hpi" },
  { fonte: "FHFA National Mortgage Database (NMDB)", entidade: "FHFA, em parceria com o Consumer Financial Protection Bureau (CFPB)", tipo: "Agências federais",
    quem: "Amostra de 5% das hipotecas do país, a partir de registros de crédito de um birô; a FHFA publica as estatísticas já expandidas para o total.",
    usa: "Saldo e número de hipotecas, juro médio, LTV a mercado, distribuição por faixa de juro", geo: "EUA (usado só o nacional)", freq: "Trimestral", onde: "País › Crédito", link: "https://www.fhfa.gov/data/national-mortgage-database-aggregate-statistics" },
  { fonte: "S&P CoreLogic Case-Shiller Home Price Indices", entidade: "S&P Dow Jones Indices, com dados da Cotality (antiga CoreLogic)", tipo: "Empresa privada (índice de mercado)",
    quem: "Vendas repetidas do mesmo imóvel, a partir dos registros públicos de transações dos condados; distribuído gratuitamente pelo FRED.",
    usa: "Índice nacional, composto de 20 cidades e as 20 metrópoles do composto (dessaz.)", geo: "EUA e 20 metrópoles", freq: "Mensal (defasagem de ~2 meses)", onde: "País e Regiões › Preços", link: "https://www.spglobal.com/spdji/en/index-family/indicators/sp-corelogic-case-shiller/" },
  { fonte: "Freddie Mac — Primary Mortgage Market Survey (PMMS)", entidade: "Federal Home Loan Mortgage Corporation (Freddie Mac)", tipo: "Empresa patrocinada pelo governo (GSE), sob tutela da FHFA desde 2008",
    quem: "Pesquisa semanal com credores sobre a taxa de hipoteca fixa oferecida a tomadores de bom crédito. Coletada aqui pelo FRED.",
    usa: "Hipoteca de 30 e 15 anos", geo: "EUA", freq: "Semanal", onde: "País › Crédito", link: "https://www.freddiemac.com/pmms" },
  { fonte: "US Census Bureau — Building Permits Survey", entidade: "U.S. Census Bureau (Departamento de Comércio)", tipo: "Órgão federal de estatística",
    quem: "Pesquisa com as prefeituras e órgãos que emitem licenças de construção residencial.",
    usa: "Licenças: unidades autorizadas (total, 1 unidade, 2–4 e 5+; EUA pelo FRED, MSAs pelos arquivos por CBSA). Pela New Residential Construction, também as construções iniciadas (housing starts, só EUA)", geo: "EUA, estados, MSAs, condados", freq: "Mensal", onde: "País e Regiões › Construção", link: "https://www.census.gov/construction/bps/" },
  { fonte: "US Census Bureau — Current Population Survey (CPS)", entidade: "U.S. Census Bureau, com o Bureau of Labor Statistics (BLS)", tipo: "Órgãos federais de estatística",
    quem: "Suplemento anual da pesquisa domiciliar (CPS ASEC). Coletada aqui pelo FRED (série MEHOINUSA646N). O Census ACS, que daria a renda por MSA, não está ligado.",
    usa: "Renda mediana dos domicílios (base da acessibilidade)", geo: "EUA", freq: "Anual", onde: "País › Crédito", link: "https://fred.stlouisfed.org/series/MEHOINUSA646N" },
  { fonte: "US Census Bureau — Housing Vacancy Survey (HVS)", entidade: "U.S. Census Bureau (Departamento de Comércio)", tipo: "Órgão federal de estatística",
    quem: "Suplemento da pesquisa domiciliar CPS sobre ocupação dos imóveis. Coletada aqui pelo FRED.",
    usa: "Vacância de aluguel e taxa de propriedade", geo: "EUA", freq: "Trimestral", onde: "País › Aluguel", link: "https://www.census.gov/housing/hvs/" },
  { fonte: "US Treasury — taxa do Treasury de 10 anos", entidade: "Departamento do Tesouro dos EUA, publicada pelo Federal Reserve (H.15)", tipo: "Governo federal",
    quem: "Rendimento de mercado dos títulos do Tesouro de 10 anos. Coletada aqui pelo FRED (DGS10), para o spread da hipoteca.",
    usa: "Spread da hipoteca de 30 anos sobre o Treasury de 10 anos", geo: "EUA", freq: "Diária (média da semana)", onde: "País › Crédito", link: "https://fred.stlouisfed.org/series/DGS10" },
  { fonte: "FRED — Federal Reserve Economic Data", entidade: "Federal Reserve Bank of St. Louis", tipo: "Banco do sistema do Federal Reserve",
    quem: "Não produz os dados: distribui pela API as séries oficiais de outros órgãos (aqui, Freddie Mac PMMS, Case-Shiller, licenças e construções iniciadas, vacância e renda do Census e o Treasury de 10 anos).",
    usa: "Canal de coleta da hipoteca, das licenças nacionais e da renda", geo: "—", freq: "—", onde: "País", link: "https://fred.stlouisfed.org/" },
  { fonte: "CFPB — Consumer Credit Trends", entidade: "Consumer Financial Protection Bureau (CFPB)", tipo: "Agência federal",
    quem: "Amostra nacional anonimizada de registros de crédito de um birô (Consumer Credit Panel).",
    usa: "Originações de hipotecas: quantidade e volume em US$, dessazonalizados", geo: "EUA", freq: "Mensal (últimos 6 meses ainda podem ser revistos)", onde: "País › Crédito", link: "https://www.consumerfinance.gov/data-research/consumer-credit-trends/mortgages/" },
  { fonte: "CFPB — Mortgage Performance Trends", entidade: "Consumer Financial Protection Bureau (CFPB)", tipo: "Agência federal",
    quem: "Calculado a partir do National Mortgage Database (FHFA e CFPB). A própria FHFA publica a performance trimestral do NMDB (mais recente, com execução e carência), usada como série principal de inadimplência.",
    usa: "Hipotecas em atraso de 30–89 dias e de 90+ dias", geo: "EUA, estados, MSAs, condados", freq: "Mensal, com defasagem de vários meses", onde: "País › Crédito e Regiões", link: "https://www.consumerfinance.gov/data-research/mortgage-performance-trends/" },
  { fonte: "Redfin Data Center", entidade: "Redfin (corretora imobiliária; desde 2025 parte da Rocket Companies)", tipo: "Empresa privada",
    quem: "Registros de vendas e anúncios dos MLS (bancos de dados de anúncios das corretoras) e registros públicos de transações.",
    usa: "Preço mediano de venda, casas vendidas, months of supply, novos anúncios, dias no mercado, venda ÷ preço pedido", geo: "EUA, estados, MSAs (divisões nas metrópoles divididas), condados, cidades, CEPs", freq: "Mensal e semanal", onde: "País e Regiões", link: "https://www.redfin.com/news/data-center/" },
  { fonte: "Realtor.com Research", entidade: "Move, Inc. (operadora do Realtor.com, controlada pela News Corp)", tipo: "Empresa privada",
    quem: "Anúncios de imóveis publicados no Realtor.com, vindos dos MLS.",
    usa: "Estoque ativo, novos anúncios, participação com redução de preço, preço pedido", geo: "EUA, estados, MSAs, condados, CEPs", freq: "Mensal", onde: "País e Regiões", link: "https://www.realtor.com/research/data/" },
  { fonte: "Zillow Research", entidade: "Zillow Group", tipo: "Empresa privada",
    quem: "Aluguéis pedidos nos anúncios do Zillow, ajustados para comparar sempre o mesmo tipo de imóvel (ZORI).",
    usa: "Aluguel observado (ZORI) e rent growth", geo: "EUA, estados, MSAs, cidades, CEPs", freq: "Mensal", onde: "País e Regiões › Aluguel", link: "https://www.zillow.com/research/data/" },
];

async function paginaRealEstateFontes() {
  const D = await dadosGz("dados/realestate/eua.json.gz").catch(() => null);
  const grupos = [["Governo e agências federais", (f) => !/privada/.test(f.tipo)], ["Empresas privadas (dados de anúncios e MLS)", (f) => /privada/.test(f.tipo)]];
  app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos">Produtos</a> › Real Estate › EUA</div><h1>Real Estate · EUA · Fontes</h1>
      <div class="sub">De onde vem cada dado de <a href="#/produtos/realestate/eua">País (EUA)</a> e <a href="#/produtos/realestate/eua/regioes">Regiões (MSAs)</a>
      e quem está por trás de cada compilação · todas as fontes são públicas e gratuitas</div></div></div>
    ${grupos.map(([titulo, filtro]) => `<div class="re-bloco"><h3>${titulo}</h3></div>
      <div class="painel largo" style="margin-bottom:14px"><div class="rolagem"><table class="tabela">
        <tr><th style="text-align:left">Fonte</th><th style="text-align:left">Entidade / órgão</th><th style="text-align:left">Como os dados são compilados</th>
          <th style="text-align:left">O que o painel usa</th><th style="text-align:left">Geografia</th><th style="text-align:left">Frequência</th><th style="text-align:left">Onde aparece</th></tr>
        ${FONTES_RE.filter(filtro).map((f) => `<tr>
          <td style="text-align:left;white-space:normal"><a href="${f.link}" target="_blank" rel="noopener"><b>${esc(f.fonte)}</b></a></td>
          <td style="text-align:left;white-space:normal">${esc(f.entidade)}<div class="sub">${esc(f.tipo)}</div></td>
          <td style="text-align:left;white-space:normal;min-width:240px">${esc(f.quem)}</td>
          <td style="text-align:left;white-space:normal;min-width:200px">${esc(f.usa)}</td>
          <td style="text-align:left;white-space:normal">${esc(f.geo)}</td><td style="text-align:left;white-space:normal">${esc(f.freq)}</td>
          <td style="text-align:left;white-space:normal">${esc(f.onde)}</td></tr>`).join("")}
      </table></div></div>`).join("")}
    <div class="nota secao">MSA = região metropolitana (Metropolitan Statistical Area), identificada pelo código CBSA do Office of Management and Budget.
      Nas 13 metrópoles divididas em divisões metropolitanas (MSAD), o FHFA e o Redfin publicam só a divisão principal.
      ${D ? `Última coleta: ${dataBR(String(D.gerado_em || "").slice(0, 10))}.` : ""}</div>`;
}

/* ============ Produtos › Real Estate › Brasil — pipeline/real_estate_br.py ============ */
// Mesmo formato dos EUA: País (todas as fontes), Regiões (as 56 cidades do FipeZAP, sempre contra o Brasil) e Fontes.
// Ordem de leitura: Preços → Vendas e oferta (Transações nas cidades) → Construção e demografia → Aluguel.
const ABAS_RE_BR_PAIS = [["precos", "Preços"], ["oferta", "Vendas e oferta"], ["construcao", "Construção e demografia"], ["aluguel", "Aluguel"]];
const ABAS_RE_BR_REG = [["ranking", "Ranking das cidades"], ["precos", "Preços"], ["transacoes", "Transações (ITBI SP)"],
  ["construcao", "Construção e demografia"], ["aluguel", "Aluguel"]];
let RE_BR_ABA_PAIS = "precos", RE_BR_ABA_REG = "ranking", RE_BR_GEO = "3550308", RE_BR_ORDEM = { col: "venda12", desc: true };
const SP_IBGE = "3550308";
const reBrl = (v, casas = 1) => (v == null || !isFinite(v) ? "—" : Math.abs(v) < 1e4 ? `R$ ${num(v, 0)}` : reais(v, casas));
const reAno = (s) => (ultimo(s).data ? ultimo(s).data.slice(0, 4) : "—");
// variação real em 12 meses: (1 + nominal) ÷ (1 + IPCA 12m) − 1, mês a mês
const reReal = (nom, ipca) => (nom == null || ipca == null ? null : ((1 + nom / 100) / (1 + ipca / 100) - 1) * 100);
const reSerieReal = (nom, ipca) => (nom && ipca ? Pares(nom).map(([d, v]) => [d, reReal(v, reValorEm(ipca, d, 5))]).filter((p) => p[1] != null) : []);
const reDesdeCenso = (s) => (s && s.valores.length > 1 ? (ultimo(s).valor / s.valores[0] - 1) * 100 : null);  // a série começa em 2024 (estimativas comparáveis)
const reSoma12Ult = (s) => { const p = reSoma12(s); return p.length ? p[p.length - 1][1] : null; };
const M2_REFERENCIA = 70;  // imóvel representativo do indicador preço ÷ renda

async function reBrCarregar() {
  const D = await dadosGz("dados/realestate/br.json.gz");
  MOEDA = "R$";
  const F = D.fontes || {};
  const S = (fonte, chave, geo) => (((F[fonte] || {}).geo || {})[geo] || {})[chave] || null;
  const N = (fonte, chave) => ((F[fonte] || {}).nacional || {})[chave] || null;
  const U = (chave, uf) => ((((F.ibge || {}).uf || {})[uf]) || {})[chave] || null;
  return { D, F, S, N, U };
}

function reBrRodape(D) {
  return `<div class="nota secao">Coleta de ${dataBR(String(D.gerado_em || "").slice(0, 10))}. Cada cartão traz o período de referência do dado; preços do
    FipeZAP são <b>anunciados</b> (médias móveis de 3 meses), não preços de transação, e ficam separados do ITBI. Cálculos do painel (VSO, meses de estoque,
    valorização real, yield anual, preço ÷ renda) são indicados como cálculo.${(D.falhas || []).length ? ` Fontes com problema na última coleta (ficou a versão
    anterior, se havia): ${D.falhas.map(esc).join(" · ")}` : ""}</div>`;
}

// ---------- Brasil · País ----------
async function paginaReBrPais() {
  const { D, S, N, U } = await reBrCarregar();
  const fz = (k) => S("fipezap", k, "br"), ab = (k) => N("abrainc", k);
  const ipca = N("ibge", "ipca_12m");
  const venda = fz("venda_m2"), v12 = fz("venda_12m"), idxV = fz("venda_indice"), alug = fz("aluguel_m2"), a12 = fz("aluguel_12m"), idxA = fz("aluguel_indice");
  const real12 = reReal(ultimo(v12).valor, reValorEm(ipca, ultimo(v12).data || "", 5)), realA12 = reReal(ultimo(a12).valor, reValorEm(ipca, ultimo(a12).data || "", 5));
  const soma12 = (k) => reSoma12Ult(ab(k)), varSoma12 = (k) => reVarSoma12(ab(k));
  const sin = U("sinapi_m2", "br"), sin12 = U("sinapi_12m", "br"), pop = S("ibge", "populacao", "br"), renda = U("renda_pc", "br");
  const domP = ultimo(S("ibge", "dom_permanentes", "br")).valor, domV = ultimo(S("ibge", "dom_vagos", "br")).valor, domO = ultimo(S("ibge", "dom_ocasional", "br")).valor;
  const A = {
    precos: [{ titulo: "Preços (anunciados, FipeZAP)", cartoes: [
      cartao("Preço de venda residencial", `${reBrl(ultimo(venda).valor)}/m²`, `${reRef(venda)} · Índice FipeZAP (56 cidades)`),
      cartao("Venda no mês", reSinal(ultimo(fz("venda_mes")).valor, 2), reRef(fz("venda_mes"))),
      cartao("Venda em 12 meses", reSinal(ultimo(v12).valor), `IPCA 12m: ${pctPronto(reValorEm(ipca, ultimo(v12).data || "", 5), 1)}`),
      cartao("Venda real em 12 meses", reSinal(real12), "descontado o IPCA · cálculo"),
      cartao("Acumulado 5 anos", reSinal(reVar(idxV, 60)), "nominal"), cartao("Acumulado 10 anos", reSinal(reVar(idxV, 120)), "nominal"),
      cartao("Comercial: venda", `${reBrl(ultimo(fz("com_venda_m2")).valor)}/m²`, `12m: ${reSinal(ultimo(fz("com_venda_12m")).valor)} · salas e conjuntos`)], graficos: [
      { t: "Valorização em 12 meses: nominal, real e IPCA", info: "re_br_fipezap", op: reT(15, { eixoEsq: "pctPronto", series: [
        reL("Venda (nominal)", v12, COR.ambar), reL("Venda (real, descontado o IPCA)", reSerieReal(v12, ipca), COR.azul), reL("IPCA 12 meses", ipca, COR.cinza, { tracejado: true })] }) },
      { t: "Preço anunciado de venda (R$/m²)", info: "re_br_fipezap", op: reT(18, { eixoEsq: "reais", series: [
        reL("Residencial", venda, COR.ambar), reL("Comercial", fz("com_venda_m2"), COR.azul, { tracejado: true })] }) }] }],
    oferta: [{ titulo: "Vendas e oferta (lançamentos das incorporadoras, ABRAINC/FIPE)",
      aviso: "Dados das incorporadoras associadas à ABRAINC (amostra do mercado primário, nacional), não o mercado inteiro. MAP = médio e alto padrão; MCMV = Minha Casa Minha Vida.", cartoes: [
      cartao("Lançamentos em 12 meses", qtd(soma12("lancadas_total")), `unidades · var.: ${reSinal(varSoma12("lancadas_total"))} · até ${reRef(ab("lancadas_total"))}`),
      cartao("Vendas em 12 meses", qtd(soma12("vendidas_total")), `unidades · var.: ${reSinal(varSoma12("vendidas_total"))}`),
      cartao("Oferta final", qtd(ultimo(ab("oferta_total")).valor), `unidades à venda · 12m: ${reSinal(reVar(ab("oferta_total"), 12))}`),
      cartao("VSO do mês", pctPronto(ultimo(ab("vso_total")).valor, 1), `vendas ÷ (oferta inicial + lançamentos) · média 12m: ${pctPronto(reMedia(ab("vso_total"), 1), 1)} · cálculo`),
      cartao("Meses de estoque", num(ultimo(ab("meses_estoque_total")).valor, 1), "oferta ÷ média de vendas de 12 meses · cálculo"),
      cartao("Entregas em 12 meses", qtd(soma12("entregues_total")), `var.: ${reSinal(varSoma12("entregues_total"))}`),
      cartao("Distratos em 12 meses", qtd(soma12("distratos_total")), `${soma12("vendidas_total") ? num(soma12("distratos_total") / soma12("vendidas_total") * 100, 1) : "—"}% das vendas`),
      cartao("VGV vendido em 12 meses", reSoma12Ult(ab("vgv_real")) == null ? "—" : reais(reSoma12Ult(ab("vgv_real")) * 1e6), `R$ de ${reRef(ab("vgv_real"))} (corrigido pelo IPCA)`)], graficos: [
      { t: "Lançamentos × vendas (unidades, soma de 12 meses)", info: "re_br_abrainc", op: reT(12, { eixoEsq: "qtd", series: [
        reL("Lançamentos", reSoma12(ab("lancadas_total")), COR.ambar), reL("Vendas", reSoma12(ab("vendidas_total")), COR.azul)] }) },
      { t: "Vendas por segmento (unidades, soma de 12 meses)", info: "re_br_abrainc", op: reT(12, { eixoEsq: "qtd", series: [
        reL("MCMV", reSoma12(ab("vendidas_mcmv")), COR.ambar), reL("Médio e alto padrão", reSoma12(ab("vendidas_map")), COR.azul)] }) },
      { t: "Oferta final por segmento (unidades)", info: "re_br_abrainc", op: reT(12, { eixoEsq: "qtd", series: [
        reB("MCMV", ab("oferta_mcmv"), COR.ambar, { pilha: "o" }), reB("Médio e alto padrão", ab("oferta_map"), COR.azul, { pilha: "o" }),
        reB("Outros", ab("oferta_outros"), COR.cinza, { pilha: "o" })] }) },
      { t: "VSO e meses de estoque", info: "re_br_vso", op: reT(12, { eixoEsq: "pctPronto", eixoDir: "numero", series: [
        reL("VSO do mês (%)", ab("vso_total"), COR.ambar), reL("Meses de estoque (eixo direito)", ab("meses_estoque_total"), COR.azul, { eixo: "dir" })] }) },
      { t: "Entregas e distratos (unidades, soma de 12 meses)", info: "re_br_abrainc", largo: true, op: reT(12, { eixoEsq: "qtd", series: [
        reL("Entregas", reSoma12(ab("entregues_total")), COR.ambar), reL("Distratos", reSoma12(ab("distratos_total")), COR.vermelho)] }) }] }],
    construcao: [
      { titulo: "Custo de construção (SINAPI)", cartoes: [
        cartao("Custo médio do m²", `${reBrl(ultimo(sin).valor, 2)}/m²`, `${reRef(sin)} · IBGE/Caixa SINAPI`),
        cartao("Custo em 12 meses", reSinal(ultimo(sin12).valor), `IPCA 12m: ${pctPronto(reValorEm(ipca, ultimo(sin12).data || "", 5), 1)}`),
        cartao("Preço anunciado ÷ custo", ultimo(venda).valor && ultimo(sin).valor ? vezes(ultimo(venda).valor / ultimo(sin).valor) : "—", "FipeZAP R$/m² ÷ SINAPI R$/m² · cálculo")], graficos: [
        { t: "Custo de construção × preço dos imóveis × IPCA (12 meses)", info: "re_br_sinapi", op: reT(12, { eixoEsq: "pctPronto", series: [
          reL("SINAPI", sin12, COR.ambar), reL("FipeZAP venda", v12, COR.azul), reL("IPCA", ipca, COR.cinza, { tracejado: true })] }) },
        { t: "Custo médio do m² por UF (SINAPI)", info: "re_br_sinapi", op: reUfBarras(U, "sinapi_m2", "Custo do m² (R$)") }] },
      { titulo: "Demografia e domicílios (IBGE)", aviso: "Domicílios vagos do Censo são imóveis sem morador na data da pesquisa, não vacância de locação.", cartoes: [
        cartao("População", qtd(ultimo(pop).valor), `estimativa ${reAno(pop)} · desde 2024: ${reSinal(reDesdeCenso(pop))} · Censo 2010–22: ${reSinal(ultimo(S("ibge", "pop_cresc_2010_2022", "br")).valor, 2)} a.a.`),
        cartao("Renda domiciliar per capita", reBrl(ultimo(renda).valor), `por mês · ${reAno(renda)} · 1 ano: ${reSinal(reVar(renda, 12))} · PNAD (real)`),
        cartao("Domicílios vagos", domP ? `${num(domV / domP * 100, 1)}%` : "—", `${qtd(domV)} de ${qtd(domP)} permanentes · Censo 2022`),
        cartao("Uso ocasional", domP ? `${num(domO / domP * 100, 1)}%` : "—", `${qtd(domO)} domicílios · Censo 2022`)], graficos: [
        { t: "Renda domiciliar per capita por UF (PNAD Contínua)", info: "re_br_renda", op: reUfBarras(U, "renda_pc", "Renda per capita (R$/mês)") }] }],
    aluguel: [{ titulo: "Aluguel (anunciado, FipeZAP)", cartoes: [
      cartao("Aluguel residencial", `${reBrl(ultimo(alug).valor, 2)}/m²`, `por mês · ${reRef(alug)}`),
      cartao("Aluguel no mês", reSinal(ultimo(fz("aluguel_mes")).valor, 2), reRef(fz("aluguel_mes"))),
      cartao("Aluguel em 12 meses", reSinal(ultimo(a12).valor), `real: ${reSinal(realA12)} · cálculo`),
      cartao("Acumulado 5 anos", reSinal(reVar(idxA, 60)), "nominal"),
      cartao("Rental yield", pctPronto(ultimo(fz("yield")).valor, 2), "% ao ano · aluguel anual ÷ preço de venda"),
      cartao("Aluguel − venda (12 meses)", reSinal(ultimo(a12).valor != null && ultimo(v12).valor != null ? ultimo(a12).valor - ultimo(v12).valor : null, 1, " p.p."), "FipeZAP"),
      cartao("Yield comercial", pctPronto(ultimo(fz("com_yield")).valor, 2), "% ao ano · salas e conjuntos")], graficos: [
      { t: "Aluguel × venda × IPCA (12 meses)", info: "re_br_fipezap", op: reT(15, { eixoEsq: "pctPronto", series: [
        reL("Aluguel", a12, COR.ambar), reL("Venda", v12, COR.azul), reL("IPCA", ipca, COR.cinza, { tracejado: true })] }) },
      { t: "Rental yield (% ao ano)", info: "re_br_yield", op: reT(18, { eixoEsq: "pctPronto", series: [
        reL("Residencial", fz("yield"), COR.ambar), reL("Comercial", fz("com_yield"), COR.azul, { tracejado: true })] }) },
      { t: "Aluguel real em 12 meses (descontado o IPCA)", info: "re_br_fipezap", largo: true, op: reT(15, { eixoEsq: "pctPronto", series: [
        reL("Aluguel real", reSerieReal(a12, ipca), COR.ambar), reL("Venda real", reSerieReal(v12, ipca), COR.azul)] }) }] }],
  };
  if (!A[RE_BR_ABA_PAIS]) RE_BR_ABA_PAIS = "precos";
  reDesenhar({ trilha: "Brasil", titulo: "Real Estate · Brasil", idAbas: "re-abas", abas: ABAS_RE_BR_PAIS, aba: RE_BR_ABA_PAIS, blocos: A[RE_BR_ABA_PAIS],
    sub: "Mercado imobiliário físico do país · FipeZAP, ABRAINC/FIPE, IBGE e Prefeitura de São Paulo · para comparar as cidades, veja <a href=\"#/produtos/realestate/br/regioes\">Regiões (cidades)</a>",
    rodape: reBrRodape(D) });
  document.getElementById("re-abas").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    RE_BR_ABA_PAIS = b.dataset.k; limparGraficos(); paginaReBrPais().then(() => decorarPaineis());
  });
}

// barras por UF (último dado de cada uma), da maior para a menor
function reUfBarras(U, chave, nome) {
  const ufs = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"];
  const pts = ufs.map((uf) => [uf, ultimo(U(chave, uf)).valor]).filter((p) => p[1] != null).sort((a, b) => b[1] - a[1]);
  return { rotulos: pts.map((p) => p[0]), janela: 30, eixoEsq: "reais", series: [{ nome, valores: pts.map((p) => p[1]), tipo: "bar", cor: COR.ambar }] };
}

// ---------- Brasil · Regiões (cidades do FipeZAP) ----------
async function paginaReBrRegioes() {
  const { D, S, N, U } = await reBrCarregar();
  if (!D.cidades.some((c) => c.ibge === RE_BR_GEO)) RE_BR_GEO = SP_IBGE;
  const ipca = N("ibge", "ipca_12m");
  const redesenhar = () => { limparGraficos(); paginaReBrRegioes().then(() => decorarPaineis()); };
  const fz = (k, g) => S("fipezap", k, g);

  function linha(g, nome, uf) {
    const v12 = fz("venda_12m", g), venda = ultimo(fz("venda_m2", g)).valor, renda = ultimo(U("renda_pc", uf)).valor;
    const domP = ultimo(S("ibge", "dom_permanentes", g)).valor, domV = ultimo(S("ibge", "dom_vagos", g)).valor;
    return { ibge: g, nome, uf, venda, venda12: ultimo(v12).valor, real12: reReal(ultimo(v12).valor, reValorEm(ipca, ultimo(v12).data || "", 5)),
      venda5a: reVar(fz("venda_indice", g), 60), aluguel: ultimo(fz("aluguel_m2", g)).valor, aluguel12: ultimo(fz("aluguel_12m", g)).valor,
      yield: ultimo(fz("yield", g)).valor, pop: ultimo(S("ibge", "populacao", g)).valor, popCenso: reDesdeCenso(S("ibge", "populacao", g)),
      vagos: domP ? domV / domP * 100 : null, sinapi: ultimo(U("sinapi_m2", uf)).valor,
      precoRenda: venda && renda ? (venda * M2_REFERENCIA) / (renda * 12) : null };
  }
  const COLS = [["venda", "Venda R$/m²", (v) => reBrl(v)], ["venda12", "Venda 12m", (v) => reSinal(v)], ["real12", "Venda real 12m", (v) => reSinal(v)],
    ["venda5a", "Venda 5 anos", (v) => reSinal(v)], ["aluguel", "Aluguel R$/m²", (v) => (v == null ? "—" : `R$ ${num(v, 2)}`)], ["aluguel12", "Aluguel 12m", (v) => reSinal(v)],
    ["yield", "Yield a.a.", (v) => pctPronto(v, 2)], ["sinapi", "SINAPI da UF R$/m²", (v) => reBrl(v)], ["pop", "População", (v) => qtd(v)],
    ["popCenso", "População desde 2024", (v) => reSinal(v)], ["vagos", "Domicílios vagos", (v) => pctPronto(v, 1)], ["precoRenda", "Preço ÷ renda (anos)", (v) => num(v, 1)]];
  const GRUPOS = [["Preços", 4], ["Aluguel", 3], ["Construção", 1], ["Demografia", 3], ["Acessibilidade", 1]];

  function tabelaRanking() {
    const linhas = D.cidades.map((c) => linha(c.ibge, c.nome, c.uf)).sort((a, b) => {
      const va = a[RE_BR_ORDEM.col], vb = b[RE_BR_ORDEM.col];
      if (RE_BR_ORDEM.col === "nome") return RE_BR_ORDEM.desc ? vb.localeCompare(va) : va.localeCompare(vb);
      return (va == null) - (vb == null) || (RE_BR_ORDEM.desc ? vb - va : va - vb);
    });
    const br = linha("br", "Brasil", "br");
    return `<div class="painel largo" data-info="re_br_ranking"><h2>As 56 cidades do Índice FipeZAP</h2><div class="rolagem"><table class="tabela tabela-re">
      <tr><th></th>${GRUPOS.map(([g, n]) => `<th colspan="${n}" style="text-align:center;border-bottom:2px solid var(--verde-marca)">${g}</th>`).join("")}</tr>
      <tr><th style="text-align:left;cursor:pointer" data-col="nome">Cidade${RE_BR_ORDEM.col === "nome" ? (RE_BR_ORDEM.desc ? " ▼" : " ▲") : ""}</th>${COLS.map(([k, n]) =>
        `<th style="cursor:pointer" data-col="${k}">${n}${RE_BR_ORDEM.col === k ? (RE_BR_ORDEM.desc ? " ▼" : " ▲") : ""}</th>`).join("")}</tr>
      <tr class="sub"><td style="text-align:left"><b>Brasil (índice FipeZAP)</b></td>${COLS.map(([k, , f]) => `<td>${f(br[k])}</td>`).join("")}</tr>
      ${linhas.map((l) => `<tr data-geo="${l.ibge}" style="cursor:pointer"><td style="text-align:left">${esc(l.nome)} <span class="sub">${l.uf}</span></td>
        ${COLS.map(([k, , f]) => `<td>${f(l[k])}</td>`).join("")}</tr>`).join("")}
    </table></div><div class="nota">Clique no título da coluna para ordenar e na linha para abrir a cidade. Preços e aluguéis anunciados: FipeZAP
      (o Brasil é o índice composto das cidades). Venda real: descontado o IPCA de 12 meses. SINAPI e renda: <b>da UF</b>, não da cidade. População: estimativa do IBGE;
      crescimento entre as estimativas de 2024 e a mais recente; domicílios vagos: Censo 2022. Preço ÷ renda: imóvel de ${M2_REFERENCIA} m² ao preço anunciado ÷ renda domiciliar per capita anual da UF (cálculo, só indicativo).
      "—" = a fonte não publica o dado para a cidade.</div></div>`;
  }

  let blocos, topo = "";
  const c = D.cidades.find((x) => x.ibge === RE_BR_GEO), g = RE_BR_GEO, uf = c.uf;
  const s = (k) => fz(k, g), br = (k) => fz(k, "br");
  const BR = (nome, serie) => reL(`Brasil — ${nome}`, serie, COR.cinza, { tracejado: true });
  if (RE_BR_ABA_REG === "ranking") {
    blocos = [{ titulo: "Ranking das cidades", html: tabelaRanking() }];
  } else {
    topo = `<div class="painel" style="margin-bottom:12px"><div class="filtros-fundos">
        <label class="sub" for="re-geo">Cidade</label>
        <select class="filtro" id="re-geo">${[...D.cidades].sort((x, y) => x.nome.localeCompare(y.nome)).map((x) =>
          `<option value="${x.ibge}" ${x.ibge === g ? "selected" : ""}>${esc(x.nome)} (${x.uf})</option>`).join("")}</select></div></div>`;
    const v12 = s("venda_12m"), a12 = s("aluguel_12m"), temAluguel = !!(s("aluguel_m2") && s("aluguel_m2").datas.length);
    const itbi = (k) => S("itbi_sp", k, SP_IBGE), fzSP = (k) => fz(k, SP_IBGE);
    const pop = S("ibge", "populacao", g), domP = ultimo(S("ibge", "dom_permanentes", g)).valor;
    const domV = ultimo(S("ibge", "dom_vagos", g)).valor, domO = ultimo(S("ibge", "dom_ocasional", g)).valor;
    const B = {
      precos: [{ titulo: "Preços (anunciados, FipeZAP)", cartoes: [
        cartao("Preço de venda", `${reBrl(ultimo(s("venda_m2")).valor)}/m²`, `Brasil: ${reBrl(ultimo(br("venda_m2")).valor)}/m² · ${reRef(s("venda_m2"))}`),
        cartao("Venda em 12 meses", reSinal(ultimo(v12).valor), `Brasil: ${reSinal(ultimo(br("venda_12m")).valor)}`),
        cartao("Venda real em 12 meses", reSinal(reReal(ultimo(v12).valor, reValorEm(ipca, ultimo(v12).data || "", 5))), "descontado o IPCA · cálculo"),
        cartao("Acumulado 5 anos", reSinal(reVar(s("venda_indice"), 60)), `Brasil: ${reSinal(reVar(br("venda_indice"), 60))}`),
        cartao("Preço ÷ renda", (() => { const r = ultimo(U("renda_pc", uf)).valor, v = ultimo(s("venda_m2")).valor; return r && v ? `${num(v * M2_REFERENCIA / (r * 12), 1)} anos` : "—"; })(),
          `imóvel de ${M2_REFERENCIA} m² ÷ renda per capita anual de ${uf} · cálculo`)], graficos: [
        { t: "Valorização em 12 meses (FipeZAP)", info: "re_br_fipezap", op: reT(15, { eixoEsq: "pctPronto", series: [
          reL("Cidade", v12, COR.ambar), BR("venda 12m", br("venda_12m")), reL("IPCA", ipca, COR.azul, { tracejado: true })] }) },
        { t: "Preço anunciado de venda (R$/m²)", info: "re_br_fipezap", op: reT(18, { eixoEsq: "reais", series: [
          reL("Cidade", s("venda_m2"), COR.ambar), BR("venda R$/m²", br("venda_m2"))] }) }] }],
      transacoes: [{ titulo: "Transações efetivas — São Paulo (ITBI)",
        aviso: `${g === SP_IBGE ? "" : `A ${esc(c.nome)} não publica as guias de ITBI em dados abertos: esta aba mostra sempre a capital paulista. `}Compra e venda de imóveis
          residenciais pela data de pagamento da guia de ITBI; valores declarados pelo contribuinte. R$/m² sobre a área construída do cadastro do IPTU
          (não é a área privativa do anúncio).`, cartoes: [
        cartao("Transações no mês", qtd(ultimo(itbi("itbi_qtd")).valor), `${reRef(itbi("itbi_qtd"))} · ${qtd(ultimo(itbi("itbi_qtd_vertical")).valor)} apartamentos`),
        cartao("Transações em 12 meses", qtd(reSoma12Ult(itbi("itbi_qtd"))), `var.: ${reSinal(reVarSoma12(itbi("itbi_qtd")))}`),
        cartao("Valor transacionado em 12 meses", reais(reSoma12Ult(itbi("itbi_valor"))), `var.: ${reSinal(reVarSoma12(itbi("itbi_valor")))}`),
        cartao("Preço mediano", reBrl(ultimo(itbi("itbi_mediana")).valor), `12m: ${reSinal(reVar(itbi("itbi_mediana"), 12))}`),
        cartao("R$/m² realizado (mediana)", `${reBrl(ultimo(itbi("itbi_m2")).valor)}/m²`, `anunciado (FipeZAP SP): ${reBrl(ultimo(fzSP("venda_m2")).valor)}/m²`),
        cartao("Retomadas por inadimplência", qtd(reSoma12Ult(itbi("itbi_retomadas"))), `em 12 meses · alienação fiduciária · var.: ${reSinal(reVarSoma12(itbi("itbi_retomadas")))}`)], graficos: [
        { t: "Transações de compra e venda residencial (ITBI)", info: "re_br_itbi", op: reT(5, { eixoEsq: "qtd", series: [
          reB("Total no mês", itbi("itbi_qtd"), COR.ambar), reL("Apartamentos", itbi("itbi_qtd_vertical"), COR.azul)] }) },
        { t: "Preço realizado (ITBI) × anunciado (FipeZAP) — R$/m²", info: "re_br_itbi", op: reT(5, { eixoEsq: "reais", series: [
          reL("Realizado: mediana (área construída IPTU)", itbi("itbi_m2"), COR.ambar), reL("Anunciado: FipeZAP São Paulo", fzSP("venda_m2"), COR.azul)] }) },
        { t: "Retomadas de imóvel por alienação fiduciária (ITBI)", info: "re_br_itbi", largo: true, op: reT(5, { eixoEsq: "qtd", series: [
          reB("Retomadas no mês", itbi("itbi_retomadas"), COR.vermelho)] }) }] }],
      construcao: [{ titulo: `Construção e demografia — ${esc(c.nome)}`, aviso: `SINAPI e renda são de ${uf} (não há série por cidade). Domicílios vagos do Censo são
          imóveis sem morador na data da pesquisa, não vacância de locação.`, cartoes: [
        cartao("População", qtd(ultimo(pop).valor), `estimativa ${reAno(pop)} · desde 2024: ${reSinal(reDesdeCenso(pop))} · Brasil: ${reSinal(reDesdeCenso(S("ibge", "populacao", "br")))}`),
        cartao("Crescimento 2010–2022", reSinal(ultimo(S("ibge", "pop_cresc_2010_2022", g)).valor, 2, "% a.a."), `Brasil: ${reSinal(ultimo(S("ibge", "pop_cresc_2010_2022", "br")).valor, 2, "% a.a.")} · Censo`),
        cartao("Domicílios vagos", domP ? `${num(domV / domP * 100, 1)}%` : "—", `${qtd(domV)} de ${qtd(domP)} permanentes · Censo 2022`),
        cartao("Uso ocasional", domP ? `${num(domO / domP * 100, 1)}%` : "—", `${qtd(domO)} domicílios · Censo 2022`),
        cartao(`Custo do m² em ${uf}`, `${reBrl(ultimo(U("sinapi_m2", uf)).valor, 2)}/m²`, `12m: ${reSinal(ultimo(U("sinapi_12m", uf)).valor)} · SINAPI`),
        cartao(`Renda per capita em ${uf}`, reBrl(ultimo(U("renda_pc", uf)).valor), `por mês · ${reAno(U("renda_pc", uf))} · Brasil: ${reBrl(ultimo(U("renda_pc", "br")).valor)}`)], graficos: [
        { t: "População estimada desde 2024 (IBGE)", info: "re_br_demografia", op: reT(5, { eixoEsq: "qtd", series: [reB("População", pop, COR.ambar)] }) },
        { t: `Custo do m² (SINAPI): ${uf} × Brasil`, info: "re_br_sinapi", op: reT(12, { eixoEsq: "reais", series: [
          reL(uf, U("sinapi_m2", uf), COR.ambar), BR("SINAPI", U("sinapi_m2", "br"))] }) }] }],
      aluguel: [{ titulo: "Aluguel (anunciado, FipeZAP)", aviso: temAluguel ? "" : `O FipeZAP não publica aluguel para ${esc(c.nome)}.`,
        cartoes: temAluguel ? [
          cartao("Aluguel residencial", `R$ ${num(ultimo(s("aluguel_m2")).valor, 2)}/m²`, `por mês · Brasil: R$ ${num(ultimo(br("aluguel_m2")).valor, 2)}/m² · ${reRef(s("aluguel_m2"))}`),
          cartao("Aluguel em 12 meses", reSinal(ultimo(a12).valor), `Brasil: ${reSinal(ultimo(br("aluguel_12m")).valor)}`),
          cartao("Aluguel real em 12 meses", reSinal(reReal(ultimo(a12).valor, reValorEm(ipca, ultimo(a12).data || "", 5))), "descontado o IPCA · cálculo"),
          cartao("Rental yield", pctPronto(ultimo(s("yield")).valor, 2), `% ao ano · Brasil: ${pctPronto(ultimo(br("yield")).valor, 2)}`),
          cartao("Aluguel − venda (12 meses)", reSinal(ultimo(a12).valor != null && ultimo(v12).valor != null ? ultimo(a12).valor - ultimo(v12).valor : null, 1, " p.p."), "FipeZAP")] : [],
        graficos: temAluguel ? [
          { t: "Aluguel em 12 meses (FipeZAP)", info: "re_br_fipezap", op: reT(10, { eixoEsq: "pctPronto", series: [
            reL("Cidade", a12, COR.ambar), BR("aluguel 12m", br("aluguel_12m")), reL("Venda na cidade", v12, COR.azul, { tracejado: true })] }) },
          { t: "Rental yield (% ao ano)", info: "re_br_yield", op: reT(10, { eixoEsq: "pctPronto", series: [reL("Cidade", s("yield"), COR.ambar), BR("yield", br("yield"))] }) }] : [] }],
    };
    if (!B[RE_BR_ABA_REG]) RE_BR_ABA_REG = "precos";
    blocos = B[RE_BR_ABA_REG];
  }
  const nome = RE_BR_ABA_REG !== "ranking" ? ` — ${esc(c.nome)} (${c.uf})` : "";
  reDesenhar({ trilha: "Brasil", titulo: `Real Estate · Brasil · Regiões${nome}`, idAbas: "re-abas", abas: ABAS_RE_BR_REG, aba: RE_BR_ABA_REG, topo, blocos,
    sub: "As 56 cidades do Índice FipeZAP, comparadas com o Brasil · lançamentos e vendas das incorporadoras (ABRAINC) só existem para o país: veja <a href=\"#/produtos/realestate/br\">País (Brasil)</a>",
    rodape: reBrRodape(D) });
  document.getElementById("re-abas").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    RE_BR_ABA_REG = b.dataset.k; redesenhar();
  });
  const sel = document.getElementById("re-geo");
  if (sel) sel.addEventListener("change", (ev) => { RE_BR_GEO = ev.target.value; redesenhar(); });
  app.querySelectorAll(".tabela-re").forEach((tab) => tab.addEventListener("click", (ev) => {
    const th = ev.target.closest("th[data-col]");
    if (th) { RE_BR_ORDEM = { col: th.dataset.col, desc: RE_BR_ORDEM.col === th.dataset.col ? !RE_BR_ORDEM.desc : th.dataset.col !== "nome" }; return redesenhar(); }
    const tr = ev.target.closest("tr[data-geo]");
    if (tr) { RE_BR_GEO = tr.dataset.geo; RE_BR_ABA_REG = "precos"; window.scrollTo(0, 0); redesenhar(); }
  }));
}

// ---------- Brasil · Fontes ----------
const FONTES_RE_BR = [
  { fonte: "Índice FipeZAP", entidade: "FIPE (Fundação Instituto de Pesquisas Econômicas, ligada à FEA-USP), com dados do Grupo OLX (ZAP, Viva Real e OLX)", tipo: "Fundação de pesquisa, com dados de empresa privada",
    quem: "Preços pedidos nos anúncios de imóveis residenciais e comerciais dos portais do Grupo OLX, por m², com estratificação por número de dormitórios. Preços mensais são médias móveis de 3 meses.",
    usa: "Preço de venda e de aluguel (R$/m²), número-índice, variação no mês e em 12 meses, rental yield; residencial e comercial", geo: "Brasil (índice composto) e 56 cidades", freq: "Mensal",
    onde: "País e Regiões › Preços e Aluguel", acesso: "Planilha oficial (downloads.fipe.org.br/indices/fipezap/fipezap-serieshistoricas.xlsx)", link: "https://www.fipe.org.br/pt-br/indices/fipezap/" },
  { fonte: "Indicadores ABRAINC/FIPE", entidade: "ABRAINC (Associação Brasileira de Incorporadoras Imobiliárias), calculados pela FIPE", tipo: "Associação setorial, com cálculo da fundação de pesquisa",
    quem: "Informações enviadas pelas incorporadoras associadas (cerca de 20 empresas): é uma amostra do mercado primário, não o total do país.",
    usa: "Lançamentos, vendas, entregas, distratos e oferta (unidades), VGV de lançamentos e vendas; total, médio e alto padrão e MCMV", geo: "Brasil", freq: "Mensal (defasagem de alguns meses)",
    onde: "País › Vendas e oferta", acesso: "Planilha oficial (downloads.fipe.org.br/indices/abrainc/series-historicas-abraincfipe.xlsx)", link: "https://www.fipe.org.br/pt-br/indices/abrainc/" },
  { fonte: "IBGE — SINAPI", entidade: "IBGE, em convênio com a Caixa Econômica Federal", tipo: "Órgão federal de estatística",
    quem: "Pesquisa mensal de preços de materiais e salários da construção civil; custo médio do m² de projetos residenciais.",
    usa: "Custo médio do m² (R$) e variação em 12 meses", geo: "Brasil e UFs", freq: "Mensal", onde: "País e Regiões › Construção e demografia",
    acesso: "API SIDRA, tabela 2296", link: "https://sidra.ibge.gov.br/tabela/2296" },
  { fonte: "IBGE — IPCA", entidade: "IBGE", tipo: "Órgão federal de estatística", quem: "Índice oficial de inflação ao consumidor.",
    usa: "Desconto da inflação (valorização real) e comparação com preços e custos", geo: "Brasil", freq: "Mensal", onde: "País e Regiões",
    acesso: "API SIDRA, tabela 1737", link: "https://sidra.ibge.gov.br/tabela/1737" },
  { fonte: "IBGE — Estimativas de população e Censo 2022", entidade: "IBGE", tipo: "Órgão federal de estatística",
    quem: "Estimativas anuais da população residente por município e o Censo Demográfico 2022 (domicílios recenseados por espécie).",
    usa: "População e crescimento; domicílios permanentes, ocupados, vagos e de uso ocasional", geo: "Brasil e municípios", freq: "Anual (estimativas); Censo 2022",
    onde: "País e Regiões › Construção e demografia", acesso: "API SIDRA, tabelas 6579 e 4711", link: "https://sidra.ibge.gov.br/tabela/4711" },
  { fonte: "IBGE — PNAD Contínua (renda)", entidade: "IBGE", tipo: "Órgão federal de estatística",
    quem: "Pesquisa domiciliar amostral; rendimento médio mensal real domiciliar per capita.", usa: "Renda per capita; base do indicador preço ÷ renda",
    geo: "Brasil e UFs", freq: "Anual", onde: "País e Regiões", acesso: "API SIDRA, tabela 7395", link: "https://sidra.ibge.gov.br/tabela/7395" },
  { fonte: "Guias de ITBI pagas — São Paulo", entidade: "Prefeitura de São Paulo (Secretaria Municipal da Fazenda)", tipo: "Governo municipal",
    quem: "Cada guia do imposto de transmissão paga no mês, com valor declarado, natureza da transação e dados do cadastro do IPTU (área, uso e padrão).",
    usa: "Transações de compra e venda residencial (quantidade, valor, mediana, R$/m²) e retomadas por alienação fiduciária", geo: "Município de São Paulo", freq: "Mensal (arquivo anual atualizado ao longo do ano)",
    onde: "Regiões › Transações", acesso: "Planilhas anuais na página de acesso à informação da Fazenda", link: "https://prefeitura.sp.gov.br/web/fazenda/w/acesso_a_informacao/31501" },
];
const FONTES_RE_BR_FORA = [
  ["CBIC — Indicadores Imobiliários", "Câmara Brasileira da Indústria da Construção", "O hub de dados é um painel montado no navegador, sem arquivo ou API para download automático. Lançamentos, vendas, oferta, VGV e VSO por cidade ficam para quando houver arquivo aberto.", "https://cbic.org.br/hubdedados/indicadores-imobiliarios/"],
  ["Secovi-SP — Pesquisa do Mercado Imobiliário", "Sindicato da Habitação de São Paulo", "Divulgada em notícias e PDFs mensais, sem planilha estruturada; ler os números do texto seria frágil.", "https://secovi.com.br/pesquisa-mensal-do-mercado-imobiliario/"],
  ["ITBI de outras capitais e registros de imóveis", "Prefeituras e cartórios", "Não há base aberta e padronizada equivalente à de São Paulo; cada município publica (ou não) em formato próprio.", ""],
];

async function paginaReBrFontes() {
  const D = await dadosGz("dados/realestate/br.json.gz").catch(() => null);
  const grupos = [["Governo e órgãos públicos", (f) => /Governo|Órgão/.test(f.tipo)], ["Fundações, associações e empresas", (f) => !/Governo|Órgão/.test(f.tipo)]];
  app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos">Produtos</a> › Real Estate › Brasil</div><h1>Real Estate · Brasil · Fontes</h1>
      <div class="sub">De onde vem cada dado de <a href="#/produtos/realestate/br">País (Brasil)</a> e <a href="#/produtos/realestate/br/regioes">Regiões (cidades)</a>
      e quem está por trás de cada compilação · todas as fontes são públicas e gratuitas; endereços testados na implementação</div></div></div>
    ${grupos.map(([titulo, filtro]) => `<div class="re-bloco"><h3>${titulo}</h3></div>
      <div class="painel largo" style="margin-bottom:14px"><div class="rolagem"><table class="tabela">
        <tr><th style="text-align:left">Fonte</th><th style="text-align:left">Entidade / órgão</th><th style="text-align:left">Como os dados são compilados</th>
          <th style="text-align:left">O que o painel usa</th><th style="text-align:left">Geografia</th><th style="text-align:left">Frequência</th><th style="text-align:left">Acesso</th><th style="text-align:left">Onde aparece</th></tr>
        ${FONTES_RE_BR.filter(filtro).map((f) => `<tr>
          <td style="text-align:left;white-space:normal"><a href="${f.link}" target="_blank" rel="noopener"><b>${esc(f.fonte)}</b></a></td>
          <td style="text-align:left;white-space:normal">${esc(f.entidade)}<div class="sub">${esc(f.tipo)}</div></td>
          <td style="text-align:left;white-space:normal;min-width:240px">${esc(f.quem)}</td>
          <td style="text-align:left;white-space:normal;min-width:200px">${esc(f.usa)}</td>
          <td style="text-align:left;white-space:normal">${esc(f.geo)}</td><td style="text-align:left;white-space:normal">${esc(f.freq)}</td>
          <td style="text-align:left;white-space:normal">${esc(f.acesso)}</td><td style="text-align:left;white-space:normal">${esc(f.onde)}</td></tr>`).join("")}
      </table></div></div>`).join("")}
    <div class="re-bloco"><h3>Avaliadas e ainda não integradas</h3></div>
    <div class="painel largo" style="margin-bottom:14px"><div class="rolagem"><table class="tabela">
      <tr><th style="text-align:left">Fonte</th><th style="text-align:left">Entidade</th><th style="text-align:left">Por que ficou de fora</th></tr>
      ${FONTES_RE_BR_FORA.map(([f, e, m, l]) => `<tr><td style="text-align:left;white-space:normal">${l ? `<a href="${l}" target="_blank" rel="noopener"><b>${esc(f)}</b></a>` : `<b>${esc(f)}</b>`}</td>
        <td style="text-align:left;white-space:normal">${esc(e)}</td><td style="text-align:left;white-space:normal">${esc(m)}</td></tr>`).join("")}
    </table></div></div>
    <div class="nota secao">Municípios identificados pelo código do IBGE (correspondência com os nomes do FipeZAP em config/real_estate_br_cidades.csv).
      Dados de cidade, UF e país não são misturados: quando só existe o dado da UF ou do país, o painel diz isso.
      ${D ? `Última coleta: ${dataBR(String(D.gerado_em || "").slice(0, 10))}.` : ""}</div>`;
}

async function rotear() {
  MOEDA = "R$";
  AO_MUDAR_PERIODO = null;
  ARQUIVOS_PAGINA.clear();
  limparGraficos();
  fecharTelaCheia();
  fecharModal();
  abrirMenu(false);
  const partes = location.hash.replace(/^#\/?/, "").split("/");
  if (partes[0] === "status") { desenharNav(null, null); return executar(paginaStatus); }
  if (partes[0] === "modelos") { desenharNav("modelos", null); return executar(paginaModelos, partes[1] || "onshore"); }
  if (partes[0] === "addepar") { desenharNav("addepar", partes[1] || "carteiras"); return executar(paginaCarteiras, partes[1] || "carteiras"); }
  if (partes[0] === "produtos") {
    const [, secao = "", parametro] = partes;
    desenharNav("produtos", secao);
    if (secao === "fundo") return executar(paginaFundo, parametro);
    if (secao === "monitoramento") return executar(paginaMonitoramento);
    if (secao === "indices") return executar(paginaIndices);
    if (secao === "estruturados") return executar(paginaEstruturados, NOME_TIPO_EST[parametro] ? parametro : "");
    if (secao === "estruturado") return executar(paginaEstruturado, parametro);
    if (secao === "realestate") {  // #/produtos/realestate/{br|eua}[/regioes|/fontes]; os endereços antigos (sem br/eua) são dos EUA
      const sub = partes[3];
      if (parametro === "br") return executar({ regioes: paginaReBrRegioes, fontes: paginaReBrFontes }[sub] || paginaReBrPais);
      return executar({ regioes: paginaRealEstateRegioes, fontes: paginaRealEstateFontes }[parametro === "eua" ? sub : parametro] || paginaRealEstatePais);
    }
    return executar(paginaProdutos, CLASSES_PRODUTOS.some(([k]) => k === secao) ? secao : "");
  }
  if (!["on", "off", "cons"].includes(partes[0])) {
    partes[0] = ROTAS_ANTIGAS[partes[0]] || partes[0];
    location.replace(`#/on/${partes.join("/")}`.replace(/\/+$/, ""));
    return;
  }
  const [lado, secao = "", parametro] = partes;
  desenharNav(lado, secao === "empresa" || secao === "banco" ? "empresas" : secao);
  await executar(ROTAS[lado][secao] || ROTAS[lado][""], parametro ? decodeURIComponent(parametro) : undefined);
}

async function executar(pagina, parametro) {
  app.innerHTML = `<p class="carregando">Carregando…</p>`;
  window.scrollTo(0, 0);
  try {
    await pagina(parametro);
    decorarPaineis();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<p class="erro">Não foi possível carregar esta página (${esc(e.message)}).</p>`;
  }
}
window.addEventListener("hashchange", rotear);

// App local (servidor_local.py): os dados são atualizados em segundo plano ao abrir e as notícias a cada 10 minutos.
// /atualizacao.json diz o andamento; a cada etapa concluída os dados saem do cache e a tela aberta é redesenhada
// (Notícias na hora; as outras telas quando a atualização toda termina). No site publicado o endereço não existe e nada acontece.
async function acompanharAtualizacao() {
  let versao = null, noticias = null, etapasVistas = 0, modelos = null;
  const aviso = document.createElement("div");
  aviso.id = "atualizando"; aviso.hidden = true; document.body.appendChild(aviso);
  const redesenhar = async () => {
    const y = window.scrollY;
    await rotear();
    window.scrollTo(0, y);
  };
  for (;;) {
    let e;
    try {
      const r = await fetch("atualizacao.json", { cache: "no-store" });
      if (!r.ok) return;  // site publicado
      e = await r.json();
    } catch { await new Promise((ok) => setTimeout(ok, 10000)); continue; }
    const nomes = { "início": "começando", banco_4um: "banco de dados da 4UM", noticias: "notícias", macro: "Banco Central", mundo: "exterior", comite: "Comitê de Alocação", empresas: "empresas (CVM)" };
    aviso.hidden = !e.rodando;
    if (e.rodando) aviso.textContent = `Atualizando dados… ${e.concluidas.length ? `${e.concluidas.length} etapas prontas · ` : ""}agora: ${nomes[e.etapa] || e.etapa}`;
    if (versao !== null && e.versao !== versao) {
      Object.keys(cache).forEach((k) => delete cache[k]);
      const naNoticias = /^#\/cons(\/noticias|\/?$)|^#?\/?$/.test(location.hash || "");
      // fim da atualização completa (teve etapas) -> qualquer tela; notícias refeitas -> só a tela de Notícias
      if ((!e.rodando && etapasVistas > 0) || (naNoticias && e.noticias !== noticias)) await redesenhar();
    }
    // Modelos WM alterados no banco (o servidor confere a cada minuto): redesenha a aba se estiver aberta
    if (modelos !== null && e.modelos !== modelos) {
      Object.keys(cache).filter((k) => k.includes("modelos.json")).forEach((k) => delete cache[k]);
      if (/^#\/modelos/.test(location.hash || "")) await redesenhar();
    }
    versao = e.versao; noticias = e.noticias; etapasVistas = e.concluidas.length; modelos = e.modelos ?? 0;
    await new Promise((ok) => setTimeout(ok, e.rodando ? 4000 : 15000));
  }
}
acompanharAtualizacao();
// Painéis redesenhados depois (troca de aba, de visão etc.) também ganham os botões
new MutationObserver(() => { organizarPainel(); decorarPaineis(); ajustarGrades(); }).observe(app, { childList: true, subtree: true });

/* ============ Início ============ */
function ultimo(serie) {
  if (!serie) return { data: null, valor: null };
  const n = serie.valores.length;
  return { data: serie.datas[n - 1], valor: serie.valores[n - 1] };
}
function cartao(rotulo, valor, det = "") {
  return `<div class="cartao"><div class="rotulo">${rotulo}</div><div class="valor">${valor}</div><div class="det">${det}</div></div>`;
}

async function paginaInicio() {
  const [macro, tesouro, di, agenda, noticias] = await Promise.all([
    dados("dados/macro.json").catch(() => null), dados("dados/tesouro.json").catch(() => null),
    dados("dados/curva_di.json").catch(() => null), dados("dados/agenda.json").catch(() => null),
    dados("dados/noticias.json").catch(() => null),
  ]);
  const s = macro ? macro.series : {};
  const selic = ultimo(s.selic_meta), ipca = ultimo(s.ipca_12m), cdi = ultimo(s.cdi), usd = ultimo(s.usd), real = ultimo(s.juro_real);
  const ipcaLongo = tesouro ? tesouro.curvas.hoje.ipca.slice(-1)[0] : null;
  const mercado = ((noticias && noticias.itens) || []).filter((n) => n.tipo === "mercado");

  app.innerHTML = `
    <div class="cabecalho"><div><h1>Brasil · painel</h1><div class="sub">Agenda, indicadores e notícias do Brasil</div></div></div>
    <div class="painel secao-topo"><h2>Agenda — próximos 14 dias</h2>${tabelaAgenda(agenda, 14)}
      <div class="nota"><a href="#/cons/noticias/brasil">Ver agenda completa</a></div></div>
    <div class="grade-cartoes">
      ${cartao("Selic meta", pctPronto(selic.valor), dataBR(selic.data))}
      ${cartao("IPCA 12 meses", pctPronto(ipca.valor), ipca.data ? ipca.data.slice(0, 7) : "")}
      ${cartao("CDI", pctPronto(cdi.valor), dataBR(cdi.data))}
      ${cartao("Juro real ex-post", pctPronto(real.valor), "Selic ÷ IPCA 12m")}
      ${cartao("Dólar PTAX", usd.valor ? `R$ ${num(usd.valor, 4)}` : "—", dataBR(usd.data))}
      ${cartao("IPCA+ mais longo", ipcaLongo ? pctPronto(ipcaLongo.taxa) : "—", ipcaLongo ? `oficial de ${dataBR(tesouro.data_base)} · venc. ${ipcaLongo.vencimento.slice(0, 4)}` : "")}
    </div>
    <div class="grade">
      <div class="painel" data-info="curva_di"><h2>Curva DI x Pré — hoje vs. 1 ano</h2><div class="grafico" id="g-di"></div></div>
      <div class="painel" data-info="selic"><h2>Selic meta e IPCA 12m</h2><div class="grafico" id="g-juros"></div></div>
    </div>
    <div class="painel secao"><h2>Notícias de mercado</h2>${listaNoticias(mercado, 40)}
      <div class="nota">Manchetes de Valor Econômico, Folha, Estadão, Brazil Journal e InfoMoney, com link para o jornal. <a href="#/cons/noticias/brasil">Ver todas</a></div></div>`;

  if (di && di.curvas.hoje) {
    const serieCurva = (c) => c.pre.filter((p) => p.anos <= 10).map((p) => [p.anos, p.taxa]);
    grafico(document.getElementById("g-di"), {
      xNome: "anos", eixoEsq: "pctPronto",
      series: [
        { nome: `Hoje (${dataBR(di.curvas.hoje.data)})`, valores: serieCurva(di.curvas.hoje), tipo: "line", cor: COR.ambar },
        ...(di.curvas["1 ano"] ? [{ nome: `1 ano (${dataBR(di.curvas["1 ano"].data)})`, valores: serieCurva(di.curvas["1 ano"]), tipo: "line", cor: COR.cinza, tracejado: true }] : []),
      ],
    });
  }
  if (macro) {
    const desde5 = `${new Date().getFullYear() - 5}-01-01`;
    const pares = (serie) => serie.datas.map((d, i) => [d, serie.valores[i]]).filter((p) => p[0] >= desde5);
    grafico(document.getElementById("g-juros"), {
      xTempo: true, eixoEsq: "pctPronto", degrau: true,
      series: [
        { nome: "Selic meta", valores: pares(s.selic_meta), tipo: "line", cor: COR.ambar },
        { nome: "IPCA 12m", valores: pares(s.ipca_12m), tipo: "line", cor: COR.vermelho },
      ],
    });
  }
}

/* ============ Empresas (lista) ============ */
// Abas: informações (calendário, divulgações, proventos), notícias e fatos relevantes, tabela das empresas e instituições financeiras
const FILTRO_DOCS_EMP = { cat: "", q: "" };
const ABAS_EMPRESAS = [["noticias", "Informações"], ["fatos", "Notícias e fatos relevantes"], ["tabela", "Empresas não financeiras"], ["financeiras", "Instituições financeiras"]];

async function paginaEmpresas(aba) {
  if (!ABAS_EMPRESAS.some(([k]) => k === aba)) aba = "noticias";
  const [mercado, fatos, noticias, cal] = await Promise.all([dados("dados/mercado.json").catch(() => ({ empresas: [] })),
    dados("dados/eventos_recentes.json").catch(() => null),
    dados("dados/noticias_empresas.json").catch(() => dados("dados/noticias.json").catch(() => null)),
    dados("dados/calendario_resultados.json").catch(() => null)]);
  const citadas = ((noticias && noticias.itens) || []).filter((n) => (n.empresas || []).length);
  const recentes = [...INDICE].filter((e) => e.ultimo_periodo).sort((a, b) => b.ultimo_periodo.localeCompare(a.ultimo_periodo) || a.nome.localeCompare(b.nome)).slice(0, 15);
  const proximos = mercado.empresas.flatMap((e) => (e.proximos_proventos || []).map((p) => ({ ...p, id: e.id })));
  const hojeIso = new Date().toISOString().slice(0, 10);
  const chave = (p) => (p.data_com >= hojeIso ? p.data_com : p.pagamento || "");
  proximos.sort((a, b) => chave(a).localeCompare(chave(b)));
  const mapa = Object.fromEntries(mercado.empresas.map((m) => [m.id, m]));
  const linhas = INDICE.map((e) => {
    const m = mapa[e.id] || {};
    const mc = m.market_cap;
    return { ...e, mc, pl: mc && e.lucro_ltm > 0 ? mc / e.lucro_ltm : null, dy: m.dy_12m };
  });
  const abas = `<div class="abas">${ABAS_EMPRESAS.map(([k, n]) => `<a href="#/on/empresas/${k}" class="${k === aba ? "ativo" : ""}">${n}</a>`).join("")}</div>`;
  const cab = `<div class="cabecalho"><div><h1>Empresas</h1><div class="sub">${INDICE.length} empresas da lista · clique numa empresa para abrir a página dela</div></div></div>`;
  if (aba === "financeiras") return abaFinanceiras(cab, abas);
  if (aba === "fatos") {
    // documentos das empresas (fatos, comunicados, avisos e resultados) na 1ª linha e notícias na 2ª, cada um na largura toda
    app.innerHTML = `${cab}${abas}
    <div class="grade grade-empilhada">
      <div class="painel"><h2>Fatos relevantes, comunicados e resultados</h2>
        <div class="filtros-fundos" style="margin-bottom:10px"><div class="seletor" id="docs-cat"></div>
          <input class="filtro" id="docs-q" type="search" placeholder="Ticker ou assunto" value="${esc(FILTRO_DOCS_EMP.q)}"></div>
        <div class="rolagem rolagem-y" id="docs-lista"></div>
        <div class="nota">Documentos entregues à CVM nos últimos ${(fatos && fatos.dias) || 45} dias pelas empresas da lista, do mais recente ao mais antigo:
        fatos relevantes, comunicados ao mercado (inclui apresentações de resultados), avisos aos acionistas e resultados (releases e demonstrações).
        Fonte: CVM (documentos IPE, com os do dia pela consulta do ENET, 4 vezes ao dia), com link para o documento oficial.
        ${fatos && fatos.atualizado_em ? `Atualizado em ${dataHoraCompleta(fatos.atualizado_em)}${fatos.enet === false ? " (ENET indisponível: só até o dia útil anterior)" : ""}.` : ""}</div></div>
      <div class="painel"><h2>Notícias das empresas</h2>${listaNoticias(citadas, 400)}
        <div class="nota">Manchetes de jornais e fontes oficiais que citam o ticker ou o nome de pregão de uma empresa da lista (etiqueta = empresa),
          da mais recente para a mais antiga, guardadas por até ${(noticias && noticias.dias) || 7} dias. Mesmas fontes da seção Notícias e agenda.</div></div>
    </div>`;
    const docs = (fatos && fatos.eventos) || [];
    const desenharDocs = () => {
      const F = FILTRO_DOCS_EMP, q = F.q.trim().toUpperCase();
      const base = docs.filter((e) => !q || e.id.includes(q) || String(e.assunto || "").toUpperCase().includes(q));
      const n = {}; base.forEach((e) => { n[e.categoria] = (n[e.categoria] || 0) + 1; });
      document.getElementById("docs-cat").innerHTML = [`<button data-cat="" class="${!F.cat ? "ativo" : ""}">Todos (${num(base.length, 0)})</button>`,
        ...OPCOES_EVENTOS.filter(([k]) => n[k]).map(([k, r]) => `<button data-cat="${k}" class="${F.cat === k ? "ativo" : ""}">${r} (${num(n[k], 0)})</button>`)].join("");
      const itens = base.filter((e) => !F.cat || e.categoria === F.cat);
      const hoje = new Date().toISOString().slice(0, 10);
      document.getElementById("docs-lista").innerHTML = itens.length ? `<table class="tabela tabela-novidades">
        <tr><th>Data</th><th>Papel</th><th style="text-align:left">Tipo</th><th style="text-align:left">Assunto</th></tr>
        ${itens.slice(0, 400).map((e) => `<tr><td>${dataBR(e.data)}</td><td><a href="#/on/empresa/${esc(e.id)}">${esc(e.id)}</a></td>
          <td style="text-align:left"><span class="etiqueta etiqueta-${esc(e.categoria)}">${NOME_CATEGORIA[e.categoria] || esc(e.categoria)}</span>${e.data === hoje ? ' <span class="etiqueta etiqueta-novo">hoje</span>' : ""}</td>
          <td style="white-space:normal;text-align:left">${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener">${esc(e.assunto)}</a>` : esc(e.assunto)}${e.tipo && e.tipo !== e.assunto ? ` <span class="sub">(${esc(e.tipo)})</span>` : ""}</td></tr>`).join("")}
        </table>${itens.length > 400 ? `<p class="sub">Mostrando os 400 mais recentes de ${num(itens.length, 0)}; use o filtro para ver os demais.</p>` : ""}`
        : `<p class="sub">Nenhum documento com esses filtros.</p>`;
    };
    desenharDocs();
    document.getElementById("docs-cat").addEventListener("click", (ev) => {
      const b = ev.target.closest("button[data-cat]"); if (!b) return;
      FILTRO_DOCS_EMP.cat = b.dataset.cat; desenharDocs();
    });
    document.getElementById("docs-q").addEventListener("input", (ev) => { FILTRO_DOCS_EMP.q = ev.target.value; desenharDocs(); });
    return;
  }
  if (aba === "noticias") {
    app.innerHTML = `${cab}${abas}
    <div class="grade">
      <div class="painel largo" data-info="calendario_resultados"><h2>Calendário de resultados — próximo ITR/DFP de cada empresa</h2>${tabelaCalendario(cal)}
        <div class="nota">"est." = estimativa pelo histórico: a data em que a empresa entregou o mesmo trimestre no ano anterior, limitada ao prazo legal.
          Não é a data oficial anunciada pela empresa. Fonte: CVM (datas de entrega de ITR/DFP).</div></div>
      <div class="painel"><h2>Últimas divulgações de resultado</h2><div class="rolagem rolagem-y"><table class="tabela">
        <tr><th>Empresa</th><th>Período</th><th>Receita</th><th>Var. a/a</th><th>Lucro</th><th>Var. a/a</th></tr>
        ${recentes.map((e) => `<tr class="clicavel" onclick="location.hash='#/on/empresa/${esc(e.id)}'">
          <td>${esc(e.tickers[0])} <span class="sub">${esc(e.nome.slice(0, 22))}</span></td><td>${dataBR(e.ultimo_periodo)}</td>
          <td>${reais(e.receita_tri)}</td><td class="${classeSinal(e.cresc_receita_tri)}">${pct(e.cresc_receita_tri)}</td>
          <td>${reais(e.lucro_tri)}</td><td class="${classeSinal(e.cresc_lucro_tri)}">${pct(e.cresc_lucro_tri)}</td></tr>`).join("")}
      </table></div><div class="nota">Último trimestre entregue à CVM (ITR/DFP); variação contra o mesmo trimestre do ano anterior.</div></div>
      <div class="painel"><h2>Próximos proventos (data-com ou pagamento futuros)</h2><div class="rolagem rolagem-y"><table class="tabela">
        <tr><th>Papel</th><th>Tipo</th><th>Data-com</th><th>Pagamento</th><th>R$/ação</th></tr>
        ${proximos.length ? proximos.slice(0, 40).map((p) => `<tr class="clicavel" onclick="location.hash='#/on/empresa/${esc(p.id)}'">
          <td>${esc(p.id)} <span class="sub">${esc(p.classe)}</span></td><td>${esc(p.tipo)}</td><td>${dataBR(p.data_com)}</td>
          <td>${dataBR(p.pagamento)}</td><td>${num(p.valor, 4)}</td></tr>`).join("") : `<tr><td colspan="5" class="sub">Nenhum provento com data-com ou pagamento futuro anunciado.</td></tr>`}
      </table></div><div class="nota">Fonte: B3 (proventos em dinheiro anunciados).</div></div>
    </div>`;
    return;
  }
  app.innerHTML = `${cab}${abas}
    <div class="cabecalho"><h2 style="margin:0">Empresas não financeiras</h2><input class="filtro" id="filtro" placeholder="filtrar por nome, ticker ou setor"></div>
    <div class="painel"><div class="rolagem"><table class="tabela" id="tab">
      <thead><tr><th>Papel</th><th>Empresa</th><th>Setor</th><th>Market cap</th><th>Receita LTM</th><th>Lucro LTM</th>
      <th>Margem líq.</th><th>ROE</th><th>DL/EBITDA</th><th>DL/EBITDA c/ IFRS16</th><th>P/L</th><th>DY 12m</th></tr></thead><tbody></tbody></table></div></div>`;
  const corpo = app.querySelector("tbody");
  function desenhar(f = "") {
    const q = f.trim().toUpperCase();
    corpo.innerHTML = linhas.filter((e) => !q || e.nome.toUpperCase().includes(q) || e.tickers.some((t) => t.includes(q)) || (e.setor || "").toUpperCase().includes(q))
      .map((e) => `<tr class="clicavel" onclick="location.hash='#/on/empresa/${esc(e.id)}'">
        <td>${esc(e.tickers.join(" / "))}</td><td>${esc(e.nome.slice(0, 38))}</td><td class="sub">${esc((e.setor || "").slice(0, 30))}</td>
        <td>${reais(e.mc)}</td><td>${reais(e.receita_ltm)}</td><td class="${classeSinal(e.lucro_ltm)}">${reais(e.lucro_ltm)}</td>
        <td>${pct(e.m_liquida_ltm)}</td><td>${pct(e.roe)}</td><td>${vezes(e.dl_ebitda)}</td><td>${vezes(e.dl_ebitda_ifrs16)}</td><td>${vezes(e.pl)}</td><td>${pct(e.dy, 2)}</td></tr>`).join("");
  }
  desenhar();
  document.getElementById("filtro").addEventListener("input", (ev) => desenhar(ev.target.value));
}

/* ============ Empresa ============ */
let VISAO = "trimestral";
let FC_SEL = "todos";
let DIV_IFRS16 = false;
let ABA_EMPRESA = "negocio";
let NOTICIAS_CACHE = null;
const ABAS_EMPRESA = [["negocio", "Negócio"], ["eventos", "Eventos e notícias"], ["cotacao", "Cotação"], ["resultados", "Resultados"], ["graficos", "Gráficos"], ["dividendos", "Dividendos"], ["ajustes", "Histórico de ajustes"]];
let JANELA_COTACAO = 5;
const INFO_EMPRESA = {
  "Receita líquida": "receita", "Lucro bruto e margem bruta": "lucro_bruto", "EBITDA e margem EBITDA": "ebitda",
  "EBIT e margem EBIT": "ebit", "Lucro líquido e margem líquida": "lucro_liquido", "Resultado financeiro": "resultado_financeiro",
  "Retorno (LTM)": "retorno",
};
const OPCOES_FC = [["todos", "Todos"], ["fco", "FCO"], ["fci", "FCI"], ["fcfin", "FCFi"], ["soma", "Soma"]];

const INDICADORES_LTM = [
  ["Receita líquida", "receita", reais], ["EBITDA", "ebitda", reais], ["EBIT", "ebit", reais], ["Lucro líquido", "lucro_liquido", reais],
  ["FCO", "fco", reais], ["Capex", "capex", reais], ["FCF", "fcf", reais],
  ["Crescimento da receita", "cresc_receita", pct], ["Margem bruta", "m_bruta", pct], ["Margem EBITDA", "m_ebitda", pct],
  ["Margem EBIT", "m_ebit", pct], ["Margem líquida", "m_liquida", pct], ["Margem FCF", "m_fcf", pct],
  ["Alíquota efetiva de IR", "aliquota_efetiva", pct], ["Caixa + aplicações", null, reais],
  ["Dívida bruta (sem IFRS 16)", "divida_bruta", reais], ["Arrendamentos (IFRS 16)", "arrendamentos", reais],
  ["Dívida bruta (com IFRS 16)", "divida_bruta_ifrs16", reais],
  ["Dívida líquida (sem IFRS 16)", "divida_liquida", reais], ["Dívida líquida (com IFRS 16)", "divida_liquida_ifrs16", reais],
  ["Dív. líquida / EBITDA (sem IFRS 16)", "dl_ebitda", vezes], ["Dív. líquida / EBITDA (com IFRS 16)", "dl_ebitda_ifrs16", vezes],
  ["Dív. líquida / PL (sem IFRS 16)", "dl_pl", vezes], ["Dív. líquida / PL (com IFRS 16)", "dl_pl_ifrs16", vezes],
  ["Cobertura de juros (EBIT/desp. fin.)", "cobertura_juros", vezes], ["Liquidez corrente", "liquidez_corrente", vezes],
  ["ROE", "roe", pct], ["ROA", "roa", pct], ["ROIC (IR 34%)", "roic", pct],
  ["Conversão de caixa (FCO/EBITDA)", "conv_caixa", pct], ["Conversão de lucro (FCF/LL)", "conv_lucro", pct],
  ["Capex / receita", "capex_receita", pct], ["Capex / D&A", "capex_da", vezes], ["Dividendos + JCP pagos", "div_pagos", reais], ["Payout", "payout", pct],
];

async function paginaEmpresa(id) {
  ULTIMO_DIV = null;
  const calendario = await dados("dados/calendario_resultados.json").catch(() => null);
  const proxResultado = calendario ? calendario.empresas.find((l) => l.id === id) : null;
  const [emp, mercado, prov, ficha, eventos, negocio, resumo] = await Promise.all([
    dados(`dados/empresas/${id}.json`), dados("dados/mercado.json").catch(() => ({ empresas: [] })),
    dados(`dados/proventos/${id}.json`).catch(() => null), dados(`dados/fichas/${id}.json`).catch(() => null),
    dados(`dados/eventos/${id}.json`).catch(() => null), dados(`dados/negocio/${id}.json`).catch(() => null),
    dados(`dados/resumos/${id}.json`).catch(() => null),
  ]);
  const m = mercado.empresas.find((x) => x.id === id) || {};
  const ltm = emp.ltm, n = ltm.periodos.length - 1;
  const L = (k) => (n >= 0 ? ltm.series[k][n] : null);
  const mc = m.market_cap, dl = L("divida_liquida"), ev = mc != null && dl != null ? mc + dl : null;
  const ref = m.papel_referencia, cot = ref && m.cotacoes ? m.cotacoes[ref] : null;
  const pos = (v) => (v != null && v > 0 ? v : null);

  app.innerHTML = `
    <div class="cabecalho">
      <div><h1>${esc(emp.tickers.join(" / "))} · ${esc(emp.nome)}</h1>
        <div class="sub">${esc(emp.setor || "")} · CNPJ ${esc(emp.cnpj)}${m.segmento ? ` · ${esc(m.segmento)}` : ""} · último período ${dataBR(emp.trimestral.periodos.slice(-1)[0])}
          ${seloResultado(proxResultado)}</div></div>
      <a class="botao" href="downloads/${encodeURIComponent(id)}.xlsx" download>Baixar Excel</a>
    </div>
    <div class="grade-cartoes">
      ${cartao(`Preço ${esc(ref || "")}`, cot ? `R$ ${num(cot.preco, 2)}` : "—", cot ? `<span class="${classeSinal(cot.variacao_dia)}">${num(cot.variacao_dia, 2)}%</span> · ${dataBR(cot.data)}` : "")}
      ${cartao("Market cap", reais(mc), "ações ON/PN B3 × preço")}
      ${cartao("EV", reais(ev), "market cap + dív. líquida")}
      ${cartao("P/L", vezes(mc && pos(L("lucro_liquido")) ? mc / L("lucro_liquido") : null), "LTM")}
      ${cartao("P/VP", vezes(mc && pos(L("pl")) ? mc / L("pl") : null), "")}
      ${cartao("EV/EBITDA", vezes(ev && pos(L("ebitda")) ? ev / L("ebitda") : null), "LTM")}
      ${cartao("FCF yield", pct(mc && L("fcf") != null ? L("fcf") / mc : null), "FCF LTM ÷ market cap")}
      ${cartao("DY 12m", pct(m.dy_12m, 2), "proventos B3 (data-com 12m) ÷ preço atual")}
      ${cartao("ROE / ROIC", `${pct(L("roe"))} / ${pct(L("roic"))}`, "LTM")}
    </div>
    <div class="abas" id="abas-empresa">${ABAS_EMPRESA.map(([k, r]) => `<button data-k="${k}" class="${k === ABA_EMPRESA ? "ativo" : ""}">${r}</button>`).join("")}</div>
    <div id="aba-empresa"></div>`;

  const nt = emp.notas || {};
  const ABAS = {
    graficos: () => {
      document.getElementById("aba-empresa").innerHTML = `
        <div class="cabecalho"><h2 style="margin:0">Gráficos</h2>
          <div class="seletor" id="visao">${["trimestral", "semestral", "anual"].map((v) => `<button data-v="${v}" class="${v === VISAO ? "ativo" : ""}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("")}</div></div>
        <div class="grade" id="graficos-empresa"></div>
        <div class="secao painel nota" id="notas">
          <b>Notas.</b> Valores em reais, da CVM (consolidado; individual quando não há consolidado). Semestres e anos só aparecem fechados.
          A visão anual usa o número oficial da DFP. Múltiplos e retornos usam sempre o LTM da mesma data.
          D&amp;A, capex e dividendos pagos não são contas padronizadas da CVM e foram somados pela descrição:<br>
          D&amp;A: ${esc((nt.da || []).join("; ") || "nenhuma linha encontrada (EBITDA = EBIT)")}<br>
          Capex: ${esc((nt.capex || []).join("; ") || "nenhuma linha encontrada")}<br>
          Dividendos pagos: ${esc((nt.dividendos || []).join("; ") || "nenhuma linha encontrada")}<br>
          ${(nt.valor_justo_biologico || []).length ? `EBITDA ajustado = EBIT + D&amp;A − variação do valor justo dos ativos biológicos (ganho contábil sem caixa, retirado como no EBITDA ajustado da Resolução CVM 156/22): ${esc(nt.valor_justo_biologico.join("; "))}. Outros ajustes da empresa (hedge, itens não recorrentes) não entram.<br>` : ""}
          Dívida bruta sem IFRS 16 = empréstimos, financiamentos e debêntures (CP + LP); com IFRS 16 = soma também os passivos de arrendamento, identificados pela descrição no balanço.</div>`;
      document.getElementById("visao").addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        VISAO = b.dataset.v;
        document.querySelectorAll("#visao button").forEach((x) => x.classList.toggle("ativo", x === b));
        desenharGraficosEmpresa(emp);
      });
      desenharGraficosEmpresa(emp);
    },
    resultados: () => {
      // Espaço do painel de indicadores (em montagem) em cima; DRE e balanço resumidos com análise vertical embaixo
      document.getElementById("aba-empresa").innerHTML = `<div class="grade grade-empilhada">
        <div class="painel" id="painel-indicadores"><h2>Painel de indicadores</h2>
          <p class="sub">Espaço reservado para o painel de indicadores (em montagem).</p>
          <details><summary class="sub" style="cursor:pointer">Tabela de indicadores atual (anos fechados e LTM)</summary><div class="rolagem" id="tab-ind"></div></details></div>
        <div class="painel" data-info="dre_resumida"><h2>DRE · R$ milhões e análise vertical (% da receita)</h2><div class="rolagem" id="tab-dre"></div></div>
        <div class="painel" data-info="balanco_resumido"><h2>Balanço patrimonial · R$ milhões e análise vertical (% do ativo total)</h2><div class="rolagem" id="tab-bp"></div></div></div>`;
      desenharIndicadores(emp);
      desenharDreBalanco(emp);
    },
    cotacao: () => {
      document.getElementById("aba-empresa").innerHTML = `<div id="cotacao-empresa"></div>`;
      desenharCotacao(prov, m);
    },
    dividendos: () => {
      document.getElementById("aba-empresa").innerHTML = `<div class="grade" id="dividendos"></div>`;
      desenharDividendos(emp, prov, m);
    },
    ajustes: async () => {
      document.getElementById("aba-empresa").innerHTML = `<div class="grade grade-empilhada" id="ajustes-empresa"><p class="sub">Carregando…</p></div>`;
      const val = await dados("dados/validacao.json").catch(() => null);
      desenharAjustes(emp, val);
    },
    negocio: () => {
      document.getElementById("aba-empresa").innerHTML = `<div id="resumo-aprofundado"></div>
        <div class="grade grade-empilhada"><div class="painel" id="ficha"></div><div class="painel" id="negocio"></div></div>`;
      desenharFicha(ficha);
      desenharNegocio(negocio, resumo);
    },
    eventos: () => {
      const doEmp = ((NOTICIAS_CACHE && NOTICIAS_CACHE.itens) || []).filter((n) => (n.empresas || []).includes(id));
      const diasHist = (NOTICIAS_CACHE && NOTICIAS_CACHE.dias) || 7;
      document.getElementById("aba-empresa").innerHTML = `<div class="grade grade-empilhada">
        <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Eventos (CVM)</h2>
          <div class="seletor" id="sel-ev">${OPCOES_EVENTOS.map(([k, r]) => `<button data-k="${k}" class="${k === "todos" ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
          <div class="rolagem rolagem-y" id="lista-eventos"></div>
          <div class="nota">Fatos relevantes, comunicados ao mercado e avisos aos acionistas dos últimos 3 anos, com link para o documento oficial na CVM.</div></div>
        <div class="painel"><h2>Notícias que citam a empresa</h2>${listaNoticias(doEmp, 300)}
          <div class="nota">Manchetes que citam o ticker ou o nome de pregão, da mais recente para a mais antiga, nas mesmas fontes da seção
            Notícias e agenda (jornais, sites de mercado e fontes oficiais), guardadas por até ${diasHist} dias. Só a manchete, com link para a matéria.</div></div></div>`;
      desenharEventos(eventos, "todos");
      document.getElementById("sel-ev").addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        document.querySelectorAll("#sel-ev button").forEach((x) => x.classList.toggle("ativo", x === b));
        desenharEventos(eventos, b.dataset.k);
      });
    },
  };
  const mostrar = (k) => {
    limparGraficos();
    ABA_EMPRESA = ABAS[k] ? k : ABAS_EMPRESA[0][0];
    document.querySelectorAll("#abas-empresa button").forEach((x) => x.classList.toggle("ativo", x.dataset.k === ABA_EMPRESA));
    ABAS[ABA_EMPRESA]();
  };
  document.getElementById("abas-empresa").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (b) mostrar(b.dataset.k);
  });
  NOTICIAS_CACHE = await dados("dados/noticias_empresas.json").catch(() => dados("dados/noticias.json").catch(() => null));
  mostrar(ABA_EMPRESA);
}

const OPCOES_EVENTOS = [["todos", "Todos"], ["fato", "Fatos relevantes"], ["comunicado", "Comunicados"], ["aviso", "Avisos"], ["resultados", "Resultados"]];
const NOME_CATEGORIA = { fato: "Fato relevante", comunicado: "Comunicado", aviso: "Aviso aos acionistas", resultados: "Resultados" };

function desenharEventos(eventos, filtro) {
  const lista = ((eventos && eventos.eventos) || []).filter((e) => filtro === "todos" || e.categoria === filtro);
  document.getElementById("lista-eventos").innerHTML = lista.length ? `<table class="tabela">
    <tr><th>Data</th><th style="text-align:left">Tipo</th><th style="text-align:left">Assunto</th></tr>
    ${lista.slice(0, 150).map((e) => `<tr><td>${dataBR(e.data)}</td><td style="text-align:left" class="${e.categoria === "fato" ? "" : "sub"}">${NOME_CATEGORIA[e.categoria]}</td>
      <td style="white-space:normal;text-align:left">${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener">${esc(e.assunto)}</a>` : esc(e.assunto)}</td></tr>`).join("")}</table>`
    : `<p class="sub">Nenhum documento desse tipo nos últimos 3 anos.</p>`;
}

function desenharNegocio(neg, resumo) {
  const r = document.getElementById("resumo-aprofundado");
  r.innerHTML = resumo && resumo.html ? `<div class="painel secao resumo" style="margin-bottom:14px">
      <h2>${esc(resumo.titulo || "Resumo aprofundado")}</h2>
      ${resumo.html}
      <div class="nota">Resumo aprofundado${resumo.atualizado ? ` · atualizado em ${dataBR(resumo.atualizado)}` : ""} · elaborado a partir do Formulário de Referência e de documentos da empresa.</div>
    </div>` : "";
  const area = document.getElementById("negocio");
  if (!neg || !neg.secoes || !neg.secoes.length) { area.innerHTML = `<h2>Negócio</h2><p class="sub">Trechos do Formulário de Referência indisponíveis.</p>`; return; }
  const paragrafos = (t) => t.split(/\n\n+/).map((p) => `<p style="margin:0 0 8px;line-height:1.65">${esc(p)}</p>`).join("");
  area.innerHTML = `<h2>Negócio — trechos do Formulário de Referência</h2>
    ${neg.secoes.map((s, i) => `<details ${i === 0 ? "open" : ""} style="margin:6px 0">
      <summary style="cursor:pointer;color:var(--ambar)">${esc(s.titulo)}</summary>
      <div style="margin-top:8px">${paragrafos(s.texto)}${s.cortado ? `<p class="sub">… trecho. <a href="${esc(neg.link)}" target="_blank" rel="noopener">Leia a seção completa no formulário</a>.</p>` : ""}</div>
    </details>`).join("")}
    <div class="nota">Texto da própria empresa, extraído do ${esc(neg.fonte)} entregue à CVM, sem edição.</div>`;
}

function desenharFicha(f) {
  const area = document.getElementById("ficha");
  if (!f) { area.innerHTML = `<h2>Sobre a empresa</h2><p class="sub">Ficha indisponível.</p>`; return; }
  const n0 = (v) => (v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }));
  const acionistas = (f.acionistas || []).slice(0, 8);
  const porOrgao = {};
  (f.administracao || []).forEach((a) => (porOrgao[a.orgao || "Outros"] = porOrgao[a.orgao || "Outros"] || []).push(a));
  const ordem = ["Conselho de Administração", "Diretoria e Conselho de Administração", "Diretoria", "Conselho Fiscal"];
  const orgaos = Object.keys(porOrgao).sort((a, b) => (ordem.indexOf(a) + 9) % 9 - (ordem.indexOf(b) + 9) % 9);
  area.innerHTML = `
    <h2>Sobre a empresa</h2>
    ${f.descricao ? `<p style="margin:0 0 8px;line-height:1.6">${esc(f.descricao)}</p>` : ""}
    <div class="nota">${[f.segmento, f.site ? `<a href="${esc(/^https?:/i.test(f.site) ? f.site : "https://" + f.site)}" target="_blank" rel="noopener">${esc(f.site)}</a>` : null,
      f.fre ? `<a href="${esc(f.fre.link)}" target="_blank" rel="noopener">Formulário de Referência ${esc(f.fre.referencia.slice(0, 4))} (v${esc(f.fre.versao)})</a>` : null].filter(Boolean).join(" · ")}</div>
    <div class="grade-cartoes" style="margin-top:10px">
      ${cartao("Free float", f.free_float != null ? `${num(f.free_float, 1)}%` : "—", "ações em circulação")}
      ${cartao("Acionistas", f.base_acionistas ? n0((f.base_acionistas.pf || 0) + (f.base_acionistas.pj || 0) + (f.base_acionistas.institucionais || 0)) : "—",
        f.base_acionistas ? `PF ${n0(f.base_acionistas.pf)} · PJ ${n0(f.base_acionistas.pj)} · inst. ${n0(f.base_acionistas.institucionais)}` : "")}
      ${cartao("Empregados", n0(f.empregados), "")}
      ${cartao("Remuneração da administração", f.remuneracao ? reais(f.remuneracao.total) : "—", f.remuneracao ? `total pago em ${f.remuneracao.exercicio}` : "")}
    </div>
    <div class="sub" style="margin:8px 0 4px;color:var(--ambar)">Principais acionistas</div>
    <table class="tabela"><tr><th>Acionista</th><th>% total</th><th>% ON</th><th>% PN</th></tr>
      ${acionistas.map((a) => `<tr><td style="white-space:normal">${esc(a.nome)}${a.controlador ? ' <span class="sub">(controlador)</span>' : ""}</td>
        <td>${num(a.pct_total, 2)}%</td><td>${num(a.pct_on, 2)}%</td><td>${num(a.pct_pn, 2)}%</td></tr>`).join("")}</table>
    <details style="margin-top:8px"><summary class="sub" style="cursor:pointer">Administração (${(f.administracao || []).length}) e auditor</summary>
      ${orgaos.map((o) => `<div class="sub" style="margin:8px 0 2px;color:var(--ambar)">${esc(o)}</div>
        ${porOrgao[o].map((a) => `<div style="padding:2px 0">${esc(a.nome)} <span class="sub">— ${esc(a.cargo || "")}</span></div>`).join("")}`).join("")}
      ${f.auditor ? `<div class="sub" style="margin-top:8px">Auditor: ${esc(f.auditor.nome)}${f.auditor.desde ? ` (desde ${dataBR(f.auditor.desde)})` : ""}</div>` : ""}
    </details>
    <div class="nota" style="margin-top:6px">Fonte: Formulário de Referência e Formulário Cadastral (CVM).</div>`;
}

function desenharGraficosEmpresa(emp) {
  const area = document.getElementById("graficos-empresa");
  graficos.splice(0).forEach((g) => g.dispose());
  const v = emp[VISAO], S = v.series;
  const rot = v.periodos.map((p) => rotuloPeriodo(p, VISAO, emp.mes_fim_exercicio || 12));
  const neg = (arr) => arr.map((x) => (x == null ? null : -x));
  const soma = (a, b) => a.map((x, i) => (x == null && b[i] == null ? null : (x || 0) + (b[i] || 0)));
  const defs = [
    ["Receita líquida", { series: [{ nome: "Receita", valores: S.receita, cor: COR.azul }, { nome: "Crescimento a/a", valores: S.cresc_receita, tipo: "line", eixo: "dir", cor: COR.ambar }], eixoDir: "pct" }],
    ["Lucro bruto e margem bruta", { series: [{ nome: "Lucro bruto", valores: S.lucro_bruto, cor: COR.azul }, { nome: "Margem bruta", valores: S.m_bruta, tipo: "line", eixo: "dir", cor: COR.ambar }], eixoDir: "pct" }],
    ["EBITDA e margem EBITDA", { series: [{ nome: "EBITDA", valores: S.ebitda, cor: COR.azul }, { nome: "Margem EBITDA", valores: S.m_ebitda, tipo: "line", eixo: "dir", cor: COR.ambar }], eixoDir: "pct" }],
    ["EBIT e margem EBIT", { series: [{ nome: "EBIT", valores: S.ebit, cor: COR.azul }, { nome: "Margem EBIT", valores: S.m_ebit, tipo: "line", eixo: "dir", cor: COR.ambar }], eixoDir: "pct" }],
    ["Lucro líquido e margem líquida", { series: [{ nome: "Lucro líquido", valores: S.lucro_liquido, cor: COR.verde }, { nome: "Margem líquida", valores: S.m_liquida, tipo: "line", eixo: "dir", cor: COR.ambar }], eixoDir: "pct" }],
    ["Resultado financeiro", { series: [{ nome: "Receitas financeiras", valores: S.rec_fin, cor: COR.verde, pilha: "fin" }, { nome: "Despesas financeiras", valores: S.desp_fin, cor: COR.vermelho, pilha: "fin" }, { nome: "Resultado financeiro", valores: S.res_fin, tipo: "line", cor: COR.ambar }] }],
    ["Retorno (LTM)", { series: [{ nome: "ROE", valores: S.roe, tipo: "line", cor: COR.ambar }, { nome: "ROIC", valores: S.roic, tipo: "line", cor: COR.ciano }], eixoEsq: "pct" }],
  ];
  area.innerHTML = defs.map((d, i) => `<div class="painel" data-info="${INFO_EMPRESA[d[0]] || ""}"><h2>${d[0]}</h2><div class="grafico" id="ge-${i}"></div></div>`).join("")
    + `<div class="painel" data-info="fluxo_caixa"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Fluxo de caixa (DFC)</h2>
        <div class="seletor" id="sel-fc">${OPCOES_FC.map(([k, r]) => `<button data-k="${k}" class="${k === FC_SEL ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
        <div class="grafico" id="ge-fc"></div>
        <div class="nota">FCO = operacional · FCI = investimento · FCFi = financiamento · Soma = FCO + FCI + FCFi (variação do caixa, antes da variação cambial).</div></div>
      <div class="painel" data-info="endividamento"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Endividamento</h2>
        <div class="seletor" id="sel-div"><button data-k="sem" class="${DIV_IFRS16 ? "" : "ativo"}">Sem IFRS 16</button><button data-k="com" class="${DIV_IFRS16 ? "ativo" : ""}">+ Arrendamentos (IFRS 16)</button></div></div>
        <div class="grafico" id="ge-div"></div>
        <div class="nota">Sem IFRS 16: empréstimos, financiamentos e debêntures. Com IFRS 16: soma os passivos de arrendamento (aluguéis, frota, aeronaves) identificados no balanço. Dív. líq./EBITDA usa o EBITDA dos últimos 12 meses.</div></div>`;
  defs.forEach((d, i) => grafico(document.getElementById(`ge-${i}`), { rotulos: rot, ...d[1] }));
  const vazio = S.receita.map(() => null);
  const fco = S.fco || vazio, fci = S.fci || vazio, fcfin = S.fcfin || vazio;
  const somaFc = fco.map((x, i) => (x == null && fci[i] == null && fcfin[i] == null ? null : (x || 0) + (fci[i] || 0) + (fcfin[i] || 0)));
  const seriesFc = {
    fco: { nome: "FCO", valores: fco, cor: COR.azul }, fci: { nome: "FCI", valores: fci, cor: COR.vermelho },
    fcfin: { nome: "FCFi", valores: fcfin, cor: COR.roxo }, soma: { nome: "Soma (FCO+FCI+FCFi)", valores: somaFc, cor: COR.verde },
  };
  let gFc = null;
  const desenharFc = () => {
    if (gFc) { gFc.dispose(); graficos.splice(graficos.indexOf(gFc), 1); }
    const escolhidas = FC_SEL === "todos" ? [seriesFc.fco, seriesFc.fci, seriesFc.fcfin] : [seriesFc[FC_SEL]];
    gFc = grafico(document.getElementById("ge-fc"), { rotulos: rot, series: escolhidas, janela: 12 });
  };
  document.getElementById("sel-fc").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    FC_SEL = b.dataset.k;
    document.querySelectorAll("#sel-fc button").forEach((x) => x.classList.toggle("ativo", x === b));
    desenharFc();
  });
  desenharFc();

  let gDiv = null;
  const caixaTotal = soma(S.caixa, S.aplicacoes);
  const desenharDiv = () => {
    if (gDiv) { gDiv.dispose(); graficos.splice(graficos.indexOf(gDiv), 1); }
    const com = DIV_IFRS16 && S.divida_bruta_ifrs16;
    gDiv = grafico(document.getElementById("ge-div"), { rotulos: rot, eixoDir: "vezes", janela: 16, series: [
      { nome: "Dívida bruta (empréstimos)", valores: S.divida_bruta, cor: COR.vermelho, pilha: "divida" },
      ...(com ? [{ nome: "Arrendamentos (IFRS 16)", valores: S.arrendamentos, cor: COR.roxo, pilha: "divida" }] : []),
      { nome: "Caixa + aplicações", valores: caixaTotal, cor: COR.verde },
      { nome: com ? "Dívida líquida c/ arrend." : "Dívida líquida", valores: com ? S.divida_liquida_ifrs16 : S.divida_liquida, cor: COR.azul },
      { nome: com ? "Dív. líq./EBITDA c/ arrend." : "Dív. líq./EBITDA", valores: com ? S.dl_ebitda_ifrs16 : S.dl_ebitda, tipo: "line", eixo: "dir", cor: COR.ambar }] });
  };
  document.getElementById("sel-div").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    DIV_IFRS16 = b.dataset.k === "com";
    document.querySelectorAll("#sel-div button").forEach((x) => x.classList.toggle("ativo", x === b));
    desenharDiv();
  });
  desenharDiv();
  redesenharDividendos();
}

function desenharIndicadores(emp) {
  // Últimos 8 anos fechados (ou o máximo disponível) + o último LTM
  const anual = emp.anual, ltm = emp.ltm, mesFim = emp.mes_fim_exercicio || 12;
  const cols = anual.periodos.map((p, i) => ({ visao: anual, i, titulo: rotuloPeriodo(p, "anual", mesFim) })).slice(-8);
  const nl = ltm.periodos.length - 1;
  if (nl >= 0 && ltm.periodos[nl] !== anual.periodos[anual.periodos.length - 1]) cols.push({ visao: ltm, i: nl, titulo: `LTM ${dataBR(ltm.periodos[nl])}` });
  const valor = (v, k, i) => (k ? (v.series[k] || [])[i] : ((v.series.caixa || [])[i] || 0) + ((v.series.aplicacoes || [])[i] || 0));
  document.getElementById("tab-ind").innerHTML = cols.length === 0 ? `<p class="sub">Sem anos fechados nem LTM disponíveis.</p>` : `
    <table class="tabela"><tr><th>Indicador</th>${cols.map((c) => `<th>${c.titulo}</th>`).join("")}</tr>
    ${INDICADORES_LTM.map(([nome, k, f]) => `<tr><td>${nome}</td>${cols.map((c) => `<td>${f(valor(c.visao, k, c.i))}</td>`).join("")}</tr>`).join("")}</table>
    <div class="nota">Colunas anuais: exercício fechado (DFP). Última coluna: últimos 12 meses (LTM). Retornos e múltiplos de endividamento usam o LTM da data.</div>`;
}

let ULTIMO_DIV = null;
function desenharDividendos(emp, prov, m) { ULTIMO_DIV = { emp, prov, m }; redesenharDividendos(true); }

function redesenharDividendos(primeira = false) {
  if (!ULTIMO_DIV) return;
  const { emp, prov, m } = ULTIMO_DIV;
  const area = document.getElementById("dividendos");
  if (!area) return;
  const anual = emp.anual, A = anual.series;
  const rot = anual.periodos.map((p) => rotuloPeriodo(p, "anual", emp.mes_fim_exercicio || 12));
  const porAno = (prov && prov.proventos_por_acao_ano) || {};
  const anos = Object.keys(porAno).sort();
  const cot = prov && prov.cotacao_semanal && prov.cotacao_semanal.datas ? prov.cotacao_semanal : null;
  const precoMedio = (ano) => {
    if (!cot) return null;
    const v = cot.datas.map((d, i) => (d.startsWith(ano) ? cot.fechamento[i] : null)).filter((x) => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const b3 = (prov && prov.proventos_b3) || [];
  if (primeira || !document.getElementById("gd-dfc")) {
    area.innerHTML = `
      <div class="painel" data-info="dividendos_dfc"><h2>Dividendos + JCP pagos (DFC) e payout</h2><div class="grafico" id="gd-dfc"></div></div>
      <div class="painel" data-info="proventos_acao"><h2>Proventos por ação ${esc(prov && prov.papel_referencia ? "· " + prov.papel_referencia : "")} e DY</h2><div class="grafico" id="gd-acao"></div>
        <div class="nota">${prov && prov.fonte_por_acao === "B3"
          ? "Proventos anunciados (dividendos + JCP) por ação, somados pelo ano da data-com — fonte B3. DY do ano = soma, provento a provento, de valor ÷ preço de fechamento na data-com (também da B3)."
          : "Proventos por ação somados pelo ano da data ex — fonte Yahoo Finance (não oficial). DY do ano = proventos ÷ preço médio semanal do ano (Yahoo)."}
          Não é o valor pago na DFC: esse está no gráfico ao lado, pelo caixa efetivamente pago no ano.</div></div>
      <div class="painel largo"><h2>Proventos anunciados (B3) — últimos 3 anos</h2><div class="rolagem rolagem-y"><table class="tabela">
        <tr><th>Tipo</th><th>Classe</th><th>Data-com</th><th>Pagamento</th><th>R$/ação</th><th>Preço data-com</th><th>Aprovado</th></tr>
        ${b3.length ? b3.map((p) => `<tr><td>${esc(p.tipo)}</td><td>${esc(p.classe)}</td><td>${dataBR(p.data_com)}</td><td>${dataBR(p.pagamento)}</td><td>${num(p.valor, 6)}</td><td>${p.preco_data_com ? num(p.preco_data_com, 2) : "—"}</td><td class="sub">${dataBR(p.aprovado)}</td></tr>`).join("")
          : `<tr><td colspan="7" class="sub">A B3 não informou proventos.</td></tr>`}
      </table></div><div class="nota">Proventos 12m (${esc(prov && prov.classe_referencia || "classe de referência")}): R$ ${num(m.proventos_12m_por_acao, 4)} por ação, data-com nos últimos 12 meses.
        A data de pagamento só é informada pela B3 para cerca dos últimos 12 meses.</div></div>`;
  }
  grafico(document.getElementById("gd-dfc"), { rotulos: rot, eixoDir: "pct", series: [
    { nome: "Dividendos + JCP pagos", valores: A.div_pagos, cor: COR.verde },
    { nome: "Payout", valores: A.payout, tipo: "line", eixo: "dir", cor: COR.ambar }] });
  const dyAno = (prov && prov.dy_ano) || {};
  grafico(document.getElementById("gd-acao"), { rotulos: anos, eixoEsq: "preco", eixoDir: "pct", janela: 12, series: [
    { nome: "R$ por ação", valores: anos.map((a) => porAno[a]), cor: COR.verde },
    { nome: "DY", valores: anos.map((a) => { if (dyAno[a] != null) return dyAno[a]; const p = precoMedio(a); return p ? porAno[a] / p : null; }), tipo: "line", eixo: "dir", cor: COR.ambar }] });
}

// Selo ao lado de "último período": resultados em dia ou atrasados (calendário de resultados da CVM)
function seloResultado(p) {
  if (!p) return "";
  const periodo = p.proximo_periodo ? rotuloTrimestre(p.proximo_periodo) : "";
  if (p.atrasado) return `<span class="selo-resultado atraso" title="${esc(p.documento)} ${periodo}: prazo legal ${dataBR(p.prazo_legal)} já passou e a CVM ainda não recebeu">
    Resultado atrasado · ${esc(p.documento)} ${periodo} (prazo ${dataBR(p.prazo_legal)})</span>`;
  const quando = p.data_estimada ? `previsto ${dataBR(p.data_estimada)}` : `até ${dataBR(p.prazo_legal)}`;
  return `<span class="selo-resultado ok" title="Próxima divulgação: ${esc(p.documento)} ${periodo} — ${p.data_estimada ? "data estimada pela divulgação do ano anterior" : "prazo legal"}; prazo legal ${dataBR(p.prazo_legal)}">
    Em dia · próximo ${esc(p.documento)} ${periodo} ${quando}</span>`;
}
const rotuloTrimestre = (iso) => `${Math.ceil(Number(iso.slice(5, 7)) / 3)}T${iso.slice(2, 4)}`;

// Aba Cotação: cotação semanal (Yahoo, não oficial) com janela escolhida e variações no período
function desenharCotacao(prov, m) {
  const area = document.getElementById("cotacao-empresa");
  const cot = prov && prov.cotacao_semanal && prov.cotacao_semanal.datas && prov.cotacao_semanal.datas.length ? prov.cotacao_semanal : null;
  const ref = prov && prov.papel_referencia;
  const atual = ref && m.cotacoes ? m.cotacoes[ref] : null;
  if (!cot) { area.innerHTML = `<div class="painel"><h2>Cotação</h2><p class="sub">Cotação histórica indisponível.</p></div>`; return; }
  const pares = cot.datas.map((d, i) => [d, cot.fechamento[i]]).filter((p) => p[1] != null);
  const ultimo = atual && atual.preco ? { d: atual.data, v: atual.preco } : { d: pares[pares.length - 1][0], v: pares[pares.length - 1][1] };
  const antes = (dias) => { const lim = new Date(`${ultimo.d}T12:00:00`); lim.setDate(lim.getDate() - dias); const iso = lim.toISOString().slice(0, 10);
    const p = [...pares].reverse().find(([d]) => d <= iso); return p ? p[1] : null; };
  const inicioAno = (() => { const p = [...pares].reverse().find(([d]) => d < `${ultimo.d.slice(0, 4)}-01-01`); return p ? p[1] : null; })();
  const varia = (base) => (base ? ultimo.v / base - 1 : null);
  const ult52 = pares.filter(([d]) => d >= new Date(new Date(`${ultimo.d}T12:00:00`).getTime() - 365 * 864e5).toISOString().slice(0, 10)).map((p) => p[1]);
  const vcart = (rot, v, sub) => cartao(rot, v == null ? "—" : `<span class="${classeSinal(v)}">${num(v * 100, 1)}%</span>`, sub);
  area.innerHTML = `
    <div class="grade-cartoes">
      ${cartao(`Preço ${esc(ref || "")}`, `R$ ${num(ultimo.v, 2)}`, atual ? `B3 · ${dataBR(atual.data)}` : `fechamento semanal · ${dataBR(ultimo.d)}`)}
      ${vcart("1 mês", varia(antes(30)), "variação")}
      ${vcart("No ano", varia(inicioAno), `desde o fechamento de ${Number(ultimo.d.slice(0, 4)) - 1}`)}
      ${vcart("12 meses", varia(antes(365)), "variação")}
      ${vcart("5 anos", varia(antes(5 * 365)), "variação")}
      ${cartao("Mín. / máx. 52 semanas", ult52.length ? `R$ ${num(Math.min(...ult52), 2)} / ${num(Math.max(...ult52), 2)}` : "—", "fechamentos semanais")}
    </div>
    <div class="grade"><div class="painel largo" data-info="cotacao"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Cotação semanal${ref ? ` · ${esc(ref)}` : ""}</h2>
      <div class="seletor" id="janela-cot">${[[1, "1A"], [3, "3A"], [5, "5A"], [10, "10A"]].map(([a, r]) => `<button data-a="${a}" class="${a === JANELA_COTACAO ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
      <div class="grafico alto" id="gc-cotacao"></div>
      <div class="nota">Fechamento semanal dos últimos 10 anos, sem ajuste por proventos — fonte Yahoo Finance (não oficial). Preço atual e variação do dia: B3.
        Variações calculadas sobre os fechamentos semanais, sem somar proventos.</div></div></div>`;
  const desenhar = () => {
    limparGraficos();
    grafico(document.getElementById("gc-cotacao"), { xTempo: true, eixoEsq: "preco", inicioTempo: desde(JANELA_COTACAO), deslizante: true, series: [
      { nome: "Fechamento (R$)", valores: pares, tipo: "line", cor: COR.ambar }] });
  };
  document.getElementById("janela-cot").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    JANELA_COTACAO = Number(b.dataset.a);
    document.querySelectorAll("#janela-cot button").forEach((x) => x.classList.toggle("ativo", x === b));
    desenhar();
  });
  desenhar();
}

// Aba Resultados: DRE e balanço com as contas do Excel (CVM), últimos 4 anos fechados + LTM, análise vertical ao lado.
// Enquanto a empresa não foi reprocessada com essas contas, mostra a versão resumida (desenharDreBalancoResumido).
const DRE_ABERTAS = new Set();  // aba Resultados: contas da DRE abertas ("*" = todas)
function desenharDreBalanco(emp) {
  const dm = emp.demonstracoes;
  if (!dm || !dm.dre || !dm.dre.length) return desenharDreBalancoResumido(emp);
  const mesFim = emp.mes_fim_exercicio || 12;
  const cols = dm.colunas.map((c) => (c.ltm ? `LTM ${rotuloPeriodo(c.data, "trimestral")}` : rotuloPeriodo(c.data, "anual", mesFim)));
  const mi = (x) => (x == null ? "—" : num(x / 1e6, 0));
  const av = (x, b) => (x == null || !b ? "—" : `${num((x / b) * 100, 1)}%`);
  const nivel = (c) => c.split(".").length - 1;
  const estilo = (c, tot) => (c === tot || nivel(c) === 0 ? "total" : nivel(c) === 1 ? "subtotal" : "");
  const tabela = (linhas, base, extra = []) => `<table class="tabela tabela-av">
    <tr><th style="text-align:left">R$ milhões</th>${cols.map((t) => `<th>${t}</th><th class="sub">AV</th>`).join("")}</tr>
    ${[...linhas, ...extra].map((l) => `<tr class="${l.estilo != null ? l.estilo : estilo(l.c, "")}"><td style="text-align:left;padding-left:${6 + Math.max(0, nivel(l.c || "x") - 1) * 14}px">${esc(l.r)}</td>
      ${l.v.map((x, i) => `<td>${mi(x)}</td><td class="sub">${av(x, base[i])}</td>`).join("")}</tr>`).join("")}</table>`;
  const linha = (ls, c) => (ls.find((l) => l.c === c) || { v: [] }).v;
  // DRE simples: só as linhas principais (sem abrir despesas, sem D&A/EBITDA — a D&A está embutida em custos e despesas)
  const PRINCIPAIS = ["3.01", "3.02", "3.03", "3.04", "3.05", "3.06", "3.07", "3.08", "3.11"];
  const simples = PRINCIPAIS.map((c) => dm.dre.find((l) => l.c === c)).filter(Boolean)
    .map((l) => ({ ...l, estilo: ["3.01", "3.11"].includes(l.c) ? "total" : ["3.03", "3.05", "3.07"].includes(l.c) ? "subtotal" : "" }));
  const receita = linha(dm.dre, "3.01");
  if (dm.dre_completa && dm.dre_completa.length) {
    // DRE completa em árvore: abre nas linhas principais (3.01 a 3.11 e lucro básico por ação); ▸ abre as contas de baixo
    const TOTAIS = ["3.01", "3.11"], SUBTOTAIS = ["3.03", "3.05", "3.07", "3.09"];
    const ls = dm.dre_completa, rec = linha(ls, "3.01");
    const codigos = new Set(ls.map((l) => l.c));
    const pai = (c) => { const p = c.split("."); while (p.length > 2) { p.pop(); if (codigos.has(p.join("."))) return p.join("."); } return null; };
    const temFilhos = new Set(ls.map((l) => pai(l.c)).filter(Boolean));
    const visivel = (l) => {
      if (l.c.startsWith("3.99")) return l.c.startsWith("3.99.01.") || DRE_ABERTAS.has("*");  // lucro diluído só em "Expandir"
      for (let p = pai(l.c); p; p = pai(p)) if (!DRE_ABERTAS.has(p) && !DRE_ABERTAS.has("*")) return false;
      return true;
    };
    const desenharDre = () => {
      const aberto = (c) => DRE_ABERTAS.has(c) || DRE_ABERTAS.has("*");
      document.getElementById("tab-dre-tabela").innerHTML = `<table class="tabela tabela-av">
        <tr><th style="text-align:left">R$ milhões</th>${cols.map((c) => `<th>${c}</th><th class="sub">AV</th>`).join("")}</tr>
        ${ls.filter(visivel).map((l) => `<tr class="${TOTAIS.includes(l.c) ? "total" : SUBTOTAIS.includes(l.c) ? "subtotal" : ""}${l.f ? "" : " detalhe"}">
          <td style="text-align:left;padding-left:${6 + Math.max(0, nivel(l.c) - 1) * 14}px">${temFilhos.has(l.c)
            ? `<span class="abre-conta" data-c="${l.c}" title="${aberto(l.c) ? "Fechar" : "Abrir"} as contas de baixo">${aberto(l.c) ? "▾" : "▸"} ${esc(l.r)}</span>` : esc(l.r)}</td>
          ${l.v.map((x, i) => (l.u === "acao" ? `<td>${x == null ? "—" : num(x, 2)}</td><td class="sub">—</td>` : `<td>${mi(x)}</td><td class="sub">${av(x, rec[i])}</td>`)).join("")}</tr>`).join("")}</table>`;
      document.getElementById("dre-tudo").textContent = DRE_ABERTAS.has("*") ? "Recolher" : "Expandir";
    };
    document.getElementById("tab-dre").innerHTML = `<div class="seletor" style="margin:0 0 8px"><button id="dre-tudo">Expandir</button></div>
      <div id="tab-dre-tabela"></div>
      <div class="nota">DRE completa como a empresa entregou à CVM (consolidado; individual só quando a empresa não consolida). Clique em ▸ para abrir
      as contas de baixo. Em cinza, as linhas próprias da empresa (fora do plano padronizado da CVM), com o nome usado no documento de cada ano
      (se uma linha muda de significado entre anos, aparece separada). Anos fechados: número oficial da DFP; LTM: soma dos últimos 4 trimestres.
      AV em % da receita líquida. Lucro por ação em R$ por ação, só nos anos fechados. Custos e despesas incluem a depreciação e amortização.</div>`;
    document.getElementById("tab-dre-tabela").addEventListener("click", (ev) => {
      const s = ev.target.closest(".abre-conta"); if (!s) return;
      const c = s.dataset.c;
      if (DRE_ABERTAS.has("*")) { DRE_ABERTAS.clear(); codigos.forEach((x) => temFilhos.has(x) && x !== c && DRE_ABERTAS.add(x)); }
      else if (DRE_ABERTAS.has(c)) DRE_ABERTAS.delete(c); else DRE_ABERTAS.add(c);
      desenharDre();
    });
    document.getElementById("dre-tudo").addEventListener("click", () => {
      if (DRE_ABERTAS.has("*")) DRE_ABERTAS.clear(); else DRE_ABERTAS.add("*");
      desenharDre();
    });
    desenharDre();
  } else {
    document.getElementById("tab-dre").innerHTML = tabela(simples, receita) + `<div class="nota">Linhas principais da DRE da CVM (as mesmas do Excel).
    Anos fechados: número oficial da DFP; LTM: soma dos últimos 4 trimestres. AV em % da receita líquida.
    Custos e despesas incluem a depreciação e amortização (a CVM não a separa); EBIT = resultado antes do resultado financeiro e dos tributos.</div>`;
  }
  const ativo = linha(dm.bp, "1");
  document.getElementById("tab-bp").innerHTML = tabela(dm.bp, ativo) + `<div class="nota">Mesmas contas da aba Demonstrações do Excel (padrão da CVM),
    posição no fim de cada exercício e, na coluna LTM, no último trimestre. AV em % do ativo total (igual ao passivo total). Contas zeradas em todas as datas ficam de fora.</div>`;
}

// Aba Histórico de ajustes: o que o pipeline corrigiu nos dados da empresa, o que o validador automático apontou
// (e o motivo, quando já foi examinado) e as conferências manuais contra o ITR/DFP do RI.
function desenharAjustes(emp, val) {
  const el = document.getElementById("ajustes-empresa"); if (!el) return;
  const id = emp.id, aj = emp.ajustes || [];
  const achados = ((val && val.empresas && val.empresas[id]) || {}).achados || [];
  const motivos = {};
  ((val && val.serios_conhecidos) || []).filter((c) => c.empresa === id).forEach((c) => (motivos[`${c.periodo}|${c.tipo}`] = c.motivo));
  const auds = ((val && val.auditorias) || {})[id] || [];
  const dataBr = (p) => (p && /^\d{4}-\d{2}-\d{2}$/.test(p) ? dataBR(p) : esc(p || "—"));
  const tab = (cab, linhas) => `<table class="tabela"><tr>${cab.map((c) => `<th style="text-align:left">${c}</th>`).join("")}</tr>
    ${linhas.map((l) => `<tr>${l.map((x) => `<td style="text-align:left;white-space:normal">${x}</td>`).join("")}</tr>`).join("")}</table>`;
  el.innerHTML = `
    <div class="painel" data-info="historico_ajustes"><h2>Ajustes aplicados aos dados da CVM</h2>
      ${aj.length ? `<div class="rolagem">${tab(["Período", "Ajuste", "Detalhe"], aj.map((a) => [dataBr(a.periodo), esc(a.tipo), esc(a.detalhe)]))}</div>`
        : `<p class="sub">Nenhum ajuste: os números vêm da CVM como a empresa entregou.</p>`}
      <div class="nota">Correções automáticas feitas a cada atualização para que o número fique igual ao que a empresa divulgou: escala marcada errada,
        individual no lugar de um consolidado vazio ou zerado, 4º trimestre calculado com documentos da mesma base quando há reapresentação, reenvio com
        erro descartado. Os números em si não são alterados.</div></div>
    <div class="painel" data-info="historico_ajustes"><h2>Pontos apontados pelo validador automático</h2>
      ${achados.length ? `<div class="rolagem">${tab(["Período", "Ponto", "Detalhe", "Situação"], achados.map((a) => {
        const mot = motivos[`${a.periodo}|${a.tipo}`];
        return [dataBr(a.periodo), esc(a.tipo), esc(a.detalhe), mot ? esc(mot) : "—"];
      }))}</div>` : `<p class="sub">Nenhum ponto a conferir.</p>`}
      <div class="nota">Checagens sem IA a cada atualização (receita negativa, 4º trimestre fora do padrão, balanço que não fecha, DFC que não fecha com o caixa,
        soma dos trimestres diferente do ano etc.). "Situação" traz o motivo quando o ponto já foi examinado (ex.: igual à fonte, erro da própria empresa na CVM).</div></div>
    <div class="painel" data-info="historico_ajustes"><h2>Conferências manuais com o ITR/DFP</h2>
      ${auds.length ? `<div class="rolagem">${tab(["Data", "Documento", "Resultado", "Observação"], auds.map((a) => [dataBr(a.data), esc(a.documento), esc(a.resultado), esc(a.observacao || "")]))}</div>`
        : `<p class="sub">Ainda não conferida manualmente contra o ITR/DFP publicado pela empresa.</p>`}</div>`;
}

function desenharDreBalancoResumido(emp) {
  const anual = emp.anual, ltm = emp.ltm, mesFim = emp.mes_fim_exercicio || 12;
  const cols = anual.periodos.map((p, i) => ({ v: anual, i, titulo: rotuloPeriodo(p, "anual", mesFim) })).slice(-4);
  const nl = ltm.periodos.length - 1;
  if (nl >= 0 && ltm.periodos[nl] !== anual.periodos[anual.periodos.length - 1]) cols.push({ v: ltm, i: nl, titulo: `LTM ${rotuloPeriodo(ltm.periodos[nl], "trimestral")}`, ltm: true });
  const g = (c, k) => { const x = (c.v.series[k] || [])[c.i]; return x == null || !isFinite(x) ? null : x; };
  const soma = (...xs) => (xs.some((x) => x == null) ? null : xs.reduce((a, b) => a + b, 0));
  const mi = (x) => (x == null ? "—" : num(x / 1e6, 0));
  const av = (x, base) => (x == null || !base ? "—" : `${num((x / base) * 100, 1)}%`);
  const tabela = (linhas, base, rotuloBase) => `<table class="tabela tabela-av">
    <tr><th style="text-align:left">R$ milhões</th>${cols.map((c) => `<th>${c.titulo}</th><th class="sub">AV</th>`).join("")}</tr>
    ${linhas.map(([nome, f, estilo]) => `<tr class="${estilo || ""}"><td style="text-align:left">${nome}</td>${cols.map((c) => { const x = f(c); return `<td>${mi(x)}</td><td class="sub">${av(x, base(c))}</td>`; }).join("")}</tr>`).join("")}
  </table>`;
  if (!cols.length) { ["tab-dre", "tab-bp"].forEach((id) => (document.getElementById(id).innerHTML = `<p class="sub">Sem anos fechados nem LTM disponíveis.</p>`)); return; }

  const receita = (c) => g(c, "receita"), lb = (c) => g(c, "lucro_bruto"), ebit = (c) => g(c, "ebit");
  document.getElementById("tab-dre").innerHTML = tabela([
    ["Receita líquida", receita, "total"],
    ["(−) Custos", (c) => soma(lb(c), receita(c) == null ? null : -receita(c))],
    ["Lucro bruto", lb, "subtotal"],
    ["(−) Despesas operacionais", (c) => soma(ebit(c), lb(c) == null ? null : -lb(c))],
    ["EBIT", ebit, "subtotal"],
    ["(+/−) Resultado financeiro", (c) => g(c, "res_fin")],
    ["Lucro antes do IR (LAIR)", (c) => g(c, "lair"), "subtotal"],
    ["(−) IR e CSLL", (c) => g(c, "ir")],
    ["Lucro líquido", (c) => g(c, "lucro_liquido"), "total"],
  ], receita) + `<div class="nota">Anos fechados (DFP) e últimos 12 meses (LTM). AV = análise vertical, em % da receita líquida do período.
    Custos e despesas incluem a depreciação e amortização (a CVM não a separa). Despesas operacionais incluem equivalência patrimonial e outras
    receitas/despesas operacionais. Lucro líquido consolidado, inclusive a parte dos minoritários.</div>`;

  const at = (c) => g(c, "ativo_total"), ac = (c) => g(c, "ativo_circ"), pc = (c) => g(c, "passivo_circ"), pl = (c) => g(c, "pl");
  const caixa = (c) => (g(c, "caixa") == null && g(c, "aplicacoes") == null ? null : (g(c, "caixa") || 0) + (g(c, "aplicacoes") || 0));
  const pnc = (c) => soma(at(c), pc(c) == null ? null : -pc(c), pl(c) == null ? null : -pl(c));
  document.getElementById("tab-bp").innerHTML = tabela([
    ["Caixa e aplicações financeiras", caixa],
    ["Outros ativos circulantes", (c) => soma(ac(c), caixa(c) == null ? null : -caixa(c))],
    ["Ativo circulante", ac, "subtotal"],
    ["Ativo não circulante", (c) => soma(at(c), ac(c) == null ? null : -ac(c)), "subtotal"],
    ["Ativo total", at, "total"],
    ["Empréstimos e financiamentos (CP)", (c) => g(c, "emprest_cp")],
    ["Outros passivos circulantes", (c) => soma(pc(c), g(c, "emprest_cp") == null ? null : -g(c, "emprest_cp"))],
    ["Passivo circulante", pc, "subtotal"],
    ["Empréstimos e financiamentos (LP)", (c) => g(c, "emprest_lp")],
    ["Outros passivos não circulantes", (c) => soma(pnc(c), g(c, "emprest_lp") == null ? null : -g(c, "emprest_lp"))],
    ["Passivo não circulante", pnc, "subtotal"],
    ["Patrimônio líquido", pl, "subtotal"],
    ["Passivo total + PL", at, "total"],
    ["Memória: arrendamentos (IFRS 16, CP + LP)", (c) => g(c, "arrendamentos"), "memoria"],
    ["Memória: dívida líquida (sem IFRS 16)", (c) => g(c, "divida_liquida"), "memoria"],
  ], at) + `<div class="nota">Posição no fim de cada exercício; na coluna LTM, o balanço do último trimestre. AV em % do ativo total.
    Empréstimos incluem debêntures. Os arrendamentos (IFRS 16) estão dentro dos "outros passivos" e aparecem também como memória.
    Passivo não circulante = ativo total − passivo circulante − PL (PL consolidado, com minoritários).</div>`;
}

/* ============ Macro ============ */
const JANELA_MACRO = 10;  // anos de referência dos gráficos mensais longos (balança, arrecadação); o período vem da régua do Painel
const SUBS_MACRO = [["atividade", "Crescimento"], ["inflacao", "Inflação"], ["expectativas", "Expectativas (Focus)"], ["monetaria", "Política monetária"], ["fiscal", "Política fiscal"], ["credito", "Crédito"], ["cambio", "Câmbio"], ["externo", "Setor externo"]];
const SUBS_CREDITO = [["total", "Total"], ["pj", "Pessoa jurídica"], ["pf", "Pessoa física"]];
let ABA_CREDITO = "total";
const SUBS_JUROS_OFF = [["mundo", "Mundo"], ["eua", "EUA"], ["euro", "Zona do Euro"], ["china", "China"]];
let ABA_JUROS_OFF = "mundo";
const GRUPOS_ATIVOS = { desenvolvidos: true, emergentes: true, mundo: true };  // Macro > Global
const GRUPOS_JUROS = { desenvolvidos: true, emergentes: true };  // Juros > Mundo  // botões liga/desliga Desenvolvidos / Em desenvolvimento
const NOMES_FOCUS = { selic: "Selic esperada (% a.a., fim de ano)", cambio: "Câmbio esperado (R$/US$, fim de ano)", ipca: "IPCA esperado (%)",
  administrados: "IPCA administrados esperado (%)", igpm: "IGP-M esperado (%)", pib: "PIB esperado (%)" };
// linhas do mapa de calor das revisões da semana (mediana Focus de hoje menos a de uma semana antes)
const FOCUS_CALOR = [["ipca", "IPCA"], ["selic", "Selic"], ["administrados", "Administrados"], ["igpm", "IGP-M"], ["pib", "PIB"], ["cambio", "Câmbio"]];
const MESES_FOCUS = 13;  // janela dos gráficos de linha das expectativas
let ELEICOES_FOCUS = null;  // datas do 1º e do 2º turno (dados/eleicoes.json) nos gráficos das expectativas

// valor da série Focus {datas, valores} na última data <= iso
function focusEm(f, iso) {
  let v = null;
  for (let i = 0; i < f.datas.length && f.datas[i] <= iso; i++) v = f.valores[i];
  return v;
}
// mapa de calor: revisão da semana por indicador e ano (p.p.; câmbio em R$), laranja = alta, azul = queda
function mapaCalorFocus(F) {
  const ano = new Date().getFullYear(), anos = [ano, ano + 1, ano + 2, ano + 3].map(String);
  const ult = FOCUS_CALOR.flatMap(([k]) => Object.values(F[k] || {}).map((f) => f.datas[f.datas.length - 1])).sort().pop();
  if (!ult) return `<p class="sub">Sem dados do Focus.</p>`;
  const d = new Date(`${ult}T12:00:00`); d.setDate(d.getDate() - 7);
  const antes = d.toISOString().slice(0, 10);
  const rev = (k, a) => { const f = F[k] && F[k][a]; if (!f) return null; const x = focusEm(f, ult), y = focusEm(f, antes); return x == null || y == null ? null : x - y; };
  const linhas = FOCUS_CALOR.map(([k, n]) => [k, n, anos.map((a) => rev(k, a))]);
  const maior = Math.max(0.05, ...linhas.flatMap(([, , v]) => v.filter((x) => x != null).map(Math.abs)));
  const cor = (v) => { if (v == null || Math.abs(v) < 0.005) return "#1B1E19"; const a = (0.15 + 0.85 * Math.min(Math.abs(v) / maior, 1)).toFixed(2);
    return v > 0 ? `rgba(232,93,30,${a})` : `rgba(70,120,190,${a})`; };
  const fmt = (v) => (v == null ? "—" : Math.abs(v) < 0.005 ? "0,00" : `${v > 0 ? "+" : "−"}${num(Math.abs(v), 2)}`);
  return `<div class="rolagem"><table class="tabela calor"><tr><th></th>${anos.map((a) => `<th>${a}</th>`).join("")}</tr>
    ${linhas.map(([, n, v]) => `<tr><td class="sub" style="text-align:right">${n}</td>${v.map((x) => `<td style="background:${cor(x)}">${fmt(x)}</td>`).join("")}</tr>`).join("")}</table></div>
    <div class="nota">Mediana do Focus em ${dataBR(ult)} menos a de ${dataBR(antes)} (ou o último boletim antes). Selic, IPCA, administrados, IGP-M e PIB em pontos percentuais; câmbio em R$.
    Fonte: banco de dados da 4UM (Focus), completado pela API do Banco Central nos dias depois da última exportação.</div>`;
}
const ESCOLHA_GRAFICO = {};  // opção escolhida em cada gráfico com botões (fica ao trocar de janela)
const NUCLEOS = [["nucleo_ex0", "EX0 – sem alimentos e monitorados", COR.azul], ["nucleo_ex2", "EX2 – subjacente ampla", COR.cinza],
  ["nucleo_ex3", "EX3 – serviços e industriais", COR.roxo], ["nucleo_ms", "MS – médias aparadas", COR.ciano],
  ["nucleo_dp", "DP – dupla ponderação", COR.verde], ["nucleo_p55", "P55 – percentil 55", "#C3E29B"]];

// gráficos do Focus (expectativas por ano, com o 1º e o 2º turno) no fim de cada aba de Macro
const FOCUS_DA_ABA = { atividade: ["pib"], inflacao: ["ipca", "administrados", "igpm"], monetaria: ["selic"], cambio: ["cambio"], fiscal: ["divida", "primario"] };
// aba de Macro -> tema dos gráficos do Comitê (Brasil · Panorama Local) mostrados no fim da aba
const TEMA_COMITE_MACRO = { atividade: "crescimento", inflacao: "inflacao", monetaria: "juros", fiscal: "fiscal", credito: "credito" };
// Crédito: cada gráfico do Comitê aparece só na aba dele, sem repetir entre Total, PJ e PF. Nas abas PJ e PF o
// gráfico mostra só a série daquele tomador. Ficam de fora os que a própria aba já tem (spread, concessões com
// recursos livres, comprometimento de renda das famílias, que é da aba PF).
const COMITE_CREDITO_ABA = [
  [/^Indicador de custo do crédito|^Inadimplência da carteira com recursos livres|^Financiamento do governo/, ["total"]],
  [/^IDEX|debêntures|^Financiamento das empresas/, ["pj"]],
  [/^Prazo médio das concessões/, ["pj", "pf"]],
];
const comiteNaAbaCredito = (g, aba) => {
  const regra = COMITE_CREDITO_ABA.find(([re]) => re.test(g.t));
  if (!regra || !regra[1].includes(aba)) return null;
  if (aba === "total" || !g.series) return g;
  const doTomador = new RegExp(`\\b${aba.toUpperCase()}\\b`);
  return { ...g, series: g.series.filter((s) => !/\b(PF|PJ)\b/.test(s.nome || "") || doTomador.test(s.nome || "")) };
};
let EXTRA_MACRO = {};  // dados extras de algumas abas de Macro (mapa do IPCA, componentes do PIB, modalidades de crédito)
async function paginaMacro(sub) {
  if (!SUBS_MACRO.some(([k]) => k === sub)) sub = SUBS_MACRO[0][0];
  if (sub === "expectativas" || FOCUS_DA_ABA[sub]) ELEICOES_FOCUS = await dados("dados/eleicoes.json").catch(() => null);
  const [macro, cred, ext, fis] = await Promise.all([dados("dados/macro.json"), sub === "credito" ? dados("dados/credito.json").catch(() => null) : null,
    sub === "externo" ? dados("dados/setor_externo.json").catch(() => null) : null,
    sub === "fiscal" ? dados("dados/fiscal.json").catch(() => null) : null]);
  // Setor externo: séries do BC e do Comex Stat entram no mesmo dicionário (prefixo cx_ para o Comex); valores em US$
  const S = { ...macro.series, ...((cred && cred.series) || {}), ...((fis && fis.series) || {}), ...((ext && ext.bc) || {}),
    ...(ext && ext.comex ? { cx_exportacoes: ext.comex.exportacoes, cx_importacoes: ext.comex.importacoes } : {}) }, F = macro.focus;
  if (sub === "externo") MOEDA = "US$";
  // mapa do IPCA (itens do IBGE)
  EXTRA_MACRO = { ipca: sub === "inflacao" ? await dados("dados/ipca_itens.json").catch(() => null) : null, mods: cred ? cred.modalidades : null };
  const u = (k) => ultimo(S[k]);
  const mes = (k) => (u(k).data ? `${MESES[Number(u(k).data.slice(5, 7)) - 1]}/${u(k).data.slice(2, 4)}` : "");
  const focusAno = (k) => { const a = String(new Date().getFullYear()); const f = F[k] && F[k][a]; return f ? f.valores[f.valores.length - 1] : null; };
  const cartoes = {
    inflacao: [cartao("IPCA no mês", pctPronto(u("ipca").valor), mes("ipca")), cartao("IPCA 12 meses", pctPronto(u("ipca_12m").valor), mes("ipca_12m")),
      cartao("IPCA 3m anualizado", pctPronto(u("ipca_mm3").valor), "sem ajuste sazonal"),
      cartao("Média dos núcleos 12m", pctPronto(u("nucleos_media_12m").valor), "EX0, EX3, MS, DP, P55"),
      cartao("IGP-M 12 meses", pctPronto(u("igpm_12m").valor), mes("igpm_12m")), cartao("INCC 12 meses", pctPronto(u("incc_12m").valor), mes("incc_12m"))],
    atividade: [cartao("PIB tri/tri (dessaz.)", pctPronto(u("pib_tri").valor), u("pib_tri").data ? `${Math.ceil(Number(u("pib_tri").data.slice(5, 7)) / 3)}º tri/${u("pib_tri").data.slice(0, 4)}` : ""),
      cartao("PIB 4 trimestres", pctPronto(u("pib_12m").valor), "acumulado"), cartao("PIB anual", pctPronto(u("pib_anual").valor), u("pib_anual").data ? u("pib_anual").data.slice(0, 4) : ""),
      cartao("IBC-Br m/m (dessaz.)", pctPronto(u("ibcbr_mensal").valor), mes("ibcbr_mensal")), cartao("IBC-Br 12 meses", pctPronto(u("ibcbr_12m").valor), mes("ibcbr_12m")),
      cartao("Desemprego", pctPronto(u("desemprego").valor, 1), u("desemprego").data ? `trimestre até ${mes("desemprego")}` : "")],
    monetaria: [cartao("Selic meta", pctPronto(u("selic_meta").valor), dataBR(u("selic_meta").data)), cartao("CDI", pctPronto(u("cdi").valor), dataBR(u("cdi").data)),
      cartao("Juro real ex-post", pctPronto(u("juro_real").valor), "Selic ÷ IPCA 12m")],
    cambio: [cartao("Dólar PTAX", `R$ ${num(u("usd").valor, 4)}`, dataBR(u("usd").data)), cartao("Euro PTAX", `R$ ${num(u("eur").valor, 4)}`, dataBR(u("eur").data))],
    // Política fiscal: receitas, despesas e endividamento numa página só (8 cartões-resumo)
    fiscal: cartoesFiscal(S, u, mes),
    credito: cred ? cartoesCredito(S, u, mes) : [],
    externo: ext ? cartoesExterno(S, u, mes) : [],
    expectativas: [cartao(`IPCA ${new Date().getFullYear()}`, pctPronto(focusAno("ipca")), "mediana Focus"), cartao(`Selic fim de ${new Date().getFullYear()}`, pctPronto(focusAno("selic")), "mediana Focus"),
      cartao(`Câmbio fim de ${new Date().getFullYear()}`, focusAno("cambio") ? `R$ ${num(focusAno("cambio"), 2)}` : "—", "mediana Focus"), cartao(`PIB ${new Date().getFullYear()}`, pctPronto(focusAno("pib")), "mediana Focus")],
  }[sub];
  app.innerHTML = `
    <div class="cabecalho"><div><h1>Brasil · ${SUBS_MACRO.find(([k]) => k === sub)[1]}</h1><div class="sub">Banco Central (SGS, Estatísticas Fiscais, de Crédito e do Setor Externo), Tesouro Nacional (RTN, Dívida Pública, SICONFI), Receita Federal, IBGE, FGV, Comex Stat e boletim Focus · atualizado em ${dataBR(macro.gerado_em)} · botões = janela inicial; use a roda do mouse ou a barra para ver mais</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <a class="botao" href="downloads/macro.xlsx" download>Baixar planilha de Macro</a></div></div>
    ${sub === "credito" ? `<div class="seletor seletor-editoria" id="sub-credito" style="margin:-4px 0 12px">${SUBS_CREDITO.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_CREDITO ? "ativo" : ""}">${n}</button>`).join("")}</div>
      ${cred ? "" : `<p class="sub">Estatísticas de crédito indisponíveis no momento.</p>`}` : ""}
    ${sub === "fiscal" && !fis ? `<p class="sub">Dados de arrecadação e despesas indisponíveis no momento.</p>` : ""}
    <div class="grade-cartoes">${cartoes.join("")}</div>
    <div class="grade" id="graficos-macro"></div>
    ${TEMA_COMITE_MACRO[sub] ? `<div class="grade" id="grade-comite-macro"><p class="carregando">Carregando…</p></div>` : ""}`;
  const subCred = document.getElementById("sub-credito");
  if (subCred) subCred.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_CREDITO = b.dataset.k;
    paginaMacro("credito");
  });
  desenharMacro(S, F, sub, cred, ext, fis);
}

function desenharMacro(S, F, sub, cred = null, ext = null, fis = null) {
  limparGraficos();
  // Histórico completo em todos os gráficos; os botões de janela só escolhem o início (dá para dar zoom para trás)
  const inicio = (anos) => { if (anos >= 99) return null; const d = new Date(); d.setFullYear(d.getFullYear() - anos); return d.toISOString().slice(0, 10); };
  const corte = JANELA_COMITE.ini;  // régua do Painel
  const P = (s) => (s ? s.datas.map((d, i) => [d, s.valores[i]]) : []);
  const ACUM = { "12 meses": "12m", "3 meses anualizado": "mm3" };
  const rotuloAcum = { "12m": "12 meses", mm3: "3 meses anualizado" };
  // um índice: barras com a variação do mês e linha com o acumulado escolhido no botão
  const indice = (k) => Object.fromEntries(Object.entries(ACUM).map(([rot, suf]) => [rot, { eixoEsq: "pctPronto", eixoDir: "pctPronto", series: [
    { nome: "Mensal", valores: P(S[k]), cor: COR.azul },
    { nome: rot, valores: P(S[`${k}_${suf}`]), tipo: "line", eixo: "dir", cor: suf === "12m" ? COR.vermelho : COR.ambar }] }]));
  const comparativo = Object.fromEntries(Object.entries(ACUM).map(([rot, suf]) => [rot, { eixoEsq: "pctPronto", series: [
    { nome: `IPCA ${rotuloAcum[suf]}`, valores: P(S[`ipca_${suf}`]), tipo: "line", cor: COR.vermelho },
    { nome: `IGP-M ${rotuloAcum[suf]}`, valores: P(S[`igpm_${suf}`]), tipo: "line", cor: COR.azul },
    { nome: `INCC-DI ${rotuloAcum[suf]}`, valores: P(S[`incc_${suf}`]), tipo: "line", cor: COR.verde }] }]));
  const nucleos = Object.fromEntries(Object.entries(ACUM).map(([rot, suf]) => [rot, { eixoEsq: "pctPronto", series: [
    { nome: "Média dos 5 núcleos", valores: P(S[`nucleos_media_${suf}`]), tipo: "line", cor: COR.ambar },
    ...NUCLEOS.map(([k, n, c]) => ({ nome: n, valores: P(S[`${k}_${suf}`]), tipo: "line", cor: c })),
    { nome: "IPCA cheio", valores: P(S[`ipca_${suf}`]), tipo: "line", cor: COR.vermelho, tracejado: true }] }]));
  const anos = S.pib_anual ? S.pib_anual.datas.map((d) => d.slice(0, 4)) : [];
  const nominal = S.pib_nominal ? Object.fromEntries(S.pib_nominal.datas.map((d, i) => [d.slice(0, 4), S.pib_nominal.valores[i]])) : {};
  // Setor externo: valores em US$ milhões (BC e Comex Stat); 12 meses = soma móvel dos últimos 12 meses
  const MU = (s) => P(s).map(([d, v]) => [d, v == null ? null : v * 1e6]);
  const soma12 = (s) => { const p = P(s); return p.map(([d], i) => [d, i >= 11 ? p.slice(i - 11, i + 1).reduce((a, x) => a + (x[1] || 0), 0) * 1e6 : null]).filter((x) => x[1] != null); };
  const defsExterno = () => {
    const C = ext.comex || {}, prod = C.produtos || {}, dest = C.destinos || {};
    const grupoProd = (cods) => ({ eixoEsq: "reais", series: cods.filter((c) => prod[c]).map((c, j) => ({ nome: prod[c].nome, valores: soma12(prod[c]), tipo: "line", cor: PALETA_GRAF[j] })) });
    const saldo = C.exportacoes && C.importacoes ? P(C.exportacoes).map(([d, v], i) => [d, (v - (C.importacoes.valores[i] || 0)) * 1e6]) : [];
    return [
      { t: "Transações correntes e investimento direto (12 meses, % do PIB)", info: "externo_tc", op: { eixoEsq: "pctPronto", series: [
        { nome: "Transações correntes", valores: P(S.tc_pib), tipo: "line", cor: COR.vermelho },
        { nome: "Investimento direto no país (IDP)", valores: P(S.idp_pib), tipo: "line", cor: COR.verde }] } },
      { t: "Balança comercial — mensal (Comex Stat)", info: "externo_balanca", op: { eixoEsq: "reais", inicio: inicio(Math.min(JANELA_MACRO, 5)), series: [
        { nome: "Exportações", valores: MU(C.exportacoes), cor: COR.verde }, { nome: "Importações", valores: MU(C.importacoes), cor: COR.vermelho },
        { nome: "Saldo", valores: saldo, tipo: "line", cor: COR.ambar }] } },
      { t: "Exportações por produto — acumulado em 12 meses", info: "externo_produtos", largo: true, alt: {
        "Minerais e energia": grupoProd(["2709", "2601", "2710", "7207"]), "Grãos": grupoProd(["1201", "2304", "1005", "5201"]),
        "Proteínas e alimentos": grupoProd(["0202", "0207", "1701", "0901"]), "Celulose e aviões": grupoProd(["4703", "8802"]) } },
      { t: "Exportações por destino — acumulado em 12 meses", info: "externo_destinos", op: { eixoEsq: "reais", series:
        ["China", "União Europeia", "Estados Unidos", "Argentina"].filter((p) => dest[p]).map((p, j) => ({ nome: p, valores: soma12(dest[p]), tipo: "line", cor: [COR.vermelho, COR.azul, COR.verde, COR.ciano][j] })) } },
      { t: "Investimento estrangeiro em carteira — acumulado em 12 meses", info: "externo_carteira", op: { eixoEsq: "reais", series: [
        { nome: "Ações", valores: soma12(S.carteira_acoes), cor: COR.azul, pilha: "c" },
        { nome: "Títulos de dívida", valores: soma12(S.carteira_titulos), cor: COR.roxo, pilha: "c" },
        { nome: "Total em carteira", valores: soma12(S.carteira_mensal), tipo: "line", cor: COR.ambar }] } },
      { t: "Investimento direto no país (IDP)", info: "externo_tc", op: { eixoEsq: "reais", eixoDir: "reais", series: [
        { nome: "No mês", valores: MU(S.idp_mensal), cor: COR.verde }, { nome: "12 meses (eixo direito)", valores: soma12(S.idp_mensal), tipo: "line", eixo: "dir", cor: COR.ambar }] } },
      { t: "Reservas internacionais (conceito liquidez)", info: "externo_reservas", op: { eixoEsq: "reais", series: [
        { nome: "Reservas no fim do mês", valores: MU(S.reservas), tipo: "line", cor: COR.verde }] } },
    ];
  };
  // Crédito (Banco Central): saldos e concessões vêm em R$ milhões
  const M = (s) => P(s).map(([d, v]) => [d, v == null ? null : v * 1e6]);
  // Selic meta vigente no fim de cada mês da série de referência (a Selic guarda só as datas de mudança)
  const selicNoMes = (ref) => {
    if (!ref || !S.selic_meta) return [];
    const mud = P(S.selic_meta);
    return ref.datas.map((d) => { const fim = `${d.slice(0, 7)}-31`; let v = null; for (const [x, y] of mud) { if (x <= fim) v = y; else break; } return [d, v]; });
  };
  // barras somadas: cada parte nas datas da série de referência (vazio onde a parte não tem dado), em R$
  const naRef = (ref, chave) => {
    if (!ref || !S[chave]) return [];
    const m = Object.fromEntries(P(S[chave]));
    return ref.datas.map((d) => [d, m[d] == null ? null : m[d] * 1e6]);
  };
  const defsCredito = (g) => {
    const x = g === "total" ? "" : `_${g}`;            // sufixo das chaves: saldo_pj, taxa_pf...
    const k = (base) => (g === "total" ? `${base}_total` : `${base}_${g}`);
    const quem = { total: "", pj: " · pessoa jurídica", pf: " · pessoa física" }[g];
    const refConc = S[`${k("conc")}_sa`];
    const lista = [
      ...(g === "total" ? [{ t: "Para onde vai o crédito: saldo por cliente, tipo de recurso e modalidade", info: "credito_fluxo", largo: true, topo: true,
        altura: 680, fluxo: (el, modo) => fluxoCredito(el, S, modo), alt: { "R$ bilhões": "bi", "% do total": "pct" } }] : []),
      ...(EXTRA_MACRO.mods ? [{ t: `Juros × inadimplência por modalidade${quem}`, info: "credito_bolhas", largo: true, altura: 540,
        fluxo: (el) => bolhasCredito(el, S, EXTRA_MACRO.mods, g) }] : []),
      { t: `Saldo da carteira de crédito${quem}`, info: "credito_saldo", op: { eixoEsq: "reais", eixoDir: "pctPronto", series: [
        { nome: "Recursos livres", valores: M(S[g === "total" ? "saldo_livres" : `saldo${x}_livres`]), cor: COR.azul, pilha: "saldo" },
        { nome: "Recursos direcionados", valores: M(S[g === "total" ? "saldo_dir" : `saldo${x}_dir`]), cor: COR.roxo, pilha: "saldo" },
        { nome: "Crescimento em 12 meses", valores: P(S[`${k("saldo")}_12m`]), tipo: "line", eixo: "dir", cor: COR.ambar }] } },
      { t: `Crédito em % do PIB${quem}`, info: "credito_pib", op: { eixoEsq: "pctPronto", series: [
        { nome: "Total", valores: P(S[k("pib")]), tipo: "line", cor: COR.ambar },
        { nome: "Recursos livres", valores: P(S[g === "total" ? "pib_livres" : `pib${x}_livres`]), tipo: "line", cor: COR.azul },
        { nome: "Recursos direcionados", valores: P(S[g === "total" ? "pib_dir" : `pib${x}_dir`]), tipo: "line", cor: COR.roxo }] } },
      { t: `Concessões (crédito novo no mês, dessazonalizado)${quem}`, info: "credito_concessoes", alt: {
        "Segmentado": { eixoEsq: "reais", series: [
          { nome: "Recursos livres", valores: naRef(refConc, g === "total" ? "conc_livres_sa" : `conc${x}_livres_sa`), cor: COR.azul, pilha: "conc" },
          { nome: "Recursos direcionados", valores: naRef(refConc, g === "total" ? "conc_dir_sa" : `conc${x}_dir_sa`), cor: COR.roxo, pilha: "conc" }] },
        "Total": { eixoEsq: "reais", series: [{ nome: "Total", valores: M(refConc), cor: COR.ambar }] } } },
      { t: `Juros, spread e custo do crédito${quem}`, info: "credito_juros", op: { eixoEsq: "pctPronto", series: [
        { nome: "Taxa média (crédito novo)", valores: P(S[k("taxa")]), tipo: "line", cor: COR.ambar },
        { nome: "Taxa — livres", valores: P(S[g === "total" ? "taxa_livres" : `taxa${x}_livres`]), tipo: "line", cor: COR.azul },
        { nome: "Taxa — direcionados", valores: P(S[g === "total" ? "taxa_dir" : `taxa${x}_dir`]), tipo: "line", cor: COR.roxo },
        { nome: "Spread (p.p.)", valores: P(S[k("spread")]), tipo: "line", cor: COR.vermelho },
        { nome: "ICC (custo da carteira)", valores: P(S[k("icc")]), tipo: "line", cor: COR.verde },
        { nome: "Selic meta (fim do mês)", valores: selicNoMes(S[k("taxa")]), tipo: "line", cor: COR.cinza, tracejado: true }] } },
      { t: `Inadimplência e atrasos${quem}`, info: "credito_inadimplencia", op: { eixoEsq: "pctPronto", series: [
        { nome: "Inadimplência (> 90 dias)", valores: P(S[k("inad")]), tipo: "line", cor: COR.vermelho },
        { nome: "Inadimplência — livres", valores: P(S[g === "total" ? "inad_livres" : `inad${x}_livres`]), tipo: "line", cor: COR.azul },
        { nome: "Inadimplência — direcionados", valores: P(S[g === "total" ? "inad_dir" : `inad${x}_dir`]), tipo: "line", cor: COR.roxo },
        { nome: "Atraso de 15 a 90 dias", valores: P(S[k("atraso")]), tipo: "line", cor: COR.ambar, tracejado: true }] } },
    ];
    if (g === "total") {
      lista.push({ t: "Pessoa física × pessoa jurídica: saldo", info: "credito_pfpj", op: { eixoEsq: "reais", series: [
        { nome: "Pessoa física", valores: naRef(S.saldo_total, "saldo_pf"), cor: COR.verde, pilha: "pfpj" },
        { nome: "Pessoa jurídica", valores: naRef(S.saldo_total, "saldo_pj"), cor: COR.azul, pilha: "pfpj" }] } });
      return lista;
    }
    lista.push({ t: `Prazo médio da carteira (meses)${quem}`, info: "credito_prazo", op: { eixoEsq: "numero", series: [
      { nome: "Total", valores: P(S[`prazo${x}`]), tipo: "line", cor: COR.ambar },
      { nome: "Recursos livres", valores: P(S[`prazo${x}_livres`]), tipo: "line", cor: COR.azul },
      { nome: "Recursos direcionados", valores: P(S[`prazo${x}_dir`]), tipo: "line", cor: COR.roxo }] } });
    if (g === "pf") {
      lista.push({ t: "Endividamento das famílias (% da renda de 12 meses)", info: "credito_familias",
        subt: "Quanto as famílias devem no total (saldo da dívida ÷ renda dos últimos 12 meses)", op: { eixoEsq: "pctPronto", series: [
        { nome: "Endividamento total", valores: P(S.endiv), tipo: "line", cor: COR.ambar },
        { nome: "Sem crédito habitacional", valores: P(S.endiv_sem_hab), tipo: "line", cor: COR.azul }] } });
      lista.push({ t: "Comprometimento de renda com dívidas (% da renda mensal, dessaz.)", info: "credito_familias",
        subt: "Quanto da renda vai todo mês para pagar dívidas (juros + amortização ÷ renda do mês)", op: { eixoEsq: "pctPronto", series: [
        { nome: "Serviço da dívida (juros + amortização)", valores: P(S.compr), tipo: "line", cor: COR.ambar },
        { nome: "Juros", valores: P(S.compr_juros), cor: COR.vermelho, pilha: "c" },
        { nome: "Amortização", valores: P(S.compr_amort), cor: COR.azul, pilha: "c" }] } });
    }
    // Modalidades: um gráfico com botões; saldo em barras somadas (uma parte por modalidade), juros e inadimplência em linhas
    const mods = ((cred && cred.modalidades) || {})[g] || [];
    // nas barras somadas fica de fora o que já está dentro de outra modalidade (o rotativo faz parte do cartão total)
    const PARTE_DE_OUTRA = new Set(["cartao_rotativo"]);
    const porMod = (campo, conv) => ({ eixoEsq: campo === "saldo" ? "reais" : "pctPronto", series: mods.map((m, j) => [m, j]).filter(([m]) => campo !== "saldo" || !PARTE_DE_OUTRA.has(m.k)).map(([m, j]) => (campo === "saldo"
      ? { nome: m.nome, valores: naRef(S[k("saldo")], `mod_${g}_${m.k}_saldo`), cor: PALETA_GRAF[j % PALETA_GRAF.length], pilha: "mod" }
      : { nome: m.nome, valores: conv(S[`mod_${g}_${m.k}_${campo}`]), tipo: "line", cor: PALETA_GRAF[j % PALETA_GRAF.length] })) });
    lista.push({ t: `Modalidades${quem}`, info: "credito_modalidades", largo: true, alt: {
      "Saldo": porMod("saldo", M), "Taxa de juros": porMod("taxa", P), "Inadimplência": porMod("inad", P) } });
    return lista;
  };
  // contas públicas: NFSP com sinal invertido (resultado: superávit positivo) e soma de indexadores pequenos
  const neg = (s) => P(s).map(([d, v]) => [d, v == null ? null : -v]);
  // soma de séries nas datas de uma série de referência (empilhamento precisa das mesmas datas em todas)
  const alinhar = (ref, ks) => {
    if (!ref) return [];
    const mapas = ks.map((k) => Object.fromEntries(P(S[k])));
    return ref.datas.map((d) => [d, Math.round(mapas.reduce((a, m) => a + (m[d] || 0), 0) * 100) / 100]);
  };
  const soma = (ks) => {
    const base = S[ks[0]]; if (!base) return [];
    const mapas = ks.map((k) => Object.fromEntries(P(S[k])));
    return base.datas.map((d) => [d, Math.round(mapas.reduce((a, m) => a + (m[d] || 0), 0) * 100) / 100]);
  };
  // ---------- Política fiscal (Tesouro/RTN, Receita Federal, Tesouro Transparente, SICONFI) ----------
  // barras somadas em % (sem conversão de unidade), alinhadas às datas da série de referência
  const naRefPct = (ref, chave) => {
    if (!ref || !S[chave]) return [];
    const m = Object.fromEntries(P(S[chave]));
    return ref.datas.map((d) => [d, m[d] == null ? null : m[d]]);
  };
  const pilhaR = (ref, partes, pilha, suf = "") => partes.map(([k, nome], j) => ({ nome, valores: naRef(S[ref], `${k}${suf}`),
    cor: PALETA_GRAF[j % PALETA_GRAF.length], pilha }));
  const pilhaPct = (ref, partes, pilha, suf) => partes.map(([k, nome], j) => ({ nome, valores: naRefPct(S[ref], `${k}${suf}`),
    cor: PALETA_GRAF[j % PALETA_GRAF.length], pilha }));
  const TRIBUTOS_GR = [["arr_ir", "Imposto de Renda"], ["arr_previdencia", "Previdência (RGPS)"], ["arr_cofins", "Cofins"],
    ["arr_pis", "PIS/Pasep"], ["arr_csll", "CSLL"], ["arr_ipi", "IPI"], ["arr_comercio", "Importação e exportação"], ["arr_iof", "IOF"],
    ["arr_outros_orgaos", "Administradas por outros órgãos"], ["arr_outros", "Demais"]];
  const NAO_ADM = [["rtn_concessoes", "Concessões e permissões"], ["rtn_dividendos", "Dividendos de estatais"],
    ["rtn_recursos_naturais", "Royalties e participações (recursos naturais)"], ["rtn_nao_adm_demais", "Demais"]];
  const DIVIDENDOS = [["rtn_div_petrobras", "Petrobras"], ["rtn_div_bndes", "BNDES"], ["rtn_div_bb", "Banco do Brasil"],
    ["rtn_div_caixa", "Caixa"], ["rtn_div_eletrobras", "Eletrobras"], ["rtn_div_demais", "Demais empresas"]];
  const GRUPOS_DESPESA = [["rtn_previdencia", "Benefícios previdenciários"], ["rtn_pessoal", "Pessoal e encargos"],
    ["rtn_outras_obrig", "Outras obrigatórias"], ["rtn_controle_fluxo", "Obrigatórias com controle de fluxo"],
    ["rtn_discricionarias", "Discricionárias do Executivo"]];
  // Receitas e despesas na mesma aba: os gráficos se separam nos subtópicos "Receitas", "Despesas" e "Resultado"
  const defsFiscal = () => [
    ...[
      // abre a página: o caminho do dinheiro (arrecadação → repasses → receita líquida → despesa), sem juros da dívida
      ...(S.rtn_receita_total_12m && S.rtn_despesa_total_12m ? [{ t: "Caminho do dinheiro do Governo Central — 12 meses", info: "fiscal_fluxo",
        largo: true, topo: true, altura: 600, fluxo: (el, modo) => fluxoFiscal(el, S, modo), alt: { "R$ bilhões": "bi", "% do PIB": "pib" } }] : []),
      // linha 1: arrecadação por tributo (um seletor: 12 meses, 12 meses a preços de hoje, mensal) | receita do Governo Central
      { t: "Arrecadação federal por tributo", info: "fiscal_arrecadacao", alt: {
        "12 meses — % do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: pilhaPct("arr_total_12m_pib", TRIBUTOS_GR, "arrp", "_12m_pib") },
        "12 meses": { eixoEsq: "reais", series: pilhaR("arr_total_12m", TRIBUTOS_GR, "arr", "_12m") },
        "12 meses a preços de hoje": { eixoEsq: "reais", series: pilhaR("arr_total_12m_real", TRIBUTOS_GR, "arr", "_12m_real") },
        "Mensal": { eixoEsq: "reais", inicio: inicio(Math.min(JANELA_MACRO, 3)), series: pilhaR("arr_total", TRIBUTOS_GR, "arrm") } } },
      { t: "Receita do Governo Central e transferências — 12 meses", info: "fiscal_receitas_rtn", alt: {
        "% do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: pilhaPct("rtn_receita_total_12m_pib", [["rtn_receita_liquida", "Receita líquida do Governo Central"],
          ["rtn_transferencias", "Transferências a estados e municípios"]], "recp", "_12m_pib") },
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_receita_total_12m", [["rtn_receita_liquida", "Receita líquida do Governo Central"],
          ["rtn_transferencias", "Transferências a estados e municípios"]], "rec", "_12m") } } },
      // linha 2: receitas não administradas | dividendos de estatais
      { t: "Receitas não administradas — 12 meses", info: "fiscal_nao_administradas", alt: {
        "% do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: pilhaPct("rtn_receita_nao_adm_12m_pib", NAO_ADM, "nap", "_12m_pib") },
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_receita_nao_adm_12m", NAO_ADM, "na", "_12m") } } },
      { t: "Dividendos de estatais pagos à União — 12 meses", info: "fiscal_dividendos", alt: {
        "% do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: pilhaPct("rtn_dividendos_12m_pib", DIVIDENDOS, "divp", "_12m_pib") },
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_dividendos_12m", DIVIDENDOS, "div", "_12m") } } },
      { t: "Arrecadação federal: % do PIB e crescimento real (12 meses)", info: "fiscal_arrecadacao_pib", largo: true, op: { eixoEsq: "pctPronto", eixoDir: "pctPronto", series: [
        { nome: "% do PIB", valores: P(S.arr_total_12m_pib), tipo: "line", cor: COR.ambar },
        { nome: "Crescimento real em 12 meses (eixo direito)", valores: P(S.arr_total_cresc_real), tipo: "line", eixo: "dir", cor: COR.verde }] } },
    ],
    ...[  // despesas
      { t: "Despesa total do Governo Central por grupo — 12 meses", info: "fiscal_despesa_grupos", largo: true, alt: {
        "% do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: pilhaPct("rtn_despesa_total_12m_pib", GRUPOS_DESPESA, "desp", "_12m_pib") },
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_despesa_total_12m", GRUPOS_DESPESA, "desp", "_12m") } } },
      { t: "Receita líquida, despesa e resultado primário do Governo Central — 12 meses (% do PIB)", info: "fiscal_resultado_central", op: {
        eixoEsq: "pctPronto", eixoDir: "pctPronto", series: [
          { nome: "Receita líquida", valores: P(S.rtn_receita_liquida_12m_pib), tipo: "line", cor: COR.azul },
          { nome: "Despesa total", valores: P(S.rtn_despesa_total_12m_pib), tipo: "line", cor: COR.vermelho },
          { nome: "Resultado primário (eixo direito)", valores: P(S.rtn_resultado_central_12m_pib), eixo: "dir", cor: COR.verde }] } },
      { t: "Resultado primário do Governo Central por órgão — 12 meses", info: "fiscal_resultado_orgaos", op: { eixoEsq: "reais", series: [
        ...pilhaR("rtn_resultado_central_12m", [["rtn_resultado_tesouro", "Tesouro Nacional"], ["rtn_resultado_previdencia", "Previdência Social"],
          ["rtn_resultado_bcb", "Banco Central"]], "res", "_12m"),
        { nome: "Total do Governo Central", valores: M(S.rtn_resultado_central_12m), tipo: "line", cor: COR.ambar }] } },
      { t: "Despesas discricionárias do Poder Executivo por área — 12 meses", info: "fiscal_discricionarias", alt: {
        "% do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: pilhaPct("rtn_discricionarias_12m_pib", [["rtn_disc_saude", "Saúde"], ["rtn_disc_educacao", "Educação"], ["rtn_disc_defesa", "Defesa"],
          ["rtn_disc_transporte", "Transporte"], ["rtn_disc_administracao", "Administração"], ["rtn_disc_ciencia", "Ciência e tecnologia"],
          ["rtn_disc_seguranca", "Segurança pública"], ["rtn_disc_assistencia", "Assistência social"], ["rtn_disc_demais", "Demais"]], "discp", "_12m_pib") },
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_discricionarias_12m", [["rtn_disc_saude", "Saúde"], ["rtn_disc_educacao", "Educação"], ["rtn_disc_defesa", "Defesa"],
          ["rtn_disc_transporte", "Transporte"], ["rtn_disc_administracao", "Administração"], ["rtn_disc_ciencia", "Ciência e tecnologia"],
          ["rtn_disc_seguranca", "Segurança pública"], ["rtn_disc_assistencia", "Assistência social"], ["rtn_disc_demais", "Demais"]], "disc", "_12m") } } },
      { t: "Outras despesas obrigatórias — 12 meses", info: "fiscal_obrigatorias", alt: {
        "% do PIB": { eixoEsq: "pctPronto", series: pilhaPct("rtn_outras_obrig_12m_pib", [["rtn_obr_bpc", "BPC (LOAS/RMV)"], ["rtn_obr_abono", "Abono e seguro-desemprego"],
          ["rtn_obr_sentencas", "Sentenças judiciais e precatórios"], ["rtn_obr_fundeb", "Fundeb"], ["rtn_obr_subsidios", "Subsídios e subvenções"],
          ["rtn_obr_creditos", "Créditos extraordinários"], ["rtn_obr_compensacao", "Compensação da desoneração da folha"],
          ["rtn_obr_demais", "Demais"]], "obrp", "_12m_pib") },
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_outras_obrig_12m", [["rtn_obr_bpc", "BPC (LOAS/RMV)"], ["rtn_obr_abono", "Abono e seguro-desemprego"],
          ["rtn_obr_sentencas", "Sentenças judiciais e precatórios"], ["rtn_obr_fundeb", "Fundeb"], ["rtn_obr_subsidios", "Subsídios e subvenções"],
          ["rtn_obr_creditos", "Créditos extraordinários"], ["rtn_obr_compensacao", "Compensação da desoneração da folha"],
          ["rtn_obr_demais", "Demais"]], "obr", "_12m") } } },
      { t: "Obrigatórias com controle de fluxo — 12 meses", info: "fiscal_controle_fluxo", alt: {
        "% do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: pilhaPct("rtn_controle_fluxo_12m_pib", [["rtn_cf_bolsa", "Bolsa Família"], ["rtn_cf_saude", "Saúde"], ["rtn_cf_educacao", "Educação"],
          ["rtn_cf_demais", "Demais"]], "cfp", "_12m_pib") },
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_controle_fluxo_12m", [["rtn_cf_bolsa", "Bolsa Família"], ["rtn_cf_saude", "Saúde"], ["rtn_cf_educacao", "Educação"],
          ["rtn_cf_demais", "Demais"]], "cf", "_12m") } } },
      { t: "Investimento do governo federal — 12 meses", info: "fiscal_investimento", alt: {
        "% do PIB": { eixoEsq: "pctPronto", limitesEsq: [0], series: [{ nome: "Investimento (12 meses)", valores: P(S.rtn_investimento_12m_pib), cor: COR.azul }] },
        "R$": { eixoEsq: "reais", series: [{ nome: "Investimento (12 meses)", valores: M(S.rtn_investimento_12m), cor: COR.azul }] } } },
    ]];
  // Endividamento: gráficos do Banco Central que já existiam + dívida por esfera, Dívida Pública Federal e Tesouro Direto
  const defsEndividamento = (bc) => {
    const [divida, resultado, esferas, prazo, dmf] = bc;
    const V = (fis && fis.vencimentos_dpf) || null;
    const IDX = [["dpf_selic", "Selic (LFT)"], ["dpf_pre", "Prefixado (LTN e NTN-F)"], ["dpf_ipca", "IPCA (NTN-B)"], ["dpf_igpm", "IGP-M (NTN-C)"],
      ["dpf_cambio", "Câmbio (dívida externa)"], ["dpf_demais", "Demais"]];
    const parteDpf = (k) => (S.dpf_total ? S.dpf_total.datas.map((d, i) => { const m = Object.fromEntries(P(S[k])); return [d, m[d] == null ? null : m[d] / S.dpf_total.valores[i] * 100]; }) : []);
    const estados = ((fis && fis.estados) || []).slice(0, 6);
    return [
      divida,
      { t: "Dívida líquida do setor público por esfera (% do PIB)", info: "fiscal_dlsp_esferas", op: { eixoEsq: "pctPronto", series: [
        ...[["dlsp_federal", "Governo Federal e Banco Central"], ["dlsp_estados", "Estados"], ["dlsp_municipios", "Municípios"], ["dlsp_estatais", "Estatais"]]
          .map(([k, nome], j) => ({ nome, valores: alinhar(S.dlsp, [k]), cor: [COR.azul, COR.roxo, COR.ciano, COR.cinza][j], pilha: "dlsp" })),
        { nome: "Total (DLSP)", valores: P(S.dlsp), tipo: "line", cor: COR.ambar }] } },
      resultado, esferas,
      ...(S.dpf_total ? [{ t: "Dívida Pública Federal em mercado por indexador (Tesouro)", info: "fiscal_dpf", largo: true, alt: {
        "R$": { eixoEsq: "reais", series: pilhaR("dpf_total", IDX, "dpf") },
        "% do estoque": { eixoEsq: "pctPronto", limitesEsq: [0, 100], series: IDX.map(([k, nome], j) => ({ nome, valores: parteDpf(k), cor: PALETA_GRAF[j], pilha: "dpfp" })) } } }] : []),
      ...(V ? [{ t: `Vencimentos da Dívida Pública Federal em mercado, por ano · posição de ${mesAno(V.data)}`, info: "fiscal_dpf_vencimentos", op: {
        xTempo: false, rotulos: [...V.anos, "Depois"], eixoEsq: "reais", janela: 30, series: [
          { nome: "A vencer", valores: [...V.valores, V.depois].map((v) => v * 1e6), cor: COR.azul }] } }] : []),
      ...(S.dpf_vence_12m ? [{ t: "Parcela da Dívida Pública Federal que vence em 12 meses", info: "fiscal_dpf_12m", op: { eixoEsq: "pctPronto", series: [
        { nome: "Vence em até 12 meses", valores: P(S.dpf_vence_12m), tipo: "line", cor: COR.vermelho }] } }] : []),
      // composição por indexador ao lado do prazo médio (composição primeiro)
      { ...dmf, largo: false }, prazo,
      ...(S.td_total ? [{ t: "Tesouro Direto — estoque por tipo de título", info: "fiscal_tesouro_direto", op: { eixoEsq: "reais", series: pilhaR("td_total",
        [["td_selic", "Tesouro Selic"], ["td_ipca", "Tesouro IPCA+"], ["td_prefixado", "Tesouro Prefixado"], ["td_renda", "Tesouro Renda+"],
          ["td_educa", "Tesouro Educa+"], ["td_igpm", "Tesouro IGP-M+"], ["td_outros", "Outros"]], "td") } }] : []),
      ...(estados.length ? [{ t: "Dívida consolidada líquida dos estados mais endividados (% da receita corrente líquida)", info: "fiscal_estados", largo: true, op: {
        eixoEsq: "pctPronto", series: estados.map((e, j) => ({ nome: e.nome, tipo: "line", cor: PALETA_GRAF[j],
          valores: e.historico.datas.map((d, i) => [d, e.historico.dcl_rcl[i]]) })) } }] : []),
    ];
  };
  // cada item: { t: título, info, op: opções do gráfico | alt: { rótulo do botão: opções }, largo, focus }
  const defs = {
    inflacao: [
      ...(EXTRA_MACRO.ipca && EXTRA_MACRO.ipca.grupos ? [{ t: "Mapa do IPCA: peso e variação de cada item", info: "ipca_mapa", largo: true, topo: true,
        altura: 600, fluxo: (el, modo) => mapaIpca(el, EXTRA_MACRO.ipca, modo), alt: { "12 meses": "m12", "No mês": "mes" } }] : []),
      { t: "Inflação: IPCA, IGP-M e INCC", info: "ipca", alt: comparativo, largo: true },
      { t: "IPCA", info: "ipca", alt: indice("ipca") },
      { t: "Núcleos do IPCA", info: "nucleos", alt: nucleos },
      { t: "IGP-M", info: "igpm", alt: indice("igpm") },
      { t: "INCC-DI (custo da construção)", info: "incc", alt: indice("incc") },
    ],
    atividade: [
      // linha 1: PIB anual inteiro; linha 2: IBC-Br | PIB trimestral; linha 3: desemprego inteiro
      { t: "PIB anual (anos fechados)", info: "pib_anual", largo: true, op: { xTempo: false, rotulos: anos, eixoEsq: "reais", eixoDir: "pctPronto", janela: 30, series: [
        { nome: "PIB nominal (R$ correntes)", valores: anos.map((a) => nominal[a] ?? null), cor: COR.azul },
        { nome: "Crescimento real", valores: S.pib_anual ? S.pib_anual.valores : [], tipo: "line", eixo: "dir", cor: COR.ambar }] } },
      { t: "IBC-Br (prévia mensal do PIB)", info: "ibcbr", op: { series: [{ nome: "Mensal (dessaz., m/m)", valores: P(S.ibcbr_mensal), cor: COR.azul }, { nome: "Acumulado em 12 meses", valores: P(S.ibcbr_12m), tipo: "line", eixo: "dir", cor: COR.ambar }], eixoEsq: "pctPronto", eixoDir: "pctPronto", inicio: inicio(Math.min(JANELA_MACRO, 3)) } },
      { t: "PIB trimestral", info: "pib_tri", op: { series: [{ nome: "Trimestral (dessaz., tri/tri)", valores: P(S.pib_tri), cor: COR.azul }, { nome: "Acumulado em 4 trimestres", valores: P(S.pib_12m), tipo: "line", eixo: "dir", cor: COR.ambar }], eixoEsq: "pctPronto", eixoDir: "pctPronto" } },
      { t: "Desemprego (PNAD Contínua, trimestre móvel)", info: "desemprego_br", largo: true, op: { eixoEsq: "pctPronto", series: [
        { nome: "Taxa de desocupação", valores: P(S.desemprego), tipo: "line", cor: COR.vermelho }] } },
    ],
    monetaria: [
      { t: "Selic meta, CDI e IPCA 12 meses", info: "selic", largo: true, op: { series: [{ nome: "Selic meta", valores: P(S.selic_meta), tipo: "line", cor: COR.ambar }, { nome: "CDI", valores: P(S.cdi), tipo: "line", cor: COR.ciano }, { nome: "IPCA 12m", valores: P(S.ipca_12m), tipo: "line", cor: COR.vermelho }, { nome: "Média dos núcleos 12m", valores: P(S.nucleos_media_12m), tipo: "line", cor: COR.roxo, tracejado: true }], eixoEsq: "pctPronto", degrau: true } },
      { t: "Juro real ex-post (Selic ÷ IPCA 12m)", info: "juro_real", largo: true, op: { series: [{ nome: "Juro real", valores: P(S.juro_real), tipo: "line", cor: COR.verde }], eixoEsq: "pctPronto" } },
    ],
    credito: cred ? defsCredito(ABA_CREDITO) : [],
    externo: ext ? defsExterno() : [],
    fiscal: [...defsFiscal(), ...defsEndividamento([
      { t: "Dívida pública (% do PIB): bruta e líquida", info: "fiscal_divida", op: { eixoEsq: "pctPronto", series: [
        { nome: "Dívida bruta do governo geral (DBGG)", valores: P(S.dbgg), tipo: "line", cor: COR.vermelho },
        { nome: "Dívida líquida do setor público (DLSP)", valores: P(S.dlsp), tipo: "line", cor: COR.azul }] } },
      { t: "Resultado do setor público em 12 meses (% do PIB)", info: "fiscal_resultado", op: { eixoEsq: "pctPronto", series: [
        { nome: "Resultado primário", valores: neg(S.nfsp_primario), cor: COR.verde },
        { nome: "Juros nominais", valores: neg(S.nfsp_juros), tipo: "line", cor: COR.ambar },
        { nome: "Resultado nominal", valores: neg(S.nfsp_nominal), tipo: "line", cor: COR.vermelho }] } },
      { t: "Resultado primário por esfera em 12 meses (% do PIB)", info: "fiscal_esferas", op: { eixoEsq: "pctPronto", series: [
        // barras empilhadas precisam das mesmas datas: todas alinhadas pelo total (desde nov/2002), com o sinal invertido
        { nome: "Governo Federal e Banco Central", valores: alinhar(S.nfsp_primario, ["nfsp_primario_central"]).map(([d, v]) => [d, -v]), cor: COR.azul, pilha: "esfera" },
        { nome: "Estados e municípios", valores: alinhar(S.nfsp_primario, ["nfsp_primario_regionais"]).map(([d, v]) => [d, -v]), cor: COR.roxo, pilha: "esfera" },
        { nome: "Empresas estatais", valores: alinhar(S.nfsp_primario, ["nfsp_primario_estatais"]).map(([d, v]) => [d, -v]), cor: COR.ciano, pilha: "esfera" },
        { nome: "Total (setor público consolidado)", valores: neg(S.nfsp_primario), tipo: "line", cor: COR.ambar }] } },
      { t: "Prazo médio da dívida mobiliária federal (meses)", info: "fiscal_prazo", op: { eixoEsq: "numero", series: [
        { nome: "Prazo médio dos títulos emitidos", valores: P(S.dmf_prazo), tipo: "line", cor: COR.ambar }] } },
      // áreas empilhadas alinhadas mês a mês (as quatro faixas somam 100%)
      { t: "Composição da dívida mobiliária federal por indexador (% do estoque)", info: "fiscal_dmf", largo: true, op: { eixoEsq: "pctPronto", limitesEsq: [0, 100], series: [
        { nome: "Selic (LFT)", valores: alinhar(S.dmf_ipca, ["dmf_selic"]), tipo: "line", area: true, cor: COR.azul, pilha: "dmf" },
        { nome: "Prefixado (LTN, NTN-F)", valores: alinhar(S.dmf_ipca, ["dmf_pre"]), tipo: "line", area: true, cor: COR.verde, pilha: "dmf" },
        { nome: "IPCA (NTN-B)", valores: alinhar(S.dmf_ipca, ["dmf_ipca"]), tipo: "line", area: true, cor: COR.vermelho, pilha: "dmf" },
        { nome: "Câmbio, IGP-M, TR e outros", valores: alinhar(S.dmf_ipca, ["dmf_cambio", "dmf_igpm", "dmf_igpdi", "dmf_tr", "dmf_tjlp", "dmf_outros"]), tipo: "line", area: true, cor: COR.cinza, pilha: "dmf" }] } },
    ])],
    cambio: [
      { t: "Câmbio PTAX", info: "cambio", largo: true, op: { series: [{ nome: "Dólar", valores: P(S.usd), tipo: "line", cor: COR.verde }, { nome: "Euro", valores: P(S.eur), tipo: "line", cor: COR.roxo }], eixoEsq: "preco" } },
    ],
    expectativas: [{ t: "Mapa de calor das revisões da semana", info: "focus", largo: true, html: mapaCalorFocus(F) },
      ...Object.keys(NOMES_FOCUS).map((k) => ({ t: NOMES_FOCUS[k], info: "focus", focus: k })),
      { t: "Dívida líquida do setor público esperada (% do PIB)", info: "focus", focusAnos: "divida" },
      { t: "Resultado primário esperado (% do PIB)", info: "focus", focusAnos: "primario" }],
  }[sub].concat(sub === "monetaria" ? [{ t: "Mapa de calor das revisões da semana (Focus)", info: "focus", largo: true, html: mapaCalorFocus(F) }] : [],
    sub === "expectativas" ? [] : (FOCUS_DA_ABA[sub] || []).map((k) => (k === "divida" || k === "primario"
    ? { t: { divida: "Dívida líquida do setor público esperada (% do PIB) — Focus", primario: "Resultado primário esperado (% do PIB) — Focus" }[k], info: "focus", focusAnos: k }
    : { t: `${NOMES_FOCUS[k]} — Focus`, info: "focus", focus: k })));
  const area = document.getElementById("graficos-macro");
  area.innerHTML = defs.map((d, i) => {
    const titulo = d.alt
      ? `<div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">${d.t}</h2><div class="seletor" data-alt="${i}">
          ${Object.keys(d.alt).map((k) => `<button data-k="${k}" class="${k === (ESCOLHA_GRAFICO[d.t] || Object.keys(d.alt)[0]) ? "ativo" : ""}">${k}</button>`).join("")}</div></div>`
      : `<h2>${d.t}</h2>`;
    const subt = d.subt ? `<p class="sub subtitulo-graf">${esc(d.subt)}</p>` : "";  // frase curta que lembra o que o gráfico mede
    return `<div class="painel${d.largo ? " largo" : ""}" data-info="${d.info}"${d.topo ? " data-topo=\"1\"" : ""}>${titulo}${subt}${d.html != null ? d.html
      : `<div class="grafico" id="gm-${i}"${d.altura ? ` style="height:${d.altura}px"` : ""}></div>`}</div>`;
  }).join("");
  const desenhar = (i) => {
    const d = defs[i], el = document.getElementById(`gm-${i}`);
    if (!el) return;  // painel só de HTML (mapa de calor)
    const antigo = echarts.getInstanceByDom(el);
    if (antigo) { graficos.splice(graficos.indexOf(antigo), 1); antigo.dispose(); }
    if (d.focus) {
      // últimos MESES_FOCUS meses, do ano corrente a 3 anos à frente; linhas verticais no 1º e no 2º turno; valor atual na ponta
      const ano = new Date().getFullYear(), anosF = Object.keys(F[d.focus] || {}).filter((a) => Number(a) <= ano + 3).sort();
      const corte = mesmaDataAntes(new Date().toISOString().slice(0, 10), MESES_FOCUS);
      const series = anosF.map((a, j) => ({ nome: a, valores: F[d.focus][a].datas.map((x, n) => [x, F[d.focus][a].valores[n]]).filter(([x]) => x >= corte),
        tipo: "line", cor: PALETA_DATAS[j % PALETA_DATAS.length] })).filter((x) => x.valores.length);
      const g = grafico(el, { xTempo: true, eixoEsq: d.focus === "cambio" ? "preco" : "pctPronto", series });
      const turnos = ((ELEICOES_FOCUS && ELEICOES_FOCUS.turnos) || []).filter((t) => t.data >= corte);
      g.setOption({ grid: { right: 90 }, yAxis: [{ scale: true }], series: series.map((x, j) => ({
        endLabel: { show: true, fontSize: 11, color: x.cor, formatter: (p) => `${x.nome}: ${num(p.value[1], 2)}` }, labelLayout: { moveOverlap: "shiftY" },
        ...(j === 0 && turnos.length ? { markLine: { silent: true, symbol: "none", lineStyle: { type: "dashed", color: COR.eixo, width: 1 },
          label: { formatter: "{b}", color: COR.eixo, fontSize: 10, position: "insideEndTop" },  // texto em pé, ao longo de cada linha
          data: turnos.map((t) => ({ name: `${t.turno}º turno`, xAxis: t.data })) } } : {}) })) });
      return;
    }
    if (d.focusAnos) {  // dívida e primário: barras com a mediana atual de cada ano projetado
      const f = F[d.focusAnos] || {}, anosF = Object.keys(f).sort();
      const vals = anosF.map((a) => f[a].valores[f[a].valores.length - 1]);
      const g = grafico(el, { rotulos: anosF, eixoEsq: "pctPronto", series: [{ nome: d.t, valores: vals, tipo: "bar", cor: COR.ambar }] });
      g.setOption({ legend: { show: false }, series: [{ data: vals.map((v) => ({ value: v, itemStyle: { color: v < 0 ? COR.vermelho : d.focusAnos === "divida" ? COR.azul : COR.ambar } })),
        label: { show: true, position: "top", fontSize: 10, formatter: (p) => num(p.value, 1) } }] });
      return;
    }
    const opcoes = d.alt ? d.alt[ESCOLHA_GRAFICO[d.t] || Object.keys(d.alt)[0]] : d.op;
    if (d.fluxo) { d.fluxo(el, opcoes); return; }  // gráfico de fluxo (Sankey): o botão só troca a unidade
    const { inicio: ini, xTempo = true, ...resto } = opcoes;
    grafico(el, xTempo ? { xTempo: true, inicioTempo: (ini !== undefined ? ini : corte) || "1990-01-01", deslizante: true, ...resto } : resto);
  };
  defs.forEach((_, i) => desenhar(i));
  // gráficos do Comitê de Alocação (Brasil · Panorama Local) do mesmo tema, como na página Gráficos
  const areaComite = document.getElementById("grade-comite-macro");
  if (areaComite) {
    Promise.all([dados("dados/comite.json").catch(() => null), dados("dados/offshore.json").catch(() => null),
      dados("dados/curva_di.json").catch(() => null)]).then(([cm, off, di]) => {
      if (!document.body.contains(areaComite)) return;  // trocou de tela enquanto carregava
      if (!cm) { areaComite.innerHTML = `<p class="sub">Dados do Comitê de Alocação indisponíveis.</p>`; return; }
      desenharLista(areaComite, "macrocm", `local-${TEMA_COMITE_MACRO[sub]}`,
        // o PIB esperado já está no gráfico do Focus da aba (com o 1º e o 2º turno)
        // as curvas (nominal, real, inclinação, implícita) ficam na aba Juros
        (ini, fim) => listaComite(cm.series, cm, off, di, "local", TEMA_COMITE_MACRO[sub], ini, fim)
          .filter((g) => !/^Expectativa de PIB — mediana do Focus/.test(g.t) && !(sub === "monetaria" && CURVAS_PARA_JUROS.test(g.t)))
          .map((g) => (sub === "credito" ? comiteNaAbaCredito(g, ABA_CREDITO) : g)).filter(Boolean), "comite");
    });
  }
  if (sub === "fiscal" && fis) {  // tabelas da Política fiscal no fim da aba
    area.insertAdjacentHTML("beforeend", tabelaTributos(S) +
      tabelaEntes(fis.estados, "Estados", "fiscal_estados", 200, 49) + tabelaEntes(fis.capitais, "Capitais", "fiscal_capitais", 120, 54));
  }
  if (sub === "externo" && ext && ext.comex && ext.comex.produtos) {  // tabela logo abaixo do gráfico de produtos
    const graf = document.getElementById(`gm-${defs.findIndex((d) => d.info === "externo_produtos")}`);
    (graf ? graf.closest(".painel") : area.lastElementChild).insertAdjacentHTML("afterend", tabelaProdutosExterno(ext.comex));
  }
  area.querySelectorAll("[data-alt]").forEach((sel) => sel.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    const i = Number(sel.dataset.alt);
    ESCOLHA_GRAFICO[defs[i].t] = b.dataset.k;
    sel.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", x === b));
    desenhar(i);
  }));
}

// ---------- gráficos "diferenciados" das abas de Macro (mapa do IPCA, fluxo e bolhas do crédito) ----------
const novoGrafico = (el) => {
  const antigo = echarts.getInstanceByDom(el);
  if (antigo) { graficos.splice(graficos.indexOf(antigo), 1); antigo.dispose(); }
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g);
  return g;
};
const mesAnoCurto = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
const notaRodape = (texto) => ({ text: texto, left: 0, bottom: 0, textStyle: { fontSize: 11, fontWeight: "normal", color: COR.eixo } });

// Mapa do IPCA (treemap, pipeline.ipca_itens): cada retângulo é um grupo e, dentro dele, os itens; tamanho = peso no índice,
// cor = variação (12 meses ou no mês) em degradê: quase branco na meta, verde cada vez mais forte abaixo dela e vermelho
// cada vez mais forte acima. Clique num item para abrir os subitens.
// cfg (CPI dos EUA): nome do índice, escala de cor { modo: [centro (meta), amplitude até a cor mais forte] } e nota extra no rodapé
const DEGRADE = { verde: [47, 94, 14], neutro: [242, 242, 242], vermelho: [176, 42, 32] };
function corDegrade(v, centro, amplitude) {
  if (v == null) return { cor: "#BDBDBD", forte: 0 };
  const x = Math.max(-1, Math.min(1, (v - centro) / amplitude));
  const fim = x < 0 ? DEGRADE.verde : DEGRADE.vermelho, f = Math.pow(Math.abs(x), 0.8);  // realça diferenças pequenas perto da meta
  const c = DEGRADE.neutro.map((n, i) => Math.round(n + (fim[i] - n) * f));
  return { cor: `rgb(${c.join(",")})`, forte: f };
}
function mapaIpca(el, I, modo, cfg = {}) {
  const g = novoGrafico(el);
  const [centro, amplitude] = (cfg.escala || { mes: [0.25, 0.6], m12: [3, 4] })[modo];
  const no = (n) => { const { cor, forte } = corDegrade(n[modo], centro, amplitude);
    return { name: n.nome, value: n.peso || 0, info: n, itemStyle: { color: cor }, label: { color: forte > 0.55 ? "#FFFFFF" : "#1A1A1A" } }; };
  const itens = (gr) => (gr.filhos || []).flatMap((s) => s.filhos || [s]);  // pula o subgrupo (os itens já dizem o que são)
  const data = I.grupos.map((gr) => ({ ...no(gr), children: itens(gr).map((it) => ({ ...no(it), children: (it.filhos || []).map(no) })) }));
  const pct = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${num(v, 2)}%`);
  const rot = modo === "mes" ? "no mês" : "em 12 meses";
  g.setOption({
    textStyle: { fontFamily: "Montserrat" },
    title: notaRodape(`${cfg.nome || "IPCA"} de ${mesAnoCurto(I.mes)}: ${pct(I.geral[modo])} ${rot} · tamanho = peso no índice · cor = variação ${rot} `
      + `(meta ${num(centro, 2)}%: quanto mais verde, mais abaixo; quanto mais vermelho, mais acima)${cfg.nota != null ? cfg.nota : " · clique num item para ver os subitens"}`),
    // legenda do degradê, no canto de cima à direita
    graphic: [{ type: "group", right: 8, top: 4, children: [
      { type: "text", left: 0, top: 1, style: { text: `${pct(centro - amplitude)} ou menos`, fontSize: 10, fill: COR.eixo, fontFamily: "Montserrat" } },
      { type: "rect", left: 84, top: 0, shape: { width: 160, height: 12, r: 2 }, style: { fill: { type: "linear", x: 0, y: 0, x2: 1, y2: 0, colorStops: [
        { offset: 0, color: `rgb(${DEGRADE.verde.join(",")})` }, { offset: 0.5, color: `rgb(${DEGRADE.neutro.join(",")})` },
        { offset: 1, color: `rgb(${DEGRADE.vermelho.join(",")})` }] }, stroke: COR.borda } },
      { type: "text", left: 250, top: 1, style: { text: `${pct(centro + amplitude)} ou mais`, fontSize: 10, fill: COR.eixo, fontFamily: "Montserrat" } }] }],
    tooltip: { confine: true, formatter: (p) => { const n = p.data.info; if (!n) return esc(p.name);
      return `<b>${esc(n.nome)}</b><br>Peso: ${num(n.peso, 2)}%<br>No mês: ${pct(n.mes)} · 12 meses: ${pct(n.m12)}`
        + `<br>Contribuição ${rot}: ${num((n.peso || 0) * (n[modo] || 0) / 100, 2)} p.p.`; } },
    series: [{
      type: "treemap", data, top: 30, left: 0, right: 0, bottom: 26, roam: false, nodeClick: "zoomToNode", leafDepth: 2,
      breadcrumb: { top: 0, left: 0, itemStyle: { color: "#2E3229" }, emptyItemWidth: 20 },
      label: { fontSize: 11, formatter: (p) => `${p.name}\n${pct(p.data.info && p.data.info[modo])}`, overflow: "truncate" },
      upperLabel: { show: false, height: 22, fontSize: 12, fontWeight: "bold", color: "#FFFFFF",
        formatter: (p) => `${p.name}  ${pct(p.data.info && p.data.info[modo])}` },
      // nível 0 = raiz (invisível); 1 = grupos (com faixa do nome em cima); 2 = itens; 3 = subitens
      levels: [{ itemStyle: { borderWidth: 0, gapWidth: 4 }, upperLabel: { show: false } },
        { itemStyle: { borderColor: "#4D4D4D", borderWidth: 2, gapWidth: 2 }, upperLabel: { show: true, backgroundColor: "#4D4D4D" } },
        { itemStyle: { borderColor: "#111310", borderWidth: 1, gapWidth: 1 } },
        { itemStyle: { borderColor: "#111310", borderWidth: 1, gapWidth: 1 } }],
    }],
  });
  return g;
}

// Contribuição de cada componente para a inflação (barras horizontais, do que mais puxa para o que menos puxa):
// contribuição = peso × variação ÷ 100, em p.p. itens = [{ nome, peso, mes, m12 }]
function contribuicoesInflacao(el, itens, modo, total, nome) {
  const g = novoGrafico(el);
  const lista = itens.filter((x) => x.peso != null && x[modo] != null).map((x) => ({ ...x, c: x.peso * x[modo] / 100 })).sort((a, b) => a.c - b.c);
  const rot = modo === "mes" ? "no mês" : "em 12 meses";
  g.setOption({
    textStyle: { fontFamily: "Montserrat" },
    title: notaRodape(`${nome} ${rot}: ${num(total, 2)}% · contribuição = peso × variação (p.p.); a soma fica perto do índice cheio`),
    grid: { left: 260, right: 70, top: 10, bottom: 34 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: (ps) => { const x = lista[ps[0].dataIndex];
      return `<b>${esc(x.nome)}</b><br>Contribuição: ${num(x.c, 2)} p.p.<br>Variação ${rot}: ${num(x[modo], 2)}% · peso ${num(x.peso, 1)}%`; } },
    xAxis: { type: "value", axisLabel: { color: COR.eixo, formatter: (v) => num(v, 2) }, splitLine: { lineStyle: { color: COR.grade } } },
    yAxis: { type: "category", data: lista.map((x) => x.nome), axisLabel: { color: COR.texto, fontSize: 12 }, axisLine: { lineStyle: { color: COR.borda } } },
    series: [{ type: "bar", barWidth: "60%", data: lista.map((x) => ({ value: x.c, itemStyle: { color: x.c >= 0 ? COR.vermelho : "#5E9021" } })),
      label: { show: true, position: "right", fontSize: 11, fontWeight: "bold", formatter: (p) => `${p.value > 0 ? "+" : ""}${num(p.value, 2)}` } }],
  });
  return g;
}

// Painel com botões desenhado depois que o arquivo de dados chega (páginas do Mundo, fora das listas do Macro)
function painelComBotoes(area, { t, info, modos, altura = 480, topo = false, desenhar }) {
  const escolhido = () => ESCOLHA_GRAFICO[t] || Object.keys(modos)[0];
  const div = document.createElement("div");
  div.className = "painel largo"; div.dataset.info = info; if (topo) div.dataset.topo = "1";
  div.innerHTML = `<div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">${t}</h2>
    <div class="seletor">${Object.keys(modos).map((k) => `<button data-k="${k}" class="${k === escolhido() ? "ativo" : ""}">${k}</button>`).join("")}</div></div>
    <div class="grafico" style="height:${altura}px"></div>`;
  area.appendChild(div);
  const vai = () => desenhar(div.querySelector(".grafico"), modos[escolhido()]);
  div.querySelector(".seletor").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ESCOLHA_GRAFICO[t] = b.dataset.k;
    div.querySelectorAll(".seletor button").forEach((x) => x.classList.toggle("ativo", x === b));
    vai();
  });
  vai();
}

// Sankey genérico (crédito): nos = [{ name, depth, cor }], links = [{ source, target, value }]; rótulos à esquerda na
// primeira coluna, à direita na última e com fundo branco nas do meio
function sankeySimples(el, { nos, links, fmt, nota, left = 200, right = 260 }) {
  const g = novoGrafico(el);
  const fim = Math.max(...nos.map((n) => n.depth));
  const dados = nos.map((n) => ({ name: n.name, depth: n.depth, itemStyle: { color: n.cor, borderColor: n.cor },
    label: n.depth === 0 ? { position: "left" } : n.depth === fim ? { position: "right" }
      : { position: "right", backgroundColor: "rgba(255,255,255,0.88)", padding: [3, 6], borderRadius: 3 } }));
  const valor = Object.fromEntries(nos.map((n) => [n.name, Math.max(links.filter((l) => l.target === n.name).reduce((a, l) => a + l.value, 0),
    links.filter((l) => l.source === n.name).reduce((a, l) => a + l.value, 0))]));
  g.setOption({
    textStyle: { fontFamily: "Montserrat" }, title: notaRodape(nota),
    tooltip: { trigger: "item", confine: true, formatter: (p) => (p.dataType === "edge"
      ? `${esc(p.data.source)} → ${esc(p.data.target)}<br><b>${fmt(p.data.value)}</b>` : `${esc(p.name)}<br><b>${fmt(valor[p.name])}</b>`) },
    series: [{ type: "sankey", left, right, top: 10, bottom: 30, nodeWidth: 16, nodeGap: 9, draggable: false, layoutIterations: 0,
      emphasis: { focus: "adjacency" }, lineStyle: { color: "gradient", opacity: 0.45, curveness: 0.5 },
      label: { fontSize: 12, color: COR.texto, formatter: (p) => `{n|${p.name}}  {v|${fmt(valor[p.name])}}`,
        rich: { n: { fontSize: 12, color: COR.texto }, v: { fontSize: 12, fontWeight: "bold", color: COR.texto } } },
      data: dados, links: links.filter((l) => l.value > 0) }],
  });
  return g;
}

// Para onde vai o crédito (credito.json, Banco Central): saldo total → pessoa física / jurídica → recursos livres /
// direcionados → modalidades. "Outros" = o que as modalidades acompanhadas não cobrem dentro de cada grupo.
function fluxoCredito(el, S, modo) {
  const ult = (k) => { const s = S[k]; return s && s.valores.length ? s.valores[s.valores.length - 1] || 0 : 0; };
  const total = ult("saldo_total"), conv = (x) => Math.max(0, modo === "pct" ? x / total * 100 : x / 1e3);
  const fmt = (x) => (modo === "pct" ? `${num(x, 1)}%` : `R$ ${num(x, 0)} bi`);
  const GRUPOS = [
    ["pf", "livres", "Pessoa física", [["cartao", "Cartão de crédito"], ["consignado", "Consignado"], ["veiculos", "Veículos (PF)"],
      ["pessoal", "Crédito pessoal"], ["cheque", "Cheque especial"]]],
    ["pf", "dir", "Pessoa física", [["imobiliario", "Imobiliário (PF)"], ["rural", "Rural (PF)"]]],
    ["pj", "livres", "Pessoa jurídica", [["giro", "Capital de giro"], ["duplicatas", "Duplicatas e recebíveis"], ["veiculos", "Veículos (PJ)"],
      ["cartao", "Cartão (PJ)"], ["conta_garantida", "Conta garantida"]]],
    ["pj", "dir", "Pessoa jurídica", [["bndes_invest", "BNDES — investimento"], ["bndes_giro", "BNDES — capital de giro"],
      ["rural", "Rural (PJ)"], ["imobiliario", "Imobiliário (PJ)"]]]];
  const nos = [{ name: "Saldo total", depth: 0, cor: "#EDEFE9" }, { name: "Pessoa física", depth: 1, cor: "#5E9021" },
    { name: "Pessoa jurídica", depth: 1, cor: "#9D9D9D" }];
  const links = [{ source: "Saldo total", target: "Pessoa física", value: conv(ult("saldo_pf")) },
    { source: "Saldo total", target: "Pessoa jurídica", value: conv(ult("saldo_pj")) }];
  const CORES = { pf: { livres: ["#5E9021", "#74AF2D", "#8CC63F", "#A6D468", "#C3E29B", "#D6EBBC"], dir: ["#3F6B12", "#5E9021", "#8CC63F"] },
    pj: { livres: ["#EDEFE9", "#BDBDBD", "#9D9D9D", "#7A8177", "#5C6158", "#464A42"], dir: ["#D5D8CF", "#9D9D9D", "#7A8177", "#5C6158", "#464A42"] } };
  GRUPOS.forEach(([p, r, pai, mods]) => {
    const sigla = p.toUpperCase(), meio = `${sigla} · ${r === "livres" ? "recursos livres" : "direcionados"}`;
    const saldo = ult(`saldo_${p}_${r}`), cores = CORES[p][r];
    nos.push({ name: meio, depth: 2, cor: cores[0] });
    links.push({ source: pai, target: meio, value: conv(saldo) });
    let soma = 0;
    mods.forEach(([k, nome], j) => { const v = ult(`mod_${p}_${k}_saldo`); soma += v; nos.push({ name: nome, depth: 3, cor: cores[j % cores.length] });
      links.push({ source: meio, target: nome, value: conv(v) }); });
    const outros = `Outros ${r === "livres" ? "livres" : "direcionados"} (${sigla})`;
    nos.push({ name: outros, depth: 3, cor: cores[cores.length - 1] });
    links.push({ source: meio, target: outros, value: conv(saldo - soma) });
  });
  const data = S.saldo_total.datas[S.saldo_total.datas.length - 1];
  return sankeySimples(el, { nos, links, fmt, left: 190, right: 270,
    nota: `Saldo em ${mesAnoCurto(data)} · ${modo === "pct" ? "% do saldo total" : "R$ correntes"} · cartão total inclui o rotativo · Banco Central (estatísticas de crédito)` });
}

// Juros × inadimplência por modalidade (bolhas): eixo x = taxa de juros do crédito novo (escala logarítmica: o rotativo do
// cartão passa de 400% a.a.), eixo y = inadimplência acima de 90 dias, tamanho = saldo.
function bolhasCredito(el, S, mods, quem) {
  const g = novoGrafico(el);
  const ult = (k) => { const s = S[k]; return s && s.valores.length ? s.valores[s.valores.length - 1] : null; };
  const lados = quem === "total" ? ["pf", "pj"] : [quem];
  const pontos = lados.flatMap((p) => (mods[p] || []).map((m) => ({ p, nome: m.nome, taxa: ult(`mod_${p}_${m.k}_taxa`),
    inad: ult(`mod_${p}_${m.k}_inad`), saldo: ult(`mod_${p}_${m.k}_saldo`) })).filter((x) => x.taxa > 0 && x.inad != null && x.saldo > 0));
  const max = Math.max(...pontos.map((x) => x.saldo));
  const NOME = { pf: "Pessoa física", pj: "Pessoa jurídica" }, CORL = { pf: "#8CC63F", pj: "#BDBDBD" };
  const data = (S.mod_pf_consignado_saldo || S.saldo_total).datas.slice(-1)[0];
  g.setOption({
    textStyle: { fontFamily: "Montserrat" },
    title: notaRodape(`${mesAnoCurto(data)} · tamanho da bolha = saldo da modalidade · juros em escala logarítmica · Banco Central`),
    legend: lados.length > 1 ? { top: 0, data: lados.map((p) => NOME[p]) } : { show: false },
    grid: { left: 56, right: 130, top: lados.length > 1 ? 34 : 14, bottom: 58 },
    tooltip: { confine: true, formatter: (p) => { const x = p.data.x; return `<b>${esc(x.nome)}</b> · ${NOME[x.p]}<br>Juros: ${num(x.taxa, 1)}% a.a.`
      + `<br>Inadimplência: ${num(x.inad, 2)}%<br>Saldo: R$ ${num(x.saldo / 1e3, 0)} bi`; } },
    xAxis: { type: "log", logBase: 10, min: 5, max: 700, name: "Juros do crédito novo (% a.a., escala log)", nameLocation: "middle", nameGap: 28,
      axisLabel: { color: COR.eixo, formatter: (v) => `${num(v, 0)}%` }, splitLine: { lineStyle: { color: COR.grade } }, axisLine: { lineStyle: { color: COR.borda } } },
    yAxis: { type: "value", name: "Inadimplência > 90 dias (%)", nameLocation: "middle", nameGap: 40,
      axisLabel: { color: COR.eixo, formatter: (v) => `${num(v, 0)}%` }, splitLine: { lineStyle: { color: COR.grade } } },
    series: lados.map((p) => ({ name: NOME[p], type: "scatter", itemStyle: { color: CORL[p], opacity: 0.75, borderColor: "#111310", borderWidth: 1 },
      data: pontos.filter((x) => x.p === p).map((x) => ({ value: [x.taxa, x.inad], x, symbolSize: 10 + 50 * Math.sqrt(x.saldo / max) })),
      label: { show: true, position: "right", fontSize: 10, color: COR.texto, formatter: (q) => q.data.x.nome },
      labelLayout: { hideOverlap: true } })),
  });
  return g;
}

// Caminho do dinheiro do Governo Central (Sankey), soma de 12 meses até o último mês do RTN: tributos e demais receitas →
// receita total → repasses a estados e municípios e receita líquida → despesa total (+ déficit, ou − superávit) → grupos de despesa.
// Sem juros da dívida (conceito primário). RTN em R$ milhões; modo "bi" = R$ bilhões correntes, "pib" = % do PIB em 12 meses.
// O RTN não abre os tributos da Receita Federal: a receita administrada pela Receita é repartida pela participação de cada
// tributo na arrecadação da própria Receita Federal no mesmo período.
function fluxoFiscal(el, S, modo) {
  const ref = S.rtn_receita_total_12m, data = ref.datas[ref.datas.length - 1];
  const naData = (k) => {  // valor da série na data de referência (ou o último anterior a ela)
    const s = S[k]; if (!s || !s.datas) return null;
    for (let i = s.datas.length - 1; i >= 0; i--) if (s.datas[i] <= data && s.valores[i] != null) return s.valores[i];
    return null;
  };
  const suf = modo === "pib" ? "_12m_pib" : "_12m", div = modo === "pib" ? 1 : 1e3;
  const v = (...ks) => Math.max(0, ks.reduce((a, k) => a + (naData(`${k}${suf}`) || 0), 0) / div);
  // tributos da Receita Federal (pesos em R$ na mesma data)
  const TRIB = [["Imposto de Renda", ["arr_ir"]], ["Cofins e PIS", ["arr_cofins", "arr_pis"]], ["CSLL", ["arr_csll"]],
    ["IOF, IPI e importação", ["arr_iof", "arr_ipi", "arr_comercio"]], ["Demais tributos", ["arr_outros"]]];
  const peso = TRIB.map(([, ks]) => ks.reduce((a, k) => a + (naData(`${k}_12m`) || 0), 0)), somaPeso = peso.reduce((a, b) => a + b, 0);
  const rfb = v("rtn_receita_rfb");
  const fontes = [
    ...(somaPeso > 0 ? TRIB.map(([nome], j) => [nome, rfb * peso[j] / somaPeso]) : [["Tributos da Receita Federal", rfb]]),
    ["Contribuição ao INSS", v("rtn_receita_rgps")], ["Royalties (petróleo e minérios)", v("rtn_recursos_naturais")],
    ["Dividendos de estatais", v("rtn_dividendos")], ["Concessões e demais receitas", v("rtn_concessoes", "rtn_nao_adm_demais")]];
  const gastos = [
    ["Aposentadorias e pensões (INSS)", v("rtn_previdencia")], ["Servidores ativos e inativos", v("rtn_pessoal")],
    ["Bolsa Família", v("rtn_cf_bolsa")], ["Saúde, educação e outras", v("rtn_cf_saude", "rtn_cf_educacao", "rtn_cf_demais")],
    ["BPC (idosos e PcD)", v("rtn_obr_bpc")], ["Fundeb", v("rtn_obr_fundeb")], ["Abono e seguro-desemprego", v("rtn_obr_abono")],
    ["Precatórios e sentenças", v("rtn_obr_sentencas")],
    ["Subsídios e demais obrigatórias", v("rtn_obr_subsidios", "rtn_obr_creditos", "rtn_obr_compensacao", "rtn_obr_demais")],
    ["Discricionárias (custeio e investimento)", v("rtn_discricionarias")]];
  return desenharFluxo(el, { data, modo, moeda: "R$", fontes, gastos, transf: v("rtn_transferencias"),
    resultadoNome: ["Déficit primário", "Superávit primário"], nota: "sem juros da dívida" });
}

// Caminho do dinheiro do governo federal dos EUA (Monthly Treasury Statement, pipeline.fiscal_eua), soma de 12 meses:
// receitas por fonte → receita total → despesa total (+ déficit) → despesa por função. Inclui os juros da dívida
// (passam de US$ 1 tri por ano e são parte central da discussão fiscal americana). US$ milhões; "bi" = US$ bilhões.
function fluxoFiscalEua(el, S, modo) {
  const ref = S.receita_total_12m, data = ref.datas[ref.datas.length - 1];
  const suf = modo === "pib" ? "_12m_pib" : "_12m", div = modo === "pib" ? 1 : 1e3;
  const naData = (k) => { const s = S[k]; if (!s) return 0; const i = s.datas.lastIndexOf(data); return i < 0 ? 0 : s.valores[i] || 0; };
  const v = (...ks) => Math.max(0, ks.reduce((a, k) => a + naData(`${k}${suf}`), 0) / div);
  const fontes = [["IR de pessoas físicas", v("rec_ir_pf")], ["Contribuições sobre a folha", v("rec_previdencia")],
    ["IR de empresas", v("rec_ir_pj")], ["Tarifas de importação", v("rec_tarifas")], ["Impostos sobre consumo", v("rec_consumo")],
    ["Heranças e demais receitas", v("rec_demais")]];
  const gastos = [["Previdência (Social Security)", v("desp_social_security")], ["Medicare", v("desp_medicare")],
    ["Juros líquidos da dívida", v("desp_juros")], ["Saúde (Medicaid e outros)", v("desp_saude")], ["Defesa", v("desp_defesa")],
    ["Assistência social (renda)", v("desp_assistencia")], ["Veteranos", v("desp_veteranos")], ["Transporte", v("desp_transporte")],
    ["Educação e emprego", v("desp_educacao")], ["Demais funções", v("desp_demais")]];
  return desenharFluxo(el, { data, modo, moeda: "US$", fontes, gastos, transf: null,
    resultadoNome: ["Déficit (dívida nova)", "Superávit"], nota: "inclui juros da dívida" });
}

// Desenho do caminho do dinheiro (Sankey). fontes/gastos: [[nome, valor]] já na unidade do modo ("bi" ou "pib");
// transf: repasse a estados e municípios (Brasil) ou null (sem a etapa de receita líquida).
function desenharFluxo(el, { data, modo, moeda, fontes, gastos, transf, resultadoNome, nota }) {
  const antigo = echarts.getInstanceByDom(el);
  if (antigo) { graficos.splice(graficos.indexOf(antigo), 1); antigo.dispose(); }
  const fmt = (x) => (modo === "pib" ? `${num(x, 2)}%` : `${moeda} ${num(x, 0)} bi`);
  const total = fontes.reduce((a, [, x]) => a + x, 0), comRepasse = transf != null, liquida = total - (transf || 0);
  const despesa = gastos.reduce((a, [, x]) => a + x, 0), resultado = liquida - despesa;
  const caixa = comRepasse ? "Receita líquida" : "Receita total";  // etapa que paga a despesa
  const dDesp = comRepasse ? 3 : 2, dGasto = dDesp + 1;
  const nos = [], links = [];
  const no = (name, depth, cor) => nos.push({ name, depth, itemStyle: { color: cor, borderColor: cor } });
  const liga = (source, target, value) => { if (value > 0) links.push({ source, target, value }); };
  // receitas em verde, despesas em vermelho; repasse a estados e municípios em cinza (sai do caixa da União);
  // déficit em vermelho-escuro (dívida nova), superávit em verde-escuro
  const VERDES = ["#3F6B12", "#5E9021", "#74AF2D", "#8CC63F", "#A6D468"];
  fontes.forEach(([nome, x], j) => { no(nome, 0, VERDES[j % VERDES.length]); liga(nome, "Receita total", x); });
  no("Receita total", 1, "#3F6B12");
  if (comRepasse) {
    no("Repasse a estados e municípios", 2, "#9D9D9D"); liga("Receita total", "Repasse a estados e municípios", transf);
    no("Receita líquida", 2, "#5E9021"); liga("Receita total", "Receita líquida", liquida);
  }
  no("Despesa total", dDesp, "#A93226");
  if (resultado < 0) {
    no(resultadoNome[0], dDesp - 1, "#641E16");
    liga(caixa, "Despesa total", liquida); liga(resultadoNome[0], "Despesa total", -resultado);
  } else {
    no(resultadoNome[1], dDesp, "#3F6B12");
    liga(caixa, "Despesa total", despesa); liga(caixa, resultadoNome[1], resultado);
  }
  const VERMELHOS = ["#922B21", "#A93226", "#C0392B", "#CD6155", "#D98880"];
  gastos.forEach(([nome, x], j) => { no(nome, dGasto, VERMELHOS[j % VERMELHOS.length]); liga("Despesa total", nome, x); });
  // rótulos: fontes à esquerda do nó, despesas à direita, etapas do meio com fundo branco por cima dos fluxos
  nos.forEach((n) => { n.label = n.depth === 0 ? { position: "left" } : n.depth === dGasto ? { position: "right" }
    : { position: "right", backgroundColor: "rgba(255,255,255,0.88)", padding: [3, 6], borderRadius: 3 }; });
  const valorNo = Object.fromEntries(nos.map((n) => [n.name, Math.max(
    links.filter((l) => l.target === n.name).reduce((a, l) => a + l.value, 0), links.filter((l) => l.source === n.name).reduce((a, l) => a + l.value, 0))]));
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g);
  const [ano, mes] = data.split("-");
  g.setOption({
    textStyle: { fontFamily: "Montserrat" },
    title: { text: `Soma de 12 meses até ${MESES[Number(mes) - 1]}/${ano.slice(2)} · ${modo === "pib" ? "% do PIB" : `${moeda} correntes`} · ${nota}`,
      left: 0, bottom: 0, textStyle: { fontSize: 11, fontWeight: "normal", color: COR.eixo } },
    tooltip: { trigger: "item", confine: true, formatter: (p) => (p.dataType === "edge"
      ? `${esc(p.data.source)} → ${esc(p.data.target)}<br><b>${fmt(p.data.value)}</b>${modo === "bi" ? ` · ${num(p.data.value / total * 100, 1)}% da receita total` : ""}`
      : `${esc(p.name)}<br><b>${fmt(valorNo[p.name])}</b>`) },
    series: [{
      type: "sankey", left: 250, right: 320, top: 10, bottom: 30, nodeWidth: 16, nodeGap: 11, draggable: false, layoutIterations: 0,
      emphasis: { focus: "adjacency" }, lineStyle: { color: "gradient", opacity: 0.45, curveness: 0.5 },
      label: { fontSize: 12, color: COR.texto, formatter: (p) => `{n|${p.name}}  {v|${fmt(valorNo[p.name])}}`,
        rich: { n: { fontSize: 12, color: COR.texto }, v: { fontSize: 12, fontWeight: "bold", color: COR.texto } } },
      data: nos, links,
    }],
  });
  return g;
}

// Política fiscal: 8 cartões-resumo (receita, despesa, resultado e dívida). RTN e Receita em R$ milhões;
// NFSP com o sinal invertido (resultado: superávit positivo)
function cartoesFiscal(S, u, mes) {
  const r = (k) => (u(k).valor != null ? reais(u(k).valor * 1e6) : "—");
  const inv = (k) => (u(k).valor == null ? null : -u(k).valor);
  return [
    cartao("Arrecadação federal 12m", r("arr_total_12m"), `${pctPronto(u("arr_total_12m_pib").valor, 1)} do PIB · até ${mes("arr_total_12m")}`),
    cartao("Arrecadação: crescimento real 12m", pctPronto(u("arr_total_cresc_real").valor, 1), "acima do IPCA, contra 12 meses antes"),
    cartao("Despesa do Governo Central 12m", r("rtn_despesa_total_12m"), `${pctPronto(u("rtn_despesa_total_12m_pib").valor, 1)} do PIB · até ${mes("rtn_despesa_total_12m")}`),
    cartao("Resultado primário 12m", pctPronto(inv("nfsp_primario"), 2), `% do PIB · setor público consolidado · ${mes("nfsp_primario")}`),
    cartao("Juros nominais 12m", pctPronto(u("nfsp_juros").valor, 2), "% do PIB"),
    cartao("Resultado nominal 12m", pctPronto(inv("nfsp_nominal"), 2), "% do PIB"),
    cartao("Dívida bruta (DBGG)", pctPronto(u("dbgg").valor, 1), `% do PIB · ${mes("dbgg")}`),
    cartao("Dívida líquida (DLSP)", pctPronto(u("dlsp").valor, 1), `% do PIB · ${mes("dlsp")}`)];
}

function tabelaTributos(S) {
  const ult = (k) => (S[k] && S[k].valores.length ? S[k].valores[S[k].valores.length - 1] : null);
  const tot = ult("arr_total_12m");
  const linhas = [["arr_total", "Arrecadação federal total", true], ["arr_ir", "Imposto de Renda"], ["ir_irpf", "· IRPF (pessoa física)"],
    ["ir_irpj", "· IRPJ (empresas)"], ["ir_irrf_trabalho", "· IRRF — trabalho"], ["ir_irrf_capital", "· IRRF — capital"],
    ["ir_irrf_exterior", "· IRRF — remessas ao exterior"], ["ir_irrf_outros", "· IRRF — outros"], ["arr_previdencia", "Previdência (RGPS)"],
    ["arr_cofins", "Cofins"], ["arr_pis", "PIS/Pasep"], ["arr_csll", "CSLL"], ["arr_ipi", "IPI"], ["arr_comercio", "Importação e exportação"],
    ["arr_iof", "IOF"], ["arr_outros_orgaos", "Administradas por outros órgãos"], ["arr_outros", "Demais"]].filter(([k]) => S[k]);
  const bi = (v) => (v == null ? "—" : num(v / 1000, 1));
  const ref = S.arr_total ? S.arr_total.datas[S.arr_total.datas.length - 1] : null;
  return `<div class="painel largo" data-info="fiscal_tributos"><h2>Arrecadação federal por tributo — R$ bilhões · ${mesAno(ref)}</h2><div class="rolagem"><table class="tabela">
    <tr><th style="text-align:left">Tributo</th><th>No mês</th><th>12 meses</th><th>% do total</th><th>Crescimento real 12m</th></tr>
    ${linhas.map(([k, nome, negrito]) => { const c = ult(`${k}_cresc_real`); return `<tr${negrito ? ' style="font-weight:700"' : ""}><td style="text-align:left">${esc(nome)}</td>
      <td>${bi(ult(k))}</td><td>${bi(ult(`${k}_12m`))}</td><td>${tot ? pct(ult(`${k}_12m`) / tot) : "—"}</td>
      <td>${c == null ? "—" : `<span class="${classeSinal(c)}">${num(c, 1)}%</span>`}</td></tr>`; }).join("")}
  </table></div><div class="nota">Crescimento real: 12 meses a preços de hoje (corrigidos pelo IPCA) contra os 12 meses anteriores.
    Fonte: Receita Federal — Arrecadação das receitas federais (dados abertos); IPCA do IBGE pelo Banco Central.</div></div>`;
}

// Estados ou capitais: dívida consolidada líquida e despesa com pessoal do Poder Executivo (RGF, último quadrimestre publicado)
function tabelaEntes(lista, titulo, info, limiteDcl, limitePessoal) {
  if (!lista || !lista.length) return "";
  const bi = (v) => (v == null ? "—" : num(v / 1e9, 1));
  const alerta = (v, lim) => (v == null ? "" : v >= lim ? "neg" : v >= lim * 0.9 ? "atencao" : "");
  const per = (p) => (p ? `${p.slice(5, 6)}º quad./${p.slice(0, 4)}` : "—");
  return `<div class="painel largo" data-info="${info}"><h2>${titulo} — dívida e gasto com pessoal (Relatório de Gestão Fiscal)</h2><div class="rolagem"><table class="tabela">
    <tr><th style="text-align:left">${titulo === "Estados" ? "UF" : "Capital"}</th><th>Período</th><th>Dívida consolidada líquida (R$ bi)</th>
      <th>Receita corrente líquida (R$ bi)</th><th>DCL / RCL</th><th>Pessoal do Executivo / RCL</th></tr>
    ${lista.map((e) => `<tr><td style="text-align:left">${esc(e.nome)}</td><td class="sub">${per(e.periodo)}</td><td>${bi(e.dcl)}</td><td>${bi(e.rcl)}</td>
      <td><span class="${alerta(e.dcl_rcl, limiteDcl)}">${e.dcl_rcl == null ? "—" : `${num(e.dcl_rcl, 1)}%`}</span></td>
      <td><span class="${alerta(e.pessoal_rcl, limitePessoal)}">${e.pessoal_rcl == null ? "—" : `${num(e.pessoal_rcl, 1)}%`}</span></td></tr>`).join("")}
  </table></div><div class="nota">Limites da Lei de Responsabilidade Fiscal e do Senado: dívida consolidada líquida até ${limiteDcl}% da receita corrente líquida;
    pessoal do Poder Executivo até ${limitePessoal}% (em vermelho, acima do limite; em amarelo, a partir de 90% dele). DCL negativa = caixa maior que a dívida.
    Fonte: Tesouro Nacional — SICONFI, Relatório de Gestão Fiscal (anexos 1 e 2).</div></div>`;
}

// Setor externo: cartões e tabela de produtos (US$ milhões)
function cartoesExterno(S, u, mes) {
  const bi = (x) => (x == null ? "—" : `US$ ${num(x / 1000, 1)} bi`);
  const ult12 = (s) => (s && s.valores.length >= 12 ? s.valores.slice(-12).reduce((a, b) => a + b, 0) : null);
  const ant12 = (s) => (s && s.valores.length >= 24 ? s.valores.slice(-24, -12).reduce((a, b) => a + b, 0) : null);
  const e12 = ult12(S.cx_exportacoes), i12 = ult12(S.cx_importacoes), eAnt = ant12(S.cx_exportacoes);
  return [
    cartao("Transações correntes 12m", pctPronto(u("tc_pib").valor, 1), `do PIB · ${bi(u("tc_12m").valor)} · ${mes("tc_pib")}`),
    cartao("Investimento direto 12m", pctPronto(u("idp_pib").valor, 1), `do PIB · ${bi(u("idp_12m").valor)}`),
    cartao("Balança comercial 12m", bi(e12 != null && i12 != null ? e12 - i12 : null), `Comex Stat · até ${mes("cx_exportacoes")}`),
    cartao("Exportações 12m", bi(e12), eAnt ? `${num((e12 / eAnt - 1) * 100, 1)}% contra 12 meses antes` : ""),
    cartao("Reservas internacionais", bi(u("reservas").valor), "conceito liquidez"),
    cartao("Estrangeiros em ações 12m", bi(u("carteira_acoes_12m").valor), "investimento em carteira, líquido"),
  ];
}
function tabelaProdutosExterno(C) {
  const tot = C.exportacoes ? C.exportacoes.valores.slice(-12).reduce((a, b) => a + b, 0) : null;
  const linhas = Object.values(C.produtos).map((p) => {
    const v = p.valores, s12 = v.slice(-12).reduce((a, b) => a + b, 0), a12 = v.length >= 24 ? v.slice(-24, -12).reduce((a, b) => a + b, 0) : null;
    return { nome: p.nome, cod: p.codigo, mes: v[v.length - 1], data: p.datas[p.datas.length - 1], s12, var: a12 ? s12 / a12 - 1 : null, part: tot ? s12 / tot : null };
  }).sort((a, b) => b.s12 - a.s12);
  return `<div class="painel largo" data-info="externo_produtos"><h2>Principais produtos exportados — US$ milhões</h2><div class="rolagem"><table class="tabela">
    <tr><th style="text-align:left">Produto</th><th>SH</th><th>Último mês</th><th>12 meses</th><th>% das exportações</th><th>Var. 12m</th></tr>
    ${linhas.map((l) => `<tr><td style="text-align:left">${esc(l.nome)}</td><td class="sub">${l.cod}</td><td>${num(l.mes, 0)} <span class="sub">${mesAno(l.data)}</span></td>
      <td>${num(l.s12, 0)}</td><td>${pct(l.part)}</td><td>${l.var == null ? "—" : `<span class="${classeSinal(l.var)}">${num(l.var * 100, 1)}%</span>`}</td></tr>`).join("")}
  </table></div><div class="nota">Valor FOB das exportações, pela posição de 4 dígitos do Sistema Harmonizado (SH). Var. 12m = últimos 12 meses contra os 12 anteriores.
    Fonte: Comex Stat (Ministério do Desenvolvimento, Indústria, Comércio e Serviços).</div></div>`;
}

// Cartões da aba Crédito (saldo em R$ milhões no SGS)
function cartoesCredito(S, u, mes) {
  const g = ABA_CREDITO, k = (b) => (g === "total" ? `${b}_total` : `${b}_${g}`);
  const tri = (x) => (x == null ? "—" : reais(x * 1e6));
  const base = [
    cartao("Saldo da carteira", tri(u(k("saldo")).valor), `${mes(k("saldo"))} · ${pctPronto(u(`${k("saldo")}_12m`).valor, 1)} em 12 meses`),
    cartao("Crédito / PIB", pctPronto(u(k("pib")).valor, 1), mes(k("pib"))),
    cartao("Taxa média de juros", pctPronto(u(k("taxa")).valor, 1), "a.a. · crédito novo"),
    cartao("Spread", `${num(u(k("spread")).valor, 1)} p.p.`, "taxa − custo de captação"),
    cartao("Inadimplência", pctPronto(u(k("inad")).valor, 2), "atraso acima de 90 dias"),
  ];
  if (g === "pf") base.push(cartao("Endividamento das famílias", pctPronto(u("endiv").valor, 1), `% da renda · ${mes("endiv")}`),
    cartao("Comprometimento de renda", pctPronto(u("compr").valor, 1), "com o serviço da dívida"));
  else base.push(cartao("Concessões no mês", tri(u(`${k("conc")}_sa`).valor), "dessazonalizadas"));
  return base;
}

/* ============ Juros ============ */
const GRUPOS_TESOURO = [
  ["Tesouro Prefixado", "Prefixado (LTN)"], ["Tesouro Prefixado com Juros Semestrais", "Prefixado com juros semestrais (NTN-F)"],
  ["Tesouro IPCA+", "IPCA+ (NTN-B Principal)"], ["Tesouro IPCA+ com Juros Semestrais", "IPCA+ com juros semestrais (NTN-B)"],
  ["Tesouro Selic", "Selic (LFT)"], ["Tesouro Renda+ Aposentadoria Extra", "Renda+"], ["Tesouro Educa+", "Educa+"],
  ["Tesouro IGPM+ com Juros Semestrais", "IGP-M+ com juros semestrais (NTN-C)"],
];

function variacaoSemana(tes, t) {
  const c = tes.curvas["1 semana"];
  if (!c) return null;
  const ponto = [...c.prefixado, ...c.ipca].find((p) => p.vencimento === t.vencimento && p.titulo === t.tipo);
  return ponto ? t.taxa_compra - ponto.taxa : null;
}

function interpolar(pontos, anos) {
  if (!pontos || !pontos.length || anos < pontos[0].anos || anos > pontos[pontos.length - 1].anos) return null;
  const k = pontos.findIndex((p) => p.anos >= anos);
  if (pontos[k].anos === anos || k === 0) return pontos[k].taxa;
  const a = pontos[k - 1], b = pontos[k];
  return a.taxa + ((anos - a.anos) / (b.anos - a.anos)) * (b.taxa - a.taxa);
}
let REF_TITULOS = "oficial";

// Tabela de títulos: mesma estrutura nas duas referências (oficial = data base do Tesouro Transparente; tempo real = não oficial)
function tabelaTitulos(tes, modo) {
  const tr = tes.tempo_real;
  const oficial = Object.fromEntries(tes.titulos.map((t) => [`${t.tipo}|${t.vencimento}`, t]));
  const lista = modo === "agora" && tr ? tr.titulos : tes.titulos;
  return GRUPOS_TESOURO.filter(([tipo]) => lista.some((t) => t.tipo === tipo)).map(([tipo, nome]) => `
    <div><div class="sub" style="margin:4px 0 6px;color:var(--ambar)">${esc(nome)}</div><table class="tabela">
      <tr><th>Vencimento</th><th>Taxa compra</th><th>${modo === "agora" ? "vs. oficial" : "Var. 1 sem."}</th><th>PU compra</th>${modo === "agora" ? "<th>Hora</th>" : ""}</tr>
      ${lista.filter((t) => t.tipo === tipo).map((t) => {
        const o = oficial[`${t.tipo}|${t.vencimento}`];
        const v = modo === "agora" ? (o ? t.taxa_compra - o.taxa_compra : null) : variacaoSemana(tes, t);
        return `<tr class="clicavel" data-id="${esc(t.id)}"><td>${dataBR(t.vencimento)}</td><td>${num(t.taxa_compra, 2)}%</td>
          <td class="${v == null ? "" : v > 0 ? "neg" : "pos"}">${v == null ? "—" : `${v > 0 ? "+" : ""}${num(v * 100, 0)} bp`}</td><td>R$ ${num(t.pu_compra, 2)}</td>
          ${modo === "agora" ? `<td class="sub">${esc((t.precificado_em || "").slice(11, 16))}</td>` : ""}</tr>`; }).join("")}
    </table></div>`).join("");
}

function notaTitulos(tes, modo) {
  const tr = tes.tempo_real;
  return modo === "agora" && tr
    ? `<b>Tempo real · não oficial:</b> taxas que o site do Tesouro Direto pratica agora (preços de ${dataBR(tr.precificado_em.slice(0, 10))} às ${tr.precificado_em.slice(11, 16)}),
       lidas de um endereço interno do site, sem documentação nem garantia, e conferidas contra a última taxa oficial antes de publicar.
       "vs. oficial" compara com a data base de ${dataBR(tes.data_base)}. Atualizado 3 vezes por dia útil.`
    : `<b>Oficial:</b> taxa e preço de compra da manhã de ${dataBR(tes.data_base)} nos dados abertos do Tesouro Nacional (Tesouro Transparente),
       publicados com 1 a 2 dias úteis de atraso. Variação em pontos-base contra a curva de 1 semana antes.`;
}

// Produtos › Índices: retornos mensais e spread de crédito (ANBIMA: IMA, IDA, IDkA; Banco Central: CDI e IPCA) — pipeline/indices_rf.py
// Dois grupos: IPCA+ (NTN-B x debêntures IPCA) e CDI+ (debêntures CDI x CDI)
const GRUPOS_INDICES = {
  ipca: { nome: "IPCA+", indices: ["IMA-B", "IMA-B 5", "IMA-B 5+", "IDA-IPCA Infra", "IDA-IPCA ex-Infra"], bases: [["nominal", "Nominal"], ["ipca", "Acima do IPCA"], ["cdi", "Acima do CDI"]],
    spreads: [["IDA-IPCA Infra", "IDA-IPCA Infra (incentivadas)"], ["IDA-IPCA ex-Infra", "IDA-IPCA ex-Infra (tributadas)"]] },
  di: { nome: "CDI+", indices: ["IDA-DI", "CDI"], bases: [["nominal", "Nominal"], ["cdi", "Acima do CDI"]], spreads: [["IDA-DI", "IDA-DI (CDI + spread)"]] },
};
let GRUPO_INDICES = "ipca";

async function paginaIndices() {
  const R = await dados("dados/indices_rf.json").catch(() => null);
  if (!R || !R.meses.length) { app.innerHTML = `<p class="erro">Índices ainda não gerados (pipeline/indices_rf.py).</p>`; return; }
  const M = R.meses, n = M.length, RS = R.resumo || {}, T = R.taxas || {};
  const mesBR = (m) => `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][+m.slice(5) - 1]}/${m.slice(2, 4)}`;
  const acumular = (rs) => rs.reduce((a, r) => a * (1 + (r ?? 0)), 1) - 1;
  const bcs = ["CDI", "IPCA"];
  // spread: debênture IPCA = taxa média da carteira - IDkA IPCA de duration mais próxima; IDA-DI = taxa média (já é CDI + x)
  const spread = (nm) => M.map((m, i) => {
    const d = T[nm] && T[nm][i];
    if (!d) return [R.datas[i], null];
    if (nm === "IDA-DI") return [R.datas[i], d.taxa];
    const anos = (d.duration || 0) / 252, idk = anos < 2.5 ? "IDkA IPCA 2A" : anos < 4 ? "IDkA IPCA 3A" : "IDkA IPCA 5A";
    const t = T[idk] && T[idk][i];
    return [R.datas[i], t && t.taxa != null ? +(d.taxa - t.taxa).toFixed(2) : null];
  });

  const desenhar = () => {
    const G = GRUPOS_INDICES[GRUPO_INDICES];
    const nomes = G.indices.filter((nm) => R.retornos[nm]);
    limparGraficos();
    app.innerHTML = `<div class="cabecalho"><div><h1>Índices</h1>
        <div class="sub">Retornos mensais e spread de crédito · ANBIMA (IMA, IDA) e Banco Central (CDI, IPCA) · último dado ${dataBR(R.datas[n - 1])}</div></div></div>
      <div class="abas" id="grupo-indices">${Object.entries(GRUPOS_INDICES).map(([k, g]) => `<a href="#" data-k="${k}" class="${k === GRUPO_INDICES ? "ativo" : ""}">${g.nome}</a>`).join("")}</div>
      <div class="grade">
        <div class="painel largo"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Retorno mês a mês</h2>
          <div class="seletor" id="rf-base">${G.bases.map(([k, r], i) => `<button data-k="${k}" class="${i ? "" : "ativo"}">${r}</button>`).join("")}</div></div>
          <div class="rolagem" id="tab-rf"></div>
          <div class="nota">No ano, 12 e 24 meses: retornos publicados pela ANBIMA no último dia; CDI e IPCA, meses já divulgados pelo Banco Central.
            "Acima do IPCA" = (1 + retorno) / (1 + IPCA) − 1; "Acima do CDI" = (1 + retorno) / (1 + CDI) − 1.
            Os IDAs só têm a série mês a mês a partir de nov/26 (a ANBIMA não abre o histórico); antes disso, "—". * mês corrente, parcial.</div></div>
        <div class="painel largo"><h2>Retorno mensal</h2><div class="grafico alto" id="gj-rf-barras"></div></div>
        <div class="painel largo"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Retorno acumulado</h2>
          <div class="seletor" id="rf-janela">${[["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["ano", "No ano"], ["tudo", "Desde 2020"]].map(([k, r]) =>
            `<button data-k="${k}" class="${k === "12" ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
          <div class="grafico alto" id="gj-rf-acum"></div><div class="nota">Base 100 no início do período.</div></div>
        <div class="painel largo"><h2>Spread de crédito</h2><div class="grafico alto" id="gj-rf-spread"></div>
          <div class="nota">${GRUPO_INDICES === "ipca"
            ? "Taxa média das debêntures do índice (IPCA + % a.a., ponderada pelo peso) menos a taxa da NTN-B de duration mais próxima (IDkA IPCA 2, 3 ou 5 anos), em pontos percentuais. Prêmio da isenção = spread das tributadas (ex-Infra) − spread das incentivadas (Infra). Proxy do spread de mercado."
            : "Taxa média das debêntures CDI + spread do IDA-DI (% a.a. sobre o CDI, ponderada pelo peso; as cotadas em % do CDI ficam de fora). Proxy do spread de mercado."}
            Série a partir de nov/26.</div></div>
      </div>`;

    // ---- tabela mês a mês ----
    const tabela = (base) => {
      const ref = base === "ipca" ? "IPCA" : "CDI";
      const fechados = M.map((m, i) => i).filter((i) => R.retornos[ref][i] != null);
      const refJanela = (k) => { if (k === "ano") return acumular(fechados.filter((i) => M[i].startsWith(M[n - 1].slice(0, 4))).map((i) => R.retornos[ref][i]));
        const idx = fechados.slice(-(k === "m12" ? 12 : 24)); return idx.length === (k === "m12" ? 12 : 24) ? acumular(idx.map((i) => R.retornos[ref][i])) : null; };
      const janelaBC = (nm, k) => { const f = M.map((m, i) => i).filter((i) => R.retornos[nm][i] != null);
        if (k === "ano") return acumular(f.filter((i) => M[i].startsWith(M[n - 1].slice(0, 4))).map((i) => R.retornos[nm][i]));
        const q = k === "m12" ? 12 : 24, idx = f.slice(-q); return idx.length === q ? acumular(idx.map((i) => R.retornos[nm][i])) : null; };
      const janela = (nm, k) => (bcs.includes(nm) ? janelaBC(nm, k) : RS[nm] && RS[nm][k] != null ? RS[nm][k] / 100 : null);
      const aj = (v, b) => (v == null || base === "nominal" ? v : b == null ? null : (1 + v) / (1 + b) - 1);
      const cols = [...G.indices.filter((nm) => R.retornos[nm] && (base === "nominal" || nm !== ref)), ...(GRUPO_INDICES === "ipca" && base === "nominal" ? ["IPCA"] : [])];
      const cel = (v) => `<td class="${classeSinal(v)}">${pct(v, 2)}</td>`;
      const ult = Array.from({ length: Math.min(24, n) }, (_, k) => n - 1 - k);
      document.getElementById("tab-rf").innerHTML = `<table class="tabela"><tr><th style="text-align:left">Período</th>${cols.map((c) => `<th>${c}</th>`).join("")}</tr>
        ${[["ano", "No ano"], ["m12", "12 meses"], ["m24", "24 meses"]].map(([k, r]) =>
          `<tr><td style="text-align:left"><b>${r}</b></td>${cols.map((c) => cel(aj(janela(c, k), refJanela(k)))).join("")}</tr>`).join("")}
        ${ult.map((i) => `<tr><td style="text-align:left">${mesBR(M[i])}${R.parcial && i === n - 1 ? " *" : ""}</td>${cols.map((c) =>
          cel(aj(R.retornos[c][i], R.retornos[ref][i]))).join("")}</tr>`).join("")}</table>`;
    };
    tabela("nominal");
    document.getElementById("rf-base").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      document.querySelectorAll("#rf-base button").forEach((x) => x.classList.toggle("ativo", x === b));
      tabela(b.dataset.k);
    });

    // ---- barras mensais ----
    grafico(document.getElementById("gj-rf-barras"), { rotulos: M.map(mesBR), eixoEsq: "pct", janela: 24,
      series: nomes.map((nm) => ({ nome: nm, tipo: "bar", valores: R.retornos[nm] })) });

    // ---- acumulado ----
    const acum = (jan) => {
      const ano = M[n - 1].slice(0, 4);
      const ini = jan === "tudo" ? 0 : jan === "ano" ? M.findIndex((m) => m.startsWith(ano)) : Math.max(0, n - +jan);
      const datas = [R.datas[ini - 1] || `${M[ini]}-01`, ...R.datas.slice(ini)];
      const el = document.getElementById("gj-rf-acum"), velho = echarts.getInstanceByDom(el);
      if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
      grafico(el, { xTempo: true, eixoEsq: "numero", series: nomes.map((nm) => {
        let v = 100; const pts = [[datas[0], 100]];
        R.retornos[nm].slice(ini).forEach((r, i) => { if (r == null) return; v *= 1 + r; pts.push([datas[i + 1], +v.toFixed(2)]); });
        return { nome: nm, valores: pts, tipo: "line" };
      }) });
    };
    acum("12");
    document.getElementById("rf-janela").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      document.querySelectorAll("#rf-janela button").forEach((x) => x.classList.toggle("ativo", x === b));
      acum(b.dataset.k);
    });

    // ---- spread ----
    const sp = G.spreads.map(([nm, rot]) => ({ nome: rot, valores: spread(nm), tipo: "line" }));
    if (GRUPO_INDICES === "ipca") {
      const a = spread("IDA-IPCA ex-Infra"), b = spread("IDA-IPCA Infra");
      sp.push({ nome: "Prêmio da isenção (ex-Infra − Infra)", tipo: "line", tracejado: true,
        valores: a.map(([d, v], i) => [d, v != null && b[i][1] != null ? +(v - b[i][1]).toFixed(2) : null]) });
    }
    grafico(document.getElementById("gj-rf-spread"), { xTempo: true, eixoEsq: "pctPronto", series: sp });

    document.getElementById("grupo-indices").addEventListener("click", (ev) => {
      const a = ev.target.closest("a[data-k]"); if (!a) return;
      ev.preventDefault(); GRUPO_INDICES = a.dataset.k; desenhar();
    });
  };
  desenhar();
}

// gráficos de curva do Comitê (Brasil · Panorama Local) que saem da Política monetária e entram na aba Juros
const CURVAS_PARA_JUROS = /^(Yield soberano do Brasil|Curva de juros \(DI futuro\)|Taxas (nominais|reais) .*por vencimento|Inclinação da curva (real|prefixada)|Inflação implícita por vencimento)/;
async function paginaJuros() {
  const [di, tes] = await Promise.all([dados("dados/curva_di.json").catch(() => null), dados("dados/tesouro.json")]);
  app.innerHTML = `
    <div class="cabecalho"><div><h1>Brasil · Juros</h1><div class="sub">Curvas DI (B3, fim do dia) e Tesouro Direto · taxas em % a.a. ·
      Tesouro oficial com <b>referência ${dataBR(tes.data_base)}</b> (o Tesouro Transparente publica com 1–2 dias úteis de atraso)</div></div>
      <a class="botao" href="downloads/juros.xlsx" download>Baixar planilha de Juros</a></div>
    <div class="grade">
      <div data-info="curva_di" class="painel"><h2>Curva DI x Pré (B3)</h2><div class="grafico alto" id="gj-di"></div></div>
      <div data-info="di_ipca" class="painel"><h2>Curva DI x IPCA, juro real (B3) · a partir de 3 meses</h2><div class="grafico alto" id="gj-dic"></div></div>
      <div data-info="tesouro_ipca" class="painel largo"><h2>Tesouro IPCA+ (juro real) — oficial · ref. ${dataBR(tes.data_base)}</h2><div class="grafico alto" id="gj-ipca"></div></div>
      <div data-info="tesouro_pre" class="painel largo"><h2>Tesouro prefixado — oficial · ref. ${dataBR(tes.data_base)}</h2><div class="grafico alto" id="gj-pre"></div></div>
      <div data-info="inflacao_implicita" class="painel largo"><h2>Inflação implícita (prefixado × IPCA+) — oficial · ref. ${dataBR(tes.data_base)}</h2><div class="grafico alto" id="gj-impl"></div></div>
      <div data-info="vertices" class="painel largo"><h2>Taxas DI por prazo (B3)</h2><div class="rolagem" id="tab-vertices"></div>
        <div class="nota">Interpolação linear da curva DI nos prazos (anos de 252 dias úteis). DI x IPCA = juro real.</div></div>
      <div data-info="titulos" class="painel largo"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Títulos do Tesouro Direto</h2>
        <div class="seletor" id="ref-titulos"><button data-k="oficial">Oficial · data base ${dataBR(tes.data_base)}</button>
          <button data-k="agora" ${tes.tempo_real ? "" : "disabled title=\"Sem preço do momento mais novo que a data base\""}>Tempo real · não oficial${tes.tempo_real ? ` · ${tes.tempo_real.precificado_em.slice(11, 16)}` : ""}</button></div></div>
        <div class="grade" id="tab-tit"></div>
        <div class="nota" id="nota-tit"></div>
        <div class="nota">Clique num título para ver o histórico oficial de taxa e preço no gráfico abaixo.</div></div>
      <div data-info="titulos" class="painel largo" id="painel-titulo"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0" id="titulo-hist">Taxa × preço</h2>
        <label class="sub">Título: <select id="sel-titulo" class="filtro" style="width:auto;display:inline-block">
          ${GRUPOS_TESOURO.filter(([tipo]) => tes.titulos.some((t) => t.tipo === tipo)).map(([tipo, nome]) => `<optgroup label="${esc(nome)}">
            ${tes.titulos.filter((t) => t.tipo === tipo).map((t) => `<option value="${esc(t.id)}">${esc(t.tipo)} ${dataBR(t.vencimento)}</option>`).join("")}</optgroup>`).join("")}
        </select></label></div>
        <div class="grafico alto" id="gj-hist"></div>
        <div class="nota">Histórico oficial (Tesouro Transparente) da taxa de compra e do preço unitário (PU) de compra da manhã, desde o lançamento do título.
          Taxa e preço andam em sentidos opostos: taxa sobe, preço cai (e vice-versa).</div></div>
    </div>
    <div class="grade" id="grade-comite-juros"></div>
    <div class="nota secao">A curva DI vem do arquivo "Taxas de Mercado para Swaps" da B3 (fim de dia). As curvas do Tesouro usam a taxa de compra
      do Tesouro Direto: título sem cupom e, nos prazos onde ele não existe, o título com juros semestrais. A inflação implícita é calculada nos
      vencimentos do IPCA+ e dos prefixados onde as duas curvas existem, interpolando a outra curva, sem extrapolar.</div>`;
  // curvas do Comitê de Alocação (vieram da Política monetária)
  const areaComite = document.getElementById("grade-comite-juros");
  Promise.all([dados("dados/comite.json").catch(() => null), dados("dados/offshore.json").catch(() => null)]).then(([cm, off]) => {
    if (!cm || !document.body.contains(areaComite)) return;
    desenharLista(areaComite, "juroscm", "local-juros",
      (ini, fim) => listaComite(cm.series, cm, off, di, "local", "juros", ini, fim).filter((g) => CURVAS_PARA_JUROS.test(g.t)), "comite");
  });

  const rotulos = Object.keys(tes.curvas);
  const porData = (fonte, campo, maxAnos, minAnos = 0) => rotulos
    .filter((r) => fonte[r] && fonte[r][campo] && fonte[r][campo].length)
    .map((r, i) => ({ nome: fonte === tes.curvas && r === "hoje" ? "último oficial" : r, valores: fonte[r][campo].filter((p) => p.anos <= maxAnos && p.anos >= minAnos).map((p) => [p.anos, p.taxa]),
      tipo: "line", cor: PALETA_DATAS[i], tracejado: i > 0 }));
  const datas = (fonte) => rotulos.filter((r) => fonte[r]).map((r) => `${fonte === tes.curvas && r === "hoje" ? "último oficial" : r}: ${dataBR(fonte[r].data)}`).join(" · ");
  const notaDatas = (id, fonte) => document.getElementById(id).insertAdjacentHTML("afterend", `<div class="nota">${datas(fonte)}</div>`);
  if (di) {
    grafico(document.getElementById("gj-di"), { xNome: "anos (dias úteis/252)", eixoEsq: "pctPronto", series: porData(di.curvas, "pre", 10) });
    grafico(document.getElementById("gj-dic"), { xNome: "anos (dias úteis/252)", eixoEsq: "pctPronto", series: porData(di.curvas, "ipca", 10, 0.25) });
    notaDatas("gj-di", di.curvas); notaDatas("gj-dic", di.curvas);
  } else {
    document.getElementById("gj-di").innerHTML = document.getElementById("gj-dic").innerHTML = `<p class="sub">Curva DI indisponível.</p>`;
  }
  grafico(document.getElementById("gj-pre"), { xNome: "anos até o vencimento", eixoEsq: "pctPronto", series: porData(tes.curvas, "prefixado", 99) });
  grafico(document.getElementById("gj-ipca"), { xNome: "anos até o vencimento", eixoEsq: "pctPronto", series: porData(tes.curvas, "ipca", 99) });
  grafico(document.getElementById("gj-impl"), { xNome: "anos até o vencimento", eixoEsq: "pctPronto", series: porData(tes.curvas, "inflacao_implicita", 99) });
  ["gj-pre", "gj-ipca", "gj-impl"].forEach((id) => notaDatas(id, tes.curvas));

  if (di) {
    const datasDi = Object.keys(di.curvas);
    const prazos = [[0.5, "6 meses"], [1, "1 ano"], [2, "2 anos"], [3, "3 anos"], [5, "5 anos"], [10, "10 anos"]];
    const linhas = (campo) => prazos.map(([a, r]) => `<tr><td>${r}</td>${datasDi.map((d) => `<td>${pctPronto(interpolar(di.curvas[d][campo], a))}</td>`).join("")}</tr>`).join("");
    document.getElementById("tab-vertices").innerHTML = `<table class="tabela">
      <tr><th>DI x Pré</th>${datasDi.map((d) => `<th>${d}<br><span class="sub">${dataBR(di.curvas[d].data)}</span></th>`).join("")}</tr>${linhas("pre")}
      <tr><th>DI x IPCA</th>${datasDi.map(() => "<th></th>").join("")}</tr>${linhas("ipca")}</table>`;
  }

  const mostrarTitulos = (modo) => {
    REF_TITULOS = modo === "agora" && tes.tempo_real ? "agora" : "oficial";
    document.querySelectorAll("#ref-titulos button").forEach((x) => x.classList.toggle("ativo", x.dataset.k === REF_TITULOS));
    document.getElementById("tab-tit").innerHTML = tabelaTitulos(tes, REF_TITULOS);
    document.getElementById("nota-tit").innerHTML = notaTitulos(tes, REF_TITULOS);
  };
  document.getElementById("ref-titulos").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (b && !b.disabled) mostrarTitulos(b.dataset.k);
  });
  mostrarTitulos(REF_TITULOS);

  // Gráfico taxa × preço sempre visível; o título vem do seletor ou de um clique na tabela
  let gHist = null;
  const sel = document.getElementById("sel-titulo");
  const desenharTitulo = async (id, rolar = false) => {
    const t = await dados(`dados/tesouro/${id}.json`).catch(() => null);
    if (!document.getElementById("titulo-hist")) return;  // trocou de aba enquanto carregava
    if (!t) { document.getElementById("gj-hist").innerHTML = `<p class="sub">Histórico indisponível para este título.</p>`; return; }
    sel.value = id;
    document.getElementById("titulo-hist").textContent = `Taxa × preço · ${t.tipo} ${dataBR(t.vencimento)} — oficial`;
    if (gHist) { gHist.dispose(); graficos.splice(graficos.indexOf(gHist), 1); }
    gHist = grafico(document.getElementById("gj-hist"), { xTempo: true, eixoEsq: "preco", eixoDir: "pctPronto", series: [
      { nome: "PU compra (R$)", valores: t.datas.map((d, i) => [d, t.pu_compra[i] || null]), tipo: "line", cor: COR.azul },
      { nome: "Taxa compra (% a.a.)", valores: t.datas.map((d, i) => [d, t.taxa_compra[i] || null]), tipo: "line", eixo: "dir", cor: COR.ambar }] });
    if (rolar) document.getElementById("painel-titulo").scrollIntoView({ behavior: "smooth", block: "center" });
  };
  sel.addEventListener("change", () => desenharTitulo(sel.value));
  document.getElementById("tab-tit").addEventListener("click", (ev) => {
    const tr = ev.target.closest("[data-id]"); if (tr) desenharTitulo(tr.dataset.id, true);
  });
  // começa no IPCA+ mais longo sem cupom (ou no primeiro da lista)
  const ipcaLongo = tes.titulos.filter((t) => t.tipo === "Tesouro IPCA+").slice(-1)[0];
  if (sel.options.length) desenharTitulo(ipcaLongo ? ipcaLongo.id : sel.options[0].value);
}

/* ============ Agenda ============ */
const CATEGORIAS_AGENDA = {
  copom: ["Copom", COR.ambar], inflacao: ["Inflação", COR.vermelho], atividade: ["Atividade", COR.azul],
  trabalho: ["Emprego", COR.verde], bc: ["Banco Central", COR.ciano],
};
const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function linhaAgenda(e) {
  const [nome, cor] = CATEGORIAS_AGENDA[e.categoria] || CATEGORIAS_OFF[e.categoria] || [e.categoria, COR.cinza];
  const d = new Date(`${e.data}T12:00:00`);
  return `<tr><td>${dataBR(e.data)} <span class="sub">${DIAS_SEMANA[d.getDay()]}</span></td>
    <td style="text-align:left"><span style="color:${cor}">●</span> ${esc(nome)}</td>
    <td style="text-align:left;white-space:normal">${esc(e.evento)}${e.detalhe ? `<div class="sub" style="font-size:11px">${esc(e.detalhe)}</div>` : ""}</td>
    <td class="sub">${esc(e.fonte)}</td></tr>`;
}

function tabelaAgenda(agenda, dias, filtro = "todos") {
  if (!agenda || !agenda.eventos) return `<p class="sub">Agenda indisponível.</p>`;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const limite = new Date(hoje); limite.setDate(limite.getDate() + dias);
  const lista = agenda.eventos.filter((e) => {
    const d = new Date(`${e.data}T12:00:00`);
    return d >= hoje && d <= limite && (filtro === "todos" || e.categoria === filtro);
  });
  if (!lista.length) return `<p class="sub">Nenhum evento no período.</p>`;
  return `<div class="rolagem rolagem-y"><table class="tabela"><tr><th>Data</th><th style="text-align:left">Tipo</th>
    <th style="text-align:left">Evento</th><th>Fonte</th></tr>${lista.map(linhaAgenda).join("")}</table></div>`;
}

// Calendário mensal da agenda (domingo a sábado): cada dia com o que é divulgado; dias passados ficam em cinza
function calendarioAgenda(agenda, mesAbs, filtro = "todos") {
  if (!agenda || !agenda.eventos) return `<p class="sub">Agenda indisponível.</p>`;
  const ano = Math.floor(mesAbs / 12), mes = mesAbs % 12;
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = iso(new Date());
  const porDia = {};
  agenda.eventos.filter((e) => filtro === "todos" || e.categoria === filtro).forEach((e) => (porDia[e.data] = porDia[e.data] || []).push(e));
  const primeiro = new Date(ano, mes, 1), dias = new Date(ano, mes + 1, 0).getDate();
  const celulas = [];
  for (let i = 0; i < primeiro.getDay(); i++) celulas.push('<div class="cal-dia cal-fora"></div>');
  for (let d = 1; d <= dias; d++) {
    const k = iso(new Date(ano, mes, d)), evs = porDia[k] || [];
    celulas.push(`<div class="cal-dia${k < hoje ? " cal-passado" : ""}${k === hoje ? " cal-hoje" : ""}"><div class="cal-num">${d}</div>
      ${evs.map((e) => {
        const [n, cor] = CATEGORIAS_AGENDA[e.categoria] || CATEGORIAS_OFF[e.categoria] || [e.categoria, COR.cinza];
        return `<div class="cal-ev" style="border-left-color:${cor}" title="${esc(`${n} · ${e.evento}${e.detalhe ? ` — ${e.detalhe}` : ""} (${e.fonte})`)}">${esc(e.evento)}</div>`;
      }).join("")}</div>`);
  }
  while (celulas.length % 7) celulas.push('<div class="cal-dia cal-fora"></div>');
  const prefixo = `${ano}-${String(mes + 1).padStart(2, "0")}`;
  const lista = Object.keys(porDia).filter((k) => k.startsWith(prefixo)).sort().flatMap((k) => porDia[k]);
  return `<div class="cal-grade">${DIAS_SEMANA.map((s) => `<div class="cal-cab">${s}</div>`).join("")}${celulas.join("")}</div>
    <h3 style="margin-top:14px">Lista do mês (${lista.length})</h3>
    ${lista.length ? `<div class="rolagem"><table class="tabela"><tr><th>Data</th><th style="text-align:left">Tipo</th><th style="text-align:left">Evento</th><th>Fonte</th></tr>
      ${lista.map(linhaAgenda).join("")}</table></div>` : '<p class="sub">Nenhum evento neste mês.</p>'}`;
}

const dataHoraBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}` : "—");

function listaNoticias(itens, maximo = 300, botaoMais = false) {
  if (!itens.length) return `<p class="sub">Nenhuma manchete no período.</p>`;
  const resto = itens.length - maximo;
  const mais = botaoMais && resto > 0 ? `<div style="text-align:center;margin-top:8px"><button class="botao" data-mais-noticias>Mostrar mais ${num(Math.min(resto, 300), 0)} (faltam ${num(resto, 0)})</button></div>` : "";
  return `<div class="rolagem rolagem-y"><table class="tabela">
    ${itens.slice(0, maximo).map((n) => `<tr><td class="sub">${dataHoraBR(n.data)}</td>
      <td style="text-align:left;white-space:normal"><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.titulo)}</a>
        ${(n.empresas || []).map((id) => `<a class="etiqueta" href="#/on/empresa/${esc(id)}">${esc(id)}</a>`).join("")}</td>
      <td class="sub">${esc(n.fonte)}${n.tipo === "mercado" ? "" : ' <span class="etiqueta">oficial</span>'}</td></tr>`).join("")}</table></div>${mais}`;
}

// lado: "on" (Brasil), "off" (exterior) ou "cons" (os dois)
async function paginaNoticias(lado = "on") {
  const quer = (l) => lado === "cons" || lado === l;
  const [nOn, aOn, nOff, aOff] = await Promise.all([
    quer("on") ? dados("dados/noticias.json").catch(() => null) : null, quer("on") ? dados("dados/agenda.json").catch(() => null) : null,
    quer("off") ? dados("dados/noticias_offshore.json").catch(() => null) : null, quer("off") ? dados("dados/agenda_offshore.json").catch(() => null) : null,
  ]);
  const marcar = (n, origem) => ((n && n.itens) || []).map((i) => ({ ...i, origem, tipo: i.tipo || "oficial" }));
  const itens = [...marcar(nOn, "Brasil"), ...marcar(nOff, "Mundo")].sort((a, b) => b.data.localeCompare(a.data));
  const agenda = { eventos: [...((aOn && aOn.eventos) || []), ...((aOff && aOff.eventos) || [])].sort((a, b) => a.data.localeCompare(b.data)) };
  const categorias = { ...(quer("on") ? CATEGORIAS_AGENDA : {}), ...(quer("off") ? CATEGORIAS_OFF : {}) };
  const fontes = (tipo) => [...new Set(itens.filter((n) => n.tipo === tipo).map((n) => n.fonte))].sort();
  const filtros = [["todas", "Todas"], ["tipo:mercado", "Mercado"], ["tipo:oficial", "Oficiais"]];
  let filtro = "tipo:mercado", categoria = "todos", editoria = "todas", origem = "tudo";
  // Consolidado: botões para separar as notícias do Brasil e do Mundo
  const ORIGENS = [["tudo", "Tudo"], ["Brasil", "Brasil"], ["Mundo", "Mundo"]];
  const EDITORIAS = [["todas", "Todas"], ["politica", "Política"], ["economia", "Economia e finanças"], ["empresas", "Empresas"]];
  const comEditoria = lado !== "off";
  const titulo = { on: "Notícias e agenda", off: "Mundo · Notícias e agenda", cons: "Consolidado · Notícias e agenda" }[lado];
  const jornais = { on: "Valor Econômico, Folha, Estadão, Brazil Journal e InfoMoney", off: "WSJ, Financial Times, CNBC, MarketWatch, The Guardian e BBC",
    cons: "jornais do Brasil e do exterior" }[lado];
  const oficiais = { on: "Banco Central, IBGE, CVM e Agência Brasil", off: "Federal Reserve e BCE", cons: "Banco Central, IBGE, CVM, Agência Brasil, Fed e BCE" }[lado];
  // Agenda em cima e notícias embaixo, cada uma na largura toda e mais alta (Brasil, Mundo e Consolidado)
  const painelNoticias = `
      <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Notícias</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${lado === "cons" ? `<div class="seletor seletor-editoria" id="filtro-origem">${ORIGENS.map(([k, r]) => `<button data-k="${k}" class="${k === origem ? "ativo" : ""}">${r}</button>`).join("")}</div>` : ""}
        ${comEditoria ? `<div class="seletor seletor-editoria" id="filtro-editoria">${EDITORIAS.map(([k, r]) => `<button data-k="${k}" class="${k === editoria ? "ativo" : ""}">${r}</button>`).join("")}</div>` : ""}</div></div>
        <div class="seletor" id="filtro-fonte" style="margin-bottom:8px">${filtros.map(([k, r]) => `<button data-k="${k}" class="${k === filtro ? "ativo" : ""}">${r}</button>`).join("")}
          ${[...fontes("mercado"), ...fontes("oficial")].map((f) => `<button data-k="fonte:${esc(f)}">${esc(f)}</button>`).join("")}</div>
        <div id="lista-noticias"></div>
        <div class="nota">Mercado: desde o 1º dia do mês (nos primeiros dias, a última semana). Oficiais: últimas semanas. Sempre da mais recente para a mais antiga. O texto completo fica no site de cada
          fonte (alguns jornais exigem assinatura). Editoria: a seção do jornal de onde veio a manchete; manchete de economia que cita uma empresa
          da lista vai para Empresas. Etiquetas: empresas da lista citadas na manchete.</div></div>`;
  const painelAgenda = `
      <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Agenda</h2>
        <div class="seletor" id="mes-ag"><button data-m="-1" title="mês anterior">‹</button><button data-m="0" class="ativo" id="mes-ag-nome" title="voltar ao mês atual"></button>
          <button data-m="1" title="próximo mês">›</button></div></div>
        <div class="seletor" id="filtro-ag" style="margin-bottom:8px">
          <button data-k="todos" class="ativo">Todos</button>
          ${Object.entries(categorias).map(([k, [n, c]]) => `<button data-k="${k}"><span style="color:${c}">●</span> ${n}</button>`).join("")}
        </div>
        <div id="tab-agenda"></div>
        <div class="nota">Calendário desde o 1º dia de dois meses atrás: o que já foi divulgado continua no dia (em cinza); hoje fica destacado.
          Passe o mouse sobre um evento para ver o detalhe. Datas oficiais${quer("on") ? " do Banco Central, IBGE e FGV" : ""}${lado === "cons" ? " e" : ""}${quer("off") ? " do Fed, do BCE, do FRED (divulgações dos EUA) e do Eurostat" : ""}; podem mudar.
          Horários convertidos para Brasília.</div></div>`;
  app.innerHTML = `
    <div class="cabecalho"><div><h1>${titulo}</h1><div class="sub">Notícias de mercado (${jornais}) e oficiais (${oficiais}) · só a manchete, com link para a fonte</div></div></div>
    ${abasNoticias({ cons: "", on: "brasil", off: "mundo" }[lado], await eleicoesAtivas())}
    <div class="grade grade-empilhada"><div id="bloco-agenda">${painelAgenda}</div><div id="bloco-noticias">${painelNoticias}</div></div>`;
  // Notícias e agenda em abas separadas; a última aba escolhida fica guardada neste navegador
  let aba = "noticias";
  try { aba = localStorage.getItem("aba-noticias-agenda") || "noticias"; } catch (e) { /* sem armazenamento */ }
  const mostrarAba = (k) => {
    document.querySelectorAll("#abas-not-ag a[data-k]").forEach((a) => a.classList.toggle("ativo", a.dataset.k === k));
    document.getElementById("bloco-agenda").style.display = k === "agenda" ? "" : "none";
    document.getElementById("bloco-noticias").style.display = k === "noticias" ? "" : "none";
    try { localStorage.setItem("aba-noticias-agenda", k); } catch (e) { /* sem armazenamento */ }
  };
  document.getElementById("abas-not-ag").addEventListener("click", (ev) => { const a = ev.target.closest("a[data-k]"); if (a) { ev.preventDefault(); mostrarAba(a.dataset.k); } });
  mostrarAba(aba);
  const passa = (n) => {
    if (lado === "cons" && origem !== "tudo" && n.origem !== origem) return false;
    if (comEditoria && editoria !== "todas" && (n.categoria || "economia") !== editoria) return false;
    if (filtro === "todas") return true;
    const [campo, valor] = filtro.split(":");
    return n[campo] === valor;
  };
  // a lista abre com 300 manchetes; "Mostrar mais" vai trazendo as anteriores do mês (300 por vez); trocar o filtro volta a 300
  let limiteNoticias = 300;
  const desenharNoticias = (manter = false) => {
    if (!manter) limiteNoticias = 300;
    document.getElementById("lista-noticias").innerHTML = listaNoticias(itens.filter(passa), limiteNoticias, true);
  };
  document.getElementById("lista-noticias").addEventListener("click", (ev) => {
    if (!ev.target.closest("[data-mais-noticias]")) return;
    limiteNoticias += 300;
    desenharNoticias(true);
  });
  const hojeAg = new Date(), mesHoje = hojeAg.getFullYear() * 12 + hojeAg.getMonth();
  let mesAg = mesHoje;
  const inicioAg = [aOn, aOff].map((a) => a && a.inicio).filter(Boolean).sort()[0];
  const mesDe = (d) => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1;
  const mesMin = inicioAg ? mesDe(inicioAg) : mesHoje - 2;
  const mesMax = Math.max(mesHoje, agenda.eventos.length ? mesDe(agenda.eventos[agenda.eventos.length - 1].data) : mesHoje);
  const desenharAgenda = () => {
    document.getElementById("mes-ag-nome").textContent = `${MESES[mesAg % 12]}/${Math.floor(mesAg / 12)}`;
    document.querySelector('#mes-ag [data-m="-1"]').disabled = mesAg <= mesMin;
    document.querySelector('#mes-ag [data-m="1"]').disabled = mesAg >= mesMax;
    document.getElementById("tab-agenda").innerHTML = calendarioAgenda(agenda, mesAg, categoria);
  };
  const seletor = (id, aoEscolher) => document.getElementById(id).addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    document.querySelectorAll(`#${id} button`).forEach((x) => x.classList.toggle("ativo", x === b));
    aoEscolher(b);
  });
  seletor("filtro-fonte", (b) => { filtro = b.dataset.k; desenharNoticias(); });
  if (comEditoria) seletor("filtro-editoria", (b) => { editoria = b.dataset.k; desenharNoticias(); });
  if (lado === "cons") seletor("filtro-origem", (b) => { origem = b.dataset.k; desenharNoticias(); });
  seletor("filtro-ag", (b) => { categoria = b.dataset.k; desenharAgenda(); });
  document.getElementById("mes-ag").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b || b.disabled) return;
    const m = Number(b.dataset.m);
    mesAg = m === 0 ? mesHoje : Math.min(mesMax, Math.max(mesMin, mesAg + m));
    desenharAgenda();
  });
  desenharNoticias();
  desenharAgenda();
}

/* ============ Downloads ============ */
async function paginaDownloads() {
  app.innerHTML = `
    <div class="cabecalho"><div><h1>Downloads</h1><div class="sub">Planilhas atualizadas todo dia, com o histórico completo</div></div></div>
    <div class="grade" style="margin-bottom:14px">
      <div class="painel"><h2>Macro</h2><p class="sub" style="line-height:1.6">Uma aba por grupo de gráficos: inflação (IPCA, IGP-M, INCC, médias de 3 meses anualizadas),
        núcleos do IPCA, PIB trimestral e anual, IBC-Br, Selic e juro real, CDI e câmbio diários e expectativas do Focus.</p>
        <a class="botao" href="downloads/macro.xlsx" download>Baixar macro.xlsx</a></div>
      <div class="painel"><h2>Juros</h2><p class="sub" style="line-height:1.6">Curva DI x Pré e DI x IPCA (B3) nas datas de comparação, curvas do Tesouro,
        títulos à venda e o histórico diário de taxa e preço de cada título do Tesouro Direto.</p>
        <a class="botao" href="downloads/juros.xlsx" download>Baixar juros.xlsx</a></div>
    </div>
    <div class="nota" style="margin-bottom:14px">Cada gráfico do site também tem o botão ⤓, que baixa a série daquele gráfico em CSV (abre direto no Excel).</div>
    <div class="cabecalho"><div><h2 style="margin:0">Empresas</h2><div class="sub">Excel padrão de cada empresa: Cadastro, Demonstrações, Indicadores (LTM) e Dividendos, com histórico completo desde 2011</div></div>
      <input class="filtro" id="filtro" placeholder="buscar por nome ou ticker"></div>
    <div class="painel"><div class="rolagem"><table class="tabela"><thead><tr><th>Papel</th><th>Empresa</th><th>Último período</th><th></th></tr></thead><tbody></tbody></table></div></div>`;
  const corpo = app.querySelector("tbody");
  const desenhar = (f = "") => {
    const q = f.trim().toUpperCase();
    corpo.innerHTML = INDICE.filter((e) => !q || e.nome.toUpperCase().includes(q) || e.tickers.some((t) => t.includes(q)))
      .map((e) => `<tr><td>${esc(e.tickers.join(" / "))}</td><td>${esc(e.nome)}</td><td>${dataBR(e.ultimo_periodo)}</td>
        <td><a class="botao" href="downloads/${encodeURIComponent(e.id)}.xlsx" download>Baixar Excel</a></td></tr>`).join("");
  };
  desenhar();
  document.getElementById("filtro").addEventListener("input", (ev) => desenhar(ev.target.value));
}

/* ============ Offshore ============ */
const PLANO_OFFSHORE = {
  empresas: ["Empresas", "Empresas estrangeiras para comparação setorial.", [
    ["Comparáveis estrangeiras", "Receita, margens, endividamento e retorno de empresas listadas nos EUA.", "SEC EDGAR (balanços XBRL, API oficial)"]]],
};
const CATEGORIAS_OFF = { fed: ["Fed", COR.verde], bce: ["BCE", COR.roxo], eua: ["EUA (dados)", COR.azul], europa: ["Europa (dados)", COR.ciano] };
const SUBS_MACRO_OFF = [["global", "Global"], ["mercados", "Mercados"], ["eua", "Estados Unidos"], ["euro", "Europa (Zona do Euro)"], ["china", "China"]];
// Temas de cada país (mesma organização do Brasil); o tema vem do endereço #/off/macro/<país>/<tema>
const ABAS_PAIS_OFF = [["atividade", "Crescimento"], ["inflacao", "Inflação"], ["emprego", "Emprego"], ["monetaria", "Política monetária"],
  ["fiscal", "Política fiscal"], ["credito", "Crédito"], ["rv", "Renda variável"]];
// tema do país -> tema dos gráficos do Comitê de Alocação (EUA · Panorama Global) mostrados no fim da aba
const TEMA_COMITE_EUA = { atividade: "crescimento", inflacao: "inflacao", monetaria: "juros", fiscal: "fiscal", credito: "credito", rv: "rv" };

function desenharPaisOff(pais, off, cab, abas, mundo = null, ABA_PAIS_OFF = "atividade") {
  const B = off.bls || {}, R = off.fred || {}, F = off.fed || {}, E = off.bce || {}, Z = off.eurostat || {};
  const C = (mundo && mundo.china) || {};
  const u = (x) => ultimo(x);
  const mes = (x) => (u(x).data ? `${MESES[Number(u(x).data.slice(5, 7)) - 1]}/${u(x).data.slice(2, 4)}` : "");
  const tri = (x) => (u(x).data ? `${Math.ceil(Number(u(x).data.slice(5, 7)) / 3)}º tri/${u(x).data.slice(0, 4)}` : "");
  const t = (anos = 10, extra = {}) => ({ xTempo: true, inicioTempo: desde(anos), deslizante: true, eixoEsq: "pctPronto", ...extra });
  const meta = (x, v, nome) => ({ nome, valores: x && x.datas ? x.datas.map((d) => [d, v]) : [], tipo: "line", cor: COR.cinza, tracejado: true });
  const semFred = pais === "eua" && !off.fred;
  // cada aba: { fonte, cartoes, graficos: [{ id, t, info, largo, op }] }
  const D = pais === "china" ? {
    atividade: { fonte: "OCDE (dados do NBS)",
      cartoes: [cartao("PIB contra um ano antes", pctPronto(u(C.pib_12m).valor, 1), tri(C.pib_12m)), cartao("PIB tri/tri (dessaz.)", pctPronto(u(C.pib_tri).valor, 1), tri(C.pib_tri)),
        cartao("Exportações 12m", pctPronto(u(C.exportacoes_12m).valor, 1), `em dólares · ${mes(C.exportacoes_12m)}`), cartao("Importações 12m", pctPronto(u(C.importacoes_12m).valor, 1), mes(C.importacoes_12m)),
        cartao("Indicador antecedente", u(C.antecedente).valor != null ? num(u(C.antecedente).valor, 1) : "—", `OCDE · 100 = tendência · ${mes(C.antecedente)}`)],
      graficos: [
        { t: "PIB", info: "pib_china", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Tri/tri (dessaz.)", valores: Pares(C.pib_tri), cor: COR.azul }, { nome: "Contra o mesmo tri do ano anterior", valores: Pares(C.pib_12m), tipo: "line", eixo: "dir", cor: COR.ambar }] }) },
        { t: "Comércio exterior: exportações e importações (12 meses, em dólares)", info: "comercio_china", op: t(10, { series: [
          { nome: "Exportações", valores: Pares(C.exportacoes_12m), tipo: "line", cor: COR.verde }, { nome: "Importações", valores: Pares(C.importacoes_12m), tipo: "line", cor: COR.vermelho }] }) },
        { t: "Produção industrial e varejo (12 meses) — série interrompida", info: "descontinuada_china", aviso: true, op: t(3, { series: [
          { nome: "Valor adicionado da indústria", valores: Pares(C.producao_12m), tipo: "line", cor: COR.azul },
          { nome: "Vendas no varejo", valores: Pares(C.varejo_12m), tipo: "line", cor: COR.verde }] }) },
        { t: "Indicador antecedente e confiança", info: "antecedente_china", op: t(10, { eixoEsq: "numero", eixoDir: "numero", series: [
          { nome: "Indicador antecedente (OCDE, 100 = tendência)", valores: Pares(C.antecedente), tipo: "line", cor: COR.ambar },
          { nome: "Confiança do consumidor", valores: Pares(C.confianca_consumidor), tipo: "line", eixo: "dir", cor: COR.azul },
          { nome: "Confiança das empresas (saldo)", valores: Pares(C.confianca_empresas), tipo: "line", eixo: "dir", cor: COR.verde, tracejado: true }] }) }] },
    inflacao: { fonte: "OCDE (dados do NBS)",
      cartoes: [cartao("CPI 12 meses", pctPronto(u(C.cpi_12m).valor, 1), `meta do governo ~3% · ${mes(C.cpi_12m)}`), cartao("CPI no mês", pctPronto(u(C.cpi_mensal).valor, 1), mes(C.cpi_mensal))],
      graficos: [{ t: "Inflação ao consumidor (CPI)", info: "cpi_china", largo: true, op: t(10, { eixoDir: "pctPronto", series: [
        { nome: "Mensal", valores: Pares(C.cpi_mensal), cor: COR.azul }, { nome: "12 meses", valores: Pares(C.cpi_12m), tipo: "line", eixo: "dir", cor: COR.vermelho }] }) }] },
    emprego: { fonte: "NBS via DBnomics (série interrompida)",
      cartoes: [cartao("Desemprego urbano", pctPronto(u(C.desemprego).valor, 1), `último dado: ${mes(C.desemprego)}`),
        cartao("Desemprego 16–24 anos", pctPronto(u(C.desemprego_jovens).valor, 1), `último dado: ${mes(C.desemprego_jovens)}`)],
      graficos: [{ t: "Desemprego urbano (pesquisa) — série interrompida", info: "descontinuada_china", aviso: true, largo: true, op: t(3, { series: [
        { nome: "Total", valores: Pares(C.desemprego), tipo: "line", cor: COR.vermelho },
        { nome: "16 a 24 anos (eixo direito)", valores: Pares(C.desemprego_jovens), tipo: "line", eixo: "dir", cor: COR.ambar }], eixoDir: "pctPronto" }) }] },
    monetaria: { fonte: "OCDE",
      cartoes: [cartao("Juros curtos (3 meses)", pctPronto(u(C.juros_curto).valor), `interbancário · ${mes(C.juros_curto)}`), cartao("Juros longos (10 anos)", pctPronto(u(C.juros_longo).valor), mes(C.juros_longo)),
        cartao("Câmbio", u(C.cambio).valor != null ? `¥ ${num(u(C.cambio).valor, 2)}` : "—", `yuans por dólar · ${mes(C.cambio)}`)],
      graficos: [
        { t: "Juros: curto (interbancário 3 meses) e longo (10 anos)", info: "juros_china", op: t(10, { series: [
          { nome: "Curto prazo (3 meses)", valores: Pares(C.juros_curto), tipo: "line", cor: COR.ambar }, { nome: "Longo prazo (10 anos)", valores: Pares(C.juros_longo), tipo: "line", cor: COR.azul }] }) },
        { t: "Câmbio: yuans por dólar", info: "cambio_china", op: t(10, { eixoEsq: "preco", series: [
          { nome: "CNY por US$", valores: Pares(C.cambio), tipo: "line", cor: COR.verde }] }) }] },
  } : pais === "eua" ? {
    atividade: { fonte: "FRED (BEA, Fed, Census, Universidade de Michigan)",
      cartoes: [cartao("PIB tri/tri anualizado", pctPronto(u(R.pib_tri_anual).valor, 1), tri(R.pib_tri_anual)),
        cartao("PIB contra um ano antes", pctPronto(u(R.pib_12m).valor, 1), tri(R.pib_12m)),
        cartao("Produção industrial 12m", pctPronto(u(R.producao_12m).valor, 1), mes(R.producao_12m)),
        cartao("Varejo 12m", pctPronto(u(R.varejo_12m).valor, 1), mes(R.varejo_12m)),
        cartao("Confiança do consumidor", u(R.confianca).valor != null ? num(u(R.confianca).valor, 1) : "—", `Michigan · ${mes(R.confianca)}`)],
      graficos: [
        { t: "PIB real", info: "pib_eua", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Tri/tri anualizado (dessaz.)", valores: Pares(R.pib_tri_anual), cor: COR.azul },
          { nome: "Contra o mesmo tri do ano anterior", valores: Pares(R.pib_12m), tipo: "line", eixo: "dir", cor: COR.ambar }] }) },
        { t: "Produção industrial", info: "producao_eua", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Mensal (dessaz.)", valores: Pares(R.producao_mensal), cor: COR.azul },
          { nome: "12 meses", valores: Pares(R.producao_12m), tipo: "line", eixo: "dir", cor: COR.ambar }] }) },
        { t: "Vendas no varejo (nominal)", info: "varejo_eua", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Mensal (dessaz.)", valores: Pares(R.varejo_mensal), cor: COR.azul },
          { nome: "12 meses", valores: Pares(R.varejo_12m), tipo: "line", eixo: "dir", cor: COR.ambar }] }) },
        { t: "Confiança do consumidor (Universidade de Michigan)", info: "confianca_eua", op: t(10, { eixoEsq: "numero", series: [
          { nome: "Índice de sentimento do consumidor", valores: Pares(R.confianca), tipo: "line", cor: COR.verde }] }) }] },
    inflacao: { fonte: "BLS (CPI) e FRED (PCE, do BEA)",
      cartoes: [cartao("CPI 12 meses", pctPronto(u(B.cpi_12m).valor), mes(B.cpi_12m)), cartao("Núcleo do CPI 12m", pctPronto(u(B.cpi_nucleo_12m).valor), mes(B.cpi_nucleo_12m)),
        cartao("PCE 12 meses", pctPronto(u(R.pce_12m).valor), `meta do Fed 2% · ${mes(R.pce_12m)}`), cartao("Núcleo do PCE 12m", pctPronto(u(R.pce_nucleo_12m).valor), mes(R.pce_nucleo_12m))],
      graficos: [
        { t: "Inflação ao consumidor (CPI)", info: "cpi_eua", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Mensal (dessaz.)", valores: Pares(B.cpi_mensal), cor: COR.azul }, { nome: "12 meses", valores: Pares(B.cpi_12m), tipo: "line", eixo: "dir", cor: COR.vermelho },
          { nome: "Núcleo 12 meses", valores: Pares(B.cpi_nucleo_12m), tipo: "line", eixo: "dir", cor: COR.ambar, tracejado: true }] }) },
        { t: "Inflação do PCE (a medida da meta do Fed)", info: "pce_eua", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Mensal", valores: Pares(R.pce_mensal), cor: COR.azul }, { nome: "12 meses", valores: Pares(R.pce_12m), tipo: "line", eixo: "dir", cor: COR.vermelho },
          { nome: "Núcleo 12 meses", valores: Pares(R.pce_nucleo_12m), tipo: "line", eixo: "dir", cor: COR.ambar, tracejado: true }] }) },
        { t: "Núcleos em 12 meses: CPI × PCE e a meta de 2%", info: "pce_eua", largo: true, op: t(10, { series: [
          { nome: "Núcleo do CPI", valores: Pares(B.cpi_nucleo_12m), tipo: "line", cor: COR.vermelho },
          { nome: "Núcleo do PCE", valores: Pares(R.pce_nucleo_12m), tipo: "line", cor: COR.ambar }, meta(R.pce_nucleo_12m, 2, "Meta do Fed (2%)")] }) }] },
    emprego: { fonte: "BLS",
      cartoes: [cartao("Desemprego", pctPronto(u(B.desemprego).valor, 1), mes(B.desemprego)),
        cartao("Payroll (vagas no mês)", u(B.payroll_var).valor != null ? `${num(u(B.payroll_var).valor, 0)} mil` : "—", mes(B.payroll_var))],
      graficos: [
        { t: "Payroll: vagas criadas no mês (mil)", info: "emprego_eua", op: t(5, { eixoEsq: "numero", series: [
          { nome: "Payroll (mil vagas)", valores: Pares(B.payroll_var), cor: COR.verde }] }) },
        { t: "Taxa de desemprego", info: "emprego_eua", op: t(10, { series: [
          { nome: "Desemprego (dessaz.)", valores: Pares(B.desemprego), tipo: "line", cor: COR.vermelho }] }) }] },
    monetaria: { fonte: "Fed de Nova York, BLS e FRED",
      cartoes: [cartao("Fed Funds (meta)", `${pctPronto(u(F.meta_min).valor)}–${pctPronto(u(F.meta_max).valor)}`, "banda definida pelo FOMC"),
        cartao("Fed Funds efetivo", pctPronto(u(F.effr).valor), dataBR(u(F.effr).data)), cartao("SOFR", pctPronto(u(F.sofr).valor), dataBR(u(F.sofr).data)),
        cartao("Juro real (núcleo do PCE)", (() => { const j = R.pce_nucleo_12m ? juroReal(F.meta_max, R.pce_nucleo_12m) : []; return j.length ? pctPronto(j[j.length - 1][1], 1) : "—"; })(), "teto da banda ÷ núcleo do PCE 12m")],
      graficos: [
        { t: "Fed Funds: banda da meta, efetivo e SOFR", info: "fed_funds", op: t(10, { degrau: true, series: [
          { nome: "Teto da banda", valores: ateHoje(F.meta_max), tipo: "line", cor: COR.vermelho }, { nome: "Piso da banda", valores: ateHoje(F.meta_min), tipo: "line", cor: COR.azul },
          { nome: "Fed Funds efetivo", valores: Pares(F.effr), tipo: "line", cor: COR.ambar }, { nome: "SOFR", valores: Pares(F.sofr), tipo: "line", cor: COR.cinza, tracejado: true }] }) },
        { t: "Juro real ex-post", info: "juro_real_eua", op: t(10, { series: [
          { nome: "Teto da banda ÷ CPI 12m", valores: B.cpi_12m ? juroReal(F.meta_max, B.cpi_12m) : [], tipo: "line", cor: COR.vermelho },
          { nome: "Teto da banda ÷ núcleo do PCE 12m", valores: R.pce_nucleo_12m ? juroReal(F.meta_max, R.pce_nucleo_12m) : [], tipo: "line", cor: COR.ambar }] }) }] },
  } : {
    atividade: { fonte: "Eurostat",
      cartoes: [cartao("PIB tri/tri", pctPronto(u(Z.pib_tri).valor, 1), tri(Z.pib_tri)), cartao("PIB contra um ano antes", pctPronto(u(Z.pib_12m).valor, 1), tri(Z.pib_12m)),
        cartao("Produção industrial 12m", pctPronto(u(Z.producao_12m).valor, 1), mes(Z.producao_12m)), cartao("Varejo 12m (volume)", pctPronto(u(Z.varejo_12m).valor, 1), mes(Z.varejo_12m))],
      graficos: [
        { t: "PIB", info: "pib_euro", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Tri/tri (dessaz.)", valores: Pares(Z.pib_tri), cor: COR.azul }, { nome: "Contra o mesmo tri do ano anterior", valores: Pares(Z.pib_12m), tipo: "line", eixo: "dir", cor: COR.ambar }] }) },
        { t: "Produção industrial (sem construção)", info: "producao_euro", op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Mensal (dessaz.)", valores: Pares(Z.producao_mensal), cor: COR.azul }, { nome: "12 meses (ajustado por dias úteis)", valores: Pares(Z.producao_12m), tipo: "line", eixo: "dir", cor: COR.ambar }] }) },
        { t: "Vendas no varejo (volume)", info: "varejo_euro", largo: true, op: t(10, { eixoDir: "pctPronto", series: [
          { nome: "Mensal (dessaz.)", valores: Pares(Z.varejo_mensal), cor: COR.azul }, { nome: "12 meses (ajustado por dias úteis)", valores: Pares(Z.varejo_12m), tipo: "line", eixo: "dir", cor: COR.ambar }] }) }] },
    inflacao: { fonte: "Eurostat",
      cartoes: [cartao("HICP 12 meses", pctPronto(u(Z.hicp_12m).valor, 1), `meta do BCE 2% · ${mes(Z.hicp_12m)}`),
        cartao("Núcleo 12m", pctPronto(u(Z.hicp_nucleo_12m).valor, 1), "sem energia, alimentos, álcool e fumo"), cartao("Serviços 12m", pctPronto(u(Z.hicp_servicos_12m).valor, 1), mes(Z.hicp_servicos_12m))],
      graficos: [
        { t: "Inflação (HICP) — 12 meses", info: "hicp", largo: true, op: t(10, { series: [
          { nome: "Cheio", valores: Pares(Z.hicp_12m), tipo: "line", cor: COR.vermelho }, { nome: "Núcleo", valores: Pares(Z.hicp_nucleo_12m), tipo: "line", cor: COR.ambar },
          { nome: "Serviços", valores: Pares(Z.hicp_servicos_12m), tipo: "line", cor: COR.ciano, tracejado: true }, meta(Z.hicp_12m, 2, "Meta do BCE (2%)")] }) }] },
    emprego: { fonte: "Eurostat",
      cartoes: [cartao("Desemprego", pctPronto(u(Z.desemprego).valor, 1), mes(Z.desemprego))],
      graficos: [{ t: "Taxa de desemprego", info: "desemprego_euro", largo: true, op: t(10, { series: [
        { nome: "Desemprego (dessaz.)", valores: Pares(Z.desemprego), tipo: "line", cor: COR.vermelho }] }) }] },
    monetaria: { fonte: "BCE e Eurostat",
      cartoes: [cartao("Taxa de depósito", pctPronto(u(E.deposito).valor), "a de referência hoje"), cartao("Refinanciamento (MRO)", pctPronto(u(E.refinanciamento).valor), ""),
        cartao("€STR", pctPronto(u(E.estr).valor), dataBR(u(E.estr).data)),
        cartao("Juro real", (() => { const j = Z.hicp_12m ? juroReal(E.deposito, Z.hicp_12m) : []; return j.length ? pctPronto(j[j.length - 1][1], 1) : "—"; })(), "depósito ÷ HICP 12m")],
      graficos: [
        { t: "Taxas do BCE e €STR", info: "bce_juros", op: t(10, { degrau: true, series: [
          { nome: "Refinanciamento (MRO)", valores: ateHoje(E.refinanciamento), tipo: "line", cor: COR.vermelho }, { nome: "Depósito", valores: ateHoje(E.deposito), tipo: "line", cor: COR.azul },
          { nome: "€STR", valores: Pares(E.estr), tipo: "line", cor: COR.ambar }] }) },
        { t: "Juro real ex-post", info: "juro_real_euro", op: t(10, { series: [
          { nome: "Depósito ÷ HICP 12m", valores: Z.hicp_12m ? juroReal(E.deposito, Z.hicp_12m) : [], tipo: "line", cor: COR.ambar },
          { nome: "Depósito ÷ núcleo 12m", valores: Z.hicp_nucleo_12m ? juroReal(E.deposito, Z.hicp_nucleo_12m) : [], tipo: "line", cor: COR.vermelho, tracejado: true }] }) }] },
  };
  // EUA: Fiscal, Crédito e Renda variável só com os gráficos do Comitê de Alocação (fim da página)
  if (pais === "eua") ["fiscal", "credito", "rv"].forEach((k) => { D[k] = { fonte: "Comitê de Alocação", cartoes: [], graficos: [] }; });
  if (!D[ABA_PAIS_OFF]) ABA_PAIS_OFF = "atividade";
  const a = D[ABA_PAIS_OFF];
  const nomePais = { eua: "EUA", euro: "Europa (Zona do Euro)", china: "China" }[pais];
  const nomeAba = (ABAS_PAIS_OFF.find(([k]) => k === ABA_PAIS_OFF) || [])[1];
  const temaComite = pais === "eua" ? TEMA_COMITE_EUA[ABA_PAIS_OFF] : null;
  app.innerHTML = `${cab(`${nomePais} · ${nomeAba}`, `${a.fonte}${temaComite ? " e Comitê de Alocação (EUA · Panorama Global)" : ""}`)}${abas}
    ${semFred && ["atividade", "inflacao"].includes(ABA_PAIS_OFF) ? `<div class="aviso">Aguardando a primeira coleta do FRED (chave cadastrada; os dados entram na próxima atualização).</div>` : ""}
    <div class="grade-cartoes">${a.cartoes.join("")}</div>
    <div class="grade">${a.graficos.map((g, i) => painelG(`gp-${ABA_PAIS_OFF}-${i}`, g.t, g.info, g.aviso ? `<div class="aviso" style="margin-top:8px">Sem continuidade: esta série vem do espelho
      gratuito dos dados oficiais da China (NBS, via DBnomics), que guarda só 13 meses e não é atualizado desde fev/2026. Não há outra fonte oficial
      gratuita em dia; os valores servem como referência histórica.</div>` : "", g.largo ? "largo" : "")).join("")}</div>
    ${pais === "eua" && ABA_PAIS_OFF === "fiscal" ? `<div class="grade" id="grade-fluxo-eua"></div>` : ""}
    ${pais === "eua" && ABA_PAIS_OFF === "inflacao" ? `<div class="grade" id="grade-cpi-eua"></div>` : ""}
    ${temaComite ? `<div class="grade" id="grade-comite-eua"><p class="carregando">Carregando…</p></div>` : ""}`;
  a.graficos.forEach((g, i) => grafico(document.getElementById(`gp-${ABA_PAIS_OFF}-${i}`), g.op));  // id com a aba: Crescimento junta Atividade e Emprego na mesma página
  // EUA · Política fiscal: caminho do dinheiro do governo federal (Monthly Treasury Statement), em US$ bilhões ou % do PIB
  const areaFluxo = app.querySelector("#grade-fluxo-eua");
  if (areaFluxo) dados("dados/fiscal_eua.json").then((fe) => {
    const S = (fe && fe.series) || {};
    if (!document.body.contains(areaFluxo) || !S.receita_total_12m) return;
    painelComBotoes(areaFluxo, { t: "Caminho do dinheiro do governo federal — 12 meses", info: "fiscal_fluxo_eua", topo: true, altura: 600,
      modos: { "US$ bilhões": "bi", "% do PIB": "pib" }, desenhar: (el, modo) => fluxoFiscalEua(el, S, modo) });
  }).catch(() => {});
  // EUA · Inflação: mapa do CPI e contribuições (banco da 4UM; pesos do BLS), meta de 2% do Fed na escala de cores
  const areaCpi = app.querySelector("#grade-cpi-eua");
  if (areaCpi) dados("dados/cpi_itens.json").then((C) => {
    if (!document.body.contains(areaCpi) || !C || !C.grupos) return;
    const modos = { "12 meses": "m12", "No mês": "mes" };
    const nota = C.base_12m_interpolada ? ` · out/25 sem CPI (paralisação do governo): base de 12 meses pela média de set/25 e nov/25` : "";
    painelComBotoes(areaCpi, { t: "Mapa do CPI: peso e variação de cada grupo", info: "cpi_mapa", topo: true, altura: 520, modos,
      desenhar: (el, modo) => mapaIpca(el, C, modo, { nome: "CPI", escala: { m12: [2, 3], mes: [0.17, 0.4] },
        nota: (C.grupos.some((x) => x.filhos) ? " · clique em Alimentação para abrir" : "") + nota }) });
    painelComBotoes(areaCpi, { t: "Contribuição para o CPI: o que puxa a inflação americana", info: "cpi_contribuicao", altura: 380,
      modos: { "Energia, alimentos e núcleo": "agregados", "Por grupo": "grupos" },
      desenhar: (el, vis) => contribuicoesInflacao(el, vis === "agregados" ? C.agregados : C.grupos, "m12", C.geral.m12, "CPI") });
  }).catch(() => {});
  const areaComite = app.querySelector("#grade-comite-eua");  // a da própria página (Crescimento junta Atividade e Emprego, cada uma com a sua)
  if (areaComite) {
    Promise.all([dados("dados/comite.json").catch(() => null), dados("dados/curva_di.json").catch(() => null)]).then(([cm, di]) => {
      if (!document.body.contains(areaComite)) return;  // trocou de tela enquanto carregava
      if (!cm) { areaComite.innerHTML = `<p class="sub">Dados do Comitê de Alocação indisponíveis.</p>`; return; }
      desenharLista(areaComite, "euacm", `global-${temaComite}`, (ini, fim) => listaComite(cm.series, cm, off, di, "global", temaComite, ini, fim), "comite");
    });
  }
}

// ---------- Mundo → Macro → Global (FMI, World Economic Outlook) ----------
let IND_GLOBAL = "NGDP_RPCH";
function desenharGlobal(mundo, cab, abas) {
  const G = mundo.global || {};
  // o PIB em US$ (NGDPD) e o per capita (NGDPDPC) são usados só no Consolidado
  const inds = Object.fromEntries(Object.entries(G.indicadores || {}).filter(([k]) => !["NGDPD", "NGDPDPC"].includes(k))), paises = G.paises || {};
  if (!inds[IND_GLOBAL]) IND_GLOBAL = Object.keys(inds)[0];
  const ind = inds[IND_GLOBAL];
  const ano = G.ano_corrente || new Date().getFullYear();
  const anosTab = [ano - 2, ano - 1, ano, ano + 1, ano + 2];
  // grupos como nos Juros (convenção dos índices de mercado: Coreia do Sul entre os emergentes; o FMI a trata como avançada)
  const GRUPOS_FMI = { desenvolvidos: ["USA", "EURO", "DEU", "FRA", "ITA", "JPN", "GBR", "CAN", "AUS", "CHE"],
    emergentes: ["BRA", "CHN", "IND", "MEX", "ARG", "CHL", "COL", "PER", "ZAF", "KOR", "IDN", "TUR", "SAU", "RUS"] };
  const NOMES_GRUPO = { desenvolvidos: "Desenvolvidos", emergentes: "Em desenvolvimento", mundo: "Mundo" };
  const anos = [...new Set(Object.values(ind.valores).flatMap((v) => Object.keys(v)))].sort();
  const regioes = ["WEOWORLD", "ADVEC", "OEMDC"];
  const linhaTab = (c, classe = "") => `<tr class="${classe}"><td style="text-align:left">${esc(paises[c])}</td>
    ${anosTab.map((a) => { const v = ind.valores[c][String(a)]; return `<td class="${a >= ano ? "sub" : ""}">${v == null ? "—" : num(v, 1)}</td>`; }).join("")}</tr>`;
  const blocoTab = (titulo, codigos) => { const cs = codigos.filter((c) => paises[c] && ind.valores[c]); return cs.length
    ? `<tr><th colspan="${anosTab.length + 1}" style="text-align:left;color:var(--ambar)">${titulo}</th></tr>${cs.map((c) => linhaTab(c)).join("")}` : ""; };
  const botoes = `<div class="seletor" id="grupos-global">${Object.entries(NOMES_GRUPO).map(([k, n]) =>
    `<button data-k="${k}" class="${GRUPOS_ATIVOS[k] ? "ativo" : ""}" title="Mostrar ou tirar do gráfico os países do grupo">${n}</button>`).join("")}</div>`;
  app.innerHTML = `${cab("Mundo · Projeções do FMI", "FMI — World Economic Outlook (projeções revistas em abril e outubro)")}${abas}
    <div class="seletor seletor-editoria" id="ind-global" style="margin:-4px 0 12px">${Object.entries(inds).map(([k, v]) => `<button data-k="${k}" class="${k === IND_GLOBAL ? "ativo" : ""}">${esc(v.nome)}</button>`).join("")}</div>
    <div class="grade">
      <div class="painel largo" data-info="global_fmi"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">${esc(ind.nome)} — por país</h2>${botoes}</div>
        <div class="grafico alto" id="gg-linhas"></div><div class="nota">A partir de ${ano} (inclusive), projeções do FMI. Clique no nome de um país na legenda para tirá-lo do gráfico.</div></div>
      <div class="painel largo" data-info="global_fmi"><h2>${esc(ind.nome)} por país</h2><div class="rolagem"><table class="tabela">
        <tr><th style="text-align:left">País / região</th>${anosTab.map((a) => `<th>${a}${a >= ano ? '<br><span class="sub">projeção</span>' : ""}</th>`).join("")}</tr>
        ${regioes.filter((c) => ind.valores[c]).map((c) => linhaTab(c, "subtotal")).join("")}
        ${blocoTab("Desenvolvidos", GRUPOS_FMI.desenvolvidos)}${blocoTab("Em desenvolvimento", GRUPOS_FMI.emergentes)}
      </table></div><div class="nota">Fonte: FMI, World Economic Outlook (DataMapper). Zona do Euro, Mundo e grupos de países são agregados do próprio FMI.</div></div>
    </div>`;
  const desenharLinhas = () => {
    const el = document.getElementById("gg-linhas"); const antigo = echarts.getInstanceByDom(el);
    if (antigo) { graficos.splice(graficos.indexOf(antigo), 1); antigo.dispose(); }
    const series = ["desenvolvidos", "emergentes"].flatMap((gr) => GRUPOS_FMI[gr].map((c) => [gr, c])).filter(([, c]) => ind.valores[c])
      .map(([gr, c], j) => [gr, { nome: paises[c], valores: anos.map((a) => ind.valores[c][a] ?? null), tipo: "line",
        cor: PALETA_GRAF[j % PALETA_GRAF.length], tracejado: gr === "emergentes" }])
      .filter(([gr]) => GRUPOS_ATIVOS[gr]).map(([, s]) => s);
    if (ind.valores.WEOWORLD && GRUPOS_ATIVOS.mundo) series.push({ nome: paises.WEOWORLD, valores: anos.map((a) => ind.valores.WEOWORLD[a] ?? null), tipo: "line", cor: COR.texto });
    grafico(el, { rotulos: anos, eixoEsq: "pctPronto", janela: 40, series });
    document.querySelectorAll("#grupos-global button").forEach((b) => b.classList.toggle("ativo", !!GRUPOS_ATIVOS[b.dataset.k]));
  };
  desenharLinhas();
  document.getElementById("grupos-global").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    const k = b.dataset.k;
    if (GRUPOS_ATIVOS[k] && Object.values(GRUPOS_ATIVOS).filter(Boolean).length === 1) return;  // pelo menos um grupo no gráfico
    GRUPOS_ATIVOS[k] = !GRUPOS_ATIVOS[k];
    desenharLinhas();
  });
  document.getElementById("ind-global").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    IND_GLOBAL = b.dataset.k; limparGraficos(); desenharGlobal(mundo, cab, abas);
  });
}

// ---------- Mundo → Macro → Mercados (FRED diário + Banco Mundial mensal) ----------
const ABAS_MERCADOS = [["acoes", "Ações e risco"], ["energia", "Petróleo e energia"], ["metais", "Metais e minério"], ["agricolas", "Agrícolas"], ["dolar", "Dólar e crédito"]];
let ABA_MERCADOS = "acoes";
const ESCOLHA_COMMODITY = {};
function desenharMercados(mundo, cab, abas) {
  const M = mundo.mercados || {}, K = mundo.commodities || {};
  const u = (x) => ultimo(x);
  const varia = (s, dias) => { const p = Pares(s); if (p.length < 2) return null; const fim = p[p.length - 1];
    const lim = new Date(`${fim[0]}T12:00:00`); lim.setDate(lim.getDate() - dias); const iso = lim.toISOString().slice(0, 10);
    const b = [...p].reverse().find(([d]) => d <= iso); return b ? fim[1] / b[1] - 1 : null; };
  const vtxt = (v) => (v == null ? "—" : `<span class="${classeSinal(v)}">${num(v * 100, 1)}%</span>`);
  const t = (anos, extra) => ({ xTempo: true, inicioTempo: desde(anos), deslizante: true, ...extra });
  const semFred = !mundo.mercados;
  const grupo = (g) => Object.entries(K).filter(([, v]) => v.grupo === g);
  // tabela + gráfico com botões para uma família de commodities do Banco Mundial
  const blocoCommodities = (g, titulo) => {
    const itens = grupo(g);
    if (!itens.length) return { html: `<p class="sub">Commodities indisponíveis.</p>`, desenhar: () => {} };
    const escolhida = ESCOLHA_COMMODITY[g] && K[ESCOLHA_COMMODITY[g]] ? ESCOLHA_COMMODITY[g] : itens[0][0];
    return {
      html: `<div class="painel largo" data-info="commodities"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">${titulo} — preço mensal</h2>
          <div class="seletor" id="sel-comm-${g}">${itens.map(([k, v]) => `<button data-k="${k}" class="${k === escolhida ? "ativo" : ""}">${esc(v.nome)}</button>`).join("")}</div></div>
          <div class="grafico alto" id="gk-${g}"></div></div>
        <div class="painel largo" data-info="commodities"><h2>${titulo} — último preço e variação</h2><div class="rolagem"><table class="tabela">
          <tr><th style="text-align:left">Produto</th><th>Unidade</th><th>Mês</th><th>Preço</th><th>1 mês</th><th>12 meses</th><th>5 anos</th></tr>
          ${itens.map(([, v]) => `<tr><td style="text-align:left">${esc(v.nome)}</td><td class="sub">${esc(v.unidade)}</td><td>${mesAno(u(v).data)}</td><td>${num(u(v).valor, 2)}</td>
            <td>${vtxt(varia(v, 31))}</td><td>${vtxt(varia(v, 365))}</td><td>${vtxt(varia(v, 5 * 365))}</td></tr>`).join("")}
        </table></div><div class="nota">Médias mensais em dólares — Banco Mundial, Commodity Price Data ("Pink Sheet"), atualizado no início de cada mês.</div></div>`,
      desenhar: () => {
        const v = K[escolhida];
        grafico(document.getElementById(`gk-${g}`), t(10, { eixoEsq: "preco", series: [{ nome: `${v.nome} (${v.unidade})`, valores: Pares(v), tipo: "line", cor: COR.ambar }] }));
        document.getElementById(`sel-comm-${g}`).addEventListener("click", (ev) => {
          const b = ev.target.closest("button"); if (!b) return;
          ESCOLHA_COMMODITY[g] = b.dataset.k; limparGraficos(); desenharMercados(mundo, cab, abas);
        });
      },
    };
  };
  const cartaoM = (rot, s, fmt, sub) => cartao(rot, u(s).valor != null ? fmt(u(s).valor) : "—", sub ?? `${dataBR(u(s).data)} · 12m ${varia(s, 365) == null ? "—" : `${num(varia(s, 365) * 100, 1)}%`}`);
  let corpo = "", depois = () => {};
  if (ABA_MERCADOS === "acoes") {
    corpo = `<div class="grade-cartoes">${cartaoM("S&P 500", M.sp500, (v) => num(v, 0))}${cartaoM("Nasdaq", M.nasdaq, (v) => num(v, 0))}${cartaoM("VIX", M.vix, (v) => num(v, 1), "volatilidade esperada do S&P 500")}</div>
      <div class="grade">${painelG("gm-acoes", "S&P 500 e Nasdaq", "acoes_eua")}${painelG("gm-vix", "VIX — volatilidade implícita do S&P 500", "vix")}</div>
      <div class="nota">Fechamento diário. O FRED só publica os últimos 10 anos do S&P 500 (licença da S&P Dow Jones Indices).</div>`;
    depois = () => {
      grafico(document.getElementById("gm-acoes"), t(5, { eixoEsq: "numero", eixoDir: "numero", series: [
        { nome: "S&P 500", valores: Pares(M.sp500), tipo: "line", cor: COR.azul }, { nome: "Nasdaq Composite (eixo direito)", valores: Pares(M.nasdaq), tipo: "line", eixo: "dir", cor: COR.ambar }] }));
      grafico(document.getElementById("gm-vix"), t(5, { eixoEsq: "numero", series: [{ nome: "VIX", valores: Pares(M.vix), tipo: "line", cor: COR.vermelho }] }));
    };
  } else if (ABA_MERCADOS === "energia") {
    const bloco = blocoCommodities("energia", "Energia");
    corpo = `<div class="grade-cartoes">${cartaoM("Brent", M.brent, (v) => `US$ ${num(v, 2)}`)}${cartaoM("WTI", M.wti, (v) => `US$ ${num(v, 2)}`)}
      ${K.gas_europa ? cartao("Gás natural Europa", `US$ ${num(u(K.gas_europa).valor, 2)}`, `por MMBtu · ${mesAno(u(K.gas_europa).data)}`) : ""}</div>
      <div class="grade">${painelG("gm-petroleo", "Petróleo Brent e WTI — diário (US$/barril)", "petroleo", "", "largo")}${bloco.html}</div>`;
    depois = () => {
      grafico(document.getElementById("gm-petroleo"), t(3, { eixoEsq: "preco", series: [
        { nome: "Brent", valores: Pares(M.brent), tipo: "line", cor: COR.ambar }, { nome: "WTI", valores: Pares(M.wti), tipo: "line", cor: COR.azul }] }));
      bloco.desenhar();
    };
  } else if (ABA_MERCADOS === "dolar") {
    corpo = `<div class="grade-cartoes">${cartaoM("Dólar global", M.dolar, (v) => num(v, 1), "índice amplo do Fed (jan/2006 = 100)")}
      ${cartaoM("Spread high yield", M.hy, (v) => `${num(v, 2)} p.p.`, "sobre Treasuries")}${cartaoM("Spread grau de investimento", M.ig, (v) => `${num(v, 2)} p.p.`, "sobre Treasuries")}
      ${cartaoM("Bitcoin", M.bitcoin, (v) => `US$ ${num(v, 0)}`)}</div>
      <div class="grade">${painelG("gm-dolar", "Dólar global — índice amplo do Fed", "dolar_global")}${painelG("gm-spread", "Spreads de crédito corporativo dos EUA (p.p. sobre Treasuries)", "spreads_credito")}
        ${painelG("gm-btc", "Bitcoin (US$)", "bitcoin", "", "largo")}</div>`;
    depois = () => {
      grafico(document.getElementById("gm-dolar"), t(10, { eixoEsq: "numero", series: [{ nome: "Índice amplo do dólar", valores: Pares(M.dolar), tipo: "line", cor: COR.verde }] }));
      grafico(document.getElementById("gm-spread"), t(10, { eixoEsq: "pctPronto", series: [
        { nome: "High yield", valores: Pares(M.hy), tipo: "line", cor: COR.vermelho }, { nome: "Grau de investimento", valores: Pares(M.ig), tipo: "line", cor: COR.azul }] }));
      grafico(document.getElementById("gm-btc"), t(5, { eixoEsq: "numero", series: [{ nome: "Bitcoin", valores: Pares(M.bitcoin), tipo: "line", cor: COR.ambar }] }));
    };
  } else {
    const bloco = blocoCommodities(ABA_MERCADOS, ABA_MERCADOS === "metais" ? "Metais e minério" : "Agrícolas");
    corpo = `<div class="grade">${bloco.html}</div>`;
    depois = bloco.desenhar;
  }
  app.innerHTML = `${cab("Mundo · Mercados", "FRED (diário) e Banco Mundial (mensal)")}${abas}
    <div class="seletor seletor-editoria" id="sub-mercados" style="margin:-4px 0 12px">${ABAS_MERCADOS.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_MERCADOS ? "ativo" : ""}">${n}</button>`).join("")}</div>
    ${semFred && ["acoes", "energia", "dolar"].includes(ABA_MERCADOS) ? `<div class="aviso">Aguardando a primeira coleta do FRED (os dados diários entram na próxima atualização).</div>` : ""}
    ${corpo}`;
  depois();
  document.getElementById("sub-mercados").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_MERCADOS = b.dataset.k; limparGraficos(); desenharMercados(mundo, cab, abas);
  });
}
/* ============ Mundo → Empresas (S&P 500, SEC EDGAR) ============ */
let ORDEM_MUNDO = { campo: "peso", desc: true };
const COLUNAS_MUNDO = [
  ["peso", "Peso S&P", (v) => (v == null ? "—" : `${num(v, 2)}%`)], ["receita", "Receita LTM", (v) => usd(v)], ["lucro", "Lucro LTM", (v) => usd(v)],
  ["roe", "ROE", pct],
];
const usd = (v) => { const m = MOEDA; MOEDA = "US$"; const t = reais(v); MOEDA = m; return t; };
const ABAS_EMPRESAS_MUNDO = [["sp500", "S&P 500"], ["empresas", "Empresas"]];
let ABA_EMPRESAS_MUNDO = "sp500";
const PERIODO_SP = {};  // botão Anual / Trimestral de cada gráfico do S&P 500

async function paginaEmpresasMundo() {
  MOEDA = "US$";
  const [idx, sp] = await Promise.all([dados("dados/mundo_empresas.json").catch(() => null), dados("dados/sp500.json").catch(() => null)]);
  if (!idx || !idx.empresas || !idx.empresas.length) {
    app.innerHTML = `<div class="cabecalho"><div><h1>Mundo · Empresas</h1></div></div><p class="sub">As empresas do S&P 500 entram na próxima atualização.</p>`;
    return;
  }
  const abas = `<div class="seletor seletor-editoria" id="sub-sp" style="margin:0 0 12px">${ABAS_EMPRESAS_MUNDO.map(([k, n]) =>
    `<button data-k="${k}" class="${k === ABA_EMPRESAS_MUNDO ? "ativo" : ""}">${n}</button>`).join("")}</div>`;
  const ligarAbas = () => document.getElementById("sub-sp").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_EMPRESAS_MUNDO = b.dataset.k; limparGraficos(); paginaEmpresasMundo();
  });
  if (ABA_EMPRESAS_MUNDO === "sp500") { desenharSP500(sp, idx, abas); ligarAbas(); return; }

  const setorDe = (e) => ((sp && sp.setores) || {})[e.id] || e.setor || "";
  const setores = [...new Set(idx.empresas.map(setorDe).filter(Boolean))].sort();
  app.innerHTML = `<div class="cabecalho"><div><h1>Mundo · Empresas</h1><div class="sub">${idx.empresas.length} empresas do S&P 500 (carteira do SPY de ${esc(idx.spy_em || "—")})
      · balanços da SEC (10-K e 10-Q) · valores em US$, últimos 12 meses</div></div></div>${abas}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <input class="filtro" id="busca-mundo" placeholder="Buscar por ticker ou nome (ex.: AAPL, Coca-Cola)">
      <select class="filtro" id="setor-mundo" style="max-width:320px"><option value="">Todos os setores</option>${setores.map((s) => `<option>${esc(s)}</option>`).join("")}</select></div>
    <div class="painel" data-info="empresas_mundo"><div class="rolagem rolagem-y" style="max-height:75vh"><table class="tabela" id="tab-mundo"></table></div>
      <div class="nota">Clique no título da coluna para ordenar e na linha para abrir a empresa. Receita e lucro dos últimos 12 meses (soma dos 4 trimestres dos 10-Q/10-K).
        Setor: atividade informada à SEC (SIC) agrupada nos 11 setores do mercado, com ajuste das empresas conhecidas em que o SIC destoa — aproximação da classificação GICS, que é paga.</div></div>`;
  const desenhar = () => {
    const q = document.getElementById("busca-mundo").value.trim().toLowerCase(), setor = document.getElementById("setor-mundo").value;
    const lista = idx.empresas.filter((e) => (!q || e.id.toLowerCase().includes(q) || (e.nome || "").toLowerCase().includes(q)) && (!setor || setorDe(e) === setor))
      .sort((a, b) => { const x = a[ORDEM_MUNDO.campo], y = b[ORDEM_MUNDO.campo]; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * (ORDEM_MUNDO.desc ? -1 : 1); });
    document.getElementById("tab-mundo").innerHTML = `<tr><th style="text-align:left">Empresa</th><th style="text-align:left">Setor</th>
      ${COLUNAS_MUNDO.map(([k, r]) => `<th data-ordem="${k}" style="cursor:pointer">${r}${ORDEM_MUNDO.campo === k ? (ORDEM_MUNDO.desc ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>
      ${lista.map((e) => `<tr class="clicavel" data-id="${esc(e.id)}"><td style="text-align:left"><b>${esc(e.id)}</b> <span class="sub">${esc(e.nome)}</span></td>
        <td style="text-align:left;white-space:normal" class="sub">${esc(setorDe(e))}</td>${COLUNAS_MUNDO.map(([k, , f]) => `<td>${f(e[k])}</td>`).join("")}</tr>`).join("")}`;
  };
  document.getElementById("busca-mundo").addEventListener("input", desenhar);
  document.getElementById("setor-mundo").addEventListener("change", desenhar);
  document.getElementById("tab-mundo").addEventListener("click", (ev) => {
    const th = ev.target.closest("[data-ordem]");
    if (th) { const k = th.dataset.ordem; ORDEM_MUNDO = { campo: k, desc: ORDEM_MUNDO.campo === k ? !ORDEM_MUNDO.desc : true }; desenhar(); return; }
    const tr = ev.target.closest("[data-id]"); if (tr) location.hash = `#/off/empresa/${encodeURIComponent(tr.dataset.id)}`;
  });
  ligarAbas();
  desenhar();
}

// ---------- Mundo → Empresas → S&P 500: soma das empresas do índice (pipeline/sp500.py) ----------
function desenharSP500(sp, idx, abas) {
  if (!sp) {
    app.innerHTML = `<div class="cabecalho"><div><h1>Mundo · Empresas</h1></div></div>${abas}<p class="sub">Os números do S&P 500 entram na próxima atualização.</p>`;
    return;
  }
  const C = sp.cartoes || {}, T = sp.trimestral || {}, A = sp.anual || {}, I = sp.indicadores || {};
  const ultimo = (s) => (s && s.valores && s.valores.length ? s.valores[s.valores.length - 1] : null);
  const ultData = (s) => (s && s.datas && s.datas.length ? s.datas[s.datas.length - 1] : null);
  const triRot = (d) => (d ? `${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}º tri/${d.slice(0, 4)}` : "—");
  const cartoes = [
    cartao("Valor de mercado", C.valor_mercado ? usd(C.valor_mercado) : "—", `${C.n_empresas || ""} empresas`),
    cartao("P/L (12 meses)", C.pl != null ? `${num(C.pl, 1)}x` : "—", "valor de mercado ÷ lucro"),
    cartao("FCF yield", pctPronto(C.fcf_yield, 1), "fluxo de caixa livre ÷ valor de mercado"),
    cartao("ROE", pctPronto(C.roe, 1), `12 meses · ${triRot(ultData(I.roe))}`),
    cartao("ROIC", pctPronto(C.roic, 1), "não financeiras"),
    cartao("Dív. líquida / EBITDA", C.dl_ebitda != null ? `${num(C.dl_ebitda, 2)}x` : "—", "não financeiras"),
    cartao("Lucro — crescimento", pctPronto(ultimo(T.lucro_cresc), 1), `${triRot(ultData(T.lucro_cresc))} contra 1 ano antes`),
    cartao("Margem líquida", pctPronto(C.margem_liquida, 1), "lucro ÷ receita, 12 meses"),
  ];
  // barras (US$) + crescimento contra o ano anterior (linha, eixo direito), com botão Anual / Trimestral
  const comPeriodo = (id, chave, titulo, info, extra = null, eixoDir = "pctPronto") => ({ id, chave, titulo, info, extra, eixoDir });
  const graficosP = [
    comPeriodo("sp-receita", "receita", "Receita", "sp_receita"),
    comPeriodo("sp-ebitda", "ebitda", "EBITDA (não financeiras)", "sp_ebitda"),
    comPeriodo("sp-lucro", "lucro", "Lucro líquido", "sp_lucro"),
    null,  // ROE e ROIC entram aqui (ao lado do lucro)
    comPeriodo("sp-capex", "capex", "Capex (não financeiras)", "sp_capex"),
    comPeriodo("sp-fcf", "fcf", "Fluxo de caixa livre e FCF yield (não financeiras)", "sp_fcf",
      { nome: "FCF yield (eixo direito)", valores: Pares(sp.fcf_yield), tipo: "line", eixo: "dir", cor: COR.ambar }),
    comPeriodo("sp-divida", "divida_liquida", "Dívida líquida e dívida líquida / EBITDA (não financeiras)", "sp_divida",
      { nome: "Dívida líquida / EBITDA (eixo direito)", valores: Pares(I.dl_ebitda), tipo: "line", eixo: "dir", cor: COR.ambar }, "vezes"),
  ];
  const botoes = (g) => `<div class="seletor" data-periodo="${g.id}">${[["anual", "Anual"], ["trimestral", "Trimestral"]].map(([k, n]) =>
    `<button data-k="${k}" class="${(PERIODO_SP[g.id] || "anual") === k ? "ativo" : ""}">${n}</button>`).join("")}</div>`;
  const painelP = (g) => `<div class="painel${g.chave === "divida_liquida" ? " largo" : ""}" data-info="${g.info}"><div class="cabecalho" style="margin-bottom:6px">
    <h2 style="margin:0">${g.titulo}</h2>${botoes(g)}</div><div class="grafico" id="${g.id}"></div></div>`;
  app.innerHTML = `<div class="cabecalho"><div><h1>Mundo · Empresas</h1><div class="sub">S&P 500 como um todo: soma das ${C.n_empresas || ""} empresas do índice
      · balanços da SEC, cotações do Yahoo (não oficial) e índice do FRED · valores em US$ · atualizado em ${dataHoraBR(sp.gerado_em)}</div></div></div>${abas}
    <div class="grade-cartoes">${cartoes.join("")}</div>
    <div class="grade">
      ${painelG("sp-cotacao", "Cotação do S&P 500", "sp_cotacao")}${painelG("sp-pl", "P/L do S&P 500 (valor de mercado ÷ lucro de 12 meses)", "sp_pl")}
      ${graficosP.map((g) => (g ? painelP(g) : painelG("sp-roe", "ROE e ROIC (12 meses)", "sp_roe"))).join("")}
    </div>
    <div class="nota secao">Soma das empresas que estão hoje no índice (quem saiu no passado não entra) desde 2010, quando os balanços em formato de dados
      começam na SEC. Crescimento sempre sobre o mesmo conjunto de empresas nos dois períodos. Bancos, seguradoras e corretoras ficam fora de EBITDA, capex,
      fluxo de caixa livre, dívida e ROIC. ${sp.descartados && sp.descartados.length ? `Valores fora da soma por erro de escala no balanço entregue à SEC: ${esc(sp.descartados.join("; "))}.` : ""}</div>`;
  grafico(document.getElementById("sp-cotacao"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "preco", series: sp.cotacao && sp.cotacao.datas
    ? [{ nome: "S&P 500 (pontos)", valores: Pares(sp.cotacao), tipo: "line", cor: COR.azul }] : [] });
  grafico(document.getElementById("sp-pl"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "vezes", series: [
    { nome: "P/L (12 meses)", valores: Pares(sp.pl_historico), tipo: "line", cor: COR.ambar }] });
  grafico(document.getElementById("sp-roe"), { xTempo: true, inicioTempo: "2011-01-01", deslizante: true, eixoEsq: "pctPronto", series: [
    { nome: "ROE", valores: Pares(I.roe), tipo: "line", cor: COR.azul }, { nome: "ROIC (não financeiras)", valores: Pares(I.roic), tipo: "line", cor: COR.verde },
    { nome: "Margem líquida", valores: Pares(I.margem_liquida), tipo: "line", cor: COR.cinza, tracejado: true }] });
  const desenharP = (g) => {
    const el = document.getElementById(g.id), velho = echarts.getInstanceByDom(el);
    if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
    const B = (PERIODO_SP[g.id] || "anual") === "anual" ? A : T;
    const barras = Pares(B[g.chave]).map(([d, v]) => [d, v == null ? null : v * 1e6]);
    grafico(el, { xTempo: true, inicioTempo: "2011-01-01", deslizante: true, eixoEsq: "reais", eixoDir: g.eixoDir, series: [
      { nome: g.titulo.split(" e ")[0].replace(" (não financeiras)", ""), valores: barras, cor: COR.azul },
      g.extra || { nome: "Crescimento contra 1 ano antes (eixo direito)", valores: Pares(B[`${g.chave}_cresc`]), tipo: "line", eixo: "dir", cor: COR.ambar }] });
  };
  graficosP.filter(Boolean).forEach(desenharP);
  document.querySelectorAll("[data-periodo]").forEach((sel) => sel.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    const g = graficosP.find((x) => x && x.id === sel.dataset.periodo);
    PERIODO_SP[g.id] = b.dataset.k;
    sel.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", x === b));
    desenharP(g);
  }));
}

// página de cada empresa do S&P 500: só Negócio e Documentos (os números ficam na aba S&P 500 e no tabelão)
const ABAS_EMPRESA_MUNDO = [["negocio", "Negócio"], ["eventos", "Documentos (SEC)"]];
let ABA_EMPRESA_MUNDO = "negocio", DEMONSTRACAO_MUNDO = "anual";

async function paginaEmpresaMundo(id) {
  const emp = await dados(`dados/mundo_empresas/${id}.json`).catch(() => null);
  if (!emp) { app.innerHTML = `<p class="erro">Empresa ${esc(id)} não encontrada no S&P 500.</p>`; return; }
  MOEDA = "US$";
  const ltm = emp.ltm, n = ltm.periodos.length - 1;
  const L = (k) => (n >= 0 ? (ltm.series[k] || [])[n] : null);
  const pos = (v) => (v != null && v > 0 ? v : null);
  const cot = emp.cotacao || {}, mc = emp.market_cap, dl = L("divida_liquida"), ev = mc != null && dl != null ? mc + dl : null;
  const k10 = (emp.cadastro || {}).ultimo_10k;
  app.innerHTML = `
    <div class="cabecalho"><div><h1>${esc(emp.tickers.join(" / "))} · ${esc(emp.nome)}</h1>
      <div class="sub">${esc(emp.setor || "")} · ${esc(emp.cnpj)} · ${emp.peso_sp500 != null ? `${num(emp.peso_sp500, 2)}% do S&P 500 · ` : ""}último período ${ltm.periodos.length ? dataBR(ltm.periodos[n]) : "—"} · valores em US$</div></div>
      ${k10 ? `<a class="botao" href="${esc(k10.link)}" target="_blank" rel="noopener">Último 10-K na SEC</a>` : ""}</div>
    <div class="grade-cartoes">
      ${cartao(`Preço ${esc(emp.id)}`, cot.preco ? `US$ ${num(cot.preco, 2)}` : "—", cot.preco ? `<span class="${classeSinal(cot.variacao_dia)}">${num(cot.variacao_dia, 2)}%</span> · ${dataBR(cot.data)} · Yahoo` : "")}
      ${cartao("Valor de mercado", reais(mc), "preço × ações em circulação")}
      ${cartao("EV", reais(ev), "valor de mercado + dív. líquida")}
      ${cartao("P/L", vezes(mc && pos(L("lucro_liquido")) ? mc / L("lucro_liquido") : null), "LTM")}
      ${cartao("P/VP", vezes(mc && pos(L("pl")) ? mc / L("pl") : null), "")}
      ${cartao("EV/EBITDA", vezes(ev && pos(L("ebitda")) ? ev / L("ebitda") : null), "LTM")}
      ${cartao("FCF yield", pct(mc && L("fcf") != null ? L("fcf") / mc : null), "FCF LTM ÷ valor de mercado")}
      ${cartao("Dividend yield", pct(mc ? (L("div_pagos") || 0) / mc : null, 2), "dividendos pagos LTM ÷ valor de mercado")}
      ${cartao("ROE / ROIC", `${pct(L("roe"))} / ${pct(L("roic"))}`, "LTM")}
    </div>
    <div class="abas" id="abas-empresa-mundo">${ABAS_EMPRESA_MUNDO.map(([k, r]) => `<button data-k="${k}" class="${k === ABA_EMPRESA_MUNDO ? "ativo" : ""}">${r}</button>`).join("")}</div>
    <div id="aba-empresa"></div>`;
  const area = () => document.getElementById("aba-empresa");
  const ABAS = {
    negocio: () => {
      const c = emp.cadastro || {};
      const linhas = [["Setor (código SIC)", `${c.setor || "—"}${c.sic ? ` (${c.sic})` : ""}`], ["Sede", c.sede || "—"], ["Estado de constituição", c.estado || "—"],
        ["Fim do exercício fiscal", c.exercicio_termina ? `${c.exercicio_termina.slice(2)}/${c.exercicio_termina.slice(0, 2)}` : "—"],
        ["Tickers", (c.tickers || emp.tickers).join(", ")], ["Bolsas", (c.bolsas || []).join(", ") || "—"], ["Categoria na SEC", c.categoria || "—"], ["Registro na SEC", emp.cnpj]];
      area().innerHTML = `<div class="grade grade-empilhada"><div class="painel" data-info="empresas_mundo"><h2>Cadastro na SEC</h2><table class="tabela">
        ${linhas.map(([k, v]) => `<tr><td style="text-align:left" class="sub">${k}</td><td style="text-align:left">${esc(v)}</td></tr>`).join("")}</table>
        <div class="nota">A descrição completa do negócio, dos riscos e da estratégia está no item 1 ("Business") e no item 1A ("Risk Factors") do relatório anual
          ${k10 ? `<a href="${esc(k10.link)}" target="_blank" rel="noopener">10-K entregue em ${dataBR(k10.data)}</a>` : "10-K"}. Fonte: SEC EDGAR.</div></div></div>`;
    },
    eventos: () => {
      const docs = emp.documentos || [];
      const filtros = [["todos", "Todos"], ["relevantes", "Fatos relevantes (8-K)"], ["resultados", "Resultados"], ["relatorios", "10-K e 10-Q"]];
      area().innerHTML = `<div class="grade grade-empilhada"><div class="painel" data-info="documentos_sec"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Documentos entregues à SEC</h2>
          <div class="seletor" id="sel-docs">${filtros.map(([k, r]) => `<button data-k="${k}" class="${k === "todos" ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
        <div class="rolagem rolagem-y" id="lista-docs"></div>
        <div class="nota">Últimos 3 anos, com link para o documento original na SEC. 8-K = comunicado de fato relevante; o assunto vem dos itens informados pela empresa.</div></div></div>`;
      const desenhar = (f) => {
        const lista = docs.filter((d) => f === "todos" || (f === "relevantes" && d.relevante) || (f === "resultados" && /Resultado/.test(d.assunto)) || (f === "relatorios" && /^10-[KQ]/.test(d.tipo)));
        document.getElementById("lista-docs").innerHTML = lista.length ? `<table class="tabela"><tr><th>Data</th><th style="text-align:left">Tipo</th><th style="text-align:left">Assunto</th></tr>
          ${lista.map((d) => `<tr><td>${dataBR(d.data)}</td><td style="text-align:left" class="${d.relevante ? "" : "sub"}">${esc(d.tipo)}</td>
            <td style="text-align:left;white-space:normal"><a href="${esc(d.link)}" target="_blank" rel="noopener">${esc(d.assunto)}</a></td></tr>`).join("")}</table>` : `<p class="sub">Nenhum documento desse tipo.</p>`;
      };
      document.getElementById("sel-docs").addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        document.querySelectorAll("#sel-docs button").forEach((x) => x.classList.toggle("ativo", x === b));
        desenhar(b.dataset.k);
      });
      desenhar("todos");
    },
    cotacao: () => {
      area().innerHTML = `<div id="cotacao-empresa"></div>`;
      desenharCotacao({ cotacao_semanal: emp.cotacao_semanal, papel_referencia: emp.id }, { cotacoes: cot.preco ? { [emp.id]: cot } : {} });
    },
    resultados: () => {
      const ds = emp.demonstracoes_sec || {};
      const opcoes = [["anual", "Anual (último 10-K)"], ["trimestral", "Trimestral (último 10-Q)"]].filter(([k]) => ds[k]);
      if (!ds[DEMONSTRACAO_MUNDO] && opcoes.length) DEMONSTRACAO_MUNDO = opcoes[0][0];
      const d = ds[DEMONSTRACAO_MUNDO];
      const tabela = (t, baseRe) => {
        if (!t) return `<p class="sub">Demonstração não encontrada no relatório.</p>`;
        const base = baseRe ? (t.linhas.find((l) => !l.secao && baseRe.test(l.r)) || null) : null;
        const av = (x, i) => (base && x != null && base.v[i] ? `${num((x / base.v[i]) * 100, 1)}%` : "");
        return `<table class="tabela tabela-av"><tr><th style="text-align:left">${esc(t.unidade)}</th>${t.colunas.map((c) => `<th>${esc(c)}</th>${base ? '<th class="sub">AV</th>' : ""}`).join("")}</tr>
          ${t.linhas.map((l) => `<tr class="${l.secao ? "subtotal" : /^total|^net income|^net (loss|earnings)|^gross (margin|profit)|^operating income/i.test(l.r) ? "subtotal" : ""}">
            <td style="text-align:left;${l.secao ? "color:var(--ambar)" : ""}">${esc(l.r)}</td>
            ${l.v.map((x, i) => `<td>${x == null ? "" : num(x, Math.abs(x) < 100 && x % 1 ? 2 : 0)}</td>${base ? `<td class="sub">${av(x, i)}</td>` : ""}`).join("")}</tr>`).join("")}</table>`;
      };
      area().innerHTML = `<div class="grade grade-empilhada">
        <div class="painel" id="painel-indicadores"><h2>Painel de indicadores</h2>
          <p class="sub">Espaço reservado para o painel de indicadores (em montagem).</p>
          <details><summary class="sub" style="cursor:pointer">Tabela de indicadores (anos fechados e LTM, padronizados)</summary><div class="rolagem" id="tab-ind"></div></details></div>
        <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Demonstrações como divulgadas à SEC</h2>
          <div class="seletor" id="sel-dem">${opcoes.map(([k, r]) => `<button data-k="${k}" class="${k === DEMONSTRACAO_MUNDO ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
          ${d ? `<div class="nota">${esc(d.documento)} entregue em ${dataBR(d.data)} · <a href="${esc(d.link)}" target="_blank" rel="noopener">abrir o documento na SEC</a> ·
            linhas, nomes e abertura exatamente como a empresa divulgou (em inglês); AV = análise vertical (DRE sobre a receita total; balanço sobre o ativo total).</div>` :
            `<p class="sub">Demonstrações indisponíveis.</p>`}</div>
        ${d ? `<div class="painel" data-info="demonstracoes_sec"><h2>${esc((d.dre || {}).titulo || "Income statement")}</h2><div class="rolagem">${tabela(d.dre, /^(total )?(net )?(revenues?|sales)|^net sales|^total net revenue|^revenues?,? net/i)}</div></div>
          <div class="painel" data-info="demonstracoes_sec"><h2>${esc((d.balanco || {}).titulo || "Balance sheet")}</h2><div class="rolagem">${tabela(d.balanco, /^total assets$/i)}</div></div>
          <div class="painel" data-info="demonstracoes_sec"><h2>${esc((d.caixa || {}).titulo || "Cash flows")}</h2><div class="rolagem">${tabela(d.caixa, null)}</div></div>` : ""}
      </div>`;
      desenharIndicadores(emp);
      const sel = document.getElementById("sel-dem");
      if (sel) sel.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return; DEMONSTRACAO_MUNDO = b.dataset.k; ABAS.resultados(); });
    },
    graficos: () => {
      area().innerHTML = `<div class="cabecalho"><h2 style="margin:0">Gráficos</h2>
          <div class="seletor" id="visao">${["trimestral", "semestral", "anual"].map((v) => `<button data-v="${v}" class="${v === VISAO ? "ativo" : ""}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("")}</div></div>
        <div class="grade" id="graficos-empresa"></div>
        <div class="nota secao">Séries padronizadas a partir dos dados XBRL da SEC (US-GAAP), em US$: trimestres isolados pela diferença dos acumulados do ano;
          anos pelo número do 10-K. EBITDA = resultado operacional + depreciação e amortização da demonstração do fluxo de caixa. Bancos e seguradoras não divulgam
          lucro bruto nem resultado operacional e ficam com esses gráficos vazios.
          ${(emp.notas || {}).ebit_estimado ? `<b style="color:var(--ambar)">Esta empresa não divulga resultado operacional: EBIT e EBITDA são estimados (lucro antes do IR + despesas de juros − receitas financeiras).</b>` : ""}</div>`;
      document.getElementById("visao").addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        VISAO = b.dataset.v;
        document.querySelectorAll("#visao button").forEach((x) => x.classList.toggle("ativo", x === b));
        desenharGraficosEmpresa(emp);
      });
      desenharGraficosEmpresa(emp);
    },
    dividendos: () => {
      const A = emp.anual.series, rot = emp.anual.periodos.map((p) => rotuloPeriodo(p, "anual", emp.mes_fim_exercicio || 12));
      const dps = emp.dividendo_por_acao_ano || {}, anosDps = Object.keys(dps).sort();
      area().innerHTML = `<div class="grade">
        ${painelG("gd-pagos", "Dividendos e recompras de ações (DFC)", "dividendos_mundo")}
        ${painelG("gd-dps", "Dividendo por ação declarado (US$, por exercício)", "dividendos_mundo")}</div>`;
      grafico(document.getElementById("gd-pagos"), { rotulos: rot, eixoDir: "pct", series: [
        { nome: "Dividendos pagos", valores: A.div_pagos, cor: COR.verde, pilha: "r" },
        { nome: "Recompras de ações", valores: A.recompras || A.div_pagos.map(() => null), cor: COR.azul, pilha: "r" },
        { nome: "Payout (dividendos ÷ lucro)", valores: A.payout, tipo: "line", eixo: "dir", cor: COR.ambar }] });
      grafico(document.getElementById("gd-dps"), { rotulos: anosDps.map((d) => rotuloPeriodo(d, "anual", emp.mes_fim_exercicio || 12)), eixoEsq: "preco", series: [
        { nome: "US$ por ação", valores: anosDps.map((a) => dps[a]), cor: COR.verde }] });
    },
  };
  const mostrar = (k) => {
    limparGraficos();
    ABA_EMPRESA_MUNDO = ABAS[k] && ABAS_EMPRESA_MUNDO.some(([x]) => x === k) ? k : "negocio";
    document.querySelectorAll("#abas-empresa-mundo button").forEach((x) => x.classList.toggle("ativo", x.dataset.k === ABA_EMPRESA_MUNDO));
    ABAS[ABA_EMPRESA_MUNDO]();
  };
  document.getElementById("abas-empresa-mundo").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) mostrar(b.dataset.k); });
  mostrar(ABA_EMPRESA_MUNDO);
}

const mesAno = (iso) => (iso ? `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}` : "—");

function emConstrucao(itens) {
  return `<div class="aviso">Em construção: a estrutura está pronta e os dados entram nas próximas etapas.</div>
    <div class="grade">${itens.map(([nome, conteudo, fonte]) => `<div class="painel em-construcao"><h2>${nome}</h2>
      <p style="margin:0 0 8px;line-height:1.6">${conteudo}</p><div class="nota">Fonte prevista: ${fonte}</div></div>`).join("")}</div>`;
}

const Pares = (s) => (s ? s.datas.map((d, i) => [d, s.valores[i]]) : []);
const curvaPts = (c) => (c ? c.pontos.map((p) => [p.anos, p.taxa]) : []);
// Taxa básica guardada só nas mudanças: repete o valor mês a mês até hoje, para a linha não sumir
// quando a última mudança fica antes da janela do gráfico
const ateHoje = (s) => {
  const p = Pares(s);
  if (!p.length) return p;
  const saida = [], fim = new Date().toISOString().slice(0, 10), d = new Date(`${p[0][0].slice(0, 7)}-01T12:00:00`);
  let i = 0, atual = p[0][1];
  for (let iso = p[0][0]; iso <= fim; d.setMonth(d.getMonth() + 1), iso = d.toISOString().slice(0, 10)) {
    while (i < p.length && p[i][0] <= iso) { saida.push(p[i]); atual = p[i][1]; i++; }
    if (saida.length && saida[saida.length - 1][0] < iso) saida.push([iso, atual]);
  }
  while (i < p.length) { saida.push(p[i]); atual = p[i][1]; i++; }
  saida.push([fim, atual]);
  return saida;
};
const desde = (anos) => { const d = new Date(); d.setFullYear(d.getFullYear() - anos); return d.toISOString().slice(0, 10); };

// Juros básicos (BIS): taxa atual, data da última mudança e variação em 12 meses; séries em degrau (datas de mudança + último dia)
function tabelaBancosCentrais(BC) {
  const linhas = Object.values(BC).filter((s) => s.datas && s.datas.length).map((s) => {
    const n = s.valores.length, atual = s.valores[n - 1];
    let i = n - 1;
    while (i > 0 && s.valores[i - 1] === atual) i--;
    const ha12 = desde(1);
    let antes = null;
    s.datas.forEach((d, j) => { if (d <= ha12) antes = s.valores[j]; });
    return { nome: s.nome, atual, mudou: i > 0 ? s.datas[i] : null, var12: antes == null ? null : atual - antes, ult: s.datas[n - 1] };
  }).sort((a, b) => b.atual - a.atual);
  return `<div class="painel largo" data-info="juros_bancos_centrais"><h2>Juros básicos dos bancos centrais</h2><div class="rolagem"><table class="tabela">
    <tr><th style="text-align:left">País / banco central</th><th>Juro básico</th><th>Última mudança</th><th>Variação em 12 meses</th><th>Dado de</th></tr>
    ${linhas.map((l) => `<tr><td style="text-align:left">${esc(l.nome)}</td><td>${num(l.atual, 2)}%</td><td>${l.mudou ? dataBR(l.mudou) : "—"}</td>
      <td>${l.var12 == null ? "—" : `<span class="${l.var12 > 0 ? "neg" : l.var12 < 0 ? "pos" : ""}">${l.var12 > 0 ? "+" : ""}${num(l.var12, 2)} p.p.</span>`}</td>
      <td class="sub">${dataBR(l.ult)}</td></tr>`).join("")}
  </table></div><div class="nota">Taxa de política monetária de cada banco central, como informada ao BIS. Em vermelho, alta em 12 meses; em verde, corte.
    Fonte: BIS — Central bank policy rates (série diária).</div></div>`;
}

function painelG(id, titulo, info, extra = "", classe = "") {
  return `<div class="painel ${classe}" data-info="${info}"><h2>${titulo}</h2><div class="grafico${classe.includes("largo") ? " alto" : ""}" id="${id}"></div>${extra}</div>`;
}

function curvasPorData(curvas) {
  return Object.keys(curvas || {}).map((r, i) => ({ nome: `${r} (${dataBR(curvas[r].data)})`, valores: curvaPts(curvas[r]), tipo: "line",
    cor: PALETA_DATAS[i % PALETA_DATAS.length], tracejado: i > 0 }));
}

async function paginaOffshore(secao, parametro, tema) {
  const off = await dados("dados/offshore.json").catch(() => null);
  if (secao === "empresas") {
    const [t, sub, itens] = PLANO_OFFSHORE.empresas;
    app.innerHTML = `<div class="cabecalho"><div><h1>Mundo · ${t}</h1><div class="sub">${sub}</div></div></div>${emConstrucao(itens)}`;
    return;
  }
  if (!off) { app.innerHTML = `<p class="erro">Dados do exterior indisponíveis.</p>`; return; }
  const cab = (titulo, sub, extra = "") => `<div class="cabecalho"><div><h1>${titulo}</h1><div class="sub">${sub} · atualizado em ${dataHoraBR(off.gerado_em)}</div></div>${extra}</div>`;
  const T = off.treasuries || {}, F = off.fed || {}, B = off.bls || {}, E = off.bce || {}, Z = off.eurostat || {};
  const u = (s) => ultimo(s);
  const mes = (s) => (u(s).data ? `${MESES[Number(u(s).data.slice(5, 7)) - 1]}/${u(s).data.slice(2, 4)}` : "");
  const ust10 = T.historico ? u(T.historico["10 anos"]) : {};

  if (secao === "macro") {
    const sub = SUBS_MACRO_OFF.some(([k]) => k === parametro) ? parametro : SUBS_MACRO_OFF[0][0];
    const abas = "";  // as abas (Global, Mercados, EUA, Europa, China) ficam na barra do Painel
    const mundo = ["china", "global", "mercados"].includes(sub) ? await dados("dados/mundo.json").catch(() => null) : null;
    if (["china", "global", "mercados"].includes(sub) && !mundo) { app.innerHTML = `${cab(`${NOME_REGIAO[sub] || "Mundo"} · Macro`, "")}${abas}<p class="sub">Dados indisponíveis no momento.</p>`; return; }
    if (sub === "global") { desenharGlobal(mundo, cab, abas); return; }
    if (sub === "mercados") { desenharMercados(mundo, cab, abas); return; }
    desenharPaisOff(sub, off, cab, abas, mundo, tema);
    return;
  }

  if (secao === "juros") {
    const J = off.juros_mundo || {};
    if (!SUBS_JUROS_OFF.some(([k]) => k === ABA_JUROS_OFF)) ABA_JUROS_OFF = "mundo";
    const abasJ = `<div class="seletor seletor-editoria" id="sub-juros-off" style="margin:-4px 0 12px">${SUBS_JUROS_OFF.map(([k, n]) =>
      `<button data-k="${k}" class="${k === ABA_JUROS_OFF ? "ativo" : ""}">${n}</button>`).join("")}</div>`;
    const fontes = { mundo: "BIS (juros básicos, diário) e OCDE (juros de mercado, mensal)", eua: "Tesouro dos EUA e Fed de Nova York",
      euro: "BCE (taxas, curva AAA e juro de 10 anos por país)", china: "BIS (juro básico) e OCDE (juros de mercado, mensal)" }[ABA_JUROS_OFF];
    const H = T.historico || {};
    const BC = J.bancos_centrais || {}, LP = J.longo_prazo || {}, CP = J.curto_prazo || {}, EU = J.euro_10a || {};
    // série mensal da OCDE só entra se estiver em dia (a Indonésia, por exemplo, parou em dez/2024)
    const emDia = (s) => s && s.datas.length && s.datas[s.datas.length - 1] >= desde(1).slice(0, 7);
    const linhasPaises = (fonte, ids, degrau = false) => ids.filter((k) => fonte[k] && (degrau || emDia(fonte[k]))).map((k, j) => ({
      nome: fonte[k].nome, valores: degrau ? ateHoje(fonte[k]) : Pares(fonte[k]), tipo: "line", cor: PALETA_GRAF[j % PALETA_GRAF.length] }));
    let corpo = "", cartoes = [], desenhar = () => {}, depois = () => {};
    if (ABA_JUROS_OFF === "mundo") {
      // o Copom fica em Juros · Brasil; aqui o Brasil só aparece nos gráficos e na tabela comparativos
      cartoes = [["US", "Fed (EUA)"], ["XM", "BCE"], ["CN", "China"], ["JP", "Japão"], ["GB", "Banco da Inglaterra"]]
        .map(([k, r]) => cartao(r, pctPronto(u(BC[k]).valor, 2), BC[k] ? `juro básico · ${dataBR(u(BC[k]).data)}` : ""))
        .concat([cartao("Treasury 10 anos", pctPronto(ust10.valor), dataBR(ust10.data))]);
      // um gráfico de juros básicos e um de 10 anos, cada um com os botões Desenvolvidos / Em desenvolvimento
      const GRUPOS = {
        desenvolvidos: { bc: ["US", "XM", "JP", "GB", "CA", "AU", "CH"], lp: ["USA", "EUAAA", "DEU", "FRA", "ITA", "ESP", "JPN", "GBR"] },
        // Turquia fica só na tabela: o juro dela (dezenas de %) achataria as outras linhas
        emergentes: { bc: ["BR", "CN", "MX", "CL", "CO", "PE", "ZA", "IN", "ID", "KR"], lp: ["BRA", "CHN", "MEX", "CHL", "COL", "ZAF", "IND", "KOR", "IDN"] },
      };
      const botoesGrupo = `<div class="seletor" data-grupo-juros>${[["desenvolvidos", "Desenvolvidos"], ["emergentes", "Em desenvolvimento"]].map(([k, n]) =>
        `<button data-k="${k}" class="${GRUPOS_JUROS[k] ? "ativo" : ""}" title="Mostrar ou tirar do gráfico os países do grupo">${n}</button>`).join("")}</div>`;
      // todos os países no mesmo gráfico; cor fixa por país; emergentes tracejados
      const linhasGrupos = (fonte, chave, degrau) => ["desenvolvidos", "emergentes"].flatMap((gr) => GRUPOS[gr][chave].map((k) => [gr, k]))
        .filter(([, k]) => fonte[k] && (degrau || emDia(fonte[k])))
        .map(([gr, k], j) => [gr, { nome: fonte[k].nome, valores: degrau ? ateHoje(fonte[k]) : Pares(fonte[k]), tipo: "line",
          cor: PALETA_GRAF[j % PALETA_GRAF.length], tracejado: gr === "emergentes" }])
        .filter(([gr]) => GRUPOS_JUROS[gr]).map(([, s]) => s);
      const painelBotoes = (id, titulo, info) => `<div class="painel" data-info="${info}"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">${titulo}</h2>
        ${botoesGrupo}</div><div class="grafico" id="${id}"></div></div>`;
      corpo = `${painelBotoes("gw-bc", "Juros básicos dos bancos centrais", "juros_bancos_centrais")}${painelBotoes("gw-10", "Juro de 10 anos", "juros_10a_paises")}
        ${tabelaBancosCentrais(BC)}`;
      desenhar = () => {
        ["gw-bc", "gw-10"].forEach((id) => { const el = document.getElementById(id); const a = echarts.getInstanceByDom(el); if (a) { graficos.splice(graficos.indexOf(a), 1); a.dispose(); } });
        grafico(document.getElementById("gw-bc"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto", degrau: true,
          series: linhasGrupos(BC, "bc", true) });
        grafico(document.getElementById("gw-10"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto",
          series: linhasGrupos({ ...LP, ...(E.aaa_10a ? { EUAAA: { nome: "Zona do Euro (AAA, BCE)", ...E.aaa_10a } } : {}) }, "lp", false) });
        document.querySelectorAll("[data-grupo-juros] button").forEach((b) => b.classList.toggle("ativo", !!GRUPOS_JUROS[b.dataset.k]));
      };
      depois = () => document.querySelectorAll("[data-grupo-juros]").forEach((sel) => sel.addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        const k = b.dataset.k;
        if (GRUPOS_JUROS[k] && !(GRUPOS_JUROS.desenvolvidos && GRUPOS_JUROS.emergentes)) return;  // pelo menos um grupo de países no gráfico
        GRUPOS_JUROS[k] = !GRUPOS_JUROS[k];
        desenhar();
      }));
    } else if (ABA_JUROS_OFF === "eua") {
      // inflação implícita: juro nominal menos juro real (TIPS) de 10 anos, nas datas em que os dois existem
      const real10 = Object.fromEntries(Pares(H["10 anos real (TIPS)"]));
      const implicita = Pares(H["10 anos"]).filter(([d]) => real10[d] != null).map(([d, v]) => [d, Math.round((v - real10[d]) * 100) / 100]);
      cartoes = [cartao("Fed Funds (meta)", u(F.meta_min).valor != null ? `${num(u(F.meta_min).valor, 2)}–${num(u(F.meta_max).valor, 2)}%` : "—", `efetiva ${pctPronto(u(F.effr).valor)}`),
        cartao("Treasury 2 anos", pctPronto(u(H["2 anos"]).valor), dataBR(u(H["2 anos"]).data)), cartao("Treasury 10 anos", pctPronto(ust10.valor), dataBR(ust10.data)),
        cartao("Juro real 10 anos (TIPS)", pctPronto(u(H["10 anos real (TIPS)"]).valor), dataBR(u(H["10 anos real (TIPS)"]).data)),
        cartao("Inflação implícita 10 anos", pctPronto(implicita.length ? implicita[implicita.length - 1][1] : null), "nominal − TIPS"),
        cartao("Inclinação 10a − 2a", u(H["inclinação 10a − 2a"]).valor != null ? `${num(u(H["inclinação 10a − 2a"]).valor, 2)} p.p.` : "—", "Treasuries")];
      corpo = `${painelG("gq-ust", "Treasuries — curva nominal", "ust_curva")}${painelG("gq-tips", "Treasuries — curva real (TIPS)", "ust_real")}
        ${painelG("gq-hist", "Treasuries de 2, 10 e 30 anos", "ust_hist")}${painelG("gq-incl", "Inclinação da curva: 10 anos − 2 anos", "ust_hist")}
        ${painelG("gq-fed", "Fed Funds: meta, taxa efetiva e SOFR", "fed_funds")}${painelG("gq-be", "Inflação implícita de 10 anos (Treasury nominal − TIPS)", "breakeven_eua")}`;
      desenhar = () => {
        grafico(document.getElementById("gq-ust"), { xNome: "anos até o vencimento", eixoEsq: "pctPronto", series: curvasPorData(T.nominal) });
        grafico(document.getElementById("gq-tips"), { xNome: "anos até o vencimento", eixoEsq: "pctPronto", series: curvasPorData(T.real) });
        grafico(document.getElementById("gq-hist"), { xTempo: true, inicioTempo: desde(5), deslizante: true, eixoEsq: "pctPronto", series: [
          { nome: "2 anos", valores: Pares(H["2 anos"]), tipo: "line", cor: COR.ciano }, { nome: "10 anos", valores: Pares(H["10 anos"]), tipo: "line", cor: COR.ambar },
          { nome: "30 anos", valores: Pares(H["30 anos"]), tipo: "line", cor: COR.roxo }, { nome: "10 anos real (TIPS)", valores: Pares(H["10 anos real (TIPS)"]), tipo: "line", cor: COR.verde, tracejado: true }] });
        grafico(document.getElementById("gq-incl"), { xTempo: true, inicioTempo: desde(5), deslizante: true, eixoEsq: "pctPronto", series: [
          { nome: "10a − 2a (pontos percentuais)", valores: Pares(H["inclinação 10a − 2a"]), tipo: "line", cor: COR.ambar }] });
        grafico(document.getElementById("gq-fed"), { xTempo: true, inicioTempo: desde(5), deslizante: true, eixoEsq: "pctPronto", degrau: true, series: [
          { nome: "Meta — limite superior", valores: ateHoje(F.meta_max), tipo: "line", cor: COR.ambar }, { nome: "Meta — limite inferior", valores: ateHoje(F.meta_min), tipo: "line", cor: COR.ambar, tracejado: true },
          { nome: "Efetiva (EFFR)", valores: Pares(F.effr), tipo: "line", cor: COR.ciano }, { nome: "SOFR", valores: Pares(F.sofr), tipo: "line", cor: COR.roxo }] });
        grafico(document.getElementById("gq-be"), { xTempo: true, inicioTempo: desde(5), deslizante: true, eixoEsq: "pctPronto", series: [
          { nome: "Inflação implícita de 10 anos", valores: implicita, tipo: "line", cor: COR.vermelho }] });
      };
    } else if (ABA_JUROS_OFF === "euro") {
      const de = Object.fromEntries(Pares(EU.DE));
      const spread = (k) => Pares(EU[k]).filter(([d]) => de[d] != null).map(([d, v]) => [d, Math.round((v - de[d]) * 1000) / 1000]);
      cartoes = [cartao("BCE (depósito)", pctPronto(u(E.deposito).valor), dataBR(u(E.deposito).data)), cartao("€STR", pctPronto(u(E.estr).valor), dataBR(u(E.estr).data)),
        cartao("AAA 10 anos", pctPronto(u(E.aaa_10a).valor), dataBR(u(E.aaa_10a).data)),
        ...[["DE", "Alemanha 10 anos"], ["IT", "Itália 10 anos"], ["FR", "França 10 anos"]].map(([k, r]) => cartao(r, pctPronto(u(EU[k]).valor, 2), EU[k] ? `${mesAno(u(EU[k]).data)} · média do mês` : ""))];
      corpo = `${painelG("gq-bce", "BCE: taxa de depósito e €STR", "bce_juros")}${painelG("gq-eur", "Zona do Euro — curva de juros (títulos AAA)", "curva_euro")}
        ${painelG("gq-pais", "Juro de 10 anos por país", "juros_euro_paises")}${painelG("gq-spread", "Diferença para a Alemanha (pontos percentuais)", "spread_euro")}
        ${painelG("gq-eur10", "Juro de 10 anos: Treasury x Zona do Euro AAA", "curva_euro", "", "largo")}`;
      desenhar = () => {
        grafico(document.getElementById("gq-bce"), { xTempo: true, inicioTempo: desde(5), deslizante: true, eixoEsq: "pctPronto", degrau: true, series: [
          { nome: "Taxa de depósito", valores: ateHoje(E.deposito), tipo: "line", cor: COR.ambar }, { nome: "€STR", valores: Pares(E.estr), tipo: "line", cor: COR.ciano }] });
        grafico(document.getElementById("gq-eur"), { xNome: "anos até o vencimento", eixoEsq: "pctPronto", series: curvasPorData(E.curva) });
        grafico(document.getElementById("gq-pais"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto",
          series: linhasPaises(EU, ["DE", "FR", "IT", "ES", "PT", "GR", "NL"]) });
        grafico(document.getElementById("gq-spread"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto",
          series: ["IT", "FR", "ES", "PT", "GR"].filter((k) => EU[k]).map((k, j) => ({ nome: `${EU[k].nome} − Alemanha`, valores: spread(k), tipo: "line", cor: PALETA_GRAF[j] })) });
        grafico(document.getElementById("gq-eur10"), { xTempo: true, inicioTempo: desde(5), deslizante: true, eixoEsq: "pctPronto", series: [
          { nome: "Treasury 10 anos", valores: Pares(H["10 anos"]), tipo: "line", cor: COR.ambar }, { nome: "Zona do Euro AAA 10 anos", valores: Pares(E.aaa_10a), tipo: "line", cor: COR.roxo }] });
      };
    } else {  // China
      cartoes = [cartao("Juro básico (PBoC)", pctPronto(u(BC.CN).valor, 2), BC.CN ? `BIS · ${dataBR(u(BC.CN).data)}` : ""),
        cartao("Interbancário 3 meses", pctPronto(u(CP.CHN).valor, 2), CP.CHN ? `OCDE · ${mesAno(u(CP.CHN).data)}` : ""),
        cartao("Juro de 10 anos", pctPronto(u(LP.CHN).valor, 2), LP.CHN ? `OCDE · ${mesAno(u(LP.CHN).data)}` : "")];
      corpo = `<div class="painel largo"><h2>Sobre os dados da China</h2><p class="sub" style="line-height:1.6">Não há fonte oficial gratuita com acesso
          automático à curva de juros diária da China: o Banco do Povo da China (PBoC) e as bolsas chinesas não oferecem esses dados de forma aberta.
          Por isso, o juro básico vem do BIS (que reúne as taxas de política monetária informadas pelos bancos centrais) e os juros de mercado
          (interbancário de 3 meses e título do governo de 10 anos) vêm da OCDE, em <b>médias mensais</b> e com cerca de 1 a 2 meses de atraso.</p></div>
        ${painelG("gc-bc", "Juro básico da China (PBoC)", "juros_china")}${painelG("gc-merc", "Juros de mercado da China: 3 meses e 10 anos (mensal)", "juros_china")}
        ${painelG("gc-comp", "Juro de 10 anos: China x EUA (mensal)", "juros_10a_paises", "", "largo")}`;
      desenhar = () => {
        grafico(document.getElementById("gc-bc"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto", degrau: true,
          series: BC.CN ? [{ nome: "Juro básico", valores: ateHoje(BC.CN), tipo: "line", cor: COR.vermelho }] : [] });
        grafico(document.getElementById("gc-merc"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto", series: [
          ...(CP.CHN ? [{ nome: "Interbancário 3 meses", valores: Pares(CP.CHN), tipo: "line", cor: COR.ciano }] : []),
          ...(LP.CHN ? [{ nome: "Título do governo 10 anos", valores: Pares(LP.CHN), tipo: "line", cor: COR.ambar }] : [])] });
        grafico(document.getElementById("gc-comp"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto",
          series: linhasPaises(LP, ["CHN", "USA"]) });
      };
    }
    app.innerHTML = `${cab(ABA_JUROS_OFF === "mundo" ? "Mundo · Política monetária" : `${NOME_REGIAO[ABA_JUROS_OFF]} · Juros`, `${fontes} · taxas em % a.a.`, `<a class="botao" href="downloads/offshore.xlsx" download>Baixar planilha do Mundo</a>`)}
      ${abasJ}<div class="grade-cartoes">${cartoes.join("")}</div><div class="grade">${corpo}</div>`;
    desenhar();
    depois();
    document.getElementById("sub-juros-off").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      ABA_JUROS_OFF = b.dataset.k;
      paginaOffshore("juros");
    });
    return;
  }

  if (secao === "downloads") {
    app.innerHTML = `${cab("Mundo · Downloads", "Planilha com as séries do exterior, atualizada todo dia")}
      <div class="grade"><div class="painel"><h2>Mundo</h2><p class="sub" style="line-height:1.6">Treasuries (curvas nas datas de comparação e histórico de 2, 10 e 30 anos),
        Fed Funds, SOFR, BCE (depósito, €STR e curva AAA), inflação e emprego dos EUA (BLS) e inflação, desemprego e PIB da Zona do Euro (Eurostat).</p>
        <a class="botao" href="downloads/offshore.xlsx" download>Baixar offshore.xlsx</a></div></div>
      <div class="nota secao">Cada gráfico do site também tem o botão ⤓ para baixar a série daquele gráfico em CSV.</div>`;
    return;
  }

  // Início do Offshore
  const [agenda, noticias] = await Promise.all([dados("dados/agenda_offshore.json").catch(() => null), dados("dados/noticias_offshore.json").catch(() => null)]);
  const mMin = u(F.meta_min), mMax = u(F.meta_max);
  const mercadoOff = ((noticias && noticias.itens) || []).filter((n) => n.tipo === "mercado");
  app.innerHTML = `${cab("Mundo · painel", "Agenda, indicadores e notícias dos EUA e da Zona do Euro")}
    <div class="painel secao-topo"><h2>Próximas decisões de juros</h2>${tabelaAgenda(agenda, 120)}<div class="nota"><a href="#/off/noticias">Ver agenda e notícias</a></div></div>
    <div class="grade-cartoes">
      ${cartao("Fed Funds (meta)", mMin.valor != null ? `${num(mMin.valor, 2)}–${num(mMax.valor, 2)}%` : "—", `efetiva ${pctPronto(u(F.effr).valor)}`)}
      ${cartao("Treasury 10 anos", pctPronto(ust10.valor), dataBR(ust10.data))}
      ${cartao("CPI EUA 12m", pctPronto(u(B.cpi_12m).valor, 1), `núcleo ${pctPronto(u(B.cpi_nucleo_12m).valor, 1)} · ${mes(B.cpi_12m)}`)}
      ${cartao("Desemprego EUA", pctPronto(u(B.desemprego).valor, 1), mes(B.desemprego))}
      ${cartao("BCE (depósito)", pctPronto(u(E.deposito).valor), `€STR ${pctPronto(u(E.estr).valor)}`)}
      ${cartao("HICP 12m", pctPronto(u(Z.hicp_12m).valor, 1), `núcleo ${pctPronto(u(Z.hicp_nucleo_12m).valor, 1)} · ${mes(Z.hicp_12m)}`)}
    </div>
    <div class="grade">
      ${painelG("gi-ust", "Curva de Treasuries — hoje vs. 1 ano", "ust_curva")}
      ${painelG("gi-juros", "Juros básicos: Fed Funds x BCE (depósito)", "fed_funds")}
    </div>
    <div class="painel secao"><h2>Notícias de mercado</h2>${listaNoticias(mercadoOff, 40)}
      <div class="nota">Manchetes de WSJ, Financial Times, CNBC, MarketWatch, The Guardian e BBC, com link para o jornal. <a href="#/off/noticias">Ver todas</a></div></div>
    ${off.falhas && off.falhas.length ? `<div class="nota secao">Fontes com falha na última atualização (mostrando a versão anterior): ${esc(off.falhas.join("; "))}</div>` : ""}`;
  const N = T.nominal || {};
  grafico(document.getElementById("gi-ust"), { xNome: "anos até o vencimento", eixoEsq: "pctPronto", series: curvasPorData(
    Object.fromEntries(["hoje", "1 ano"].filter((k) => N[k]).map((k) => [k, N[k]]))) });
  grafico(document.getElementById("gi-juros"), { xTempo: true, inicioTempo: desde(10), deslizante: true, eixoEsq: "pctPronto", degrau: true, series: [
    { nome: "Fed Funds (limite superior)", valores: ateHoje(F.meta_max), tipo: "line", cor: COR.verde }, { nome: "BCE (depósito)", valores: ateHoje(E.deposito), tipo: "line", cor: COR.roxo }] });
}

/* ============ Juro real e taxa vigente (Mundo · Juros e Gráficos · Países) ============ */

// valor de uma série "em degraus" (taxa básica) vigente em cada data
function vigente(serie, datas) {
  const pares = Pares(serie);
  let k = 0, atual = null;
  return datas.map((d) => { while (k < pares.length && pares[k][0] <= d) atual = pares[k++][1]; return atual; });
}

// juro real ex-post mensal: (1 + taxa básica vigente no mês) ÷ (1 + inflação 12 meses) − 1
function juroReal(taxa, inflacao12m) {
  const fimDoMes = inflacao12m.datas.map((d) => { const x = new Date(`${d}T12:00:00`); x.setMonth(x.getMonth() + 1, 0); return x.toISOString().slice(0, 10); });
  const t = vigente(taxa, fimDoMes);
  return inflacao12m.datas.map((d, i) => [d, t[i] == null ? null : ((1 + t[i] / 100) / (1 + inflacao12m.valores[i] / 100) - 1) * 100]).filter((p) => p[1] != null);
}

/* ============ Metas de inflação (linhas de referência dos gráficos de inflação) ============ */
// Brasil: meta do CMN para o ano-calendário e o intervalo de tolerância (2003 e 2004: metas ajustadas; meta contínua de 3% desde 2025);
// Fed: 2% ao ano no PCE, formal desde jan/2012; BCE: 2% (até 2021, "abaixo mas perto de 2%")
const METAS_BR = { 1999: [8, 2], 2000: [6, 2], 2001: [4, 2], 2002: [3.5, 2], 2003: [4, 2.5], 2004: [5.5, 2.5], 2005: [4.5, 2.5],
  2017: [4.5, 1.5], 2018: [4.5, 1.5], 2019: [4.25, 1.5], 2020: [4, 1.5], 2021: [3.75, 1.5], 2022: [3.5, 1.5], 2023: [3.25, 1.5] };
const metaBr = (ano) => METAS_BR[ano] || (ano >= 2006 && ano <= 2016 ? [4.5, 2] : ano >= 2024 ? [3, 1.5] : null);
// uma data por mês, de `ini` (AAAA-MM) até o mês corrente, com o valor f(ano) (null fica de fora)
function mensalAteHoje(ini, f) {
  const saida = [], fim = new Date().toISOString().slice(0, 7), d = new Date(`${ini}-01T12:00:00`);
  for (let am = ini; am <= fim; d.setMonth(d.getMonth() + 1), am = d.toISOString().slice(0, 7)) {
    const v = f(Number(am.slice(0, 4)));
    if (v != null) saida.push([`${am}-01`, v]);
  }
  return saida;
}
// quais: "br" (meta, teto e piso), "fed", "bce" ou "2%" (Fed e BCE juntos); `cores` troca a cor da meta por país
function metasInflacao(quais, eixo = "esq", cores = {}) {
  const ref = (nome, valores, cor, extra = {}) => ({ nome, valores, tipo: "line", cor, eixo, tracejado: true, fina: true, ref: true, ...extra });
  return quais.flatMap((q) => {
    if (q === "br") {
      const meta = [ref("Meta de inflação do Brasil (CMN)", mensalAteHoje("1999-06", (a) => (metaBr(a) || [])[0] ?? null), cores.br || COR.vermelho)];
      return cores.br ? meta : [...meta, ref("Teto da meta", mensalAteHoje("1999-06", (a) => (metaBr(a) ? metaBr(a)[0] + metaBr(a)[1] : null)), COR.cinza, { pontilhado: true }),
        ref("Piso da meta", mensalAteHoje("1999-06", (a) => (metaBr(a) ? metaBr(a)[0] - metaBr(a)[1] : null)), COR.cinza, { pontilhado: true })];
    }
    if (q === "fed") return [ref("Meta do Fed (2%)", mensalAteHoje("2012-01", () => 2), cores.fed || COR.vermelho)];
    if (q === "bce") return [ref("Meta do BCE (2%)", mensalAteHoje("1999-01", () => 2), cores.bce || COR.vermelho)];
    if (q === "2%") return [ref("Meta do Fed e do BCE (2%)", mensalAteHoje("2012-01", () => 2), cores["2%"] || COR.azul)];
    return [];
  });
}

/* ============ Transformações de cada gráfico: médias móveis e variação em 12 meses ============ */
// mesma data n meses antes (o dia passa para o último do mês quando não existe: 31/mar − 1 mês = 28 ou 29/fev)
const mesmaDataAntes = (iso, n) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`), dia = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() - n);
  d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.toISOString().slice(0, 10);
};
// média móvel de n meses pela data: serve para séries diárias, semanais, mensais e trimestrais (só onde a janela está completa)
function mediaMovelMeses(p, n) {
  p = semNulos(p);
  const saida = [];
  let ini = 0, soma = 0;
  p.forEach(([d, v], i) => {
    soma += v;
    const corte = mesmaDataAntes(d, n);
    let saiu = false;
    while (p[ini][0] <= corte) { soma -= p[ini][1]; ini++; saiu = true; }
    if (saiu || ini > 0) saida.push([d, soma / (i - ini + 1)]);
  });
  return saida;
}
// variação contra 12 meses antes: "pp" = diferença (pontos percentuais ou da unidade da série), "pct" = variação relativa em %
function variacao12(p, modo) {
  p = semNulos(p);
  const saida = [];
  let j = -1;
  p.forEach(([d, v]) => {
    const alvo = mesmaDataAntes(d, 12);
    while (j + 1 < p.length && p[j + 1][0] <= alvo) j++;
    if (j < 0 || (new Date(alvo) - new Date(p[j][0])) / 864e5 > 40) return;  // sem ponto perto de 12 meses antes
    const a = p[j][1];
    if (modo === "pp") saida.push([d, v - a]);
    else if (a) saida.push([d, (v / a - 1) * 100]);
  });
  return saida;
}

/* ============ Gráficos · Países: mapa-múndi e bolhas por tema, e as séries de Brasil, EUA, Zona do Euro e China ============ */
const PAISES = { br: ["Brasil", COR.verde], eua: ["EUA", COR.azul], euro: ["Zona do Euro", COR.roxo], china: ["China", COR.vermelho] };
// Mapa-múndi (Natural Earth 1:110m, pelo pacote world-atlas): cada país tem o código ISO3 como nome e o ISO2 em "iso2"
let MAPA_MUNDO = null;
function carregarMapaMundo() {
  if (!MAPA_MUNDO) {
    MAPA_MUNDO = fetch("assets/mapa-mundo.json").then((r) => { if (!r.ok) throw new Error(`mapa: HTTP ${r.status}`); return r.json(); }).then((geo) => {
      echarts.registerMap("mundo", geo);
      const iso2 = Object.fromEntries(geo.features.map((f) => [f.properties.name, f.properties.iso2]));
      return { iso2, iso3: Object.fromEntries(Object.entries(iso2).filter(([, a2]) => a2).map(([a3, a2]) => [a2, a3])) };
    });
    MAPA_MUNDO.catch(() => { MAPA_MUNDO = null; });
  }
  return MAPA_MUNDO;
}
const NOMES_REGIAO = (() => { try { return new Intl.DisplayNames(["pt-BR"], { type: "region" }); } catch (_) { return null; } })();
const nomePais = (a2, reserva = "") => { try { return (NOMES_REGIAO && a2 && NOMES_REGIAO.of(a2)) || reserva || a2; } catch (_) { return reserva || a2; } };
// Zona do Euro (com a Bulgária desde jan/2026): o juro básico do BIS só existe para o agregado (XM)
const ZONA_EURO = ["AUT", "BEL", "BGR", "HRV", "CYP", "EST", "FIN", "FRA", "DEU", "GRC", "IRL", "ITA", "LVA", "LTU", "LUX", "MLT", "NLD", "PRT", "SVK", "SVN", "ESP"];

// indicadores do mapa de cada tema. f: "fmi" (anual, com seletor de ano; projeções a partir do ano corrente), "bis" (último dado
// de cada país) ou "juro_real" (juro básico − inflação em 12 meses, os dois do BIS). div: escala com o zero no meio.
const UNIDADES_MAPA = {
  "%": (v) => pctPronto(v, 1), "p.p.": (v) => `${num(v, 1)} p.p.`, "% do PIB": (v) => `${num(v, 1)}% do PIB`,
  "US$": (v) => `US$ ${num(v, 0)}`, "US$ bi": (v) => (Math.abs(v) >= 1000 ? `US$ ${num(v / 1000, 2)} tri` : `US$ ${num(v, 0)} bi`),
};
const INDICADORES_MAPA = {
  crescimento: [
    { k: "NGDP_RPCH", f: "fmi", nome: "Crescimento do PIB real", un: "%", div: true },
    { k: "NGDPDPC", f: "fmi", nome: "PIB per capita", un: "US$" },
    { k: "NGDPD", f: "fmi", nome: "PIB em dólares", un: "US$ bi" },
    { k: "LUR", f: "fmi", nome: "Desemprego", un: "%" },
  ],
  inflacao: [
    { k: "inflacao", f: "bis", nome: "Inflação em 12 meses", un: "%" },
    { k: "PCPIPCH", f: "fmi", nome: "Inflação média no ano (FMI)", un: "%" },
  ],
  juros: [
    { k: "juro", f: "bis", nome: "Juro básico", un: "%" },
    { k: "juro_real", f: "juro_real", nome: "Juro real (básico − inflação 12m)", un: "p.p.", div: true },
  ],
  credito: [
    { k: "credito", f: "bis", nome: "Crédito ao setor privado", un: "% do PIB" },
    { k: "familias", f: "bis", nome: "Crédito às famílias", un: "% do PIB" },
    { k: "empresas", f: "bis", nome: "Crédito às empresas", un: "% do PIB" },
    { k: "hiato", f: "bis", nome: "Hiato do crédito", un: "p.p.", div: true },
  ],
  fiscal: [
    { k: "GGXWDG_NGDP", f: "fmi", nome: "Dívida bruta do governo", un: "% do PIB" },
    { k: "GGXCNL_NGDP", f: "fmi", nome: "Resultado nominal do governo", un: "% do PIB", div: true },
  ],
};
const MAPA_OPC = {};   // { [tema]: { ind, ano } }
const BOLHA_ANO = {};  // { [tema]: ano } das bolhas com dados anuais do FMI

// Valores de um indicador por país (código ISO3): { ISO3: { v, data } }
function valoresPorPais(ctx, ind, ano, iso) {
  const { mundo, off } = ctx;
  const G = (mundo && mundo.global) || {}, BIS = (mundo && mundo.paises_bis) || {};
  const saida = {};
  if (ind.f === "fmi") {
    const m = (G.mapa || {})[ind.k];
    if (m && m.anos) {
      const i = m.anos.indexOf(String(ano));
      if (i >= 0) Object.entries(m.paises).forEach(([c, vs]) => { if (vs[i] != null) saida[c] = { v: vs[i], data: String(ano) }; });
    } else {  // versão antiga do mundo.json: só os países da seção Global
      Object.entries(((G.indicadores || {})[ind.k] || {}).valores || {}).forEach(([c, x]) => { if (x[ano] != null) saida[c] = { v: x[ano], data: String(ano) }; });
    }
    return saida;
  }
  // último dado de cada país (até 2 anos de idade); o agregado da Zona do Euro (XM) preenche os países do euro sem dado próprio
  const ultimos = (k) => {
    const s = BIS[k], r = {}, limite = desde(2);
    if (s && s.datas) {
      Object.entries(s.paises).forEach(([a2, vs]) => {
        for (let i = vs.length - 1; i >= 0; i--) if (vs[i] != null) { if (s.datas[i] >= limite) r[a2] = { v: vs[i], data: s.datas[i] }; break; }
      });
    } else if (k === "juro") {  // sem o mundo.json novo: os 18 bancos centrais da seção Mundo · Juros
      Object.entries(((off && off.juros_mundo) || {}).bancos_centrais || {}).forEach(([a2, x]) => { const u = ultimo(x); if (u.valor != null) r[a2] = { v: u.valor, data: u.data }; });
    }
    const porIso3 = {};
    Object.entries(r).forEach(([a2, x]) => { if (iso.iso3[a2]) porIso3[iso.iso3[a2]] = x; });
    if (r.XM) ZONA_EURO.forEach((c) => { if (!porIso3[c]) porIso3[c] = { ...r.XM, zona: true }; });
    return porIso3;
  };
  if (ind.f === "juro_real") {
    const j = ultimos("juro"), inf = ultimos("inflacao");
    Object.keys(j).forEach((c) => { if (inf[c]) saida[c] = { v: j[c].v - inf[c].v, data: inf[c].data }; });
    return saida;
  }
  return ultimos(ind.k);
}

const mesAnoLongo = (iso) => (iso.length === 4 ? iso : mesAno(iso));
// percentis para a escala de cores: um país extremo (Argentina, Turquia) não apaga as cores dos outros
const percentil = (vs, q) => { const s = [...vs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))] : 0; };

function graficoMapa(el, { valores, ind, anoCorrente }) {
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g);
  const fmt = UNIDADES_MAPA[ind.un], vs = Object.values(valores).map((x) => x.v);
  let min = percentil(vs, 0.05), max = percentil(vs, 0.95);
  if (ind.div) { const m = Math.max(Math.abs(min), Math.abs(max)) || 1; min = -m; max = m; }
  if (min === max) max = min + 1;
  const nomes = {};
  echarts.getMap("mundo").geoJSON.features.forEach((f) => { nomes[f.properties.name] = nomePais(f.properties.iso2, f.properties.name); });
  g.setOption({
    backgroundColor: "transparent", textStyle: { fontFamily: "Montserrat" },
    tooltip: { trigger: "item", backgroundColor: "#1E211B", borderColor: COR.borda, textStyle: { color: "#EDEFE9", fontSize: 12 },
      formatter: (p) => { const x = valores[p.name];
        return `<b>${esc(nomes[p.name] || p.name)}</b><br>${esc(ind.nome)}: <b>${x ? fmt(x.v) : "sem dado"}</b>${x ? `<br><span style="color:${COR.eixo}">${x.data.length === 4
          ? `${x.data}${Number(x.data) >= anoCorrente ? " (projeção do FMI)" : ""}` : `dado de ${mesAno(x.data)}`}${x.zona ? " · Zona do Euro (BCE)" : ""}</span>` : ""}`; } },
    visualMap: { type: "continuous", min, max, calculable: true, orient: "horizontal", left: "center", bottom: 0, itemWidth: 12, itemHeight: 220,
      text: [fmt(max), fmt(min)], textStyle: { color: COR.eixo, fontSize: 11 },
      inRange: { color: ind.div ? ["#F0876A", "#6B3A2E", "#2A2D28", "#4E6B2A", "#A6D468"] : ["#26331A", "#3F5A22", "#5E9021", "#8CC63F", "#C3E29B"] } },
    series: [{ type: "map", map: "mundo", roam: true, scaleLimit: { min: 1, max: 10 }, top: 10, bottom: 50, nameProperty: "name",
      itemStyle: { areaColor: "#24271F", borderColor: "#111310", borderWidth: 0.6 },
      emphasis: { label: { show: false }, itemStyle: { areaColor: "#EDEFE9" } }, select: { disabled: true },
      data: Object.entries(valores).map(([c, x]) => ({ name: c, value: x.v })) }],
  });
  return g;
}

// Bolhas: um ponto por país (x, y), tamanho pelo PIB em dólares; extremos muito longe dos demais ficam de fora (e vão para a nota)
function graficoBolhas(el, { pontos, x, y, diagonal }) {
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g);
  // fora: mais de 5 intervalos interquartis além do 1º ou do 3º quartil (o Brasil fica sempre)
  const limites = (vs) => { const q1 = percentil(vs, 0.25), q3 = percentil(vs, 0.75), d = Math.max(q3 - q1, 2); return [q1 - 5 * d, q3 + 5 * d]; };
  const [x0, x1] = limites(pontos.map((p) => p.x)), [y0, y1] = limites(pontos.map((p) => p.y));
  const dentro = pontos.filter((p) => p.c === "BRA" || (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1));
  const fora = pontos.filter((p) => !dentro.includes(p));
  const maxS = Math.max(...dentro.map((p) => p.s || 0), 1);
  const cor = (c) => (c === "BRA" ? COR.ambar : c === "USA" ? COR.azul : c === "CHN" ? COR.vermelho : ZONA_EURO.includes(c) ? "#6E6E6E" : "#BDBDBD");
  const fx = UNIDADES_MAPA[x.un], fy = UNIDADES_MAPA[y.un];
  const eixo = (e, nome) => ({ type: "value", name: nome, nameLocation: "middle", nameGap: e === "x" ? 30 : 46, scale: true,
    nameTextStyle: { color: COR.eixo }, axisLabel: { color: COR.eixo, formatter: (v) => compacto(v) },
    axisLine: { lineStyle: { color: COR.borda } }, splitLine: { lineStyle: { color: COR.grade } } });
  const xs = dentro.map((p) => p.x), ys = dentro.map((p) => p.y);
  const lo = Math.max(Math.min(...xs), Math.min(...ys)), hi = Math.min(Math.max(...xs), Math.max(...ys));
  g.setOption({
    backgroundColor: "transparent", textStyle: { fontFamily: "Montserrat" },
    grid: { left: 64, right: 24, top: 16, bottom: 48 },
    tooltip: { trigger: "item", backgroundColor: "#1E211B", borderColor: COR.borda, textStyle: { color: "#EDEFE9", fontSize: 12 },
      formatter: (p) => { const d = p.data.ponto; if (!d) return "";
        return `<b>${esc(d.nome)}</b><br>${esc(x.nome)}: <b>${fx(d.x)}</b><br>${esc(y.nome)}: <b>${fy(d.y)}</b>${d.s ? `<br>PIB: ${UNIDADES_MAPA["US$ bi"](d.s)}` : ""}${d.nota ? `<br><span style="color:${COR.eixo}">${esc(d.nota)}</span>` : ""}`; } },
    xAxis: eixo("x", x.nome), yAxis: eixo("y", y.nome),
    series: [{ type: "scatter", labelLayout: { hideOverlap: true },
      data: dentro.map((p) => ({ value: [p.x, p.y], ponto: p, symbolSize: 8 + 46 * Math.sqrt((p.s || 0) / maxS),
        itemStyle: { color: cor(p.c), opacity: 0.8, borderColor: "#111310", borderWidth: 1 },
        label: { show: true, position: "top", formatter: p.nome, fontSize: 10, color: COR.texto } })),
      markLine: diagonal && hi > lo ? { silent: true, symbol: "none", lineStyle: { type: "dashed", color: COR.vermelho, width: 1 },
        label: { formatter: diagonal, color: COR.vermelho, fontSize: 10, position: "end" }, data: [[{ coord: [lo, lo] }, { coord: [hi, hi] }]] } : undefined }],
  });
  return fora;
}

// Painel com o mapa do tema: botões do indicador e, para os dados anuais do FMI, o ano
function painelMapa(ctx, tema) {
  const inds = INDICADORES_MAPA[tema];
  const anoCorrente = Number(((ctx.mundo || {}).global || {}).ano_corrente) || new Date().getFullYear();
  const anos = (((((ctx.mundo || {}).global || {}).mapa || {}).NGDP_RPCH || {}).anos || []).map(Number);
  const opc = MAPA_OPC[tema] || (MAPA_OPC[tema] = { ind: 0, ano: anoCorrente });
  const notas = { fmi: "FMI, World Economic Outlook (anual; a partir do ano corrente, projeções do FMI)",
    bis: "BIS (Banco de Compensações Internacionais) — último dado de cada país", juro_real: "BIS — juro básico menos a inflação em 12 meses, últimos dados" };
  const controles = () => { const ind = inds[opc.ind];
    return `<div class="controles-mapa"><div class="seletor" data-mapa-ind>${inds.map((x, i) => `<button data-i="${i}" class="${i === opc.ind ? "ativo" : ""}">${esc(x.nome)}</button>`).join("")}</div>
      ${ind.f === "fmi" && anos.length ? `<label>Ano <select data-mapa-ano>${anos.map((a) => `<option value="${a}" ${a === opc.ano ? "selected" : ""}>${a}${a >= anoCorrente ? " (proj.)" : ""}</option>`).join("")}</select></label>` : ""}</div>`; };
  return {
    t: "Mapa dos países", largo: true, info: "paises_mapa", controles: controles(),
    nota: `Fonte: ${notas[inds[opc.ind].f]} · arraste e use a roda do mouse para aproximar; passe o mouse sobre um país para ver o valor`,
    custom: async (el, painel) => {
      const iso = await carregarMapaMundo();
      const desenhar = () => {
        const ind = inds[opc.ind], valores = valoresPorPais(ctx, ind, opc.ano, iso);
        const velho = echarts.getInstanceByDom(el); if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
        if (!Object.keys(valores).length) { el.innerHTML = `<p class="sub">Sem dados deste indicador (a próxima atualização do site traz os dados por país).</p>`; return; }
        el.innerHTML = "";
        graficoMapa(el, { valores, ind, anoCorrente });
        painel.querySelector(".nota").textContent = `Fonte: ${notas[ind.f]} · arraste e use a roda do mouse para aproximar; passe o mouse sobre um país para ver o valor`;
      };
      // os controles são redesenhados a cada troca de indicador (o seletor de ano só existe para os dados do FMI)
      const ligar = () => {
        const sel = painel.querySelector("[data-mapa-ano]");
        if (sel) sel.addEventListener("change", () => { opc.ano = Number(sel.value); desenhar(); });
        painel.querySelector(".controles-mapa").addEventListener("click", (ev) => {
          const b = ev.target.closest("[data-mapa-ind] button"); if (!b) return;
          opc.ind = Number(b.dataset.i);
          painel.querySelector(".controles-mapa").outerHTML = controles();
          ligar();
          desenhar();
        });
      };
      ligar();
      desenhar();
    },
  };
}

// Ponte (cascata) do crescimento do PIB entre dois trimestres. Modo "4t": parte do PIB em 4 trimestres no trimestre inicial,
// soma a mudança da contribuição de cada componente e chega no PIB do trimestre final. Modo "entre" (pede `niveis`, os
// níveis dessazonalizados): parte do zero, soma a contribuição de cada componente para o crescimento do PIB entre os dois
// trimestres (mudança do componente ÷ PIB do trimestre inicial) e chega nesse crescimento. Com `niveis.pesos` (componentes em
// índice, como no IBC-Br), a contribuição é o crescimento do componente × o peso dele. Nas duas, o que as contribuições
// não explicam vira a barra de resíduo.
const PONTE_PIB = {};  // trimestres escolhidos em cada ponte (ficam ao trocar de tema)
const trimestre = (iso) => `${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}T${iso.slice(2, 4)}`;
function painelPontePib({ id, t, pib, comps, residuo, nota, total = "PIB", rotulo = trimestre, janela = 8, medida = "Crescimento em 4 trimestres",
  niveis = null, modo = "4t", subt, periodo = "trimestre" }) {
  const temNivel = (d) => !niveis || [niveis.pib, ...niveis.comps.map(([, p]) => p)].every((p) => p.some(([x]) => x === d));
  const datas = pib.map(([d]) => d).filter((d) => comps.every(([, p]) => p.some(([x]) => x === d)) && temNivel(d));
  if (datas.length < 2) return { t, pendente: "Sem períodos suficientes com todos os componentes." };
  const valor = (p, d) => (p.find(([x]) => x === d) || [])[1];
  const opc = PONTE_PIB[id] || (PONTE_PIB[id] = {});
  opc.medida = modo === "entre" && niveis ? "entre" : "4t";
  if (!opc.fim || !datas.includes(opc.fim)) opc.fim = datas[datas.length - 1];
  // padrão: na medida "entre", o trimestre anterior ao final; na "4t", entre os `janela` períodos anteriores, o de
  // crescimento mais distante do atual (a maior mudança de ritmo)
  if (opc.medida === "entre" && (!opc.ini || !datas.includes(opc.ini) || opc.ini >= opc.fim)) opc.ini = datas[datas.indexOf(opc.fim) - 1];
  if (!opc.ini || !datas.includes(opc.ini) || opc.ini >= opc.fim) {
    const ant = datas.filter((d) => d < opc.fim).slice(-janela);
    opc.ini = ant.reduce((m, d) => (Math.abs(valor(pib, d) - valor(pib, opc.fim)) > Math.abs(valor(pib, m) - valor(pib, opc.fim)) ? d : m), ant[0]);
  }
  const sel = (c) => `<select data-ponte="${c}">${datas.map((d) => `<option value="${d}" ${d === opc[c] ? "selected" : ""}>${rotulo(d)}</option>`).join("")}</select>`;
  const controles = `<div class="controles-mapa"><label>de ${sel("ini")}</label> <label>até ${sel("fim")}</label></div>`;
  return {
    t, subt, largo: true, controles, nota,
    custom: (el, painel) => {
      const desenhar = () => {
        const velho = echarts.getInstanceByDom(el); if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
        const { ini, fim } = opc;
        if (ini >= fim) { el.innerHTML = `<p class="sub">Escolha um ${periodo} inicial anterior ao final.</p>`; return; }
        el.innerHTML = "";
        const entre = opc.medida === "entre";
        let p0, p1, passos;
        if (entre) {  // contribuição de cada componente para o crescimento do PIB de `ini` até `fim`
          const base = valor(niveis.pib, ini);
          p0 = 0; p1 = (valor(niveis.pib, fim) / base - 1) * 100;
          passos = niveis.comps.map(([n, p, s = 1]) => [n, (niveis.pesos ? valor(p, fim) / valor(p, ini) - 1 : (valor(p, fim) - valor(p, ini)) / base) * 100 * s]);
        } else {
          p0 = valor(pib, ini); p1 = valor(pib, fim);
          passos = comps.map(([n, p]) => [n, valor(p, fim) - valor(p, ini)]);
        }
        passos.push([residuo, (p1 - p0) - passos.reduce((s, [, v]) => s + v, 0)]);
        // cada barra: [base, topo]; as pontas (PIB) saem do zero
        const barras = entre ? [] : [[`${total} ${rotulo(ini)}`, 0, p0, p0, "total"]];
        let acum = p0;
        passos.forEach(([n, v]) => { barras.push([n, acum, acum + v, v, v >= 0 ? "sobe" : "desce"]); acum += v; });
        barras.push([entre ? `${total} ${rotulo(ini)} → ${rotulo(fim)}` : `${total} ${rotulo(fim)}`, 0, p1, p1, "total"]);
        const cor = { total: COR.azul, sobe: COR.verde, desce: COR.vermelho };
        const lim = barras.flatMap(([, a, b]) => [a, b]), lo = Math.min(0, ...lim), hi = Math.max(0, ...lim), folga = (hi - lo) * 0.12 || 1;
        const rot = (v, k) => `${k === "total" ? "" : v > 0 ? "+" : v < 0 ? "−" : ""}${num(k === "total" ? v : Math.abs(v), 2)}${k === "total" ? "%" : ""}`;
        const g = echarts.init(el, null, { renderer: "canvas" });
        graficos.push(g);
        g.setOption({
          backgroundColor: "transparent", textStyle: { fontFamily: "Montserrat" },
          grid: { left: 56, right: 24, top: 28, bottom: 56 },
          tooltip: { trigger: "item", backgroundColor: "#1E211B", borderColor: COR.borda, textStyle: { color: "#EDEFE9", fontSize: 12 },
            formatter: (p) => { const [n, a, b, v, k] = barras[p.dataIndex];
              return k === "total" ? `<b>${esc(n)}</b><br>${entre ? "Crescimento entre os dois ${periodo}s (com ajuste sazonal)" : medida}: <b>${num(v, 2)}%</b>`
                : `<b>${esc(n)}</b><br>${entre ? "Contribuição" : "Mudança na contribuição"}: <b>${rot(v, k)} p.p.</b><br>De ${num(a, 2)}% para ${num(b, 2)}%`; } },
          xAxis: { type: "category", data: barras.map(([n]) => n), axisLine: { lineStyle: { color: COR.borda } },
            axisLabel: { color: COR.eixo, interval: 0, fontSize: 11, width: 90, overflow: "break" } },
          yAxis: { type: "value", min: Math.floor((lo - (lo < 0 ? folga : 0)) * 2) / 2, max: Math.ceil((hi + folga) * 2) / 2,
            axisLabel: { color: COR.eixo, formatter: (v) => `${num(v, 1)}%` }, splitLine: { lineStyle: { color: COR.grade } } },
          series: [{
            name: "Contribuição (p.p.)", type: "custom", data: barras.map(([, , , v]) => v),
            renderItem: (params, api) => {
              const [, a, b, v, k] = barras[params.dataIndex];
              const x = api.coord([params.dataIndex, a]), y = api.coord([params.dataIndex, b]);
              const larg = Math.min(api.size([1, 0])[0] * 0.6, 64);
              const topo = Math.min(x[1], y[1]), alt = Math.max(Math.abs(x[1] - y[1]), 1);
              const filhos = [{ type: "rect", shape: { x: x[0] - larg / 2, y: topo, width: larg, height: alt }, style: { fill: cor[k] } },
                { type: "text", style: { text: rot(v, k), x: x[0], y: (k === "total" || v >= 0 ? topo : topo + alt) + (k === "total" || v >= 0 ? -4 : 4),
                  textAlign: "center", textVerticalAlign: k === "total" || v >= 0 ? "bottom" : "top", fill: COR.texto, font: "600 11px Montserrat" } }];
              // ligação tracejada até a barra seguinte (no nível em que esta barra termina)
              if (params.dataIndex < barras.length - 1) {
                const fimY = api.coord([params.dataIndex, b])[1], prox = api.coord([params.dataIndex + 1, b])[0];
                filhos.push({ type: "line", shape: { x1: x[0] + larg / 2, y1: fimY, x2: prox - larg / 2, y2: fimY }, style: { stroke: COR.eixo, lineDash: [3, 3], lineWidth: 1 } });
              }
              return { type: "group", children: filhos };
            },
          }],
        });
      };
      painel.querySelectorAll("[data-ponte]").forEach((s) => s.addEventListener("change", () => { opc[s.dataset.ponte] = s.value; desenhar(); }));
      desenhar();
    },
  };
}

// Painel de bolhas do tema: x e y por país, tamanho pelo PIB em dólares (FMI), as 40 maiores economias com dado
const BOLHAS = {
  crescimento: { t: "Crescimento x desemprego", x: { k: "NGDP_RPCH", f: "fmi", nome: "Crescimento do PIB real (%)", un: "%" },
    y: { k: "LUR", f: "fmi", nome: "Desemprego (%)", un: "%" }, fonte: "FMI, World Economic Outlook" },
  inflacao: { t: "Inflação x juro básico", x: { k: "inflacao", f: "bis", nome: "Inflação em 12 meses (%)", un: "%" },
    y: { k: "juro", f: "bis", nome: "Juro básico (% a.a.)", un: "%" }, diagonal: "juro real zero", fonte: "BIS · acima da linha tracejada, juro básico acima da inflação (juro real positivo)" },
  juros: { t: "Juro básico x juro de 10 anos", x: { k: "juro", f: "bis", nome: "Juro básico (% a.a.)", un: "%" },
    y: { k: "longo", f: "ocde", nome: "Juro de 10 anos (% a.a.)", un: "%" }, diagonal: "curva plana", fonte: "BIS (juro básico) e OCDE (título do governo de 10 anos, média do mês) · acima da linha tracejada, curva positivamente inclinada" },
  credito: { t: "Crédito ao setor privado x hiato do crédito", x: { k: "credito", f: "bis", nome: "Crédito ao setor privado (% do PIB)", un: "% do PIB" },
    y: { k: "hiato", f: "bis", nome: "Hiato do crédito (p.p. do PIB)", un: "p.p." }, fonte: "BIS · hiato = distância do crédito/PIB para a tendência de longo prazo (acima de 10 p.p., sinal de alerta do Comitê de Basileia)" },
  fiscal: { t: "Resultado nominal x dívida bruta do governo", x: { k: "GGXCNL_NGDP", f: "fmi", nome: "Resultado nominal (% do PIB)", un: "% do PIB" },
    y: { k: "GGXWDG_NGDP", f: "fmi", nome: "Dívida bruta (% do PIB)", un: "% do PIB" }, fonte: "FMI, World Economic Outlook" },
};
function painelBolhas(ctx, tema) {
  const B = BOLHAS[tema];
  const anoCorrente = Number(((ctx.mundo || {}).global || {}).ano_corrente) || new Date().getFullYear();
  const anos = (((((ctx.mundo || {}).global || {}).mapa || {}).NGDP_RPCH || {}).anos || []).map(Number);
  const anual = B.x.f === "fmi";
  if (BOLHA_ANO[tema] == null) BOLHA_ANO[tema] = anoCorrente;
  const controles = anual && anos.length ? `<div class="controles-mapa"><label>Ano <select data-bolha-ano>${anos.map((a) =>
    `<option value="${a}" ${a === BOLHA_ANO[tema] ? "selected" : ""}>${a}${a >= anoCorrente ? " (proj.)" : ""}</option>`).join("")}</select></label></div>` : "";
  const notaBase = `Fonte: ${B.fonte} · tamanho da bolha: PIB em dólares (FMI) · as 40 maiores economias com os dois dados`;
  return {
    t: B.t, largo: true, info: "paises_mapa", controles, nota: notaBase,
    custom: async (el, painel) => {
      const iso = await carregarMapaMundo();
      const desenhar = () => {
        const ano = anual ? BOLHA_ANO[tema] : anoCorrente;
        const lp = ((ctx.off && ctx.off.juros_mundo) || {}).longo_prazo || {};
        const serie = (e) => (e.f === "ocde" ? Object.fromEntries(Object.entries(lp).map(([c, s]) => [c, ultimo(s)]).filter(([, u]) => u.data >= desde(1)).map(([c, u]) => [c, { v: u.valor, data: u.data }]))
          : valoresPorPais(ctx, e, ano, iso));
        const xs = serie(B.x), ys = serie(B.y), pib = valoresPorPais(ctx, { k: "NGDPD", f: "fmi" }, Math.min(ano, anoCorrente), iso);
        const pontos = Object.keys(xs).filter((c) => ys[c] && pib[c]).map((c) => ({ c, nome: nomePais(iso.iso2[c], c), x: xs[c].v, y: ys[c].v, s: pib[c].v,
          nota: xs[c].data.length > 4 ? `dados de ${mesAno(xs[c].data)}${ys[c].data !== xs[c].data ? ` e ${mesAno(ys[c].data)}` : ""}` : "" }))
          .sort((a, b) => b.s - a.s).slice(0, 40);
        const velho = echarts.getInstanceByDom(el); if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
        if (pontos.length < 3) { el.innerHTML = `<p class="sub">Sem dados suficientes (a próxima atualização do site traz os dados por país).</p>`; return; }
        el.innerHTML = "";
        const fora = graficoBolhas(el, { pontos, x: B.x, y: B.y, diagonal: B.diagonal });
        painel.querySelector(".nota").textContent = notaBase + (anual ? ` · ${ano}${ano >= anoCorrente ? " (projeção do FMI)" : ""}` : "")
          + (fora.length ? ` · fora do gráfico por ficarem muito longe dos demais: ${fora.map((p) => `${p.nome} (${UNIDADES_MAPA[B.x.un](p.x)}; ${UNIDADES_MAPA[B.y.un](p.y)})`).join(", ")}` : "");
      };
      const sel = painel.querySelector("[data-bolha-ano]");
      if (sel) sel.addEventListener("change", () => { BOLHA_ANO[tema] = Number(sel.value); desenhar(); });
      desenhar();
    },
  };
}

// Gráficos da seção Países no período [corte, ate]: mapa, bolhas e as séries de Brasil, EUA, Zona do Euro e China
function listaPaises(ctx, tema, corte, ate) {
  const { macro, off, mundo } = ctx;
  const S = (macro && macro.series) || {}, F = (off && off.fed) || {}, B = (off && off.bls) || {}, E = (off && off.bce) || {}, Z = (off && off.eurostat) || {};
  const R = (off && off.fred) || {}, JM = (off && off.juros_mundo) || {}, BC = JM.bancos_centrais || {}, LP = JM.longo_prazo || {};
  const CH = (mundo && mundo.china) || {}, BIS = (mundo && mundo.paises_bis) || {}, G = (mundo && mundo.global) || {};
  const linha = (pais, nome, valores, extra = {}) => ({ nome, valores, tipo: "line", cor: PAISES[pais][1], ...extra });
  const tem = (...xs) => xs.filter((x) => x && x.valores.length);
  const ser = (s) => (s && s.datas ? Pares(s) : []);
  const bis = (k, a2) => { const s = BIS[k]; return s && s.paises[a2] ? semNulos(s.datas.map((d, i) => [d, s.paises[a2][i]])) : []; };
  const fmi = (ind, a3) => { const v = (((G.indicadores || {})[ind] || {}).valores || {})[a3] || {}; return Object.keys(v).sort().map((a) => [`${a}-01-01`, v[a]]); };
  const quatro = (f) => tem(linha("br", "Brasil", f("BR", "BRA")), linha("eua", "EUA", f("US", "USA")), linha("euro", "Zona do Euro", f("XM", "EURO")),
    linha("china", "China", f("CN", "CHN"), { tracejado: true }));
  const anoProj = G.ano_corrente || new Date().getFullYear();
  const L = {
    crescimento: [
      { t: "PIB real — variação em 12 meses (%)", nota: "Fonte: IBGE (Brasil), BEA via FRED (EUA), Eurostat (Zona do Euro) e OCDE (China)",
        series: tem(linha("br", "Brasil", ser(S.pib_12m)), linha("eua", "EUA", ser(R.pib_12m)), linha("euro", "Zona do Euro", ser(Z.pib_12m)),
          linha("china", "China", ser(CH.pib_12m), { tracejado: true })) },
      { t: "Desemprego (%)", nota: "Fonte: IBGE, PNAD Contínua (Brasil), BLS (EUA), Eurostat (Zona do Euro) e NBS (China, urbano; série descontinuada)",
        series: tem(linha("br", "Brasil (PNAD Contínua)", ser(S.desemprego)), linha("eua", "EUA", ser(B.desemprego)), linha("euro", "Zona do Euro", ser(Z.desemprego)),
          linha("china", "China (urbano; descontinuada)", ser(CH.desemprego), { tracejado: true })) },
    ],
    inflacao: [
      { t: "Inflação em 12 meses e metas (%)", largo: true, info: "inflacao_mundo",
        nota: "Fonte: IBGE (IPCA), BLS (CPI), Eurostat (HICP) e OCDE (China) · metas: CMN no Brasil (ano-calendário) e 2% do Fed (no PCE) e do BCE",
        series: [...tem(linha("br", "IPCA (Brasil)", ser(S.ipca_12m)), linha("eua", "CPI (EUA)", ser(B.cpi_12m)), linha("euro", "HICP (Zona do Euro)", ser(Z.hicp_12m)),
          linha("china", "CPI (China, OCDE)", ser(CH.cpi_12m), { tracejado: true })), ...metasInflacao(["br", "2%"], "esq", { br: COR.verde, "2%": COR.azul })] },
      { t: "Núcleos de inflação em 12 meses e metas (%)", nota: "Fonte: Banco Central (média dos núcleos do IPCA), BEA via FRED (núcleo do PCE), BLS (núcleo do CPI) e Eurostat (núcleo do HICP)",
        series: [...tem(linha("br", "Brasil (média dos núcleos)", ser(S.nucleos_media_12m)), linha("eua", "EUA (núcleo do PCE)", ser(R.pce_nucleo_12m)),
          linha("eua", "EUA (núcleo do CPI)", ser(B.cpi_nucleo_12m), { tracejado: true }), linha("euro", "Zona do Euro (núcleo do HICP)", ser(Z.hicp_nucleo_12m))),
          ...metasInflacao(["br", "2%"], "esq", { br: COR.verde, "2%": COR.azul })] },
    ],
    juros: [
      { t: "Juros básicos: Brasil, EUA, Zona do Euro e China (%)", info: "juros_bancos_centrais", nota: "Fonte: BIS — taxas de política monetária",
        series: tem(linha("br", "Selic (Brasil)", ateHoje(BC.BR)), linha("eua", "Fed Funds (EUA)", ateHoje(BC.US)), linha("euro", "BCE (Zona do Euro)", ateHoje(BC.XM)),
          linha("china", "PBoC (China)", ateHoje(BC.CN), { tracejado: true })) },
      { t: "Juro real ex-post: juro básico ÷ inflação em 12 meses (%)", nota: "Fonte: Banco Central e IBGE (Brasil: Selic meta e IPCA), Fed e BLS (EUA: teto da banda e CPI), BCE e Eurostat (Zona do Euro: depósito e HICP)",
        series: tem(linha("br", "Brasil", S.selic_meta && S.ipca_12m ? juroReal(S.selic_meta, S.ipca_12m) : []),
          linha("eua", "EUA", F.meta_max && B.cpi_12m ? juroReal(F.meta_max, B.cpi_12m) : []), linha("euro", "Zona do Euro", E.deposito && Z.hicp_12m ? juroReal(E.deposito, Z.hicp_12m) : [])) },
      { t: "Juro de 10 anos (%)", nota: "Fonte: OCDE — título do governo de 10 anos, média do mês (Zona do Euro: Alemanha)",
        series: tem(linha("br", "Brasil", ser(LP.BRA)), linha("eua", "EUA", ser(LP.USA)), linha("euro", "Alemanha", ser(LP.DEU)), linha("china", "China", ser(LP.CHN), { tracejado: true })) },
      ...(Object.keys(BC).length ? [{ t: "Juros básicos dos bancos centrais", html: tabelaBancosCentrais(BC) }] : []),
    ],
    credito: [
      { t: "Crédito ao setor privado não financeiro (% do PIB)", eixo: "numero", nota: "Fonte: BIS — total credit statistics (trimestral)", series: quatro((a2) => bis("credito", a2)) },
      { t: "Hiato do crédito (p.p. do PIB)", eixo: "numero", nota: "Fonte: BIS — distância do crédito/PIB para a tendência de longo prazo (trimestral)", series: quatro((a2) => bis("hiato", a2)) },
      { t: "Crédito às famílias (% do PIB)", eixo: "numero", nota: "Fonte: BIS (trimestral)", series: quatro((a2) => bis("familias", a2)) },
      { t: "Crédito às empresas não financeiras (% do PIB)", eixo: "numero", nota: "Fonte: BIS (trimestral)", series: quatro((a2) => bis("empresas", a2)) },
    ],
    fiscal: [
      { t: "Dívida bruta do governo (% do PIB)", eixo: "numero", nota: `Fonte: FMI, World Economic Outlook (anual; a partir de ${anoProj}, projeções do FMI)`,
        series: quatro((_, a3) => fmi("GGXWDG_NGDP", a3)) },
      { t: "Resultado nominal do governo (% do PIB)", eixo: "numero", nota: `Fonte: FMI, World Economic Outlook (anual; a partir de ${anoProj}, projeções do FMI)`,
        series: quatro((_, a3) => fmi("GGXCNL_NGDP", a3)) },
    ],
  };
  if (!L[tema]) return [];
  return [painelMapa(ctx, tema), painelBolhas(ctx, tema), ...L[tema]];
}

/* ============ Comitê de Alocação (réplica do Power BI do comitê de alocação WM), dentro da página Gráficos ============ */
// Panorama Global (EUA) e Panorama Local (Brasil), com os mesmos temas e gráficos do Power BI "Comite_.pbix". Dados: dados/comite.json
// (FRED, Banco Central, IBGE, Focus e Ipeadata, as mesmas fontes da base interna); o que no Power BI vem da planilha
// da Bloomberg entra por fontes abertas equivalentes ou fica marcado como "sem fonte aberta".
// período do topo dos Gráficos (datas ISO; fim "" = até hoje), escolhido na régua de datas como no Power BI
let JANELA_COMITE = (() => { try { const j = JSON.parse(localStorage.getItem("painel:periodo")); if (j && j.ini) return j; } catch { /* sem armazenamento */ }
  return { ini: desde(10), fim: "" }; })();
const REGUA_INICIO = "2000-01";
// régua de período: dois cursores sobre os meses de REGUA_INICIO até hoje, com as datas de/até ao lado
function reguaPeriodo(id, j) {
  const meses = []; const hoje = new Date().toISOString().slice(0, 7);
  for (let a = Number(REGUA_INICIO.slice(0, 4)), m = 1; `${a}-${String(m).padStart(2, "0")}` <= hoje; m === 12 ? (a++, m = 1) : m++) meses.push(`${a}-${String(m).padStart(2, "0")}`);
  const pos = (am, padrao) => { const i = meses.indexOf(am); return i < 0 ? padrao : i; };
  const i0 = pos(j.ini.slice(0, 7), 0), i1 = pos((j.fim || hoje).slice(0, 7), meses.length - 1);
  return `<div class="regua" id="${id}" title="Período de todos os gráficos (cada gráfico também tem o seu)">
    <input type="month" data-c="ini" min="${meses[0]}" max="${hoje}" value="${meses[i0]}">
    <div class="regua-trilho"><div class="regua-faixa"></div>
      <input type="range" data-c="r0" min="0" max="${meses.length - 1}" value="${i0}"><input type="range" data-c="r1" min="0" max="${meses.length - 1}" value="${i1}"></div>
    <input type="month" data-c="fim" min="${meses[0]}" max="${hoje}" value="${meses[i1]}"></div>`;
}
// liga a régua: arrastar só mexe nos rótulos; ao soltar (ou trocar a data) chama aoMudar({ ini, fim })
function ligarRegua(el, aoMudar) {
  const [ini, fim] = [el.querySelector('[data-c="ini"]'), el.querySelector('[data-c="fim"]')];
  const [r0, r1] = [el.querySelector('[data-c="r0"]'), el.querySelector('[data-c="r1"]')];
  const meses = (() => { const l = []; for (let a = Number(REGUA_INICIO.slice(0, 4)), m = 1; l.length <= Number(r0.max); m === 12 ? (a++, m = 1) : m++) l.push(`${a}-${String(m).padStart(2, "0")}`); return l; })();
  const faixa = el.querySelector(".regua-faixa");
  const pintar = () => {
    const a = Math.min(r0.value, r1.value), b = Math.max(r0.value, r1.value), n = Number(r0.max) || 1;
    faixa.style.left = `${(a / n) * 100}%`; faixa.style.width = `${((b - a) / n) * 100}%`;
    ini.value = meses[a]; fim.value = meses[b];
  };
  const avisar = () => {
    const a = Math.min(r0.value, r1.value), b = Math.max(r0.value, r1.value);
    aoMudar({ ini: `${meses[a]}-01`, fim: b === meses.length - 1 ? "" : fimDoMes(meses[b]) });
  };
  [r0, r1].forEach((r) => { r.addEventListener("input", pintar); r.addEventListener("change", avisar); });
  [[ini, r0], [fim, r1]].forEach(([d, r]) => d.addEventListener("change", () => {
    const i = meses.indexOf(d.value); if (i < 0) return; r.value = i; pintar(); avisar();
  }));
  pintar();
}
// período escolhido em cada gráfico do comitê ({ ini, fim } em AAAA-MM-DD; fim vazio = até hoje); o seletor do topo limpa todos
const JANELAS_GRAF = {};

// contas sobre pares [data, valor], as mesmas das medidas do Power BI
const mesesAntes = (iso, n) => { const d = new Date(`${iso.slice(0, 10)}T12:00:00`); d.setDate(1); d.setMonth(d.getMonth() - n); return d.toISOString().slice(0, 10); };
const semNulos = (p) => p.filter(([, v]) => v != null && isFinite(v));
// variação contra n meses antes (12 = ano contra ano; 1 = mês contra mês; 3 = trimestre contra trimestre), em %
const varMeses = (p, n) => { const m = new Map(p); return semNulos(p.map(([d, v]) => { const a = m.get(mesesAntes(d, n)); return [d, a ? (v / a - 1) * 100 : null]; })); };
const combinar = (f, ...ps) => { const ms = ps.map((p) => new Map(p)); return semNulos(ps[0].filter(([d]) => ms.every((m) => m.has(d))).map(([d]) => [d, f(...ms.map((m) => m.get(d)))])); };
const escalar = (p, k) => p.map(([d, v]) => [d, v * k]);
const mMovel = (p, n) => semNulos(p.map(([d], i) => [d, i < n - 1 ? null : p.slice(i - n + 1, i + 1).reduce((s, x) => s + x[1], 0) / n]));
const somaMovel = (p, n) => semNulos(p.map(([d], i) => [d, i < n - 1 ? null : p.slice(i - n + 1, i + 1).reduce((s, x) => s + x[1], 0)]));
const adiantar = (p, meses) => p.map(([d, v]) => [mesesAntes(d, -meses), v]);
// série trimestral (datada no 1º mês do trimestre) repetida nos 3 meses do trimestre, para cruzar com séries mensais
const trimestralMensal = (p) => p.flatMap(([d, v]) => [0, 1, 2].map((m) => [mesesAntes(d, -m), v]));
const acum12 = (p) => semNulos(p.map(([d], i) => [d, i < 11 ? null : (p.slice(i - 11, i + 1).reduce((s, x) => s * (1 + x[1] / 100), 1) - 1) * 100]));
const mensalDeDiaria = (p) => { const m = new Map(); p.forEach(([d, v]) => m.set(`${d.slice(0, 7)}-01`, v)); return [...m.entries()]; };
const valorEm = (p, iso) => { let v = null; for (const [d, x] of p) { if (d > iso) break; v = x; } return v; };
const mediana = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

/* ============ Gráficos: Países, EUA (Panorama Global) e Brasil (Panorama Local) numa página só, por tema ============ */
// Junta a antiga página de Gráficos do Consolidado e o Comitê de Alocação. Endereço: #/cons/graficos/<tema>[-<recorte>]
const TEMAS_GRAF = [["crescimento", "Crescimento"], ["inflacao", "Inflação"], ["juros", "Juros"], ["credito", "Crédito"], ["fiscal", "Fiscal"], ["rv", "Renda variável"]];
const RECORTES_GRAF = [["", "Tudo"], ["paises", "Países"], ["global", "EUA · Panorama Global"], ["local", "Brasil · Panorama Local"]];
// endereço antigo do Comitê (#/cons/comite/<panorama>-<tema>) -> Gráficos
const doComite = (p) => { const [pan, tema] = String(p || "").split("-"); return `#/cons/graficos/${tema || "crescimento"}${pan === "local" ? "-local" : pan === "global" ? "-global" : ""}`; };

async function paginaGraficos(parametro = "") {
  let [tema, recorte = ""] = String(parametro || "").split("-");
  if (!TEMAS_GRAF.some(([k]) => k === tema)) tema = "crescimento";
  if (!RECORTES_GRAF.some(([k]) => k === recorte)) recorte = "";
  const [cm, off, di, macro, mundo] = await Promise.all([dados("dados/comite.json").catch(() => null), dados("dados/offshore.json").catch(() => null),
    dados("dados/curva_di.json").catch(() => null), dados("dados/macro.json").catch(() => null), dados("dados/mundo.json").catch(() => null)]);
  const ctx = { cm, off, di, macro, mundo };
  const S = (macro && macro.series) || {}, F = (off && off.fed) || {}, B = (off && off.bls) || {}, E = (off && off.bce) || {}, Z = (off && off.eurostat) || {};
  const u = (s) => ultimo(s);
  const mes = (s) => (u(s).data ? mesAno(u(s).data) : "");
  const secoes = [
    ["paises", "Países · Brasil e o mundo", tema !== "rv" ? (ini, fim) => listaPaises(ctx, tema, ini, fim) : null],
    ["global", "EUA · Panorama Global", cm ? (ini, fim) => listaComite(cm.series, cm, off, di, "global", tema, ini, fim) : null],
    ["local", "Brasil · Panorama Local", cm && tema !== "rv" ? (ini, fim) => listaComite(cm.series, cm, off, di, "local", tema, ini, fim) : null],
  ].filter(([k, , gerar]) => gerar && (!recorte || recorte === k));
  app.innerHTML = `
    <div class="cabecalho"><div><h1>${recorte === "paises" ? `Mundo · ${{ crescimento: "Crescimento", fiscal: "Política fiscal" }[tema] || TEMAS_GRAF.find(([k]) => k === tema)[1]}` : "Gráficos"}</h1>
      <div class="sub">${recorte === "paises" ? "Brasil e os outros países lado a lado: mapa, bolhas e séries comparadas" : "Brasil, EUA e os outros países por tema · inclui os gráficos do Comitê de Alocação"}
        ${cm ? `· atualizado em ${dataHoraCompleta(cm.gerado_em)}` : ""}</div></div>
</div>
    <div class="grade-cartoes">
      ${cartao("Selic meta", pctPronto(u(S.selic_meta).valor), dataBR(u(S.selic_meta).data))}
      ${cartao("Fed Funds (teto)", pctPronto(u(F.meta_max).valor), dataBR(u(F.meta_max).data))}
      ${cartao("BCE (depósito)", pctPronto(u(E.deposito).valor), dataBR(u(E.deposito).data))}
      ${cartao("IPCA 12m", pctPronto(u(S.ipca_12m).valor, 1), `meta ${pctPronto((metaBr(new Date().getFullYear()) || [])[0], 1)} · ${mes(S.ipca_12m)}`)}
      ${cartao("CPI EUA 12m", pctPronto(u(B.cpi_12m).valor, 1), `meta do Fed 2% · ${mes(B.cpi_12m)}`)}
      ${cartao("HICP 12m", pctPronto(u(Z.hicp_12m).valor, 1), `meta do BCE 2% · ${mes(Z.hicp_12m)}`)}
    </div>
    ${recorte ? "" : `<div class="abas">${TEMAS_GRAF.map(([k, n]) => `<a href="#/cons/graficos/${k}" class="${k === tema ? "ativo" : ""}">${n}</a>`).join("")}</div>`}
    ${secoes.map(([k, titulo]) => `<div class="secao secao-graf">${recorte ? "" : `<h2>${titulo}</h2>`}<div class="grade" id="grade-${k}"></div></div>`).join("")
      || `<div class="aviso">Este tema não tem gráficos neste recorte.</div>`}
    <div class="nota secao">Cada gráfico tem o seu período (1A a Máx, ou de/até), médias móveis de 3 e de 12 meses (MM 3m e MM 12m) e a variação em 12 meses
      em pontos percentuais (diferença) ou em % (variação relativa). Os gráficos do Comitê usam as mesmas contas das medidas do Power BI (variação em 12 meses,
      contribuições, média ± 1 desvio-padrão no período do gráfico); onde o Power BI usa a planilha da Bloomberg, entra a fonte aberta indicada no gráfico.</div>`;
  const desenhar = () => {
    limparGraficos();
    secoes.forEach(([k, , gerar]) => desenharLista(document.getElementById(`grade-${k}`), k, `${k}-${tema}`, gerar, k === "paises" ? "paises_mapa" : "comite"));
  };
  AO_MUDAR_PERIODO = () => {  // régua do Painel: os gráficos recortam os dados pelo período (médias e faixas dependem dele)
    Object.keys(JANELAS_GRAF).forEach((k) => delete JANELAS_GRAF[k]);
    desenhar();
  };
  desenhar();
}

// lista de gráficos do tema no período [corte, ate] (médias, faixas, medianas e acumulados dependem do período)
function listaComite(S, cm, off, di, panorama, tema, corte, ate) {
  const P = (k) => Pares(S[k]);
  const dentro = (d) => (!corte || d >= corte) && (!ate || d <= ate);
  // séries exportadas do banco de dados da 4UM (fonte "X (banco 4UM)") aparecem como "Banco de dados da 4UM — X"
  const nomeF = (k) => {
    if (!S[k]) return k;
    const doBanco = S[k].fonte.match(/^(.*) \(banco 4UM\)$/);
    return doBanco ? `Banco de dados da 4UM — ${doBanco[1]} ${S[k].codigo}` : `${S[k].fonte} ${S[k].codigo}`;
  };
  const doBanco = (k) => / \(banco 4UM\)$/.test(S[k]?.fonte || "");
  const fonte = (...ks) => `Fonte: ${[...new Set(ks.map(nomeF))].join(" · ")}`
    + (cm.banco_4um_em && ks.some(doBanco) ? ` (banco exportado em ${dataHoraCompleta(cm.banco_4um_em)})` : "");
  const linha = (nome, valores, cor, extra = {}) => ({ nome, valores, tipo: "line", cor, ...extra });
  const barra = (nome, valores, cor, extra = {}) => ({ nome, valores, tipo: "bar", cor, ...extra });
  const CORES = PALETA_GRAF;
  const yoy = (k) => varMeses(P(k), 12), mom = (k) => varMeses(P(k), 1);
  // média e ± 1 desvio-padrão da série no período do gráfico (o "ALLSELECTED" do Power BI)
  const faixa = (p) => {
    const no = p.filter(([d]) => dentro(d)), v = no.map(([, x]) => x);
    if (v.length < 3) return [];
    const m = v.reduce((s, x) => s + x, 0) / v.length, dp = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length);
    const ini = no[0][0], fim = no[no.length - 1][0];
    return [linha("Média", [[ini, m], [fim, m]], COR.cinza, { tracejado: true, ref: true }),
      linha("+1 desvio", [[ini, m + dp], [fim, m + dp]], COR.verde, { tracejado: true, ref: true }),
      linha("−1 desvio", [[ini, m - dp], [fim, m - dp]], COR.vermelho, { tracejado: true, ref: true })];
  };
  const media = (p, nome = "Média") => { const v = p.filter(([d]) => dentro(d)); if (!v.length) return [];
    const m = v.reduce((s, x) => s + x[1], 0) / v.length; return [linha(nome, [[v[0][0], m], [v[v.length - 1][0], m]], COR.cinza, { tracejado: true, ref: true })]; };
  const nivel = (valor, nome, p) => { const v = p.filter(([d]) => dentro(d)); return v.length ? [linha(nome, [[v[0][0], valor], [v[v.length - 1][0], valor]], COR.cinza, { tracejado: true, ref: true })] : []; };
  // contribuição de um componente para a variação anual: variação do componente × peso dele no total
  const contrib = (comp, total, pesoNum, pesoDen, n = 1, sinal = 1) => {
    const real = somaMovel(P(comp), n), varA = varMeses(real, 12);
    const peso = combinar((a, b) => a / b, P(pesoNum), P(pesoDen));
    return combinar((v, w) => v * w * sinal, varA, peso);
  };
  const pendente = (t, motivo) => ({ t, pendente: motivo });
  const G = graficosComite({ S, P, off, di, cm, fonte, linha, barra, CORES, yoy, mom, faixa, media, nivel, contrib, pendente, corte, dentro });
  return (G[panorama] || {})[tema] || [];
}

const ANOS_GRAF = [[1, "1A"], [3, "3A"], [5, "5A"], [10, "10A"], [20, "20A"], [0, "Máx"]];
const fimDoMes = (am) => (am ? new Date(Number(am.slice(0, 4)), Number(am.slice(5, 7)), 0).toISOString().slice(0, 10) : "");
// opções de cada gráfico ({ mm3, mm12, varia: "" | "pp" | "pct" }); ficam ao trocar de tema e de período
const OPCOES_GRAF = {};
const OPCOES_BOTOES = [["mm3", "MM 3m", "Média móvel de 3 meses"], ["mm12", "MM 12m", "Média móvel de 12 meses"],
  ["pp", "Δ 12m p.p.", "Variação em 12 meses em pontos percentuais (diferença contra 12 meses antes)"],
  ["pct", "Δ 12m %", "Variação em 12 meses em % (variação relativa contra 12 meses antes)"]];

// Desenha uma lista de gráficos na grade `area`. gerar(ini, fim) devolve a lista no período (médias, faixas, medianas e acumulados
// dependem do período); `pref` separa os ids das seções e `chaveBase` guarda o período e as opções de cada gráfico.
// Tipos: { series } (eixo de datas, com período e opções), { categorias }, { curva }, { tabela }, { html }, { pendente } e { custom } (mapa, bolhas)
function desenharLista(area, pref, chaveBase, gerar, infoPadrao = "comite") {
  const padrao = { ...JANELA_COMITE };
  const listas = new Map();  // uma lista por período em uso (a maioria dos gráficos fica no período do topo)
  const listaDe = ({ ini, fim }) => {
    const k = `${ini}|${fim}`;
    if (!listas.has(k)) listas.set(k, gerar(ini, fim));
    return listas.get(k);
  };
  const lista = listaDe(padrao);
  const chave = (i) => `${chaveBase}-${lista[i].t}`;
  const janela = (i) => JANELAS_GRAF[chave(i)] || padrao;
  const opcoes = (i) => OPCOES_GRAF[chave(i)] || (OPCOES_GRAF[chave(i)] = { mm3: false, mm12: false, varia: "" });
  const ativo = (a, j) => !j.fim && (a ? desde(a) : "") === j.ini;
  const ligado = (o, k) => (k === "pp" || k === "pct" ? o.varia === k : o[k]);
  // período (atalhos em anos e meses de/até) e opções (médias móveis e variação em 12 meses) de cada gráfico
  const controles = (i) => {
    const j = janela(i), o = opcoes(i);
    return `<div class="janela-graf" data-i="${i}"><div class="seletor">${ANOS_GRAF.map(([a, r]) =>
      `<button data-a="${a}" class="${ativo(a, j) ? "ativo" : ""}">${r}</button>`).join("")}</div>
      <label>de <input type="month" data-c="ini" value="${j.ini.slice(0, 7)}"></label>
      <label>até <input type="month" data-c="fim" value="${j.fim.slice(0, 7)}"></label>
      <div class="seletor opcoes-graf">${OPCOES_BOTOES.map(([k, r, dica]) => `<button data-o="${k}" title="${dica}" class="${ligado(o, k) ? "ativo" : ""}">${r}</button>`).join("")}</div></div>`;
  };
  const info = (g) => g.info || infoPadrao;
  const subtit = (g) => (g.subt ? `<p class="sub subtitulo-graf">${esc(g.subt)}</p>` : "");  // frase curta que lembra o que o gráfico mede
  area.innerHTML = lista.map((g, i) => g.html ? g.html
    : g.pendente ? `<div class="painel ${g.largo ? "largo" : ""}" data-info="${info(g)}"><h2>${esc(g.t)}</h2><p class="sub">${esc(g.pendente)}</p></div>`
      : g.tabela ? `<div class="painel ${g.largo ? "largo" : ""}" data-info="${info(g)}"><h2>${esc(g.t)}</h2><div class="rolagem">${g.tabela}</div>${g.nota ? `<div class="nota">${g.nota}</div>` : ""}</div>`
        : g.custom ? `<div class="painel largo" data-info="${info(g)}" data-i="${i}"><h2>${esc(g.t)}</h2>${subtit(g)}${g.controles || ""}
          <div class="grafico alto" id="g${pref}-${i}"></div><div class="nota">${g.nota || ""}</div></div>`
          : `<div class="painel ${g.largo ? "largo" : ""}" data-info="${info(g)}" data-i="${i}"><h2>${esc(g.t)}</h2>${subtit(g)}${g.categorias || g.curva ? "" : controles(i)}
            <div id="g${pref}-caixa-${i}"></div><div class="periodo-graf" id="g${pref}-periodo-${i}"></div>${g.nota ? `<div class="nota">${g.nota}</div>` : ""}</div>`).join("");
  const montar = (i) => {
    const j = janela(i), o = opcoes(i), g = listaDe(j)[i] || lista[i];
    if (g.custom) {
      const el = document.getElementById(`g${pref}-${i}`);
      Promise.resolve(g.custom(el, el.closest(".painel"))).catch((e) => { console.error(g.t, e); el.innerHTML = `<p class="sub">Não foi possível montar este gráfico.</p>`; });
      return;
    }
    const caixa = document.getElementById(`g${pref}-caixa-${i}`), rotulo = document.getElementById(`g${pref}-periodo-${i}`);
    const velho = caixa.querySelector(".grafico") && echarts.getInstanceByDom(caixa.querySelector(".grafico"));
    if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
    caixa.innerHTML = `<div class="grafico${g.largo ? " alto" : ""}" id="g${pref}-${i}"></div>`;
    rotulo.textContent = "";
    const el = document.getElementById(`g${pref}-${i}`);
    try {
      if (g.categorias) { grafico(el, { rotulos: g.categorias, eixoEsq: g.eixo || "pctPronto", eixoDir: g.dir || null, janela: 60, series: g.series }); return; }
      if (g.curva) { grafico(el, { xNome: "anos", eixoEsq: g.eixo || "pctPronto", series: g.series }); return; }
      // transformações sobre o histórico todo (a média móvel e a variação não perdem o começo do período); depois, o corte do período.
      // Linhas de referência (média, desvios, medianas, metas) saem com a variação em 12 meses e não ganham média móvel.
      let { series, eixo, dir, mms } = transformarSeries(g.series, g.eixo || "pctPronto", g.dir || null, o);
      series = series.map((x) => ({ ...x, valores: x.valores.filter(([d]) => (!j.ini || d >= j.ini) && (!j.fim || d <= j.fim)) }))
        .filter((x) => x.valores.length);
      const reais = series.filter((x) => !x.ref);
      if (!reais.length) { el.outerHTML = `<p class="sub">Sem dados no período${o.varia || mms.length ? " com estas opções" : ""}.</p>`; return; }
      // linhas de referência (metas) só no intervalo das séries: não esticam o eixo para antes do começo dos dados
      const datas = reais.flatMap((x) => [x.valores[0][0], x.valores[x.valores.length - 1][0]]).sort();
      series = series.map((x) => (x.ref ? { ...x, valores: x.valores.filter(([d]) => d >= datas[0] && d <= datas[datas.length - 1]) } : x)).filter((x) => x.valores.length);
      grafico(el, { xTempo: true, eixoEsq: eixo, eixoDir: dir, series });
      const extras = [o.varia === "pp" ? "variação em 12 meses (diferença)" : o.varia === "pct" ? "variação em 12 meses (%)" : "",
        mms.length ? `média${mms.length > 1 ? "s" : ""} móve${mms.length > 1 ? "is" : "l"} de ${mms.join(" e ")} meses` : ""].filter(Boolean);
      rotulo.textContent = `Período: ${dataBR(datas[0])} a ${dataBR(datas[datas.length - 1])}${extras.length ? ` · ${extras.join(" · ")}` : ""}`;
    } catch (e) { console.error(g.t, e); el.outerHTML = `<p class="sub">Não foi possível montar este gráfico.</p>`; }
  };
  // cada gráfico é montado quando chega perto da tela (a página com todos os recortes tem dezenas de gráficos)
  const montados = new Set();
  const observador = "IntersectionObserver" in window ? new IntersectionObserver((itens) => itens.forEach((it) => {
    if (!it.isIntersecting) return;
    const i = Number(it.target.dataset.i);
    observador.unobserve(it.target);
    if (!montados.has(i)) { montados.add(i); montar(i); }
  }), { rootMargin: "600px 0px" }) : null;
  lista.forEach((g, i) => {
    if (g.pendente || g.tabela || g.html) return;
    const painel = area.querySelector(`.painel[data-i="${i}"]`);
    if (observador && painel) observador.observe(painel); else { montados.add(i); montar(i); }
  });
  const mudar = (caixa, j) => {
    const i = Number(caixa.dataset.i);
    JANELAS_GRAF[chave(i)] = j;
    caixa.querySelectorAll(".seletor:not(.opcoes-graf) button").forEach((b) => b.classList.toggle("ativo", ativo(Number(b.dataset.a), j)));
    caixa.querySelector('[data-c="ini"]').value = j.ini.slice(0, 7);
    caixa.querySelector('[data-c="fim"]').value = j.fim.slice(0, 7);
    montados.add(i);
    montar(i);
  };
  area.querySelectorAll(".janela-graf").forEach((caixa) => {
    caixa.addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      const i = Number(caixa.dataset.i);
      if (b.dataset.o) {  // opções: as médias móveis ligam e desligam; p.p. e % se excluem
        const o = opcoes(i), k = b.dataset.o;
        if (k === "pp" || k === "pct") o.varia = o.varia === k ? "" : k; else o[k] = !o[k];
        caixa.querySelectorAll(".opcoes-graf button").forEach((x) => x.classList.toggle("ativo", ligado(o, x.dataset.o)));
        montados.add(i);
        montar(i);
        return;
      }
      const a = Number(b.dataset.a);
      mudar(caixa, { ini: a ? desde(a) : "", fim: "" });
    });
    caixa.addEventListener("change", () => {
      const ini = caixa.querySelector('[data-c="ini"]').value, fim = caixa.querySelector('[data-c="fim"]').value;
      mudar(caixa, { ini: ini ? `${ini}-01` : "", fim: fimDoMes(fim) });
    });
  });
}

// Tabela de períodos (último mês, ano, 12/24/36/60 meses), como as tabelas "Yield" e "Retornos" do Power BI
function tabelaPeriodos(colunas) {
  const hoje = new Date();
  const fimMes = (meses) => { const d = new Date(hoje.getFullYear(), hoje.getMonth() - meses, 0); return d.toISOString().slice(0, 10); };
  const linhas = [[`${MESES[(hoje.getMonth() + 11) % 12]}/${String(hoje.getFullYear() - (hoje.getMonth() ? 0 : 1)).slice(2)}`, fimMes(0), fimMes(1)],
    ["Ano", `${hoje.getFullYear() - 1}-12-31`], ["12 meses", fimMes(12)], ["24 meses", fimMes(24)], ["36 meses", fimMes(36)], ["60 meses", fimMes(60)]];
  return `<table class="tabela"><tr><th style="text-align:left">Período</th>${colunas.map((c) => `<th>${c.nome}</th>`).join("")}</tr>
    ${linhas.map(([rot, ref, anterior], i) => `<tr><td style="text-align:left">${rot}</td>${colunas.map((c) => `<td>${c.valor(ref, i, anterior)}</td>`).join("")}</tr>`).join("")}</table>`;
}

function graficosComite({ S, P, off, di, cm, fonte, linha, barra, CORES, yoy, mom, faixa, media, nivel, contrib, pendente, corte, dentro }) {
  const sinal = (v, casas = 2, suf = "%") => (v == null || !isFinite(v) ? "—" : `<span class="${classeSinal(v)}">${v > 0 ? "+" : ""}${num(v, casas)}${suf}</span>`);
  const comboMensal = (t, k, extra = "", metas = []) => ({ t, eixo: "pctPronto", dir: "pctPronto", nota: fonte(k) + extra, series: [
    barra("Mensal", mom(k), COR.ambar), linha("Anual (12 meses)", yoy(k), COR.azul, { eixo: "dir" }), ...metas] });
  const R = (off && off.fred) || {};
  const notaFed = " · meta do Fed: 2% ao ano, medida pelo PCE (formal desde jan/2012)";
  const notaBr = " · meta do CMN para o ano-calendário, com o intervalo de tolerância (teto e piso)";
  const comFaixa = (t, nome, p, eixo, nota) => ({ t, eixo, nota, series: [linha(nome, p, COR.azul), ...faixa(p)] });
  const anual = (k) => P(k);  // séries já em %
  const ultimoDe = (k) => ultimo(S[k]);
  const curvaEua = ((off && off.treasuries) || {}).nominal || {};
  const curvaDi = (di && di.curvas) || {};
  // ---- Panorama Global ----
  const pibEua = ["GDPC1", "GDP"];
  const compsEua = [["Investimento", "GPDIC1", "GPDI", 1], ["Importação", "IMPGSC1", "IMPGS", -1], ["Exportação", "EXPGSC1", "EXPGS", 1],
    ["Gasto do governo", "GCEC1", "GCE", 1], ["Consumo", "PCECC96", "PCEC", 1]];
  const cpPib = combinar((a, b) => (a / b) * 100, P("CP"), P("GDP"));
  const jobsPorDesemp = combinar((a, b) => a / b, P("JTUJOL"), P("LNU03000000"));
  const payroll = semNulos(P("PAYEMS").map(([d, v], i, a) => [d, i ? v - a[i - 1][1] : null]));
  const permit36 = (() => { const p = P("PERMIT"); return semNulos(p.map(([d], i) => i < 71 ? [d, null]
    : [d, (mediana(p.slice(i - 35, i + 1).map((x) => x[1])) / mediana(p.slice(i - 71, i - 35).map((x) => x[1])) - 1) * 100])); })();
  const pesosCpi = [["Serviços", "CUSR0000SAS", 0.60805], ["Indústria (bens ex-alimentos e energia)", "CUUR0000SACL1E", 0.19223],
    ["Energia", "CUSR0000SA0E", 0.06315], ["Alimentos", "CUSR0000SAF1", 0.13657]];
  const porPib = (k, escala = 1) => combinar((a, b) => (a * escala / b) * 100, P(k), P("GDP"));
  const impostosEua = [["Impostos do resto do mundo", "W008RC1Q027SBEA"], ["Impostos sobre lucro das empresas", "B075RC1Q027SBEA"],
    ["Impostos sobre a renda das pessoas", "A074RC1Q027SBEA"], ["Impostos sobre produção e importação", "W007RC1Q027SBEA"]];
  const despesasEua = [["Subsídios", "B096RC1Q027SBEA"], ["Juros a pessoas e empresas", "B092RC1Q027SBEA"], ["Juros ao resto do mundo", "B093RC1Q027SBEA"]];
  const spreadHyIg = combinar((a, b) => a - b, P("BAMLH0A0HYM2EY"), P("BAMLC0A0CMEY"));
  const ratings = [["AAA", "BAMLC0A1CAAA"], ["AA", "BAMLC0A2CAA"], ["A", "BAMLC0A3CA"], ["BBB", "BAMLC0A4CBBB"], ["BB", "BAMLH0A1HYBB"], ["B", "BAMLH0A2HYB"]];
  // retorno do fim do período até hoje (1ª linha: o mês fechado); k = chave da série ou pares [data, valor]
  const triv = (k, ref, i, anterior) => { const p = Array.isArray(k) ? k : P(k); if (!p.length) return null;
    const a = valorEm(p, i === 0 ? anterior : ref), b = i === 0 ? valorEm(p, ref) : p[p.length - 1][1];
    return a && b ? (b / a - 1) * 100 : null; };
  const nivelEm = (k, ref) => valorEm(P(k), ref);
  const ibov = S.B3_IBOV ? "B3_IBOV" : "YH_IBOV";  // Ibovespa oficial da B3 (banco da 4UM) quando exportado
  const ibovUsd = combinar((i, d) => i / d, P(ibov), P("YH_USDBRL"));
  const dif = (a, b) => (a == null || b == null ? null : a - b);
  // Δ da tabela de períodos: na 1ª linha, mês fechado contra o anterior; nas outras, hoje contra o fim do período
  const delta = (f, k) => (ref, i, ant) => sinal(i === 0 ? dif(f(k, ref), f(k, ant)) : dif(ultimoDe(k).valor, f(k, ref)), 2, " p.p.");
  // valor no fim do período só se a série tiver ponto até `dias` antes (séries com buracos não repetem valor velho)
  const recente = (k, ref, dias = 15) => { const p = P(k).filter(([d]) => d <= ref); const u = p[p.length - 1];
    return u && (new Date(ref) - new Date(u[0])) / 864e5 <= dias ? u[1] : null; };
  const comUltimo = (nome, k, casas = 2) => `${nome} (${num(ultimoDe(k).valor, casas)})`;
  const acumPeriodo = (p) => { const v = p.filter(([d]) => dentro(d)); return v.length ? v.map(([d, x]) => [d, (x / v[0][1] - 1) * 100]) : []; };
  const td = "Tesouro Direto (taxa de resgate da manhã, interpolada no vértice) · no Power BI: ETTJ da ANBIMA";
  // Estrutura a termo: ETTJ da ANBIMA pelo banco de dados da 4UM quando exportada (pipeline.comite_4um); senão, o Tesouro Direto
  const banco = Boolean(S.ANB_PRE_252);
  const exportado = cm.banco_4um_em ? `, exportado em ${dataHoraCompleta(cm.banco_4um_em)}` : "";
  const ettj = (tipo, du) => `${banco ? "ANB" : "TD"}_${tipo}_${du}`;
  const notaEttj = banco ? `Fonte: Banco de dados da 4UM — ANBIMA, ETTJ${exportado} · a mesma curva do Power BI` : td;
  const notaDeb = `Fonte: Banco de dados da 4UM — ANBIMA, debêntures${exportado} · mediana dos papéis precificados no último dia útil do mês`;
  const semCurta = banco ? "" : " · 1 e 2 anos: o Tesouro Direto não tem NTN-B curta suficiente";
  const vertReal = banco ? [[252, "1 ano"], [504, "2 anos"], [1260, "5 anos"], [2520, "10 anos"]] : [[1260, "5 anos"], [2268, "9 anos"], [2520, "10 anos"]];
  const vertImpl = banco ? [[252, "1 ano"], [504, "2 anos"], [1260, "5 anos"], [2268, "9 anos"]] : [[1260, "5 anos"], [2268, "9 anos"], [2520, "10 anos"]];
  const vertBreakeven = banco ? [[252, "1 ano"], [504, "2 anos"], [1260, "5 anos"]] : [[1260, "5 anos"], [2268, "9 anos"], [2520, "10 anos"]];
  // prefixado longo da tabela de yield: 10 anos, ou 9 quando a curva não chega a 10 naquela data (Tesouro Direto: sempre 9)
  // (no fim de ano a ETTJ prefixada às vezes não chega a 9 anos por algumas semanas: aceita o último valor de até um mês antes)
  const longo = (ref) => (banco ? recente("ANB_PRE_2520", ref) ?? recente("ANB_PRE_2268", ref) ?? recente("ANB_PRE_2268", ref, 31)
    : recente("TD_PRE_2268", ref));
  const fedMercado = cm.fed_mercado || {};
  const janelasFed = ((fedMercado.hoje || {}).pontos || []).map((x) => x.inicio);
  // ---- Panorama Local ----
  // PIB do Brasil com ajuste sazonal (níveis *_SA montados em pipeline/comite_4um.py a partir das taxas do IBGE).
  // Contribuição = mudança do componente ÷ PIB do período de comparação: n = 4 compara 4 trimestres com os 4 anteriores;
  // n = 1, o trimestre com o anterior. Impostos não têm série dessazonalizada: ficam na diferença entre o PIB e os setores.
  const compsBr = [["Consumo", "PIB_CONSUMO_FAMILIAS_SA", 1], ["Exportação", "PIB_EXPORTACOES_SA", 1], ["Gasto do governo", "PIB_CONSUMO_GOVERNO_SA", 1],
    ["Importação", "PIB_IMPORTACOES_SA", -1], ["Investimento", "PIB_FBCF_SA", 1]];
  const ofertaBr = [["Agronegócio", "PIB_AGRO_SA"], ["Indústria", "PIB_INDUSTRIA_SA"], ["Serviços", "PIB_SERVICOS_SA"]];
  const nivelBr = (k, n) => (n === 4 ? somaMovel(P(k), 4) : P(k));
  const contribBr = (k, sinal = 1, n = 4) => {
    const x = new Map(nivelBr(k, n)), y = new Map(nivelBr("PIB_SA", n)), lag = n === 4 ? 12 : 3;
    return semNulos([...x].map(([d, v]) => { const a = mesesAntes(d, lag), xa = x.get(a), ya = y.get(a);
      return [d, xa != null && ya ? ((v - xa) / ya) * 100 * sinal : null]; }));
  };
  const pibBrCresc = (n = 4) => varMeses(nivelBr("PIB_SA", n), n === 4 ? 12 : 3);
  const restoBr = (comps, n = 4) => combinar((p, ...cs) => p - cs.reduce((s, c) => s + c, 0), pibBrCresc(n),
    ...comps.map(([, k, s = 1]) => contribBr(k, s, n)));
  const pibBr4t = pibBrCresc(4);
  const pontesBr = {  // componentes das pontes do PIB (ordem das barras)
    demanda: [["Consumo das famílias", "PIB_CONSUMO_FAMILIAS_SA"], ["Investimento", "PIB_FBCF_SA"], ["Gasto do governo", "PIB_CONSUMO_GOVERNO_SA"],
      ["Exportação", "PIB_EXPORTACOES_SA"], ["Importação", "PIB_IMPORTACOES_SA", -1]],
    oferta: [["Serviços", "PIB_SERVICOS_SA"], ["Indústria", "PIB_INDUSTRIA_SA"], ["Agronegócio", "PIB_AGRO_SA"]],
  };
  const ibc = [["Agronegócio", "SGS_29602", 0.061], ["Impostos", "SGS_29610", 0.14], ["Indústria", "SGS_29604", 0.202], ["Serviços", "SGS_29606", 0.597]];
  const somar = (...ks) => ks.map(P).reduce((acc, p) => (acc ? combinar((a, b) => a + b, acc, p) : p), null);
  const pof = somar("PNADC12_ESPCC12", "PNADC12_ESPUBCC12", "PNADC12_TRDOMCC12");
  const poinf = somar("PNADC12_ESPSC12", "PNADC12_ESPUBSC12", "PNADC12_TRDOMCS12");
  const grupos = [["Alimentação e bebidas", "ALIMENTACAO"], ["Habitação", "HABITACAO"], ["Artigos de residência", "ARTIGOS_RESIDENCIA"],
    ["Vestuário", "VESTUARIO"], ["Transportes", "TRANSPORTES"], ["Saúde e cuidados pessoais", "SAUDE"], ["Despesas pessoais", "DESPESAS_PESSOAIS"],
    ["Educação", "EDUCACAO"], ["Comunicação", "COMUNICACAO"]];
  const contribIpca = (g, suf) => combinar((v, w) => v * w / 100, P(`IPCA_${g}_${suf}`), P(`IPCA_${g}_PESO`));
  const ultimaIpca = (S.IPCA_IPCA_M || { datas: [] }).datas.slice(-1)[0];
  const selicMensal = P("SGS_4189");
  const ipca12 = P("IPCA_IPCA_12M");
  const jurosReal = (exp) => combinar((s, e) => ((1 + s / 100) / (1 + e / 100) - 1) * 100, selicMensal, exp);
  const massa = combinar((o, r) => o * r / 1000, P("PNADC_OCUPADOS"), P("PNADC_RENDIMENTO_MEDIO"));  // R$ milhões por mês
  // CUT Brasil = salário ÷ produtividade, por trimestre: produtividade = PIB em volume (dessaz.) ÷ ocupados e salário = rendimento
  // médio nominal habitual, os dois da PNAD no trimestre móvel que fecha o trimestre do PIB (mês do PIB + 2)
  const noFimDoTri = (k) => { const m = new Map(P(k)); return P("PIB_VOLUME_SA").map(([d]) => [d, m.get(mesesAntes(d, -2)) ?? null]).filter(([, v]) => v != null); };
  const prodBr = combinar((y, o) => y / o, P("PIB_VOLUME_SA"), noFimDoTri("PNADC_OCUPADOS"));
  const logAnual = (p, s = 1) => { const m = new Map(p); return semNulos(p.map(([d, v]) => { const a = m.get(mesesAntes(d, 12)); return [d, a ? (Math.log(v) - Math.log(a)) * 100 * s : null]; })); };
  const logPt = logAnual(prodBr, -1), logW = logAnual(noFimDoTri("PNADC_RENDIMENTO_NOMINAL"));
  const nfsp = (k, s = -1) => escalar(P(`SGS_${k}`), s);
  const indexadores = [["Câmbio", "4173"], ["IGP-DI", "4176"], ["IGP-M", "4175"], ["Outros", "4180"], ["Over/Selic", "4177"], ["Prefixado", "4178"],
    ["TJLP", "4179"], ["TR", "4174"], ["IPCA", "12001"], ["INPC", "12002"]];
  const focusProj = (base, chave) => { const ult = ultimoDe(base); if (!ult.data) return [];
    const anos = Object.keys(S).filter((k) => k.startsWith(`FOCUS_${chave}_`)).map((k) => Number(k.slice(-4))).filter((a) => a >= Number(ult.data.slice(0, 4))).sort();
    return [[ult.data, ult.valor], ...anos.map((a) => [`${a}-12-01`, ultimoDe(`FOCUS_${chave}_${a}`).valor]).filter(([, v]) => v != null)]; };
  const copom = cm.copom || {};
  // "R1/2027" -> ordem cronológica (ano, depois número da reunião)
  // PMIs da S&P Global (processo interno do Power BI, banco da 4UM): composto, indústria e serviços em barras, cada um no seu gráfico
  const graficosPmi = (pais, nomePais) => [
    { t: `PMI Composto — ${nomePais} (S&P Global)`, eixo: "numero", nota: `${fonte(`PMI_COMPOSTO_${pais}`)} · acima de 50 = expansão`,
      series: [barra("PMI Composto", P(`PMI_COMPOSTO_${pais}`), COR.ambar), ...nivel(50, "Neutro (50)", P(`PMI_COMPOSTO_${pais}`))] },
    ...[["INDUSTRIA", "Indústria", COR.ambar], ["SERVICOS", "Serviços", COR.ambar]].map(([k, nome, cor]) => (
      { t: `PMI ${nome} — ${nomePais} (S&P Global)`, eixo: "numero", nota: `${fonte(`PMI_${k}_${pais}`)} · acima de 50 = expansão`,
        series: [barra(`PMI ${nome}`, P(`PMI_${k}_${pais}`), cor), ...nivel(50, "Neutro (50)", P(`PMI_${k}_${pais}`))] }))];
  const ordemReuniao = (r) => { const [n, a] = r.slice(1).split("/"); return Number(a) * 100 + Number(n); };
  const reunioes = (copom.hoje || { reunioes: [] }).reunioes.map((r) => r.reuniao).sort((x, y) => ordemReuniao(x) - ordemReuniao(y));

  return {
    global: {
      crescimento: [
        painelPontePib({ id: "eua", t: "Decomposição da mudança no crescimento do PIB entre dois trimestres (p.p.)", pib: varMeses(P("GDPC1"), 12),
          comps: [["Consumo", "PCECC96", "PCEC"], ["Investimento", "GPDIC1", "GPDI"], ["Gasto do governo", "GCEC1", "GCE"], ["Exportação", "EXPGSC1", "EXPGS"],
            ["Importação", "IMPGSC1", "IMPGS", -1]].map(([n, real, nom, s = 1]) => [n, contrib(real, null, nom, "GDP", 1, s)]),
          residuo: "Estoques e discrepância",
          nota: `${fonte("GDPC1", "GDP")} · ponte entre o crescimento anual do PIB real em dois trimestres: cada barra é a mudança da contribuição do componente (variação anual × peso nominal no PIB; importação com sinal negativo); "estoques e discrepância" é o que as contribuições não explicam (inclui o investimento em estoques, que no FRED entra no investimento privado, e o efeito do encadeamento) · escolha os trimestres acima` }),
        { t: "Expectativa de PIB dos EUA — mediana do FOMC (% ao ano)", categorias: P("GDPC1MD").map(([d]) => d.slice(0, 4)), eixo: "pctPronto",
          series: [barra("PIB real (projeção do FOMC)", P("GDPC1MD").map(([, v]) => v), COR.ambar)],
          nota: `${fonte("GDPC1MD")} · no Power BI: consenso da Bloomberg (planilha), sem equivalente aberto` },
        { t: "PIB realizado — trimestre contra o anterior, anualizado (%)", nota: fonte("A191RL1Q225SBEA"), series: [barra("PIB (QoQ anualizado)", P("A191RL1Q225SBEA"), COR.ambar)] },
        { t: "Decomposição dos componentes do PIB (contribuição para a variação anual, p.p.)", largo: true, dir: "pctPronto",
          nota: `${fonte("GDPC1", "GDP")} · contribuição = variação anual do componente real × peso nominal no PIB (importação entra com sinal negativo)`,
          series: [...compsEua.map(([n, real, nom, s], i) => barra(n, contrib(real, null, nom, "GDP", 1, s), CORES[i + 1], { pilha: "c" })),
            linha("PIB", varMeses(P("GDPC1"), 12), COR.azul, { eixo: "dir" })] },
        comFaixa("Lucro das empresas após impostos (% do PIB)", "Lucro / PIB", cpPib, "pctPronto", fonte("CP", "GDP")),
        { t: "Sentimento do consumidor (Univ. de Michigan)", eixo: "numero", nota: `${fonte("UMCSENT")} · no Power BI: planilha Bloomberg`,
          series: [barra("Sentimento do consumidor", P("UMCSENT"), COR.ambar), ...nivel(76, "Nível de referência (76)", P("UMCSENT"))] },
        ...(S.PMI_COMPOSTO_US ? graficosPmi("US", "EUA") : [
          { t: "Confiança empresarial nos EUA — OCDE (no lugar do PMI Composite)", eixo: "numero",
            nota: `${fonte("OCDE_BCICP_USA")} · o PMI da S&P Global vem do banco da 4UM, que não foi lido nesta atualização; acima de 100 = acima da média de longo prazo`,
            series: [barra("Confiança empresarial", P("OCDE_BCICP_USA"), COR.ambar), ...nivel(100, "Média de longo prazo (100)", P("OCDE_BCICP_USA"))] },
          { t: "Pesquisas industriais regionais do Fed (no lugar dos PMIs de manufatura)", eixo: "numero",
            nota: `${fonte("GACDFSA066MSFRBPHI", "GACDISA066MSFRBNY")} · índices de difusão: acima de 0 = expansão`,
            series: [linha("Filadélfia — atividade", P("GACDFSA066MSFRBPHI"), COR.azul), linha("Filadélfia — novos pedidos", P("NOCDFSA066MSFRBPHI"), COR.roxo),
              linha("Nova York (Empire State)", P("GACDISA066MSFRBNY"), COR.ambar), ...nivel(0, "Zero (estabilidade)", P("GACDFSA066MSFRBPHI"))] }]),
        ...(S.US_ISM_SERV_NO ? [{ t: "ISM Services — novos pedidos", eixo: "numero", nota: `${fonte("US_ISM_SERV_NO")} · acima de 50 = expansão`,
            series: [linha("Novos pedidos", P("US_ISM_SERV_NO"), COR.azul), ...nivel(50, "Neutro (50)", P("US_ISM_SERV_NO"))] }] : []),
        { t: "Indicador de condições do mercado de trabalho (Fed de Kansas City)", eixo: "numero", nota: fonte("FRBKCLMCILA"),
          series: [linha("Nível de atividade", P("FRBKCLMCILA"), COR.verde, { area: true })] },
        { t: "Vagas abertas por desempregado", eixo: "numero", nota: fonte("JTUJOL", "LNU03000000"), series: [linha("Vagas / desempregado", jobsPorDesemp, COR.azul), ...media(jobsPorDesemp)] },
        { t: "Taxa de desemprego (%)", nota: fonte("UNRATE"), series: [linha("Desemprego", P("UNRATE"), COR.azul), ...media(P("UNRATE"))] },
        { t: "Vagas abertas (mil)", eixo: "numero", nota: fonte("JTUJOL"), series: [barra("Vagas abertas", P("JTUJOL"), COR.ambar), ...media(P("JTUJOL"))] },
        { t: "Custo unitário do trabalho (adiantado 3 meses) x CPI núcleo (% em 12 meses)", dir: "pctPronto", nota: `${fonte("ULCBS", "CUSR0000SA0L1E")} · o CUT é trimestral: cada trimestre vale nos seus 3 meses e, adiantado, cobre os 3 meses seguintes`,
          series: [linha("CUT (adiantado 3 meses)", adiantar(trimestralMensal(yoy("ULCBS")), 3), COR.ambar), linha("CPI núcleo", yoy("CUSR0000SA0L1E"), COR.azul, { eixo: "dir" })] },
        { t: "Decomposição do custo unitário do trabalho (% em 12 meses)", nota: `${fonte("HCOMPBS", "OPHPBS", "ULCBS")} · produtividade com sinal invertido, como no Power BI`,
          series: [barra("Salário", yoy("HCOMPBS"), COR.ambar, { pilha: "c" }), barra("Produtividade (−)", escalar(yoy("OPHPBS"), -1), COR.roxo, { pilha: "c" }),
            linha("CUT", yoy("ULCBS"), COR.azul)] },
        { t: "Payroll — vagas criadas no mês (mil)", eixo: "numero", nota: fonte("PAYEMS"),
          series: [barra("Payroll", payroll, COR.ambar)] },
        { t: "Pedidos iniciais de seguro-desemprego (semanal)", eixo: "numero", nota: fonte("ICSA"), series: [barra("Pedidos", P("ICSA"), COR.ambar), ...media(P("ICSA"))] },
        { t: "Regra de Sahm (p.p.)", eixo: "numero", nota: fonte("SAHMREALTIME"), series: [linha("Regra de Sahm", P("SAHMREALTIME"), COR.azul), ...nivel(0.5, "Gatilho (0,5)", P("SAHMREALTIME"))] },
        comFaixa("Vendas de casas usadas (anualizado)", "Casas usadas", P("EXHOSLUSM495S"), "numero",
          `${fonte("EXHOSLUSM495S")} · o FRED guarda só os últimos 13 meses (licença da NAR); no Power BI: planilha Bloomberg`),
        { t: "Preço das casas — variação em 12 meses (%)", nota: fonte("USSTHPI"), series: [linha("FHFA", yoy("USSTHPI"), COR.azul)] },
        comFaixa("Vendas de casas novas (mil, anualizado)", "Casas novas", P("HSN1F"), "numero", `${fonte("HSN1F")} · no Power BI: planilha Bloomberg`),
        { t: "Licenças de construção — mediana de 36 meses contra os 36 anteriores (%)", nota: fonte("PERMIT"), series: [linha("Licenças", permit36, COR.azul)] },
      ],
      inflacao: [
        { t: "CPI cheio — mensal (%)", nota: fonte("CUSR0000SA0"), series: [barra("Mensal", mom("CUSR0000SA0"), COR.ambar)] },
        { t: "CPI cheio — 12 meses (%)", nota: fonte("CUSR0000SA0") + notaFed, series: [barra("12 meses", yoy("CUSR0000SA0"), COR.azul), ...metasInflacao(["fed"])] },
        { t: "CPI núcleo — mensal (%)", nota: fonte("CUSR0000SA0L1E"), series: [barra("Mensal", mom("CUSR0000SA0L1E"), COR.ambar)] },
        { t: "CPI núcleo — 12 meses (%)", nota: fonte("CUSR0000SA0L1E") + notaFed, series: [barra("12 meses", yoy("CUSR0000SA0L1E"), COR.azul), ...metasInflacao(["fed"])] },
        ...(R.pce_12m ? [{ t: "PCE e núcleo do PCE — 12 meses (%): a medida da meta do Fed", nota: `Fonte: FRED (BEA) PCEPI e PCEPILFE${notaFed}`,
          series: [linha("PCE", Pares(R.pce_12m), COR.ambar), linha("Núcleo do PCE", Pares(R.pce_nucleo_12m), COR.azul), ...metasInflacao(["fed"])] }] : []),
        { t: "CPI por segmento — último mês e 12 meses (%)", categorias: ["CPI cheio", ...pesosCpi.map(([n]) => n)],
          nota: fonte("CUSR0000SA0", "CUSR0000SAS"), series: [
            barra("Mês", ["CUSR0000SA0", ...pesosCpi.map(([, k]) => k)].map((k) => ultimo({ datas: mom(k).map((x) => x[0]), valores: mom(k).map((x) => x[1]) }).valor), COR.ambar),
            barra("12 meses", ["CUSR0000SA0", ...pesosCpi.map(([, k]) => k)].map((k) => ultimo({ datas: yoy(k).map((x) => x[0]), valores: yoy(k).map((x) => x[1]) }).valor), COR.azul)] },
        { t: "Decomposição do CPI em 12 meses (contribuição, p.p.)", largo: true, dir: "pctPronto",
          nota: `${fonte("CUSR0000SA0")} · pesos fixos do Power BI: serviços 60,8%, bens 19,2%, alimentos 13,7%, energia 6,3%`,
          series: [...pesosCpi.map(([n, k, w], i) => barra(n, escalar(yoy(k), w), CORES[i + 1], { pilha: "c" })), linha("CPI", yoy("CUSR0000SA0"), COR.azul, { eixo: "dir" })] },
        { t: "Inflação ao produtor (PPI) — 12 meses (%)", nota: fonte("PPIFIS", "PPIDGS", "PPIDSS"), series: [
          linha("Serviços", yoy("PPIDSS"), COR.ambar), linha("Bens", yoy("PPIDGS"), COR.roxo), linha("Total", yoy("PPIFIS"), COR.azul)] },
        comboMensal("CPI alimentação no domicílio (%)", "CUUR0000SAF11"),
        comboMensal("CPI serviços (%)", "CUSR0000SAS"),
        comboMensal("CPI cheio (%)", "CUSR0000SA0", notaFed, metasInflacao(["fed"], "dir")),
        comboMensal("CPI bens ex-alimentos e energia (%)", "CUUR0000SACL1E"),
        comboMensal("CPI energia (%)", "CUSR0000SA0E"),
        { t: "Inflação esperada nos EUA — 1, 2 e 5 anos (%)", nota: `${fonte("EXPINF1YR", "T5YIE")} · no Power BI: breakeven da Bloomberg; aqui, modelo do Fed de Cleveland e o breakeven de 5 anos (Treasury x TIPS)`,
          series: [linha("1 ano (Cleveland)", P("EXPINF1YR"), COR.ambar), linha("2 anos (Cleveland)", P("EXPINF2YR"), COR.roxo),
            linha("5 anos (Cleveland)", P("EXPINF5YR"), COR.azul), linha("5 anos (breakeven)", mensalDeDiaria(P("T5YIE")), COR.verde, { tracejado: true }),
            ...metasInflacao(["fed"])] },
      ],
      juros: [
        comFaixa("Incerteza da política monetária (Fed de Kansas City)", "Incerteza", P("KCPRU"), "numero", fonte("KCPRU")),
        { t: "Fed Funds — mediana das projeções do FOMC (% ao ano)", categorias: P("FEDTARMD").map(([d]) => d.slice(0, 4)),
          series: [barra("Fed Funds (mediana)", P("FEDTARMD").map(([, v]) => v), COR.ambar)],
          nota: `${fonte("FEDTARMD")} · visão do próprio Fed, ao lado da expectativa do mercado` },
        { t: "Fed Funds esperado pelo mercado — média por trimestre (%)", categorias: janelasFed.map((d) => mesAno(d)),
          nota: `Fonte: Fed de Atlanta, Market Probability Tracker (opções de SOFR da CME) · faixa atual: ${esc(((fedMercado.hoje || {}).faixa_atual || "").replace(/bps/g, " bps"))} · no Power BI: WIRP da Bloomberg (por reunião do FOMC); aqui as janelas são trimestrais`,
          series: Object.entries(fedMercado).map(([rot, c], i) => barra(`${rot} (${dataBR(c.data)})`, janelasFed.map((d) => (c.pontos.find((x) => x.inicio === d) || {}).taxa ?? null), i ? COR.roxo : COR.ambar)) },
        { t: "Yield dos Treasuries — 10 e 2 anos", tabela: tabelaPeriodos([
          { nome: "Yield 10 anos", valor: (ref) => pctPronto(nivelEm("DGS10", ref), 2) },
          { nome: "Δ 10 anos", valor: delta(nivelEm, "DGS10") },
          { nome: "Yield 2 anos", valor: (ref) => pctPronto(nivelEm("DGS2", ref), 2) },
          { nome: "Δ 2 anos", valor: delta(nivelEm, "DGS2") }]),
          nota: `${fonte("DGS10", "DGS2")} · fim de cada período; Δ = hoje menos o período (na 1ª linha, mês contra o mês anterior)` },
        { t: "Curva de juros dos EUA (Treasuries)", curva: true, series: curvasPorData(curvaEua), nota: "Fonte: Tesouro americano (treasury.gov) · no Power BI: planilha Bloomberg" },
        comFaixa("Treasury 10 anos (%)", "10 anos", P("DGS10"), "pctPronto", fonte("DGS10")),
        comFaixa("Treasury 2 anos (%)", "2 anos", P("DGS2"), "pctPronto", fonte("DGS2")),
        comFaixa("Inclinação: 10 anos − 2 anos (p.p.)", "Spread 10a − 2a", combinar((a, b) => a - b, P("DGS10"), P("DGS2")), "pctPronto", fonte("DGS10", "DGS2")),
      ],
      credito: [
        { t: "Inadimplência do cartão de crédito (%)", nota: fonte("DRCCLACBS"), series: [linha("Inadimplência", P("DRCCLACBS"), COR.vermelho)] },
        { t: "Retornos e yields — crédito corporativo dos EUA", largo: true, tabela: tabelaPeriodos([
          { nome: "Retorno IG", valor: (ref, i, ant) => sinal(triv("BAMLCC0A0CMTRIV", ref, i, ant)) },
          { nome: "Retorno HY", valor: (ref, i, ant) => sinal(triv("BAMLHYH0A0HYM2TRIV", ref, i, ant)) },
          { nome: "Yield IG", valor: (ref) => pctPronto(nivelEm("BAMLC0A0CMEY", ref), 2) },
          { nome: "Yield HY", valor: (ref) => pctPronto(nivelEm("BAMLH0A0HYM2EY", ref), 2) },
          { nome: "Spread IG", valor: (ref) => (nivelEm("BAMLC0A0CM", ref) == null ? "—" : `${num(nivelEm("BAMLC0A0CM", ref) * 100, 0)} bps`) },
          { nome: "Spread HY", valor: (ref) => (nivelEm("BAMLH0A0HYM2", ref) == null ? "—" : `${num(nivelEm("BAMLH0A0HYM2", ref) * 100, 0)} bps`) }]),
          nota: `${fonte("BAMLCC0A0CMTRIV", "BAMLC0A0CMEY", "BAMLC0A0CM")} · retorno: do fim do período até hoje (1ª linha: o mês fechado); yield e spread no fim do período · no Power BI: planilha Bloomberg` },
        { t: "Yield to worst — high yield, grau de investimento e emergentes (%)", nota: `${fonte("BAMLH0A0HYM2EY", "BAMLC0A0CMEY", "BAMLEMCBPIEY")} · effective yield ICE BofA; no Power BI: planilha Bloomberg`,
          series: [linha("High yield", P("BAMLH0A0HYM2EY"), COR.vermelho), linha("Grau de investimento", P("BAMLC0A0CMEY"), COR.azul), linha("Emergentes", P("BAMLEMCBPIEY"), COR.ambar)] },
        comFaixa("Spread high yield − grau de investimento (p.p.)", "HY − IG", spreadHyIg, "pctPronto", `${fonte("BAMLH0A0HYM2EY", "BAMLC0A0CMEY")} · diferença dos yields`),
        { t: "Spreads de crédito nos EUA (p.p.) e medianas do período", largo: true, nota: `${fonte("BAMLC0A0CM", "BAMLH0A0HYM2", "BAMLEMCBPIOAS")} · OAS ICE BofA; no Power BI: planilha Bloomberg`,
          series: [["High yield", "BAMLH0A0HYM2", COR.vermelho], ["Grau de investimento", "BAMLC0A0CM", COR.azul], ["Emergentes", "BAMLEMCBPIOAS", COR.ambar]].flatMap(([n, k, c]) => {
            const p = P(k), v = p.filter(([d]) => dentro(d)), m = mediana(v.map((x) => x[1]));
            return [linha(n, p, c), ...(v.length ? [linha(`Mediana ${n}`, [[v[0][0], m], [v[v.length - 1][0], m]], c, { tracejado: true, ref: true })] : [])]; }) },
        { t: "Spreads de crédito corporativo por rating nos EUA (p.p.)", largo: true, nota: fonte("BAMLC0A1CAAA", "BAMLH0A2HYB"),
          series: ratings.map(([n, k], i) => linha(`${n} (${num(ultimoDe(k).valor, 2)})`, P(k), CORES[i])) },
      ],
      rv: [
        { t: "Retornos dos índices de ações (%)", largo: true, tabela: tabelaPeriodos([
          ["S&P 500", "SP500"], ["Ibovespa (R$)", ibov], ["Ibovespa (US$)", ibovUsd], ["Euro Stoxx 50", "YH_STOXX50"],
          ["Nasdaq Composite", "NASDAQCOM"], ["MSCI World", "YH_URTH"], ["MSCI Emerging", "YH_EEM"], ["MSCI World ex-US", "YH_IDEV"],
          ["MSCI China", "YH_MCHI"]].map(([nome, k]) => ({ nome, valor: (ref, i, ant) => sinal(triv(k, ref, i, ant)) }))),
          nota: `Fonte: FRED (S&P 500, Nasdaq), ${ibov === "B3_IBOV" ? "Banco de dados da 4UM — B3 (Ibovespa), " : ""}Yahoo Finance, não oficial (${ibov === "B3_IBOV" ? "" : "Ibovespa, "}dólar, Euro Stoxx 50; MSCI pelos ETFs da iShares URTH, EEM, IDEV e MCHI) · do fim do período até hoje (1ª linha: o mês fechado), sem dividendos · Ibovespa em US$ = pontos ÷ dólar · no Power BI: planilha Bloomberg` },
        S.VIX_BRA ? comFaixa("VIX Brasil (S&P/B3 Ibovespa VIX)", "VIX Brasil", P("VIX_BRA"), "numero", fonte("VIX_BRA"))
          : pendente("VIX Brasil (S&P/B3 Ibovespa VIX)", "Sem fonte aberta: o IVol-BR (NEFIN/USP) parou de ser atualizado em 2022 e o índice da B3 não tem série gratuita."),
        comFaixa("VIX — volatilidade implícita do S&P 500", "VIX", P("VIXCLS"), "numero", fonte("VIXCLS")),
        { t: "Lucro das empresas após impostos — variação em 12 meses (%)", nota: `${fonte("CP")} · no Power BI este gráfico usa por engano a série do CPI`,
          series: [linha("Lucro das empresas", yoy("CP"), COR.azul)] },
        { t: "Lucro do S&P 500 em 12 meses — variação acumulada no período (%)", nota: `${fonte("SP500_LUCRO12M")} · soma do lucro líquido das empresas do índice (composição atual) nos últimos 4 trimestres, trimestral; a variação de um trimestre para o outro é sempre sobre as mesmas empresas; o trimestre entra quando quase todas já divulgaram · no Power BI: planilha Bloomberg`,
          series: [linha("Lucro em 12 meses", acumPeriodo(P("SP500_LUCRO12M")), COR.azul)] },
        comFaixa("Preço/lucro do S&P 500 (vezes)", "P/L", P("SP500_PL"), "numero",
          `${fonte("SP500_PL")} · valor de mercado das empresas sobre o lucro de 12 meses já divulgado, semanal · P/L de Euro Stoxx 50, MSCI China, World ex-US e Ibovespa (planilha Bloomberg no Power BI) não têm fonte aberta com histórico`),
        S.ERP_4UM
          ? comFaixa("Prêmio de risco das ações — S&P 500 (%)", "ERP", P("ERP_4UM"), "pctPronto", `${fonte("ERP_4UM")} · a mesma série do Power BI`)
          : comFaixa("Prêmio de risco das ações — S&P 500 (%)", "ERP", P("DAMODARAN_ERP"), "pctPronto",
            `${fonte("DAMODARAN_ERP")} · prêmio implícito (fluxo de caixa dos últimos 12 meses) sobre o Treasury de 10 anos · no Power BI: processo interno (ETL)`),
      ],
      fiscal: [
        { t: "Receita e despesa do governo federal (US$ bi constantes)", eixo: "numero", nota: `${fonte("FGRECPT", "FGEXPND", "GDPDEF")} · deflacionadas pelo deflator do PIB`,
          series: [linha("Receita", combinar((r, d) => r / d * 100, P("FGRECPT"), P("GDPDEF")), COR.verde),
            linha("Despesa", combinar((r, d) => r / d * 100, P("FGEXPND"), P("GDPDEF")), COR.vermelho)] },
        { t: "Resultado do governo federal (US$ bi constantes e % do PIB)", eixo: "numero", dir: "pctPronto", nota: fonte("FGRECPT", "FGEXPND", "GDP"),
          series: [barra("Resultado (real)", combinar((r, e, d) => (r - e) / d * 100, P("FGRECPT"), P("FGEXPND"), P("GDPDEF")), COR.ambar),
            linha("% do PIB", combinar((r, e, g) => (r - e) / g * 100, P("FGRECPT"), P("FGEXPND"), P("GDP")), COR.azul, { eixo: "dir" })] },
        { t: "Déficit federal (% do PIB, ano fiscal)", nota: fonte("FYFSGDA188S"), series: [barra("Resultado", P("FYFSGDA188S"), COR.ambar)] },
        { t: "Receitas de impostos do governo federal (% do PIB)", largo: true, nota: fonte(...impostosEua.map(([, k]) => k), "GDP"),
          series: [...impostosEua.map(([n, k], i) => barra(n, porPib(k), CORES[i + 1], { pilha: "r" })), linha("Receita total", porPib("FGRECPT"), COR.azul)] },
        ...impostosEua.map(([n, k]) => ({ t: `${n} (% do PIB)`, nota: fonte(k, "GDP"), series: [linha(n, porPib(k), COR.azul)] })),
        { t: "Despesas do governo federal: subsídios e juros (% do PIB)", largo: true, nota: fonte(...despesasEua.map(([, k]) => k), "GDP"),
          series: [...despesasEua.map(([n, k], i) => barra(n, porPib(k), CORES[i + 1], { pilha: "d" })), linha("Despesa total", porPib("FGEXPND"), COR.azul)] },
        ...despesasEua.map(([n, k]) => ({ t: `${n} (% do PIB)`, nota: fonte(k, "GDP"), series: [linha(n, porPib(k), COR.azul)] })),
        { t: "Endividamento nos EUA (% do PIB)", largo: true, nota: fonte("BCNSDODNS", "CMDEBT", "FGSDODNS", "GDP"),
          series: [linha("Empresas", porPib("BCNSDODNS", 1 / 1000), COR.ambar), linha("Famílias", porPib("CMDEBT", 1 / 1000), COR.roxo),
            linha("Governo federal", porPib("FGSDODNS", 1 / 1000), COR.azul)] },
      ],
    },
    local: {
      crescimento: [
        ...[["demanda", "br", "Estoques e discrepância", "componente", "importação com sinal negativo, então importar menos soma; \"estoques e discrepância\" é o que as contribuições não explicam"],
          ["oferta", "br_oferta", "Impostos e discrepância", "setor", "o IBGE não dessazonaliza os impostos, então eles ficam com a discrepância do encadeamento na última barra"]]
          .flatMap(([lado, id, residuo, quem, obs]) => [
            painelPontePib({ id: `${id}_entre`, modo: "entre", t: `Decomposição do crescimento do PIB entre dois trimestres, pela ${lado} (p.p.)`,
              subt: "Quanto o PIB cresceu de um trimestre para o outro, e de onde veio esse crescimento?",
              pib: pibBr4t, comps: pontesBr[lado].map(([n, k, s = 1]) => [n, contribBr(k, s)]),
              niveis: { pib: P("PIB_SA"), comps: pontesBr[lado].map(([n, k, s = 1]) => [n, P(k), s]) }, residuo,
              nota: `${fonte("PIB_SA")} · com ajuste sazonal · cada barra é a contribuição do ${quem} para o crescimento do PIB do trimestre inicial ao final (mudança do ${quem} ÷ PIB do trimestre inicial; com trimestres seguidos, é o tri contra tri das notícias); ${obs} · escolha os trimestres acima` }),
            painelPontePib({ id, t: `Decomposição da mudança no crescimento do PIB em 4 trimestres, pela ${lado} (p.p.)`,
              subt: "O ritmo de crescimento do PIB acelerou ou desacelerou entre dois trimestres, e por causa de quem?",
              pib: pibBr4t, comps: pontesBr[lado].map(([n, k, s = 1]) => [n, contribBr(k, s)]), residuo,
              nota: `${fonte("PIB_SA")} · com ajuste sazonal · parte do crescimento do PIB em 4 trimestres no trimestre inicial e chega no do final; cada barra é a mudança da contribuição do ${quem} (mudança do ${quem} em 4 trimestres ÷ PIB dos 4 trimestres anteriores): um ${quem} que segue crescendo, mas menos que antes, aparece negativo; ${obs} · escolha os trimestres acima` })]),
        { t: "Expectativa de PIB — mediana do Focus (%)", eixo: "pctPronto", nota: `${fonte("FOCUS_PIB_2027")} · no Power BI: planilha Bloomberg`,
          series: Object.keys(S).filter((k) => k.startsWith("FOCUS_PIB_") && Number(k.slice(-4)) >= new Date().getFullYear()).sort()
            .map((k, i) => linha(`PIB ${k.slice(-4)}`, P(k), CORES[i])) },
        ...[[4, "4 trimestres contra os 4 anteriores", "mudança do componente em 4 trimestres ÷ PIB dos 4 trimestres anteriores"],
          [1, "trimestre contra o anterior", "mudança do componente no trimestre ÷ PIB do trimestre anterior"]].flatMap(([n, quando, conta]) => [
          { t: `Decomposição do PIB pela demanda, ${quando} (contribuição, p.p.)`, largo: true, dir: "pctPronto",
            nota: `${fonte("PIB_SA")} · com ajuste sazonal · contribuição = ${conta}; importação com sinal negativo; "estoques e discrepância" é o que os componentes não explicam`,
            series: [...compsBr.map(([nm, k, s], i) => barra(nm, contribBr(k, s, n), CORES[i + 1], { pilha: "c" })),
              barra("Estoques e discrepância", restoBr(compsBr, n), COR.cinza, { pilha: "c" }), linha("PIB", pibBrCresc(n), COR.azul, { eixo: "dir" })] },
          { t: `Decomposição do PIB pela oferta, ${quando} (contribuição, p.p.)`, largo: true, dir: "pctPronto",
            nota: `${fonte("PIB_SA")} · com ajuste sazonal · contribuição = ${conta}; o IBGE não dessazonaliza os impostos, que ficam com a discrepância do encadeamento`,
            series: [...ofertaBr.map(([nm, k], i) => barra(nm, contribBr(k, 1, n), CORES[i + 1], { pilha: "o" })),
              barra("Impostos e discrepância", restoBr(ofertaBr, n), COR.cinza, { pilha: "o" }), linha("PIB", pibBrCresc(n), COR.azul, { eixo: "dir" })] }]),
        painelPontePib({ id: "ibc_entre", modo: "entre", t: "Decomposição do crescimento do IBC-Br entre dois meses (p.p.)", total: "IBC-Br", periodo: "mês",
          subt: "Quanto a atividade cresceu de um mês para o outro, e de onde veio esse crescimento?",
          rotulo: (d) => rotuloPeriodo(d, "mensal"), pib: varMeses(somaMovel(P("SGS_24364"), 12), 12),
          comps: [["Serviços", "SGS_29606"], ["Indústria", "SGS_29604"], ["Agronegócio", "SGS_29602"], ["Impostos", "SGS_29610"]].map(([n, k]) => [n, P(k)]),
          niveis: { pib: P("SGS_24364"), pesos: true, comps: [["Serviços", "SGS_29606", 0.597], ["Indústria", "SGS_29604", 0.202], ["Agronegócio", "SGS_29602", 0.061], ["Impostos", "SGS_29610", 0.14]].map(([n, k, w]) => [n, P(k), w]) },
          residuo: "Resíduo (pesos fixos)",
          nota: `${fonte("SGS_24364", "SGS_29602", "SGS_29604", "SGS_29606", "SGS_29610")} · com ajuste sazonal · cada barra é a contribuição do setor para o crescimento do IBC-Br do mês inicial ao final (crescimento do setor × peso do Power BI: serviços 59,7%, indústria 20,2%, impostos 14%, agro 6,1%; com meses seguidos, é o mês contra mês das notícias); o resíduo é o que os pesos fixos não explicam · escolha os meses acima` }),
        painelPontePib({ id: "ibc", t: "Decomposição da mudança no crescimento do IBC-Br em 12 meses (p.p.)", total: "IBC-Br", janela: 24,
          subt: "O ritmo de crescimento da atividade acelerou ou desacelerou entre dois meses, e por causa de quem?",
          rotulo: (d) => rotuloPeriodo(d, "mensal"), medida: "Crescimento em 12 meses (acumulado)", pib: varMeses(somaMovel(P("SGS_24364"), 12), 12),
          comps: [["Serviços", "SGS_29606", 0.597], ["Indústria", "SGS_29604", 0.202], ["Agronegócio", "SGS_29602", 0.061], ["Impostos", "SGS_29610", 0.14]]
            .map(([n, k, w]) => [n, escalar(varMeses(somaMovel(P(k), 12), 12), w)]),
          residuo: "Resíduo (pesos fixos)",
          nota: `${fonte("SGS_24364", "SGS_29602", "SGS_29604", "SGS_29606", "SGS_29610")} · ponte entre o crescimento do IBC-Br acumulado em 12 meses de dois meses: cada barra é a mudança da contribuição do setor (crescimento em 12 meses × peso do Power BI: serviços 59,7%, indústria 20,2%, impostos 14%, agro 6,1%); o resíduo é o que os pesos fixos não explicam · escolha os meses acima` }),
        { t: "IBC-Br — índice dessazonalizado", eixo: "numero", nota: fonte("SGS_24364", "SGS_29608"),
          series: [linha("IBC-Br", P("SGS_24364"), COR.azul), linha("IBC-Br ex-agropecuária", P("SGS_29608"), COR.ambar)] },
        { t: "IBC-Br — variação mensal (%)", nota: fonte("SGS_24364", "SGS_29608"),
          series: [barra("IBC-Br", mom("SGS_24364"), COR.azul), barra("IBC-Br ex-agropecuária", mom("SGS_29608"), COR.ambar)] },
        { t: "Decomposição do IBC-Br — contribuição mensal (p.p.)", largo: true, dir: "pctPronto",
          nota: `${fonte("SGS_29602", "SGS_29604", "SGS_29606", "SGS_29610")} · pesos do Power BI: agro 6,1%, impostos 14%, indústria 20,2%, serviços 59,7% (no Power BI o peso de serviços está sem a divisão por 100)`,
          series: [...ibc.map(([n, k, w], i) => barra(n, escalar(mom(k), w), CORES[i + 1], { pilha: "i" })), linha("IBC-Br", mom("SGS_24364"), COR.azul, { eixo: "dir" })] },
        { t: "IBC-Br agronegócio e impostos — variação mensal (%)", nota: fonte("SGS_29602", "SGS_29610"),
          series: [barra("Agronegócio", mom("SGS_29602"), COR.ambar), barra("Impostos", mom("SGS_29610"), COR.roxo)] },
        { t: "IBC-Br serviços e indústria — variação mensal (%)", nota: fonte("SGS_29606", "SGS_29604"),
          series: [barra("Serviços", mom("SGS_29606"), COR.ambar), barra("Indústria", mom("SGS_29604"), COR.azul)] },
        ...[["Produção de veículos leves", "SGS_1374"], ["Produção de motocicletas", "SGS_1377"], ["Tráfego de veículos pesados (ABCR)", "SGS_28553"]].map(([n, k]) => ({
          t: n, eixo: "numero", nota: fonte(k), series: [barra(n, P(k), COR.ambar), linha("Média móvel 3 meses", mMovel(P(k), 3), COR.azul)] })),
        S.CAGED12_SALDONAJU12
          ? { t: "Novo Caged — saldo dessazonalizado", eixo: "numero", nota: fonte("CAGED12_SALDONAJU12"), series: [barra("Saldo", P("CAGED12_SALDONAJU12"), COR.ambar),
            linha("Média 6 meses", mMovel(P("CAGED12_SALDONAJU12"), 6), COR.azul), linha("Média 3 meses", mMovel(P("CAGED12_SALDONAJU12"), 3), COR.roxo)] }
          : { t: "Novo Caged — saldo mensal de empregos formais (sem ajuste sazonal)", eixo: "numero",
            nota: `${fonte("SGS_28763")} · saldo = variação do estoque; o Ipeadata (saldo dessazonalizado, usado no Power BI) não respondeu na última atualização`,
            series: (() => { const sal = semNulos(P("SGS_28763").map(([d, v], i, a) => [d, i ? v - a[i - 1][1] : null]));
              return [barra("Saldo", sal, COR.ambar), linha("Média 6 meses", mMovel(sal, 6), COR.azul), linha("Média 3 meses", mMovel(sal, 3), COR.roxo)]; })() },
        { t: "Taxa de desemprego (PNAD Contínua, %)", nota: fonte("PNADC_TDESOC"), series: [linha("Desemprego", P("PNADC_TDESOC"), COR.azul)] },
        { t: "Taxa de participação na força de trabalho (%)", nota: fonte("PNADC_TPART"), series: [linha("Participação", P("PNADC_TPART"), COR.azul)] },
        { t: "Índice de pressão da informalidade (informais / formais)", eixo: "numero", nota: fonte("PNADC12_ESP12"), series: [linha("Informais / formais", combinar((a, b) => a / b, poinf, pof), COR.azul)] },
        { t: "População ocupada empregada — formal x informal (mil)", eixo: "numero", dir: "numero", nota: `${fonte("PNADC12_ESP12")} · formal = com carteira (privado, público e doméstico)`,
          series: [linha("Formal", pof, COR.azul), linha("Informal", poinf, COR.ambar, { eixo: "dir" })] },
        { t: "Participação de formais e informais nos empregados (%)", nota: fonte("PNADC12_ESP12"),
          series: [linha("Formal", combinar((a, b) => a / b * 100, pof, P("PNADC12_ESP12")), COR.azul), linha("Informal", combinar((a, b) => a / b * 100, poinf, P("PNADC12_ESP12")), COR.ambar)] },
        { t: "Empregados — variação em 12 meses (%)", nota: fonte("PNADC12_ESP12"), series: [linha("12 meses", yoy("PNADC12_ESP12"), COR.azul)] },
        { t: "Empregados — variação mensal (trimestre móvel, %)", nota: fonte("PNADC12_ESP12"), series: [barra("Mensal", mom("PNADC12_ESP12"), COR.ambar)] },
        { t: "Rendimento real médio (R$) e massa salarial (R$ bi/mês)", eixo: "reais", dir: "numero",
          nota: `${fonte("PNADC_RENDIMENTO_MEDIO", "PNADC_OCUPADOS")} · massa = ocupados × rendimento médio (no Power BI a massa usa a produção industrial como "horas")`,
          series: [linha("Rendimento médio", P("PNADC_RENDIMENTO_MEDIO"), COR.azul), linha("Massa salarial", escalar(massa, 1 / 1000), COR.ambar, { eixo: "dir" })] },
        { t: "Custo unitário do trabalho (log, % em 12 meses)", largo: true,
          nota: `${fonte("PIB_VOLUME_SA", "PNADC_OCUPADOS", "PNADC_RENDIMENTO_NOMINAL")} · trimestral · CUT = salário ÷ produtividade; produtividade = PIB em volume ÷ ocupados; salário = rendimento médio nominal habitual (PNAD) · no Power BI: produtividade = PIB ÷ (ocupados × produção industrial) e salário = volume do varejo`,
          series: [barra("Produtividade (−)", logPt, COR.roxo, { pilha: "c" }), barra("Salário", logW, COR.ambar, { pilha: "c" }), linha("CUT", combinar((a, b) => a + b, logPt, logW), COR.azul)] },
        { t: "Confiança do consumidor — Brasil", eixo: "numero", subt: "Indicador de confiança da OCDE · acima de 100 = acima da média de longo prazo",
          nota: fonte("OCDE_CCICP_BRA"),
          series: [barra("Confiança do consumidor", P("OCDE_CCICP_BRA"), COR.ambar), ...nivel(100, "Média de longo prazo (100)", P("OCDE_CCICP_BRA"))] },
        { t: "Confiança empresarial — Brasil", eixo: "numero", subt: "Indicador de confiança da OCDE · acima de 100 = acima da média de longo prazo",
          nota: fonte("OCDE_BCICP_BRA"),
          series: [barra("Confiança empresarial", P("OCDE_BCICP_BRA"), COR.ambar), ...nivel(100, "Média de longo prazo (100)", P("OCDE_BCICP_BRA"))] },
        ...(S.PMI_COMPOSTO_BR ? graficosPmi("BR", "Brasil") : []),
        pendente("Pedidos de seguro-desemprego", "Sem fonte aberta atualizada: o Ministério do Trabalho publica a série em planilha só a cada trimestre, com meses de atraso (no Power BI vem da planilha da Bloomberg)."),
      ],
      inflacao: [
        { t: "IPCA — mensal (%)", nota: fonte("IPCA_IPCA_M"), series: [barra("Mensal", P("IPCA_IPCA_M"), COR.ambar)] },
        { t: "IPCA — 12 meses (%)", nota: fonte("IPCA_IPCA_12M") + notaBr, series: [barra("12 meses", P("IPCA_IPCA_12M"), COR.azul), ...metasInflacao(["br"])] },
        ...(S.FOCUS_IPCA_12M ? [{ t: "IPCA esperado para os próximos 12 meses — mediana do Focus (%)", nota: fonte("FOCUS_IPCA_12M") + notaBr,
          series: [linha("IPCA esperado (12 meses)", P("FOCUS_IPCA_12M"), COR.azul), ...metasInflacao(["br"])] }] : []),
        { t: `Contribuição de cada grupo para o IPCA — ${ultimaIpca ? mesAno(ultimaIpca) : ""} (p.p.)`, categorias: ["IPCA", ...grupos.map(([n]) => n)],
          nota: `${fonte("IPCA_IPCA_M")} · variação do grupo × peso do grupo no mês`,
          series: [barra("Mensal", [ultimoDe("IPCA_IPCA_M").valor, ...grupos.map(([, g]) => valorEm(contribIpca(g, "M"), ultimaIpca))], COR.ambar),
            barra("12 meses", [ultimoDe("IPCA_IPCA_12M").valor, ...grupos.map(([, g]) => valorEm(contribIpca(g, "12M"), ultimaIpca))], COR.azul)] },
        { t: "Núcleo do IPCA (médias aparadas com suavização) — mensal (%)", nota: fonte("SGS_4466"), series: [barra("Mensal", P("SGS_4466"), COR.ambar)] },
        { t: "Núcleo do IPCA — acumulado em 12 meses (%)", nota: fonte("SGS_4466") + notaBr, series: [barra("12 meses", acum12(P("SGS_4466")), COR.azul), ...metasInflacao(["br"])] },
        ...grupos.map(([n, g]) => ({ t: `${n} (%)`, dir: "pctPronto", nota: fonte(`IPCA_${g}_M`),
          series: [barra("Mensal", P(`IPCA_${g}_M`), COR.ambar), linha("12 meses", P(`IPCA_${g}_12M`), COR.azul, { eixo: "dir" })] })),
        { t: "Decomposição do IPCA em 12 meses (contribuição, p.p.)", largo: true, dir: "pctPronto", nota: `${fonte("IPCA_IPCA_12M")} · variação em 12 meses do grupo × peso do mês${notaBr}`,
          series: [...grupos.map(([n, g], i) => barra(n, contribIpca(g, "12M"), CORES[i % CORES.length], { pilha: "c" })), linha("IPCA 12 meses", P("IPCA_IPCA_12M"), COR.azul, { eixo: "dir" }),
            ...metasInflacao(["br"], "dir")] },
        { t: "Decomposição do IPCA mensal (contribuição, p.p.)", largo: true, dir: "pctPronto", nota: fonte("IPCA_IPCA_M"),
          series: [...grupos.map(([n, g], i) => barra(n, contribIpca(g, "M"), CORES[i % CORES.length], { pilha: "c" })), linha("IPCA mensal", P("IPCA_IPCA_M"), COR.azul, { eixo: "dir" })] },
        { t: `Inflação implícita (breakeven) — ${vertBreakeven.map(([, n]) => n).join(", ").replace(/, ([^,]+)$/, " e $1")} (%)`, nota: notaEttj + semCurta + notaBr,
          series: [...vertBreakeven.map(([du, n], i) => linha(comUltimo(n, ettj("IMPLICITA", du)), P(ettj("IMPLICITA", du)), CORES[i])), ...metasInflacao(["br"])] },
      ],
      juros: [
        { t: `Yield soberano do Brasil — prefixado ${banco ? 10 : 9} e 2 anos`, tabela: tabelaPeriodos([
          { nome: `Pré ${banco ? 10 : 9} anos`, valor: (ref) => pctPronto(longo(ref), 2) },
          { nome: `Δ ${banco ? 10 : 9} anos`, valor: (ref, i, ant) => sinal(i === 0 ? dif(longo(ref), longo(ant)) : dif(longo(new Date().toISOString().slice(0, 10)), longo(ref)), 2, " p.p.") },
          { nome: "Pré 2 anos", valor: (ref) => pctPronto(recente(ettj("PRE", 504), ref), 2) },
          { nome: "Δ 2 anos", valor: delta(recente, ettj("PRE", 504)) }]),
          nota: banco ? `${notaEttj} · fechamento semanal mais próximo do fim de cada período; quando a curva prefixada não chega a 10 anos, entra o vértice de 9 anos · no Power BI: Bloomberg`
            : `${td} · fechamento semanal mais próximo do fim de cada período · no Power BI: 10 anos (Bloomberg); aqui 9 anos, o vértice mais longo que o Tesouro Direto cobre sem buracos` },
        { t: "Selic esperada por reunião do Copom — mediana do Focus (%)", categorias: reunioes,
          nota: "Fonte: Banco Central (Focus, Selic por reunião) · no Power BI: planilha Bloomberg",
          series: Object.entries(copom).map(([rot, c], i) => barra(`${rot} (${dataBR(c.data)})`, reunioes.map((r) => (c.reunioes.find((x) => x.reuniao === r) || {}).selic ?? null), i ? COR.roxo : COR.ambar)) },
        { t: "Curva de juros (DI futuro)", curva: true, nota: "Fonte: B3 (taxas referenciais de swap DI x Pré), a mesma da seção Brasil · Juros · no Power BI: planilha Bloomberg",
          series: Object.keys(curvaDi).map((r, i) => ({ nome: `${r} (${dataBR(curvaDi[r].data)})`, valores: (curvaDi[r].pre || []).filter((p) => p.anos <= 11).map((p) => [p.anos, p.taxa]),
            tipo: "line", cor: PALETA_DATAS[i % PALETA_DATAS.length], tracejado: i > 0 })) },
        { t: "Taxa de juros real no Brasil (%)", largo: true,
          nota: `${fonte("SGS_4189", "FOCUS_IPCA_12M", "IPCA_IPCA_12M")} · ex-ante: Selic sobre o IPCA esperado; ex-post: sobre o IPCA em 12 meses${S.BM12_IPCAEXP612 ? "" : " · expectativa de 6 meses indisponível (Ipeadata)"}`,
          series: [linha("Ex-ante (expectativa 12 meses)", jurosReal(P("FOCUS_IPCA_12M")), COR.azul),
            ...(S.BM12_IPCAEXP612 ? [linha("Ex-ante (expectativa 6 meses)", jurosReal(P("BM12_IPCAEXP612")), COR.roxo)] : []),
            linha("Ex-post (inflação efetiva)", jurosReal(ipca12), COR.ambar)] },
        { t: "Taxas nominais (prefixadas) por vencimento (%)", largo: true, nota: notaEttj,
          series: [[252, "1 ano"], [504, "2 anos"], [1260, "5 anos"], [2268, "9 anos"]].map(([du, n], i) => linha(comUltimo(n, ettj("PRE", du)), P(ettj("PRE", du)), CORES[i])) },
        { t: "Taxas reais (IPCA+) por vencimento (%)", largo: true, nota: notaEttj + semCurta,
          series: vertReal.map(([du, n], i) => linha(comUltimo(n, ettj("IPCA", du)), P(ettj("IPCA", du)), CORES[i])) },
        banco
          ? { t: "Inclinação da curva real (p.p.)", nota: `${notaEttj} · cada vértice menos o de 1 ano`,
            series: [[504, "2 anos"], [1260, "5 anos"], [2520, "10 anos"]].map(([du, n], i) => linha(`${n} − 1 ano`, combinar((a, b) => a - b, P(ettj("IPCA", du)), P(ettj("IPCA", 252))), CORES[i])) }
          : { t: "Inclinação da curva real (p.p.)", nota: `${td} · no Power BI: 2, 5 e 10 anos menos 1 ano; aqui 9 e 10 anos menos 5 anos (sem NTN-B curta)`,
            series: [linha("9 anos − 5 anos", combinar((a, b) => a - b, P("TD_IPCA_2268"), P("TD_IPCA_1260")), COR.ambar),
              linha("10 anos − 5 anos", combinar((a, b) => a - b, P("TD_IPCA_2520"), P("TD_IPCA_1260")), COR.azul)] },
        { t: "Inclinação da curva prefixada (p.p.)", nota: `${notaEttj} · cada vértice menos o de 1 ano`,
          series: [[504, "2 anos"], [1260, "5 anos"], [2268, "9 anos"]].map(([du, n], i) => linha(`${n} − 1 ano`, combinar((a, b) => a - b, P(ettj("PRE", du)), P(ettj("PRE", 252))), CORES[i])) },
        { t: "Inflação implícita por vencimento (%)", nota: notaEttj + semCurta,
          series: vertImpl.map(([du, n], i) => linha(comUltimo(n, ettj("IMPLICITA", du)), P(ettj("IMPLICITA", du)), CORES[i])) },
      ],
      credito: [
        // IDEX-CDI e IDEX-Infra (JGP) do DB_Wealth, os mesmos do Power BI; senão, a mediana das debêntures da ANBIMA
        ...(S.IDEX_CDI_SPREAD ? [
          { t: "IDEX-CDI — mediana do spread (% a.a. sobre o CDI)", nota: `${fonte("IDEX_CDI_SPREAD")} · mediana mensal do spread diário do índice · a mesma série do Power BI`,
            series: [linha("IDEX-CDI", P("IDEX_CDI_SPREAD"), COR.azul), linha("Sem Raízen e Light", P("IDEX_CDI_SPREAD_EX"), COR.ambar, { tracejado: true })] },
          { t: "IDEX-CDI — mediana da duration (anos)", eixo: "numero", nota: fonte("IDEX_CDI_DURATION"), series: [barra("Duration", P("IDEX_CDI_DURATION"), COR.ambar)] },
          { t: "IDEX-Infra — mediana do spread (bps sobre a NTN-B)", eixo: "numero", nota: `${fonte("IDEX_INFRA_SPREAD")} · mediana mensal do spread diário do índice · a mesma série do Power BI`,
            series: [linha("IDEX-Infra", P("IDEX_INFRA_SPREAD"), COR.azul), linha("Sem Raízen e Light", P("IDEX_INFRA_SPREAD_EX"), COR.ambar, { tracejado: true }),
              ...nivel(0, "NTN-B", P("IDEX_INFRA_SPREAD"))] },
          { t: "IDEX-Infra — mediana da duration (anos)", eixo: "numero", nota: fonte("IDEX_INFRA_DURATION"), series: [barra("Duration", P("IDEX_INFRA_DURATION"), COR.ambar)] },
        ] : S.DEB_CDI_SPREAD ? [
          { t: "Spread das debêntures DI+ — mediana (% a.a. sobre o CDI)", nota: `${notaDeb} · no Power BI: IDEX-CDI (JGP), que pondera por valor de mercado e escolhe os papéis com critérios próprios: o nível da mediana fica abaixo do IDEX`,
            series: [linha("Mediana", P("DEB_CDI_SPREAD"), COR.azul), linha("Mediana sem Raízen e Light", P("DEB_CDI_SPREAD_EX"), COR.ambar, { tracejado: true })] },
          { t: "Duration das debêntures DI+ — mediana (anos)", eixo: "numero", nota: notaDeb, series: [barra("Duration", P("DEB_CDI_DURATION"), COR.ambar)] },
          { t: "Spread das debêntures de infraestrutura — mediana (bps sobre a NTN-B)", eixo: "numero",
            nota: `${notaDeb} · incentivadas (Lei 12.431), taxa indicativa menos a da NTN-B de referência; por serem isentas de IR, podem ficar abaixo da NTN-B · no Power BI: IDEX-Infra (JGP)`,
            series: [linha("Mediana", P("DEB_INFRA_SPREAD"), COR.azul), linha("Mediana sem Raízen e Light", P("DEB_INFRA_SPREAD_EX"), COR.ambar, { tracejado: true }),
              ...nivel(0, "NTN-B", P("DEB_INFRA_SPREAD"))] },
          { t: "Duration das debêntures de infraestrutura — mediana (anos)", eixo: "numero", nota: notaDeb, series: [barra("Duration", P("DEB_INFRA_DURATION"), COR.ambar)] },
        ] : [pendente("Spread e duration das debêntures (IDEX-CDI e IDEX-Infra, JGP)", "Vem do banco de dados da 4UM (debêntures da ANBIMA), que ainda não foi exportado para o painel.")]),
        { t: "Indicador de custo do crédito — ICC (% a.a.)", nota: fonte("SGS_25351", "SGS_25352", "SGS_25353"),
          series: [linha("ICC PF", P("SGS_25353"), COR.ambar), linha("ICC PJ", P("SGS_25352"), COR.roxo), linha("ICC total", P("SGS_25351"), COR.azul)] },
        { t: "Comprometimento de renda das famílias (%)", nota: fonte("SGS_29034"), series: [linha("Comprometimento", P("SGS_29034"), COR.azul)] },
        { t: "Inadimplência da carteira com recursos livres (%)", nota: fonte("SGS_21085", "SGS_21086", "SGS_21112"),
          series: [linha("PJ", P("SGS_21086"), COR.roxo), linha("Total", P("SGS_21085"), COR.azul), linha("PF", P("SGS_21112"), COR.ambar)] },
        { t: "Prazo médio das concessões de crédito (meses)", eixo: "numero", nota: fonte("SGS_20853", "SGS_20854"),
          series: [linha("PJ", P("SGS_20853"), COR.roxo), linha("PF", P("SGS_20854"), COR.ambar)] },
        { t: "Concessões de crédito com recursos livres (R$ milhões)", eixo: "numero", nota: fonte("SGS_20662", "SGS_20635"),
          series: [linha("PF", P("SGS_20662"), COR.ambar), linha("PJ", P("SGS_20635"), COR.roxo)] },
        { t: "Spread médio das operações de crédito (p.p.)", nota: fonte("SGS_20785", "SGS_20784"),
          series: [linha("PF", P("SGS_20785"), COR.ambar), linha("PJ", P("SGS_20784"), COR.roxo)] },
        { t: "Financiamento das empresas por instrumento — variação em 12 meses (%)", nota: fonte("SGS_28847", "SGS_28851"),
          series: [linha("Mercado de crédito", yoy("SGS_28847"), COR.azul), linha("Mercado de capitais", yoy("SGS_28851"), COR.ambar)] },
        { t: "Financiamento do governo: mercado de crédito e de capitais — variação em 12 meses (%)", nota: fonte("SGS_28197", "SGS_28198"),
          series: [linha("Mercado de crédito", yoy("SGS_28197"), COR.azul), linha("Mercado de capitais", yoy("SGS_28198"), COR.ambar)] },
      ],
      fiscal: [
        { t: "Resultado nominal x juros nominais (% do PIB, 12 meses)", nota: `${fonte("SGS_5727", "SGS_5760")} · sinal trocado: positivo = superávit`,
          series: [linha("Resultado nominal", nfsp("5727"), COR.azul), linha("Juros nominais", nfsp("5760"), COR.vermelho)] },
        { t: "Resultado primário (nominal − juros, % do PIB, 12 meses)", nota: fonte("SGS_5727", "SGS_5760"),
          series: [barra("Primário", combinar((a, b) => a - b, nfsp("5727"), nfsp("5760")), COR.ambar)] },
        { t: "Decomposição do resultado nominal (% do PIB, 12 meses)", largo: true, dir: "pctPronto", nota: fonte("SGS_5718", "SGS_5719", "SGS_5720", "SGS_5723"),
          series: [barra("Banco Central", nfsp("5719"), CORES[1], { pilha: "n" }), barra("Regionais", nfsp("5720"), CORES[2], { pilha: "n" }),
            barra("Estatais", nfsp("5723"), CORES[3], { pilha: "n" }), barra("Governo Federal", nfsp("5718"), CORES[4], { pilha: "n" }),
            linha("Resultado nominal", nfsp("5727"), COR.azul, { eixo: "dir" })] },
        { t: "Decomposição dos juros nominais (% do PIB, 12 meses)", largo: true, dir: "pctPronto", nota: fonte("SGS_5751", "SGS_5752", "SGS_5753", "SGS_5756"),
          series: [barra("Banco Central", nfsp("5752"), CORES[1], { pilha: "j" }), barra("Regionais", nfsp("5753"), CORES[2], { pilha: "j" }),
            barra("Estatais", nfsp("5756"), CORES[3], { pilha: "j" }), barra("Governo Federal", nfsp("5751"), CORES[4], { pilha: "j" }),
            linha("Juros nominais", nfsp("5760"), COR.azul, { eixo: "dir" })] },
        { t: "Composição da dívida mobiliária federal por indexador (%)", largo: true, nota: fonte("SGS_4177", "SGS_12001"),
          series: indexadores.map(([n, k], i) => linha(n, P(`SGS_${k}`), CORES[i % CORES.length], { area: true, pilha: "d" })) },
        { t: "Dívida bruta e líquida (% do PIB) e projeção do Focus", nota: `${fonte("SGS_13762", "SGS_4513", "FOCUS_DBGG_2027")} · tracejado: mediana do Focus para o fim de cada ano`,
          series: [linha("Dívida bruta", P("SGS_13762"), COR.azul), linha("Dívida líquida", P("SGS_4513"), COR.ambar),
            linha("Dívida bruta (Focus)", focusProj("SGS_13762", "DBGG"), COR.azul, { tracejado: true }), linha("Dívida líquida (Focus)", focusProj("SGS_4513", "DLSP"), COR.ambar, { tracejado: true })] },
        { t: `Composição da dívida por indexador — ${ultimoDe("SGS_4177").data ? mesAno(ultimoDe("SGS_4177").data) : ""} (%)`, categorias: indexadores.map(([n]) => n), nota: fonte("SGS_4177"),
          series: [barra("Participação", indexadores.map(([, k]) => ultimoDe(`SGS_${k}`).valor), COR.ambar)] },
        { t: "Prazo médio e duration da dívida pública federal (anos)", eixo: "numero", nota: fonte("SGS_10619", "SGS_10620"),
          series: [linha("Duration", escalar(P("SGS_10620"), 1 / 12), COR.azul), linha("Prazo médio", escalar(P("SGS_10619"), 1 / 12), COR.ambar)] },
        S.QPC_PIOROU
          ? { t: "Questionário Pré-Copom: avaliação do fiscal (% das respostas)", nota: `${fonte("QPC_PIOROU")} · percepção do fiscal desde a reunião anterior · ${ultimoDe("QPC_N").valor ?? "—"} respostas na última pesquisa`,
            series: [barra("Melhorou", P("QPC_MELHOROU"), COR.verde, { pilha: "q" }), barra("Sem mudança", P("QPC_SEM_MELHORA"), COR.cinza, { pilha: "q" }),
              barra("Piorou", P("QPC_PIOROU"), COR.vermelho, { pilha: "q" })] }
          : pendente("Questionário Pré-Copom: avaliação do fiscal", "Sem dado estruturado: o Banco Central publica os resultados só em PDF, uma vez por reunião (na base interna vem de um processo próprio)."),
      ],
    },
  };
}

/* ============ Eleições 2026 (Onshore · Notícias e agenda) ============ */
// A aba só existe em ano eleitoral (o pipeline marca "ativo" pelo calendário do TSE); depois das eleições some sozinha
let ELEICOES_ATIVAS = null;
async function eleicoesAtivas() {
  if (ELEICOES_ATIVAS === null) ELEICOES_ATIVAS = await dados("dados/eleicoes.json").then((e) => (e.ativo ? e : false)).catch(() => false);
  return ELEICOES_ATIVAS;
}
// Abas do Consolidado (Todas, Brasil, Mundo); dentro de Brasil, as abas de antes: Notícias e agenda e Eleições (quando ativas)
const abasNoticias = (ativa, el) => {
  const lado = ativa === "eleicoes" ? "brasil" : ativa;
  const topo = `<div class="abas">${[["", "Todas"], ["brasil", "Brasil"], ["mundo", "Mundo"]]
    .map(([k, n]) => `<a href="#/cons/noticias${k ? `/${k}` : ""}" class="${k === lado ? "ativo" : ""}">${n}</a>`).join("")}</div>`;
  // Notícias e Agenda numa linha só de abas (no Brasil, junto com Eleições quando ativas); a aba escolhida fica guardada no navegador
  const guardar = (k) => `try{localStorage.setItem('aba-noticias-agenda','${k}')}catch(e){}`;
  const na = [["noticias", "Notícias"], ["agenda", "Agenda"]].map(([k, n]) => `<a href="#/cons/noticias${lado ? `/${lado}` : ""}" data-k="${k}" onclick="${guardar(k)}">${n}</a>`).join("");
  const eleicoes = lado === "brasil" && el ? `<a href="#/cons/noticias/eleicoes" class="${ativa === "eleicoes" ? "ativo" : ""}">Eleições ${el.ano}</a>` : "";
  return `${topo}<div class="abas" id="abas-not-ag">${na}${eleicoes}</div>`;
};

async function paginaEleicoes() {
  const el = await eleicoesAtivas();
  if (!el) { location.replace("#/cons/noticias/brasil"); return; }
  const [t1, t2] = el.turnos;
  if (!t1.candidatos.length) {  // ano eleitoral, antes da votação: só as datas
    app.innerHTML = `<div class="cabecalho"><div><h1>Eleições ${el.ano} · Presidente</h1></div></div>${abasNoticias("eleicoes", el)}
      <div class="painel" data-info="eleicoes"><h2>Aguardando a votação</h2><p>1º turno em <b>${dataBR(t1.data)}</b>${t2 ? ` · 2º turno (se houver) em <b>${dataBR(t2.data)}</b>` : ""}.
        Os resultados oficiais do TSE aparecem aqui assim que a apuração começar.</p><div class="nota">Fonte: TSE — Divulgação de Resultados.</div></div>`;
    return;
  }
  const t2apurado = Boolean(t2 && t2.apurado_pct > 0 && t2.candidatos.length);
  const atual = t2apurado ? t2 : t1;
  const cores = [COR.azul, COR.vermelho, COR.verde, COR.roxo, COR.ciano, COR.ambar, COR.cinza];
  const corDe = {};
  t1.candidatos.forEach((c, i) => (corDe[c.nome] = cores[i] || COR.cinza));
  const tabela = (t) => `<table class="tabela"><tr><th>Candidato</th><th style="text-align:left">Partido / coligação</th><th>Votos</th><th>% válidos</th><th>Situação</th></tr>
    ${t.candidatos.map((c) => `<tr><td><span style="color:${corDe[c.nome] || COR.cinza}">●</span> ${esc(c.nome)} <span class="sub">${esc(c.numero)}</span></td>
      <td style="text-align:left;white-space:normal">${esc(c.partido)}${c.coligacao ? ` <span class="sub">· ${esc(c.coligacao)}</span>` : ""}</td>
      <td>${c.votos.toLocaleString("pt-BR")}</td><td><b>${num(c.pct, 2)}%</b></td><td class="sub">${esc(c.situacao)}</td></tr>`).join("")}</table>`;
  const ufs = Object.entries(atual.por_uf || {});
  app.innerHTML = `
    <div class="cabecalho"><div><h1>Eleições ${el.ano} · Presidente</h1><div class="sub">Resultado oficial do TSE · 1º turno em ${dataBR(t1.data)}${t2 ? ` · 2º turno em ${dataBR(t2.data)}` : ""}
      · atualizado pelo TSE em ${esc(atual.atualizado_tse || "—")} · esta aba fica até ${dataBR(el.ate)}</div></div></div>
    ${abasNoticias("eleicoes", el)}
    <div class="grade-cartoes">
      ${cartao(t2apurado ? "2º turno apurado" : "1º turno apurado", `${num(atual.apurado_pct, 2)}%`, `${atual.turno}º turno · ${dataBR(atual.data)}`)}
      ${cartao("Comparecimento", `${num(atual.comparecimento_pct, 2)}%`, `${atual.eleitores.toLocaleString("pt-BR")} eleitores`)}
      ${cartao("Abstenção", `${num(atual.abstencao_pct, 2)}%`, "")}
      ${cartao("Brancos / nulos", `${num(atual.brancos_pct, 2)}% / ${num(atual.nulos_pct, 2)}%`, "do total de votos")}
      ${t2 && !t2apurado ? cartao("2º turno", dataBR(t2.data), t2.candidatos.map((c) => c.nome).join(" x ")) : ""}
    </div>
    <div class="grade">
      ${t2apurado ? `<div class="painel" data-info="eleicoes"><h2>2º turno — votos válidos</h2><div class="grafico" id="ge-t2"></div></div>` : ""}
      <div class="painel" data-info="eleicoes"><h2>1º turno — votos válidos</h2><div class="grafico" id="ge-t1"></div></div>
      <div class="painel" data-info="eleicoes"><h2>${t2apurado ? "2º turno" : "1º turno"} — candidatos</h2><div class="rolagem">${tabela(atual)}</div></div>
      ${t2apurado ? `<div class="painel" data-info="eleicoes"><h2>1º turno — candidatos</h2><div class="rolagem">${tabela(t1)}</div></div>` : ""}
      ${ufs.length ? `<div class="painel largo" data-info="eleicoes" id="pe-mapa"><h2>${esc(nomeCurto(atual.candidatos[0].nome))} x ${esc(nomeCurto(atual.candidatos[1].nome))} por estado</h2>
        <div class="controles-mapa"></div><div class="grafico mapa-brasil" id="ge-mapa"></div>
        <div class="nota">Cor pela diferença entre os dois em pontos percentuais dos votos válidos de cada estado · passe o mouse sobre um estado para ver os números</div></div>` : ""}
      <div class="painel largo" data-info="eleicoes"><h2>Resultado por estado — ${atual.turno}º turno</h2><div class="rolagem"><table class="tabela">
        <tr><th>UF</th><th style="text-align:left">Mais votado</th><th>%</th><th style="text-align:left">Segundo</th><th>%</th><th>Diferença</th></tr>
        ${ufs.map(([uf, [a, b]]) => `<tr><td>${uf}</td><td style="text-align:left"><span style="color:${corDe[a.nome] || COR.cinza}">●</span> ${esc(a.nome)}</td><td>${num(a.pct, 2)}%</td>
          <td style="text-align:left" class="sub">${b ? esc(b.nome) : "—"}</td><td class="sub">${b ? `${num(b.pct, 2)}%` : "—"}</td><td>${b ? `${num(a.pct - b.pct, 2)} p.p.` : "—"}</td></tr>`).join("")}
      </table></div></div>
    </div>
    <div class="nota secao">Fonte: TSE — Divulgação de Resultados (arquivos públicos de resultados.tse.jus.br). Percentuais sobre os votos válidos
      (sem brancos e nulos). No dia do 2º turno a atualização diária traz o resultado na manhã seguinte.</div>`;
  const barras = (id, t) => grafico(document.getElementById(id), { rotulos: t.candidatos.map((c) => c.nome), eixoEsq: "pctPronto", janela: 20,
    series: [{ nome: "% dos votos válidos", valores: t.candidatos.map((c) => c.pct), cor: COR.ambar }] });
  barras("ge-t1", t1);
  if (t2apurado) barras("ge-t2", t2);
  if (ufs.length) mapaEleicoes(document.getElementById("pe-mapa"), [t2apurado ? t2 : null, t1].filter(Boolean), atual.candidatos.slice(0, 2), corDe);
}

// Mapa dos estados (malha do IBGE, cada UF com a sigla como nome): diferença entre os dois primeiros do turno mais recente, com seletor de turno
const UFS_NOMES = { AC: "Acre", AL: "Alagoas", AM: "Amazonas", AP: "Amapá", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo",
  GO: "Goiás", MA: "Maranhão", MG: "Minas Gerais", MS: "Mato Grosso do Sul", MT: "Mato Grosso", PA: "Pará", PB: "Paraíba", PE: "Pernambuco", PI: "Piauí",
  PR: "Paraná", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RO: "Rondônia", RR: "Roraima", RS: "Rio Grande do Sul", SC: "Santa Catarina",
  SE: "Sergipe", SP: "São Paulo", TO: "Tocantins" };
// mistura a cor (#RRGGBB) com branco na proporção f
const clarear = (hex, f) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - f) + 255 * f).toString(16).padStart(2, "0")).join("")}`;
const nomeCurto = (nome) => nome.split(" ").map((p) => p[0] + p.slice(1).toLowerCase()).join(" ");
let MAPA_BRASIL = null;
function carregarMapaBrasil() {
  if (!MAPA_BRASIL) {
    MAPA_BRASIL = fetch("assets/mapa-brasil.json").then((r) => { if (!r.ok) throw new Error(`mapa: HTTP ${r.status}`); return r.json(); })
      .then((geo) => { echarts.registerMap("brasil", geo); });
    MAPA_BRASIL.catch(() => { MAPA_BRASIL = null; });
  }
  return MAPA_BRASIL;
}
async function mapaEleicoes(painel, turnos, [a, b], corDe) {
  const el = painel.querySelector(".grafico");
  try { await carregarMapaBrasil(); } catch (_) { el.innerHTML = `<p class="sub">Mapa indisponível.</p>`; return; }
  let ti = 0;
  const desenhar = () => {
    const t = turnos[ti];
    // valor = % do primeiro − % do segundo (positivo: estado do primeiro)
    const pcts = Object.fromEntries(Object.entries(t.por_uf).map(([uf, cs]) => [uf, Object.fromEntries(cs.map((c) => [c.nome, c.pct]))]));
    const dados = Object.entries(pcts).filter(([, p]) => p[a.nome] != null && p[b.nome] != null).map(([uf, p]) => ({ name: uf, value: Math.round((p[a.nome] - p[b.nome]) * 100) / 100 }));
    const ganhou = dados.filter((d) => d.value > 0).length;
    const m = Math.ceil(Math.max(...dados.map((d) => Math.abs(d.value)), 10) / 10) * 10;
    const ca = corDe[a.nome] || COR.verde, cb = corDe[b.nome] || COR.azul;
    painel.querySelector(".controles-mapa").innerHTML = `${turnos.length > 1 ? `<div class="seletor">${turnos.map((x, i) =>
      `<button data-i="${i}" class="${i === ti ? "ativo" : ""}">${x.turno}º turno</button>`).join("")}</div>` : ""}
      <span><span style="color:${ca}">●</span> ${esc(nomeCurto(a.nome))} à frente em <b>${ganhou}</b> estados ·
        <span style="color:${cb}">●</span> ${esc(nomeCurto(b.nome))} em <b>${dados.length - ganhou}</b></span>`;
    const velho = echarts.getInstanceByDom(el); if (velho) { graficos.splice(graficos.indexOf(velho), 1); velho.dispose(); }
    const g = echarts.init(el, null, { renderer: "canvas" });
    graficos.push(g);
    const linha = (c, uf) => `<span style="color:${corDe[c.nome] || COR.cinza}">●</span> ${esc(nomeCurto(c.nome))}: <b>${pcts[uf][c.nome] == null ? "—" : `${num(pcts[uf][c.nome], 2)}%`}</b>`;
    g.setOption({
      backgroundColor: "transparent", textStyle: { fontFamily: "Montserrat" },
      tooltip: { trigger: "item", backgroundColor: "#1E211B", borderColor: COR.borda, textStyle: { color: "#EDEFE9", fontSize: 12 },
        formatter: (p) => (pcts[p.name] ? `<b>${esc(UFS_NOMES[p.name] || p.name)}</b> · ${t.turno}º turno<br>${linha(a, p.name)}<br>${linha(b, p.name)}`
          + (p.value != null && !Number.isNaN(p.value) ? `<br><span style="color:${COR.eixo}">Diferença: ${num(Math.abs(p.value), 2)} p.p. para ${esc(nomeCurto((p.value >= 0 ? a : b).nome))}</span>` : "")
          : esc(p.name)) },
      visualMap: { type: "continuous", min: -m, max: m, calculable: true, orient: "horizontal", left: "center", bottom: 0, itemWidth: 12,
        itemHeight: Math.max(80, Math.min(220, el.clientWidth - 220)),
        text: [nomeCurto(a.nome), nomeCurto(b.nome)], textStyle: { color: COR.eixo, fontSize: 11 },
        formatter: (v) => `${num(Math.abs(v), 0)} p.p.`,
        inRange: { color: [cb, clarear(cb, 0.35), "#2A2D28", clarear(ca, 0.35), ca] } },
      series: [{ type: "map", map: "brasil", name: `${nomeCurto(a.nome)} − ${nomeCurto(b.nome)} (p.p., ${t.turno}º turno)`, roam: true, scaleLimit: { min: 1, max: 8 }, top: 10, bottom: 50, nameProperty: "name",
        itemStyle: { areaColor: "#24271F", borderColor: "#111310", borderWidth: 0.8 },
        label: { show: true, fontSize: 9, fontWeight: 600, color: "#EDEFE9", textBorderColor: "rgba(17,19,16,.85)", textBorderWidth: 2 },
        emphasis: { label: { show: true }, itemStyle: { areaColor: "#8CC63F" } }, select: { disabled: true }, data: dados }],
    });
  };
  painel.querySelector(".controles-mapa").addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-i]"); if (!btn) return;
    ti = Number(btn.dataset.i);
    desenhar();
  });
  desenhar();
}

/* ============ Calendário de resultados (Empresas · Informações) ============ */
function tabelaCalendario(cal, maximo = 400) {
  if (!cal || !cal.empresas) return `<p class="sub">Calendário indisponível.</p>`;
  const tri = (iso) => { const m = Number(iso.slice(5, 7)); return `${Math.ceil(m / 3)}º tri/${iso.slice(2, 4)}`; };
  return `<div class="rolagem rolagem-y"><table class="tabela"><tr><th>Data</th><th>Empresa</th><th>Período</th><th>Doc.</th>
    <th>Ano anterior</th><th>Prazo legal</th></tr>
    ${cal.empresas.slice(0, maximo).map((l) => `<tr class="clicavel" onclick="location.hash='#/on/empresa/${esc(l.id)}'">
      <td>${l.atrasado ? `<span class="neg">atrasado</span>` : l.data_estimada ? `${dataBR(l.data_estimada)} <span class="sub">est.</span>` : `<span class="sub">até ${dataBR(l.prazo_legal)}</span>`}</td>
      <td>${esc(l.id)} <span class="sub">${esc(l.nome.slice(0, 26))}</span></td><td>${tri(l.proximo_periodo)}</td><td class="sub">${l.documento}</td>
      <td class="sub">${l.base_ano_anterior ? dataBR(l.base_ano_anterior) : "—"}</td><td class="sub">${dataBR(l.prazo_legal)}</td></tr>`).join("")}</table></div>`;
}

/* ============ Instituições financeiras (IF.data do Banco Central) ============ */
const SEGMENTOS = {
  S1: "S1 — porte igual ou maior que 10% do PIB ou atuação internacional relevante",
  S2: "S2 — porte entre 1% e 10% do PIB", S3: "S3 — porte entre 0,1% e 1% do PIB", S4: "S4 — porte menor que 0,1% do PIB",
  S5: "S5 — perfil de risco simplificado", "": "Sem segmento prudencial informado",
};
const TIPOS_IF = { bancos: ["B1", "B2", "B4"], cooperativas: ["B3S", "B3C"], nao_bancarias: ["N1", "N2"], pagamento: ["N4"] };
const TIPO_CURTO = { B1: "Banco comercial/múltiplo", B2: "Banco múltiplo/investimento", B4: "Banco de desenvolvimento",
  N1: "Não bancária de crédito", N2: "Mercado de capitais", N4: "Instituição de pagamento", B3S: "Cooperativa de crédito", B3C: "Central de cooperativas" };
const triIF = (iso) => `${Math.ceil(Number(iso.slice(5, 7)) / 3)}T${iso.slice(2, 4)}`;

async function abaFinanceiras(cab, abas) {
  const b = await dados("dados/bancos.json").catch(() => null);
  if (!b) { app.innerHTML = `${cab}${abas}<p class="erro">Dados do IF.data indisponíveis.</p>`; return; }
  let tipo = "bancos", busca = "";
  app.innerHTML = `${cab}${abas}
    <div class="cabecalho"><div class="sub">${b.instituicoes.length} instituições do IF.data · data-base ${dataBR(b.data_base)} · por segmento prudencial (S1 a S5)
      e, dentro de cada um, do maior para o menor ativo · clique para abrir</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <div class="seletor" id="tipo-if">${[["bancos", "Bancos"], ["cooperativas", "Cooperativas"], ["nao_bancarias", "Não bancárias"], ["pagamento", "Pagamento"], ["todas", "Todas"]]
          .map(([k, r]) => `<button data-k="${k}" class="${k === tipo ? "ativo" : ""}">${r}</button>`).join("")}</div>
        <input class="filtro" id="busca-if" placeholder="buscar instituição ou ticker" style="max-width:240px"></div></div>
    <div class="painel aviso-4966" data-info="ifdata_4966" style="margin-bottom:10px"><h2>Mudança no IF.data em 2025 (Resolução CMN 4.966)</h2>
      <p class="sub" style="margin:0">O detalhe das demonstrações e das carteiras começa no 1º tri de 2025, quando entraram as novas regras contábeis dos bancos.
        Clique em ⓘ para entender o que mudou.</p></div>
    <div class="painel" data-info="ifdata"><h2>Instituições financeiras</h2><div class="rolagem" id="tab-if"></div>
      <div class="nota">Fonte: Banco Central — IF.data (conglomerado prudencial ou instituição independente). ROE = lucro dos últimos 12 meses ÷ PL;
        inadimplência = carteira inadimplente ÷ carteira total.</div></div>`;
  const desenhar = () => {
    const q = busca.trim().toUpperCase();
    const lista = b.instituicoes.filter((i) => (tipo === "todas" || TIPOS_IF[tipo].includes(i.tipo_cod))
      && (!q || i.nome.toUpperCase().includes(q) || (i.ticker || "").includes(q)));
    let seg = null;
    const linhas = lista.map((i) => {
      const cab = i.segmento !== seg ? `<tr><th colspan="11" style="text-align:left;color:var(--ambar);padding-top:12px">${esc(SEGMENTOS[(seg = i.segmento) || ""] || i.segmento)}</th></tr>` : "";
      return `${cab}<tr class="clicavel" onclick="location.hash='#/on/banco/${esc(i.id)}'">
        <td>${esc(i.nome.replace(/ - PRUDENCIAL$/, ""))}${i.ticker ? `<span class="etiqueta">${esc(i.ticker)}</span>` : ""}${i.fonte === "CVM" ? `<span class="etiqueta" title="Fora do IF.data: dados da CVM">CVM</span>` : ""}</td>
        <td class="sub">${esc(TIPO_CURTO[i.tipo_cod] || i.tipo_cod || "")}${i.segmento_calculado ? ' <span class="etiqueta" title="Segmento em branco no cadastro do BC: calculado pelo site pela regra da Res. 4.553">seg. calculado</span>' : ""}</td><td class="sub">${esc(i.controle || "")}</td><td class="sub">${esc(i.uf || "")}</td>
        <td>${reais(i.ativo)}</td><td>${reais(i.carteira)}</td><td>${reais(i.pl)}</td><td class="${classeSinal(i.lucro_12m)}">${reais(i.lucro_12m)}</td>
        <td>${pct(i.roe)}</td><td>${pct(i.basileia)}</td><td>${pct(i.inadimplencia, 2)}</td></tr>`;
    }).join("");
    document.getElementById("tab-if").innerHTML = `<table class="tabela"><thead><tr><th>Instituição</th><th style="text-align:left">Tipo</th><th style="text-align:left">Controle</th>
      <th>UF</th><th>Ativo total</th><th>Carteira</th><th>PL</th><th>Lucro 12m</th><th>ROE</th><th>Basileia</th><th>Inadimplência</th></tr></thead>
      <tbody>${linhas || `<tr><td colspan="11" class="sub">Nenhuma instituição.</td></tr>`}</tbody></table>`;
  };
  document.getElementById("tipo-if").addEventListener("click", (ev) => {
    const x = ev.target.closest("button"); if (!x) return;
    tipo = x.dataset.k;
    document.querySelectorAll("#tipo-if button").forEach((y) => y.classList.toggle("ativo", y === x));
    desenhar();
  });
  document.getElementById("busca-if").addEventListener("input", (ev) => { busca = ev.target.value; desenhar(); });
  desenhar();
}

// ---------- página de um banco ----------
const ABAS_BANCO = [["perfil", "Perfil"], ["capital", "Capital"], ["dfs", "DFs"], ["carteira_resumo", "Carteira — resumo"], ["carteira_total", "Carteira — total"]];
let ABA_BANCO = "perfil";
let PERIODO_DF = { tipo: "trimestre", fim: null };

// períodos disponíveis de cada tipo: [{rotulo, idx: índices dos trimestres que compõem o período}]
function periodosDF(trimestres, tipo) {
  const n = trimestres.length, saida = [];
  const mes = (i) => Number(trimestres[i].slice(5, 7)), ano = (i) => trimestres[i].slice(0, 4);
  for (let i = 0; i < n; i++) {
    if (tipo === "trimestre") saida.push({ rotulo: triIF(trimestres[i]), idx: [i] });
    else if (tipo === "semestre" && (mes(i) === 6 || mes(i) === 12) && i >= 1 && ano(i - 1) === ano(i)) saida.push({ rotulo: `${mes(i) === 6 ? 1 : 2}S${ano(i).slice(2)}`, idx: [i - 1, i] });
    else if (tipo === "anual" && mes(i) === 12 && i >= 3 && ano(i - 3) === ano(i)) saida.push({ rotulo: ano(i), idx: [i - 3, i - 2, i - 1, i] });
    else if (tipo === "ltm" && i >= 3) saida.push({ rotulo: `LTM ${triIF(trimestres[i])}`, idx: [i - 3, i - 2, i - 1, i] });
  }
  return saida;
}

// Contas abertas em cada tabela das DFs dos bancos (índice da linha; "*" = todas, botão Expandir). Abrem nas linhas principais.
const DF_ABERTAS = { ativo: new Set(), passivo: new Set(), dre: new Set() };

function tabelaDF(linhas, periodos, fluxo, baseK, escala, nome) {
  // fluxo (DRE): soma dos trimestres; estoque (balanço): saldo do último trimestre do período
  // Árvore: a conta-mãe de uma linha é a anterior mais próxima com um nível a menos (níveis negativos = totais, sempre à vista)
  const pais = linhas.map((l, i) => {
    if (l.n <= 0) return -1;
    for (let j = i - 1; j >= 0; j--) { if (linhas[j].n === l.n - 1) return j; if (linhas[j].n < l.n - 1) return -1; }
    return -1;
  });
  const temFilhos = new Set(pais.filter((x) => x >= 0));
  const abertas = (nome && DF_ABERTAS[nome]) || null;
  const aberta = (i) => !abertas || abertas.has("*") || abertas.has(i);
  const visivel = (i) => { for (let p = pais[i]; p >= 0; p = pais[p]) if (!aberta(p)) return false; return true; };
  const valor = (l, p) => {
    if (!fluxo) return l.v[p.idx[p.idx.length - 1]];
    const xs = p.idx.map((i) => l.v[i]);
    return xs.some((x) => x == null) ? null : xs.reduce((a, b) => a + b, 0);
  };
  const base = linhas.find((l) => l.k === baseK);
  const fmt = (v) => (v == null ? "—" : num(v / escala, 0));
  return `<table class="tabela tabela-df"><tr><th></th>${periodos.map((p) => `<th>${p.rotulo}</th><th class="sub">(%)</th>`).join("")}<th>∆P (%)</th></tr>
    ${linhas.map((l, i) => {
      if (!visivel(i)) return "";
      const vs = periodos.map((p) => valor(l, p)), bs = periodos.map((p) => (base ? valor(base, p) : null));
      const ini = vs[0], fim = vs[vs.length - 1];
      const delta = ini != null && fim != null && ini !== 0 && periodos.length > 1 ? (fim - ini) / Math.abs(ini) : null;
      const estilo = l.n < 0 ? "font-weight:700;color:var(--texto-forte)" : "";
      const rotulo = abertas && temFilhos.has(i)
        ? `<span class="abre-conta" data-df="${nome}" data-i="${i}">${aberta(i) ? "▾" : "▸"} ${esc(l.r)}</span>` : esc(l.r);
      return `<tr><td style="text-align:left;padding-left:${8 + Math.max(l.n, 0) * 14}px;${estilo}">${rotulo}</td>
        ${vs.map((v, j) => `<td style="${estilo}">${fmt(v)}</td><td class="sub">${l.k === baseK || v == null || !bs[j] ? "" : pct(v / bs[j])}</td>`).join("")}
        <td class="${delta == null ? "" : classeSinal(delta)}">${delta == null ? "—" : pct(delta)}</td></tr>`;
    }).join("")}</table>`;
}

function botaoTudoDF(nome) {  // mesmo botão da DRE das empresas: Expandir / Recolher, acima da tabela
  return `<div class="seletor" style="margin:0 0 8px"><button class="df-tudo" data-df="${nome}">${DF_ABERTAS[nome].has("*") ? "Recolher" : "Expandir"}</button></div>`;
}

async function paginaBanco(id) {
  const bk = await dados(`dados/bancos/${id}.json`);
  const tk = bk.ticker;
  const [ficha, negocio, resumoAp, eventos, mercado] = tk ? await Promise.all([
    dados(`dados/fichas/${tk}.json`).catch(() => null), dados(`dados/negocio/${tk}.json`).catch(() => null),
    dados(`dados/resumos/${tk}.json`).catch(() => null), dados(`dados/eventos/${tk}.json`).catch(() => null),
    dados("dados/mercado.json").catch(() => null)]) : [null, null, null, null, null];
  const mk = mercado ? mercado.empresas.find((x) => x.id === tk) || {} : {};
  const cot = mk.papel_referencia && mk.cotacoes ? mk.cotacoes[mk.papel_referencia] : null;
  const soCvm = bk.fonte === "CVM";
  const lista = await dados("dados/bancos.json").catch(() => null);
  const temExcel = Boolean(lista && (lista.instituicoes.find((i) => i.id === id) || {}).excel);
  const T = bk.trimestres, n = T.length - 1;
  const R = bk.resumo;
  const ultimoR = (k) => (R[k] || [])[n];
  const l4 = (R["Lucro Líquido"] || []).slice(-4);
  const lucro12 = l4.length === 4 && l4.every((x) => x != null) ? l4.reduce((a, b) => a + b, 0) : null;
  const cap = (k) => (bk.capital.find((l) => l.k === k) || { v: [] }).v[n];
  // Eventos e notícias logo depois do Perfil (só para bancos listados, que têm documentos na CVM)
  const abasBanco = ABAS_BANCO.filter(([k]) => !(soCvm && k.startsWith("carteira")))
    .flatMap((a) => (a[0] === "perfil" && tk ? [a, ["eventos", "Eventos e notícias"]] : [a]));
  if (!abasBanco.some(([k]) => k === ABA_BANCO)) ABA_BANCO = "perfil";
  const tg = (bk.carteiras["Total Geral"] || [])[n], inad = (bk.carteiras["Inadimplência"] || [])[n];
  app.innerHTML = `
    <div class="cabecalho"><div><h1>${esc(bk.nome.replace(/ - PRUDENCIAL$/, ""))}${bk.ticker ? ` · ${esc(bk.ticker)}` : ""}</h1>
      <div class="sub">${esc(bk.tipo || "")} · ${esc(SEGMENTOS[bk.segmento || ""] || "")}${bk.segmento_calculado ? " (calculado pelo site: em branco no cadastro do BC)" : ""} · ${esc(bk.controle || "")} · ${esc(bk.municipio || "")}/${esc(bk.uf || "")}
        · data-base ${dataBR(T[n])} · fonte: ${soCvm ? "CVM (ITR/DFP)" : "Banco Central (IF.data)"}</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${temExcel ? `<a class="botao" href="downloads/bancos/${esc(bk.id)}.xlsx" download>Baixar Excel (DFs)</a>` : ""}
        <a class="botao" href="#/on/empresas/financeiras">Voltar à lista</a></div></div>
    ${soCvm ? `<div class="aviso">Esta instituição não aparece no IF.data do Banco Central: os números vêm das demonstrações entregues à CVM (ITR/DFP),
      no plano de contas da CVM, e não há dados de capital (Basileia) nem de carteira de crédito.</div>` : ""}
    <div class="grade-cartoes">
      ${cot ? cartao(`Preço ${esc(mk.papel_referencia)}`, `R$ ${num(cot.preco, 2)}`, `<span class="${classeSinal(cot.variacao_dia)}">${num(cot.variacao_dia, 2)}%</span> · ${dataBR(cot.data)}`) : ""}
      ${mk.market_cap ? cartao("Market cap", reais(mk.market_cap), "ações B3 × preço") : ""}
      ${mk.market_cap && ultimoR("Patrimônio Líquido") > 0 ? cartao("P/VP", vezes(mk.market_cap / ultimoR("Patrimônio Líquido")), "market cap ÷ PL") : ""}
      ${mk.market_cap && lucro12 > 0 ? cartao("P/L", vezes(mk.market_cap / lucro12), "market cap ÷ lucro 12m") : ""}
      ${mk.dy_12m != null ? cartao("DY 12m", pct(mk.dy_12m, 2), "proventos B3 ÷ preço") : ""}
      ${cartao("Ativo total", reais(ultimoR("Ativo Total")), triIF(T[n]))}
      ${soCvm ? "" : cartao("Carteira de crédito", reais(ultimoR("Carteira de Crédito")), "")}
      ${soCvm ? "" : cartao("Captações", reais(ultimoR("Captações")), "")}
      ${cartao("Patrimônio líquido", reais(ultimoR("Patrimônio Líquido")), "")}
      ${cartao("Lucro 12 meses", reais(lucro12), "soma dos 4 trimestres")}
      ${cartao("ROE", pct(lucro12 != null && ultimoR("Patrimônio Líquido") > 0 ? lucro12 / ultimoR("Patrimônio Líquido") : null), "lucro 12m ÷ PL")}
      ${soCvm ? "" : cartao("Índice de Basileia", pct(cap("n")), `capital principal ${pct(cap("l"))}`)}
      ${soCvm ? "" : cartao("Inadimplência", pct(tg ? inad / tg : null, 2), "carteira inadimplente ÷ total")}
    </div>
    <div class="abas" id="abas-banco">${abasBanco.map(([k, r]) => `<button data-k="${k}" class="${k === ABA_BANCO ? "ativo" : ""}">${r}</button>`).join("")}</div>
    <div id="aba-banco"></div>`;
  const area = () => document.getElementById("aba-banco");
  const ultimos5 = T.map((_, i) => i).slice(-5);
  const P = (s, datas) => datas.map((d, i) => [d, s[i]]);

  const ABAS = {
    perfil: () => {
      const tabelaInfo = (titulo, linhas, fmt) => `<table class="tabela"><tr><th style="text-align:left">${titulo}</th>${ultimos5.map((i) => `<th>${triIF(T[i])}</th>`).join("")}<th>∆P (%)</th></tr>
        ${linhas.map(([rotulo, vals, indice]) => { const ini = vals[ultimos5[0]], fim = vals[ultimos5[ultimos5.length - 1]];
          const d = ini != null && fim != null && ini !== 0 ? (fim - ini) / Math.abs(ini) : null;
          return `<tr><td style="text-align:left">${rotulo}</td>${ultimos5.map((i) => `<td>${indice ? pct(vals[i]) : fmt(vals[i])}</td>`).join("")}
            <td class="${d == null ? "" : classeSinal(d)}">${d == null ? "—" : pct(d)}</td></tr>`; }).join("")}</table>`;
      const mil = (v) => (v == null ? "—" : num(v / 1e3, 0));
      const gerais = soCvm ? [["Ativo Total", R["Ativo Total"]], ["Patrimônio Líquido", R["Patrimônio Líquido"]], ["Lucro Líquido (trimestre)", R["Lucro Líquido"]]]
        : [["Quantidade de clientes com operações ativas", bk.clientes["Quantidade de clientes com operações ativas"] || []],
        ["Quantidade de operações ativas", bk.clientes["Quantidade de operações ativas"] || []],
        ["Ativo Total", R["Ativo Total"]], ["Carteira de Crédito", R["Carteira de Crédito"]], ["Títulos e Valores Mobiliários", R["Títulos e Valores Mobiliários"]],
        ["Passivo Exigível", R["Passivo Exigível"]], ["Captações", R["Captações"]], ["Patrimônio Líquido", R["Patrimônio Líquido"]],
        ["Lucro Líquido (trimestre)", R["Lucro Líquido"]]];
      const cad = [["Instituição", bk.nome], ["Tipo", bk.tipo], ["Segmento prudencial", SEGMENTOS[bk.segmento || ""]], ["Controle", bk.controle],
        ["Atividade", bk.atividade], ["Sede", `${bk.municipio || "—"}/${bk.uf || "—"}`], ["Início das atividades", bk.inicio_atividade ? String(bk.inicio_atividade).replace(/(\d{4})(\d{2})/, "$2/$1") : "—"],
        ["Código no IF.data", bk.cod || "não está no IF.data"], ["CNPJ da instituição líder", bk.cnpj_lider || "—"], ["Ticker na B3", bk.ticker || "não listada"]];
      const H = bk.historico;
      const perfilCvm = tk ? `<div id="resumo-aprofundado"></div><div class="grade" style="margin-bottom:10px"><div class="painel" id="ficha"></div><div class="painel" id="negocio"></div></div>` : "";
      area().innerHTML = `${perfilCvm}<div class="grade">
        <div class="painel" data-info="ifdata"><h2>Cadastro</h2><table class="tabela">${cad.map(([k, v]) => `<tr><td style="text-align:left" class="sub">${k}</td><td style="text-align:left">${esc(v || "—")}</td></tr>`).join("")}</table>
          <div class="nota">Fonte: ${soCvm ? "CVM" : "Banco Central — IF.data (cadastro)"}.</div></div>
        <div class="painel" data-info="ifdata"><h2>Dados gerais (valores em R$ mil)</h2><div class="rolagem">${tabelaInfo("Dados gerais", gerais.map(([r, v]) => [r, v]),
          (v) => (v == null ? "—" : r_mil(v)))}</div></div>
        ${soCvm ? "" : `<div class="painel largo" data-info="capital_banco"><h2>Dados patrimoniais e capital (valores em R$ mil)</h2><div class="rolagem">${tabelaInfo("Capital",
          bk.capital.map((l) => [l.r, l.v, l.indice]), mil)}</div></div>`}
        ${painelG("gb-ativo", soCvm ? "Ativo total" : "Ativo total e carteira de crédito (desde 2015)", "historico_banco")}
        ${painelG("gb-lucro", soCvm ? "Lucro trimestral e patrimônio líquido" : "Lucro trimestral e patrimônio líquido (desde 2015)", "historico_banco")}
      </div>`;
      if (tk) { desenharFicha(ficha); desenharNegocio(negocio, resumoAp); }
      grafico(document.getElementById("gb-ativo"), { xTempo: true, eixoEsq: "reais", series: [
        { nome: "Ativo total", valores: P(H.ativo, H.datas), tipo: "line", cor: COR.azul },
        ...(H.carteira ? [{ nome: "Carteira de crédito", valores: P(H.carteira, H.datas), tipo: "line", cor: COR.ambar }] : []),
        ...(H.captacoes ? [{ nome: "Captações", valores: P(H.captacoes, H.datas), tipo: "line", cor: COR.cinza, tracejado: true }] : [])] });
      grafico(document.getElementById("gb-lucro"), { xTempo: true, eixoEsq: "reais", eixoDir: "reais", series: [
        { nome: "Lucro trimestral", valores: P(H.lucro_tri, H.datas), cor: COR.verde }, { nome: "Patrimônio líquido", valores: P(H.pl, H.datas), tipo: "line", eixo: "dir", cor: COR.ambar }] });
    },
    capital: () => {
      if (soCvm) { area().innerHTML = `<div class="painel"><h2>Capital</h2><p class="sub">Sem dados de capital (Basileia) para esta instituição: ela não está no IF.data.</p></div>`; return; }
      const rot = T.map(triIF);
      const C = (k) => (bk.capital.find((l) => l.k === k) || { v: [] }).v;
      const H = bk.historico;
      // mínimos regulatórios (Res. CMN 4.958/2021): capital principal 4,5%, nível I 6%, PR 8%, mais o adicional de conservação de 2,5%
      const linhaMin = (nome, v, datas) => ({ nome, valores: datas.map((d) => [d, v]), tipo: "line", cor: COR.vermelho, tracejado: true });
      area().innerHTML = `<div class="grade-cartoes">
          ${cartao("Índice de Basileia", pct(C("n")[n]), triIF(T[n]))}
          ${cartao("Índice de Nível I", pct(C("m")[n]), "")}
          ${cartao("Índice de Capital Principal", pct(C("l")[n]), "")}
          ${cartao("Razão de alavancagem", pct(C("o")[n]), "Nível I ÷ exposição total")}
          ${cartao("Patrimônio de Referência", reais(C("e")[n]), "PR")}
          ${cartao("RWA", reais(C("j")[n]), "ativos ponderados pelo risco")}
        </div>
        <div class="grade">
          ${painelG("gk-pr", "Composição do Patrimônio de Referência (R$)", "capital_banco")}
          ${painelG("gk-ind", "Índices de capital", "capital_banco")}
          ${painelG("gk-rwa", "RWA por tipo de risco (R$)", "capital_banco")}
          ${painelG("gk-alav", "Razão de alavancagem", "capital_banco")}
          ${painelG("gk-hist", "Índice de Basileia e Patrimônio de Referência (desde 2015)", "capital_banco", "", "largo")}
        </div>
        <div class="nota secao">Trimestres desde 1T25 (layout novo do IF.data); o gráfico de baixo usa o histórico do resumo do IF.data desde 2015.
          Linhas tracejadas: mínimos regulatórios com o adicional de conservação de capital (2,5%) — capital principal 7%, nível I 8,5% e PR 10,5%
          (sem os adicionais contracíclico e sistêmico, que variam por banco). Alavancagem mínima de 3% (S1 e S2).</div>`;
      grafico(document.getElementById("gk-pr"), { rotulos: rot, eixoEsq: "reais", series: [
        { nome: "Capital principal", valores: C("a"), cor: COR.azul, pilha: "pr" },
        { nome: "Capital complementar", valores: C("b"), cor: COR.ciano, pilha: "pr" },
        { nome: "Nível II", valores: C("d"), cor: COR.roxo, pilha: "pr" },
        { nome: "Patrimônio de Referência", valores: C("e"), tipo: "line", cor: COR.ambar }] });
      const minimo = (v) => rot.map(() => v);
      grafico(document.getElementById("gk-ind"), { rotulos: rot, eixoEsq: "pct", series: [
        { nome: "Basileia", valores: C("n"), tipo: "line", cor: COR.ambar },
        { nome: "Nível I", valores: C("m"), tipo: "line", cor: COR.azul },
        { nome: "Capital principal", valores: C("l"), tipo: "line", cor: COR.verde },
        { nome: "Mín. PR (10,5%)", valores: minimo(0.105), tipo: "line", cor: COR.ambar, tracejado: true },
        { nome: "Mín. nível I (8,5%)", valores: minimo(0.085), tipo: "line", cor: COR.azul, tracejado: true },
        { nome: "Mín. capital principal (7%)", valores: minimo(0.07), tipo: "line", cor: COR.verde, tracejado: true }] });
      grafico(document.getElementById("gk-rwa"), { rotulos: rot, eixoEsq: "reais", series: [
        { nome: "Risco de crédito", valores: C("f"), cor: COR.azul, pilha: "rwa" },
        { nome: "Risco de mercado", valores: C("g"), cor: COR.ambar, pilha: "rwa" },
        { nome: "Risco operacional", valores: C("h"), cor: COR.roxo, pilha: "rwa" },
        ...(C("i").some((x) => x) ? [{ nome: "RWAsp (serviços de pagamento)", valores: C("i"), cor: COR.ciano, pilha: "rwa" }] : [])] });
      grafico(document.getElementById("gk-alav"), { rotulos: rot, eixoEsq: "pct", series: [
        { nome: "Razão de alavancagem", valores: C("o"), tipo: "line", cor: COR.ambar },
        { nome: "Mínimo (3%)", valores: minimo(0.03), tipo: "line", cor: COR.vermelho, tracejado: true }] });
      grafico(document.getElementById("gk-hist"), { xTempo: true, eixoEsq: "pct", eixoDir: "reais", series: [
        { nome: "Índice de Basileia", valores: P(H.basileia, H.datas), tipo: "line", cor: COR.ambar },
        linhaMin("Mínimo com adicional de conservação (10,5%)", 0.105, H.datas),
        ...(H.pr ? [{ nome: "Patrimônio de Referência", valores: P(H.pr, H.datas), cor: COR.azul, eixo: "dir" }] : [])] });
    },
    dfs: () => {
      const tipos = [["trimestre", "Trimestre"], ["semestre", "Semestre"], ["anual", "Anual"], ["ltm", "LTM"]];
      const desenhar = () => {
        const todos = periodosDF(T, PERIODO_DF.tipo);
        if (!todos.length) { document.getElementById("df-corpo").innerHTML = `<p class="sub">Ainda não há período completo desse tipo no layout novo (desde 1T25).</p>`; return; }
        let fim = todos.findIndex((p) => p.rotulo === PERIODO_DF.fim);
        if (fim < 0) fim = todos.length - 1;
        document.getElementById("df-fim").innerHTML = todos.map((p, i) => `<option value="${esc(p.rotulo)}" ${i === fim ? "selected" : ""}>${esc(p.rotulo)}</option>`).join("");
        const sel = todos.slice(Math.max(0, fim - 4), fim + 1);
        document.getElementById("df-corpo").innerHTML = `
          <div class="painel largo" data-info="dfs_banco"><h2>Ativo (R$ mil)</h2>${botaoTudoDF("ativo")}<div class="rolagem">${tabelaDF(bk.ativo, sel, false, soCvm ? "1" : "k", 1e3, "ativo")}</div></div>
          <div class="painel largo" data-info="dfs_banco"><h2>Passivo (R$ mil)</h2>${botaoTudoDF("passivo")}<div class="rolagem">${tabelaDF(bk.passivo, sel, false, soCvm ? "2" : "k", 1e3, "passivo")}</div></div>
          <div class="painel largo" data-info="dfs_banco"><h2>DRE (R$ mil) — ${{ trimestre: "trimestre", semestre: "semestre", anual: "ano", ltm: "últimos 12 meses" }[PERIODO_DF.tipo]}</h2>${botaoTudoDF("dre")}
            <div class="rolagem">${tabelaDF(bk.dre, sel, true, soCvm ? (bk.dre[0] || {}).k : "=receitas", 1e3, "dre")}</div>
            <div class="nota">Clique em ▸ para abrir as contas de baixo. (%) da DRE = sobre as receitas da intermediação financeira; (%) do balanço = sobre o total.
              ∆P = variação entre a primeira e a última coluna.</div></div>`;
      };
      area().innerHTML = `<div class="cabecalho" style="margin-bottom:8px"><div class="seletor" id="df-tipo">${tipos.map(([k, r]) => `<button data-k="${k}" class="${k === PERIODO_DF.tipo ? "ativo" : ""}">${r}</button>`).join("")}</div>
        <label class="sub">Até: <select id="df-fim" class="filtro" style="width:auto;display:inline-block"></select></label></div>
        ${soCvm ? "" : `<div class="painel aviso-4966" data-info="ifdata_4966"><h2>Mudança no IF.data em 2025 (Resolução CMN 4.966)</h2>
          <p class="sub" style="margin:0">Desde o 1º tri de 2025 os bancos seguem novas regras contábeis, alinhadas ao IFRS 9, e o Banco Central mudou os
            relatórios: provisão por perda esperada, carteiras C1 a C5, "ativos problemáticos" e outro plano de contas. Por isso as DFs começam em 1T25.
            Clique em ⓘ para o resumo das mudanças.</p></div>`}
        <div class="grade" id="df-corpo"></div>
        <div class="nota secao">${soCvm ? "Demonstrações entregues à CVM (ITR/DFP), contas até o 3º nível; o 4º trimestre é o ano (DFP) menos os 9 meses."
          : "Layout do IF.data desde 1T25 (Resolução CMN 4.966)."} Semestre e anual somam os trimestres; LTM soma os últimos 4 trimestres.
          O balanço mostra o saldo no fim de cada período.</div>`;
      document.getElementById("df-tipo").addEventListener("click", (ev) => {
        const x = ev.target.closest("button"); if (!x) return;
        PERIODO_DF = { tipo: x.dataset.k, fim: null };
        document.querySelectorAll("#df-tipo button").forEach((y) => y.classList.toggle("ativo", y === x));
        desenhar();
      });
      document.getElementById("df-fim").addEventListener("change", (ev) => { PERIODO_DF.fim = ev.target.value; desenhar(); });
      // ▸ abre/fecha as contas de baixo; "Expandir" abre a tabela inteira
      document.getElementById("df-corpo").addEventListener("click", (ev) => {
        const tudo = ev.target.closest(".df-tudo"), conta = ev.target.closest(".abre-conta[data-df]");
        if (tudo) {
          const s = DF_ABERTAS[tudo.dataset.df];
          if (s.has("*")) s.clear(); else s.add("*");
        } else if (conta) {
          const s = DF_ABERTAS[conta.dataset.df], i = Number(conta.dataset.i);
          if (s.has("*")) {  // estava tudo aberto: fecha só esta
            s.clear();
            document.querySelectorAll(`.abre-conta[data-df="${conta.dataset.df}"]`).forEach((x) => Number(x.dataset.i) !== i && s.add(Number(x.dataset.i)));
          } else if (s.has(i)) s.delete(i); else s.add(i);
        } else return;
        desenhar();
      });
      desenhar();
    },
    carteira_resumo: () => {
      const rot = T.map(triIF);
      const empilhado = (obj, chaves, total) => chaves.filter((k) => obj[k] && obj[k].some((x) => x)).map((k, i) => ({
        nome: k.split("|").pop(), valores: obj[k].map((x, j) => (x == null || !total[j] ? null : x / total[j])), cor: PALETA_GRAF[i % PALETA_GRAF.length], pilha: "a" }));
      // prazo consolidado = soma das modalidades PF e PJ por faixa
      const porFaixa = PRAZOS_IF.map((f) => T.map((_, j) => [bk.pf, bk.pj].reduce((s, g) => s + Object.entries(g)
        .filter(([k]) => k.split("|")[1].toLowerCase() === f.toLowerCase()).reduce((a, [, v]) => a + (v[j] || 0), 0), 0)));
      const totalFaixas = T.map((_, j) => porFaixa.reduce((a, s) => a + s[j], 0));
      const C = bk.carteiras, tot = C["Total Geral"] || T.map(() => null);
      area().innerHTML = `<div class="grade">
        ${painelG("gr-prazo", "Carteira por prazo (% do total)", "carteira_banco")}
        ${painelG("gr-c", "Carteira por classificação C1 a C5 (% do total)", "carteira_banco")}
        ${painelG("gr-inad", "Inadimplência e ativos problemáticos (% da carteira)", "carteira_banco")}
        ${painelG("gr-tam", "Carteira total, clientes e operações", "carteira_banco")}
        ${painelG("gr-idx", "Carteira por indexador (% do total)", "carteira_banco")}
        ${painelG("gr-reg", "Carteira por região (% do total)", "carteira_banco")}
        ${painelG("gr-porte", "Carteira PJ por porte do tomador (% da carteira PJ)", "carteira_banco", "", "largo")}
      </div><div class="nota secao">Concentração nos maiores devedores: não é divulgada no IF.data desde 2025.</div>`;
      grafico(document.getElementById("gr-prazo"), { rotulos: rot, eixoEsq: "pct", series: PRAZOS_IF.map((f, i) => ({ nome: f.replace("A Vencer ", "").replace("Entre ", ""),
        valores: porFaixa[i].map((x, j) => (totalFaixas[j] ? x / totalFaixas[j] : null)), cor: PALETA_GRAF[i], pilha: "a" })) });
      grafico(document.getElementById("gr-c"), { rotulos: rot, eixoEsq: "pct", series: empilhado(C, ["C1", "C2", "C3", "C4", "C5", "Carteira não Informada ou não se Aplica", "Total não Individualizado", "Total Exterior"], tot) });
      grafico(document.getElementById("gr-inad"), { rotulos: rot, eixoEsq: "pct", series: [
        { nome: "Inadimplência", valores: (C["Inadimplência"] || []).map((x, j) => (x == null || !tot[j] ? null : x / tot[j])), tipo: "line", cor: COR.vermelho },
        { nome: "Ativos problemáticos", valores: (C["Ativos problemáticos"] || []).map((x, j) => (x == null || !tot[j] ? null : x / tot[j])), tipo: "line", cor: COR.ambar }] });
      grafico(document.getElementById("gr-tam"), { rotulos: rot, eixoEsq: "reais", eixoDir: "numero", series: [
        { nome: "Carteira total", valores: tot, cor: COR.azul },
        { nome: "Clientes", valores: bk.clientes["Quantidade de clientes com operações ativas"] || [], tipo: "line", eixo: "dir", cor: COR.ambar },
        { nome: "Operações", valores: bk.clientes["Quantidade de operações ativas"] || [], tipo: "line", eixo: "dir", cor: COR.cinza, tracejado: true }] });
      const idx = Object.keys(bk.indexador).filter((k) => !/^Total/.test(k));
      const totIdx = bk.indexador["Total Geral"] || tot;
      grafico(document.getElementById("gr-idx"), { rotulos: rot, eixoEsq: "pct", series: empilhado(bk.indexador, idx, totIdx) });
      const reg = Object.keys(bk.regiao).filter((k) => k !== "Total Geral");
      grafico(document.getElementById("gr-reg"), { rotulos: rot, eixoEsq: "pct", series: empilhado(bk.regiao, reg, bk.regiao["Total Geral"] || tot) });
      const portes = ["Micro", "Pequena", "Média", "Grande", "Indisponível", "Total Exterior Pessoa Jurídica", "Total não Individualizado Pessoa Jurídica"];
      grafico(document.getElementById("gr-porte"), { rotulos: rot, eixoEsq: "pct", series: empilhado(bk.porte, portes, bk.porte["Total da Carteira de Pessoa Jurídica"] || tot) });
    },
    eventos: async () => {
      const not = await dados("dados/noticias_empresas.json").catch(() => dados("dados/noticias.json").catch(() => null));
      const doBanco = ((not && not.itens) || []).filter((x) => (x.empresas || []).includes(tk));
      // eventos na 1ª linha e notícias na 2ª, cada um na largura toda (igual à página das empresas)
      area().innerHTML = `<div class="grade grade-empilhada">
        <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Eventos (CVM)</h2>
          <div class="seletor" id="sel-ev">${OPCOES_EVENTOS.map(([k, r]) => `<button data-k="${k}" class="${k === "todos" ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
          <div class="rolagem rolagem-y" id="lista-eventos"></div>
          <div class="nota">Fatos relevantes, comunicados ao mercado e avisos aos acionistas dos últimos 3 anos, com link para o documento oficial na CVM.</div></div>
        <div class="painel"><h2>Notícias que citam o banco</h2>${listaNoticias(doBanco, 300)}
          <div class="nota">Manchetes que citam o ticker ou o nome de pregão, da mais recente para a mais antiga, nas mesmas fontes da seção
            Notícias e agenda, guardadas por até ${(not && not.dias) || 7} dias. Só a manchete, com link para a matéria.</div></div></div>`;
      desenharEventos(eventos, "todos");
      document.getElementById("sel-ev").addEventListener("click", (ev) => {
        const x = ev.target.closest("button"); if (!x) return;
        document.querySelectorAll("#sel-ev button").forEach((y) => y.classList.toggle("ativo", y === x));
        desenharEventos(eventos, x.dataset.k);
      });
    },
    carteira_total: () => {
      const rot = T.map(triIF);
      const modalidades = (g) => [...new Set(Object.keys(g).filter((k) => k.endsWith("|Total") && k.split("|")[0]).map((k) => k.split("|")[0]))];
      const pfM = modalidades(bk.pf), pjM = modalidades(bk.pj);
      const serieM = (g, m) => g[`${m}|Total`] || [];
      const totPF = bk.pf["|Total da Carteira de Pessoa Física"] || [], totPJ = bk.pj["|Total da Carteira de Pessoa Jurídica"] || [];
      const faixasUlt = (g, m) => PRAZOS_IF.map((f) => { const k = Object.keys(g).find((x) => x.split("|")[0] === m && x.split("|")[1].toLowerCase() === f.toLowerCase()); return k ? g[k][n] : null; });
      area().innerHTML = `<div class="grade">
        ${painelG("gt-pf", "Carteira PF por modalidade (R$)", "carteira_banco")}
        ${painelG("gt-pj", "Carteira PJ por modalidade (R$)", "carteira_banco")}
        ${painelG("gt-pf-prazo", `Carteira PF por modalidade e prazo — ${triIF(T[n])}`, "carteira_banco", "", "largo")}
        ${painelG("gt-pj-prazo", `Carteira PJ por modalidade e prazo — ${triIF(T[n])}`, "carteira_banco", "", "largo")}
        ${painelG("gt-pfpj", "Carteira PF x PJ (R$)", "carteira_banco", "", "largo")}
      </div>`;
      grafico(document.getElementById("gt-pf"), { rotulos: rot, eixoEsq: "reais", series: pfM.map((m, i) => ({ nome: m, valores: serieM(bk.pf, m), cor: PALETA_GRAF[i % PALETA_GRAF.length], pilha: "a" })) });
      grafico(document.getElementById("gt-pj"), { rotulos: rot, eixoEsq: "reais", series: pjM.map((m, i) => ({ nome: m.slice(0, 40), valores: serieM(bk.pj, m), cor: PALETA_GRAF[i % PALETA_GRAF.length], pilha: "a" })) });
      const porPrazo = (g, ms) => PRAZOS_IF.map((f, i) => ({ nome: f.replace("A Vencer ", "").replace("Entre ", ""), valores: ms.map((m) => faixasUlt(g, m)[i]), cor: PALETA_GRAF[i], pilha: "a" }));
      grafico(document.getElementById("gt-pf-prazo"), { rotulos: pfM.map((m) => m.slice(0, 28)), eixoEsq: "reais", series: porPrazo(bk.pf, pfM) });
      grafico(document.getElementById("gt-pj-prazo"), { rotulos: pjM.map((m) => m.slice(0, 28)), eixoEsq: "reais", series: porPrazo(bk.pj, pjM) });
      grafico(document.getElementById("gt-pfpj"), { rotulos: rot, eixoEsq: "reais", series: [
        { nome: "Pessoa física", valores: totPF, cor: COR.verde, pilha: "a" }, { nome: "Pessoa jurídica", valores: totPJ, cor: COR.azul, pilha: "a" }] });
    },
  };
  const mostrar = (k) => {
    limparGraficos();
    ABA_BANCO = ABAS[k] ? k : "perfil";
    document.querySelectorAll("#abas-banco button").forEach((x) => x.classList.toggle("ativo", x.dataset.k === ABA_BANCO));
    ABAS[ABA_BANCO]();
  };
  document.getElementById("abas-banco").addEventListener("click", (ev) => { const x = ev.target.closest("button"); if (x) mostrar(x.dataset.k); });
  mostrar(ABA_BANCO);
}
const r_mil = (v) => (v == null ? "—" : Math.abs(v) >= 1e4 ? num(v / 1e3, 0) : num(v, 0));
const PRAZOS_IF = ["Vencido a Partir de 15 Dias", "A Vencer em até 90 Dias", "A Vencer Entre 91 a 360 Dias", "A Vencer Entre 361 a 1080 Dias",
  "A Vencer Entre 1081 a 1800 Dias", "A Vencer Entre 1801 a 5400 Dias", "A Vencer Acima de 5400 Dias"];
const PALETA_GRAF = ["#EDEFE9", "#8CC63F", "#5E9021", "#9D9D9D", "#7A8177", "#F0876A", "#BDBDBD", "#C3E29B", "#74AF2D", "#6E6E6E", "#A6D468", "#E08E7F"];

/* ============ Modelos WM: perfis de alocação onshore e offshore (DB_Wealth, pipeline/modelos_4um.py) ============ */
// Só no app local: o arquivo vem do banco interno com a VPN e não é publicado no site.
// Layout no padrão da apresentação "Perfis 4UM – Revisão Onshore e Offshore": modelo escolhido x modelo de comparação, todos os perfis juntos.
let MOD_ATUAL = null, MOD_COMPARAR = null, MOD_GRUPO = null, MOD_SUAVE = true;
const MOD_MERCADOS = [["onshore", "Onshore", "Onshore"], ["offshore", "Offshore", "Offshore"]];
const pp = (v, casas = 1) => (v == null || !isFinite(v) ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${num(Math.abs(v) * 100, casas)} p.p.`);

async function paginaModelos(chave) {
  let J;
  try { J = await dados("dados/modelos.json"); } catch {
    app.innerHTML = `<div class="cabecalho"><div><h1>Modelos WM</h1><div class="sub">Perfis de alocação onshore e offshore</div></div></div>
      <div class="painel"><p>Os modelos vêm do banco interno da 4UM (DB_Wealth) e só aparecem no app local, com a VPN ligada.</p>
      <p class="sub">Para gerar o arquivo, na raiz do repositório: <code>"%LOCALAPPDATA%\\4um-wealth\\venv\\Scripts\\python.exe" -m pipeline.modelos_4um</code></p></div>`;
    return;
  }
  const [k, rotMerc, nomeMerc] = MOD_MERCADOS.find(([x]) => x === chave) || MOD_MERCADOS[0];
  const M = J.mercados[nomeMerc];
  if (!M) { app.innerHTML = `<p class="erro">Sem dados do mercado ${esc(rotMerc)}.</p>`; return; }
  const meses = M.meses, n = meses.length, perfis = Object.keys(M.perfis).sort();
  const nomeP = (p) => `Perfil ${p}`;
  // rótulo do modelo: mês do WM.perfis_modelo ("set/26") ou rodada do otimizador por comitê quinzenal ("nov/26 · 2º comitê")
  const rot = (m) => (M.rotulos || {})[m] || mesAno(m);
  const rotOpcao = (m) => `${MESES[Number(m.slice(5, 7)) - 1]}${(M.rotulos || {})[m] ? (M.rotulos[m].match(/ · .*/) || [""])[0] : ""}`;
  const grupoDe = Object.fromEntries(M.classes.map((c) => [c.nome, c.grupo]));
  const classe = Object.fromEntries(M.classes.map((c) => [c.nome, c]));
  const peso = (p, c, i) => (M.perfis[p].pesos[c] || [])[i] ?? null;
  // mesma alocação nos meses i e j: nenhuma classe de nenhum perfil mudou 0,5 p.p. ou mais (o resto é ajuste fino do otimizador)
  const igual = (i, j) => perfis.every((p) => Object.keys(M.perfis[p].pesos).every((c) => Math.abs((peso(p, c, i) || 0) - (peso(p, c, j) || 0)) < 0.005));
  // modelo escolhido no topo (padrão: o mais recente) e o de comparação (padrão: o último com alocação diferente)
  const iAtual = meses.indexOf(MOD_ATUAL) >= 1 ? meses.indexOf(MOD_ATUAL) : n - 1;
  let iVigente = iAtual; while (iVigente > 0 && igual(iVigente - 1, iAtual)) iVigente--;
  const iAnteriorPadrao = Math.max(0, iVigente - 1);
  let iAnt = MOD_COMPARAR && meses.includes(MOD_COMPARAR) ? meses.indexOf(MOD_COMPARAR) : iAnteriorPadrao;
  if (iAnt >= iAtual) iAnt = iAnteriorPadrao;
  const mA = rot(meses[iAtual]), mB = rot(meses[iAnt]);
  const classesNoPar = M.classes.map((c) => c.nome).filter((c) => perfis.some((p) => peso(p, c, iAtual) != null || peso(p, c, iAnt) != null));
  const grupos = M.ordem_grupos;
  const pesoGrupo = (p, g, i) => {
    const v = Object.keys(M.perfis[p].pesos).filter((c) => grupoDe[c] === g).map((c) => peso(p, c, i)).filter((x) => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) : null;
  };
  if (!grupos.includes(MOD_GRUPO)) MOD_GRUPO = grupos[0];
  const temDuration = perfis.some((p) => M.perfis[p].duration.some((v) => v != null));
  const temRetorno = perfis.some((p) => M.perfis[p].retorno.some((v) => v != null));
  const dif = (p, c) => (peso(p, c, iAtual) || 0) - (peso(p, c, iAnt) || 0);
  const ret = (p, i) => M.perfis[p].retorno[i], vol = (p, i) => M.perfis[p].risco[i];
  // premissas de risco (volatilidade por classe) do mês, ou do mês anterior mais próximo
  const mesesRisco = Object.keys(M.risco || {}).sort();
  const riscoAte = (i) => { const m = mesesRisco.filter((x) => x <= meses[i]).at(-1); return m ? [m, M.risco[m]] : [null, null]; };
  const [mesFr, R] = riscoAte(iAtual), [mesFrAnt, RAnt] = riscoAte(iAnt);
  const volClasse = (Rx, c) => (Rx ? (Rx.classes.find((x) => x.nome === c) || {}).vol : null);

  // ---------- textos automáticos ----------
  const VERM = "var(--vermelho)", VERDE = "var(--verde-700)";
  const juntar = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);
  const faixa = (ps) => { const v = ps.map(Number); return v.every((x, i) => !i || x === v[i - 1] + 1) && v.length > 2 ? `${v[0]} a ${v.at(-1)}` : juntar(ps); };
  const onde = (ps) => (ps.length === perfis.length ? "em todos os perfis" : ps.length === 1 ? `no Perfil ${ps[0]}` : `nos Perfis ${faixa(ps)}`);
  const movs = classesNoPar.map((c) => {
    const ds = perfis.map((p) => [p, dif(p, c)]), top = ds.slice().sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    return { c, ds, top, max: Math.abs(top[1]) };
  }).filter((m) => m.max >= 0.005).sort((a, b) => b.max - a.max);
  const fraseClasse = ({ c, ds, top }) => {
    const sobe = ds.filter(([, d]) => d >= 0.0005).map(([p]) => p), cai = ds.filter(([, d]) => d <= -0.0005).map(([p]) => p);
    const [p, d] = top, partes = [sobe.length ? `sobe ${onde(sobe)}` : "", cai.length ? `cai ${onde(cai)}` : ""].filter(Boolean);
    const txt = partes.join(" e "), so1 = sobe.length + cai.length === 1;
    return `<b>${esc(c)}.</b> ${txt[0].toUpperCase() + txt.slice(1)}${so1 ? "," : `; no Perfil ${p},`} de ${pct(peso(p, c, iAnt) || 0, 1)} para ${pct(peso(p, c, iAtual) || 0, 1)} (${pp(d)}).`;
  };
  const dRets = perfis.map((p) => ret(p, iAtual) - ret(p, iAnt)).filter(isFinite);
  const fraseRetorno = () => {
    if (!dRets.length) return "";
    const lo = Math.min(...dRets), hi = Math.max(...dRets), vols = perfis.map((p) => vol(p, iAtual)).filter(isFinite);
    const mov = lo >= 0 ? `Sobe ${num(lo * 100, 2)} a ${num(hi * 100, 2)} p.p.` : hi <= 0 ? `Cai ${num(-hi * 100, 2)} a ${num(-lo * 100, 2)} p.p.` : `Varia de ${pp(lo, 2)} a ${pp(hi, 2)}`;
    return `<b>Retorno esperado.</b> ${mov}${vols.length ? `; volatilidade de ${pct(Math.min(...vols), 1)} a ${pct(Math.max(...vols), 1)}` : ""}.`;
  };
  const resumo = movs.length ? movs.slice(0, 5).map(fraseClasse) : ["Sem mudança relevante de alocação (nenhuma classe moveu 0,5 p.p. ou mais)."];
  if (temRetorno && fraseRetorno()) resumo.push(fraseRetorno());
  const todasDifs = movs.flatMap((m) => m.ds.map(([p, d]) => ({ c: m.c, p, d })));
  const maiorQueda = todasDifs.filter((x) => x.d < 0).sort((a, b) => a.d - b.d)[0], maiorAlta = todasDifs.filter((x) => x.d > 0).sort((a, b) => b.d - a.d)[0];
  const kpi = (v, cor, d) => `<div class="mod-kpi"><div class="v" style="color:${cor}">${v}</div><div class="d">${d}</div></div>`;
  const kpiMov = (x) => kpi(pp(x.d), x.d < 0 ? VERM : VERDE, `${esc(x.c)} no Perfil ${x.p}: de ${pct(peso(x.p, x.c, iAnt) || 0, 1)} para ${pct(peso(x.p, x.c, iAtual) || 0, 1)}`);
  const pUlt = perfis.at(-1), pRetMax = temRetorno ? perfis.filter((p) => isFinite(ret(p, iAtual) - ret(p, iAnt))).sort((a, b) => Math.abs(ret(b, iAtual) - ret(b, iAnt)) - Math.abs(ret(a, iAtual) - ret(a, iAnt)))[0] : null;
  const kpis = [maiorQueda && kpiMov(maiorQueda), maiorAlta && kpiMov(maiorAlta),
    pRetMax && kpi(pp(ret(pRetMax, iAtual) - ret(pRetMax, iAnt), 2), ret(pRetMax, iAtual) < ret(pRetMax, iAnt) ? VERM : VERDE, `Maior mudança de retorno esperado (Perfil ${pRetMax})`),
    temRetorno && isFinite(ret(pUlt, iAtual)) && kpi(pct(ret(pUlt, iAtual), 2), "var(--texto-forte)", `Retorno esperado do Perfil ${pUlt} no modelo de ${mA}, contra ${pct(ret(pUlt, iAnt), 2)} em ${mB}`)].filter(Boolean);

  // ---------- peças de layout ----------
  const secao = (titulo, sobre, manchete, destaque, desc) => `<div class="mod-sec"><h2>${titulo}</h2><div class="sobre">${sobre}</div>
    <div class="manchete">${manchete}${destaque ? ` | <em>${destaque}</em>` : ""}</div>${desc ? `<p class="desc">${desc}</p>` : ""}</div>`;
  const calor = (d) => (Math.abs(d) < 0.005 ? "q0" : d >= 0.05 ? "qa2" : d > 0 ? "qa1" : d <= -0.05 ? "qb2" : "qb1");
  const tabelaAloc = (i, outro, titulo) => `<div><div class="mod-tit-tab">${titulo}</div><div class="tabela-rolavel"><table class="tabela mod-verde">
    <tr><th>Classe</th>${perfis.map((p) => `<th>${nomeP(p)}</th>`).join("")}</tr>
    ${classesNoPar.map((c) => `<tr><td>${esc(c)}</td>${perfis.map((p) => {
      const v = peso(p, c, i) || 0, d = outro == null ? 0 : v - (peso(p, c, outro) || 0);
      return `<td${Math.abs(d) >= 0.005 ? ` style="color:${d > 0 ? VERDE : VERM};font-weight:700"` : ""}>${pct(v, 1)}</td>`; }).join("")}</tr>`).join("")}
    ${temRetorno ? `<tr class="mod-rodape"><td>Retorno esperado</td>${perfis.map((p) => `<td>${pct(ret(p, i), 2)}</td>`).join("")}</tr>` : ""}
    <tr class="mod-rodape"><td>Volatilidade</td>${perfis.map((p) => `<td>${pct(vol(p, i), 2)}</td>`).join("")}</tr></table></div></div>`;
  // seletores de mês e ano: modelo (a partir do 2º mês) e comparação (antes do modelo)
  const anos = (is) => [...new Set(is.map((i) => meses[i].slice(0, 4)))];
  const idx = meses.map((m, i) => i);
  const selMesAno = (id, i, permitidos) => {
    const ano = meses[i].slice(0, 4);
    return `<select id="${id}-mes">${permitidos.filter((j) => meses[j].startsWith(ano)).map((j) => `<option value="${meses[j]}" ${j === i ? "selected" : ""}>${rotOpcao(meses[j])}${j === iAnteriorPadrao && id === "mod-b" ? " · anterior" : ""}</option>`).join("")}</select>
      <select id="${id}-ano">${anos(permitidos).reverse().map((a) => `<option value="${a}" ${a === ano ? "selected" : ""}>${a}</option>`).join("")}</select>`;
  };
  const okA = idx.filter((i) => i >= 1), okB = idx.filter((i) => i < iAtual);

  app.innerHTML = `
    <div class="cabecalho"><div><h1>Modelos WM</h1>
      <div class="sub">Perfis de alocação ${esc(rotMerc.toLowerCase())} · modelo de ${mA} contra ${mB} · histórico de ${rot(meses[0])} a ${rot(meses.at(-1))}</div></div></div>
    <div class="mod-controles mod-topo">
      <div class="seletor seletor-editoria" id="mod-mercado">${MOD_MERCADOS.filter(([, , m]) => J.mercados[m]).map(([x, r]) => `<button data-k="${x}" class="${x === k ? "ativo" : ""}">${r}</button>`).join("")}</div>
      <div class="mod-escolha"><span>Modelo</span>${selMesAno("mod-a", iAtual, okA)}</div>
      <div class="mod-escolha"><span>comparado com</span>${selMesAno("mod-b", iAnt, okB)}</div>
      <div class="mod-escolha sub">${iVigente < iAtual ? `alocação vigente desde ${rot(meses[iVigente])}` : "alocação nova neste modelo"} · comparação padrão: ${rot(meses[iAnteriorPadrao])} (último modelo com mudança ≥ 0,5 p.p.)</div>
    </div>

    ${secao("Perfis de Alocação", "Principais mudanças", "Resumo", `${rotMerc} ${mB} → ${mA}`)}
    <div class="mod-resumo">${resumo.map((r) => `<p>${r}</p>`).join("")}</div>
    <div class="mod-kpis">${kpis.join("")}</div>

    ${temRetorno ? `${secao(`Perfis ${rotMerc}`, "Premissas por classe", "Retorno e volatilidade", premissaManchete(),
      `Retorno esperado de cada classe (% a.a.${nomeMerc === "Offshore" ? " em USD" : " em R$"}) nos dois modelos${R ? "; a volatilidade das premissas aparece abaixo de cada classe" : ""}.`)}
    <div class="grade"><div class="painel largo"><h2>Retorno esperado por classe: ${mB} x ${mA}</h2><div class="grafico" id="g-mod-prem" style="height:340px"></div></div>
      ${R && RAnt ? `<div class="painel largo"><h2>Volatilidade por classe: ${rot(mesFrAnt)} x ${rot(mesFr)}</h2><div class="grafico" id="g-mod-vol" style="height:300px"></div></div>` : ""}</div>` : ""}

    ${secao(`Perfis ${rotMerc}`, "Alocação média", "Média das alocações", `Modelo ${mB} contra ${mA}`,
      `Cada perfil com duas colunas: à esquerda o modelo de ${mB}, à direita o de ${mA}.`)}
    <div class="grade"><div class="painel largo"><h2>Alocação por classe dos Perfis ${perfis[0]} a ${pUlt}</h2><div class="grafico" id="g-mod-media" style="height:440px"></div></div></div>

    ${secao(`Perfis ${rotMerc}`, "Variação por classe", "Mudança na alocação", `Modelo ${mA} menos modelo ${mB}, em p.p.`,
      movs.length ? `As maiores mudanças: ${movs.slice(0, 3).map((m) => `${esc(m.c)} (${pp(m.top[1])} no Perfil ${m.top[0]})`).join(", ")}.` : "Nenhuma classe mudou 0,5 p.p. ou mais.")}
    <div class="mod-calor-caixa">
      <div class="tabela-rolavel"><table class="mod-calor"><tr><th>Classe</th>${perfis.map((p) => `<th>${nomeP(p)}</th>`).join("")}</tr>
        ${classesNoPar.map((c) => `<tr><td>${esc(c)}</td>${perfis.map((p) => { const d = dif(p, c); return `<td class="${calor(d)}">${Math.abs(d) < 0.0005 ? "0,0" : `${d > 0 ? "+" : "−"}${num(Math.abs(d) * 100, 1)}`}</td>`; }).join("")}</tr>`).join("")}</table>
        <div class="mod-legenda"><span class="qa2"></span>+5 p.p. ou mais <span class="qa1"></span>Alta de até 5 p.p. <span class="q0"></span>Sem mudança (menos de 0,5 p.p.) <span class="qb1"></span>Queda de até 5 p.p. <span class="qb2"></span>−5 p.p. ou menos</div></div>
      <div class="mod-kpis mod-kpis-col">${movs.slice(0, 3).map((m) => kpiMov({ c: m.c, p: m.top[0], d: m.top[1] })).join("")}</div>
    </div>

    ${secao(`Perfis ${rotMerc}`, "Tabela de alocação", "Média das alocações", `Perfis ${perfis[0]} a ${pUlt}, nos dois modelos`,
      `No modelo de ${mA}, as classes que mudaram 0,5 p.p. ou mais estão em negrito: em verde quando sobem e em vermelho quando caem em relação a ${mB}.`)}
    <div class="mod-duas">${tabelaAloc(iAnt, null, `Modelo ${mB}`)}${tabelaAloc(iAtual, iAnt, `Modelo ${mA}`)}</div>

    ${temRetorno ? `${secao("Retorno e Volatilidade", `Perfis ${rotMerc}`, "Retorno esperado", retornoManchete(),
      `Retorno esperado de cada perfil (% a.a.${nomeMerc === "Offshore" ? " em USD" : " em R$"}) e a volatilidade nos dois modelos.`)}
    <div class="mod-duas mod-duas-larga">
      <div class="painel"><h2>Retorno esperado por perfil: ${mB} x ${mA}</h2><div class="grafico" id="g-mod-ret" style="height:340px"></div></div>
      <div><div class="mod-tit-tab">Volatilidade e ganho de retorno</div>
        <table class="tabela mod-verde"><tr><th>Perfil</th><th>Vol ${mB}</th><th>Vol ${mA}</th><th>Ret. ${mA}</th><th>Δ retorno</th></tr>
          ${perfis.map((p) => { const d = ret(p, iAtual) - ret(p, iAnt); return `<tr><td>${nomeP(p)}</td><td>${pct(vol(p, iAnt), 2)}</td><td>${pct(vol(p, iAtual), 2)}</td><td>${pct(ret(p, iAtual), 2)}</td>
            <td style="color:${d < 0 ? VERM : VERDE};font-weight:700">${isFinite(d) ? `${d > 0 ? "+" : d < 0 ? "−" : ""}${num(Math.abs(d) * 100, 2)}` : "—"}</td></tr>`; }).join("")}</table>
        <div class="mod-kpis mod-kpis-col">${kpis.at(-1) || ""}</div></div>
    </div>` : ""}

    ${R ? `${secao("Fronteira eficiente", `Premissas de ${rot(mesFr)}`, "Markowitz", `os Perfis ${perfis[0]} a ${pUlt} contra a fronteira`,
      `Cada ponto da fronteira é a carteira de menor risco para aquele retorno esperado, sem alavancagem nem venda a descoberto${R.com_tetos ? `;
      a curva verde respeita os tetos por classe do comitê (${Object.entries(R.tetos || M.tetos || {}).map(([c, t]) => `${esc(c)} ${pct(t, 0)}`).join(", ")})` : ""}.`)}
    <div class="grade">
      <div class="painel largo"><h2>Fronteira eficiente e os perfis · premissas de ${rot(mesFr)}</h2><div class="grafico" id="g-mod-fr" style="height:460px"></div></div>
      <div class="painel"><h2>Distância de cada perfil até a fronteira (${rot(mesFr)})</h2>
        <div class="tabela-rolavel"><table class="tabela"><tr><th>Perfil</th><th>Risco</th><th>Ret. esperado</th><th>Fronteira</th><th>Distância</th></tr>
          ${perfis.filter((p) => R.perfis[p]).map((p) => { const [v, r] = R.perfis[p], f = naFronteira(R.com_tetos || R.sem_tetos, v);
            return `<tr><td><b>${nomeP(p)}</b></td><td>${pct(v, 2)}</td><td>${pct(r, 2)}</td><td>${pct(f, 2)}</td><td class="${f != null && r - f < -0.0005 ? "neg" : ""}">${f == null ? "—" : pp(r - f, 2)}</td></tr>`; }).join("")}</table></div>
        <div class="nota">Quanto de retorno esperado o perfil deixa na mesa em relação à fronteira${R.com_tetos ? " com tetos" : ""} com o mesmo risco.</div></div>
      <div class="painel"><h2>Retorno esperado x risco de cada classe (${rot(mesFr)})</h2>
        <div class="tabela-rolavel"><table class="tabela"><tr><th>Classe</th><th>Vol.</th><th>Ret. esperado</th><th>Ret. / risco</th></tr>
          ${R.classes.slice().sort((a, b) => b.ret / b.vol - a.ret / a.vol).map((c) => `<tr><td>${esc(c.nome)}</td><td>${pct(c.vol, 2)}</td><td>${pct(c.ret, 2)}</td><td>${num(c.ret / c.vol, 1)}x</td></tr>`).join("")}</table></div></div>
    </div>` : ""}

    <div class="mod-controles" style="margin:28px 0 10px"><h2 class="mod-titulo" style="margin:0">Evolução do modelo</h2>
      <div class="seletor" id="mod-suave">${[["1", "Média de 3 meses (sem ruído)"], ["0", "Mês a mês"]].map(([x, r]) => `<button data-v="${x}" class="${(x === "1") === MOD_SUAVE ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
    <div class="grade">
      <div class="painel largo"><h2>Peso em <span id="mod-grupo-nome">${esc(MOD_GRUPO)}</span> em todos os perfis</h2>
        <div class="seletor" id="mod-grupo" style="margin-bottom:8px">${grupos.map((g) => `<button data-g="${esc(g)}" class="${g === MOD_GRUPO ? "ativo" : ""}">${esc(g)}</button>`).join("")}</div>
        <div class="grafico" id="g-mod-grupo"></div></div>
      ${temRetorno ? `<div class="painel"><h2>Retorno esperado dos perfis (% a.a.)</h2><div class="grafico" id="g-mod-retorno"></div></div>
        <div class="painel"><h2>Retorno esperado por classe (% a.a.)</h2><div class="grafico" id="g-mod-retclasse"></div></div>` : ""}
      ${temDuration ? `<div class="painel"><h2>Duration da parcela em inflação (anos)</h2><div class="grafico" id="g-mod-duration"></div></div>` : ""}
    </div>
    <div class="nota" style="margin-top:10px">Fonte: ${esc(J.fonte)} · exportado em ${new Date(J.gerado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.</div>`;

  function premissaManchete() {
    const ds = classesNoPar.map((c) => [c, ((M.retorno_classe[c] || [])[iAtual] ?? NaN) - ((M.retorno_classe[c] || [])[iAnt] ?? NaN)]).filter(([, d]) => isFinite(d) && Math.abs(d) >= 0.0005)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2);
    return ds.length ? ds.map(([c, d]) => `${esc(c)} ${d > 0 ? "sobe" : "cai"} de ${pct(M.retorno_classe[c][iAnt], 2)} para ${pct(M.retorno_classe[c][iAtual], 2)}`).join("; ") : "premissas de retorno mantidas";
  }
  function retornoManchete() {
    if (!dRets.length) return "";
    const lo = Math.min(...dRets), hi = Math.max(...dRets);
    return lo >= 0 ? `Sobe em todos os perfis, de ${num(lo * 100, 2)} a ${num(hi * 100, 2)} p.p.` : hi <= 0 ? `Cai em todos os perfis, de ${num(-hi * 100, 2)} a ${num(-lo * 100, 2)} p.p.` : `Varia de ${pp(lo, 2)} a ${pp(hi, 2)} entre os perfis`;
  }
  // retorno da fronteira no risco v (interpolação linear entre os pontos)
  function naFronteira(pts, v) {
    if (!pts || pts.length < 2 || v < pts[0][0] || v > pts.at(-1)[0]) return null;
    for (let i = 1; i < pts.length; i++) if (pts[i][0] >= v) { const [a, b] = [pts[i - 1], pts[i]]; return a[1] + (b[1] - a[1]) * (v - a[0]) / ((b[0] - a[0]) || 1); }
    return null;
  }

  // ---------- gráficos ----------
  const CINZA = "#A6A6A6", VERDE_M = "#8CC63F";
  const serie = (arr) => meses.map((m, i) => [m, arr[i] == null ? null : arr[i]]).filter((p) => p[1] != null);
  const corP = (j) => ["#C3E29B", "#8CC63F", "#5E9021", "#9D9D9D", "#EDEFE9"][j % 5];
  const MOD_PAL = ["#EDEFE9", "#8CC63F", "#5E9021", "#9D9D9D", "#7A8177", "#C3E29B", "#BDBDBD", "#74AF2D", "#6E6E6E", "#A6D468", "#3F6B12"];
  const cor = (j) => MOD_PAL[j % MOD_PAL.length];
  // tons do mesmo grupo para as classes, como na apresentação (pós em cinza claro, inflação em verde escuro, bolsa em verde)
  const TONS = { "Pós-fixado": ["#D9D9D9", "#A6A6A6"], "Pré-fixado": ["#7A8177"], "Inflação": ["#C3E29B", "#A6D468", "#5E9021"],
    "Multimercado": ["#EDEFE9"], "Ações": ["#8CC63F", "#74AF2D", "#B5DB82"], "Treasuries": ["#D9D9D9", "#7A8177", "#6E6E6E"],
    "Crédito IG": ["#C3E29B", "#A6D468"], "Crédito HY": ["#5E9021", "#2E4A10"] };
  const corClasse = {}; grupos.forEach((g) => M.classes.filter((c) => c.grupo === g).forEach((c, j) => { corClasse[c.nome] = (TONS[g] || MOD_PAL)[j % (TONS[g] || MOD_PAL).length]; }));
  const escuro = (hex) => { const v = parseInt(hex.slice(1), 16); return 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255) < 140; };
  const rotTopo = (g, casas, corAtual = "#EDEFE9") => g.setOption({ series: g.getOption().series.map((s, j) => ({ barGap: "12%", barCategoryGap: "30%", barMaxWidth: 46,
    label: { show: true, position: "top", fontSize: 10.5, fontWeight: 700, color: j ? corAtual : "#8B8F84", formatter: (it) => (it.value == null ? "" : `${num(it.value * 100, casas)}%`) } })) });

  if (temRetorno) {
    const rc = (c, i) => (M.retorno_classe[c] || [])[i] ?? null;
    rotTopo(grafico(document.getElementById("g-mod-prem"), { eixoEsq: "pct", limitesEsq: [0, null],
      rotulos: classesNoPar.map((c) => (R && volClasse(R, c) != null ? `${c}\nVol ${num(volClasse(R, c) * 100, 2)}%` : c)),
      series: [{ nome: `Modelo ${mB}`, cor: CINZA, valores: classesNoPar.map((c) => rc(c, iAnt)) }, { nome: `Modelo ${mA}`, cor: VERDE_M, valores: classesNoPar.map((c) => rc(c, iAtual)) }] }), 2);
    if (R && RAnt) rotTopo(grafico(document.getElementById("g-mod-vol"), { eixoEsq: "pct", rotulos: classesNoPar,
      series: [{ nome: `Premissas ${rot(mesFrAnt)}`, cor: CINZA, valores: classesNoPar.map((c) => volClasse(RAnt, c) ?? null) },
        { nome: `Premissas ${rot(mesFr)}`, cor: VERDE_M, valores: classesNoPar.map((c) => volClasse(R, c) ?? null) }] }), 1);
    rotTopo(grafico(document.getElementById("g-mod-ret"), { eixoEsq: "pct", limitesEsq: [0, null], rotulos: perfis.map(nomeP),
      series: [{ nome: `Modelo ${mB}`, cor: CINZA, valores: perfis.map((p) => ret(p, iAnt) ?? null) }, { nome: `Modelo ${mA}`, cor: VERDE_M, valores: perfis.map((p) => ret(p, iAtual) ?? null) }] }), 2, "#5E9021");
  }
  // média das alocações: duas colunas por perfil (comparação e modelo), classes empilhadas com o rótulo dentro
  const colunas = perfis.flatMap((p) => [[p, iAnt], [p, iAtual]]);
  const gm = grafico(document.getElementById("g-mod-media"), { eixoEsq: "pct", limitesEsq: [0, 1],
    rotulos: colunas.map(([p, i]) => `${rot(meses[i]).replace(" · ", "\n")}\n${i === iAtual ? nomeP(p) : ""}`),
    series: classesNoPar.map((c) => ({ nome: c, pilha: "m", cor: corClasse[c], valores: colunas.map(([p, i]) => peso(p, c, i) || 0) })) });
  gm.setOption({ xAxis: { axisLabel: { interval: 0, color: "#8B8F84", fontSize: 10.5, lineHeight: 16 } },
    series: gm.getOption().series.map((s, j) => ({ barMaxWidth: 52, barCategoryGap: "18%",
      label: { show: true, position: "inside", fontSize: 10, fontWeight: 700, color: escuro(corClasse[classesNoPar[j]]) ? "#FFFFFF" : "#1A1A1A",
        formatter: (it) => (it.value >= 0.06 ? `${num(it.value * 100, 1)}%` : "") } })) });

  const suave = (arr) => (MOD_SUAVE ? arr.map((x, i) => { const j = arr.slice(Math.max(0, i - 2), i + 1).map((v) => v || 0); return j.reduce((a, b) => a + b, 0) / j.length; }) : arr.map((v) => v || 0));
  const zeros = (arr) => meses.map((m, i) => [m, suave(arr)[i]]);
  const desenharGrupo = () => {
    const el = document.getElementById("g-mod-grupo"), g0 = echarts.getInstanceByDom(el);
    if (g0) g0.dispose();
    grafico(el, { xTempo: true, degrau: !MOD_SUAVE, eixoEsq: "pct",
      series: perfis.map((p, j) => ({ nome: nomeP(p), tipo: "line", cor: corP(j), valores: zeros(meses.map((m, i) => pesoGrupo(p, MOD_GRUPO, i))) })) });
  };
  desenharGrupo();
  if (temRetorno) {
    grafico(document.getElementById("g-mod-retorno"), { xTempo: true, eixoEsq: "pct",
      series: perfis.map((p, j) => ({ nome: nomeP(p), tipo: "line", cor: corP(j), valores: serie(M.perfis[p].retorno) })) });
    const cls = M.classes.map((c) => c.nome).filter((c) => (M.retorno_classe[c] || []).some((v) => v != null));
    grafico(document.getElementById("g-mod-retclasse"), { xTempo: true, eixoEsq: "pct",
      series: cls.map((c, j) => ({ nome: c, tipo: "line", cor: cor(j), valores: serie(M.retorno_classe[c]) })) });
  }
  if (temDuration) grafico(document.getElementById("g-mod-duration"), { xTempo: true, degrau: true, eixoEsq: "numero",
    series: perfis.map((p, j) => ({ nome: nomeP(p), tipo: "line", cor: corP(j), valores: serie(M.perfis[p].duration) })) });

  // fronteira: curvas em linha, classes e perfis em pontos com rótulo; eixos em % (x = risco, y = retorno esperado)
  const graficoFronteira = (el, curvas, pontos) => {
    const g = echarts.init(el, null, { renderer: "canvas" }); graficos.push(g);
    const eixo = (nome) => ({ type: "value", name: nome, nameLocation: "middle", nameGap: 34, nameTextStyle: { color: COR.eixo }, scale: true,
      axisLabel: { color: COR.eixo, formatter: (v) => `${num(v * 100, 0)}%` }, axisLine: { lineStyle: { color: COR.borda } }, splitLine: { lineStyle: { color: COR.grade } } });
    g.setOption({ textStyle: { fontFamily: "Montserrat" }, grid: { left: 64, right: 30, top: 40, bottom: 52 },
      legend: { top: 0, textStyle: { color: COR.texto, fontSize: 11 }, itemHeight: 8 },
      tooltip: { trigger: "item", backgroundColor: "#1E211B", borderColor: COR.borda, textStyle: { color: "#EDEFE9", fontSize: 12 },
        formatter: (it) => `${esc(it.seriesName)}${it.data[2] ? ` · <b>${esc(it.data[2])}</b>` : ""}<br>risco <b>${pct(it.data[0], 2)}</b> · retorno esperado <b>${pct(it.data[1], 2)}</b>` },
      xAxis: eixo("Risco (volatilidade a.a.)"), yAxis: { ...eixo(""), nameGap: 0 }, dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }, { type: "inside", yAxisIndex: 0, filterMode: "none" }],
      series: [...curvas.map(([nome, pts, c, tracejado]) => ({ name: nome, type: "line", data: pts, showSymbol: false, smooth: false,
          lineStyle: { color: c, width: 2.5, type: tracejado ? "dashed" : "solid" }, itemStyle: { color: c } })),
        ...pontos.map(([nome, pts, c, simbolo, tam, rotular]) => ({ name: nome, type: "scatter", data: pts, symbol: simbolo, symbolSize: tam,
          itemStyle: { color: c, borderColor: "#111310", borderWidth: 1 },
          label: { show: rotular, position: "right", fontSize: 10, color: COR.texto, formatter: (it) => it.data[2] } }))] });
    return g;
  };
  if (R) {
    graficoFronteira(document.getElementById("g-mod-fr"),
      [["Fronteira sem tetos", R.sem_tetos, "#9D9D9D", true], ...(R.com_tetos ? [["Fronteira com tetos do comitê", R.com_tetos, "#8CC63F", false]] : [])],
      [["Classes", R.classes.map((c) => [c.vol, c.ret, c.nome]), "#9D9D9D", "diamond", 9, true],
        [`Perfis (${rot(mesFr)})`, perfis.filter((p) => R.perfis[p]).map((p) => [...R.perfis[p], `P${p}`]), "#EDEFE9", "circle", 13, true]]);
  }

  // ---------- controles ----------
  const refazer = async () => { const y = window.scrollY; limparGraficos(); await paginaModelos(k); decorarPaineis(); ajustarGrades(); window.scrollTo(0, y); };
  const clique = (id, f) => document.getElementById(id).addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) f(b); });
  const mudou = (id, f) => document.getElementById(id).addEventListener("change", (ev) => f(ev.target.value));
  const ultimoDoAno = (ok, ano) => meses[ok.filter((i) => meses[i].startsWith(ano)).at(-1)];
  clique("mod-mercado", (b) => { location.hash = `#/modelos/${b.dataset.k}`; });
  mudou("mod-a-mes", (v) => { MOD_ATUAL = v; MOD_COMPARAR = null; refazer(); });
  mudou("mod-a-ano", (v) => { MOD_ATUAL = ultimoDoAno(okA, v); MOD_COMPARAR = null; refazer(); });
  mudou("mod-b-mes", (v) => { MOD_COMPARAR = v; refazer(); });
  mudou("mod-b-ano", (v) => { MOD_COMPARAR = ultimoDoAno(okB, v); refazer(); });
  clique("mod-grupo", (b) => {
    MOD_GRUPO = b.dataset.g; document.getElementById("mod-grupo-nome").textContent = MOD_GRUPO;
    document.querySelectorAll("#mod-grupo button").forEach((x) => x.classList.toggle("ativo", x === b)); desenharGrupo();
  });
  clique("mod-suave", (b) => { MOD_SUAVE = b.dataset.v === "1"; refazer(); });
  ajustarGrades();
}

/* ============ Carteiras (Addepar): patrimônio, rentabilidade e alocação por cliente ============ */
// Só no app local (servidor_local.py → /api/carteiras/*, que consulta a Addepar ao vivo com as credenciais do key.env).
// No site publicado o endereço não existe: a tela avisa que as carteiras só abrem no app local.
let CART_CODIGO = null, CART_DATA = "";

async function apiCarteiras(rota) {
  const r = await fetch(rota, { cache: "no-store" });
  const j = await r.json().catch(() => ({ erro: `HTTP ${r.status}` }));
  if (!r.ok || j.erro) throw new Error(j.erro || `HTTP ${r.status}`);
  return j;
}

function pizzaAddepar(el, fatias) {  // fatias: [{nome, valor}]
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g);
  g.setOption({
    backgroundColor: "transparent",
    textStyle: { fontFamily: "Montserrat" },
    tooltip: { trigger: "item", formatter: (p) => `${esc(p.name)}<br><b>${reais(p.value)}</b> · ${num(p.percent, 1)}%` },
    legend: { bottom: 0, icon: "circle", textStyle: { fontFamily: "Montserrat", color: "#D5D8CF" } },
    color: PALETA_DATAS,
    series: [{
      type: "pie", radius: ["42%", "70%"], center: ["50%", "44%"], avoidLabelOverlap: true,
      itemStyle: { borderColor: "#181B16", borderWidth: 2 },
      label: { formatter: (p) => (p.percent >= 4 ? `${num(p.percent, 0)}%` : ""), color: "#EDEFE9", fontWeight: 700 },
      labelLine: { show: false },
      data: fatias.filter((f) => f.valor).map((f) => ({ name: f.nome, value: f.valor })),
    }],
  });
}

async function paginaCarteiras(sub) {
  // lista de clientes (também diz se estamos no app local)
  let lista;
  try {
    lista = (await apiCarteiras("/api/carteiras/clientes")).clientes || [];
  } catch (e) {
    app.innerHTML = `<div class="cabecalho"><div><h1>Carteiras</h1><div class="sub">Patrimônio, rentabilidade e alocação dos clientes — direto da Addepar</div></div></div>
      <div class="painel"><p>As carteiras vêm da Addepar e só aparecem no <b>app local</b> (as credenciais ficam no computador, não no site publicado).</p>
        <p class="sub">Abra o painel pelo <code>Iniciar_App.bat</code>. Detalhe técnico: ${esc(e.message)}.</p></div>`;
    return;
  }
  if (!CART_CODIGO || !lista.some((c) => c.codigo === CART_CODIGO)) {
    CART_CODIGO = lembrado("carteiras:cliente") && lista.some((c) => c.codigo === lembrado("carteiras:cliente"))
      ? lembrado("carteiras:cliente") : (lista[0] && lista[0].codigo) || null;
  }

  app.innerHTML = `
    <div class="cabecalho"><div><h1>Carteiras</h1>
      <div class="sub">Patrimônio, rentabilidade e alocação dos clientes — direto da Addepar (app local)</div></div></div>
    <div class="painel" style="margin-bottom:14px"><div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end">
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:var(--texto-fraco)">Cliente
        <select id="cart-cliente" style="min-width:160px;padding:7px 10px;border:1px solid var(--borda-forte);border-radius:6px;font-family:inherit;font-size:14px">
          ${lista.map((c) => `<option value="${esc(c.codigo)}" ${c.codigo === CART_CODIGO ? "selected" : ""}>${esc(c.codigo)}</option>`).join("")}</select></label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:var(--texto-fraco)">Data-base
        <input id="cart-data" type="date" value="${esc(CART_DATA)}" style="padding:6px 10px;border:1px solid var(--borda-forte);border-radius:6px;font-family:inherit;font-size:14px"></label>
      <button id="cart-atualizar" class="botao" type="button">Atualizar</button>
      <div class="sub" style="margin-left:auto;max-width:360px">Vazio na data = último fechamento. Os números são os valores ao vivo da Addepar (patrimônio, rentabilidade, classes e ativos).</div>
    </div></div>
    <div id="cart-resultado"><p class="carregando">Carregando carteira…</p></div>`;

  const area = () => document.getElementById("cart-resultado");
  let seq = 0;  // só o fetch mais recente desenha (evita que um pedido lento sobrescreva o novo)

  async function carregar() {
    const meu = ++seq;
    CART_CODIGO = document.getElementById("cart-cliente").value;
    CART_DATA = document.getElementById("cart-data").value || "";
    lembrar("carteiras:cliente", CART_CODIGO);
    area().innerHTML = `<p class="carregando">Consultando a Addepar…</p>`;
    let d;
    try {
      const q = `codigo=${encodeURIComponent(CART_CODIGO)}${CART_DATA ? `&data=${CART_DATA}` : ""}`;
      d = await apiCarteiras(`/api/carteiras/carteira?${q}`);
    } catch (e) {
      if (meu === seq) area().innerHTML = `<div class="painel"><p class="erro">Não foi possível carregar a carteira (${esc(e.message)}).</p>
        <p class="sub">A Addepar exige a rede da empresa (VPN). Ligue a VPN e tente de novo.</p></div>`;
      return;
    }
    if (meu === seq) desenhar(d, meu);
  }

  async function carregarDetalhe(codigo, data, token) {
    const alvo = document.getElementById("cart-detalhe");
    if (!alvo) return;
    let d;
    try {
      const q = `codigo=${encodeURIComponent(codigo)}${data ? `&data=${data}` : ""}`;
      d = await apiCarteiras(`/api/carteiras/detalhe?${q}`);
    } catch (e) {
      if (token === seq && alvo.isConnected) alvo.innerHTML = `<div class="painel largo"><p class="sub">Classes e ativos indisponíveis (${esc(e.message)}).</p></div>`;
      return;
    }
    if (token !== seq || !alvo.isConnected) return;
    const classes = d.classes || [], ativos = d.ativos || [];
    alvo.innerHTML = `
      <div class="painel"><h2>Alocação por classe de ativo</h2><div class="grafico" id="cart-classe"></div></div>
      <div class="painel"><h2>Classes</h2><div class="rolagem"><table class="tabela"><thead><tr><th style="text-align:left">Classe</th><th>Valor (R$)</th><th>% da carteira</th></tr></thead><tbody>
        ${classes.map((c) => `<tr><td style="text-align:left">${esc(c.nome)}</td><td>${reais(c.valor_brl)}</td><td>${pct(c.pct)}</td></tr>`).join("") || `<tr><td colspan="3" class="sub">Sem classes.</td></tr>`}
      </tbody></table></div></div>
      <div class="painel largo"><h2>Ativos (${ativos.length})</h2>
        <div class="rolagem"><table class="tabela"><thead><tr><th style="text-align:left">Ativo</th><th style="text-align:left">Carteira</th><th>Valor (R$)</th><th>% da carteira</th></tr></thead><tbody>
          ${ativos.map((a) => `<tr><td style="text-align:left">${esc(a.nome)}</td><td style="text-align:left">${a.lado === "offshore" ? "Offshore" : "Local"}</td><td>${reais(a.valor_brl)}</td><td>${pct(a.pct)}</td></tr>`).join("") || `<tr><td colspan="4" class="sub">Sem ativos.</td></tr>`}
        </tbody></table></div></div>`;
    pizzaAddepar(document.getElementById("cart-classe"), classes.map((c) => ({ nome: c.nome, valor: c.valor_brl })));
    ajustarGrades();
  }

  function desenhar(d, token) {
    const p = d.patrimonio || {}, r = d.rentabilidade || {};
    const campoData = document.getElementById("cart-data");  // mostra a data que o dado de fato representa
    if (campoData && d.data) { campoData.value = d.data; CART_DATA = d.data; }
    const sinal = (v) => (v == null ? "" : v >= 0 ? "pos" : "neg");
    const seta = (v) => (v == null ? "" : v >= 0 ? "▲ " : "▼ ");
    area().innerHTML = `
      <div class="grade-cartoes">
        ${cartao("Patrimônio consolidado", reais(p.consolidado_brl), `em ${dataBR(d.data)}`)}
        ${cartao("Carteira local", reais(p.local_brl), p.variacao_local_brl != null ? `<span class="${sinal(p.variacao_local_brl)}">${seta(p.variacao_local_brl)}${reais(Math.abs(p.variacao_local_brl))} no mês</span>` : "onshore (BRL)")}
        ${cartao("Carteira offshore", `US$ ${num((p.offshore_usd || 0) / 1e3, 0)} mil`, p.offshore_brl != null ? `${reais(p.offshore_brl)}` : "internacional (USD)")}
        ${cartao("Rentabilidade no mês", `<span class="${sinal(r.consolidado_mes)}">${pct(r.consolidado_mes)}</span>`, "consolidado (TWR)")}
        ${cartao("Rentabilidade 12 meses", `<span class="${sinal(r.consolidado_12m)}">${pct(r.consolidado_12m)}</span>`, "consolidado (TWR)")}
      </div>
      <div class="grade">
        <div class="painel"><h2>Alocação por moeda</h2><div class="grafico" id="cart-moeda"></div></div>
        <div class="painel"><h2>Alocação por instituição</h2><div class="grafico" id="cart-inst"></div></div>
        <div class="painel largo"><h2>Rentabilidade (TWR) e patrimônio por carteira</h2>
          <div class="rolagem"><table class="tabela"><thead><tr><th style="text-align:left">Carteira</th><th>Patrimônio (R$)</th><th>No mês</th><th>12 meses</th></tr></thead><tbody>
            <tr><td style="text-align:left"><b>Consolidado</b></td><td>${reais(p.consolidado_brl)}</td><td class="${sinal(r.consolidado_mes)}">${pct(r.consolidado_mes)}</td><td class="${sinal(r.consolidado_12m)}">${pct(r.consolidado_12m)}</td></tr>
            <tr><td style="text-align:left">Local (onshore)</td><td>${reais(p.local_brl)}</td><td class="${sinal(r.local_mes)}">${pct(r.local_mes)}</td><td class="sub">—</td></tr>
            <tr><td style="text-align:left">Offshore</td><td>${reais(p.offshore_brl)} · US$ ${num(p.offshore_usd, 0)}</td><td class="${sinal(r.offshore_mes)}">${pct(r.offshore_mes)}</td><td class="sub">—</td></tr>
          </tbody></table></div></div>
        <div class="painel largo"><h2>Instituições</h2>
          <div class="rolagem"><table class="tabela"><thead><tr><th style="text-align:left">Instituição</th><th style="text-align:left">Lado</th><th>Patrimônio (R$)</th><th>% da carteira</th></tr></thead><tbody>
            ${(d.alocacao_instituicao || []).map((i) => `<tr><td style="text-align:left">${esc(i.nome)}</td><td style="text-align:left">${i.lado === "offshore" ? "Offshore" : "Local"}</td><td>${reais(i.valor_brl)}</td><td>${pct(i.pct)}</td></tr>`).join("") || `<tr><td colspan="4" class="sub">Sem instituições.</td></tr>`}
          </tbody></table></div></div>
      </div>
      <div id="cart-detalhe" class="grade" style="margin-top:14px"><div class="painel largo"><p class="carregando">Carregando classes e ativos…</p></div></div>
      <div class="nota secao">Fonte: Addepar (consulta ao vivo, app local). Valores por carteira em R$; a offshore também em US$. A rentabilidade é time-weighted (TWR).
        As classes e os ativos vêm das Views de portfólio da Addepar (as mesmas dos relatórios).</div>`;

    pizzaAddepar(document.getElementById("cart-moeda"),
      (d.alocacao_moeda || []).map((m) => ({ nome: m.nome, valor: m.valor_brl })));
    pizzaAddepar(document.getElementById("cart-inst"),
      (d.alocacao_instituicao || []).map((i) => ({ nome: i.nome, valor: i.valor_brl })));
    ajustarGrades();
    carregarDetalhe(d.codigo, d.data, token);
  }

  document.getElementById("cart-cliente").addEventListener("change", carregar);
  document.getElementById("cart-atualizar").addEventListener("click", carregar);
  document.getElementById("cart-data").addEventListener("keydown", (e) => { if (e.key === "Enter") carregar(); });
  await carregar();
}

/* ============ Status dos dados ============ */
const NOMES_ETAPAS = {
  macro: "Macro (Banco Central, IBGE, FGV)", credito: "Crédito (Banco Central)", setor_externo: "Setor externo (Banco Central e Comex Stat)", mundo: "Mundo — mercados, commodities, China e Global (FRED, Banco Mundial, OCDE, FMI)", comite: "Comitê de Alocação (FRED, Banco Central, IBGE, Focus, Ipeadata, banco de dados da 4UM)", empresas_mundo: "Mundo — empresas do S&P 500 (SEC EDGAR)", agenda: "Agenda (Banco Central, IBGE, FGV)", tesouro: "Tesouro Direto", curva_di: "Curva DI (B3)",
  mercado: "Cotações e proventos (B3)", noticias: "Notícias", planilhas: "Planilhas de Macro e Juros", eventos: "Eventos (CVM)",
  ficha: "Ficha da empresa (FRE/FCA)", fre_textos: "Trechos do Formulário de Referência", resumos: "Resumos aprofundados",
  cvm_base: "Base de demonstrações (CVM)", empresas: "Empresas (JSON e Excel)", indice: "Índice de empresas",
  offshore: "Mundo (Tesouro dos EUA, Fed, BLS, BCE, Eurostat)", bancos: "Instituições financeiras (IF.data)", fundos: "Produtos — fundos (CVM)", estruturados: "Produtos — fundos estruturados (CVM)", monitoramento: "Produtos — histórico dos fundos monitorados (CVM)", real_estate: "Produtos — Real Estate EUA (FHFA, Redfin, Realtor.com, Census, Freddie Mac, CFPB, Zillow)", real_estate_br: "Produtos — Real Estate Brasil (FipeZAP, ABRAINC/FIPE, IBGE, ITBI SP)", eleicoes: "Eleições 2026 (TSE)", calendario_resultados: "Calendário de resultados (CVM)", tesouro_intradia: "Tesouro Direto — tempo real (3x ao dia)", eventos_intradia: "Fatos relevantes — ENET da CVM (4x ao dia)",
};

async function paginaStatus() {
  const [st, saude, agenda, obs] = await Promise.all([dados("dados/status.json").catch(() => null), dados("dados/saude.json").catch(() => null),
    dados("dados/agenda.json").catch(() => null), dados("dados/observacoes.json").catch(() => null)]);
  const marca = (ok) => `<span class="${ok ? "pos" : "neg"}">${ok ? "✔" : "✖"}</span>`;
  const quando = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
  app.innerHTML = `
    <div class="cabecalho"><div><h1>Status dos dados</h1><div class="sub">Resultado da última atualização automática e das checagens do monitor de fontes</div></div>
      <a class="botao" href="https://github.com/Felipe4UM/painel-gestao-wm/actions" target="_blank" rel="noopener">Execuções no GitHub</a></div>
    <div class="painel" style="margin-bottom:10px"><h2>Observações em aberto</h2>${(() => {
      const ab = (obs && obs.abertas) || [];
      return ab.length ? `<table class="tabela"><tr><th>Fonte</th><th style="text-align:left">Problema</th><th>Desde</th></tr>
        ${ab.map((o) => `<tr><td>${esc(o.fonte)}</td><td style="white-space:normal;text-align:left" class="neg">${esc(o.detalhe)}</td><td>${quando(o.desde)}</td></tr>`).join("")}</table>`
        : `<p class="pos" style="margin:0">Nenhuma — todas as fontes passaram na última verificação.</p>`;
    })()}</div>
    <div class="grade">
      <div class="painel"><h2>Atualização — ${st ? quando(st.atualizado_em) : "—"}</h2>${st ? `<table class="tabela">
        <tr><th>Etapa</th><th></th><th>Tempo / erro</th></tr>
        ${Object.entries(st.etapas).map(([k, e]) => `<tr><td>${esc(NOMES_ETAPAS[k] || k)}</td><td>${marca(e.ok)}</td>
          <td style="white-space:normal" class="${e.ok ? "sub" : "neg"}">${e.ok ? `${e.segundos} s` : esc(e.erro || "")}</td></tr>`).join("")}</table>
        ${st.cvm_reprocessados && st.cvm_reprocessados.length ? `<div class="nota">Arquivos da CVM reprocessados: ${esc(st.cvm_reprocessados.join(", "))}</div>` : ""}`
        : `<p class="sub">status.json indisponível.</p>`}</div>
      <div class="painel"><h2>Fontes — verificado em ${saude ? quando(saude.verificado_em) : "—"}</h2>${saude ? `<table class="tabela">
        <tr><th>Fonte</th><th></th><th style="text-align:left">Detalhe</th></tr>
        ${Object.entries(saude.fontes).map(([k, f]) => `<tr><td>${esc(k)}</td><td>${marca(f.ok)}</td>
          <td style="white-space:normal;text-align:left" class="${f.ok ? "sub" : "neg"}">${esc(f.detalhe)}</td></tr>`).join("")}</table>`
        : `<p class="sub">saude.json indisponível.</p>`}</div>
      <div class="painel"><h2>Divulgações dos próximos 7 dias</h2>${tabelaAgenda(agenda, 7)}
        <div class="nota">O que deve aparecer no site depois de cada divulgação (a atualização roda todo dia às 06:30).</div></div>
    </div>
    <div class="nota secao">A atualização roda todo dia às 06:30 (Brasília) no GitHub Actions; o monitor confere cada fonte logo depois e abre um alerta
      no GitHub se algo falhar. Para uma verificação detalhada, peça ao Claude: "rode o auditor de atualização".</div>`;
}

/* ============ Observações: problemas de dados em aberto ============ */
// Vêm do monitor (atualização diária) e do Tesouro em tempo real (3x ao dia); cada item some quando o problema é resolvido
async function carregarObservacoes() {
  const [obs, tes] = await Promise.all([dados("dados/observacoes.json").catch(() => null), dados("dados/tesouro.json").catch(() => null)]);
  const itens = ((obs && obs.abertas) || []).map((o) => ({ fonte: o.fonte, detalhe: o.detalhe, desde: o.desde }));
  if (tes && tes.falha_tempo_real) itens.push({ fonte: "Tesouro Direto — tempo real (não oficial)", detalhe: tes.falha_tempo_real, desde: tes.gerado_em });
  const area = document.getElementById("observacoes");
  if (!itens.length) { area.hidden = true; return; }
  const quando = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
  area.innerHTML = `<details><summary>⚠ Observações sobre os dados (${itens.length}) — o site segue com os últimos dados bons dessas fontes</summary>
    <ul>${itens.map((o) => `<li><b>${esc(o.fonte)}</b> <span class="sub">· desde ${quando(o.desde)}</span><br><span class="sub">${esc(o.detalhe.slice(0, 260))}</span></li>`).join("")}</ul>
    <div class="sub">Cada observação sai daqui sozinha quando a fonte volta ao normal. Detalhes em <a href="#/status">Status dos dados</a>
      ${obs ? `· última verificação ${quando(obs.verificado_em)}` : ""}.</div></details>`;
  area.hidden = false;
}

/* ============ início ============ */
iniciarBusca().then(rotear);
carregarObservacoes();
