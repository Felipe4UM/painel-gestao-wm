"use strict";

/* ============ utilidades ============ */
const COR = {
  // Design by 4UM: verde #8CC63F, preto #1A1A1A, cinza #9D9D9D e a escala verde; vermelho só para valor negativo
  ambar: "#8CC63F", verde: "#5E9021", vermelho: "#C0392B", azul: "#1A1A1A", ciano: "#4D4D4D",
  roxo: "#9D9D9D", cinza: "#BDBDBD", eixo: "#6E6E6E", texto: "#333333", borda: "#D8D8D8", grade: "#EEEEEE",
};
const PALETA_DATAS = ["#8CC63F", "#1A1A1A", "#9D9D9D", "#5E9021", "#4D4D4D", "#C3E29B"];
const cache = {};
const graficos = [];
const app = document.getElementById("app");

const ARQUIVOS_PAGINA = new Set();  // arquivos de dados usados pela tela aberta (para o ⓘ dizer de onde vem cada gráfico)
async function dados(caminho) {
  if (caminho !== "dados/atualizacoes.json") ARQUIVOS_PAGINA.add(caminho);
  if (!cache[caminho]) {
    cache[caminho] = fetch(caminho, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
      return r.json();
    });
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

function limparGraficos() {
  while (graficos.length) graficos.pop().dispose();
}
window.addEventListener("resize", () => graficos.forEach((g) => g.resize()));

/* ============ gráficos ============ */
function eixoValor(tipo, posicao) {
  const fmt = {
    reais: (v) => (v === 0 ? "0" : reais(v, 0).replace(`${MOEDA} `, "")),
    pct: (v) => `${num(v * 100, 0)}%`,
    pctPronto: (v) => `${num(v, 1)}%`,
    pp: (v) => `${num(v, 2)}%`,
    vezes: (v) => `${num(v, 1)}x`,
    preco: (v) => num(v, 2),
    numero: (v) => num(v, 2),
    qtd: (v) => qtd(v, 0),
    dias: (v) => num(v, 0),
  }[tipo];
  return {
    type: "value", position: posicao,
    axisLabel: { color: COR.eixo, formatter: fmt, fontFamily: "Montserrat" },
    splitLine: { show: posicao === "left", lineStyle: { color: COR.grade } },
    axisLine: { show: true, lineStyle: { color: COR.borda } }, scale: tipo !== "reais" && tipo !== "qtd",
  };
}

function formatar(tipo, v) {
  return { reais: reais, pct: pct, pctPronto: pctPronto, pp: (x) => (x == null ? "—" : `${num(x, 2)} p.p.`), vezes: vezes, preco: (x) => num(x, 2), numero: (x) => num(x, 2), qtd: (x) => qtd(x),
    dias: (x) => (x == null ? "—" : `${num(x, 0)} dias`) }[tipo](v);
}

/**
 * series: [{nome, valores, tipo:"bar"|"line", eixo:"esq"|"dir", cor}]
 * eixoEsq/eixoDir: "reais" | "pct" | "pctPronto" | "vezes" | "preco"
 */
function grafico(el, { rotulos, series, eixoEsq = "reais", eixoDir = null, xTempo = false, xNome = null, degrau = false,
  janela = 24, inicioTempo = null, deslizante = false, limitesEsq = null, limitesDir = null, crescimento = null }) {
  // crescimento: períodos por ano (4 trimestral, 2 semestral, 1 anual); as barras mostram na dica a variação a/a e contra o período anterior
  const variacao = (s, i, passo) => {
    const ltmAnt = crescimento === 1 && i === s.valores.length - 1 && "ltmAnoAnterior" in s.valores;  // LTM no fim da visão anual
    const a = s.valores[i], b = ltmAnt ? s.valores.ltmAnoAnterior : i - passo >= 0 ? s.valores[i - passo] : null;
    return a == null || b == null || b === 0 ? null : (a - b) / Math.abs(b);
  };
  const rotuloAnt = { 4: "t/t", 2: "s/s" }[crescimento];
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g);
  const eixosY = [{ ...eixoValor(eixoEsq, "left"), ...(limitesEsq ? { min: limitesEsq[0], max: limitesEsq[1], scale: false, ...(limitesEsq[2] ? { interval: limitesEsq[2] } : {}) } : {}) }];
  if (eixoDir) eixosY.push({ ...eixoValor(eixoDir, "right"), ...(limitesDir ? { min: limitesDir[0], max: limitesDir[1], scale: false, ...(limitesDir[2] ? { interval: limitesDir[2] } : {}) } : {}) });
  // eixo com barras sempre parte do zero (barra cortada engana); só linhas podem ter eixo ajustado aos dados
  // nas páginas de Produtos todos os eixos partem do zero (pedido do usuário em 18/11/2026)
  const produtos = /^#\/produtos/.test(location.hash);
  eixosY.forEach((e, i) => { if (produtos || series.some((x) => (x.tipo || "bar") === "bar" && (x.eixo === "dir" ? 1 : 0) === i)) e.scale = false; });
  g.setOption({
    backgroundColor: "transparent",
    textStyle: { fontFamily: "Montserrat" },
    grid: { left: 64, right: eixoDir ? 64 : 24, top: 36, bottom: deslizante ? 70 : 48 },
    legend: { top: 0, type: "scroll", textStyle: { color: COR.texto, fontSize: 11 }, itemHeight: 8, itemGap: 14, pageTextStyle: { color: COR.eixo } },
    tooltip: {
      trigger: "axis", backgroundColor: "#FFFFFF", borderColor: COR.borda, textStyle: { color: "#1A1A1A", fontSize: 12 }, extraCssText: "box-shadow: 0 6px 18px rgba(26,26,26,.12); border-radius: 6px;",
      valueFormatter: undefined,
      formatter: (itens) => {
        const cab = xTempo ? dataBR(new Date(itens[0].axisValue).toISOString().slice(0, 10)) : itens[0].axisValueLabel;
        // do maior para o menor valor; sem valor no ponto, no fim
        const valorDe = (i) => { const v = Array.isArray(i.value) ? i.value[1] : i.value; return v == null || !isFinite(v) ? -Infinity : Number(v); };
        itens = [...itens].sort((a, b) => valorDe(b) - valorDe(a));
        return [cab, ...itens.map((i) => {
          const s = series[i.seriesIndex];
          const v = Array.isArray(i.value) ? i.value[1] : i.value;
          let cresc = "";
          if (crescimento && (s.tipo || "bar") === "bar" && !xTempo && v != null) {
            const fmt = (x) => (x == null ? "—" : `<span style="color:${x >= 0 ? COR.verde : COR.vermelho}">${x >= 0 ? "+" : ""}${num(x * 100, 1)}%</span>`);
            cresc = ` <span style="font-size:11px;color:#6E6E6E">(a/a ${fmt(variacao(s, i.dataIndex, crescimento))}${rotuloAnt ? ` · ${rotuloAnt} ${fmt(variacao(s, i.dataIndex, 1))}` : ""})</span>`;
          }
          return `${i.marker} ${s.nome}: <b>${formatar(s.eixo === "dir" ? eixoDir : eixoEsq, v)}</b>${cresc}`;
        })].join("<br>");
      },
    },
    xAxis: xTempo
      ? { type: "time", axisLabel: { color: COR.eixo }, axisLine: { lineStyle: { color: COR.borda } }, splitLine: { show: false } }
      : xNome
        ? { type: "value", name: xNome, nameLocation: "middle", nameGap: 28, nameTextStyle: { color: COR.eixo }, axisLabel: { color: COR.eixo }, axisLine: { lineStyle: { color: COR.borda } }, splitLine: { show: false }, scale: true }
        : { type: "category", data: rotulos, axisLabel: { color: COR.eixo, hideOverlap: true }, axisLine: { lineStyle: { color: COR.borda } } },
    yAxis: eixosY,
    dataZoom: xTempo
      ? (inicioTempo ? [{ type: "inside", startValue: inicioTempo },
        ...(deslizante ? [{ type: "slider", startValue: inicioTempo, height: 16, bottom: 30, borderColor: COR.borda, textStyle: { color: COR.eixo },
          fillerColor: "rgba(140,198,63,.20)", dataBackground: { lineStyle: { color: COR.eixo }, areaStyle: { color: "#F4F4F4" } } }] : [])] : [])
      : rotulos && rotulos.length > janela && !xNome ? [{ type: "inside", start: Math.max(0, 100 - (janela / rotulos.length) * 100), end: 100 }] : [],
    series: series.map((s) => ({
      name: s.nome, type: s.tipo || "bar", data: s.valores, yAxisIndex: s.eixo === "dir" ? 1 : 0,
      itemStyle: { color: s.cor }, lineStyle: { color: s.cor, width: 2, type: s.tracejado ? "dashed" : "solid" },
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
    const op = g.getOption(), eixo = op.xAxis[0];
    const series = op.series.filter((s) => s.data && s.data.length);
    const nomeX = eixo.type === "time" ? "Data" : eixo.type === "value" ? eixo.name || "x" : "Período";
    const linhas = new Map();
    series.forEach((s, j) => s.data.forEach((ponto, i) => {
      const par = Array.isArray(ponto) ? ponto : [eixo.data ? eixo.data[i] : i, ponto && typeof ponto === "object" ? ponto.value : ponto];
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
// Consolidado: Notícias e agenda + Gráficos (PIB, inflação, juros e desemprego); endereços antigos abrem os Gráficos
const SECOES_CONS = [["", "Notícias e agenda"], ["graficos", "Gráficos"]];
// Notícias e agenda ficam no Consolidado, com abas Todas, Brasil, Mundo (e Eleições, quando ativas)
ROTAS.cons = { "": () => paginaNoticias("cons"),
  noticias: (p) => (p === "brasil" ? paginaNoticias("on") : p === "mundo" ? paginaNoticias("off") : p === "eleicoes" ? paginaEleicoes() : paginaNoticias("cons")),
  graficos: paginaConsolidado,
  atividade: paginaConsolidado, inflacao: paginaConsolidado, juros: paginaConsolidado };
ROTAS.off.noticias = () => irPara("#/cons/noticias/mundo");
ROTAS.off[""] = () => irPara("#/cons/noticias/mundo");
async function irPara(endereco) { location.replace(endereco); }  // endereço antigo -> novo (o hashchange abre a página)
ROTAS.off.empresas = () => paginaEmpresasMundo();
ROTAS.off.empresa = (p) => paginaEmpresaMundo(p);
const ROTAS_ANTIGAS = { agenda: "noticias" };  // endereços de antes da divisão Onshore/Offshore

// A navegação fica só no menu lateral (o topo tem apenas a marca, que abre o menu, e a busca)
function desenharNav(lado, secao) {
  document.body.dataset.lado = lado || "";
  // Produtos no menu (Monitoramento, Índices, Fundos, Empresas, Real Estate): tabelas com o texto centralizado (estilo.css)
  document.body.dataset.produtos = lado === "produtos" || secao === "empresas" ? "sim" : "";
  desenharMenuLateral(lado, secao);
}

/* ============ menu lateral: Gestão (Consolidado, Brasil e Mundo, com as seções de cada um) e Produtos ============ */
// Empresas (Brasil e Mundo) ficam em Produtos no menu; os endereços continuam #/on/empresas e #/off/empresas
const SECOES_GESTAO = SECOES.filter(([k]) => !["empresas", "", "downloads"].includes(k));  // notícias: Consolidado; empresas: Produtos; downloads: fim do menu
const LADOS_MENU = [["cons", "Consolidado", SECOES_CONS], ["on", "Brasil", SECOES_GESTAO], ["off", "Mundo", SECOES_GESTAO]];

function desenharMenuLateral(lado, secao) {
  const atual = secao === "noticias" ? "" : secao;
  const emEmpresas = atual === "empresas";
  const grupos = LADOS_MENU.map(([l, nome, secoes]) => `<div class="lateral-grupo">
      <a href="#/${l}${l === "cons" ? "" : "/macro"}" class="lateral-lado ${l === lado && !emEmpresas ? "ativo" : ""}">${nome}</a>
      ${secoes.map(([k, s]) => `<a href="#/${l}${k ? `/${k}` : ""}" class="lateral-item ${l === lado && k === atual ? "ativo" : ""}">${s}</a>`).join("")}
    </div>`).join("");
  document.getElementById("menu-lateral").innerHTML = `
    <div class="lateral-topo"><span class="marca-nome">Painel de <b>Gestão</b></span>
      <button type="button" data-fechar-menu aria-label="Fechar o menu">✕</button></div>
    <nav class="lateral-secao"><h3>Gestão</h3>${grupos}</nav>
    <nav class="lateral-secao"><h3>Produtos</h3>${menuProdutos(lado, secao, emEmpresas)}</nav>
    <nav class="lateral-rodape">
      <a href="#/status" class="${location.hash.startsWith("#/status") ? "ativo" : ""}">status dos dados</a>
      <a href="#/on/downloads" class="${lado === "on" && secao === "downloads" ? "ativo" : ""}">downloads · brasil</a>
      <a href="#/off/downloads" class="${lado === "off" && secao === "downloads" ? "ativo" : ""}">downloads · mundo</a>
    </nav>`;
  recolherSubtopicos(document.getElementById("menu-lateral"));
}

// Produtos › Onshore (Monitoramento, Índices, Fundos líquidos, Fundos estruturados, Empresas Brasil, Real Estate Brasil)
// e Offshore (Monitoramento, Índices, Empresas S&P 500, Real Estate EUA)
function menuProdutos(lado, secao, emEmpresas) {
  const h = location.hash.split("/"), off = h[2] === "off";
  const emRe = lado === "produtos" && secao === "realestate";
  const pais = h[3] === "br" ? "br" : "eua", subRe = ["br", "eua"].includes(h[3]) ? h[4] || "pais" : h[3] || "pais";
  const re = (p, reg) => [["pais", "País"], ["regioes", reg], ["fontes", "Fontes"]].map(([k, t]) => `<a href="#/produtos/realestate/${p}${k === "pais" ? "" : `/${k}`}"
      class="lateral-subitem ${emRe && pais === p && subRe === k ? "ativo" : ""}">${t}</a>`).join("");
  const item = (href, nome, ativo, cls = "lateral-item") => `<a href="${href}" class="${cls} ${ativo ? "ativo" : ""}">${nome}</a>`;
  const abaEmp = ABAS_EMPRESAS.some(([k]) => k === h[3]) ? h[3] : "noticias";
  const P = lado === "produtos", PAI = "lateral-item lateral-pais";
  const onshore = `<div class="lateral-grupo"><a href="#/produtos/monitoramento" class="lateral-lado">Onshore</a>
      ${item("#/produtos/monitoramento", "Monitoramento", P && secao === "monitoramento")}
      ${item("#/produtos/indices", "Índices", P && secao === "indices")}
      ${item("#/produtos/todos", "Fundos", P && ["todos", "", "fundo", "etf", "estruturados", "estruturado"].concat(CLASSES_PRODUTOS.map(([k]) => k)).includes(secao), PAI)}
      ${item("#/produtos/todos", "Todos", P && secao === "todos", "lateral-subitem")}
      ${item("#/produtos", "Fundos líquidos", P && (!secao || secao === "fundo"), "lateral-subitem")}
      ${[...CLASSES_PRODUTOS, ["etf", "ETFs"]].map(([k, s]) => item(`#/produtos/${k}`, s, P && k === secao, "lateral-subitem lateral-neto")).join("")}
      ${item("#/produtos/estruturados", "Fundos estruturados", P && (secao === "estruturados" || secao === "estruturado") && !h[3], "lateral-subitem")}
      ${TIPOS_ESTRUTURADOS.map(([k, s]) => item(`#/produtos/estruturados/${k}`, s, P && secao === "estruturados" && h[3] === k, "lateral-subitem lateral-neto")).join("")}
      ${item("#/on/empresas", "Empresas (Brasil)", emEmpresas && lado === "on", PAI)}
      ${ABAS_EMPRESAS.map(([k, n]) => item(`#/on/empresas/${k}`, n, emEmpresas && lado === "on" && abaEmp === k, "lateral-subitem")).join("")}
      ${item("#/produtos/realestate/br", "Real Estate (Brasil)", emRe && pais === "br", PAI)}
      ${re("br", "Regiões (cidades)")}</div>`;
  const offshore = `<div class="lateral-grupo"><a href="#/produtos/off/monitoramento" class="lateral-lado">Offshore</a>
      ${item("#/produtos/off/monitoramento", "Monitoramento", P && off && h[3] === "monitoramento")}
      ${item("#/produtos/off/indices", "Índices", P && off && h[3] === "indices")}
      ${item("#/off/empresas", "Empresas (S&P 500)", emEmpresas && lado === "off")}
      ${item("#/produtos/realestate/eua", "Real Estate (EUA)", emRe && pais === "eua", PAI)}
      ${re("eua", "Regiões (MSAs)")}</div>`;
  // Contatos: mesmo nível de Onshore e Offshore (consolida os contatos das gestoras dos dois lados)
  const contatos = `<div class="lateral-grupo"><a href="#/produtos/contatos" class="lateral-lado${P && secao === "contatos" ? " ativo" : ""}">Contatos</a></div>`;
  return onshore + offshore + contatos;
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
document.getElementById("abrir-menu").addEventListener("click", () => abrirMenu(document.getElementById("menu-lateral").hidden));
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
const SECOES_PRODUTOS = [["", "Todos"], ...CLASSES_PRODUTOS, ["etf", "ETFs"], ["estruturados", "Fundos estruturados"]];
// Cada classe tem duas abas: Fundos (todos, para consulta) e Acompanhamento (Monitoramento + escolhidos à mão)
const abasProdutos = () => "";
const rotaClasse = (k) => (TIPOS_ESTRUTURADOS.some(([t]) => t === k) ? `#/produtos/estruturados/${k}` : `#/produtos/${k}`);
const abasClasse = (k, aba) => (k ? `<div class="abas"><a href="${rotaClasse(k)}" class="${aba === "fundos" ? "ativo" : ""}">Fundos</a>
  ${k === "fiinfra" ? `<a href="${rotaClasse(k)}/credito" class="${aba === "credito" ? "ativo" : ""}">Monitor de crédito</a>` : ""}
  <a href="${rotaClasse(k)}/acompanhamento" class="${aba === "acompanhamento" ? "ativo" : ""}">Monitoramento</a></div>` : "");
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
    ${abasClasse(secao, "fundos")}
    <div class="painel" style="margin-bottom:14px"><div class="filtros-fundos">
      <input class="filtro" id="q" type="search" placeholder="Nome, CNPJ ou gestor" value="${esc(FILTRO_FUNDOS.q)}">
      <select class="filtro" id="anbima"></select>${sel("publico", "publico", "Público-alvo: todos")}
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
    {
      const n = {};
      base.forEach((f) => { const k = f[C.anbima] || "Sem classe ANBIMA"; n[k] = (n[k] || 0) + 1; });
      document.getElementById("anbima").innerHTML = [`<option value="">Tipo: todos (${num(base.length, 0)})</option>`,
        ...Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => `<option value="${esc(k)}" ${F.anbima === k ? "selected" : ""}>${esc(k)} (${num(c, 0)})</option>`)].join("");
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

/* ---------- Fundos líquidos › ETFs: ETFs listados na B3 (pipeline/etfs.py) ---------- */
const FILTRO_ETF = { q: "", tipo: "", ordem: "codigo" };
async function paginaEtfs() {
  const E = await dadosGz("dados/etfs/indice.json.gz").catch(() => null);
  if (!E) { app.innerHTML = `<p class="erro">Lista de ETFs ainda não gerada (pipeline/etfs.py).</p>`; return; }
  const C = Object.fromEntries(E.meta.colunas.map((c, i) => [c, i])), T = E.meta.tipos || {};
  const normal = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  app.innerHTML = `<div class="cabecalho"><div><h1>ETFs</h1>
      <div class="sub">Fundos de índice listados na B3 · ${num(E.fundos.length, 0)} ETFs · fonte: ${esc(E.meta.fonte || "B3")} · atualizado em ${dataBR(String(E.meta.gerado_em || "").slice(0, 10))}</div></div></div>
    ${abasClasse("etf", "fundos")}
    <div class="painel" style="margin-bottom:14px"><div class="filtros-fundos" id="filtros-etf">
      <input class="filtro" id="q" type="search" placeholder="Código, nome, CNPJ ou administrador" value="${esc(FILTRO_ETF.q)}">
      <select class="filtro" id="tipo"><option value="">Tipo: todos</option>${Object.entries(T).map(([k, n]) => `<option value="${k}" ${FILTRO_ETF.tipo === k ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
      <select class="filtro" id="ordem">${[["codigo", "Código (A-Z)"], ["administrador", "Administrador"]].map(([k, n]) =>
        `<option value="${k}" ${FILTRO_ETF.ordem === k ? "selected" : ""}>${n}</option>`).join("")}</select></div></div>
    <div class="painel"><h2 id="titulo-etf">ETFs</h2><div class="rolagem"><table class="tabela"><thead><tr>
      <th style="text-align:left">Código</th><th>CNPJ</th><th style="text-align:left">Tipo</th>
      <th style="text-align:left">Administrador</th></tr></thead><tbody id="corpo-etf"></tbody></table></div>
      <div class="sub" style="margin-top:8px">Clique no código para abrir o ETF. Rentabilidade, tracking error e documentos aparecem para os ETFs do Monitoramento.</div></div>`;
  const desenhar = () => {
    const F = FILTRO_ETF, q = normal(F.q.trim()).split(/\s+/).filter(Boolean);
    const lista = E.fundos.filter((f) => (!F.tipo || f[C.tipo] === F.tipo)
      && q.every((p) => normal(`${f[C.codigo]} ${f[C.nome]} ${f[C.cnpj]} ${cnpjBR(f[C.cnpj])} ${f[C.administrador]}`).includes(p)));
    const k = { codigo: C.codigo, administrador: C.administrador }[F.ordem];
    lista.sort(F.ordem === "cotas" ? (a, b) => (b[C.cotas] ?? 0) - (a[C.cotas] ?? 0) : (a, b) => String(a[k] || "").localeCompare(String(b[k] || ""), "pt-BR"));
    document.getElementById("titulo-etf").textContent = `ETFs (${num(lista.length, 0)})`;
    document.getElementById("corpo-etf").innerHTML = lista.map((f) => `<tr><td style="text-align:left"><a href="#/produtos/etf/${f[C.cnpj]}" title="${esc(f[C.nome])}"><b>${esc(f[C.codigo] || f[C.sigla] || "—")}</b></a></td><td class="sub" style="white-space:nowrap">${cnpjBR(f[C.cnpj])}</td>
      <td style="text-align:left">${esc(T[f[C.tipo]] || f[C.tipo] || "—")}</td><td style="text-align:left">${esc(f[C.administrador] || "—")}</td></tr>`).join("") || `<tr><td colspan="4" class="sub">Nenhum ETF com esses filtros.</td></tr>`;
  };
  desenhar();
  document.getElementById("filtros-etf").addEventListener("input", (ev) => { FILTRO_ETF[ev.target.id] = ev.target.value; desenhar(); });
}

// ETF › Carteira: o que mudou em relação à carteira do mês anterior (CDA), só o relevante:
// entradas e saídas com peso de 0,5% do PL ou mais e variações de peso de 0,5 ponto ou mais (até 8 de cada)
const LIM_MUD_ETF = 0.005;
function mudancasCarteiraEtf(CT, meses, mes, seletor = "") {
  const i = meses.indexOf(mes), ant = meses[i + 1];
  if (!ant) return "";
  const pesos = (c) => { const tot = c.pl || c.ativos.reduce((a, x) => a + x[2], 0), m = {};
    c.ativos.forEach((x) => { m[x[0]] = (m[x[0]] || 0) + x[2] / tot; }); return m; };
  const A = pesos(CT[mes]), B = pesos(CT[ant]);
  // contas operacionais (valores a receber/pagar, caixa) não são posição da carteira
  const opera = /^(valores? a (receber|pagar)|disponibilidades?|caixa|outros valores|provis)/i;
  const nomes = [...new Set([...Object.keys(A), ...Object.keys(B)])].filter((n) => !opera.test(n));
  const ent = nomes.filter((n) => !(n in B) && A[n] >= LIM_MUD_ETF).sort((x, y) => A[y] - A[x]).slice(0, 8);
  const sai = nomes.filter((n) => !(n in A) && B[n] >= LIM_MUD_ETF).sort((x, y) => B[y] - B[x]).slice(0, 8);
  const varia = nomes.filter((n) => n in A && n in B).map((n) => [n, A[n] - B[n]]).filter(([, d]) => Math.abs(d) >= LIM_MUD_ETF);
  const sobe = varia.filter(([, d]) => d > 0).sort((x, y) => y[1] - x[1]).slice(0, 8), desce = varia.filter(([, d]) => d < 0).sort((x, y) => x[1] - y[1]).slice(0, 8);
  const lista = (t, l) => (l.length ? `<div style="margin-top:8px"><b>${t}</b><ul style="margin:4px 0 0 18px;padding:0">${l.join("")}</ul></div>` : "");
  const li = (n, txt) => `<li style="margin-bottom:2px">${esc(n)}: ${txt}</li>`;
  const corpo = lista("Entrou", ent.map((n) => li(n, `${pct(A[n], 2)} do PL`))) + lista("Saiu", sai.map((n) => li(n, `tinha ${pct(B[n], 2)} do PL`)))
    + lista("Aumentou", sobe.map(([n, d]) => li(n, `${pct(B[n], 2)} → ${pct(A[n], 2)} do PL (+${num(d * 100, 2)} p.p.)`)))
    + lista("Diminuiu", desce.map(([n, d]) => li(n, `${pct(B[n], 2)} → ${pct(A[n], 2)} do PL (${num(d * 100, 2)} p.p.)`)));
  return `<div class="painel"><div class="cabecalho" style="margin-bottom:8px;align-items:center"><h2 style="margin:0">O que mudou de ${mesAno(ant + "-01")} para ${mesAno(mes + "-01")}</h2>${seletor}</div>
    ${corpo || '<p class="sub">Sem mudança relevante na carteira.</p>'}
    <div class="nota">Só o relevante: ativos que entraram ou saíram com 0,5% do PL ou mais e mudanças de peso de 0,5 ponto percentual ou mais (até 8 de cada). Comparação das carteiras (CDA) dos dois meses, pelo % do patrimônio; a mudança de peso inclui o efeito da variação de preço, não só compras e vendas. Contas a receber, a pagar e caixa ficam de fora.</div></div>`;
}

/* ---------- Página de um ETF: cadastro (B3) e, se monitorado, rentabilidade × índice, tracking error e documentos (Fundos.NET) ---------- */
const ABAS_ETF = [["resumo", "Informações"], ["patrimonio", "Patrimônio"], ["liquidez", "Liquidez"], ["rentabilidade", "Rentabilidade"], ["carteira", "Carteira"], ["documentos", "Documentos"]];
let MODO_RENT_ETF = "mensal", JANELA_ETF = "36";
let ABA_ETF = "resumo";
let MES_ETF = null;
let SUB_CART_ETF = "carteira";   // página do ETF: subseção da aba Carteira (carteira ou tracking error)
async function paginaEtf(cnpj) {
  const [E, D, FN0, lista, FI] = await Promise.all([dadosGz("dados/etfs/indice.json.gz").catch(() => null), dados("dados/monitoramento/etfs.json").catch(() => null),
    dadosGz(`dados/monitoramento/fnet/${cnpj}.json.gz`).catch(() => null), listaMonitorados().catch(() => []),
    dadosGz(`dados/etfs/f/${cnpj}.json.gz`).catch(() => null)]);
  const CT = await cotacoesFundos(), LQ = CT.fundos[cnpj] || null;   // liquidez na B3 (COTAHIST)
  const C = E ? Object.fromEntries(E.meta.colunas.map((c, i) => [c, i])) : {};
  const f = E && E.fundos.find((x) => x[C.cnpj] === cnpj);
  if (!f) { app.innerHTML = `<p class="erro">ETF ${esc(cnpjBR(cnpj))} não está na lista da B3.</p>`; return; }
  const monit = lista.some((x) => x.cnpj === cnpj);
  // monitorado: rentabilidade × índice e tracking error (monitoramento/etfs.json); os demais: ficha do ETF (etfs/f), sem índice
  const XM = (D && D.etfs && D.etfs[cnpj]) || null, X = XM || FI, FN = FN0 || FI;
  const tipoNome = (E.meta.tipos || {})[f[C.tipo]] || f[C.tipo];
  const docs = (FN && FN.documentos) || [];
  const pp = (x) => (x == null ? "—" : `<span class="${x >= 0 ? "pos" : "neg"}">${x >= 0 ? "+" : ""}${num(x * 100, 2)} p.p.</span>`);
  const notaTE = monit || !FI ? "" : `<div class="nota" style="margin-bottom:12px">Índice de referência e tracking error só para os ETFs do Monitoramento (adicione o CNPJ em Monitoramento › Cadastro de ativos).</div>`;
  const aviso = monit ? "" : `<div class="painel"><p class="sub">Este ETF não está no Monitoramento. Adicione o CNPJ ${cnpjBR(cnpj)} em
      Monitoramento › Cadastro de ativos para trazer cotas, rentabilidade contra o índice, tracking error e documentos (Fundos.NET) na próxima atualização.</p></div>`;
  const semDados = monit && !X ? `<div class="painel"><p class="sub">Adicionado ao Monitoramento: os dados entram na próxima atualização.</p></div>` : "";
  const RG = FI && FI.regulamento;
  const NOME_TAXA = { global: "Taxa global (administração + gestão)", administracao: "Taxa de administração", gestao: "Taxa de gestão", custodia: "Taxa máxima de custódia" };
  // taxas: cadastro ANBIMA (banco da 4UM) quando houver; senão, o texto do regulamento (Fundos.NET)
  const TA = FI && FI.taxas_anbima;
  const taxasEtf = () => TA && Object.keys(TA).length
    ? Object.entries(TA).map(([k, v]) => [k.replace("Taxa global", "Taxa global (administração + gestão)").replace(/^Taxa (\w)/, (m, l) => `Taxa ${l}`),
        `${v.valor} · cadastro ANBIMA${v.desde ? `, vigente desde ${dataBR(v.desde)}` : ""}`])
    : !RG ? [] : Object.keys(RG.taxas || {}).length
    ? Object.entries(RG.taxas).map(([k, v]) => [NOME_TAXA[k] || k, `${String(v).replace(".", ",")}% a.a.`])
    : [["Taxas", RG.erro || "não encontradas no texto do regulamento"]];
  // linhas com {html} já vêm formatadas (sinal colorido); as demais são texto
  const dadosFundo = () => {
    if (!X) return [];
    const a = X.atual || {}, m = X.m12 || {};
    return [["Patrimônio", `${reais(a.pl)}${a.data ? ` (em ${dataBR(a.data)})` : ""}`], ["Cotistas", num(a.cotistas, 0)],
      ["Rentabilidade em 12 meses", m.etf != null ? `${pct(m.etf, 2)}${m.indice != null ? ` (índice ${pct(m.indice, 2)})` : ""}` : "—"],
      ...(XM ? [["Tracking difference em 12 meses", { html: m.dif != null ? pp(m.dif) : "—" }],
        ["Tracking error em 12 meses (anualizado)", X.te12 != null ? `${num(X.te12 * 100, 2)}%` : X.pendente_indice ? "sem série aberta do índice" : "—"]] : [])];
  };
  const liqEtf = () => !LQ ? [["Liquidez", "sem negociação no arquivo COTAHIST da B3"]]
    : [["Liquidez (média diária, 21 pregões)", `${reais(LQ.vol21)} · negociado em ${LQ.neg21} dos últimos 21 pregões`],
      ...(LQ.ult && LQ.ult.preco != null ? [["Cotação na B3", `R$ ${num(LQ.ult.preco, 2)} (fechamento de ${dataBR(LQ.ult.data)})`]] : [])];
  const cadastro = () => `<div class="painel"><table class="tabela tabela-info" style="border-collapse:separate;border-spacing:0">
      <thead><tr><th colspan="2" style="text-align:center;background:${COR.ambar};color:#fff;font-size:14px;padding:10px 12px;border-radius:10px 10px 0 0">Informações</th></tr></thead><tbody>
      ${[["Código de negociação", f[C.codigo]], ["Nome", f[C.nome]], ["CNPJ", cnpjBR(cnpj)], ["Tipo", tipoNome], ["Administrador", f[C.administrador]],
        ["Cotas emitidas", num(f[C.cotas], 0)], ["Índice de referência", X ? X.indice || "ainda não mapeado no painel" : "—"],
        ["No monitoramento", monit ? "Sim" : "Não"], ...dadosFundo(), ...liqEtf(), ...taxasEtf()].map(([k, v]) => `<tr><td style="text-align:left" class="sub">${k}</td>
        <td style="text-align:left">${v && v.html !== undefined ? v.html : esc(v ?? "—")}</td></tr>`).join("")}
      </tbody></table><div class="nota">Fonte: ${esc(E.meta.fonte || "B3")}, atualizado em ${dataBR(String(E.meta.gerado_em || "").slice(0, 10))}.
        ${RG ? `Taxas: lidas do regulamento vigente no Fundos.NET, entregue em ${esc(String(RG.entrega || "").slice(0, 10))} (<a href="${esc(RG.documento)}" target="_blank" rel="noopener">abrir o regulamento</a>).` : ""}</div></div>`;
  const cartoes = () => {
    const a = X.atual || {}, c = (t, v, s = "") => `<div class="cartao"><div class="rotulo">${t}</div><div class="valor">${v}</div>${s ? `<div class="det">${s}</div>` : ""}</div>`;
    return `<div class="grade-cartoes">${c("Patrimônio", reais(a.pl), a.data ? `em ${dataBR(a.data)}` : "")}${c("Cotistas", num(a.cotistas, 0))}
      ${c("Rentab. 12 meses", X.m12 && X.m12.etf != null ? pct(X.m12.etf, 2) : "—", X.m12 && X.m12.indice != null ? `índice ${pct(X.m12.indice, 2)}` : "")}
      ${XM ? c("Tracking difference 12m", X.m12 && X.m12.dif != null ? pp(X.m12.dif) : "—", "ETF − índice no período") : ""}
      ${XM ? c("Tracking error 12m", X.te12 != null ? `${num(X.te12 * 100, 2)}%` : "—", X.pendente_indice ? "sem série aberta do índice" : "desvio-padrão anualizado") : ""}</div>`;
  };
  const tabelaRent = () => {
    const cel = (m) => (!m || m.etf == null ? "<td>—</td><td>—</td><td>—</td>" : `<td><b>${pct(m.etf, 2)}</b></td><td>${pct(m.indice, 2)}</td><td>${pp(m.dif)}</td>`);
    if (!XM) return `<div class="painel"><h2>Rentabilidade da cota</h2><div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Período</th><th>ETF</th></tr>
      ${[["Último mês" + (X.ultimo_mes ? ` (${mesAno(X.ultimo_mes + "-01")})` : ""), X.mes], ["No ano", X.ano], ["12 meses", X.m12], ["24 meses", X.m24], ["36 meses", X.m36]]
        .map(([n, m]) => `<tr><td style="text-align:left">${n}</td><td><b>${m && m.etf != null ? pct(m.etf, 2) : "—"}</b></td></tr>`).join("")}</table></div>
      <div class="nota">Cota patrimonial do informe diário (Fundos.NET), meses completos, sem o prêmio ou desconto da bolsa.</div></div>`;
    return `<div class="painel"><h2>Rentabilidade × ${esc(X.indice || "índice")}</h2><div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Período</th><th>ETF</th><th>Índice</th><th>Tracking difference</th></tr>
      ${[["Último mês" + (X.ultimo_mes ? ` (${mesAno(X.ultimo_mes + "-01")})` : ""), X.mes], ["No ano", X.ano], ["12 meses", X.m12], ["24 meses", X.m24], ["36 meses", X.m36]]
        .map(([n, m]) => `<tr><td style="text-align:left">${n}</td>${cel(m)}</tr>`).join("")}</table></div>
      <div class="nota">Tracking error (desvio-padrão anualizado da diferença mensal): 12 meses ${X.te12 != null ? `${num(X.te12 * 100, 2)}%` : "—"} · 36 meses ${X.te36 != null ? `${num(X.te36 * 100, 2)}%` : "—"}.
        ${X.pendente_indice ? esc(X.pendente_indice) + "." : ""} Cota patrimonial do informe diário (Fundos.NET), meses completos; índice: ${esc(X.fonte_indice || "—")}.</div></div>`;
  };
  const rot = () => X.meses.map((m) => mesAno(m + "-01"));
  const temIdx = () => X.indice_mensal && X.indice_mensal.length;
  const subCartEtf = () => `<div class="seletor" id="sub-cart-etf" style="margin-bottom:12px">${[["carteira", "Carteira"], ["atualizacao", "Atualização"], ["tracking", "Tracking error"]].map(([k, t]) =>
    `<button data-k="${k}" class="${k === SUB_CART_ETF ? "ativo" : ""}">${t}</button>`).join("")}</div>`;
  const ligarSubCartEtf = () => { const n = document.getElementById("sub-cart-etf"); if (n) n.addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; SUB_CART_ETF = b.dataset.k; desenhar(); }); };
  const desenhar = () => {
    limparGraficos();
    app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos/etf">ETFs</a></div><h1>${esc(f[C.codigo])}</h1>
        <div class="sub">${esc(f[C.nome])} · ${cnpjBR(cnpj)} · ${esc(tipoNome)}${monit ? ' · <span class="etiqueta">monitorado</span>' : ""}</div></div></div>
      <div class="abas" id="abas-etf">${ABAS_ETF.map(([k, n]) => `<a href="javascript:void 0" data-k="${k}" class="${k === ABA_ETF ? "ativo" : ""}">${n}</a>`).join("")}</div>
      <div id="corpo-etf"></div>`;
    const el = document.getElementById("corpo-etf"), aba = ABA_ETF;
    if (aba === "liquidez") {
      // volume médio diário de cada mês (volume do mês ÷ pregões da B3 no mês), desde o primeiro mês com negócio
      if (!LQ) el.innerHTML = '<div class="painel"><p class="sub">Sem negociação deste ETF no arquivo COTAHIST da B3 (os ETFs de renda fixa não aparecem nesse arquivo).</p></div>';
      else {
        const M = CT.meses, med = M.map((m, k) => (LQ.vol[k] != null && CT.pregoes[k] ? LQ.vol[k] / CT.pregoes[k] : null));
        const i0 = med.findIndex((v) => v), nTot = M.length, ano = M[nTot - 1].slice(0, 4);
        const ini = Math.max(i0, JANELA_ETF === "ytd" ? M.findIndex((m) => m.startsWith(ano)) : JANELA_ETF === "tudo" ? 0 : nTot - +JANELA_ETF);
        const sel = `<select class="filtro" id="etf-janela-liq" style="width:auto;min-width:0">${[["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["tudo", `Desde o início (${mesAno(M[i0] + "-01")})`]].map(([k, n]) => `<option value="${k}" ${k === JANELA_ETF ? "selected" : ""}>${n}</option>`).join("")}</select>`;
        el.innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px;align-items:center"><h2 style="margin:0">Volume médio diário negociado</h2>${sel}</div>
            <div class="grade-cartoes" style="margin-bottom:12px"><div class="cartao"><div class="rotulo">Média diária, últimos 21 pregões</div><div class="valor">${reais(LQ.vol21)}</div><div class="det">negociado em ${LQ.neg21} de 21 pregões</div></div></div>
            <div id="g-etf-liq" class="grafico" style="height:380px"></div>
            <div class="nota">Volume negociado no mercado à vista em cada mês dividido pelos pregões da B3 no mês${M[nTot - 1] === new Date().toISOString().slice(0, 7) ? " (mês corrente parcial)" : ""}. Fonte: ${esc(CT.fonte || "B3, COTAHIST")}, atualizado em ${dataBR(String(CT.gerado_em || "").slice(0, 10))}.</div></div>`;
        document.getElementById("etf-janela-liq").addEventListener("change", (ev) => { JANELA_ETF = ev.target.value; desenhar(); });
        grafico(document.getElementById("g-etf-liq"), { rotulos: M.slice(ini).map((m) => mesAno(m + "-01")), eixoEsq: "reais", janela: 1000,
          series: [{ nome: "Volume médio diário", tipo: "bar", cor: COR.ambar, valores: med.slice(ini) }] });
      }
    } else if (!X && aba !== "documentos") el.innerHTML = (aviso || semDados) + (aba === "resumo" ? cadastro() : "");
    else if (aba === "resumo") {
      el.innerHTML = `${notaTE}${cadastro()}`;
    } else if (aba === "patrimonio") {
      // Patrimônio no fim de cada mês, em barras, com o seletor de período
      const S = (FI && FI.serie) || X.serie;
      if (!S || !S.datas.length) el.innerHTML = '<div class="painel"><p class="sub">Sem série de patrimônio para este ETF.</p></div>';
      else {
        const mesesS = S.datas.map((d) => d.slice(0, 7));
        const nTot = mesesS.length, ano = mesesS[nTot - 1].slice(0, 4);
        const ini = JANELA_ETF === "ytd" ? Math.max(0, mesesS.findIndex((m) => m.startsWith(ano))) : JANELA_ETF === "tudo" ? 0 : Math.max(0, nTot - +JANELA_ETF);
        const rot = S.datas.slice(ini).map((d) => mesAno(d)), sel = `<select class="filtro" id="etf-janela-pl" style="width:auto;min-width:0">${[["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["tudo", `Desde o início (${mesAno(S.datas[0])})`]].map(([k, n]) => `<option value="${k}" ${k === JANELA_ETF ? "selected" : ""}>${n}</option>`).join("")}</select>`;
        el.innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px;align-items:center"><h2 style="margin:0">Patrimônio líquido</h2>${sel}</div>
            <div id="g-etf-pl" class="grafico" style="height:380px"></div>
            <div class="nota">Patrimônio no último dia útil de cada mês (último ponto: ${dataBR(S.datas[nTot - 1])}); fonte: informes diários no Fundos.NET.</div></div>`;
        document.getElementById("etf-janela-pl").addEventListener("change", (ev) => { JANELA_ETF = ev.target.value; desenhar(); });
        grafico(document.getElementById("g-etf-pl"), { rotulos: rot, eixoEsq: "reais", janela: 1000, series: [{ nome: "Patrimônio", tipo: "bar", cor: COR.ambar, valores: S.pl.slice(ini) }] });
      }
    } else if (aba === "rentabilidade") {
      const nTot = X.meses.length, ano = X.meses[nTot - 1].slice(0, 4);
      const ini = JANELA_ETF === "ytd" ? X.meses.findIndex((m) => m.startsWith(ano)) : JANELA_ETF === "tudo" ? 0 : Math.max(0, nTot - +JANELA_ETF);
      const Xj = { ...X, meses: X.meses.slice(ini), etf_mensal: X.etf_mensal.slice(ini), indice_mensal: (X.indice_mensal || []).slice(ini) };
      const rotJ = () => Xj.meses.map((m) => mesAno(m + "-01"));
      // tracking error de 12 meses em janela móvel (desvio-padrão das diferenças mensais × √12), em % para o eixo da direita
      const teMovel = () => {
        const d = X.etf_mensal.map((v, k) => (v != null && X.indice_mensal[k] != null ? v - X.indice_mensal[k] : null));
        return d.map((_, k) => {
          if (k < 11) return null;
          const w = d.slice(k - 11, k + 1);
          if (w.some((v) => v == null)) return null;
          const m = w.reduce((a, v) => a + v, 0) / 12;
          return +(Math.sqrt(w.reduce((a, v) => a + (v - m) ** 2, 0) / 11) * Math.sqrt(12) * 100).toFixed(3);
        }).slice(ini);
      };
      const quadroTracking = () => {
        const prod = (xs) => xs.reduce((a, v) => a * (1 + (v ?? 0)), 1) - 1;
        const e = prod(Xj.etf_mensal), i = prod(Xj.indice_mensal), d = Xj.etf_mensal.map((v, k) => v - Xj.indice_mensal[k]).filter((v) => isFinite(v));
        const m = d.reduce((a, v) => a + v, 0) / d.length;
        const te = d.length > 2 ? Math.sqrt(d.reduce((a, v) => a + (v - m) ** 2, 0) / (d.length - 1)) * Math.sqrt(12) : null;
        const nomeJ = { ytd: "no ano", 12: "em 12 meses", 24: "em 24 meses", 36: "em 36 meses", tudo: "desde o início" }[JANELA_ETF];
        return `<div class="grade-cartoes" style="margin-top:12px">${[["ETF " + nomeJ, pct(e, 2)], [`${esc(X.indice || "Índice")} ${nomeJ}`, pct(i, 2)],
          ["Tracking difference", pp(e - i)], ["Tracking error (anualizado)", te != null ? `${num(te * 100, 2)}%` : "—"]]
          .map(([t, v]) => `<div class="cartao"><div class="rotulo">${t}</div><div class="valor">${v}</div></div>`).join("")}</div>
          <div class="nota">Tracking difference: retorno do ETF menos o do índice no período (mostra o custo da taxa e da replicação). Tracking error: desvio-padrão das diferenças mensais de retorno entre o ETF e o índice, anualizado (× √12); mede quanto o ETF oscila em torno do índice.</div>`;
      };
      const dif = null;   // diferença mensal e tracking error ficam em Carteira › Tracking error
      const acumulada = MODO_RENT_ETF === "acumulada";
      el.innerHTML = `${notaTE}<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${acumulada ? `Rentabilidade acumulada${temIdx() ? ": ETF × índice" : " da cota"}` : `Retorno mensal${dif ? " e diferença para o índice" : ""}`}</h2>
          <div style="display:flex;gap:8px;flex-wrap:nowrap;align-items:center"><select class="filtro" id="etf-janela" title="Período" style="width:auto;min-width:0;flex:0 0 auto">${[["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["tudo", `Desde o início (${mesAno(X.meses[0] + "-01")})`]].map(([k, n]) => `<option value="${k}" ${k === JANELA_ETF ? "selected" : ""}>${n}</option>`).join("")}</select><div class="seletor" id="etf-modo">${[["mensal", "Mensal"], ["acumulada", "Acumulada"]].map(([k, n]) => `<button data-k="${k}" class="${k === MODO_RENT_ETF ? "ativo" : ""}">${n}</button>`).join("")}</div></div></div><div id="g-etf-mes" class="grafico" style="height:max(480px, calc(100vh - 290px))"></div>
        ${dif && !acumulada ? `<div class="nota">Linha cinza (eixo da direita, de −0,5% a 0,5%): tracking difference de cada mês (ETF − índice), base do tracking error; linha verde: tracking error de 12 meses em janela móvel, anualizado (12 meses ${X.te12 != null ? `${num(X.te12 * 100, 2)}%` : "—"} · 36 meses ${X.te36 != null ? `${num(X.te36 * 100, 2)}%` : "—"}, anualizado).</div>` : ""}</div>`;
      document.getElementById("etf-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_RENT_ETF = b.dataset.k; desenhar(); });
      document.getElementById("etf-janela").addEventListener("change", (ev) => { JANELA_ETF = ev.target.value; desenhar(); });
      const acum = (rs) => { let a = 1; return rs.map((r) => (r == null ? null : (a *= 1 + r) - 1)); };
      if (acumulada) grafico(document.getElementById("g-etf-mes"), { rotulos: rotJ(), eixoEsq: "pct", janela: 1000,
        series: [{ nome: f[C.codigo], tipo: "line", cor: COR.ambar, valores: acum(Xj.etf_mensal) },
          ...(temIdx() ? [{ nome: X.indice || "Índice", tipo: "line", cor: COR.azul, valores: acum(Xj.indice_mensal) }] : [])] });
      else grafico(document.getElementById("g-etf-mes"), { rotulos: rotJ(), eixoEsq: "pct", eixoDir: dif ? "pp" : null, limitesDir: [-0.5, 0.5, 0.25], janela: 1000,
        // eixo da esquerda simétrico, com 4 intervalos como o da direita: o zero dos dois fica na mesma altura
        limitesEsq: dif ? (() => { const m = Math.ceil(Math.max(...[...Xj.etf_mensal, ...Xj.indice_mensal].filter((v) => v != null).map(Math.abs)) * 50) / 50; return [-m, m, m / 2]; })() : null,
        series: [{ nome: f[C.codigo], tipo: "bar", cor: COR.ambar, valores: Xj.etf_mensal },
          ...(temIdx() ? [{ nome: X.indice || "Índice", tipo: "bar", cor: COR.azul, valores: Xj.indice_mensal }] : [])] });
    } else if (aba === "carteira" && SUB_CART_ETF === "tracking") {
      // Carteira › Tracking error: diferença mensal (ETF − índice) e tracking error de 12 meses em janela móvel
      const navC = subCartEtf();
      if (!temIdx()) { el.innerHTML = navC + '<div class="painel"><p class="sub">Sem série do índice de referência para este ETF: não há como medir o tracking error.</p></div>'; }
      else {
        const nTot = X.meses.length, ano = X.meses[nTot - 1].slice(0, 4);
        const ini = JANELA_ETF === "ytd" ? X.meses.findIndex((m) => m.startsWith(ano)) : JANELA_ETF === "tudo" ? 0 : Math.max(0, nTot - +JANELA_ETF);
        const d = X.etf_mensal.map((v, k) => (v != null && X.indice_mensal[k] != null ? v - X.indice_mensal[k] : null));
        const te = d.map((_, k) => { if (k < 11) return null; const w = d.slice(k - 11, k + 1); if (w.some((v) => v == null)) return null;
          const m = w.reduce((a, v) => a + v, 0) / 12; return +(Math.sqrt(w.reduce((a, v) => a + (v - m) ** 2, 0) / 11) * Math.sqrt(12) * 100).toFixed(3); });
        const ms = X.meses.slice(ini), dj = d.slice(ini).map((v) => (v == null ? null : +(v * 100).toFixed(3))), tj = te.slice(ini);
        const prod = (xs) => xs.reduce((a, v) => a * (1 + (v ?? 0)), 1) - 1;
        const e = prod(X.etf_mensal.slice(ini)), i = prod(X.indice_mensal.slice(ini));
        const nomeJ = { ytd: "no ano", 12: "em 12 meses", 24: "em 24 meses", 36: "em 36 meses", tudo: "desde o início" }[JANELA_ETF];
        el.innerHTML = `${navC}<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Tracking difference e tracking error: ${esc(f[C.codigo])} × ${esc(X.indice || "índice")}</h2>
            <select class="filtro" id="etf-janela-te" style="width:auto;min-width:0">${[["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["tudo", `Desde o início (${mesAno(X.meses[0] + "-01")})`]].map(([k, n]) => `<option value="${k}" ${k === JANELA_ETF ? "selected" : ""}>${n}</option>`).join("")}</select></div>
          <div id="g-etf-te" class="grafico" style="height:420px"></div>
          <div class="nota">Barras: tracking difference de cada mês (retorno do ETF − retorno do índice, em pontos percentuais; mostra o custo da taxa e da replicação). Linha: tracking error de 12 meses em janela móvel, desvio-padrão anualizado (× √12) das diferenças mensais; mede quanto o ETF oscila em torno do índice.</div></div>`;
        document.getElementById("etf-janela-te").addEventListener("change", (ev) => { JANELA_ETF = ev.target.value; desenhar(); });
        grafico(document.getElementById("g-etf-te"), { rotulos: ms.map((m) => mesAno(m + "-01")), eixoEsq: "pp", eixoDir: "pp", janela: 1000,
          limitesEsq: [-0.5, 0.5, 0.25], limitesDir: [-0.5, 0.5, 0.25],   // os dois eixos de −0,5% a 0,5%: zero na mesma altura
          series: [{ nome: "Tracking difference mensal (ETF − índice)", tipo: "bar", cor: COR.roxo, valores: dj },
            { nome: "Tracking error 12m (anualizado)", tipo: "line", cor: COR.verde, eixo: "dir", valores: tj }] });
      }
      ligarSubCartEtf();
    } else if (aba === "carteira" && SUB_CART_ETF === "atualizacao") {
      // Carteira › Atualização: o que mudou na carteira do mês escolhido em relação à do mês anterior
      const CT = (FI && FI.carteiras) || {}, meses = Object.keys(CT).sort().reverse();
      if (meses.length < 2) el.innerHTML = subCartEtf() + '<div class="painel"><p class="sub">É preciso ter ao menos duas carteiras lidas para comparar.</p></div>';
      else {
        if (!CT[MES_ETF] || meses.indexOf(MES_ETF) === meses.length - 1) MES_ETF = meses[0];
        const selM = `<select class="filtro" id="etf-mes-at" style="width:auto">${meses.slice(0, -1).map((m) =>
          `<option value="${m}" ${m === MES_ETF ? "selected" : ""}>${mesAno(m + "-01")}</option>`).join("")}</select>`;
        el.innerHTML = `${subCartEtf()}${mudancasCarteiraEtf(CT, meses, MES_ETF, selM)}`;
        document.getElementById("etf-mes-at").addEventListener("change", (ev) => { MES_ETF = ev.target.value; desenhar(); });
      }
      ligarSubCartEtf();
    } else if (aba === "carteira") {
      const CT = (FI && FI.carteiras) || {}, meses = Object.keys(CT).sort().reverse();
      if (!meses.length) { el.innerHTML = subCartEtf() + '<div class="painel"><p class="sub">Carteira ainda não lida para este ETF (entra quando o ETF tiver a ficha gerada).</p></div>'; ligarSubCartEtf(); }
      else {
        if (!CT[MES_ETF]) MES_ETF = meses[0];
        const c = CT[MES_ETF], tot = c.pl || c.ativos.reduce((a, x) => a + x[2], 0), N = 12, pos = c.ativos.filter((x) => x[2] > 0);
        const fatias = pos.slice(0, N).map((x) => ({ name: x[0], value: x[2] }));
        if (pos.length > N) fatias.push({ name: `Outros (${pos.length - N})`, value: pos.slice(N).reduce((a, x) => a + x[2], 0) });
        el.innerHTML = `${subCartEtf()}<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Carteira de ${mesAno(MES_ETF + "-01")}</h2>
            <select class="filtro" id="etf-mes">${meses.map((m) => `<option value="${m}" ${m === MES_ETF ? "selected" : ""}>${mesAno(m + "-01")}</option>`).join("")}</select></div>
          <div id="g-etf-pizza" class="grafico" style="height:460px"></div>
          <div class="nota">Patrimônio ${reais(c.pl)} · ${c.ativos.length} ativos · ${meses.length} carteiras desde ${mesAno(meses[meses.length - 1] + "-01")} ·
            fonte: Composição da Carteira (CDA) no Fundos.NET, valor de mercado no fim do mês · <a href="${esc(c.link)}" target="_blank" rel="noopener">abrir o documento</a></div></div>
          <div class="painel"><h2>Ativos (${c.ativos.length})</h2><div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Ativo</th><th style="text-align:left">Tipo</th><th>Valor</th><th>% do patrimônio</th></tr>
            ${c.ativos.map((x) => `<tr><td style="text-align:left">${esc(x[0])}</td><td style="text-align:left">${esc(x[1])}</td><td>${reais(x[2])}</td><td>${pct(x[2] / tot, 2)}</td></tr>`).join("")}</table></div></div>`;
        const g = echarts.init(document.getElementById("g-etf-pizza"), null, { renderer: "canvas" });
        graficos.push(g);
        g.setOption({ color: [...PALETA_DATAS, "#2E4A10", "#A8D46F", "#707070", "#D9EEC0", "#3A3A3A", "#7FA94A", "#E0E0E0"],
          textStyle: { fontFamily: "Montserrat" },
          tooltip: { trigger: "item", formatter: (p) => `${esc(p.name)}<br><b>${reais(p.value)}</b> · ${num(p.percent, 2)}%` },
          series: [{ type: "pie", radius: ["35%", "70%"], center: ["50%", "52%"], data: fatias, label: { formatter: (p) => `${p.name}\n${num(p.percent, 1)}%`, color: COR.texto, fontSize: 11 } }] });
        document.getElementById("etf-mes").addEventListener("change", (ev) => { MES_ETF = ev.target.value; desenhar(); });
        ligarSubCartEtf();
      }
    } else if (aba === "documentos") {
      el.innerHTML = docs.length ? `<div class="painel"><h2>Documentos (${docs.length})</h2><div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Tipo</th><th>Referência</th><th>Entrega</th><th>Documento</th></tr>
        ${docs.map((d) => `<tr><td style="text-align:left">${esc(d.tipo || d.categoria || "—")}${d.especie ? `<div class="sub">${esc(d.especie)}</div>` : ""}</td><td>${esc(d.referencia || "—")}</td>
          <td>${esc(d.entrega || "—")}</td><td><a href="${esc(d.link)}" target="_blank" rel="noopener">abrir</a></td></tr>`).join("")}</table></div>
        <div class="nota">Fonte: ${esc(FN.fonte || "Fundos.NET")}${FN.gerado_em ? `, consultado em ${dataHoraBR(FN.gerado_em)}` : ""}.</div></div>` : (aviso || semDados || '<div class="painel"><p class="sub">Nenhum documento encontrado.</p></div>');
    }
    document.getElementById("abas-etf").addEventListener("click", (ev) => { const a = ev.target.closest("a[data-k]"); if (!a) return; ABA_ETF = a.dataset.k; desenhar(); });
  };
  desenhar();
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
const abasEstruturados = () => "";
let SUB_RENT_FII = "rentabilidade";   // página do FII: subseção da aba Rentabilidade (rentabilidade ou rendimentos)

/* ---------- Produtos › Monitoramento: fundos monitorados pelo time ----------
   A lista fica no navegador de quem usa (localStorage); Exportar/Importar levam a lista para outra pessoa ou computador. */
const CHAVE_MONITORAMENTO = "monitoramento_fundos";
let MES_CARTEIRA = "";   // página do fundo: mês escolhido na carteira (fundos monitorados)
// ---------- contatos das gestoras (só no servidor local: dado pessoal, fora do Git e do site publicado) ----------
let CONTATOS_CACHE = null;
async function listaContatos(forcar = false) {
  if (CONTATOS_CACHE && !forcar) return CONTATOS_CACHE;
  try {
    const r = await fetch("/api/contatos", { cache: "no-store" });
    CONTATOS_CACHE = r.ok && (r.headers.get("content-type") || "").includes("json") ? (await r.json()).lista || [] : [];
  } catch (e) { CONTATOS_CACHE = []; }
  return CONTATOS_CACHE;
}
// quadro "Contato" no fim da aba Informações: contatos da gestora do fundo (pelo CNPJ da gestora)
async function contatoNaPagina(el, cnpjGestor) {
  const c = String(cnpjGestor || "").replace(/\D/g, "");
  if (!el || c.length !== 14) return;
  const cs = (await listaContatos()).filter((x) => x.gestora_id === c);
  if (!cs.length || !el.isConnected) return;
  el.insertAdjacentHTML("beforeend", `<div class="painel" style="margin-top:14px"><table class="tabela tabela-info" style="border-collapse:separate;border-spacing:0">
    <thead><tr><th colspan="4" style="text-align:center;background:${COR.ambar};color:#fff;font-size:14px;padding:10px 12px;border-radius:10px 10px 0 0">Contato</th></tr>
    <tr><th style="background:${COR.azul};color:#fff">Nome</th><th style="background:${COR.azul};color:#fff">Cargo</th><th style="background:${COR.azul};color:#fff">E-mail</th><th style="background:${COR.azul};color:#fff">Telefone</th></tr></thead>
    <tbody>${cs.map((x) => `<tr><td>${esc(x.nome)}</td><td>${esc(x.cargo || "—")}</td><td>${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : "—"}</td><td>${esc(x.telefone || "—")}</td></tr>`).join("")}</tbody></table>
    <div class="nota">Contatos de ${esc(cs[0].gestora_nome)} cadastrados no Monitoramento (só neste computador).</div></div>`);
}
// Produtos › Contatos: todos os contatos (onshore e offshore) numa tabela, com filtro por lado e busca
let FILTRO_CONT = { lado: "", q: "" };
async function paginaContatos() {
  let servidor = true;
  try { const r = await fetch("/api/contatos", { cache: "no-store" }); servidor = r.ok && (r.headers.get("content-type") || "").includes("json"); } catch (e) { servidor = false; }
  app.innerHTML = `<div class="cabecalho"><div><h1>Contatos</h1><div class="sub">Produtos › Contatos · contatos das gestoras cadastrados no Monitoramento (onshore e offshore)</div></div></div>
    ${servidor ? `<div class="painel" style="margin-bottom:14px"><div class="filtros-fundos" style="justify-content:flex-start">
        <input id="cq" class="filtro" type="search" placeholder="Gestora, nome, cargo ou e-mail" value="${esc(FILTRO_CONT.q)}" style="min-width:320px">
        <select id="clado" class="filtro">${[["", "Onshore e offshore"], ["onshore", "Onshore"], ["offshore", "Offshore"]].map(([k, t]) => `<option value="${k}" ${k === FILTRO_CONT.lado ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
      <div class="painel"><h2 id="ctit">Contatos</h2><div id="ccorpo"></div>
        <div class="nota">Guardados só neste computador (config/contatos.local.json). Para incluir ou remover: Monitoramento › Cadastro de contatos (onshore) ou Offshore › Monitoramento.</div></div>`
      : '<div class="painel"><p class="sub">Os contatos ficam só no computador do time: abra o painel pelo servidor local do projeto.</p></div>'}`;
  if (!servidor) return;
  const todos = await listaContatos(true);
  const norm = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const desenhar = () => {
    const q = norm(FILTRO_CONT.q).split(/\s+/).filter(Boolean);
    const l = todos.filter((x) => (!FILTRO_CONT.lado || (x.lado || "onshore") === FILTRO_CONT.lado)
      && q.every((p) => norm(`${x.gestora_nome} ${x.nome} ${x.cargo} ${x.email}`).includes(p)))
      .sort((a, b) => `${a.gestora_nome}${a.nome}`.localeCompare(`${b.gestora_nome}${b.nome}`, "pt-BR"));
    document.getElementById("ctit").textContent = `Contatos (${l.length})`;
    document.getElementById("ccorpo").innerHTML = l.length ? `<div class="rolagem"><table class="tabela tabela-compacta" id="tab-contatos" style="table-layout:fixed;min-width:820px">
      <colgroup><col style="width:10%"><col style="width:18%"><col style="width:20%"><col style="width:15%"><col style="width:23%"><col style="width:14%"></colgroup>
      <tr><th>Lado</th><th style="text-align:left">Gestora</th><th style="text-align:left">Nome</th><th style="text-align:left">Cargo</th><th style="text-align:left">E-mail</th><th style="text-align:left">Telefone</th></tr>
      ${l.map((x) => `<tr><td>${(x.lado || "onshore") === "offshore" ? "Offshore" : "Onshore"}</td>
        <td style="text-align:left;font-weight:600;white-space:normal" title="${esc(x.gestora_nome)}">${esc(gestorCurto(x.gestora_nome))}</td>
        <td style="text-align:left;white-space:normal">${esc(x.nome)}</td><td style="text-align:left;white-space:normal" class="sub">${esc(x.cargo || "—")}</td>
        <td style="text-align:left;overflow-wrap:anywhere;white-space:normal">${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : "—"}</td>
        <td style="text-align:left;white-space:nowrap">${esc(x.telefone || "—")}</td></tr>`).join("")}</table></div>` : '<p class="sub">Nenhum contato com esses filtros.</p>';
    ordenavel(document.getElementById("tab-contatos"));
  };
  desenhar();
  document.getElementById("cq").addEventListener("input", (ev) => { FILTRO_CONT.q = ev.target.value; desenhar(); });
  document.getElementById("clado").addEventListener("change", (ev) => { FILTRO_CONT.lado = ev.target.value; desenhar(); });
}
// aba Cadastro de contatos (onshore e offshore): mesmo formato do cadastro de ativos
const ESTADO_CONT = { editando: false, resultado: "" };
async function painelContatos(el, lado, redesenhar) {
  let servidor = true;
  try { const r = await fetch("/api/contatos", { cache: "no-store" }); servidor = r.ok && (r.headers.get("content-type") || "").includes("json"); } catch (e) { servidor = false; }
  if (!servidor) { el.innerHTML = '<div class="painel"><p class="sub">Os contatos ficam só no computador do time: abra o painel pelo servidor local do projeto para ver e cadastrar.</p></div>'; return; }
  const todos = await listaContatos(true), lista = todos.filter((x) => (x.lado || "onshore") === lado);
  let gest = [];
  if (lado === "onshore") { try { gest = (await (await fetch("/api/gestoras")).json()).lista || []; } catch (e) { gest = []; } }
  else gest = [...new Set(lista.map((x) => x.gestora_nome))].sort().map((n) => [`off:${n.toUpperCase()}`, n]);
  const porNome = Object.fromEntries(gest.map(([id, n]) => [n.toUpperCase(), [id, n]]));
  const ed = ESTADO_CONT.editando;
  const post = async (corpo) => (await fetch("/api/contatos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) })).json();
  el.innerHTML = `<div class="painel" style="margin-bottom:14px"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Adicionar contato</h2>
      <div class="seletor">${ed ? '<button id="cont-remover">Remover selecionados</button><button id="cont-cancelar">Cancelar</button>' : '<button id="cont-editar">✎ Editar</button>'}</div></div>
    <div style="display:grid;grid-template-columns:2fr 1.5fr 1fr 1.6fr 1fr auto;gap:8px;align-items:center">
      <input id="cont-gestora" class="filtro" list="cont-gestoras" placeholder="Gestora (${lado === "onshore" ? "escolha na lista" : "nome"})" style="min-width:0;width:100%">
      <datalist id="cont-gestoras">${gest.map(([, n]) => `<option value="${esc(n)}">`).join("")}</datalist>
      <input id="cont-nome" class="filtro" placeholder="Nome" style="min-width:0;width:100%"><input id="cont-cargo" class="filtro" placeholder="Cargo" style="min-width:0;width:100%">
      <input id="cont-email" class="filtro" placeholder="E-mail" style="min-width:0;width:100%"><input id="cont-tel" class="filtro" placeholder="Telefone" style="min-width:0;width:100%">
      <button id="cont-adicionar" class="botao" style="white-space:nowrap">Adicionar</button></div>
    <div id="cont-resultado" style="margin-top:8px">${ESTADO_CONT.resultado || ""}</div></div>
  <div class="painel"><h2>Contatos (${lista.length})</h2><div class="sub">Guardados só neste computador (config/contatos.local.json, fora do Git e do site publicado). Aparecem no quadro Contato de todos os fundos da gestora.</div>
    ${lista.length ? `<div class="rolagem" style="margin-top:10px"><table class="tabela tabela-compacta" id="tab-cont" style="table-layout:fixed;min-width:760px">
      <colgroup>${ed ? '<col style="width:36px">' : ""}<col style="width:20%"><col style="width:22%"><col style="width:16%"><col style="width:26%"><col style="width:16%"></colgroup>
      <tr>${ed ? "<th></th>" : ""}<th style="text-align:left">Gestora</th><th style="text-align:left">Nome</th><th style="text-align:left">Cargo</th><th style="text-align:left">E-mail</th><th style="text-align:left">Telefone</th></tr>
      ${lista.map((x) => `<tr data-id="${esc(x.id)}">${ed ? '<td><input type="checkbox" class="cont-sel"></td>' : ""}
        <td style="text-align:left;font-weight:600;white-space:normal" title="${esc(x.gestora_nome)}">${esc(gestorCurto(x.gestora_nome))}</td>
        <td style="text-align:left;white-space:normal">${esc(x.nome)}</td><td style="text-align:left;white-space:normal" class="sub">${esc(x.cargo || "—")}</td>
        <td style="text-align:left;overflow-wrap:anywhere;white-space:normal">${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : "—"}</td>
        <td style="text-align:left;white-space:nowrap">${esc(x.telefone || "—")}</td></tr>`).join("")}</table></div>`
      : '<p class="sub">Nenhum contato cadastrado.</p>'}</div>`;
  ESTADO_CONT.resultado = "";
  ordenavel(document.getElementById("tab-cont"));
  document.getElementById("cont-adicionar").addEventListener("click", async () => {
    const g = document.getElementById("cont-gestora").value.trim(), nome = document.getElementById("cont-nome").value.trim();
    const achou = porNome[g.toUpperCase()] || (lado === "offshore" && g ? [`off:${g.toUpperCase()}`, g] : null);
    if (!achou || !nome) { document.getElementById("cont-resultado").innerHTML = `<p class="neg">${!nome ? "Digite o nome do contato." : "Escolha a gestora na lista."}</p>`; return; }
    await post({ adicionar: [{ nome, cargo: document.getElementById("cont-cargo").value, email: document.getElementById("cont-email").value, telefone: document.getElementById("cont-tel").value,
      gestora_id: achou[0], gestora_nome: achou[1], lado }] });
    ESTADO_CONT.resultado = `<p class="pos">Contato adicionado: ${esc(nome)} (${esc(gestorCurto(achou[1]))}).</p>`;
    redesenhar();
  });
  if (!ed) { document.getElementById("cont-editar").addEventListener("click", () => { ESTADO_CONT.editando = true; redesenhar(); }); return; }
  document.getElementById("cont-cancelar").addEventListener("click", () => { ESTADO_CONT.editando = false; redesenhar(); });
  document.getElementById("cont-remover").addEventListener("click", async () => {
    const sel = [...document.querySelectorAll("#tab-cont tr[data-id]")].filter((tr) => tr.querySelector(".cont-sel").checked).map((tr) => tr.dataset.id);
    if (!sel.length || !confirm(`Remover ${sel.length} contato(s)?`)) return;
    await post({ remover: sel }); ESTADO_CONT.editando = false; ESTADO_CONT.resultado = `<p class="pos">Removidos: ${sel.length}.</p>`; redesenhar();
  });
}

const ABAS_MONITORAMENTO = [["monitoramento", "Monitoramento"], ["carteira", "Ativos monitorados"], ["ativos", "Cadastro de ativos"], ["contatos", "Cadastro de contatos"]];
const ESTADO_ATIVOS = { modo: "fundo", editando: false, resultado: "" };
// ordenar uma tabela clicando no cabeçalho: texto de A a Z (e Z a A), números e datas do maior para o menor (e o inverso).
// Lê o valor dos seletores e campos de data da célula; "—" e vazio ficam sempre no fim.
function ordenavel(tabela) {
  if (!tabela) return;
  const cab = tabela.querySelector("tr"), estado = { col: -1, asc: true };
  const valor = (td) => {
    const el = td.querySelector("select, input:not([type=checkbox])");
    const t = (el ? el.value : td.innerText).trim();
    if (!t || t === "—") return null;
    let m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (m) return +new Date(`${m[3]}-${m[2]}-${m[1]}`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return +new Date(t);
    m = t.replace(/R\$\s*/, "").replace(/\./g, "").replace(",", ".").match(/^-?\d+(\.\d+)?/);
    if (m && /^[-R$\s\d.,%]+(bi|mi|mil)?$/.test(t)) return +m[0] * (/bi$/.test(t) ? 1e9 : /mi$/.test(t) ? 1e6 : /mil$/.test(t) ? 1e3 : 1);
    return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  };
  [...cab.children].forEach((th, i) => {
    if (!th.textContent.trim()) return;
    th.style.cursor = "pointer"; th.title = "Clique para ordenar";
    th.addEventListener("click", () => {
      estado.asc = estado.col === i ? !estado.asc : true; estado.col = i;
      const linhas = [...tabela.querySelectorAll("tr")].slice(1), vals = linhas.map((tr) => [tr, valor(tr.children[i])]);
      const numerica = vals.some(([, v]) => typeof v === "number");
      vals.sort(([, a], [, b]) => {
        if (a == null) return 1; if (b == null) return -1;
        const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "pt-BR");
        return (numerica ? -c : c) * (estado.asc ? 1 : -1);   // números: maior primeiro; texto: A a Z
      });
      const pai = linhas[0] ? linhas[0].parentNode : tabela;
      vals.forEach(([tr]) => pai.appendChild(tr));
      [...cab.children].forEach((x, j) => { x.dataset.seta = j === i ? (estado.asc ? "▾" : "▴") : ""; x.textContent = x.textContent.replace(/ [▾▴]$/, "") + (j === i ? ` ${estado.asc ? "▾" : "▴"}` : ""); });
    });
  });
}
// nome-chave do gestor: tira razão social e termos genéricos ("GESTÃO DE RECURSOS LTDA" etc.); o nome completo fica no title
function gestorCurto(g) {
  if (!g) return "—";
  let t = String(g).toUpperCase().replace(/\s+/g, " ").trim();
  const fora = [/\bLTDA\.?/g, /\bS\.?\s?A\.?(?=\s|$)/g, /\bEIRELI\b/g, /\bME\b/g, /&\s*CORRETORA DE SEGUROS/g, /\bCORRETORA DE SEGUROS\b/g,
    /\bDISTRIBUIDORA DE T[IÍ]TULOS E VALORES MOBILI[AÁ]RIOS\b/g, /\bDTVM\b/g, /\bGEST[AÃ]O DE RECURSOS\b/g, /\bGEST[AÃ]O E ADMINISTRA[CÇ][AÃ]O DE RECURSOS\b/g,
    /\bADMINISTRADORA DE RECURSOS\b/g, /\bADMINISTRA[CÇ][AÃ]O DE RECURSOS\b/g, /\bGESTORA DE RECURSOS\b/g, /\bASSET MANAGEMENT\b/g, /\bGEST[AÃ]O DE INVESTIMENTOS\b/g,
    /\bINVESTIMENTOS\b/g, /\bGESTORA\b/g, /\bGEST[AÃ]O\b/g, /\bBRASIL\b/g, /\bE\s*$/g];
  for (const re of fora) t = t.replace(re, " ");
  t = t.replace(/\s+[-–,.&]+\s*$/g, "").replace(/\s+/g, " ").trim();
  return t || String(g);
}
// dias desde a última atualização de um ativo monitorado
// dias até a próxima revisão: última atualização + periodicidade do prazo − hoje. Verde com folga, amarelo com 15 dias ou menos,
// vermelho e negativo quando passou do prazo. Prazo combinado (ex.: Mensal/Semestral) usa o menor; Sob demanda e Verificar não têm data.
const DIAS_PRAZO = { "Mensal": 30, "Trimestral": 91, "Semestral": 182, "Anual": 365, "Mensal/Trimestral": 30, "Mensal/Semestral": 30 };
function diasRevisao(atualizacao, prazo) {
  const n = DIAS_PRAZO[prazo];
  if (!atualizacao || !n) return '<span class="sub">—</span>';
  const prox = new Date(atualizacao); prox.setDate(prox.getDate() + n);
  const d = Math.round((prox - new Date(new Date().toISOString().slice(0, 10))) / 86400000);
  const cor = d < 0 ? "#C0392B" : d <= 15 ? "#D4A017" : "#5E9021";
  return `<b style="color:${cor}" title="Próxima revisão: ${dataBR(prox.toISOString().slice(0, 10))}">${d}</b>`;
}
const diasDesde = (d) => (d ? Math.max(0, Math.round((new Date(new Date().toISOString().slice(0, 10)) - new Date(d)) / 86400000)) : "—");
// opções do cadastro de ativos monitorados (definidas pelo usuário em 18/11/2026)
const PRAZOS_MONIT = ["Mensal", "Trimestral", "Semestral", "Anual", "Mensal/Trimestral", "Mensal/Semestral", "Sob demanda", "Verificar"];
const OBJETIVOS_MONIT = ["Resumo", "Aprofundamento", "Check tracking error/AUM", "Acompanhamento da carta", "Comparar NTN-B de referência/Evolução AUM",
  "Acompanhamento da finalização", "Carta mensal/Call semestral", "Observação"];   // só estes (definição do usuário)
// lista de opções; um valor antigo que não está na lista continua aparecendo para não se perder
const selecaoMonit = (cls, opcoes, atual, estilo, campo = "") => `<select class="filtro ${cls}" data-campo="${campo}" style="${estilo}"><option value="">—</option>
  ${opcoes.map((o) => `<option ${o === atual ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;   // aba Ativos: fundos ou empresas, edição (remover, prazo, objetivo)
const SUBS_MONIT = [["fundos", "Fundos monitorados"], ["etfs", "ETFs"], ["empresas", "Empresas"]];
let SUB_MONIT = "fundos";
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
      return ESTADO_MONIT.lista.map((x) => ({ cnpj: x.cnpj, desde: x.desde, prazo: x.prazo, objetivo: x.objetivo, monitoramento: x.monitoramento, observacao: x.observacao, atualizacao: x.atualizacao }));
    }
  } catch (e) { /* sem servidor local */ }
  try {
    const r = await fetch("dados/monitoramento/lista.json", { cache: "no-cache" });
    if (r.ok) {
      const j = await r.json();
      if ((j.lista || []).length) { MODO_MONIT = "publicado"; return j.lista.map((x) => ({ cnpj: x.cnpj, desde: x.desde, prazo: x.prazo, objetivo: x.objetivo, monitoramento: x.monitoramento, observacao: x.observacao, atualizacao: x.atualizacao })); }
    }
  } catch (e) { /* sem lista publicada */ }
  MODO_MONIT = "local";
  return lerMonitorados();
}
async function alterarMonitorados({ adicionar = [], remover = [], editar = null }, base, datas = {}) {
  if (MODO_MONIT === "servidor") {
    const r = await fetch("/api/monitoramento", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adicionar, remover, editar }) });
    return r.json();
  }
  if (MODO_MONIT === "publicado") return { erro: "No site publicado a lista do projeto é só para leitura.", novos: [], recusados: [], repetidos: [], removidos: [] };
  const atual = lerMonitorados(), ja = new Set(atual.map((x) => x.cnpj)), hoje = new Date().toISOString().slice(0, 10);
  const novos = adicionar.filter((c) => !ja.has(c) && base[c]), recusados = adicionar.filter((c) => !ja.has(c) && !base[c]), repetidos = adicionar.filter((c) => ja.has(c));
  const removidos = atual.filter((x) => remover.includes(x.cnpj)).map((x) => x.cnpj);
  const salvo = gravarMonitorados([...atual.filter((x) => !remover.includes(x.cnpj)).map((x) => (editar && editar[x.cnpj] ? { ...x, ...editar[x.cnpj] } : x)),
    ...novos.map((c) => ({ cnpj: c, desde: datas[c] || hoje }))]);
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
async function alterarEmpresasMonit({ adicionar = [], remover = [], editar = null }) {
  if (MODO_MONIT_EMP === "servidor") {
    const r = await fetch("/api/monitoramento_empresas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adicionar, remover, editar }) });
    return r.json();
  }
  if (MODO_MONIT_EMP === "publicado") return { erro: "No site publicado a lista do projeto é só para leitura.", novos: [], recusados: [], repetidos: [], removidos: [] };
  const atual = lerEmpresasLocal(), ja = new Set(atual.map((x) => x.ticker)), hoje = new Date().toISOString().slice(0, 10);
  const existe = new Set(INDICE.map((e) => e.id));
  const novos = adicionar.filter((t) => !ja.has(t) && existe.has(t)), recusados = adicionar.filter((t) => !ja.has(t) && !existe.has(t)), repetidos = adicionar.filter((t) => ja.has(t));
  const removidos = atual.filter((x) => remover.includes(x.ticker)).map((x) => x.ticker);
  const nomeEmp = (t) => (INDICE.find((e) => e.id === t) || {}).nome || t;
  let salvo = true;
  try { localStorage.setItem(CHAVE_MONIT_EMPRESAS, JSON.stringify([...atual.filter((x) => !remover.includes(x.ticker)).map((x) => (editar && editar[x.ticker] ? { ...x, ...editar[x.ticker] } : x)), ...novos.map((t) => ({ ticker: t, nome: nomeEmp(t), desde: hoje }))])); }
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

// Monitoramento: rentabilidade e tracking error dos ETFs monitorados (pipeline/etf_desempenho.py)
function painelEtfs(etfs, D) {
  if (!etfs.length) return "";
  const E = (D && D.etfs) || {};
  const pp = (x) => (x == null ? "—" : `<span class="${x >= 0 ? "pos" : "neg"}">${x >= 0 ? "+" : ""}${num(x * 100, 2)} p.p.</span>`);
  const cel = (m) => (!m || m.etf == null ? "—" : `<span class="${classeSinal(m.etf)}">${pct(m.etf, 2)}</span>`);   // só o retorno do ETF (a comparação com o índice fica na página do ETF)
  const linhas = etfs.map(({ cnpj: c }) => {
    const x = E[c];
    if (!x) return `<tr><td style="text-align:left">${cnpjBR(c)}</td><td colspan="8" class="sub" style="text-align:left">Cálculo entra na próxima atualização.</td></tr>`;
    const a = x.atual || {};
    const mk = x.mercado;
    // bolinha vermelha antes do índice quando não há série dele (o motivo aparece ao passar o mouse)
    const bol = x.pendente_indice ? `<span class="neg" style="cursor:help" title="Sem série do índice: ${esc(x.pendente_indice.replace(/^[^:]*:\s*/, ""))}">●</span> ` : "";
    return `<tr><td><a href="#/produtos/etf/${c}"><b>${esc(x.sigla)}11</b></a><div class="sub">${bol}${esc(x.indice || "índice não mapeado")}</div></td>
      <td>${reais(a.pl)}</td>
      <td>${x.te12 != null ? `${num(x.te12 * 100, 2)}%` : "—"}</td>
      <td>${cel(x.mes)}</td><td>${cel(x.ano)}</td><td>${cel(x.m12)}</td><td>${cel(x.m24)}</td>
      <td>${a.data ? dataBR(a.data) : "—"}</td>
      <td>${mk ? reais(mk.vol21) : "-"}</td></tr>
`;
  }).join("");
  return `<div class="painel largo"><h2>ETFs monitorados: rentabilidade e tracking error</h2><div class="rolagem"><table class="tabela tabela-fundos" style="table-layout:fixed;min-width:980px">
    <colgroup><col style="width:19%"><col style="width:10%"><col style="width:10%"><col style="width:9%"><col style="width:9%"><col style="width:9%"><col style="width:9%"><col style="width:12%"><col style="width:13%"></colgroup>
    <tr><th style="text-align:left">ETF / índice</th><th>Patrimônio</th><th>Tracking error (12m)</th><th>No mês</th><th>No ano</th><th>12 meses</th><th>24 meses</th>
      <th>Data da cota</th><th>Liquidez</th></tr>${linhas}</table></div>
    <div class="nota">Rentabilidade pela cota patrimonial do informe diário de cada ETF no Fundos.NET (sem o prêmio ou desconto da bolsa), nos meses completos.
      Índices: Ibovespa e Small Cap da B3; S&P 500 do FRED convertido pelo dólar PTAX do Banco Central; IMA-B 5+, IRF-M P2 e IDkA Pré 3 anos da ANBIMA (os dois últimos pelo banco da 4UM). Retornos do ETF pela cota; a comparação com o índice fica na página de cada ETF. Tracking error: desvio-padrão anualizado da diferença mensal de retornos (√12), em 12 meses.
      Liquidez: volume financeiro médio por pregão nos últimos 21 pregões (B3, COTAHIST, banco da 4UM); "-" quando o papel não está nas cotações do banco.
      ● Sem série aberta do índice (só a rentabilidade do ETF): ${[...new Set(etfs.map(({ cnpj: c }) => E[c]).filter((x) => x && x.pendente_indice)
        .map((x) => `${x.sigla}11 (${x.pendente_indice.replace(/^[^:]*:\s*/, "")})`))].join("; ") || "nenhum"}.
      Só os ETFs da lista de monitoramento. ${D && D.gerado_em ? `Calculado em ${dataHoraBR(D.gerado_em)}.` : ""}</div></div>`;
}

async function paginaMonitoramento() {
  const [geral, est, etf] = await Promise.all([dadosGz("dados/fundos/indice.json.gz").catch(() => null), dadosGz("dados/estruturados/indice.json.gz").catch(() => null),
    dadosGz("dados/etfs/indice.json.gz").catch(() => null)]);   // ETFs listados na B3 (pipeline/etfs.py)
  const base = {};   // cnpj -> {grupo: "geral" | "est", linha, C}
  for (const [grupo, ind] of [["geral", geral], ["est", est], ["etf", etf]]) {
    if (!ind) continue;
    const C = Object.fromEntries(ind.meta.colunas.map((c, i) => [c, i]));
    // FI-Infras aparecem na pesquisa de estruturados, mas na CVM são fundos líquidos: ficam no grupo "geral"
    ind.fundos.forEach((l) => { if (!((grupo === "est" && l[C.tipo] === "fiinfra" || grupo === "etf") && base[l[C.cnpj]])) base[l[C.cnpj]] = { grupo, linha: l, C }; });
  }
  const nome = (c) => (base[c] ? base[c].linha[base[c].C.nome] : null);
  // ticker na B3 dos fundos listados (estruturados e FI-Infra)
  const [tkM, fiM] = await Promise.all([dados("dados/estruturados/tickers.json").catch(() => null), dadosGz("dados/estruturados/fiinfra.json.gz").catch(() => null)]);
  const TICKERS_MONIT = { ...Object.fromEntries(((fiM || {}).fundos || []).map((x) => [x.cnpj, x.ticker])), ...((tkM || {}).tickers || {}) };
  // ETF não tem página própria no painel (a CVM não publica informe diário nem carteira deles): o link fica no Monitoramento
  const linkFundo = (c) => (c.startsWith("emp:") ? `#/on/empresa/${c.slice(4)}` : base[c] && base[c].grupo === "etf" ? `#/produtos/etf/${c}`
    : `#/produtos/${base[c] && base[c].grupo === "est" ? "estruturado" : "fundo"}/${c}`);
  const tipoEtf = (b) => (b.linha[b.C.tipo] === "ETF-RF" ? "ETF de renda fixa" : "ETF de renda variável");
  const curto = (c) => {
    if (c.startsWith("emp:")) return c.slice(4);   // empresa: o ticker
    if (base[c] && base[c].grupo === "etf") return base[c].linha[base[c].C.codigo] || cnpjBR(c);   // ETF: o código de negociação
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
  const vazio = `<div class="painel"><p class="sub">Nenhum fundo ou empresa em monitoramento. Adicione CNPJs ou tickers na aba <b>Cadastro de ativos</b>.</p></div>`;

  const desenhar = {
    carteira: async () => desenhar.monitoramento("carteira"),   // tabelas de fundos, ETFs e empresas
    monitoramento: async (modo = "geral") => {
      const [todos, empresas, desemp] = await Promise.all([listaMonitorados(), listaEmpresasMonit(), dados("dados/monitoramento/etfs.json").catch(() => null)]);
      const lista = todos.filter((x) => base[x.cnpj]);
      if (!todos.length && !empresas.length) { area().innerHTML = vazio; return; }
      area().innerHTML = `<p class="carregando">Carregando os fundos…</p>`;
      // detalhe de cada fundo (arquivos agrupados pelos 3 primeiros dígitos do CNPJ)
      const det = {}, metaGeral = {};
      await Promise.all([...new Set(lista.filter((x) => base[x.cnpj].grupo !== "etf").map((x) => `${base[x.cnpj].grupo === "est" ? "estruturados" : "fundos"}/f/${x.cnpj.slice(0, 3)}`))]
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
          interno: base[c] && base[c].grupo === "geral" ? [`#/produtos/fundo/${c}`, "informacoes"] : [`#/produtos/estruturado/${c}`, ""],
          texto: `${esc(campo)}: <span class="sub">${esc(antes ?? "—")}</span> → <b>${esc(depois ?? "—")}</b>` }));
        // mesmo documento e mesma competência reapresentados várias vezes: só a reapresentação mais recente
        // (com o número de vezes e o período dos reenvios)
        Object.values(((f.entregas || {}).docs || []).filter((d) => String(d[3] || "").startsWith("Rea"))
          .reduce((u, d) => { const k = `${d[0]}|${d[1]}`, g = u[k] || (u[k] = { d, n: 0, ini: d[2] });
            g.n += 1; if (String(d[2]) > String(g.d[2])) g.d = d; if (String(d[2]) < String(g.ini)) g.ini = d[2]; return u; }, {})).forEach(({ d: [tipo, comp, entregue], n, ini }) => {
          const dm = (x) => `${String(x).slice(8, 10)}/${String(x).slice(5, 7)}`, per = dm(ini) === dm(entregue) ? dm(entregue) : `${dm(ini)}–${dm(entregue)}`;
          novidades.push({ data: (entregue || "").slice(0, 10), c, cat: "entregas", texto: `Reapresentou ${nomeDocumento(tipo)}${comp ? ` <span class="sub">· competência ${dataBR(comp)}</span>` : ""}${n > 1 ? ` <span class="sub">· ${n} vezes (${per})</span>` : ""}`,
            // a CVM troca o arquivo pela versão reapresentada: o painel já mostra o documento corrigido na página do fundo
            interno: base[c] && base[c].grupo === "geral" ? [`#/produtos/fundo/${c}`, /CDA|carteira/i.test(tipo) ? "carteiraNova" : "informacoes"] : [`#/produtos/estruturado/${c}`, ""] }); });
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
      const gerais = lista.filter((x) => base[x.cnpj].grupo === "geral").length, nEtf = lista.filter((x) => base[x.cnpj].grupo === "etf").length;
      area().innerHTML = `
        <div class="grade">
          <div class="painel largo"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Informações relevantes</h2>
              <div class="seletor" id="nov-dias">${[[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [400, "Tudo"]].map(([d, r]) =>
                `<button data-d="${d}" class="${d === FILTRO_NOVIDADES.dias ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
            <div class="filtros-fundos" style="margin-bottom:10px;justify-content:flex-start">
              <select class="filtro" id="nov-fundo"><option value="">Todos os fundos e empresas</option>${lista.length ? `<optgroup label="Fundos">${lista.map(({ cnpj: c }) =>
                `<option value="${c}" ${FILTRO_NOVIDADES.fundo === c ? "selected" : ""}>${esc(curto(c))}</option>`).join("")}</optgroup>` : ""}
                ${empresas.length ? `<optgroup label="Empresas">${empresas.map(({ ticker: t }) =>
                `<option value="emp:${t}" ${FILTRO_NOVIDADES.fundo === `emp:${t}` ? "selected" : ""}>${esc(t)}</option>`).join("")}</optgroup>` : ""}</select>
              <select class="filtro" id="nov-cat"></select></div>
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
          <div class="painel largo"><div class="seletor seletor-editoria" id="sub-monit" style="margin-bottom:12px">${SUBS_MONIT.map(([k, r]) =>
              `<button data-k="${k}" class="${k === SUB_MONIT ? "ativo" : ""}">${r} (${k === "fundos" ? lista.length - nEtf : k === "etfs" ? nEtf : empresas.length})</button>`).join("")}</div>
          <div data-sub="fundos">${lista.length - nEtf ? `<div class="rolagem"><table class="tabela tabela-fundos">
            <tr><th style="text-align:left">Nome</th><th style="text-align:left">Ticker</th><th style="text-align:left">Classe</th><th style="text-align:left">Gestor</th><th>Patrimônio</th>
              <th>Dados até</th><th>Novidades<br>(30 dias)</th></tr>
            ${lista.filter((x) => base[x.cnpj].grupo !== "etf").map(({ cnpj: c }) => { const f = det[c] || {}, b = base[c], est_ = b.grupo === "est";
              if (b.grupo === "etf") return `<tr><td style="text-align:left">${esc(nome(c))}<div class="sub">${cnpjBR(c)}</div></td><td style="text-align:left"><b>${esc(b.linha[b.C.codigo] || "—")}</b></td>
                <td style="text-align:left">${tipoEtf(b)}</td><td style="text-align:left">${esc(b.linha[b.C.administrador] || "—")} <span class="sub">(administrador)</span></td>
                <td>—</td><td>—</td><td>${(() => { const n = novidades.filter((n) => n.c === c && diasAtras(n.data) <= 30).length; return n ? `<b>${n}</b>` : "—"; })()}</td></tr>`;
              const pl = est_ ? (f.m || {}).pl : (f.ind || {}).pl, cot = est_ ? (f.m || {}).cotistas : (f.ind || {}).cotst;
              const ate = est_ ? (f.ref ? mesAno(f.ref) : "—") : dataBR((f.ind || {}).data);
              const tipo = est_ ? `${NOME_TIPO_EST[f.tipo] || ""} · ${f.categoria || ""}` : ((f.classe || {}).Classificacao_Anbima || (f.classe || {}).Classificacao || "");
              const n30 = novidades.filter((n) => n.c === c && diasAtras(n.data) <= 30).length;
              return `<tr><td style="text-align:left;min-width:220px"><a href="${linkFundo(c)}" title="${esc(nome(c))}">${esc(curto(c))}</a><div class="sub">${cnpjBR(c)}</div></td>
                <td style="text-align:left"><b>${esc(TICKERS_MONIT[c] || "—")}</b></td>
                <td style="text-align:left;max-width:220px">${esc(tipo)}</td><td style="text-align:left;white-space:nowrap" title="${esc((f.fundo || {}).Gestor || "")}">${esc(gestorCurto((f.fundo || {}).Gestor))}</td><td style="white-space:nowrap">${reais(pl)}</td>
                <td>${ate}</td><td>${n30 ? `<b>${n30}</b>` : "—"}</td></tr>`; }).join("")}</table></div>` : '<p class="sub">Nenhum fundo em monitoramento.</p>'}</div>
          <div data-sub="etfs">${painelEtfs(lista.filter((x) => base[x.cnpj].grupo === "etf"), desemp) || '<p class="sub">Nenhum ETF em monitoramento.</p>'}</div>
          <div data-sub="empresas">${empresas.length ? `<div class="rolagem"><table class="tabela tabela-fundos">
            <tr><th style="text-align:left">Empresa</th><th style="text-align:left">Setor</th><th style="text-align:left">Último fato relevante</th><th>Novidades em 30 dias</th></tr>
            ${empresas.map(({ ticker: t, nome: n }) => { const ev = evEmp[t] || [], fato = ev.find((d) => d.categoria === "fato");
              const n30 = ev.filter((d) => diasAtras(d.data) <= 30).length;
              return `<tr><td style="text-align:left"><a href="#/on/empresa/${esc(t)}">${esc(t)}</a><div class="sub">${esc(n || "")}</div></td>
                <td style="text-align:left">${esc(setorEmp[t] || "—")}</td>
                <td style="text-align:left;white-space:normal">${fato ? `${dataBR(fato.data)} · ${fato.link ? `<a href="${esc(fato.link)}" target="_blank" rel="noopener">${esc(fato.assunto)}</a>` : esc(fato.assunto)}` : "—"}</td>
                <td>${n30 ? `<b>${n30}</b>` : "—"}</td></tr>`; }).join("")}</table></div>` : '<p class="sub">Nenhuma empresa em monitoramento.</p>'}</div></div></div>`;
      // aba Monitoramento: pontos de atenção acima das informações relevantes; aba Ativos monitorados: só as sub-abas
      const paineis = [...area().querySelectorAll(".grade > .painel")];
      const [pInfo, pPontos, pSub] = paineis;
      if (modo === "carteira") { pInfo.remove(); pPontos.remove(); } else { pSub.remove(); pInfo.before(pPontos); }
      const mostrarSub = () => {
        document.querySelectorAll("[data-sub]").forEach((d) => { d.style.display = d.dataset.sub === SUB_MONIT ? "" : "none"; });
        document.querySelectorAll("#sub-monit button").forEach((b) => b.classList.toggle("ativo", b.dataset.k === SUB_MONIT));
      };
      mostrarSub();
      if (modo === "carteira") { document.getElementById("sub-monit").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) { SUB_MONIT = b.dataset.k; mostrarSub(); } }); return; }

      const desenharNovidades = () => {
        const F = FILTRO_NOVIDADES;
        const base_ = novidades.filter((n) => diasAtras(n.data) <= F.dias && (!F.fundo || n.c === F.fundo));
        const n = {}; base_.forEach((x) => { n[x.cat] = (n[x.cat] || 0) + 1; });
        if (F.cat && !n[F.cat]) F.cat = "";
        document.getElementById("nov-cat").innerHTML = [`<option value="">Todos os tipos de informação (${base_.length})</option>`,
          ...CATEGORIAS_NOVIDADE.filter(([k]) => n[k]).map(([k, r]) => `<option value="${k}" ${F.cat === k ? "selected" : ""}>${r} (${n[k]})</option>`)].join("");
        const itens = base_.filter((x) => !F.cat || x.cat === F.cat);
        document.getElementById("nov-lista").innerHTML = itens.length ? `<div class="rolagem rolagem-y" style="max-height:520px"><table class="tabela tabela-novidades">
          <tr><th>Data</th><th style="text-align:left">Fundo / empresa</th><th style="text-align:left">Tipo</th><th style="text-align:left">Novidade</th><th></th></tr>
          ${itens.map((x) => `<tr><td>${dataBR(x.data)}</td><td style="text-align:left"><a href="${linkFundo(x.c)}">${esc(curto(x.c))}</a></td>
            <td style="text-align:left"><span class="etiqueta etiqueta-${x.cat}">${NOME_CATEGORIA_NOVIDADE[x.cat]}</span>${diasAtras(x.data) <= 7 ? ' <span class="etiqueta etiqueta-novo">novo</span>' : ""}</td>
            <td style="text-align:left">${x.texto}</td><td>${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">abrir</a>` : x.interno ? `<a href="${x.interno[0]}" onclick="${x.interno[1] ? `ABA_FUNDO='${x.interno[1]}'` : ""}">abrir</a>` : ""}</td></tr>`).join("")}</table></div>`
          : `<p class="sub">Nenhuma novidade no período para ${F.fundo ? (F.fundo.startsWith("emp:") ? "esta empresa" : "este fundo") : "os fundos e empresas monitorados"}.</p>`;
      };
      desenharNovidades();
      document.getElementById("nov-dias").addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        FILTRO_NOVIDADES.dias = Number(b.dataset.d); FILTRO_NOVIDADES.cat = "";
        document.querySelectorAll("#nov-dias button").forEach((x) => x.classList.toggle("ativo", x === b));
        desenharNovidades();
      });
      document.getElementById("nov-cat").addEventListener("change", (ev) => { FILTRO_NOVIDADES.cat = ev.target.value; desenharNovidades(); });
      document.getElementById("nov-fundo").addEventListener("change", (ev) => { FILTRO_NOVIDADES.fundo = ev.target.value; FILTRO_NOVIDADES.cat = ""; desenharNovidades(); });
    },
    contatos: async () => painelContatos(area(), "onshore", () => desenhar.contatos()),
    ativos: async () => {
      if (!INDICE.length) INDICE = await dados("dados/empresas.json").catch(() => []);
      const [fundos, empresas, tk] = await Promise.all([listaMonitorados(), listaEmpresasMonit(), dados("dados/estruturados/tickers.json").catch(() => null)]);
      const TK = (tk && tk.tickers) || {};
      const editavel = MODO_MONIT !== "publicado";
      const porId = Object.fromEntries(INDICE.map((e) => [e.id, e]));
      // uma linha por ativo: fundos (ticker de negociação quando listado; senão o nome curto) e empresas (ticker)
      // tipo curto: FII, FIDC, FIP, Fiagro, FI-Infra, ETF RF/RV, RF, Multimercado, Ações
      const CURTO_CLASSE = { "Renda Fixa": "RF", "Multimercado": "Multimercado", "Ações": "Ações" };
      const INFRA = new Set(est ? est.fundos.filter((l) => l[est.meta.colunas.indexOf("tipo")] === "fiinfra").map((l) => l[est.meta.colunas.indexOf("cnpj")]) : []);
      const tipoFundo = (c) => { const b = base[c]; if (!b) return "—"; if (INFRA.has(c)) return "FI-Infra";
        if (b.grupo === "etf") return b.linha[b.C.tipo] === "ETF-RF" ? "ETF RF" : "ETF RV";
        if (b.grupo === "est") return { fii: "FII", fidc: "FIDC", fip: "FIP", fiagro: "Fiagro", fiinfra: "FI-Infra" }[b.linha[b.C.tipo]] || b.linha[b.C.tipo];
        return CURTO_CLASSE[b.linha[b.C.classe]] || b.linha[b.C.classe] || "—"; };
      const ativos = [
        ...fundos.map((x) => ({ id: x.cnpj, grupo: "fundo", ativo: (base[x.cnpj] && base[x.cnpj].grupo === "etf" ? curto(x.cnpj) : TK[x.cnpj]) || curto(x.cnpj),
          nomeLongo: nome(x.cnpj) || "", doc: cnpjBR(x.cnpj), tipo: tipoFundo(x.cnpj), link: linkFundo(x.cnpj), desde: x.desde, prazo: x.prazo || "", objetivo: x.objetivo || "", monitoramento: x.monitoramento || "", observacao: x.observacao || "", atualizacao: x.atualizacao || "" })),
        ...empresas.map((x) => ({ id: x.ticker, grupo: "empresa", ativo: x.ticker, nomeLongo: x.nome || (porId[x.ticker] || {}).nome || "", doc: "—",
          tipo: "Empresa", link: `#/on/empresa/${x.ticker}`, desde: x.desde, prazo: x.prazo || "", objetivo: x.objetivo || "", monitoramento: x.monitoramento || "", observacao: x.observacao || "", atualizacao: x.atualizacao || "" })),
      ];
      const ed = ESTADO_ATIVOS.editando && editavel, modo = ESTADO_ATIVOS.modo;
      const origem = { servidor: "Lista do projeto (config/monitoramento.csv e config/monitoramento_empresas.csv), a mesma para todo o time; cada mudança é salva sozinha na branch.",
        publicado: "Lista do projeto, só para leitura no site publicado.", local: "Lista salva neste navegador (o servidor local do projeto não está rodando)." }[MODO_MONIT];
      area().innerHTML = `${editavel ? `<div class="painel" style="margin-bottom:14px"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Adicionar ativos</h2>
            <div class="seletor">${ed ? '<button id="ativos-salvar" class="ativo">Salvar</button><button id="ativos-remover">Remover selecionados</button><button id="ativos-cancelar">Cancelar</button>'
              : '<button id="ativos-editar">✎ Editar</button>'}</div></div>
          <div class="seletor" id="ativos-modo" style="margin-bottom:8px">${[["fundo", "Fundos · CNPJ"], ["empresa", "Empresas · ticker"]].map(([k, r]) =>
            `<button data-k="${k}" class="${k === modo ? "ativo" : ""}">${r}</button>`).join("")}</div>
          ${modo === "fundo" ? `<p class="sub" style="margin-top:0">Cole um ou mais CNPJs (com ou sem pontuação), separados por vírgula, espaço ou um por linha. Vale para fundos líquidos, estruturados e ETFs listados na B3.</p>
            <textarea id="ativos-texto" class="filtro monit-texto" rows="3" placeholder="CNPJs"></textarea>`
          : `<p class="sub" style="margin-top:0">Digite um ou mais tickers (ex.: RAIZ4, PETR4). Fatos relevantes, comunicados, avisos e resultados passam a aparecer em Informações relevantes.</p>
            <input id="ativos-texto" class="filtro" list="ativos-sugestoes" placeholder="Tickers" style="min-width:260px">
            <datalist id="ativos-sugestoes">${INDICE.map((e) => `<option value="${esc(e.id)}">${esc(e.nome)}</option>`).join("")}</datalist>`}
          <div class="seletor" style="margin-top:10px"><button id="ativos-adicionar" class="ativo">Adicionar ao monitoramento</button></div>
          <div id="ativos-resultado" style="margin-top:10px">${ESTADO_ATIVOS.resultado || ""}</div></div>` : ""}
        <div class="painel"><div class="cabecalho" style="margin-bottom:8px"><div><h2 style="margin:0">Ativos sob monitoramento (${ativos.length})</h2>
            <div class="sub">${origem}</div><div class="sub" id="monit-estado"></div></div>
          <div class="seletor"><button id="monit-exportar" ${ativos.length ? "" : "disabled"}>Exportar lista (CSV)</button></div></div>
        ${ativos.length ? `<div class="rolagem"><table class="tabela tabela-compacta" id="tab-ativos"><tr>${ed ? "<th></th>" : ""}<th style="text-align:left">Ativo</th><th style="text-align:left">Tipo</th><th>CNPJ</th>
            <th>Início do monitoramento</th><th>Última atualização</th><th>Dias até a revisão</th><th>Prazo</th><th style="text-align:left">Objetivo</th></tr>
          ${ativos.map((a) => `<tr data-id="${esc(a.id)}" data-grupo="${a.grupo}">${ed ? `<td><input type="checkbox" class="ativos-sel"></td>` : ""}
            <td style="text-align:left"><a href="${a.link}" title="${esc(a.nomeLongo)}"><b>${esc(a.ativo)}</b></a></td><td style="text-align:left">${esc(a.tipo || "—")}</td>
            <td style="white-space:nowrap">${a.doc}</td><td>${dataBR(a.desde)}</td>
            <td>${editavel ? `<input type="date" class="filtro ativos-campo compacto" data-campo="atualizacao" value="${esc(a.atualizacao)}" style="width:132px">` : dataBR(a.atualizacao) || "—"}</td>
            <td class="ativos-dias">${diasRevisao(a.atualizacao, a.prazo)}</td>
            <td>${editavel ? selecaoMonit("ativos-campo compacto", PRAZOS_MONIT, a.prazo, "width:150px", "prazo") : esc(a.prazo || "—")}</td>
            <td style="text-align:left">${editavel ? selecaoMonit("ativos-campo compacto", OBJETIVOS_MONIT, a.objetivo, "width:100%;min-width:220px;max-width:340px", "objetivo") : esc(a.objetivo || "—")}</td></tr>`).join("")}</table></div>`
          : '<p class="sub">A lista está vazia. Adicione fundos ou empresas na caixa acima.</p>'}</div>`;
      ESTADO_ATIVOS.resultado = "";
      ordenavel(document.getElementById("tab-ativos"));
      const el = document.getElementById("monit-estado");
      if (el && MODO_MONIT === "servidor") el.textContent = [ESTADO_MONIT.git, ESTADO_MONIT.historico].filter(Boolean).join(" · ");
      document.getElementById("monit-exportar").addEventListener("click", () => {
        const linhas = [["ativo", "cnpj", "tipo", "inicio_monitoramento", "ultima_atualizacao", "prazo", "objetivo"],
          ...ativos.map((a) => [a.ativo, a.doc, a.tipo, a.desde || "", a.atualizacao || "", a.prazo, a.objetivo])];
        const csv = "﻿" + linhas.map((l) => l.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
        const lnk = document.createElement("a");
        lnk.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        lnk.download = `monitoramento_ativos_${new Date().toISOString().slice(0, 10)}.csv`;
        lnk.click();
        setTimeout(() => URL.revokeObjectURL(lnk.href), 1000);
      });
      if (!editavel) return;
      document.getElementById("tab-ativos")?.addEventListener("change", async (ev) => {
        const el = ev.target.closest(".ativos-campo"), tr = ev.target.closest("tr[data-id]");
        if (!el || !tr || !el.dataset.campo) return;
        const novo = { [el.dataset.campo]: el.value.trim() };
        { const v = (c) => (tr.querySelector(`[data-campo="${c}"]`) || {}).value || ""; tr.querySelector(".ativos-dias").innerHTML = diasRevisao(v("atualizacao"), v("prazo")); }
        el.disabled = true;
        const r = tr.dataset.grupo === "fundo" ? await alterarMonitorados({ editar: { [tr.dataset.id]: novo } }, base) : await alterarEmpresasMonit({ editar: { [tr.dataset.id]: novo } });
        el.disabled = false;
        const est = document.getElementById("monit-estado");
        if (est) est.textContent = r && r.erro ? `Não salvou: ${r.erro}` : `Salvo: ${tr.querySelector("a b") ? tr.querySelector("a b").textContent : tr.dataset.id}`;
      });
      document.getElementById("ativos-modo").addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return; ESTADO_ATIVOS.modo = b.dataset.k; desenhar.ativos();
      });
      document.getElementById("ativos-adicionar").addEventListener("click", async (ev) => {
        const texto = document.getElementById("ativos-texto").value;
        const itens = modo === "fundo" ? cnpjsDoTexto(texto) : tickersDoTexto(texto);
        if (!itens.length) { document.getElementById("ativos-resultado").innerHTML = `<p class="neg">Nenhum ${modo === "fundo" ? "CNPJ" : "ticker"} encontrado no texto.</p>`; return; }
        ev.target.disabled = true;
        const r = modo === "fundo" ? await alterarMonitorados({ adicionar: itens }, base) : await alterarEmpresasMonit({ adicionar: itens });
        const fmt = modo === "fundo" ? cnpjBR : esc;
        ESTADO_ATIVOS.resultado = `${r.erro ? `<p class="neg">${esc(r.erro)}</p>` : ""}
          ${(r.novos || []).length ? `<p class="pos">Adicionados (${r.novos.length}): ${r.novos.map((x) => (modo === "fundo" ? esc(curto(x)) : esc(x))).join(" · ")}</p>` : ""}
          ${(r.repetidos || []).length ? `<p class="sub">Já estavam na lista: ${r.repetidos.map(fmt).join(" · ")}</p>` : ""}
          ${(r.recusados || []).length ? `<p class="neg">Não encontrados na base do painel (não adicionados): ${r.recusados.map(fmt).join(" · ")}</p>` : ""}`;
        await desenhar.ativos();
      });
      if (!ed) { document.getElementById("ativos-editar").addEventListener("click", () => { ESTADO_ATIVOS.editando = true; desenhar.ativos(); }); return; }
      document.getElementById("ativos-cancelar").addEventListener("click", () => { ESTADO_ATIVOS.editando = false; desenhar.ativos(); });
      const linhas = () => [...document.querySelectorAll("#tab-ativos tr[data-id]")];
      document.getElementById("ativos-remover").addEventListener("click", async (ev) => {
        const sel = linhas().filter((tr) => tr.querySelector(".ativos-sel").checked);
        if (!sel.length) { document.getElementById("ativos-resultado").innerHTML = '<p class="neg">Marque os ativos a remover.</p>'; return; }
        if (!confirm(`Remover ${sel.length} ativo(s) do monitoramento?`)) return;
        ev.target.disabled = true;
        const f = sel.filter((tr) => tr.dataset.grupo === "fundo").map((tr) => tr.dataset.id), e = sel.filter((tr) => tr.dataset.grupo === "empresa").map((tr) => tr.dataset.id);
        if (f.length) await alterarMonitorados({ remover: f }, base);
        if (e.length) await alterarEmpresasMonit({ remover: e });
        ESTADO_ATIVOS.resultado = `<p class="pos">Removidos: ${sel.length}.</p>`;
        await desenhar.ativos();
      });
      document.getElementById("ativos-salvar").addEventListener("click", async (ev) => {
        const editar = { fundo: {}, empresa: {} };
        const orig = Object.fromEntries(ativos.map((a) => [`${a.grupo}:${a.id}`, a]));
        linhas().forEach((tr) => {
          const a = orig[`${tr.dataset.grupo}:${tr.dataset.id}`], novo = {};
          tr.querySelectorAll(".ativos-campo").forEach((el) => { if (el.dataset.campo) novo[el.dataset.campo] = el.value.trim(); });
          if (a && Object.keys(novo).some((k) => novo[k] !== (a[k] || ""))) editar[tr.dataset.grupo][tr.dataset.id] = novo;
        });
        ev.target.disabled = true;
        if (Object.keys(editar.fundo).length) await alterarMonitorados({ editar: editar.fundo }, base);
        if (Object.keys(editar.empresa).length) await alterarEmpresasMonit({ editar: editar.empresa });
        const n = Object.keys(editar.fundo).length + Object.keys(editar.empresa).length;
        ESTADO_ATIVOS.editando = false;
        ESTADO_ATIVOS.resultado = n ? `<p class="pos">Alterações salvas (${n} ativo(s)).</p>` : '<p class="sub">Nada mudou.</p>';
        await desenhar.ativos();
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

const ORD_INFRA = { col: null, asc: true };
async function paginaEstruturados(tipo = "") {
  const { meta, fundos: todos } = await dadosGz("dados/estruturados/indice.json.gz");
  const C = Object.fromEntries(meta.colunas.map((c, i) => [c, i]));
  const fundos = todos.filter((f) => !tipo || f[C.tipo] === tipo);
  // ticker na B3 dos fundos listados (pipeline/tickers_fundos.py; FI-Infra também de pipeline/fiinfra.py)
  const [tk, fi] = await Promise.all([dados("dados/estruturados/tickers.json").catch(() => null), dadosGz("dados/estruturados/fiinfra.json.gz").catch(() => null)]);
  const TICKER = { ...Object.fromEntries(((fi || {}).fundos || []).map((x) => [x.cnpj, x.ticker])), ...((tk || {}).tickers || {}) };
  // P/VP não se aplica a FIDC nem a FIP (pedido do usuário)
  const semPvp = tipo === "fidc" || tipo === "fip";
  const COT = semPvp ? {} : (await cotacoesFundos()).fundos;
  const PVP = Object.fromEntries(Object.entries(COT).map(([c, x]) => [c, x.pvp]));
  // FI-Infra: benchmark do regulamento (site/config/fiinfra_benchmark.json) e dividend yield de 12 meses sobre a cotação
  const INFRA = tipo === "fiinfra";
  const BENCH = INFRA ? ((await dados("config/fiinfra_benchmark.json").catch(() => null)) || {}).fundos || {} : {};
  const CAR = INFRA ? ((await carregoInfraHoje()) || {}).fundos || {} : {};
  // benchmark resumido: CDI, IPCA (NTN-B, IMA-B, IMA-B 5, IDkA IPCA) ou PRE
  const bSimples = (c) => { const g = (BENCH[c] || {}).simples || ""; return g === "CDI" ? "CDI" : g === "Pré" ? "PRE" : /IPCA|IMA-B|IDkA/.test(g) ? "IPCA" : "—"; };
  // carrego no preço sempre como CDI + x, IPCA + x ou % (pré)
  const carTipo = (c) => ({ CDI: "CDI", "IPCA+": "IPCA", PRE: "PRE" })[(CAR[c] || {}).tipo] || bSimples(c);   // indexador da carteira
  // benchmark da tabela: o do regulamento; sem ele, o indicador do carrego (CDI, IPCA ou PRE)
  const bTab = (c) => { const b = bSimples(c); if (b !== "—") return b; const k = ({ CDI: "CDI", "IPCA+": "IPCA", PRE: "PRE" })[(CAR[c] || {}).tipo];
    return k && ((CAR[c] || {}).hoje || {}).taxa_preco != null ? k : "—"; };
  const carTit = (c) => { const x = CAR[c] || {}, f = x.fonte_carteira || {}; return x.hoje && x.hoje.sem_taxa ? x.hoje.sem_taxa
    : f.texto ? `${f.relatorio || "relatório"}: ${f.texto}${f.base === "mercado" ? " (taxa já sobre a cota de mercado)" : ""}` : x.meses && x.meses.length ? "calculado pela tabela de carteira do relatório" : ""; };
  const carTxt = (c, bruto) => { const h = (CAR[c] || {}).hoje || {}, b = carTipo(c);
    if (b === "CDI") { const v = bruto ? h.premio_bruto : h.premio; return v == null ? "—" : `CDI ${v >= 0 ? "+" : "−"} ${num(Math.abs(v), 2)}%`; }
    const v = bruto ? h.taxa_bruta : h.taxa_preco; return v == null ? "—" : b === "PRE" ? `${num(v, 2)}%` : `IPCA + ${num(v, 2)}%`; };
  // mês do relatório de onde vem a taxa da carteira (o preço é o da última cotação na B3)
  const MESN = { jan: "01", fev: "02", mar: "03", abr: "04", mai: "05", jun: "06", jul: "07", ago: "08", set: "09", out: "10", nov: "11", dez: "12" };
  const carMes = (c) => { const x = CAR[c] || {}, h = x.hoje || {}, f = x.fonte_carteira || {};
    let m = (/^\d{4}-\d{2}$/.test(h.relatorio || "") && h.relatorio) || (/^\d{4}-\d{2}$/.test(f.mes || "") && f.mes);
    if (!m) { const k = /\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?\s*[/\-]?\s*(\d{4}|\d{2})\b/i.exec(f.relatorio || "");
      if (k) m = `${k[2].length === 2 ? "20" + k[2] : k[2]}-${MESN[k[1].toLowerCase()]}`; }
    return m ? mesAno(m + "-01") : null; };
  const carNum = (c, bruto) => { const h = (CAR[c] || {}).hoje || {}; return carTipo(c) === "CDI" ? (bruto ? h.premio_bruto : h.premio) ?? null : (bruto ? h.taxa_bruta : h.taxa_preco) ?? null; };
  const gestInfra = (g) => { const x = gestorCurto(g || "—"); return /^VINLAND/.test(x) ? "VINLAND" : /^CAPIT[AÂ]NIA/.test(x) ? "CAPITÂNIA" : x; };
  // memória de cálculo do carrego (bolinha "i" no cabeçalho), com um exemplo no CDI de hoje
  const cdiHoje = (Object.values(CAR).find((x) => x.tipo === "CDI" && (x.hoje || {}).ref) || { hoje: {} }).hoje.ref;
  const exCdi = cdiHoje ? (() => { const t = cdiHoje + 2, tp = t / 0.9; return `<p><b>Exemplo</b> (CDI de hoje ${num(cdiHoje, 2)}%, spread de 2%, P/VP 0,90): (${num(cdiHoje, 2)}% + 2%) ÷ 0,90 = ${num(tp, 2)}% → <b>CDI + ${num(tp - cdiHoje, 2)}%</b>.
    Bruto: ${num(tp, 2)}% ÷ 0,85 = ${num(tp / 0.85, 2)}% → <b>CDI + ${num(tp / 0.85 - cdiHoje, 2)}%</b>.</p>`; })() : "";
  const memCarLiq = INFRA ? botaoCalc("infra-car-liq", "Carrego no preço (líquido)", `<p>Quanto a carteira rende sobre o preço pago na B3. Quem compra com desconto (P/VP abaixo de 1) leva a mesma carteira pagando menos.</p>
    <p><b>Fundos CDI:</b> taxa da carteira = CDI + spread (do relatório do gestor). Carrego no preço = (CDI + spread) ÷ P/VP, mostrado como CDI + (resultado − CDI).
    O desconto vale sobre a taxa inteira, não só sobre o spread; por isso o número muda quando o CDI muda.</p>
    <p><b>Fundos IPCA:</b> taxa real da carteira (IPCA + x) do relatório; quando o relatório só traz o spread, NTN-B de mesma duration + spread. Carrego no preço = x ÷ P/VP.</p>
    <p><b>Prefixado:</b> taxa nominal da carteira ÷ P/VP.</p>${exCdi}<p>Supõe que o desconto continua (rendimento corrente). O FI-Infra é isento de IR para pessoa física.</p>`) : "";
  const memCarBru = INFRA ? botaoCalc("infra-car-bru", "Carrego no preço (bruto)", `<p>O que um título tributado (CDB, debênture comum, NTN-B) precisaria pagar para render, depois de 15% de IR, o mesmo que o FI-Infra isento.</p>
    <p><b>Fundos CDI:</b> carrego no preço (taxa total) ÷ (1 − 15%), mostrado como CDI + (resultado − CDI).</p>
    <p><b>Fundos IPCA:</b> o IR incide sobre o rendimento nominal. Taxa nominal = (1 + inflação implícita) × (1 + taxa real no preço) − 1; divide por 0,85; volta para real
    dividindo por (1 + inflação implícita). Inflação implícita do Tesouro (prefixado × IPCA+) no prazo da duration.</p>
    <p><b>Prefixado:</b> taxa no preço ÷ 0,85.</p>${exCdi}`) : "";
  const DY = {};
  if (INFRA) {
    const um = new Date(); um.setFullYear(um.getFullYear() - 1); const corte = um.toISOString().slice(0, 10);
    ((fi || {}).fundos || []).forEach((x) => {
      const pr = (x.proventos || []).filter((p) => String(p[0]) >= corte && (!p[1] || p[1] === x.ticker));
      const preco = COT[x.cnpj] && ((COT[x.cnpj].ult || {}).preco || (COT[x.cnpj].fech || []).slice(-1)[0]);
      if (pr.length && preco) DY[x.cnpj] = pr.reduce((a, p) => a + (+p[2] || 0), 0) / preco;
    });
  }
  if (FILTRO_EST.tipo !== tipo) { FILTRO_EST.tipo = tipo; FILTRO_EST.categoria = ""; FILTRO_EST.limite = 100; }
  const publicos = [...new Set(fundos.map((f) => f[C.publico]).filter(Boolean))].sort();
  const cols = tipo ? COLUNAS_EST[tipo] : null;
  app.innerHTML = `<div class="cabecalho"><div><h1>${tipo ? `Fundos estruturados · ${NOME_TIPO_EST[tipo]}` : "Fundos estruturados"}</h1>
      <div class="sub">Pesquisa de fundos da CVM · ${num(fundos.length, 0)} classes ativas · fonte: dados abertos da CVM (cadastro, informes mensais
      e quadrimestrais, documentos)${!tipo || tipo === "fiinfra" ? "; FI-Infra: os listados na B3, com rendimentos e documentos da B3" : ""}.</div></div></div>
    ${abasClasse(tipo, "fundos")}
    <div class="painel" style="margin-bottom:14px"><div class="filtros-fundos">
      <input class="filtro" id="q" type="search" placeholder="Nome, CNPJ, gestor ou ticker" value="${esc(FILTRO_EST.q)}">
      <select class="filtro" id="categoria"></select>
      <select class="filtro" id="publico"><option value="">Público-alvo: todos</option>${publicos.map((o) =>
        `<option ${FILTRO_EST.publico === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>
      <select class="filtro" id="ordem">${[["pl", "Maior patrimônio"], ["cotistas", "Mais cotistas"], ...(semPvp ? [] : [["pvp", "Menor P/VP (B3)"]]), ...(INFRA ? [["dy", "Maior dividend yield"]] : []), ...(cols && !INFRA ? [["a", `Maior ${cols[0][0].toLowerCase()}`], ["b", `Maior ${cols[1][0].toLowerCase()}`]] : []),
        ["nome", "Nome (A-Z)"]].map(([k, n]) => `<option value="${k}" ${FILTRO_EST.ordem === k ? "selected" : ""}>${n}</option>`).join("")}</select>
      ${INFRA ? `<label class="marcar" title="Fundos com data de vencimento (ex.: Itaú Isento, Bradesco Isento 2031)"><input type="checkbox" id="prazo" ${FILTRO_EST.prazo ? "checked" : ""}> Incluir prazo determinado</label>` : ""}
      <label class="marcar"><input type="checkbox" id="exclusivos" ${FILTRO_EST.exclusivos ? "checked" : ""}> Incluir exclusivos</label>
      <label class="marcar"><input type="checkbox" id="todas" ${FILTRO_EST.todas ? "checked" : ""}> Incluir pré-operacionais e em liquidação</label>
    </div></div>
    <div class="painel"><h2 id="titulo-fundos">Fundos</h2><div class="${INFRA ? "" : "rolagem"}"><table class="tabela tabela-fundos${INFRA ? " tabela-infra" : ""}"><thead><tr>
      ${INFRA ? `${[["ticker", "Ticker", 1], ["gestor", "Gestora", 1], ["pl", "Patrimônio"], ["vol", "Liquidez diária"], ["bench", "Benchmark"], ["pvp", "P/VP"],
        ["dy", "DY 12m"], ["dur", "Duration"], ["car", "Carrego líq."], ["carb", "Carrego bruto"]].map(([k, n, esq]) =>
        `<th data-ord="${k}" style="cursor:pointer${esq ? ";text-align:left" : ""}" title="Clique para ordenar">${n}${k === "car" ? memCarLiq : k === "carb" ? memCarBru : ""}<span class="seta-ord" data-k="${k}"></span></th>`).join("")}</tr></thead>` : `
      <th style="text-align:left">Fundo</th><th style="text-align:left">Ticker</th>${semPvp ? "" : "<th>P/VP</th>"}<th>CNPJ</th><th style="text-align:left">Gestor</th>${tipo ? "" : "<th>Tipo</th>"}<th style="text-align:left">Categoria</th>
      <th>Patrimônio</th><th>Cotistas</th>${cols ? cols.map(([n]) => `<th>${n}</th>`).join("") : ""}</tr></thead>`}<tbody id="corpo-fundos"></tbody></table></div>
      <div id="mais-fundos" style="margin-top:10px"></div>${INFRA ? `<div class="nota">Ticker: abre a página do fundo (o nome aparece ao passar o mouse). Benchmark do regulamento, resumido em CDI, IPCA ou PRE.
        Liquidez diária: volume médio negociado na B3 nos últimos 21 pregões. DY 12m: rendimentos pagos nos últimos 12 meses ÷ cotação. Duration em anos. Duration e carrego: do último relatório do gestor (só os fundos já lidos; ver Acompanhamento).
        Carrego no preço = (referência + spread da carteira) ÷ P/VP, em CDI + x, IPCA + x ou % (pré); bruto = equivalente a um título tributado em 15% de IR (o FI-Infra é isento para pessoa física).</div>` : ""}
      ${Object.keys(meta.avisos || {}).length ? `<div class="sub" style="margin-top:8px">Partes que não atualizaram nesta rodada: ${esc(Object.keys(meta.avisos).join(", "))}.</div>` : ""}</div>`;
  const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const textos = fundos.map((f) => normal(`${f[C.nome]} ${f[C.gestor]} ${f[C.cnpj]} ${cnpjBR(f[C.cnpj])} ${TICKER[f[C.cnpj]] || ""}`));
  const desenhar = () => {
    const F = FILTRO_EST, q = normal(F.q.trim()).split(/\s+/).filter(Boolean);
    const base = fundos.map((f, i) => [f, i]).filter(([f, i]) => (F.exclusivos || f[C.exclusivo] !== "S") && (F.todas || f[C.situacao] === "N")
      && (!INFRA || F.prazo || !(BENCH[f[C.cnpj]] || {}).prazo_determinado)
      && (!F.publico || f[C.publico] === F.publico) && q.every((p) => textos[i].includes(p))).map(([f]) => f);
    const chaveCat = (f) => (INFRA ? (bTab(f[C.cnpj]) === "—" ? "Sem benchmark" : bTab(f[C.cnpj])) : tipo ? f[C.categoria] : NOME_TIPO_EST[f[C.tipo]]);
    const lista = base.filter((f) => !F.categoria || chaveCat(f) === F.categoria);
    const n = {};
    base.forEach((f) => { const k = chaveCat(f) || "Não informado"; n[k] = (n[k] || 0) + 1; });
    document.getElementById("categoria").innerHTML = [`<option value="">${INFRA ? "Benchmark" : tipo ? "Categoria" : "Tipo"}: todos (${num(base.length, 0)})</option>`,
      ...Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => `<option value="${esc(k)}" ${F.categoria === k ? "selected" : ""}>${esc(k)} (${num(c, 0)})</option>`)].join("");
    const k = { pl: C.pl, cotistas: C.cotistas, a: C.a, b: C.b }[F.ordem];
    if (INFRA && ORD_INFRA.col) {
      const v = { nome: (f) => String(f[C.nome]), ticker: (f) => TICKER[f[C.cnpj]] || null, bench: (f) => (bTab(f[C.cnpj]) === "—" ? null : bTab(f[C.cnpj])),
        vol: (f) => (COT[f[C.cnpj]] || {}).vol21 ?? null, dur: (f) => ((CAR[f[C.cnpj]] || {}).hoje || {}).duration ?? null,
        car: (f) => carNum(f[C.cnpj], false), carb: (f) => carNum(f[C.cnpj], true),
        pvp: (f) => PVP[f[C.cnpj]] ?? null, gestor: (f) => gestInfra(f[C.gestor]) || null, pl: (f) => f[C.pl] ?? null, dy: (f) => DY[f[C.cnpj]] ?? null }[ORD_INFRA.col];
      lista.sort((x, y) => { const a = v(x), b = v(y); if (a == null || a === "—") return 1; if (b == null || b === "—") return -1;
        const c = typeof a === "number" ? a - b : String(a).localeCompare(String(b), "pt-BR"); return ORD_INFRA.asc ? c : -c; });
    } else if (INFRA && F.ordem === "dy") lista.sort((x, y) => (DY[y[C.cnpj]] ?? -Infinity) - (DY[x[C.cnpj]] ?? -Infinity));
    else lista.sort(F.ordem === "nome" ? (x, y) => String(x[C.nome]).localeCompare(String(y[C.nome]), "pt-BR")
      : F.ordem === "pvp" ? (x, y) => (PVP[x[C.cnpj]] ?? Infinity) - (PVP[y[C.cnpj]] ?? Infinity) : (x, y) => (y[k] ?? -Infinity) - (x[k] ?? -Infinity));
    document.getElementById("titulo-fundos").textContent = `Fundos (${num(lista.length, 0)})`;
    document.getElementById("corpo-fundos").innerHTML = INFRA ? lista.slice(0, F.limite).map((f) => { const b = BENCH[f[C.cnpj]] || {}; return `<tr>
      <td style="text-align:left" title="${esc(f[C.nome])}"><a href="#/produtos/fundo/${f[C.cnpj]}"><b>${esc(TICKER[f[C.cnpj]] || cnpjBR(f[C.cnpj]))}</b></a></td>
      <td style="text-align:left" title="${esc(f[C.gestor] || "")}">${esc(gestInfra(f[C.gestor]))}</td>
      <td>${reais(f[C.pl])}</td><td>${(COT[f[C.cnpj]] || {}).vol21 != null ? reais(COT[f[C.cnpj]].vol21) : "—"}</td>
      <td title="${esc(b.benchmark || (bTab(f[C.cnpj]) !== "—" ? "sem benchmark no regulamento; indicador do carrego" : ""))}">${bTab(f[C.cnpj])}</td>
      <td>${PVP[f[C.cnpj]] != null ? num(PVP[f[C.cnpj]], 2) : "—"}</td>
      <td>${DY[f[C.cnpj]] != null ? pct(DY[f[C.cnpj]], 1) : "—"}</td>
      <td>${((CAR[f[C.cnpj]] || {}).hoje || {}).duration != null ? num(CAR[f[C.cnpj]].hoje.duration, 1) : "—"}</td>
      <td title="${esc(carTit(f[C.cnpj]))}"><b>${carTxt(f[C.cnpj], false)}</b>${carMes(f[C.cnpj]) && carTxt(f[C.cnpj], false) !== "—" ? `<div class="sub" style="font-size:10.5px">carteira de ${carMes(f[C.cnpj])}</div>` : ""}</td><td title="${esc(carTit(f[C.cnpj]))}">${carTxt(f[C.cnpj], true)}</td></tr>`; }).join("") || `<tr><td colspan="10" class="sub">Nenhum fundo com esses filtros.</td></tr>`
      : lista.slice(0, F.limite).map((f) => `<tr>
      <td style="text-align:left"><a href="#/produtos/${f[C.tipo] === "fiinfra" ? "fundo" : "estruturado"}/${f[C.cnpj]}">${esc(f[C.nome])}</a>${f[C.exclusivo] === "S" ? '<span class="etiqueta">exclusivo</span>' : ""}
        ${f[C.situacao] !== "N" ? `<span class="etiqueta">${SITUACAO_FUNDO[f[C.situacao]] || ""}</span>` : ""}</td>
      <td style="text-align:left"><b>${esc(TICKER[f[C.cnpj]] || "—")}</b></td>${semPvp ? "" : `<td>${PVP[f[C.cnpj]] != null && !["fidc", "fip"].includes(f[C.tipo]) ? num(PVP[f[C.cnpj]], 2) : "—"}</td>`}
      <td class="sub" style="white-space:nowrap">${cnpjBR(f[C.cnpj])}</td><td style="text-align:left">${esc(f[C.gestor] || "—")}</td>
      ${tipo ? "" : `<td>${NOME_TIPO_EST[f[C.tipo]]}</td>`}<td style="text-align:left">${esc(f[C.categoria] || "—")}</td>
      <td>${reais(f[C.pl])}</td><td>${num(f[C.cotistas], 0)}</td>
      ${cols ? cols.map(([, fmt], j) => `<td>${fmt(f[j ? C.b : C.a])}</td>`).join("") : ""}</tr>`).join("")
      || `<tr><td colspan="10" class="sub">Nenhum fundo com esses filtros.</td></tr>`;
    document.getElementById("mais-fundos").innerHTML = lista.length > F.limite
      ? `<div class="seletor"><button id="botao-mais">Mostrar mais ${num(Math.min(100, lista.length - F.limite), 0)} (de ${num(lista.length, 0)})</button></div>` : "";
  };
  desenhar();
  if (INFRA) app.querySelector(".tabela-fundos thead").addEventListener("click", (ev) => {
    if (ev.target.closest(".info-calc")) return;
    const th = ev.target.closest("th[data-ord]"); if (!th) return;
    const k = th.dataset.ord;
    ORD_INFRA.asc = ORD_INFRA.col === k ? !ORD_INFRA.asc : !["pl", "dy"].includes(k);
    ORD_INFRA.col = k;
    app.querySelectorAll(".seta-ord").forEach((x) => { x.textContent = x.dataset.k === k ? (ORD_INFRA.asc ? " ▲" : " ▼") : ""; });
    desenhar();
  });
  app.querySelector(".filtros-fundos").addEventListener("input", (ev) => {
    const el = ev.target;
    if (el.id === "ordem") ORD_INFRA.col = null;
    FILTRO_EST[el.id] = el.type === "checkbox" ? el.checked : el.value;
    FILTRO_EST.limite = 100;
    desenhar();
  });
  document.getElementById("mais-fundos").addEventListener("click", (ev) => { if (ev.target.id === "botao-mais") { FILTRO_EST.limite += 100; desenhar(); } });
  document.getElementById("categorias")?.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-cat]"); if (!b) return;
    FILTRO_EST.categoria = b.dataset.cat; FILTRO_EST.limite = 100; desenhar();
  });
}

// ---------- Produtos › Fundos › Todos: busca em todas as classes (líquidos, ETFs e estruturados) ----------
let FILTRO_TODOS = "";
async function paginaTodosFundos() {
  const [L, E, T] = await Promise.all([dadosGz("dados/fundos/indice.json.gz").catch(() => null), dadosGz("dados/estruturados/indice.json.gz").catch(() => null),
    dadosGz("dados/etfs/indice.json.gz").catch(() => null)]);
  const linhas = [];
  const nomeLiq = Object.fromEntries(CLASSES_PRODUTOS.map(([k, n]) => [n, [k, n]]));
  if (L) {
    const C = Object.fromEntries(L.meta.colunas.map((c, i) => [c, i]));
    L.fundos.forEach((f) => { const k = nomeLiq[f[C.classe]]; if (k && f[C.situacao] === "N") linhas.push({ cnpj: f[C.cnpj], nome: f[C.nome], gestor: f[C.gestor], pl: f[C.pl], classe: k[1], rota: `#/produtos/fundo/${f[C.cnpj]}` }); });
  }
  if (E) {
    const C = Object.fromEntries(E.meta.colunas.map((c, i) => [c, i]));
    E.fundos.forEach((f) => { if (f[C.situacao] === "N") linhas.push({ cnpj: f[C.cnpj], nome: f[C.nome], gestor: f[C.gestor], pl: f[C.pl], classe: NOME_TIPO_EST[f[C.tipo]],
      rota: `#/produtos/${f[C.tipo] === "fiinfra" ? "fundo" : "estruturado"}/${f[C.cnpj]}` }); });
  }
  if (T) {
    const C = Object.fromEntries(T.meta.colunas.map((c, i) => [c, i]));
    T.fundos.forEach((f) => linhas.push({ cnpj: f[C.cnpj], nome: `${f[C.codigo] || ""} · ${f[C.nome] || ""}`, gestor: f[C.administrador] || "", pl: null, classe: "ETF", rota: `#/produtos/etf/${f[C.cnpj]}` }));
  }
  const vistos = new Set(), todos = linhas.filter((x) => (vistos.has(x.cnpj + x.classe) ? false : vistos.add(x.cnpj + x.classe)));
  const normal = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const txt = todos.map((x) => normal(`${x.nome} ${x.gestor} ${x.cnpj} ${cnpjBR(x.cnpj)}`));
  app.innerHTML = `<div class="cabecalho"><div><h1>Fundos · Todos</h1><div class="sub">Busca em todas as classes: fundos líquidos, ETFs e fundos estruturados (${num(todos.length, 0)} em funcionamento).</div></div></div>
    <div class="painel" style="margin-bottom:14px"><div class="filtros-fundos"><input class="filtro" id="q-todos" type="search" placeholder="Nome, CNPJ, gestor ou ticker" value="${esc(FILTRO_TODOS)}" style="min-width:360px"></div></div>
    <div class="painel"><h2 id="t-todos">Fundos</h2><div class="rolagem"><table class="tabela tabela-fundos"><thead><tr><th style="text-align:left">Fundo</th><th>Classe</th><th style="text-align:left">Gestor</th><th>Patrimônio</th></tr></thead><tbody id="c-todos"></tbody></table></div></div>`;
  const desenhar = () => {
    const q = normal(FILTRO_TODOS.trim()).split(/\s+/).filter(Boolean);
    const l = todos.filter((x, i) => q.every((p) => txt[i].includes(p))).sort((a, b) => (b.pl ?? -1) - (a.pl ?? -1));
    document.getElementById("t-todos").textContent = `Fundos (${num(l.length, 0)})${l.length > 200 ? " · mostrando os 200 maiores" : ""}`;
    document.getElementById("c-todos").innerHTML = l.slice(0, 200).map((x) => `<tr><td style="text-align:left"><a href="${x.rota}">${esc(x.nome)}</a></td><td>${esc(x.classe)}</td>
      <td style="text-align:left">${esc(gestorCurto(x.gestor || "—"))}</td><td>${x.pl != null ? reais(x.pl) : "—"}</td></tr>`).join("") || '<tr><td colspan="4" class="sub">Nenhum fundo.</td></tr>';
  };
  desenhar();
  document.getElementById("q-todos").addEventListener("input", (ev) => { FILTRO_TODOS = ev.target.value; desenhar(); });
}

// ---------- Produtos › Fundos › classe › Acompanhamento ----------
// Fundos da classe que estão no Monitoramento (carteira) + os escolhidos à mão (site/config/acompanhamento_classes.json).
// A análise de cada classe é definida aos poucos com o usuário: FI-Infra já tem o carrego sobre o preço.
const NOME_CLASSE_ACOMP = () => ({ ...Object.fromEntries(CLASSES_PRODUTOS), etf: "ETFs", ...NOME_TIPO_EST });
async function paginaAcompanhamentoClasse(classe) {
  const nomeC = NOME_CLASSE_ACOMP()[classe];
  const est = TIPOS_ESTRUTURADOS.some(([t]) => t === classe);
  const [L, E, T, TK, FI] = await Promise.all([dadosGz("dados/fundos/indice.json.gz").catch(() => null),
    dadosGz("dados/estruturados/indice.json.gz").catch(() => null), dadosGz("dados/etfs/indice.json.gz").catch(() => null),
    dados("dados/estruturados/tickers.json").catch(() => null), dadosGz("dados/estruturados/fiinfra.json.gz").catch(() => null)]);
  // fundos da classe (nome, gestor, PL) e opções da caixa de inclusão
  const daClasse = {};
  if (classe === "etf" && T) { const C = Object.fromEntries(T.meta.colunas.map((c, i) => [c, i])); T.fundos.forEach((f) => { daClasse[f[C.cnpj]] = { nome: f[C.nome], ticker: f[C.codigo], gestor: f[C.administrador], pl: null }; }); }
  else if (est && E) { const C = Object.fromEntries(E.meta.colunas.map((c, i) => [c, i])); E.fundos.filter((f) => f[C.tipo] === classe).forEach((f) => { daClasse[f[C.cnpj]] = { nome: f[C.nome], gestor: f[C.gestor], pl: f[C.pl] }; }); }
  else if (L) { const C = Object.fromEntries(L.meta.colunas.map((c, i) => [c, i])); L.fundos.filter((f) => f[C.classe] === nomeC).forEach((f) => { daClasse[f[C.cnpj]] = { nome: f[C.nome], gestor: f[C.gestor], pl: f[C.pl] }; }); }
  const TICK = { ...Object.fromEntries(((FI || {}).fundos || []).map((x) => [x.cnpj, x.ticker])), ...((TK || {}).tickers || {}) };
  Object.entries(daClasse).forEach(([c, x]) => { if (!x.ticker && TICK[c]) x.ticker = TICK[c]; });
  // Monitoramento: a lista do projeto pelo servidor local; no site publicado, a lista publicada
  let monit = [];
  try { const r = await fetch("/api/monitoramento", { cache: "no-store" }); if (r.ok && (r.headers.get("content-type") || "").includes("json")) monit = ((await r.json()).lista || []).map((x) => x.cnpj); } catch (e) { /* */ }
  if (!monit.length) monit = (((await dados("dados/monitoramento/lista.json").catch(() => null)) || {}).lista || []).map((x) => (typeof x === "string" ? x : x.cnpj)).filter(Boolean);
  const doMonit = monit.filter((c) => daClasse[c]);
  const sel = doMonit.map((c) => [c, "Monitoramento"]);
  const rotaF = (c) => (classe === "etf" ? `#/produtos/etf/${c}` : est && classe !== "fiinfra" ? `#/produtos/estruturado/${c}` : `#/produtos/fundo/${c}`);
  app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos/todos">Fundos</a> › ${est ? '<a href="#/produtos/estruturados">Fundos estruturados</a>' : '<a href="#/produtos">Fundos líquidos</a>'} › ${esc(nomeC)}</div>
      <h1>${esc(nomeC)} · Monitoramento</h1><div class="sub">Fundos da classe que estão no Monitoramento (carteira).</div></div></div>
    ${abasClasse(classe, "acompanhamento")}
    <div class="painel"><h2>Fundos monitorados (${sel.length})</h2>${sel.length ? `<div class="rolagem"><table class="tabela tabela-compacta"><tr><th style="text-align:left">Fundo</th><th>Ticker</th><th style="text-align:left">Gestor</th><th>Patrimônio</th></tr>
      ${sel.map(([c, o]) => { const x = daClasse[c] || {}; return `<tr><td style="text-align:left"><a href="${rotaF(c)}">${esc(x.nome || cnpjBR(c))}</a></td><td><b>${esc(x.ticker || "—")}</b></td>
        <td style="text-align:left">${esc(gestorCurto(x.gestor || "—"))}</td><td>${x.pl != null ? reais(x.pl) : "—"}</td></tr>`; }).join("")}</table></div>`
      : '<p class="sub">Nenhum fundo desta classe no Monitoramento.</p>'}
      <div class="nota">A lista vem do cadastro do Monitoramento; para incluir ou retirar um fundo, use o Monitoramento.</div></div>
`;
}

// ---------- FI-Infra › Monitor de crédito (pipeline/monitor_credito.py, skill IAgo) ----------
// Fundos do Monitoramento por rating (S/R primeiro, do pior ao melhor) e os ativos abaixo de A / sem rating por grupo controlador.
let FILTRO_CRED = "";
// colunas da tabela "% do PL em cada rating": do melhor ao pior, A-/A/A+ somados numa só coluna "A" e S/R por último
function colunasRating(ordem, fundos) {
  const grupo = (k) => (["A-", "A", "A+"].includes(k) ? "A" : k);
  const nomes = [...new Set([...ordem].reverse().filter((k) => k !== "S/R").map(grupo)), "S/R"];
  const val = (f, nome) => { const v = f.dist.filter(([k]) => grupo(k) === nome).reduce((a, [, x]) => a + x, 0); return v || null; };
  const cols = nomes.filter((n) => fundos.some((f) => val(f, n) != null));
  const neg = (n) => n !== "S/R" && n !== "A" && ordem.indexOf(n) <= ordem.indexOf("BBB+");   // abaixo de A: em vermelho
  return { cols, val, neg };
}
// nome do grupo na cor da situação (vermelho = alerta, âmbar = atenção, verde = normal) e séries só com ticker e spread
const corSit = (sit) => (sit === "alerta" ? "var(--vermelho)" : sit === "atenção" ? "#D99A00" : "var(--verde)");
// célula do grupo: empresa (na cor da situação) e, embaixo em preto, o controlador; o balanço do controlador abre ao passar o mouse
function celulaGrupo(g) {
  const conf = g.grupo.startsWith("a confirmar ("), ctrl = conf ? "controlador a confirmar" : g.grupo;
  const emp = g.emissor || (conf ? g.grupo.slice(13, -1) : ((g.series[0] && g.series[0].emissor) || g.grupo));
  const nome = (t) => t.toLowerCase().replace(/\s*\(.*\)$/, "").replace(/[^a-z0-9]/g, "");
  const igual = nome(ctrl) === nome(emp);
  const ctrlHtml = g.balanco ? `<span class="dica" data-dica="${esc(g.balanco)}">${esc(ctrl)}</span>` : esc(ctrl);
  return `<b style="color:${corSit(g.situacao)}">${esc(emp)}</b>${igual && !g.balanco ? "" : `<div style="color:var(--preto);font-size:12px">${ctrlHtml}</div>`}`;
}
const seriesSpread = (series) => [...new Set(series.map((x) => `<b>${esc(x.codigo)}</b>${x.spread != null ? ` · spread ${num(x.spread, 2)}%` : x.taxa != null ? ` · ${x.idx === "CDI" ? "CDI" : "IPCA"} + ${num(x.taxa, 2)}%` : ""}`))]
  .map((h) => `<div>${h}</div>`).join("");
document.addEventListener("mouseover", (ev) => {
  const d = ev.target.closest && ev.target.closest(".dica");
  let c = document.getElementById("caixa-dica");
  if (!d) { if (c) c.style.display = "none"; return; }
  if (!c) { c = document.createElement("div"); c.id = "caixa-dica"; document.body.appendChild(c); }
  const r = d.getBoundingClientRect();
  c.textContent = d.dataset.dica; c.style.display = "block";
  c.style.left = Math.max(8, Math.min(r.left, innerWidth - 300)) + "px"; c.style.top = (r.bottom + 6) + "px";
});
function situacaoCredito(g, series, ORD) {
  const sin = (g.sinais || []).filter((x) => !/^(rating|spread|taxa)/.test(x));
  let n = sin.length ? "alerta" : "normal";
  const pos = series.map((x) => ORD.indexOf(x.rating)).filter((i) => i > 0);
  const pior = pos.length ? Math.min(...pos) : null;
  if (pior != null && pior <= ORD.indexOf("CCC+")) { n = "alerta"; sin.unshift(`rating ${ORD[pior]}`); }
  else if (pior != null && pior <= ORD.indexOf("BB+")) { if (n !== "alerta") n = "atenção"; sin.unshift(`rating ${ORD[pior]}`); }
  const sp = series.map((x) => x.spread).filter((v) => v != null);
  if (sp.length && Math.max(...sp) >= 3) { if (n !== "alerta") n = "atenção"; sin.push(`spread de até ${num(Math.max(...sp), 1)}%`); }
  const tx = series.filter((x) => x.idx !== "CDI").map((x) => x.taxa).filter((v) => v != null);
  if (!sp.length && tx.length && Math.max(...tx) >= 11) { if (n !== "alerta") n = "atenção"; sin.push(`taxa de até IPCA + ${num(Math.max(...tx), 1)}%`); }
  if (g.ligacao === "a confirmar" && n === "normal") n = "atenção";
  return [n, sin];
}
async function paginaMonitorCredito() {
  const d = await dados("config/monitor_credito.json").catch(() => null);
  const head = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos/todos">Fundos</a> › <a href="#/produtos/estruturados">Fundos estruturados</a> › FI-Infra</div>
      <h1>FI-Infra · Monitor de crédito</h1><div class="sub">Carteira dos fundos do Monitoramento por rating e, abaixo de A e sem rating, por grupo controlador.</div></div></div>
    ${abasClasse("fiinfra", "credito")}`;
  if (!d) { app.innerHTML = head + '<div class="painel"><p class="sub">Monitor ainda não gerado (py -m pipeline.monitor_credito).</p></div>'; return; }
  // fundos no monitor: os do Monitoramento + os incluídos só para acompanhar a carteira de crédito
  // (padrão: site/config/monitor_credito_fundos.json; a escolha feita na página fica salva neste navegador)
  const cfg = await dados("config/monitor_credito_fundos.json").catch(() => null);
  let escolha = null;
  try { escolha = JSON.parse(localStorage.getItem("monitor_credito_fundos") || "null"); } catch (e) { escolha = null; }
  const padrao = new Set([...Object.keys(d.fundos).filter((c) => d.fundos[c].monitorado), ...((cfg && cfg.incluidos) || [])]);
  const sel = new Set(Array.isArray(escolha) ? escolha : [...padrao]);
  const F = Object.entries(d.fundos).filter(([c]) => sel.has(c)).map(([, f]) => f).sort((a, b) => a.ticker.localeCompare(b.ticker)),
    CR = colunasRating(d.ordem_ratings, F);
  const tk = F.map((f) => f.ticker).sort();
  const todos = Object.entries(d.fundos).sort((a, b) => a[1].ticker.localeCompare(b[1].ticker));
  const secFundos = `<div class="painel" style="margin-bottom:14px"><div class="cabecalho" style="margin-bottom:8px;align-items:flex-start"><div><h2 style="margin:0">Fundos no monitor (${F.length})</h2>
      <div class="sub">Marque os fundos cuja carteira de crédito entra no monitor. Os do Monitoramento vêm marcados; os demais entram só para acompanhar a carteira de crédito.</div></div>
      <div class="seletor"><button id="cred-padrao">Voltar ao padrão</button></div></div>
    <div id="cred-fundos" style="display:flex;flex-wrap:wrap;gap:6px 14px">${todos.map(([c, f]) => `<label style="white-space:nowrap;cursor:pointer"><input type="checkbox" data-c="${c}"${sel.has(c) ? " checked" : ""}>
      ${esc(f.ticker)}${f.monitorado ? ' <span class="sub">(Monitoramento)</span>' : ""}</label>`).join("")}</div>
    <div class="nota">Só aparecem fundos com tabela de carteira legível no relatório do gestor (${todos.length}). A escolha fica salva neste navegador; para fixar um fundo para todos, peça para incluí-lo em site/config/monitor_credito_fundos.json.</div></div>`;
  // grupos com exposição em algum fundo do Monitoramento; séries, valor e situação só desses fundos
  d.grupos = d.grupos.filter((g) => tk.some((t) => g.exposicao[t] != null)).map((g) => {
    const series = g.series.filter((x) => tk.includes(x.fundo)), sit = situacaoCredito(g, series, d.ordem_ratings);
    return { ...g, series, valor: series.reduce((a, x) => a + (x.valor || 0), 0) || null, situacao: sit[0], sinais: sit[1] };
  });
  const cls = { alerta: "neg", "atenção": "", normal: "pos" };
  const bola = { alerta: "🔴", "atenção": "🟡", normal: "🟢" };
  const n = { alerta: 0, "atenção": 0, normal: 0 }; d.grupos.forEach((g) => { n[g.situacao] = (n[g.situacao] || 0) + 1; });
  const G = d.grupos.filter((g) => !FILTRO_CRED || g.situacao === FILTRO_CRED);
  app.innerHTML = `${head}
    ${secFundos}
    <div class="painel"><h2>% do PL em cada rating</h2><div class="rolagem"><table class="tabela tabela-compacta"><tr><th style="text-align:left">Fundo</th><th>Relatório</th>
      ${CR.cols.map((k) => `<th class="${CR.neg(k) ? "neg" : ""}">${k}</th>`).join("")}<th>Abaixo de A</th><th>Sem rating</th><th>Lido</th></tr>
      ${F.map((f) => { const m = Object.fromEntries(f.dist); return `<tr><td style="text-align:left"><b>${esc(f.ticker)}</b></td><td>${mesAno(f.mes + "-01")}</td>
        ${CR.cols.map((k) => { const v = CR.val(f, k); return `<td>${v ? num(v, 1) + "%" : "—"}</td>`; }).join("")}<td class="${f.abaixo_de_a ? "neg" : ""}"><b>${num(f.abaixo_de_a, 1)}%</b></td>
        <td><b>${num(f.sem_rating, 1)}%</b></td><td class="sub">${num(f.lido, 1)}%</td></tr>`; }).join("")}</table></div>
      <div class="nota">Rating de cada ativo pela tabela de carteira do último relatório do gestor (escala nacional; S/R = sem rating). "Lido" = soma do % do PL dos ativos lidos; o resto é caixa e outros itens.</div></div>
    <div class="painel" style="margin-top:14px"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Abaixo de A e sem rating, por grupo controlador (${G.length})</h2>
      <div class="seletor" id="filtro-cred"><button data-k="" class="${!FILTRO_CRED ? "ativo" : ""}">Todos (${d.grupos.length})</button>
        ${["alerta", "atenção", "normal"].map((k) => `<button data-k="${k}" class="${FILTRO_CRED === k ? "ativo" : ""}">${bola[k]} ${k[0].toUpperCase() + k.slice(1)} (${n[k] || 0})</button>`).join("")}</div></div>
      <div class="rolagem"><table class="tabela tabela-compacta"><tr><th style="text-align:left">Grupo</th><th>Pior rating</th>${tk.map((t) => `<th>${t}</th>`).join("")}<th>Valor exposto</th>
        <th style="text-align:left">Séries (spread)</th><th style="text-align:left">Sinais</th><th style="text-align:left">Ligação</th></tr>
      ${G.map((g) => `<tr><td style="text-align:left;white-space:normal;min-width:170px">${celulaGrupo(g)}</td>
        <td class="${cls[g.situacao]}"><b>${esc(g.pior)}</b></td>${tk.map((t) => `<td>${g.exposicao[t] != null ? num(g.exposicao[t], 2) + "%" : "—"}</td>`).join("")}
        <td>${g.valor ? reais(g.valor) : "—"}</td>
        <td style="text-align:left;white-space:nowrap">${seriesSpread(g.series)}</td>
        <td style="text-align:left;white-space:normal;min-width:220px" class="${cls[g.situacao]}">${esc(g.sinais.join("; ") || "—")}${(g.eventos || []).map((e) => `<div class="sub" title="${esc(e.t)}">${dataBR(e.data)}: ${esc(e.t.length > 55 ? e.t.slice(0, 52) + "…" : e.t)}${e.url ? ` · <a href="${esc(e.url)}" target="_blank" rel="noopener">abrir</a>` : ""}</div>`).join("")}</td>
        <td style="text-align:left;white-space:nowrap" title="${esc([g.detalhe, g.fonte].filter(Boolean).join(" · "))}"><span class="etiqueta">${esc(g.ligacao)}</span>
          ${g.fonte && /^https?:/.test(g.fonte) ? ` <a href="${esc(g.fonte)}" target="_blank" rel="noopener">fonte</a>` : g.fonte ? ' <span class="sub">gestor</span>' : ""}</td></tr>`).join("")}</table></div>
      <div class="nota">Ordem: sem rating primeiro, depois do pior rating ao melhor; dentro de cada um, o maior valor exposto. Grupo controlador pelo cadastro site/config/grupos_credito.json
        (fonte de cada ligação na última coluna; "a confirmar" = ainda sem fonte do controlador).
        🔴 alerta: rating CCC+ ou pior, recuperação judicial ou extrajudicial, balanço com patrimônio negativo ou prejuízo com alavancagem alta, ou fato relevante de dificuldade.
        🟡 atenção: rating B ou BB, spread de 3% ou mais, taxa de IPCA + 11% ou mais, ou grupo a confirmar. Valor exposto = % do PL × patrimônio de cada fundo (CVM). Gerado em ${dataBR(d.gerado_em)}.</div></div>`;
  document.getElementById("filtro-cred").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; FILTRO_CRED = b.dataset.k; paginaMonitorCredito(); });
  const salvar = (v) => { try { v == null ? localStorage.removeItem("monitor_credito_fundos") : localStorage.setItem("monitor_credito_fundos", JSON.stringify(v)); } catch (e) { /* sem armazenamento: vale só nesta visita */ } };
  document.getElementById("cred-fundos").addEventListener("change", () => {
    salvar([...document.querySelectorAll("#cred-fundos input:checked")].map((i) => i.dataset.c)); paginaMonitorCredito(); });
  document.getElementById("cred-padrao").addEventListener("click", () => { salvar(null); paginaMonitorCredito(); });
}

// ---------- FI-Infra: carrego com o P/VP do dia ----------
// A taxa da carteira (muda só com relatório novo), o CDI e a inflação implícita vêm de pipeline/fiinfra_carrego.py; o P/VP é o do
// último pregão (cotações da B3, rotina diária). Assim o carrego no preço acompanha o preço todo dia, sem rodar o cálculo de novo.
async function carregoInfraHoje() {
  const d = await dados("dados/estruturados/fiinfra_carrego.json").catch(() => null);
  if (!d) return null;
  const cot = (await cotacoesFundos()).fundos || {};
  Object.entries(d.fundos || {}).forEach(([c, f]) => {
    const h = f.hoje || {}, x = cot[c];
    if (h.taxa == null || !x || !x.pvp) return;
    h.pvp = x.pvp; if (x.ult && x.ult.data) h.data = x.ult.data;
    h.taxa_preco = h.taxa / x.pvp;
    if (h.ref != null) h.premio = h.taxa_preco - h.ref;
    if (f.tipo === "CDI" || f.tipo === "PRE") h.taxa_bruta = h.taxa_preco / 0.85;
    else if (h.inflacao_implicita != null) {
      const pi = h.inflacao_implicita / 100, nom = (1 + pi) * (1 + h.taxa_preco / 100) - 1;
      h.taxa_bruta = ((1 + nom / 0.85) / (1 + pi) - 1) * 100;
    }
    if (h.taxa_bruta != null && h.ref != null) h.premio_bruto = h.taxa_bruta - h.ref;
  });
  return d;
}

// ---------- FI-Infra: carrego da carteira sobre o preço (pipeline/fiinfra_carrego.py; só monitorados + exemplos) ----------
async function desenharCarregoInfra(el, so = null) {
  const D = await carregoInfraHoje();
  if (!el || !D || !Object.keys(D.fundos || {}).length) return;
  const F = Object.entries(D.fundos).filter(([c, f]) => (!so || so.includes(c)) && f.tipo && f.hoje && f.hoje.taxa_preco != null);
  // sempre como CDI + x (fundos CDI), IPCA + x (fundos IPCA) ou % (prefixado); sem NTN-B
  const em = (f, v, ref) => (v == null ? null : f.tipo === "CDI" ? v - ref : v);
  const txt = (f, v) => (v == null ? "—" : f.tipo === "CDI" ? `CDI ${v >= 0 ? "+" : "−"} ${num(Math.abs(v), 2)}%` : f.tipo === "PRE" ? `${num(v, 2)}%` : `IPCA + ${num(v, 2)}%`);
  const media = (f) => { const v = f.meses.map((x) => em(f, x.taxa_preco, x.ref)).filter((x) => x != null); return v.length ? [v.reduce((a, b) => a + b, 0) / v.length, Math.min(...v), Math.max(...v), v.length] : null; };
  el.innerHTML = `<div class="painel" style="margin-top:14px"><h2>Carrego sobre o preço</h2>
    <div class="sub">Quanto a carteira rende sobre o preço pago hoje na B3.</div>
    <div class="rolagem" style="margin-top:8px"><table class="tabela tabela-compacta"><tr><th style="text-align:left">Fundo</th><th>Taxa da carteira</th><th>Duration</th><th>P/VP</th>
      <th>Carrego no preço (líquido)</th><th>Carrego no preço (bruto)</th><th>Carrego no preço: média · mín · máx</th><th>Relatório</th></tr>
      ${F.map(([c, f]) => { const h = f.hoje, m = media(f); return `<tr><td style="text-align:left"><a href="#/produtos/fundo/${c}"><b>${esc(f.ticker)}</b></a></td>
        <td>${txt(f, em(f, h.taxa, h.ref))}</td><td>${h.duration != null ? num(h.duration, 1) : "—"}</td><td>${h.pvp != null ? num(h.pvp, 2) : "—"}</td>
        <td><b>${txt(f, em(f, h.taxa_preco, h.ref))}</b></td><td>${txt(f, em(f, h.taxa_bruta, h.ref))}</td>
        <td>${m ? `${txt(f, m[0])} · ${num(m[1], 2)} · ${num(m[2], 2)} <span class="sub">(${m[3]} meses)</span>` : "—"}</td>
        <td>${(() => { const u = f.meses.length ? f.meses[f.meses.length - 1] : null, mes = h.relatorio || (u && u.mes), url = (u && u.url) || (f.fonte_carteira || {}).url;
          return mes ? `<a href="${esc(url || "#")}" target="_blank" rel="noopener">${mesAno(mes + "-01")}</a>` : "—"; })()}</td></tr>`; }).join("")}</table></div>
    <div class="nota">Taxa da carteira: do relatório do gestor (total da carteira, média dos ativos ou o número que o gestor divulga); muda só quando sai relatório novo.
      Fundos CDI: CDI + spread da carteira. Carrego no preço = taxa da carteira ÷ P/VP do último pregão (${esc(F.length && F[0][1].hoje.data ? dataBR(F[0][1].hoje.data) : "—")}).
      Bruto: o que um título tributado precisaria pagar para render o mesmo, depois de 15% de IR (o FI-Infra é isento para pessoa física); nos fundos IPCA, a conta passa pela taxa nominal com a inflação implícita do Tesouro.</div></div>
    <div class="painel" style="margin-top:14px"><h2>Carrego no preço, mês a mês</h2><div id="g-carrego-infra" class="grafico" style="height:320px"></div>
      <div class="nota">Fim de cada mês: taxa da carteira do relatório do mês ÷ P/VP do último pregão do mês. Fundos CDI em CDI + x; fundos IPCA em IPCA + x.</div></div>`;
  const meses = [...new Set(F.flatMap(([, f]) => f.meses.map((x) => x.mes)))].sort();
  const cores = [COR.azul, COR.ambar, COR.verde || "#2e7d32", COR.roxo || "#6a1b9a"];
  grafico(document.getElementById("g-carrego-infra"), { rotulos: meses.map((m) => mesAno(m + "-01")), eixoEsq: "pp", janela: 1000,
    series: F.map(([, f], i) => { const pm = Object.fromEntries(f.meses.map((x) => [x.mes, em(f, x.taxa_preco, x.ref)])); return { nome: `${f.ticker} (${f.tipo === "CDI" ? "CDI +" : f.tipo === "PRE" ? "pré" : "IPCA +"})`, tipo: "line", cor: cores[i % cores.length], valores: meses.map((m) => pm[m] ?? null) }; }) });
}

// ---------- página do FI-Infra › Documentos: essenciais no topo, lista única (CVM + B3) e filtro por categoria ----------
const CATS_DOC = [   // ordem de teste: a primeira que casar vale (rendimento antes de comunicado; oferta antes de comunicado)
  ["rel", "Relatórios e cartas", /relat[óo]rio (gerencial|mensal)|carta (do|ao)s? (gestor|cotistas)|carta mensal|informe mensal/i],
  ["rend", "Rendimentos e amortizações", /rendiment|amortiza|distribui[çc][ãa]o de|provent/i],
  ["assemb", "Assembleias e atas", /assembl|\bata\b|consulta formal|carta consulta|edital|convoca|\bAG[OE]\b/i],
  ["regul", "Regulamento e oferta", /regulamento|REGUL FDO|SGF ANEXO|prospec|l[âa]mina|an[úu]ncio|oferta|emiss[ãa]o|libera[çc][ãa]o para negocia|suplemento/i],
  ["demo", "Demonstrações e informes", /demonstra|DEMONST|informe (trimestral|anual)|balancete|parecer/i],
  ["fato", "Fatos relevantes e comunicados", /fato relev|comunicado|aviso ao mercado|ato do administrador|recompra/i],
];
let FILTRO_DOC_INF = "";
function desenharDocumentosInfra(el, docsCvm, INF, ent) {
  const iso = (d) => { const m = String(d || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(d || "").slice(0, 10); };
  const cat = (t) => { for (const [k, , re] of CATS_DOC) if (re.test(t)) return k; return "outros"; };
  const L = [];
  docsCvm.forEach(([rec, comp, t, l]) => L.push({ data: iso(rec), comp: iso(comp), nome: t, link: l, origem: "CVM" }));
  (INF.documentos || []).forEach((d) => L.push({ data: iso(d.data), comp: "", nome: `${d.tipo}${d.especie ? ` · ${d.especie}` : ""}`, link: d.link, origem: "B3", catB3: d.categoria }));
  L.forEach((x) => { x.cat = cat(`${x.nome} ${x.catB3 || ""}`); });
  // o mesmo documento na CVM e na B3: fica um só (mesma data e mesma categoria), com as duas origens
  const vist = {};
  const docs = [];
  L.sort((a, b) => (a.origem === "B3" ? -1 : 1) - (b.origem === "B3" ? -1 : 1)).forEach((x) => {
    const k = `${x.data}|${x.cat}`;
    if (vist[k]) { if (!vist[k].origens.includes(x.origem)) vist[k].origens.push(x.origem); if (!vist[k].comp && x.comp) vist[k].comp = x.comp; return; }
    vist[k] = { ...x, origens: [x.origem] }; docs.push(vist[k]);
  });
  docs.sort((a, b) => (a.data < b.data ? 1 : -1));
  const ult = (k, re) => docs.find((x) => x.cat === k && (!re || re.test(x.nome)));
  const ess = [["Regulamento vigente", ult("regul", /regulamento|REGUL FDO/i)], ["Último relatório gerencial", ult("rel")], ["Última demonstração financeira", ult("demo", /demonstra|DEMONST/i)],
    ["Último fato relevante", ult("fato", /fato relev/i)], ["Última assembleia", ult("assemb")]];
  const nCat = {}; docs.forEach((x) => { nCat[x.cat] = (nCat[x.cat] || 0) + 1; });
  const cats = [...CATS_DOC.map(([k, n]) => [k, n]), ["outros", "Outros"]].filter(([k]) => nCat[k]);
  if (FILTRO_DOC_INF && !nCat[FILTRO_DOC_INF]) FILTRO_DOC_INF = "";
  const lista = docs.filter((x) => !FILTRO_DOC_INF || x.cat === FILTRO_DOC_INF);
  const nomeCat = Object.fromEntries(cats);
  el.innerHTML = `<div class="painel"><h2>Essenciais</h2><table class="tabela tabela-compacta"><tbody>${ess.map(([t, d]) => `<tr>
      <td style="text-align:left;width:220px" class="sub">${t}</td><td style="width:100px">${d ? dataBR(d.data) : "—"}</td>
      <td style="text-align:left;white-space:normal">${d ? esc(d.nome) : '<span class="sub">não encontrado nos documentos</span>'}</td>
      <td>${d && d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">abrir</a>` : ""}</td></tr>`).join("")}</tbody></table></div>
    <div class="painel" style="margin-top:14px"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Documentos (${num(lista.length, 0)})</h2>
      <div class="seletor" id="cat-doc"><button data-k="" class="${!FILTRO_DOC_INF ? "ativo" : ""}">Todos (${docs.length})</button>${cats.map(([k, n]) =>
        `<button data-k="${k}" class="${k === FILTRO_DOC_INF ? "ativo" : ""}">${n} (${nCat[k]})</button>`).join("")}</div></div>
      <div class="rolagem rolagem-y" style="max-height:640px"><table class="tabela"><tr><th>Data</th><th style="text-align:left">Documento</th><th style="text-align:left">Categoria</th><th>Origem</th><th></th></tr>
      ${lista.map((x) => `<tr><td>${dataBR(x.data)}</td><td style="text-align:left;white-space:normal">${esc(x.nome)}${x.comp ? ` <span class="sub">(competência ${dataBR(x.comp)})</span>` : ""}</td>
        <td style="text-align:left">${esc(nomeCat[x.cat] || "Outros")}</td><td>${x.origens.map((o) => `<span class="etiqueta">${o}</span>`).join(" ")}</td>
        <td>${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">abrir</a>` : ""}</td></tr>`).join("") || '<tr><td colspan="5" class="sub">Nenhum documento.</td></tr>'}</table></div>
      <div class="nota">Documentos eventuais da CVM${docsCvm.length ? "" : " (nenhum no período)"} e documentos da B3 (${esc(INF.ticker)}${INF.todos ? ", todos desde o início" : `, últimos 12 meses; ${num(INF.total_documentos || 0, 0)} no total na B3`}).
        O mesmo documento publicado nas duas fontes na mesma data aparece uma vez, com as duas etiquetas.</div></div>
    <div class="painel" style="margin-top:14px"><h2>Entregas à CVM (últimos meses)</h2>
      ${ent.reap_diario ? `<div class="sub" style="margin-bottom:8px">Informe diário reapresentado ${num(ent.reap_diario, 0)} vez(es) no período.</div>` : ""}
      ${ent.docs.length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Documento</th><th>Competência</th><th>Entregue em</th><th>Apresentação</th></tr>
      ${ent.docs.map(([t, c, e, a]) => `<tr><td style="text-align:left">${esc(t)}</td><td>${dataBR(c)}</td><td>${esc(e ? `${dataBR(e.slice(0, 10))} ${e.slice(11)}` : "—")}</td><td>${esc(a)}</td></tr>`).join("")}</table></div>`
      : '<p class="sub">Nenhuma entrega além do informe diário.</p>'}</div>`;
  document.getElementById("cat-doc").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; FILTRO_DOC_INF = b.dataset.k; desenharDocumentosInfra(el, docsCvm, INF, ent); });
}

// ---------- página do FI-Infra › Carteira › Alertas: ativos com sinal de dificuldade (pipeline/fiinfra_alertas.py, skill IAgo) ----------
async function desenharAlertasFundo(el, cnpj) {
  const d = await dados("config/monitor_credito.json").catch(() => null);
  const f = d && d.fundos[cnpj];
  if (!f) { el.innerHTML = '<div class="painel"><p class="sub">Sem tabela de carteira legível no relatório deste fundo; não há como medir rating e grupos.</p></div>'; return; }
  const ORD = d.ordem_ratings, tk = f.ticker, CR = colunasRating(ORD, [f]);
  const bola = { alerta: "🔴", "atenção": "🟡", normal: "🟢" }, cls = { alerta: "neg", "atenção": "", normal: "pos" };
  const G = d.grupos.filter((g) => g.exposicao[tk] != null).map((g) => {
    const series = g.series.filter((x) => x.fundo === tk), sit = situacaoCredito(g, series, ORD);
    const piorF = series.map((x) => x.rating).sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b))[0];
    return { ...g, series, piorF, situacao: sit[0], sinais: sit[1], outros: Object.entries(g.exposicao).filter(([t]) => t !== tk) };
  }).sort((a, b) => ORD.indexOf(a.piorF) - ORD.indexOf(b.piorF) || b.exposicao[tk] - a.exposicao[tk]);
  el.innerHTML = `<div class="painel"><h2>% do PL em cada rating</h2><div class="rolagem"><table class="tabela tabela-compacta"><tr>${CR.cols.map((k) =>
      `<th class="${CR.neg(k) ? "neg" : ""}">${k}</th>`).join("")}<th>Abaixo de A</th><th>Sem rating</th><th>Lido</th></tr>
      <tr>${CR.cols.map((k) => `<td>${num(CR.val(f, k), 1)}%</td>`).join("")}<td class="${f.abaixo_de_a ? "neg" : ""}"><b>${num(f.abaixo_de_a, 1)}%</b></td><td><b>${num(f.sem_rating, 1)}%</b></td><td class="sub">${num(f.lido, 1)}%</td></tr></table></div>
    <div class="nota">Relatório de ${f.mes ? mesAno(f.mes + "-01") : "—"} · ${num(f.ativos, 0)} ativos lidos. S/R = sem rating; "Lido" = soma do % do PL dos ativos lidos (o resto é caixa e outros itens).</div></div>
    <div class="painel" style="margin-top:14px"><h2>Abaixo de A e sem rating, por grupo controlador (${G.length})</h2>
      ${G.length ? `<div class="rolagem"><table class="tabela tabela-compacta"><tr><th style="text-align:left">Grupo</th><th>Pior rating</th><th>% do PL</th><th>Valor</th>
        <th style="text-align:left">Séries (spread)</th><th style="text-align:left">Sinais</th><th style="text-align:left">Também em</th><th style="text-align:left">Ligação</th></tr>
        ${G.map((g) => { const piorF = g.series.map((x) => x.rating).sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b))[0];
          return `<tr><td style="text-align:left;white-space:normal;min-width:160px">${celulaGrupo(g)}</td>
          <td class="${cls[g.situacao]}"><b>${esc(piorF)}</b></td><td>${num(g.exposicao[tk], 2)}%</td><td>${g.series.reduce((a, x) => a + (x.valor || 0), 0) ? reais(g.series.reduce((a, x) => a + (x.valor || 0), 0)) : "—"}</td>
          <td style="text-align:left;white-space:nowrap">${seriesSpread(g.series)}</td>
          <td style="text-align:left;white-space:normal;min-width:200px" class="${cls[g.situacao]}">${esc(g.sinais.join("; ") || "—")}${(g.eventos || []).map((e) => `<div class="sub" title="${esc(e.t)}">${dataBR(e.data)}: ${esc(e.t.length > 55 ? e.t.slice(0, 52) + "…" : e.t)}${e.url ? ` · <a href="${esc(e.url)}" target="_blank" rel="noopener">abrir</a>` : ""}</div>`).join("")}</td>
          <td style="text-align:left;white-space:nowrap">${g.outros.map(([t, v]) => `<div>${esc(t)} ${num(v, 2)}%</div>`).join("") || "—"}</td>
          <td style="text-align:left;white-space:nowrap" title="${esc([g.detalhe, g.fonte].filter(Boolean).join(" · "))}"><span class="etiqueta">${esc(g.ligacao)}</span>${g.fonte && /^https?:/.test(g.fonte) ? ` <a href="${esc(g.fonte)}" target="_blank" rel="noopener">fonte</a>` : ""}</td></tr>`; }).join("")}</table></div>`
        : '<p class="sub">Nenhum ativo abaixo de A nem sem rating.</p>'}
      <div class="nota">Mesmo critério do FI-Infra › Monitor de crédito: ativos com rating BBB+ ou pior e sem rating, ligados ao grupo controlador; sem rating primeiro, depois do pior ao melhor.
        🔴 alerta: rating CCC+ ou pior, recuperação judicial ou extrajudicial, balanço com patrimônio negativo ou prejuízo com alavancagem alta, ou fato relevante de dificuldade.
        🟡 atenção: rating B ou BB, spread de 3% ou mais, taxa de IPCA + 11% ou mais, ou grupo controlador a confirmar. "Também em": outros FI-Infra lidos que têm o mesmo grupo. Gerado em ${dataBR(d.gerado_em)}.</div></div>`;
}

// ---------- página do FI-Infra › Carteira › Carrego: histórico do carrego da carteira e do carrego no preço ----------
async function desenharCarregoFundo(el, cnpj) {
  const d = await carregoInfraHoje();
  const f = d && d.fundos[cnpj];
  if (!f || (!f.meses.length && !(f.hoje || {}).taxa_preco)) {
    el.innerHTML = `<div class="painel"><p class="sub">${f && f.hoje && f.hoje.sem_taxa ? `Sem carrego: ${esc(f.hoje.sem_taxa)}.` : "Sem leitura da tabela de carteira para este fundo (o relatório do gestor não traz a taxa dos ativos ou não foi publicado)."}</p></div>`;
    return;
  }
  const cdi = f.tipo === "CDI", h = f.hoje || {};
  // CDI: em spread sobre o CDI (CDI + x); IPCA: taxa real (IPCA + x); PRE: taxa nominal
  const em = (taxa, ref) => (taxa == null ? null : cdi ? +(taxa - ref).toFixed(2) : taxa);
  const txt = (v) => (v == null ? "—" : cdi ? `CDI ${v >= 0 ? "+" : "−"} ${num(Math.abs(v), 2)}%` : f.tipo === "PRE" ? `${num(v, 2)}%` : `IPCA + ${num(v, 2)}%`);
  const M = f.meses, durs = M.map((x) => x.duration).filter((v) => v != null);
  const durMed = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null;
  const cs = M.map((x) => em(x.taxa, x.ref)).filter((v) => v != null), ps = M.map((x) => em(x.taxa_preco, x.ref)).filter((v) => v != null);
  const med = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const fonte = f.fonte_carteira || {};
  // carrego que o gestor escreve no relatório (para conferir a conta), no mesmo formato: CDI + x ou IPCA + x
  const divTxt = (dv) => (!dv || dv.taxa == null ? "—" : `${dv.indexador} + ${num(dv.taxa, 2)}%${dv.base && dv.base !== "carteira" ? ` (${esc(dv.base)})` : ""}`);
  const divHoje = fonte.divulgado || (M.length ? M[M.length - 1].divulgado : null);
  // memória de cálculo com os números do fundo
  const n2 = (v) => (v == null ? "—" : num(v, 2)), pv = h.pvp != null ? num(h.pvp, 4) : "—";
  const spr = h.taxa != null && h.ref != null ? h.taxa - h.ref : null, bru = h.taxa_preco != null ? h.taxa_preco / 0.85 : null;
  const memLiq = cdi
    ? `<p>CDI de ${h.ref_data ? dataBR(h.ref_data) : "hoje"}: <b>${n2(h.ref)}%</b> (Banco Central). Spread da carteira: <b>${n2(spr)}%</b>.</p>
       <p>Taxa da carteira = ${n2(h.ref)}% + ${n2(spr)}% = <b>${n2(h.taxa)}%</b>.</p>
       <p>No preço = ${n2(h.taxa)}% ÷ ${pv} (P/VP) = <b>${n2(h.taxa_preco)}%</b> → ${n2(h.taxa_preco)}% − ${n2(h.ref)}% = <b>CDI + ${n2(h.premio)}%</b>.</p>
       <p>Muda com o CDI e com o P/VP: o desconto vale sobre a taxa inteira, não só sobre o spread.</p>`
    : f.tipo === "PRE"
      ? `<p>Taxa da carteira: <b>${n2(h.taxa)}%</b>. No preço = ${n2(h.taxa)}% ÷ ${pv} (P/VP) = <b>${n2(h.taxa_preco)}%</b>.</p>`
      : `<p>Taxa real da carteira: <b>IPCA + ${n2(h.taxa)}%</b> (relatório${h.relatorio ? ` de ${mesAno(h.relatorio + "-01")}` : ""}).</p>
         <p>No preço = ${n2(h.taxa)}% ÷ ${pv} (P/VP) = <b>IPCA + ${n2(h.taxa_preco)}%</b>.</p>`;
  const memBru = cdi
    ? `<p>No preço (taxa total): <b>${n2(h.taxa_preco)}%</b>.</p><p>Bruto = ${n2(h.taxa_preco)}% ÷ (1 − 15%) = <b>${n2(bru)}%</b>
       → ${n2(bru)}% − ${n2(h.ref)}% = <b>CDI + ${n2(h.premio_bruto)}%</b>.</p>
       <p>É o que um CDB ou debênture comum precisaria pagar para render, depois de 15% de IR, o mesmo que o FI-Infra (isento para pessoa física).</p>`
    : f.tipo === "PRE"
      ? `<p>Bruto = ${n2(h.taxa_preco)}% ÷ 0,85 = <b>${n2(h.taxa_bruta)}%</b>.</p>`
      : (() => { const pi = h.inflacao_implicita, nom = pi != null && h.taxa_preco != null ? ((1 + pi / 100) * (1 + h.taxa_preco / 100) - 1) * 100 : null;
          return `<p>Inflação implícita do Tesouro no prazo da duration${h.implicita_data ? ` (${dataBR(h.implicita_data)})` : ""}: <b>${n2(pi)}%</b>.</p>
         <p>Taxa nominal no preço = (1 + ${n2(pi)}%) × (1 + ${n2(h.taxa_preco)}%) − 1 = <b>${n2(nom)}%</b>.</p>
         <p>÷ 0,85 = <b>${n2(nom != null ? nom / 0.85 : null)}%</b>; de volta a real: (1 + ${n2(nom != null ? nom / 0.85 : null)}%) ÷ (1 + ${n2(pi)}%) − 1 = <b>IPCA + ${n2(h.taxa_bruta)}%</b>.</p>
         <p>O IR de 15% incide sobre o rendimento nominal (inflação incluída), por isso a conta passa pela taxa nominal.</p>`; })();
  el.innerHTML = `
    ${M.length ? `<div class="painel"><h2>Carrego da carteira (calculado e divulgado) e carrego no preço (${cdi ? "spread sobre o CDI, % a.a." : f.tipo === "PRE" ? "% a.a." : "IPCA + % a.a."})
      <span class="sub" style="font-weight:400;text-transform:none;letter-spacing:0">· líquido${botaoCalc(`car-liq-${cnpj}`, "Carrego no preço (líquido)", memLiq)} · bruto${botaoCalc(`car-bru-${cnpj}`, "Carrego no preço (bruto)", memBru)}</span></h2>
      <div id="g-car-fundo" class="grafico" style="height:360px"></div>
      <div class="nota">Carrego da carteira: taxa média dos ativos no fim de cada mês, pela tabela de carteira do relatório do gestor. Carrego no preço = taxa da carteira ÷ P/VP do último pregão do mês
        (quem compra com desconto leva a mesma carteira pagando menos). Tracejado: o carrego que o gestor escreve no relatório do mês, quando escreve.${cdi ? " Fundos CDI: CDI do fim do mês + spread; mostrado como spread sobre o CDI." : ""}</div></div>
    <div class="painel" style="margin-top:14px"><h2>Duration da carteira (anos)</h2><div id="g-dur-fundo" class="grafico" style="height:300px"></div>
      <div class="nota">Duration média dos ativos ponderada pelo % do PL (ou a informada pelo gestor no total da carteira). Linha tracejada: média dos meses lidos.</div></div>
    <div class="painel" style="margin-top:14px"><h2>Mês a mês</h2><div class="rolagem"><table class="tabela tabela-compacta"><tr><th style="text-align:left">Mês</th><th>Carrego da carteira</th><th>Divulgado pelo gestor</th><th>P/VP</th>
      <th>Carrego no preço</th><th>Duration</th><th>Referência</th><th>% do PL lido</th><th>Relatório</th></tr>
      ${[...M].reverse().map((x) => `<tr><td style="text-align:left">${mesAno(x.mes + "-01")}</td><td>${txt(em(x.taxa, x.ref))}</td>
        <td title="${esc((x.divulgado || {}).trecho || "")}">${divTxt(x.divulgado)}</td><td>${x.pvp != null ? num(x.pvp, 2) : "—"}</td>
        <td><b>${txt(em(x.taxa_preco, x.ref))}</b></td><td>${x.duration != null ? num(x.duration, 2) : "—"}</td>
        <td>${cdi ? `CDI ${num(x.ref, 2)}%` : `NTN-B IPCA + ${num(x.ref, 2)}%`}</td><td>${x.cobertura != null ? num(x.cobertura, 1) + "%" : "—"}</td>
        <td>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">abrir</a>` : "—"}</td></tr>`).join("")}</table></div>
      <div class="nota">Carrego da carteira: média dos ativos da tabela do relatório (ou o total informado pelo gestor); quando a tabela só traz o spread, soma-se a NTN-B
        de mesma duration (IMA-B 5 e IMA-B, ANBIMA) ou o CDI do fim do mês. Divulgado pelo gestor: o número que o próprio relatório escreve (passe o mouse para ver o trecho);
        a diferença costuma vir da NTN-B de referência ou da base (líquida de taxas, sobre a cota de mercado). Meses sem relatório publicado, com formato diferente ou com menos de 70% do PL lido ficam de fora.</div></div>`
    : `<div class="painel" style="margin-top:14px"><p class="sub">Só o último relatório foi lido (${esc(fonte.texto || "")}); sem histórico mês a mês para este fundo.</p></div>`}`;
  if (!M.length) return;
  const rot = M.map((x) => mesAno(x.mes + "-01"));
  grafico(document.getElementById("g-car-fundo"), { rotulos: rot, eixoEsq: "pp", janela: 1000, series: [
    { nome: "Carrego da carteira (calculado)", tipo: "line", cor: COR.azul, valores: M.map((x) => em(x.taxa, x.ref)) },
    ...(M.some((x) => (x.divulgado || {}).taxa != null) ? [{ nome: "Carrego divulgado pelo gestor", tipo: "line", cor: COR.cinza, tracejado: true,
      valores: M.map((x) => (x.divulgado && x.divulgado.taxa != null && (x.divulgado.base || "carteira") === "carteira" ? x.divulgado.taxa : null)) }] : []),
    { nome: "Carrego no preço (P/VP)", tipo: "line", cor: COR.ambar, valores: M.map((x) => em(x.taxa_preco, x.ref)) }] });
  grafico(document.getElementById("g-dur-fundo"), { rotulos: rot, eixoEsq: "numero", janela: 1000, series: [
    { nome: "Duration", tipo: "bar", cor: COR.ambar, valores: M.map((x) => x.duration) },
    ...(durMed != null ? [{ nome: "Média", tipo: "line", cor: COR.cinza, tracejado: true, valores: M.map(() => +durMed.toFixed(2)) }] : [])] });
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

function desenharFnet(area, FN, tipo, f = {}, opts = {}) {
  const A = FN.mensal_atual || {}, S = FN.serie_mensal, docs = FN.documentos || [];
  const porCat = (cat) => docs.filter((d) => categoriaFnet(d) === cat);
  const rotS = S ? S.meses.map((m) => (m && /^\d{2}\/\d{4}$/.test(m) ? rotuloPeriodo(`${m.slice(3)}-${m.slice(0, 2)}-01`, "mensal") : m)) : [];
  const trimestral = docs.find((d) => d.tipo === "Informe Trimestral" && d.resumo);
  const linhaDoc = (d) => `<tr><td>${dataBR(dataFnet(d.entrega))}</td><td style="text-align:left">${esc(d.tipo || d.categoria)}${d.especie ? ` <span class="sub">(${esc(d.especie)})</span>` : ""}</td>
    <td style="text-align:left">${esc(resumoFnet(d)) || '<span class="sub">—</span>'}</td><td><a href="${esc(d.link)}" target="_blank" rel="noopener">abrir</a></td></tr>`;
  const tabelaDocs = (lista, vazio) => (lista.length ? `<div class="rolagem rolagem-y" style="max-height:420px"><table class="tabela tabela-novidades">
    <tr><th>Entregue</th><th style="text-align:left">Documento</th><th style="text-align:left">Destaques</th><th></th></tr>${lista.map(linhaDoc).join("")}</table></div>` : `<p class="sub">${vazio}</p>`);
  const fidc = tipo === "fidc" && A.competencia && !opts.soDocs;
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
    ${fii && opts.soDocs ? (tipo !== "fii" && provPrincipal.length ? `<div class="painel"><h2>Rendimentos por cota (${esc(codPrincipal)})</h2><div class="rolagem rolagem-y" style="max-height:360px">
        ${tabelaPares(provPrincipal.slice().reverse().map(([dc, , v, pg]) => [dataBR(dc), `R$ ${num(v, 2)}`, dataBR(pg)]), ["Data-com", "Valor por cota", "Pagamento"])}</div>
        <div class="nota">Avisos de rendimentos no Fundos.NET (B3).</div></div>` : "")
      : fii ? htmlFii(FN, A, S, codPrincipal, provPrincipal, dy12) : fip && !opts.soDocs ? htmlFip(FN, f) : ""}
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
      ${!opts.soDocs && !fidc && !fii && A && Object.keys(A).length > 2 ? `<div class="painel"><h2>Informe mensal estruturado (Fundos.NET)</h2>${tabelaCampos(Object.fromEntries(Object.entries(A).filter(([k]) => k !== "id")))}</div>` : ""}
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
  // aba Relatórios (só documentos): quadros empilhados com espaço entre eles
  if (opts.soDocs) { area.innerHTML = `<div style="display:grid;gap:14px">${area.innerHTML}</div>`; return; }
  if (fii && S) { graficosFii(FN, A, S, rotS, provPrincipal); return; }
  if (fip && !opts.soDocs) { graficosFip(f); return; }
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

// ---------- Acompanhamento: resumo dos relatórios do gestor (skill IAgo (.claude/skills/iago), feito pelo chat) ----------
// Arquivo: site/acompanhamento/{cnpj}.json (versionado). Só os fundos já analisados têm a aba.
let MODO_ACOMP = "mes", MES_ACOMP = null, TRI_ACOMP = null;
const STATUS_ACOMP = { "cumprido": "pos", "melhor que o previsto": "pos", "cumprido com atraso": "", "em andamento": "", "atrasado": "neg", "não cumprido": "neg" };
function desenharAcompanhamento(el, R) {
  const rels = R.relatorios || [], porMes = Object.fromEntries(rels.map((r) => [r.mes, r]));
  const pags = (p) => (Array.isArray(p) ? p : [p]).filter((x) => x != null);
  // citação: "out/26, p. 5" com link para o relatório daquele mês
  const cita = (m, p) => { const r = porMes[m]; const t = `${mesAno(m + "-01")}${pags(p).length ? `, p. ${pags(p).join(", ")}` : ""}`;
    return `<span class="sub" style="white-space:nowrap">(${r && r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${t}</a>` : t})</span>`; };
  // p: página do relatório do mês; {m, p}: outro mês; null: o próprio texto já diz a fonte (assembleia, fato relevante, CVM)
  const itens = (l, mesPadrao) => `<ul style="margin:4px 0 0 18px;padding:0">${l.map((x) => x.filhos
    ? `<li style="margin-bottom:4px">${esc(x.t)}${itens(x.filhos, mesPadrao).replace("<ul style=\"", "<ul style=\"list-style:circle;")}</li>`
    : x.refs ? `<li style="margin-bottom:4px">${esc(x.t)} ${x.refs.map(([m, p]) => cita(m, p)).join(" ")}</li>`
    : `<li style="margin-bottom:4px">${esc(x.t)} ${x.p === null
    ? (x.url ? `<span class="sub">(<a href="${esc(x.url)}" target="_blank" rel="noopener">abrir</a>)</span>` : "")
    : cita((x.p && x.p.m) || mesPadrao, x.p && x.p.m ? x.p.p : x.p)}${x.sub && x.sub.length
    ? `<ul style="margin:2px 0 0 18px;padding:0;list-style:circle">${x.sub.map((y) => `<li style="margin-bottom:2px">${esc(y)}</li>`).join("")}</ul>` : ""}</li>`).join("")}</ul>`;
  const secoes = (ss, mes) => ss.map((s) => `<div style="margin-top:10px"><div style="font-weight:700">${esc(s.nome)}${s.nota
    ? ` <span style="font-weight:400" class="sub">(${esc(s.nota)}${s.url ? ` - <a href="${esc(s.url)}" target="_blank" rel="noopener">abrir</a>` : ""})</span>` : ""}</div>${itens(s.itens, mes)}</div>`).join("");
  const D = (R.dados_trimestre || {}).linhas || [];
  // colunas por tipo: FII (cota, cotação, rendimento) e FIDC (subordinação, inadimplência, cedente, captação)
  const reaisOu = (v, c = 2) => (v != null ? `R$ ${num(v, c)}` : "—");
  const cotst = (l) => (l.cotistas != null ? num(l.cotistas, 0) : "—");
  const COLS = R.tipo === "fip" ? [["Patrimônio", (l) => reais(l.pl)], ["Capital comprometido", (l) => reais(l.comprom)], ["Integralizado", (l) => reais(l.integr)],
      ["% integralizado", (l) => (l.integr && l.comprom ? pct(l.integr / l.comprom, 1) : "—")], ["Cotistas", cotst]]
    : R.tipo === "liquido" || (R.tipo === "fiinfra" && (R.dados_trimestre || {}).tipo === "liquido") ? [["Patrimônio", (l) => reais(l.pl)], ["Cota", (l) => (l.vp != null ? num(l.vp, l.vp < 10 ? 4 : 2) : "—")],
      ...(R.tipo === "fiinfra" ? [["Cotação", (l) => reaisOu(l.cotacao)], ["P/VP", (l) => (l.pvp != null ? `${num(l.pvp, 2)}x` : "—")]] : []),
      ["Variação da cota no trimestre", (l) => pct(l.rent_tri, 2)], ["Captação líquida no trimestre", (l) => reais(l.capt_tri)], ["Cotistas", cotst]]
    : R.tipo === "fidc" ? [["Patrimônio", (l) => reais(l.pl)], ["Subordinação da sênior", (l) => pct(l.sub, 1)], ["Subordinação da mezanino", (l) => pct(l.sub_mez, 1)],
      ["Inadimplência (CVM)", (l) => pct(l.inad, 1)], ["Atraso até 30 dias", (l) => pct(l.atr_a30, 2)], ["Maior cedente", (l) => pct(l.ced1, 1)],
      ["Rent. sênior no mês", (l) => pct(l.rent_sen, 2)], ["Rent. júnior no mês", (l) => pct(l.rent_sub, 2)], ["Captação no mês", (l) => reais(l.capt)], ["Cotistas", (l) => (l.cotistas != null ? num(l.cotistas, 0) : "—")]]
    : [["Patrimônio", (l) => reais(l.pl)], ["Cota patrimonial", (l) => reaisOu(l.vp)], ["Cotação", (l) => reaisOu(l.cotacao)], ["P/VP", (l) => (l.pvp != null ? `${num(l.pvp, 2)}x` : "—")],
      ["Rendimento no mês", (l) => reaisOu(l.rend_cota)], ["DY no mês (VP)", (l) => pct(l.dy_mes, 2)], ["Cotistas", (l) => (l.cotistas != null ? num(l.cotistas, 0) : "—")]];
  const tabDados = D.length ? `<div class="painel" style="margin-top:14px"><h2>Dados do trimestre</h2><div class="rolagem"><table class="tabela tabela-compacta">
      <tr><th style="text-align:left">Trimestre</th>${COLS.map(([n]) => `<th>${n}</th>`).join("")}</tr>
      ${D.slice().reverse().map((l) => `<tr><td style="text-align:left">${esc(l.tri)}</td>${COLS.map(([, f]) => `<td>${f(l)}</td>`).join("")}</tr>`).join("")}</table></div>
      <div class="nota">${esc(R.dados_trimestre.fonte)}. Último mês de cada trimestre${R.tipo === "fidc" ? "; subordinação da mezanino = só a júnior; inadimplência = vencidos sobre os direitos creditórios"
        : R.tipo === "fip" ? " (o FIP informa a cada quatro meses: abril, agosto e dezembro)" : R.tipo === "liquido" || R.tipo === "fiinfra" ? "; variação da cota sem os rendimentos distribuídos" : "; rendimento no mês = DY do informe × cota patrimonial"}.</div></div>` : "";
  const MV = R.movimentos;
  const linhaMv = (x, sinal) => `<tr><td style="text-align:left;white-space:normal">${esc(x[0])}</td><td class="${sinal ? (x[1] < 0 ? "neg" : "pos") : ""}">${sinal && x[1] > 0 ? "+" : ""}${reais(x[1])}</td><td>${pct(x[2], 2)}</td></tr>`;
  const tabMv = MV ? `<div class="painel" style="margin-top:14px"><h2>Movimentações da carteira (${mesAno(MV.de + "-01")} → ${mesAno(MV.ate + "-01")})</h2>
      <div class="sub">Composição mensal da carteira (CVM): ${num(MV.n[0], 0)} → ${num(MV.n[1], 0)} ativos; carteira de ${reais(MV.total[0])} → ${reais(MV.total[1])}.</div>
      <div style="margin-top:8px">${[["Entradas", MV.entradas, false], ["Saídas", MV.saidas, false], ["Maiores variações", MV.variacoes, true]].map(([t, l, s]) =>
        `<div style="margin-top:10px"><h3 style="margin:4px 0">${t}</h3><table class="tabela tabela-compacta" style="width:100%"><tr><th style="text-align:left;white-space:normal">Ativo</th><th>${s ? "Variação" : "Valor"}</th><th>% do PL</th></tr>
          ${l.length ? l.map((x) => linhaMv(x, s)).join("") : '<tr><td class="sub" colspan="3">Nenhum.</td></tr>'}</table></div>`).join("")}</div>
      <div class="nota">Ativo sob sigilo não aparece. Ativos agregados pela CVM (como "DEB") não mostram o emissor.</div></div>` : "";
  const IND = R.indicadores;
  const tabInd = IND ? `<div class="painel" style="margin-top:14px"><h2>${esc(IND.titulo || "Indicadores do relatório")}</h2><div class="rolagem"><table class="tabela tabela-compacta">
      <tr><th style="text-align:left">Relatório</th>${IND.colunas.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>
      ${IND.linhas.map((l) => `<tr><td style="text-align:left">${porMes[l.m] && porMes[l.m].url ? `<a href="${esc(porMes[l.m].url)}" target="_blank" rel="noopener">${mesAno(l.m + "-01")}</a>` : mesAno(l.m + "-01")}</td>
        ${l.v.map((v) => `<td>${esc(v ?? "—")}</td>`).join("")}</tr>`).join("")}</table></div>${IND.nota ? `<div class="nota">${esc(IND.nota)}</div>` : ""}</div>` : "";
  const EV = R.eventos || [];
  const tabEventos = EV.length ? `<div class="painel" style="margin-top:14px"><h2>Fatos relevantes, assembleias e comunicados</h2>
      <div class="rolagem rolagem-y" style="max-height:460px"><table class="tabela tabela-compacta"><tr><th>Data</th><th>Tipo</th><th style="text-align:left">O que foi decidido ou comunicado</th><th></th></tr>
        ${EV.map((x) => `<tr><td>${dataBR(x.data)}</td><td style="white-space:nowrap">${esc(x.tipo)}</td><td style="text-align:left">${esc(x.t)}</td>
          <td>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">abrir</a>` : ""}</td></tr>`).join("")}</table></div></div>` : "";
  const tris = R.trimestres || [];
  if (!TRI_ACOMP || !tris.some((t) => t.tri === TRI_ACOMP)) TRI_ACOMP = tris.length ? tris[0].tri : null;
  if (!MES_ACOMP || !porMes[MES_ACOMP]) MES_ACOMP = rels.length ? rels[0].mes : null;
  const T = tris.find((t) => t.tri === TRI_ACOMP), M = porMes[MES_ACOMP];
  const sel = (id, ops, atual) => `<select id="${id}" class="filtro" style="width:150px">${ops.map(([v, n]) => `<option value="${esc(v)}"${v === atual ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
  const corpo = (MODO_ACOMP === "tri" || !rels.length) && T ? `
      ${(() => {   // trimestre = os comentários dos meses juntos, seção por seção (mês mais antigo primeiro)
        const ms = (T.meses || []).filter((m) => porMes[m] && (porMes[m].secoes || []).length);
        if (!ms.length) return secoes(T.secoes || [], T.meses[T.meses.length - 1]);
        const ordem = [], por = {};
        ms.forEach((m) => porMes[m].secoes.forEach((sc) => { if (!por[sc.nome]) { por[sc.nome] = []; ordem.push(sc.nome); }
          sc.itens.forEach((x) => por[sc.nome].push({ ...x, _m: m, p: x.p === null ? null : x.p && x.p.m ? x.p : { m, p: x.p } })); }));
        // itens com rótulo ("Vendeu: …", "Comprou: …") dos vários meses ficam sob um só título, cada operação como subitem
        const agrupar = (l) => { const out = [], tit = {};
          l.forEach((x) => { const m = /^([A-Za-zÀ-ú]+): (.+)$/s.exec(x.t || "");
            if (!m) { out.push(x); return; }
            if (!tit[m[1]]) { tit[m[1]] = { t: m[1], p: null, filhos: [] }; out.push(tit[m[1]]); }
            // sem página: mostra ao menos o mês, para saber de qual carta veio a operação
            tit[m[1]].filhos.push({ ...x, t: m[2][0].toUpperCase() + m[2].slice(1), p: x.p === null && !x.url ? { m: x._m, p: null } : x.p }); });
          // títulos (Vendeu, Comprou, …) primeiro, na ordem do exemplo do usuário; depois os demais fatos, em ordem cronológica
          const pr = (x) => (x.filhos ? ["Vendeu", "Comprou"].indexOf(x.t) + 1 || 3 : 4);
          return out.map((x, i) => [x, i]).sort((a, b) => pr(a[0]) - pr(b[0]) || a[1] - b[1]).map(([x]) => x); };
        const meta = {}; ms.forEach((m) => porMes[m].secoes.forEach((sc) => { if (sc.nota && !meta[sc.nome]) meta[sc.nome] = { nota: sc.nota, url: sc.url }; }));
        // fatos dos meses em ordem cronológica e, no fim, o comentário do gestor resumindo o trimestre
        // (T.comentarios[seção], escrito pelo IAgo; sem ele, os comentários de cada mês, em ordem)
        const doGestor = (x) => /^(O gestor|Segundo o gestor)/.test(x.t || "");
        const C = T.comentarios || {};
        // Posições: só as do último relatório do trimestre; fatos relevantes e demais seções, todos os meses
        const ultPos = [...ms].reverse().find((m) => porMes[m].secoes.some((sc) => sc.nome === "Posições"));
        if (ultPos) por["Posições"] = por["Posições"].filter((x) => x._m === ultPos);
        return secoes(ordem.map((nome) => {
          const fatos = por[nome].filter((x) => !doGestor(x)).map((x) => (x.p === null && !x.url && !meta[nome] ? { ...x, p: { m: x._m, p: null } } : x));
          const com = C[nome] ? [C[nome]] : por[nome].filter(doGestor);
          return { nome, ...(meta[nome] || {}), itens: [...agrupar(fatos), ...com] };
        }), ms[ms.length - 1]);
      })()}
      ${T.atencao && T.atencao.length ? secoes([{ nome: "Outros destaques do trimestre", itens: T.atencao }], T.meses[T.meses.length - 1]) : ""}
      ${T.meses.length ? `<div class="nota">Relatórios lidos: ${T.meses.map((m) => mesAno(m + "-01")).join(", ")}${T.parcial ? " (período parcial)" : ""}.</div>` : ""}`
    : M ? `<div style="font-weight:800;margin-top:4px">Comentário do mês · ${mesAno(M.mes + "-01")}</div>${secoes(M.secoes || [], M.mes)}
      <div class="nota">${!M.url && !M.paginas ? `${esc(M.titulo || "Sem relatório do mês")}: comentário feito com os comunicados e documentos publicados no mês.`
        : `${esc(M.titulo || "Relatório")} de ${mesAno(M.mes + "-01")}, entregue em ${dataBR(M.entrega)} · ${M.paginas} páginas${M.url ? ` · <a href="${esc(M.url)}" target="_blank" rel="noopener">abrir o relatório</a>` : ""}.`}</div>` : '<p class="sub">Sem resumo.</p>';
  const P = R.promessas || [];
  const F = R.foco_eventos || [];
  // título colado no topo (align-items:flex-start) e seletor numa linha só, com largura fixa, para não mudar de posição
  el.innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:6px;align-items:flex-start;flex-wrap:nowrap"><div style="flex:1;min-width:0"><h2 style="margin:0">Acompanhamento do gestor</h2>
        <div class="sub">${esc(R.fonte)} · resumo feito em ${dataBR(R.atualizado_em)}</div>${R.nota_fonte ? `<div class="sub">${esc(R.nota_fonte)}</div>` : ""}</div>
      <div class="seletor" style="flex-wrap:nowrap;flex-shrink:0;align-items:center"><button data-modo="tri" class="${MODO_ACOMP === "tri" || !rels.length ? "ativo" : ""}">${R.tipo === "fip" ? "Período" : "Trimestre"}</button>${rels.length ? `<button data-modo="mes" class="${MODO_ACOMP === "mes" ? "ativo" : ""}">${R.tipo === "fidc" ? "Informe" : R.tipo === "fip" ? "Relatório" : "Mês"}</button>` : ""}
        ${MODO_ACOMP === "tri" || !rels.length ? sel("acomp-tri", tris.map((t) => [t.tri, t.tri + (t.parcial ? " (parcial)" : "")]), TRI_ACOMP) : sel("acomp-mes", rels.map((r) => [r.mes, mesAno(r.mes + "-01")]), MES_ACOMP)}</div></div>
      ${corpo}</div>
    ${tabDados}
    ${tabInd}
    ${tabMv}
    ${tabEventos}
    ${!P.length && R.nota_promessas ? `<div class="painel" style="margin-top:14px"><h2>O que o gestor disse e o que aconteceu</h2><p class="sub">${esc(R.nota_promessas)}</p></div>` : ""}
    ${P.length ? `<div class="painel" style="margin-top:14px"><h2>O que o gestor disse e o que aconteceu</h2><div class="rolagem"><table class="tabela tabela-compacta">
        <tr><th>Dito em</th><th style="text-align:left">O que</th><th>Situação</th><th style="text-align:left">Detalhe</th></tr>
        ${P.map((x) => `<tr><td>${mesAno(x.quando + "-01")}</td><td style="text-align:left">${esc(x.o_que)}</td><td class="${STATUS_ACOMP[x.status] || ""}" style="white-space:nowrap">${esc(x.status)}</td>
          <td style="text-align:left">${esc(x.detalhe)} ${x.ref ? cita(x.ref.m, x.ref.p) : ""}</td></tr>`).join("")}</table></div></div>` : ""}
    ${F.length && R.foco ? `<div class="painel" style="margin-top:14px"><h2>Foco: ${esc(R.foco.titulo)}</h2><div class="sub">${esc(R.foco.descricao)}</div>
      <div class="rolagem rolagem-y" style="max-height:420px"><table class="tabela tabela-compacta"><tr><th>Mês</th>${(R.foco.colunas || ["Ativo", "Inquilino", "Evento"]).map((c) => `<th style="text-align:left">${esc(c)}</th>`).join("")}<th></th></tr>
        ${F.slice().reverse().map((x) => `<tr><td>${mesAno(x.m + "-01")}</td><td style="text-align:left">${esc(x.ativo)}</td><td style="text-align:left">${esc(x.inquilino)}</td>
          <td style="text-align:left" class="${/^saída(?! prevista)/.test(x.evento) ? "neg" : ""}">${esc(x.evento)}</td><td>${cita(x.m, x.p)}</td></tr>`).join("")}</table></div></div>` : ""}
    <div class="nota" style="margin-top:8px">Resumo só com o que está nos relatórios do gestor, com a página citada; sem opinião nem recomendação. ${R.leitura ? `Leitura: ${R.leitura.relatorios} relatórios, ${num(R.leitura.paginas, 0)} páginas.` : ""}</div>`;
  el.querySelectorAll("[data-modo]").forEach((b) => b.addEventListener("click", () => { MODO_ACOMP = b.dataset.modo; desenharAcompanhamento(el, R); }));
  const st = el.querySelector("#acomp-tri"), sm = el.querySelector("#acomp-mes");
  if (st) st.addEventListener("change", () => { TRI_ACOMP = st.value; desenharAcompanhamento(el, R); });
  if (sm) sm.addEventListener("change", () => { MES_ACOMP = sm.value; desenharAcompanhamento(el, R); });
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
  // séries longas (monitorado/histórico) + as que só o informe recente traz (faixas de atraso, cedentes etc.), alinhadas pelo mês
  // séries do arquivo: meses próprios (FII desde 2016) ou os meses comuns dos estruturados
  const serieBase = f.serie || {}, posBase = Object.fromEntries((serieBase.meses || grupo.meta.meses).map((x, i) => [x, i]));
  const juntar = (longa, ms) => ({ ...Object.fromEntries(Object.keys(serieBase).filter((k) => !(k in longa) && Array.isArray(serieBase[k]))
    .map((k) => [k, ms.map((x) => (x in posBase ? serieBase[k][posBase[x]] : null))])), ...longa, meses: ms });
  if (hist && hist.serie && hist.serie.meses && hist.serie.meses.length) f.serie = juntar(hist.serie, hist.serie.meses);
  if (hist && hist.serie_q && hist.serie_q.datas && hist.serie_q.datas.length) f.serie_q = hist.serie_q;
  if (hist && hist.documentos) f.documentos = hist.documentos;
  // histórico completo desde o início (pipeline/fundo_historico.py): todos os informes e todos os documentos do Fundos.NET
  const H = await dados(`dados/estruturados/historico/${cnpj}.json`).catch(() => null);
  if (H && H.mensal.meses.length) f.serie = juntar(H.mensal.serie, H.mensal.meses);
  const FN = await dadosGz(`dados/monitoramento/fnet/${cnpj}.json.gz`).catch(() => null);
  let abasEst = FN ? [...ABAS_EST.slice(0, 1), ["fnet", FN.fonte === "CVM" ? "Relatórios (CVM)" : FN.fonte === "B3" ? "Relatórios (B3)" : "Relatórios (Fundos.NET)"], ...ABAS_EST.slice(1)] : ABAS_EST;
  if (H) abasEst = [...abasEst.slice(0, -1), ["informes", "Informes (histórico)"], ["documentos", `Documentos (${H.documentos.length})`]];
  if (tipo === "fii") abasEst = [["informacoes", "Informações"], ["patrimonio", "Patrimônio"], ["rentabilidade", "Rentabilidade"], ["carteiraFii", "Carteira"],
    ...(FN ? [["fnet", "Relatórios"]] : []), ...(H ? [["informes", "Informes (histórico)"]] : []),
    ["documentos", H ? `Documentos (${H.documentos.length})` : "Documentos"]];
  if (tipo === "fiagro") abasEst = [["informacoes", "Informações"], ["patrimonio", "Patrimônio"], ["rentabilidade", "Rentabilidade"], ["carteiraAgro", "Carteira"],
    ...(FN ? [["fnet", "Relatórios e rendimentos"]] : []), ...(H ? [["informes", "Informes (histórico)"]] : []), ["documentos", H ? `Documentos (${H.documentos.length})` : "Documentos"]];
  if (tipo === "fip") abasEst = [["informacoes", "Informações"], ["patrimonio", "Patrimônio"], ["rentabilidade", "Rentabilidade"], ["carteiraFip", "Carteira"],
    ...(FN ? [["fnet", "Relatórios"]] : []), ...(H ? [["informes", "Informes (histórico)"]] : []), ["documentos", H ? `Documentos (${H.documentos.length})` : "Documentos"]];
  if (tipo === "fidc") abasEst = [["informacoes", "Informações"], ["patrimonio", "Patrimônio"], ["rentabilidade", "Rentabilidade"], ["carteiraFidc", "Carteira"],
    ...(FN ? [["fnet", "Relatórios"]] : []), ...(H ? [["informes", "Informes (histórico)"]] : []), ["documentos", H ? `Documentos (${H.documentos.length})` : "Documentos"]];
  // fundo já analisado pela skill IAgo (.claude/skills/iago): aba Acompanhamento logo depois de Informações
  const ACP = await dados(`acompanhamento/${cnpj}.json`).catch(() => null);
  if (ACP) abasEst = [abasEst[0], ["acompanhamento", "Acompanhamento"], ...abasEst.slice(1)];
  if (!abasEst.some(([k]) => k === ABA_EST)) ABA_EST = abasEst[0][0];
  const meses = H && H.mensal.meses.length ? H.mensal.meses : hist && hist.serie && hist.serie.meses ? hist.serie.meses : (f.serie && f.serie.meses) || grupo.meta.meses, JAN = hist || H ? 1000 : 40;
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
  // FII: Rentabilidade e Rendimentos ficam como subseções da aba Rentabilidade (desenham no quadro da subseção)
  const area = () => (tipo === "fii" && ABA_EST === "rentabilidade" && document.getElementById("rent-fii")) || document.getElementById("aba-est");
  const g = (id, titulo) => `<div class="painel"><h2>${titulo}</h2><div class="grafico" id="${id}"></div></div>`;
  // ---------- FII: padrão aprovado (Informações, Rentabilidade × IFIX, Carteira, Documentos), sem cartões ----------
  const CTF = (await cotacoesFundos()), CT = CTF.fundos[cnpj] || null;
  const [BM, TK] = ["fii", "fidc", "fip", "fiagro"].includes(tipo) ? await Promise.all([dados("dados/benchmarks.json").catch(() => null), dados("dados/estruturados/tickers.json").catch(() => null)]) : [null, null];
  const ifix = {};
  if (BM && BM.retornos.IFIX) BM.meses.forEach((mm, i) => { ifix[mm] = BM.retornos.IFIX[i]; });
  const serieFii = () => {
    const s = f.serie || {}, out = { meses: [], r: [], dy: [] };
    meses.forEach((mm, i) => { if (s.rent && s.rent[i] != null) { out.meses.push(mm); out.r.push(s.rent[i]); out.dy.push(s.dy ? s.dy[i] : null); } });
    return out;
  };
  const tabInfo = (linhas, nota) => `<div class="painel"><table class="tabela tabela-info" style="border-collapse:separate;border-spacing:0"><thead><tr>
      <th colspan="2" style="text-align:center;background:${COR.ambar};color:#fff;font-size:14px;padding:10px 12px;border-radius:10px 10px 0 0">Informações</th></tr></thead><tbody>
      ${linhas.map(([k, v]) => (k === null ? `<tr><td colspan="2" style="text-align:center;font-weight:700;background:${COR.azul};color:#fff;padding:8px 12px">${esc(v)}</td></tr>`
        : `<tr><td style="text-align:left" class="sub">${k}</td><td style="text-align:left">${v && v.html !== undefined ? v.html : esc(v ?? "—")}</td></tr>`)).join("")}</tbody></table>
    <div class="nota">${nota}</div></div>`;
  // imóveis do informe trimestral (sem as linhas repetidas sem classe)
  // fonte única por dado: informes da CVM (banco da 4UM); do Fundos.NET só o que a CVM não traz (setor dos inquilinos)
  const imoveisFii = () => {
    if (!f.imoveis) return null;
    const lista = f.imoveis.lista.filter((x) => x[1]);
    if (!lista.length) return null;
    const out = { ...f.imoveis, lista, n: Math.min(f.imoveis.n, lista.length < f.imoveis.lista.length ? lista.length : f.imoveis.n) };
    const T = FN && FN.trimestral_atual;
    if ((!out.setores || !out.setores.length) && T && T.imoveis) {
      const ac = {};
      T.imoveis.forEach((i) => (i.inquilinos || []).forEach(([s, , pf]) => { if (s && pf) ac[s] = (ac[s] || 0) + pf; }));
      out.setores = Object.entries(ac).sort((a, b) => b[1] - a[1]).slice(0, 8);
      out.setores_fonte = "Fundos.NET";
    }
    return out;
  };
  const fii = {
    informacoes: () => {
      const G = f.geral || {}, im = imoveisFii(), tx = f.anbima && (f.anbima["Taxa global"] || Object.values(f.anbima)[0]);
      const desp = f.despesas && f.despesas.Percentual_Despesas_Taxa_Administracao;
      const S = serieFii(), u12 = S.meses.slice(-12), r12f = S.r.slice(-12).reduce((a, v) => a * (1 + v), 1) - 1;
      const r12i = u12.length === 12 && u12.every((mm) => ifix[mm] != null) ? u12.reduce((a, mm) => a * (1 + ifix[mm]), 1) - 1 : null;
      const pond = (k) => { const l = (im ? im.lista : []).filter((x) => x[k] != null && x[5]); const p = l.reduce((a, x) => a + x[5], 0); return p ? l.reduce((a, x) => a + x[k] * x[5], 0) / p : null; };
      const cot = Object.entries(f.cotistas_tipo || {}).sort((a, b) => b[1] - a[1])[0];
      const ntot = Object.values(f.cotistas_tipo || {}).reduce((a, v) => a + v, 0);
      const sec = (t) => [null, t];
      const linhas = [
        sec("Identificação"), ["Nome", cl.Denominacao_Social], ["CNPJ", cnpjBR(cnpj)], ["Ticker (B3)", (TK && (TK.tickers || TK)[cnpj]) || "não listado"],
        ["Segmento", G.Segmento_Atuacao || f.categoria], ["Tipo de gestão", G.Tipo_Gestao], ["Público-alvo", G.Publico_Alvo || cl.Publico_Alvo],
        ["Prazo de duração", G.Prazo_Duracao], ["Início do funcionamento", dataBR(G.Data_Funcionamento || fu.Data_Constituicao)], ["Situação", cl.Situacao],
        sec("Prestadores de serviço"), ["Gestor", fu.Gestor], ["Administrador", fu.Administrador || G.Nome_Administrador], ["Custodiante", cl.Custodiante], ["Auditor", cl.Auditor],
        sec("Condições"),
        ["Taxa de administração", tx ? `${tx.valor} (cadastro ANBIMA${tx.desde ? `, desde ${dataBR(tx.desde)}` : ""})`
          : desp != null ? `${num(desp * 100, 3)}% do patrimônio no mês (despesa do informe mensal)` : { html: `não informada · <a href="${URL_SGF}" target="_blank" rel="noopener">regulamento (SGF)</a>` }],
        ["Cotas emitidas", G.Quantidade_Cotas_Emitidas ? num(+G.Quantidade_Cotas_Emitidas, 0) : null],
        sec("Números"), ["Patrimônio", `${reais(m.pl)}${f.ref ? ` (informe de ${mesAno(f.ref)})` : ""}`], ["Valor patrimonial da cota", m.vp != null ? `R$ ${num(m.vp, 2)}` : null],
        ["Cotistas", num(m.cotistas, 0)], ["Dividend yield em 12 meses", pct(m.dy12, 2)],
        ["Rentabilidade efetiva em 12 meses", S.r.length >= 12 ? `${pct(r12f, 2)}${r12i != null ? ` · IFIX ${pct(r12i, 2)}` : ""}` : pct(m.rent12, 2)],
        ["Principal tipo de cotista", cot && ntot ? `${cot[0].replace(/_/g, " ").toLowerCase()} (${num((cot[1] / ntot) * 100, 1)}% dos cotistas)` : null],
        ...linhasMercado(CT, m.vp, m.pl && m.vp ? m.pl / m.vp : null, m.dy12 && m.vp ? m.dy12 * m.vp : null),
        sec("Portfólio de imóveis"),
        ["Imóveis", im ? `${num(im.n, 0)} (informe trimestral de ${dataBR(im.ref)})` : "sem imóveis no informe trimestral"],
        ...(im ? [["Vacância média", pond(3) != null ? `${pct(pond(3), 1)} (ponderada pela receita)` : null],
          ["Inadimplência média", pond(4) != null ? `${pct(pond(4), 1)} (ponderada pela receita)` : null],
          ...(im.setores && im.setores.length ? [["Principal setor dos inquilinos", `${im.setores[0][0]} (${pct(im.setores[0][1], 1)} das receitas)`]] : [])] : []),
      ];
      area().innerHTML = tabInfo(linhas, `Fontes: cadastro e informes mensal e trimestral de FII da CVM; taxa do cadastro ANBIMA; ticker da B3; IFIX da B3.`);
      contatoNaPagina(area(), fu.CPF_CNPJ_Gestor);
    },
    rentabilidade: () => {
      const S = serieFii();
      if (!S.meses.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem informe mensal suficiente para a rentabilidade.</p></div>'; return; }
      const nT = S.meses.length, ano = S.meses[nT - 1].slice(0, 4);
      const opc = [["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["tudo", `Desde o início (${mesAno(S.meses[0] + "-01")})`]];
      if (!opc.some(([k]) => k === JANELA_FUNDO)) JANELA_FUNDO = "36";
      const ini = JANELA_FUNDO === "ytd" ? S.meses.findIndex((x) => x.startsWith(ano)) : JANELA_FUNDO === "tudo" ? 0 : Math.max(0, nT - +JANELA_FUNDO);
      const ms = S.meses.slice(ini), rf = S.r.slice(ini), ri = ms.map((x) => ifix[x] ?? null), dy = S.dy.slice(ini);
      const acum = (rs) => { let a = 1; return rs.map((r) => (r == null ? null : (a *= 1 + r) - 1)); };
      const ac = MODO_RENT_FUNDO === "acumulada", tem = ri.some((v) => v != null);
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${ac ? "Rentabilidade acumulada: fundo × IFIX" : "Rentabilidade mensal: fundo × IFIX"}</h2>
          <div style="display:flex;gap:8px;align-items:center"><select class="filtro" id="fii-janela" style="width:auto;min-width:0">${opc.map(([k, t]) => `<option value="${k}" ${k === JANELA_FUNDO ? "selected" : ""}>${t}</option>`).join("")}</select>
          <div class="seletor" id="fii-modo">${[["mensal", "Mensal"], ["acumulada", "Acumulada"]].map(([k, t]) => `<button data-k="${k}" class="${k === MODO_RENT_FUNDO ? "ativo" : ""}">${t}</button>`).join("")}</div></div></div>
        <div id="g-fii-rent" class="grafico" style="height:max(460px, calc(100vh - 300px))"></div>
        <div class="nota">Rentabilidade efetiva do mês informada pelo administrador (informe mensal da CVM: variação da cota mais rendimentos distribuídos). IFIX: B3, retorno mensal pelo fechamento.
          ${ac ? "" : "Linha cinza (eixo da direita): dividend yield do mês."}</div></div>`;
      document.getElementById("fii-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); fii.rentabilidade(); });
      document.getElementById("fii-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_RENT_FUNDO = b.dataset.k; limparGraficos(); fii.rentabilidade(); });
      const rot2 = ms.map((x) => mesAno(`${x}-01`));
      if (ac) grafico(document.getElementById("g-fii-rent"), { rotulos: rot2, eixoEsq: "pct", janela: 1000,
        series: [{ nome: "Fundo", tipo: "line", cor: COR.ambar, valores: acum(rf) }, ...(tem ? [{ nome: "IFIX", tipo: "line", cor: COR.azul, valores: acum(ri) }] : [])] });
      else {
        const mx = Math.ceil(Math.max(...[...rf, ...ri].filter((v) => v != null).map(Math.abs)) * 100) / 100 || 0.01;
        const dyp = dy.map((v) => (v == null ? null : +(v * 100).toFixed(3))), md = Math.ceil(Math.max(0.1, ...dyp.filter((v) => v != null)) * 10) / 10;
        grafico(document.getElementById("g-fii-rent"), { rotulos: rot2, eixoEsq: "pct", eixoDir: "pp", limitesEsq: [-mx, mx, mx / 2], limitesDir: [-md, md, md / 2], janela: 1000,
          series: [{ nome: "Fundo", tipo: "bar", cor: COR.ambar, valores: rf }, ...(tem ? [{ nome: "IFIX", tipo: "bar", cor: COR.azul, valores: ri }] : []),
            { nome: "Dividend yield do mês", tipo: "line", cor: COR.roxo, eixo: "dir", valores: dyp }] });
      }
    },
    patrimonio: () => {
      const s = f.serie || {}, idx = meses.map((x, i) => i).filter((i) => s.pl && s.pl[i] != null);
      if (!idx.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem informe mensal para o patrimônio.</p></div>'; return; }
      const ms = idx.map((i) => meses[i]), nT = ms.length, ano = ms[nT - 1].slice(0, 4);
      const opc = [["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["tudo", `Desde o início (${mesAno(ms[0] + "-01")})`]];
      if (!opc.some(([k]) => k === JANELA_FUNDO)) JANELA_FUNDO = "36";
      const ini = JANELA_FUNDO === "ytd" ? ms.findIndex((x) => x.startsWith(ano)) : JANELA_FUNDO === "tudo" ? 0 : Math.max(0, nT - +JANELA_FUNDO);
      const sel = idx.slice(ini), v = (k) => sel.map((i) => (s[k] ? s[k][i] : null)), rot2 = sel.map((i) => mesAno(`${meses[i]}-01`));
      const visoes = [["pl", "Patrimônio líquido"], ["cotistas", "Cotistas"], ...(CT && tipo !== "fip" ? [["pvp", "P/VP"]] : [])];
      if (!visoes.some(([k]) => k === MODO_PAT)) MODO_PAT = "pl";
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${visoes.find(([k]) => k === MODO_PAT)[1]}</h2>
          <div style="display:flex;gap:8px;align-items:center"><select class="filtro" id="pat-janela" style="width:auto;min-width:0">${opc.map(([k, t]) => `<option value="${k}" ${k === JANELA_FUNDO ? "selected" : ""}>${t}</option>`).join("")}</select>
          <div class="seletor" id="pat-modo">${visoes.map(([k, t]) => `<button data-k="${k}" class="${k === MODO_PAT ? "ativo" : ""}">${t}</button>`).join("")}</div></div></div>
          <div id="g-pat" class="grafico" style="height:400px"></div>
          ${MODO_PAT === "pvp" ? '<div class="nota">P/VP: fechamento do último pregão do mês (B3) ÷ valor patrimonial da cota do mesmo mês (informe da CVM). Abaixo de 1: deságio.</div>' : ""}</div>
        <div class="painel" style="margin-top:14px"><h2>Valor patrimonial da cota</h2><div id="g-vp" class="grafico" style="height:340px"></div>
          <div class="nota">Informe mensal da CVM. ${tipo === "fiagro" ? "Fiagro" : "FII"} não tem captação e resgate diários: o patrimônio muda por emissões de cotas, resultado e amortizações.</div></div>`;
      document.getElementById("pat-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); fii.patrimonio(); });
      document.getElementById("pat-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_PAT = b.dataset.k; limparGraficos(); fii.patrimonio(); });
      const pos = CT ? Object.fromEntries(CTF.meses.map((x, i) => [x, i])) : {}, vpv = v("vp");
      const pvp = sel.map((i, j) => { const x = meses[i] in pos ? CT.fech[pos[meses[i]]] : null; return x != null && vpv[j] ? +(x / vpv[j]).toFixed(3) : null; });
      grafico(document.getElementById("g-pat"), MODO_PAT === "pvp"
        ? { rotulos: rot2, eixoEsq: "numero", janela: 1000, series: [{ nome: "P/VP", tipo: "line", cor: COR.ambar, valores: pvp }] }
        : { rotulos: rot2, eixoEsq: MODO_PAT === "pl" ? "reais" : "qtd", janela: 1000,
          series: [MODO_PAT === "pl" ? { nome: "Patrimônio líquido", tipo: "bar", cor: COR.ambar, valores: v("pl") } : { nome: "Cotistas", tipo: "bar", cor: COR.ambar, valores: v("cotistas") }] });
      grafico(document.getElementById("g-vp"), { rotulos: rot2, eixoEsq: "preco", janela: 1000, series: [{ nome: "Valor patrimonial da cota", tipo: "line", cor: COR.ambar, valores: v("vp") }] });
    },
    rendimentos: () => {
      // rendimento por cota: avisos do Fundos.NET (monitorados) ou dividend yield do informe mensal × valor patrimonial da cota
      const s = f.serie || {}, idx = meses.map((x, i) => i).filter((i) => s.dy && s.dy[i] != null);
      if (!idx.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem rendimentos no informe mensal.</p></div>'; return; }
      const prov = {};
      const vistos = new Set();   // o mesmo aviso aparece repetido (reapresentado): conta uma vez por data-com e valor
      // só o ticker principal da cota (o mais frequente): recibos e direitos de subscrição (ex.: HGLG13) ficam de fora
      const pv0 = ((FN && FN.proventos) || []).filter((p) => p[5] === "Rendimento"), cnt = {};
      pv0.forEach((p) => { cnt[p[1]] = (cnt[p[1]] || 0) + 1; });
      const tkP = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      pv0.filter((p) => p[1] === tkP).forEach((p) => {
        const id = `${p[0]}|${p[2]}`; if (vistos.has(id)) return; vistos.add(id);
        const k = String(p[0]).slice(0, 7); (prov[k] = prov[k] || []).push(p); });
      const J = janelaSel("rend-janela", idx.map((i) => meses[i])), sel = idx.slice(J.ini), rot2 = sel.map((i) => mesAno(`${meses[i]}-01`));
      const porCota = sel.map((i) => { const m = meses[i]; return prov[m] ? prov[m].reduce((a, p) => a + (+p[2] || 0), 0) : s.vp && s.vp[i] && s.dy[i] != null ? s.dy[i] * s.vp[i] : null; });
      const dyM = sel.map((i) => s.dy[i]);
      const dy12 = sel.map((i) => { const k = idx.indexOf(i); if (k < 11) return null; const w = idx.slice(k - 11, k + 1).map((j) => s.dy[j]); return w.every((v) => v != null) ? w.reduce((a, v) => a + v, 0) : null; });
      const posC = CT ? Object.fromEntries(CTF.meses.map((x, i) => [x, i])) : {};
      const dyMerc = CT ? sel.map((i, j) => { const k = idx.indexOf(i); if (k < 11) return null; const p = meses[i] in posC ? CT.fech[posC[meses[i]]] : null;
        const r12 = idx.slice(k - 11, k + 1).map((jj) => { const m = meses[jj]; return prov[m] ? prov[m].reduce((a, q) => a + (+q[2] || 0), 0) : s.vp && s.vp[jj] && s.dy[jj] != null ? s.dy[jj] * s.vp[jj] : null; });
        return p && r12.every((v) => v != null) ? r12.reduce((a, v) => a + v, 0) / p : null; }) : null;
      const fonte = (i) => (prov[meses[i]] ? "aviso (B3)" : "informe (CVM)");
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Rendimento por cota no mês</h2>${J.html}</div>
          <div id="g-rend-cota" class="grafico" style="height:340px"></div></div>
        <div class="painel" style="margin-top:14px"><h2>Dividend yield</h2><div id="g-rend-dy" class="grafico" style="height:340px"></div>
          <div class="nota">Sobre o valor patrimonial da cota (informe mensal da CVM): no mês e soma de 12 meses.${CT ? " Sobre a cotação: rendimentos de 12 meses ÷ fechamento do último pregão do mês (B3)." : ""}</div></div>
        <div class="painel" style="margin-top:14px"><h2>Distribuições</h2><div class="rolagem rolagem-y" style="max-height:420px"><table class="tabela">
          <tr><th>Mês</th><th>Valor por cota</th><th>Dividend yield (VP)</th>${Object.keys(prov).length ? "<th>Data-com</th><th>Pagamento</th>" : ""}<th>Fonte</th></tr>
          ${sel.map((i, j) => [i, j]).reverse().map(([i, j]) => `<tr><td>${rot2[j]}</td><td>${porCota[j] != null ? `R$ ${num(porCota[j], 2)}` : "—"}</td><td>${pct(dyM[j], 2)}</td>
            ${Object.keys(prov).length ? `<td>${prov[meses[i]] ? prov[meses[i]].map((p) => dataBR(p[0])).join(", ") : "—"}</td><td>${prov[meses[i]] ? prov[meses[i]].map((p) => dataBR(p[3])).join(", ") : "—"}</td>` : ""}
            <td class="sub">${fonte(i)}</td></tr>`).join("")}</table></div>
          <div class="nota">Valor por cota: o aviso de rendimento da B3 (Fundos.NET) quando o fundo é monitorado; nos demais, dividend yield do informe × valor patrimonial da cota (aproximado).</div></div>`;
      document.getElementById("rend-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); fii.rendimentos(); });
      grafico(document.getElementById("g-rend-cota"), { rotulos: rot2, eixoEsq: "preco", janela: 1000, series: [{ nome: "Rendimento por cota (R$)", tipo: "bar", cor: COR.ambar, valores: porCota }] });
      grafico(document.getElementById("g-rend-dy"), { rotulos: rot2, eixoEsq: "pct", janela: 1000,
        series: [{ nome: "DY no mês", tipo: "bar", cor: COR.ambar, valores: dyM }, { nome: "DY 12 meses (VP)", tipo: "line", cor: COR.azul, valores: dy12 },
          ...(dyMerc ? [{ nome: "DY 12 meses (cotação)", tipo: "line", cor: COR.roxo, valores: dyMerc }] : [])] });
    },
    carteiraFii: () => {
      const comp = (f.composicao || []).filter((x) => x[1] > 0), im = imoveisFii();
      const tot = comp.reduce((a, x) => a + x[1], 0);
      area().innerHTML = `${comp.length ? `<div class="painel" style="margin-bottom:14px"><h2>Composição dos ativos (${f.ref ? mesAno(f.ref) : ""})</h2>
          <div id="g-fii-pizza" class="grafico" style="height:420px"></div>
          <div class="nota">Informe mensal de FII da CVM (ativo) · total ${reais(tot)}.</div></div>` : ""}
        ${im ? `<div class="painel"><h2>Imóveis (informe trimestral de ${dataBR(im.ref)})</h2><div class="rolagem"><table class="tabela">
          <tr><th style="text-align:left">Imóvel</th><th style="text-align:left">Classe</th><th>Área (m²)</th><th>Vacância</th><th>Inadimplência</th><th>% das receitas</th></tr>
          ${im.lista.map(([n, c, a, v, i, r]) => `<tr><td style="text-align:left;white-space:normal;min-width:240px">${esc(n || "—")}</td><td style="text-align:left" class="sub">${esc(c || "—")}</td>
            <td>${a == null ? "—" : num(a, 0)}</td><td>${v == null ? "—" : pct(v, 1)}</td><td>${i == null ? "—" : pct(i, 1)}</td><td>${r == null ? "—" : pct(r, 1)}</td></tr>`).join("")}</table></div>
          ${im.n > im.lista.length ? `<div class="sub">Mostrando os ${im.lista.length} imóveis de maior receita, de ${im.n}.</div>` : ""}
          ${im.setores && im.setores.length ? `<h2 style="margin-top:14px">Receita por setor dos inquilinos</h2><table class="tabela"><tr><th style="text-align:left">Setor</th><th>% das receitas</th></tr>
            ${im.setores.map(([s, p]) => `<tr><td style="text-align:left">${esc(s)}</td><td>${pct(p, 1)}</td></tr>`).join("")}</table>` : ""}
          <div class="nota">Informe trimestral de FII da CVM${im.setores_fonte ? "; setor dos inquilinos do informe trimestral no Fundos.NET (a CVM não traz o setor deste fundo)" : ""}.</div></div>` : ""}
        ${!comp.length && !im ? '<div class="painel"><p class="sub">Sem composição de ativos nos informes da CVM.</p></div>' : ""}`;
      if (!comp.length) return;
      const g2 = echarts.init(document.getElementById("g-fii-pizza"), null, { renderer: "canvas" });
      graficos.push(g2);
      g2.setOption({ color: [...PALETA_DATAS, "#2E4A10", "#A8D46F", "#707070", "#D9EEC0", "#3A3A3A", "#7FA94A"], textStyle: { fontFamily: "Montserrat" },
        tooltip: { trigger: "item", formatter: (q) => `${esc(q.name)}<br><b>${reais(q.value)}</b> · ${num(q.percent, 2)}%` },
        series: [{ type: "pie", radius: ["35%", "70%"], data: comp.map(([t, v]) => ({ name: t, value: v })), label: { formatter: (q) => `${q.name}\n${num(q.percent, 1)}%`, color: COR.texto, fontSize: 11 } }] });
    },
  };
  // ---------- FIDC: padrão aprovado (Informações, Patrimônio, Rentabilidade × CDI, Carteira, Documentos), sem cartões ----------
  const RFX = tipo === "fidc" || tipo === "fiagro" ? await dados("dados/indices_rf.json").catch(() => null) : null;
  const cdiM = {};
  if (RFX && RFX.retornos.CDI) RFX.meses.forEach((mm, i) => { cdiM[mm] = RFX.retornos.CDI[i]; });
  const janelaSel = (id, ms) => {
    const nT = ms.length, ano = ms[nT - 1].slice(0, 4);
    const opc = [["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ["tudo", `Desde o início (${mesAno(ms[0] + "-01")})`]];
    if (!opc.some(([k]) => k === JANELA_FUNDO)) JANELA_FUNDO = "24";
    const ini = JANELA_FUNDO === "ytd" ? Math.max(0, ms.findIndex((x) => x.startsWith(ano))) : JANELA_FUNDO === "tudo" ? 0 : Math.max(0, nT - +JANELA_FUNDO);
    return { ini, html: `<select class="filtro" id="${id}" style="width:auto;min-width:0">${opc.map(([k, t]) => `<option value="${k}" ${k === JANELA_FUNDO ? "selected" : ""}>${t}</option>`).join("")}</select>` };
  };
  const idxFidc = () => meses.map((x, i) => i).filter((i) => f.serie && f.serie.pl && f.serie.pl[i] != null);
  const fidc = {
    informacoes: () => {
      const G = f.geral || {}, s = f.serie || {}, tx = f.anbima && (f.anbima["Taxa global"] || Object.values(f.anbima)[0]);
      const idx = idxFidc(), u = idx[idx.length - 1];
      const sen12 = idx.slice(-12).map((i) => s.rent_jun ? s.rent_jun[i] : null), ms12 = idx.slice(-12).map((i) => meses[i]);
      const acm = (xs) => (xs.length === 12 && xs.every((v) => v != null) ? xs.reduce((a, v) => a * (1 + v), 1) - 1 : null);
      const rs = acm(sen12), rc = acm(ms12.map((x) => cdiM[x] ?? null));
      const gar = f.garantias && f.garantias.TAB_X_PR_GARANTIA_DIRCRED;
      const ced = (f.cedentes || []).map((c) => c[1]).filter((v) => v != null);
      const aberto = /ABERTO/i.test(G.CONDOM || "");
      const prazo = (p, t) => (p != null && p !== "" ? `D+${num(+p, 0)}${t ? ` (${String(t).toLowerCase()})` : ""}` : null);
      const sec = (t) => [null, t];
      const linhas = [
        sec("Identificação"), ["Nome", cl.Denominacao_Social], ["CNPJ", cnpjBR(cnpj)], ["Ticker (B3)", (TK && (TK.tickers || TK)[cnpj]) || "não listado"],
        ["Setor predominante", f.categoria], ["Condomínio", G.CONDOM ? G.CONDOM.charAt(0) + G.CONDOM.slice(1).toLowerCase() : cl.Forma_Condominio],
        ["Estrutura", G.CLASSE_UNICA === "S" ? "Classe única" : G.CLASSE_UNICA === "N" ? "Multiclasse" : null],
        ["Exclusivo", G.FUNDO_EXCLUSIVO === "S" ? "Sim" : G.FUNDO_EXCLUSIVO === "N" ? "Não" : null], ["Público-alvo", cl.Publico_Alvo],
        ["Início", dataBR(fu.Data_Constituicao || cl.Data_Constituicao)], ["Situação", cl.Situacao],
        sec("Prestadores de serviço"), ["Gestor", fu.Gestor], ["Administrador", fu.Administrador || G.ADMIN], ["Custodiante", cl.Custodiante], ["Auditor", cl.Auditor],
        sec("Condições"),
        ["Taxa de administração", tx ? `${tx.valor} (cadastro ANBIMA${tx.desde ? `, desde ${dataBR(tx.desde)}` : ""})` : { html: `não informada · <a href="${URL_SGF}" target="_blank" rel="noopener">regulamento (SGF)</a>` }],
        ...(aberto ? [["Conversão do resgate", prazo(G.PRAZO_CONVERSAO_COTA, G.TP_PRAZO_CONVERSAO_COTA)], ["Pagamento do resgate", prazo(G.PRAZO_PAGTO_RESGATE, G.TP_PRAZO_PAGTO_RESGATE)]] : []),
        sec("Números"), ["Patrimônio", `${reais(m.pl)}${f.ref ? ` (informe de ${mesAno(f.ref)})` : ""}`], ["Direitos creditórios", u != null && s.dc ? reais(s.dc[u]) : null],
        ["Cotistas", num(m.cotistas, 0)], [`Rentabilidade da cota subordinada júnior em 12 meses${m.cota_jun ? ` (${m.cota_jun})` : ""}`, rs != null ? `${pct(rs, 2)}${rc ? ` · CDI ${pct(rc, 2)} · ${num((rs / rc) * 100, 0)}% do CDI` : ""}` : pct(m.rent12, 2)],
        ...linhasMercado(CT, null, null, null),
        sec("Risco"), ["Inadimplência", m.inad != null ? `${pct(m.inad, 2)} dos direitos creditórios` : null],
        ["Subordinação da cota sênior", m.sub != null ? `${pct(m.sub, 2)} (mezanino + subordinada, % do total de cotas)` : null],
        ...(u != null && s.sub_mez && s.sub_mez[u] != null ? [["Subordinação da cota mezanino", `${pct(s.sub_mez[u], 2)} (subordinada, % do total de cotas)`]] : []),
        ["Garantias", gar != null ? `${num(+gar, 1)}% dos direitos creditórios` : null],
        ["Concentração de cedentes", u != null && s.ced1 && s.ced1[u] != null ? `maior ${pct(s.ced1[u], 1)} · 5 maiores ${pct(s.ced5[u], 1)} · 9 maiores ${pct(s.ced9[u], 1)}`
          : ced.length ? `maior ${num(Math.max(...ced), 1)}%` : null],
      ];
      area().innerHTML = tabInfo(linhas, "Fontes: cadastro e informe mensal de FIDC da CVM (tabelas I a X); taxa do cadastro ANBIMA; CDI do Banco Central.");
      contatoNaPagina(area(), fu.CPF_CNPJ_Gestor);
    },
    patrimonio: () => {
      const s = f.serie || {}, idx = idxFidc();
      if (!idx.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem informe mensal para o patrimônio.</p></div>'; return; }
      const J = janelaSel("pat-janela", idx.map((i) => meses[i])), sel = idx.slice(J.ini), v = (k) => sel.map((i) => (s[k] ? s[k][i] : null)), rot2 = sel.map((i) => mesAno(`${meses[i]}-01`));
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Patrimônio líquido e direitos creditórios</h2>${J.html}</div>
          <div id="g-pat" class="grafico" style="height:380px"></div></div>
        <div class="painel" style="margin-top:14px"><h2>Movimento das cotas no mês</h2><div id="g-mov" class="grafico" style="height:380px"></div>
          <div class="nota">Informe mensal de FIDC da CVM (tabelas IV, I e X.4). Captações para cima; resgates pagos e amortizações para baixo. Mês sem movimento fica em branco.</div></div>`;
      document.getElementById("pat-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); fidc.patrimonio(); });
      grafico(document.getElementById("g-pat"), { rotulos: rot2, eixoEsq: "reais", janela: 1000,
        series: [{ nome: "Patrimônio líquido", tipo: "bar", cor: COR.ambar, valores: v("pl") }, { nome: "Direitos creditórios", tipo: "bar", cor: COR.azul, valores: v("dc") }] });
      grafico(document.getElementById("g-mov"), { rotulos: rot2, eixoEsq: "reais", janela: 1000,
        series: [{ nome: "Captações", tipo: "bar", cor: COR.ambar, valores: v("capt").map((x) => x || null) },
          { nome: "Resgates", tipo: "bar", cor: COR.azul, valores: v("resg").map((x) => (x ? -x : null)) },
          { nome: "Amortizações", tipo: "bar", cor: COR.roxo, valores: v("amort").map((x) => (x ? -x : null)) }] });
    },
    rentabilidade: () => {
      // FIDC: a rentabilidade de referência é a da cota subordinada júnior (a mais antiga: "júnior" ou "subordinada 1")
      const s = f.serie || {}, idx = meses.map((x, i) => i).filter((i) => s.rent_jun && s.rent_jun[i] != null);
      if (!idx.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem rentabilidade da cota subordinada no informe mensal.</p></div>'; return; }
      const J = janelaSel("fidc-janela", idx.map((i) => meses[i])), sel = idx.slice(J.ini), rot2 = sel.map((i) => mesAno(`${meses[i]}-01`));
      const ser = [[m.cota_jun || "Cota subordinada júnior", COR.ambar, sel.map((i) => s.rent_jun[i])]];
      const cdi = sel.map((i) => cdiM[meses[i]] ?? null);
      const acum = (rs) => { let a = 1; return rs.map((r) => (r == null ? null : (a *= 1 + r) - 1)); };
      const ac = MODO_RENT_FUNDO === "acumulada";
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${ac ? "Rentabilidade acumulada da cota subordinada júnior × CDI" : "Rentabilidade mensal da cota subordinada júnior × CDI"}</h2>
          <div style="display:flex;gap:8px;align-items:center">${J.html}
          <div class="seletor" id="fidc-modo">${[["mensal", "Mensal"], ["acumulada", "Acumulada"]].map(([k, t]) => `<button data-k="${k}" class="${k === MODO_RENT_FUNDO ? "ativo" : ""}">${t}</button>`).join("")}</div></div></div>
        <div id="g-fidc-rent" class="grafico" style="height:max(460px, calc(100vh - 300px))"></div>
        <div class="nota">Rentabilidade do mês da cota subordinada júnior (com mais de uma subordinada, a mais antiga; mezanino não entra), pelo informe mensal da CVM (tabela X.3). CDI: Banco Central.</div></div>`;
      document.getElementById("fidc-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); fidc.rentabilidade(); });
      document.getElementById("fidc-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_RENT_FUNDO = b.dataset.k; limparGraficos(); fidc.rentabilidade(); });
      grafico(document.getElementById("g-fidc-rent"), { rotulos: rot2, eixoEsq: "pct", janela: 1000,
        series: [...ser.map(([n, c, vs]) => ({ nome: n, tipo: ac ? "line" : "bar", cor: c, valores: ac ? acum(vs) : vs })),
          { nome: "CDI", tipo: ac ? "line" : "bar", cor: COR.azul, valores: ac ? acum(cdi) : cdi }] });
    },
    carteiraFidc: () => {
      const s = f.serie || {}, idx = idxFidc(), setores = (f.setores || []).filter((x) => x[1] > 0), tot = setores.reduce((a, x) => a + x[1], 0);
      const rating = Object.entries(f.rating || {}).filter(([k]) => /SCR_RISCO_DEVEDOR_/.test(k)).map(([k, v]) => [k.split("DEVEDOR_")[1], +v]).filter(([, v]) => v > 0);
      const NOME_PRAZO = { 30: "até 30 dias", 60: "31 a 60", 90: "61 a 90", 120: "91 a 120", 150: "121 a 150", 180: "151 a 180", 360: "181 a 360", 720: "361 a 720", 1080: "721 a 1.080", MAIOR_1080: "mais de 1.080" };
      const prazos = (f.prazos || []).filter(([, v]) => v > 0);
      area().innerHTML = `<div class="grade" style="align-items:start">
        ${setores.length ? `<div class="painel largo"><h2>Direitos creditórios por setor (${f.ref ? mesAno(f.ref) : ""})</h2><div id="g-fidc-setor" class="grafico" style="height:380px"></div>
          ${(f.subsetores || []).length ? tabelaPares(f.subsetores.map(([k, v]) => [esc(k), reais(v), pct(v / tot, 1)]), ["Segmento", "Valor", "% dos direitos creditórios"]) : ""}</div>` : ""}
        <div class="painel"><h2>Inadimplência (% dos direitos creditórios)</h2><div id="g-fidc-inad" class="grafico" style="height:300px"></div></div>
        <div class="painel"><h2>Inadimplência por faixa de atraso (% dos direitos creditórios)</h2><div id="g-fidc-atraso" class="grafico" style="height:320px"></div></div>
        <div class="painel"><h2>Subordinação (% do total de cotas)</h2><div id="g-fidc-sub" class="grafico" style="height:300px"></div></div>
        <div class="painel"><h2>Concentração de cedentes (% dos direitos creditórios)</h2><div id="g-fidc-ced" class="grafico" style="height:300px"></div></div>
        ${prazos.length ? `<div class="painel"><h2>Créditos a vencer por prazo (dias)</h2><div id="g-fidc-prazo" class="grafico" style="height:300px"></div></div>` : ""}
        ${rating.length ? `<div class="painel"><h2>Risco dos devedores (escala do Banco Central)</h2>${tabelaPares(rating.map(([k, v]) => [k, reais(v)]), ["Nível", "Valor"])}</div>` : ""}
        ${(f.cedentes || []).length ? `<div class="painel"><h2>Maiores cedentes</h2>${tabelaPares(f.cedentes.map(([c, p]) => [esc(cnpjBR(String(c).replace(/\D/g, "").padStart(14, "0"))), p == null ? "—" : `${num(p, 2)}%`]), ["Cedente (CNPJ)", "% dos direitos creditórios"])}</div>` : ""}
      </div><div class="nota">Informe mensal de FIDC da CVM (tabelas I, II, V e X). Subordinação da sênior: cotas mezanino e subordinadas sobre o total de cotas; da mezanino: só as subordinadas.
        Concentração de sacados (devedores) não é informada nos dados estruturados da CVM nem do Fundos.NET; aparece nos regulamentos e relatórios do gestor.</div>`;
      if (setores.length) {
        const g2 = echarts.init(document.getElementById("g-fidc-setor"), null, { renderer: "canvas" });
        graficos.push(g2);
        g2.setOption({ color: [...PALETA_DATAS, "#2E4A10", "#A8D46F", "#707070"], textStyle: { fontFamily: "Montserrat" },
          tooltip: { trigger: "item", formatter: (q) => `${esc(q.name)}<br><b>${reais(q.value)}</b> · ${num(q.percent, 2)}%` },
          series: [{ type: "pie", radius: ["35%", "70%"], data: setores.map(([t, v]) => ({ name: t, value: v })), label: { formatter: (q) => `${q.name}\n${num(q.percent, 1)}%`, color: COR.texto, fontSize: 11 } }] });
      }
      const rot2 = idx.map((i) => mesAno(`${meses[i]}-01`));
      grafico(document.getElementById("g-fidc-inad"), { rotulos: rot2, eixoEsq: "pct", janela: 1000, series: [{ nome: "Inadimplência", tipo: "line", cor: COR.vermelho, valores: idx.map((i) => s.inad ? s.inad[i] : null) }] });
      const vv = (k) => idx.map((i) => (s[k] ? s[k][i] : null)), tem = (k) => vv(k).some((x) => x != null);
      grafico(document.getElementById("g-fidc-sub"), { rotulos: rot2, eixoEsq: "pct", janela: 1000, series: [{ nome: "Cota sênior", tipo: "line", cor: COR.ambar, valores: vv("sub") },
        ...(tem("sub_mez") ? [{ nome: "Cota mezanino", tipo: "line", cor: COR.azul, valores: vv("sub_mez") }] : [])] });
      grafico(document.getElementById("g-fidc-atraso"), { rotulos: rot2, eixoEsq: "pct", janela: 1000,
        series: [["atr_a30", "Até 30 dias", "#A8D46F"], ["atr_a90", "31 a 90", COR.ambar], ["atr_a180", "91 a 180", COR.verde], ["atr_a360", "181 a 360", COR.roxo], ["atr_amais", "Acima de 360", COR.azul]]
          .map(([k, n, c]) => ({ nome: n, tipo: "bar", pilha: "atraso", cor: c, valores: vv(k) })) });
      grafico(document.getElementById("g-fidc-ced"), { rotulos: rot2, eixoEsq: "pct", janela: 1000, series: [{ nome: "Maior cedente", tipo: "line", cor: COR.ambar, valores: vv("ced1") },
        { nome: "5 maiores", tipo: "line", cor: COR.azul, valores: vv("ced5") }, { nome: "9 maiores", tipo: "line", cor: COR.roxo, valores: vv("ced9") }] });
      if (prazos.length) grafico(document.getElementById("g-fidc-prazo"), { rotulos: prazos.map(([k]) => NOME_PRAZO[k] || k), eixoEsq: "reais",
        series: [{ nome: "A vencer", tipo: "bar", cor: COR.ambar, valores: prazos.map(([, v]) => v) }] });
    },
  };
  // ---------- FIP: padrão aprovado (Informações, Patrimônio, Rentabilidade, Carteira, Documentos), informe quadrimestral, sem cartões ----------
  const RFP = tipo === "fip" ? await dados("dados/indices_rf.json").catch(() => null) : null;
  const idxRF = (k) => { const o = {}; if (RFP && RFP.retornos[k]) RFP.meses.forEach((mm, i) => { o[mm] = RFP.retornos[k][i]; }); return o; };
  const CDIp = idxRF("CDI"), IPCAp = idxRF("IPCA");
  // retorno composto de um índice mensal entre duas datas de informe (meses depois de d0 até o mês de d1)
  const entre = (ix, d0, d1) => {
    let a = 1, n = 0;
    for (let y = +d0.slice(0, 4), mo = +d0.slice(5, 7) + 1; y * 12 + mo <= +d1.slice(0, 4) * 12 + +d1.slice(5, 7); mo++) {
      if (mo > 12) { mo = 1; y++; }
      const v = ix[`${y}-${String(mo).padStart(2, "0")}`];
      if (v == null) return null;
      a *= 1 + v; n++;
    }
    return n ? a - 1 : null;
  };
  const Q = () => f.serie_q || { datas: [] };
  const janelaQ = (id, ds) => {
    const opc = [["4", "Último ano"], ["8", "2 anos"], ["12", "4 anos"], ["tudo", `Desde o início (${mesAno(ds[0])})`]];
    if (!opc.some(([k]) => k === JANELA_FIP)) JANELA_FIP = "tudo";
    const ini = JANELA_FIP === "tudo" ? 0 : Math.max(0, ds.length - (+JANELA_FIP + (id === "fip-rent-j" ? 1 : 0)));
    return { ini, html: `<select class="filtro" id="${id}" style="width:auto;min-width:0">${opc.map(([k, t]) => `<option value="${k}" ${k === JANELA_FIP ? "selected" : ""}>${t}</option>`).join("")}</select>` };
  };
  const fipPag = {
    informacoes: () => {
      const G = f.geral || {}, tx = f.anbima && (f.anbima["Taxa global"] || Object.values(f.anbima)[0]);
      const cot = Object.entries(f.cotistas_tipo || {}).filter(([k]) => k !== "OUTRO").sort((a, b) => (b[1][1] ?? 0) - (a[1][1] ?? 0))[0];
      const sec = (t) => [null, t];
      const linhas = [
        sec("Identificação"), ["Nome", cl.Denominacao_Social], ["CNPJ", cnpjBR(cnpj)], ["Ticker (B3)", (TK && (TK.tickers || TK)[cnpj]) || "não listado"],
        ["Categoria", f.categoria], ["Entidade de investimento", G.ENTID_INVEST === "S" ? "Sim" : G.ENTID_INVEST === "N" ? "Não" : null],
        ["Público-alvo", G.PUBLICO_ALVO || cl.Publico_Alvo], ["Condomínio", cl.Forma_Condominio], ["Início", dataBR(fu.Data_Constituicao || cl.Data_Constituicao)], ["Situação", cl.Situacao],
        sec("Prestadores de serviço"), ["Gestor", fu.Gestor], ["Administrador", fu.Administrador], ["Custodiante", cl.Custodiante], ["Auditor", cl.Auditor],
        sec("Condições"), ["Taxa de administração", tx ? `${tx.valor} (cadastro ANBIMA${tx.desde ? `, desde ${dataBR(tx.desde)}` : ""})` : { html: `não informada · <a href="${URL_SGF}" target="_blank" rel="noopener">regulamento (SGF)</a>` }],
        sec("Números"), ["Patrimônio", `${reais(m.pl)}${f.ref ? ` (informe de ${dataBR(f.ref)})` : ""}`], ["Valor patrimonial da cota", m.vp != null ? `R$ ${num(m.vp, 2)}` : null],
        ["Cotistas", num(m.cotistas, 0)], ["Principal tipo de cotista", cot && cot[1][1] != null ? `${cot[0].replace(/_/g, " ").toLowerCase()} (${num(cot[1][1], 1)}% das cotas)` : null],
        ...linhasMercado(CT, null, m.pl && m.vp ? m.pl / m.vp : null, null),
        sec("Capital"), ["Capital comprometido", reais(m.comprom)], ["Capital subscrito", reais(m.subscr)], ["Capital integralizado", m.integr != null ? `${reais(m.integr)}${m.integr_pct != null ? ` (${pct(m.integr_pct, 1)} do comprometido)` : ""}` : null],
        ["Capital a chamar", m.comprom != null && m.integr != null ? reais(Math.max(0, m.comprom - m.integr)) : null],
      ];
      area().innerHTML = tabInfo(linhas, "Fontes: cadastro e informe quadrimestral de FIP da CVM; taxa do cadastro ANBIMA.");
      contatoNaPagina(area(), fu.CPF_CNPJ_Gestor);
    },
    patrimonio: () => {
      const q = Q();
      if (!q.datas.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem informe quadrimestral.</p></div>'; return; }
      const J = janelaQ("pat-q", q.datas), sl = (k) => (q[k] || []).slice(J.ini), rot2 = q.datas.slice(J.ini).map((d) => mesAno(d));
      const chamadas = (q.integr || []).map((v, i) => (i && v != null && q.integr[i - 1] != null && v - q.integr[i - 1] > 0 ? v - q.integr[i - 1] : null)).slice(J.ini);
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Patrimônio líquido</h2>${J.html}</div>
          <div id="g-fip-pl" class="grafico" style="height:340px"></div></div>
        <div class="painel" style="margin-top:14px"><h2>Capital comprometido × integralizado</h2><div id="g-fip-cap" class="grafico" style="height:340px"></div></div>
        <div class="painel" style="margin-top:14px"><h2>Chamadas de capital</h2><div id="g-fip-cham" class="grafico" style="height:300px"></div>
          <div class="nota">Informe quadrimestral de FIP da CVM. Chamada de capital: aumento do capital integralizado de um informe para o seguinte (não inclui o que foi devolvido por amortização).</div></div>`;
      document.getElementById("pat-q").addEventListener("change", (ev) => { JANELA_FIP = ev.target.value; limparGraficos(); fipPag.patrimonio(); });
      grafico(document.getElementById("g-fip-pl"), { rotulos: rot2, eixoEsq: "reais", janela: 1000, series: [{ nome: "Patrimônio líquido", tipo: "bar", cor: COR.ambar, valores: sl("pl") }] });
      grafico(document.getElementById("g-fip-cap"), { rotulos: rot2, eixoEsq: "reais", janela: 1000,
        series: [{ nome: "Capital comprometido", tipo: "bar", cor: COR.azul, valores: sl("comprom") }, { nome: "Capital integralizado", tipo: "bar", cor: COR.ambar, valores: sl("integr") }] });
      grafico(document.getElementById("g-fip-cham"), { rotulos: rot2, eixoEsq: "reais", janela: 1000, series: [{ nome: "Chamadas de capital", tipo: "bar", cor: COR.verde, valores: chamadas }] });
    },
    rentabilidade: () => {
      // remarcação do patrimônio: variação do PL entre informes, descontado o capital novo integralizado no período
      const q = Q(), d = q.datas, pl = q.pl || [], it = q.integr || [];
      const r = d.map((x, i) => {
        if (!i || pl[i] == null || !pl[i - 1]) return null;
        const aporte = it[i] != null && it[i - 1] != null ? Math.max(0, it[i] - it[i - 1]) : 0;
        // remarcação real não passa de −100% (o fundo não perde mais que o patrimônio): aporte maior que o PL é dado fora de sincronia no informe
        if (pl[i] - aporte <= 0) return null;
        return (pl[i] - aporte) / pl[i - 1] - 1;
      });
      const mult = d.map((x, i) => (pl[i] != null && it[i] ? pl[i] / it[i] : null));
      if (!r.some((v) => v != null)) { area().innerHTML = '<div class="painel"><p class="sub">Sem patrimônio suficiente para a rentabilidade.</p></div>'; return; }
      const J = janelaQ("fip-rent-j", d), ini = Math.max(1, J.ini);
      const ds = d.slice(ini), rf = r.slice(ini), ci = ds.map((x, i) => entre(CDIp, d[ini + i - 1], x)), ip = ds.map((x, i) => entre(IPCAp, d[ini + i - 1], x));
      const acum = (rs) => { let a = 1; return rs.map((v) => (v == null ? null : (a *= 1 + v) - 1)); };
      const ac = MODO_RENT_FUNDO === "acumulada";
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${ac ? "Remarcação acumulada do patrimônio × CDI e IPCA" : "Remarcação do patrimônio por informe × CDI e IPCA"}</h2>
          <div style="display:flex;gap:8px;align-items:center">${J.html}
          <div class="seletor" id="fip-modo">${[["mensal", "Por informe"], ["acumulada", "Acumulada"]].map(([k, t]) => `<button data-k="${k}" class="${k === MODO_RENT_FUNDO ? "ativo" : ""}">${t}</button>`).join("")}</div></div></div>
        <div id="g-fip-rent" class="grafico" style="height:max(400px, calc(100vh - 420px))"></div>
        <div class="nota">Remarcação do patrimônio entre um informe quadrimestral e o seguinte (CVM): (PL atual − capital integralizado no período) ÷ PL anterior − 1.
          O informe não traz amortizações e dividendos pagos aos cotistas: num período com distribuição, a remarcação aparece menor do que foi.
          Quadrimestre em que o capital integralizado no período supera o patrimônio (dado fora de sincronia no informe) fica em branco. CDI e IPCA (Banco Central) compostos no mesmo período.</div></div>
        <div class="painel" style="margin-top:14px"><h2>Patrimônio ÷ capital integralizado</h2><div id="g-fip-mult" class="grafico" style="height:300px"></div>
          <div class="nota">Quanto vale hoje cada real integralizado pelos cotistas (sem contar o que já foi distribuído). Acima de 1,0×: o patrimônio vale mais que o capital aportado.</div></div>`;
      document.getElementById("fip-rent-j").addEventListener("change", (ev) => { JANELA_FIP = ev.target.value; limparGraficos(); fipPag.rentabilidade(); });
      document.getElementById("fip-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_RENT_FUNDO = b.dataset.k; limparGraficos(); fipPag.rentabilidade(); });
      grafico(document.getElementById("g-fip-rent"), { rotulos: ds.map((x) => mesAno(x)), eixoEsq: "pct", janela: 1000,
        series: [{ nome: "Remarcação do patrimônio", tipo: ac ? "line" : "bar", cor: COR.ambar, valores: ac ? acum(rf) : rf },
          { nome: "CDI", tipo: ac ? "line" : "bar", cor: COR.azul, valores: ac ? acum(ci) : ci }, { nome: "IPCA", tipo: ac ? "line" : "bar", cor: COR.roxo, valores: ac ? acum(ip) : ip }] });
      grafico(document.getElementById("g-fip-mult"), { rotulos: ds.map((x) => mesAno(x)), eixoEsq: "numero", janela: 1000,
        series: [{ nome: "PL ÷ capital integralizado", tipo: "bar", cor: COR.ambar, valores: mult.slice(ini).map((v) => (v == null ? null : +v.toFixed(2))) }] });
    },
    carteiraFip: () => {
      const cot = Object.entries(f.cotistas_tipo || {}).filter(([k, v]) => v[1] != null && v[1] > 0 && !/TOTAL/.test(k));
      area().innerHTML = `<div class="grade" style="align-items:start">
        <div class="painel largo"><h2>Carteira de empresas investidas</h2><p class="sub" style="margin:0">A CVM não publica a carteira dos FIPs em dados estruturados.
          As empresas investidas e seus valores aparecem nas demonstrações financeiras e nos relatórios do gestor (aba ${FN ? "Relatórios" : "Documentos"}).</p></div>
        ${(f.classes || []).length ? `<div class="painel largo"><h2>Classes de cotas (informe de ${f.ref ? dataBR(f.ref) : ""})</h2><div class="rolagem">${tabelaPares(f.classes.map(([c, n, q, v, p, e]) =>
          [esc(c), num(n, 0), num(q, 0), num(v, 2), valorFundo("", p), valorFundo("", e)]), ["Classe", "Cotistas", "Cotas integralizadas", "Valor da cota", "Direitos políticos especiais", "Direitos econômicos distintos"])}</div></div>` : ""}
        ${cot.length ? `<div class="painel largo"><h2>Cotistas por tipo (% das cotas subscritas)</h2><div id="g-fip-cot" class="grafico" style="height:360px"></div></div>` : ""}
      </div><div class="nota">Informe quadrimestral de FIP da CVM.</div>`;
      if (!cot.length) return;
      const g2 = echarts.init(document.getElementById("g-fip-cot"), null, { renderer: "canvas" });
      graficos.push(g2);
      g2.setOption({ color: [...PALETA_DATAS, "#2E4A10", "#A8D46F", "#707070"], textStyle: { fontFamily: "Montserrat" },
        tooltip: { trigger: "item", formatter: (p) => `${esc(p.name)}<br><b>${num(p.value, 2)}%</b> das cotas` },
        series: [{ type: "pie", radius: ["35%", "70%"], data: cot.map(([k, v]) => ({ name: `${k.replace(/_/g, " ").toLowerCase()} (${num(v[0], 0)})`, value: v[1] })),
          label: { formatter: (p) => `${p.name}\n${num(p.value, 1)}%`, color: COR.texto, fontSize: 11 } }] });
    },
  };
  // ---------- Fiagro: padrão aprovado; informe mensal da CVM desde mai/2025 ----------
  const fiagroFii = /FII/.test(f.categoria || "");
  const benchAgro = fiagroFii ? [["CDI", cdiM, COR.azul], ["IFIX", ifix, COR.roxo]] : [["CDI", cdiM, COR.azul]];
  const fiagroPag = {
    informacoes: () => {
      const G = f.geral || {}, tx = f.anbima && (f.anbima["Taxa global"] || Object.values(f.anbima)[0]);
      const n = (k) => (G[k] == null || G[k] === "" ? null : +G[k]);
      const S = serieFii(), u12 = S.meses.slice(-12), r12 = S.r.length >= 12 ? S.r.slice(-12).reduce((a, v) => a * (1 + v), 1) - 1 : null;
      const c12 = u12.length === 12 && u12.every((x) => cdiM[x] != null) ? u12.reduce((a, x) => a * (1 + cdiM[x]), 1) - 1 : null;
      const comp = (f.composicao || []).filter((x) => x[1] > 0), tot = comp.reduce((a, x) => a + x[1], 0);
      const venc = n("Vencidos"), comPrazo = n("Total_Ativos_Prazo_Vencimento");
      const desp = [["administração", n("Percentual_Despesas_Taxa_Administracao")], ["gestão", n("Percentual_Despesas_Taxa_Gestao")]].filter(([, v]) => v);
      const sec = (t) => [null, t];
      const linhas = [
        sec("Identificação"), ["Nome", cl.Denominacao_Social], ["CNPJ", cnpjBR(cnpj)], ["Ticker (B3)", (TK && (TK.tickers || TK)[cnpj]) || "não listado"],
        ["Tipo de Fiagro", f.categoria], ["Classificação autorregulada", G.Classificacao_Autorregulada], ["Público-alvo", G.Publico_Alvo || cl.Publico_Alvo],
        ["Prazo de duração", G.Prazo_Duracao], ["Mercado de negociação", G.Mercado_Negociacao], ["Início", dataBR(G.Data_Registro || fu.Data_Constituicao)], ["Situação", cl.Situacao],
        sec("Prestadores de serviço"), ["Gestor", fu.Gestor || G.Nome_Gestor], ["Administrador", fu.Administrador || G.Nome_Administrador], ["Custodiante", cl.Custodiante], ["Auditor", cl.Auditor],
        sec("Condições"),
        ["Taxa de administração", tx ? `${tx.valor} (cadastro ANBIMA${tx.desde ? `, desde ${dataBR(tx.desde)}` : ""})`
          : desp.length ? `${desp.map(([k, v]) => `${k} ${num(v, 3)}%`).join(" · ")} do patrimônio no mês (despesas do informe mensal)` : { html: `não informada · <a href="${URL_SGF}" target="_blank" rel="noopener">regulamento (SGF)</a>` }],
        ["Cotas emitidas", n("Cotas_Emitidas") != null ? num(n("Cotas_Emitidas"), 0) : null],
        sec("Números"), ["Patrimônio", `${reais(m.pl)}${f.ref ? ` (informe de ${mesAno(f.ref)})` : ""}`], ["Valor patrimonial da cota", m.vp != null ? `R$ ${num(m.vp, 2)}` : null],
        ["Cotistas", num(m.cotistas, 0)], ["Dividend yield em 12 meses", S.r.length >= 12 ? pct(m.dy12, 2) : `${pct(m.dy12, 2)} (desde ${mesAno(S.meses[0] + "-01")})`],
        ["Rentabilidade efetiva em 12 meses", r12 != null ? `${pct(r12, 2)}${c12 ? ` · CDI ${pct(c12, 2)} · ${num((r12 / c12) * 100, 0)}% do CDI` : ""}` : "menos de 12 meses de informe"],
        ...linhasMercado(CT, m.vp, m.pl && m.vp ? m.pl / m.vp : null, m.dy12 && m.vp ? m.dy12 * m.vp : null),
        sec("Carteira e risco"), ["Principal ativo", comp.length ? `${comp[0][0]} (${pct(comp[0][1] / tot, 1)} dos ativos)` : null],
        ["Títulos vencidos", venc != null && comPrazo ? `${pct(venc / comPrazo, 2)} dos ativos com prazo de vencimento` : null],
      ];
      area().innerHTML = tabInfo(linhas, "Fontes: cadastro e informe mensal de Fiagro da CVM (publicado desde mai/2025); taxa do cadastro ANBIMA; CDI do Banco Central.");
      contatoNaPagina(area(), fu.CPF_CNPJ_Gestor);
    },
    patrimonio: () => fii.patrimonio(),
    rentabilidade: () => {
      const S = serieFii();
      if (!S.meses.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem informe mensal suficiente para a rentabilidade.</p></div>'; return; }
      const J = janelaSel("agro-janela", S.meses), ms = S.meses.slice(J.ini), rf = S.r.slice(J.ini), dy = S.dy.slice(J.ini);
      const acum = (rs) => { let a = 1; return rs.map((r) => (r == null ? null : (a *= 1 + r) - 1)); };
      const ac = MODO_RENT_FUNDO === "acumulada", nomes = benchAgro.map(([n]) => n).join(" e ");
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${ac ? `Rentabilidade acumulada: fundo × ${nomes}` : `Rentabilidade mensal: fundo × ${nomes}`}</h2>
          <div style="display:flex;gap:8px;align-items:center">${J.html}
          <div class="seletor" id="agro-modo">${[["mensal", "Mensal"], ["acumulada", "Acumulada"]].map(([k, t]) => `<button data-k="${k}" class="${k === MODO_RENT_FUNDO ? "ativo" : ""}">${t}</button>`).join("")}</div></div></div>
        <div id="g-agro-rent" class="grafico" style="height:max(440px, calc(100vh - 300px))"></div>
        <div class="nota">Rentabilidade efetiva do mês informada pelo administrador (informe mensal de Fiagro da CVM, publicado desde mai/2025). CDI: Banco Central${fiagroFii ? "; IFIX: B3" : ""}.
          ${ac ? "" : "Linha cinza (eixo da direita): dividend yield do mês."}</div></div>`;
      document.getElementById("agro-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); fiagroPag.rentabilidade(); });
      document.getElementById("agro-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_RENT_FUNDO = b.dataset.k; limparGraficos(); fiagroPag.rentabilidade(); });
      const rot2 = ms.map((x) => mesAno(`${x}-01`)), bs = benchAgro.map(([n, ix, c]) => [n, c, ms.map((x) => ix[x] ?? null)]);
      if (ac) grafico(document.getElementById("g-agro-rent"), { rotulos: rot2, eixoEsq: "pct", janela: 1000,
        series: [{ nome: "Fundo", tipo: "line", cor: COR.ambar, valores: acum(rf) }, ...bs.map(([n, c, v]) => ({ nome: n, tipo: "line", cor: c, valores: acum(v) }))] });
      else {
        const dyp = dy.map((v) => (v == null ? null : +(v * 100).toFixed(3)));
        grafico(document.getElementById("g-agro-rent"), { rotulos: rot2, eixoEsq: "pct", eixoDir: "pp", janela: 1000,
          series: [{ nome: "Fundo", tipo: "bar", cor: COR.ambar, valores: rf }, ...bs.map(([n, c, v]) => ({ nome: n, tipo: "bar", cor: c, valores: v })),
            { nome: "Dividend yield do mês", tipo: "line", cor: "#9D9D9D", eixo: "dir", valores: dyp }] });
      }
    },
    carteiraAgro: () => {
      const G = f.geral || {}, comp = (f.composicao || []).filter((x) => x[1] > 0), tot = comp.reduce((a, x) => a + x[1], 0);
      const s = f.serie || {}, idx = meses.map((x, i) => i).filter((i) => s.pl && s.pl[i] != null);
      const AV = [["A_Vencer_Ate30Dias", "até 30"], ["A_Vencer_31a60Dias", "31 a 60"], ["A_Vencer_61a90Dias", "61 a 90"], ["A_Vencer_91a120Dias", "91 a 120"],
        ["A_Vencer_121a180Dias", "121 a 180"], ["A_Vencer_181a360Dias", "181 a 360"], ["A_Vencer_361a720Dias", "361 a 720"], ["A_Vencer_721a1080Dias", "721 a 1.080"],
        ["A_Vencer_Acima1080_Dias", "acima de 1.080"]].map(([k, n]) => [n, +(G[k] || 0)]).filter(([, v]) => v > 0);
      const temAtr = ["atr_a30", "atr_a90", "atr_a180", "atr_a360", "atr_amais"].some((k) => s[k] && s[k].some((v) => v));
      area().innerHTML = `<div class="grade" style="align-items:start">
        ${comp.length ? `<div class="painel largo"><h2>Composição dos ativos (${f.ref ? mesAno(f.ref) : ""})</h2><div id="g-agro-pizza" class="grafico" style="height:400px"></div>
          <div class="nota">Informe mensal de Fiagro da CVM · total ${reais(tot)}.</div></div>` : ""}
        <div class="painel"><h2>Títulos vencidos por faixa de atraso (% dos ativos com prazo)</h2>${temAtr ? '<div id="g-agro-atraso" class="grafico" style="height:300px"></div>' : '<p class="sub">Nenhum título vencido informado.</p>'}</div>
        ${AV.length ? `<div class="painel"><h2>Títulos a vencer por prazo (dias)</h2><div id="g-agro-prazo" class="grafico" style="height:300px"></div></div>` : ""}
      </div>`;
      if (comp.length) {
        const g2 = echarts.init(document.getElementById("g-agro-pizza"), null, { renderer: "canvas" });
        graficos.push(g2);
        g2.setOption({ color: [...PALETA_DATAS, "#2E4A10", "#A8D46F", "#707070", "#D9EEC0"], textStyle: { fontFamily: "Montserrat" },
          tooltip: { trigger: "item", formatter: (q) => `${esc(q.name)}<br><b>${reais(q.value)}</b> · ${num(q.percent, 2)}%` },
          series: [{ type: "pie", radius: ["35%", "70%"], data: comp.map(([t, v]) => ({ name: t, value: v })), label: { formatter: (q) => `${q.name}\n${num(q.percent, 1)}%`, color: COR.texto, fontSize: 11 } }] });
      }
      if (temAtr) grafico(document.getElementById("g-agro-atraso"), { rotulos: idx.map((i) => mesAno(`${meses[i]}-01`)), eixoEsq: "pct", janela: 1000,
        series: [["atr_a30", "Até 30 dias", "#A8D46F"], ["atr_a90", "31 a 90", COR.ambar], ["atr_a180", "91 a 180", COR.verde], ["atr_a360", "181 a 360", COR.roxo], ["atr_amais", "Acima de 360", COR.azul]]
          .map(([k, n2, c]) => ({ nome: n2, tipo: "bar", pilha: "atraso", cor: c, valores: idx.map((i) => (s[k] ? s[k][i] : null)) })) });
      if (AV.length) grafico(document.getElementById("g-agro-prazo"), { rotulos: AV.map(([n2]) => n2), eixoEsq: "reais", series: [{ nome: "A vencer", tipo: "bar", cor: COR.ambar, valores: AV.map(([, v]) => v) }] });
    },
  };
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
    ...(tipo === "fii" ? { ...fii, rentabilidade: () => {
      const SUBS = [["rentabilidade", "Rentabilidade"], ["rendimentos", "Rendimentos"]];
      document.getElementById("aba-est").innerHTML = `<div class="seletor" id="sub-rent-fii" style="margin-bottom:12px">${SUBS.map(([k, t]) =>
        `<button data-k="${k}" class="${k === SUB_RENT_FII ? "ativo" : ""}">${t}</button>`).join("")}</div><div id="rent-fii"></div>`;
      document.getElementById("sub-rent-fii").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return;
        SUB_RENT_FII = b.dataset.k; limparGraficos(); desenhar.rentabilidade(); decorarPaineis(); });
      fii[SUB_RENT_FII]();
    } } : tipo === "fidc" ? fidc : tipo === "fip" ? fipPag : tipo === "fiagro" ? fiagroPag : {}),
    resumo: () => resumo[tipo](),
    fnet: () => desenharFnet(area(), FN, tipo, f, { soDocs: ["fii", "fidc", "fip", "fiagro"].includes(tipo) }),
    carteira,
    cadastro: () => {
      area().innerHTML = `<div class="grade"><div class="painel"><h2>Classe</h2>${tabelaCampos(cl)}</div><div class="painel"><h2>Fundo</h2>${tabelaCampos(fu)}</div>
        ${f.geral && tipo !== "fiagro" ? `<div class="painel"><h2>Informe ${tipo === "fip" ? "quadrimestral" : "mensal"}: dados gerais</h2>${tabelaCampos(f.geral)}</div>` : ""}</div>`;
    },
    informes: () => desenharInformesHist(area(), H),
    acompanhamento: () => desenharAcompanhamento(area(), ACP),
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

// ---------- mercado (B3): cotação, valor de mercado e P/VP dos fundos listados (pipeline/cotacoes_fundos.py) ----------
let COTACOES_FUNDOS = null;
async function cotacoesFundos() {
  if (!COTACOES_FUNDOS) COTACOES_FUNDOS = await dadosGz("dados/estruturados/cotacoes.json.gz").catch(() => ({ fundos: {}, meses: [] }));
  return COTACOES_FUNDOS;
}
// linhas da tabela Informações; vpCota: valor patrimonial da cota; cotas: cotas emitidas; rend12: rendimentos por cota em 12 meses
function linhasMercado(ct, vpCota, cotas, rend12) {
  if (!ct || !ct.ult || ct.ult.preco == null) return [];
  const p = ct.ult.preco, pvp = vpCota ? p / vpCota : null;
  const parado = ct.neg21 < 5;
  return [[null, "Mercado (B3)"],
    ["Cotação", `R$ ${num(p, 2)} (fechamento de ${dataBR(ct.ult.data)})`],
    ...(cotas ? [["Valor de mercado", reais(p * cotas)]] : []),
    ...(pvp != null ? [["P/VP", { html: `<b>${num(pvp, 2)}</b> · ${pvp >= 1 ? "ágio" : "deságio"} de ${pct(Math.abs(pvp - 1), 1)} sobre o valor patrimonial` }]] : []),
    ...(rend12 ? [["Dividend yield sobre a cotação (12 meses)", pct(rend12 / p, 2)]] : []),
    ["Liquidez", `${reais(ct.vol21)} por dia em média · negociado em ${ct.neg21} dos últimos 21 pregões${parado ? " (pouca negociação: cotação pode estar defasada)" : ""}`]];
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
// padrão das páginas de fundo (aprovado em 18/11/2026): Informações, Rentabilidade, Carteira, Documentos; sem cartões
const ABAS_FUNDO = [["informacoes", "Informações"], ["patrimonio", "Patrimônio"], ["rentabilidade", "Rentabilidade"], ["carteiraNova", "Carteira"], ["documentos", "Documentos"]];
let JANELA_FIP = "tudo", MODO_PAT = "pl";
let SUB_CART_INF = "carrego";   // página do FI-Infra: subseção da aba Carteira
let SUB_RET_INF = "rentabilidade";   // página do FI-Infra: subseção da aba Retornos (rentabilidade, rendimentos, retorno efetivo)
let RET_EFETIVO = null;   // última simulação do retorno efetivo (datas, preços e quantidade), mantida ao trocar de aba
let ABA_FUNDO = "informacoes", JANELA_FUNDO = "36", MODO_RENT_FUNDO = "mensal", MODO_FLUXO = "liquida";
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

// Retorno efetivo do FI-Infra: gráfico em cascata — preço pago (preto), rendimentos recebidos (verde), variação do preço
// (cinza se positiva, vermelha se negativa) e o valor total hoje (verde-escuro); em R$ do investimento quando há quantidade, senão por cota.
let G_CASCATA = null;
function cascataEfetivo(el, { pc, soma, delta, q }) {
  if (G_CASCATA) { const i = graficos.indexOf(G_CASCATA); if (i >= 0) graficos.splice(i, 1); G_CASCATA.dispose(); }
  const k = q || 1, PC = pc * k, SO = soma * k, DE = delta * k, TOT = PC + SO + DE;
  const nomes = ["Preço pago", "Rendimentos recebidos", "Variação do preço", "Valor total hoje"];
  const base = [0, PC, DE >= 0 ? PC + SO : PC + SO + DE, 0];
  const alt = [PC, SO, Math.abs(DE), TOT];
  const cores = ["#1A1A1A", "#8CC63F", DE >= 0 ? "#9E9E9E" : "#C0392B", "#2E5A0E"];
  const sinal = [PC, SO, DE, TOT];
  // % sobre o preço pago; na última barra, o retorno efetivo do período
  const pr = (i) => (i === 3 ? `retorno de ${pct(TOT / PC - 1, 2)}` : `${pct(sinal[i] / PC, 2)} do preço pago`);
  const fmt = (v, s) => `${s && v > 0 ? "+" : ""}${q ? reais(v) : "R$ " + num(v, 2)}`;
  const g = echarts.init(el, null, { renderer: "canvas" });
  graficos.push(g); G_CASCATA = g;
  g.setOption({
    animation: false,   // redesenha a cada número digitado: sem animação, não pisca
    textStyle: { fontFamily: "Montserrat" }, grid: { left: 70, right: 20, top: 90, bottom: 50 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: (ps) => { const i = ps[0].dataIndex;
      return `${nomes[i]}<br><b>${fmt(sinal[i], i === 1 || i === 2)}</b>${i ? ` · ${pr(i)}` : ""}`; } },
    xAxis: { type: "category", data: nomes, axisTick: { show: false }, axisLabel: { fontSize: 14, color: "#1A1A1A", fontWeight: 600, interval: 0, width: 150, overflow: "break" } },
    yAxis: { type: "value", axisLabel: { formatter: (v) => (q ? reais(v) : "R$ " + num(v, 0)) }, splitLine: { lineStyle: { type: "dotted" } } },
    series: [
      { type: "bar", stack: "c", silent: true, itemStyle: { color: "transparent" }, data: base },
      { type: "bar", stack: "c", barWidth: "55%",
        // rótulo: o % num círculo (verde se positivo, vermelho se negativo) e, embaixo dele, o valor financeiro, logo acima da barra
        data: alt.map((v, i) => {
          const r = i === 3 ? TOT / PC - 1 : i ? sinal[i] / PC : null;
          const bolha = r == null ? "" : `{b|${r > 0 ? "+" : ""}${pct(r, 2)}}
`;
          return { value: v, itemStyle: { color: cores[i] },
            label: { show: true, position: "top", align: "center", verticalAlign: "bottom", formatter: `${bolha}{v|${fmt(sinal[i], i === 1 || i === 2)}}`,
              rich: { v: { fontSize: 16, fontWeight: 700, color: "#1A1A1A", lineHeight: 22, align: "center" },
                b: { fontSize: 13, fontWeight: 700, color: "#FFFFFF", backgroundColor: r != null && r < 0 ? "#C0392B" : "#4E8A1A",
                  borderRadius: 14, padding: [6, 11], lineHeight: 34, align: "center", verticalAlign: "middle" } } } };
        }),
        // linhas tracejadas ligando o topo de cada barra à seguinte, como numa cascata
        markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { type: "dashed", color: "#888", width: 1 },
          data: [[PC, 0], [PC + SO, 1], [TOT, 2]].map(([y, i]) => [{ coord: [nomes[i], y] }, { coord: [nomes[i + 1], y] }]) } },
    ],
  });
}

// Baixa o gráfico em cascata e a tabela do retorno efetivo numa só imagem PNG (desenhada no canvas, sem biblioteca externa)
let EF_IMG = null;
function baixarImagemEfetivo() {
  if (!G_CASCATA || !EF_IMG) return;
  const img = new Image();
  img.onload = () => {
    const esc2 = 3, W = img.width / esc2, topo = 52, alt = img.height / esc2, lh = 40, tabH = lh * (EF_IMG.linhas.length + 1), H = topo + alt + 16 + tabH + 40;
    const cv = document.createElement("canvas"); cv.width = W * esc2; cv.height = H * esc2;
    const c = cv.getContext("2d"); c.scale(esc2, esc2);
    c.fillStyle = "#FFFFFF"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#1A1A1A"; c.font = "700 24px Montserrat, Arial"; c.fillText(EF_IMG.titulo, 16, 34);
    c.drawImage(img, 0, topo, W, alt);
    const y0 = topo + alt + 12, x0 = 16, larg = W - 32, cols = [0.5, 0.25, 0.25];
    const xs = [x0, x0 + larg * cols[0], x0 + larg * (cols[0] + cols[1]), x0 + larg];
    c.fillStyle = "#1A1A1A"; c.fillRect(x0, y0, larg, lh);
    c.fillStyle = "#FFFFFF"; c.font = "700 16px Montserrat, Arial";
    ["Componente", "Por cota", "Retorno"].forEach((t, i) => { c.textAlign = i ? "center" : "left"; c.fillText(t, i ? (xs[i] + xs[i + 1]) / 2 : xs[0] + 14, y0 + 26); });
    EF_IMG.linhas.forEach(([t, v, r, sg, neg], k) => {
      const y = y0 + lh * (k + 1);
      if (neg) { c.fillStyle = "#EFEFEF"; c.fillRect(x0, y, larg, lh); }   // linha do retorno efetivo em cinza claro
      c.strokeStyle = "#E3E3E3"; c.beginPath(); c.moveTo(x0, y + lh); c.lineTo(x0 + larg, y + lh); c.stroke();
      c.font = `${neg ? 700 : 400} 16px Montserrat, Arial`; c.fillStyle = "#1A1A1A";
      c.textAlign = "left"; c.fillText(t, xs[0] + 14, y + 26);
      c.textAlign = "center"; c.fillText(v, (xs[1] + xs[2]) / 2, y + 26);
      c.fillStyle = sg < 0 ? "#C0392B" : sg > 0 ? "#4E8A1A" : "#1A1A1A"; c.font = "700 16px Montserrat, Arial"; c.fillText(r, (xs[2] + xs[3]) / 2, y + 26);
    });
    c.textAlign = "left"; c.fillStyle = "#888"; c.font = "13px Montserrat, Arial"; c.fillText(EF_IMG.rodape, 16, H - 14);
    const a = document.createElement("a");
    a.download = `${EF_IMG.titulo.replace(/\W+/g, "_")}.png`; a.href = cv.toDataURL("image/png"); a.click();
  };
  img.src = G_CASCATA.getDataURL({ type: "png", pixelRatio: 3, backgroundColor: "#FFFFFF" });
}

// FI-Infra listado na B3 (pipeline/fiinfra.py): página do fundo líquido + rendimentos e documentos da B3 no fim
async function paginaFundo(cnpj) {
  // FI-Infra listado: a mesma página dos fundos (classe FIF), com ticker, rendimentos e documentos da B3 e benchmark IDA-IPCA Infraestrutura
  const c = String(cnpj || "").replace(/\D/g, "").padStart(14, "0");
  const D = await dadosGz("dados/estruturados/fiinfra.json.gz").catch(() => null);
  await paginaFundoCvm(cnpj, (D && D.fundos.find((x) => x.cnpj === c)) || null);
}

async function paginaFundoCvm(cnpj, INF = null) {
  cnpj = String(cnpj || "").replace(/\D/g, "").padStart(14, "0");
  const grupo = await dadosGz(`dados/fundos/f/${cnpj.slice(0, 3)}.json.gz`);
  const f = grupo.fundos[cnpj];
  if (!f) {
    app.innerHTML = `${abasProdutos("")}<p class="erro">Fundo ${cnpjBR(cnpj)} não encontrado entre as classes FIF ativas da CVM.</p>`;
    return;
  }
  const M = grupo.meta, cl = f.classe, fu = f.fundo, I = f.ind || {};
  // fundo monitorado: histórico completo desde o início disponível na CVM (pipeline/monitoramento.py)
  const hist = await dadosGz(`dados/monitoramento/h/${cnpj}.json.gz`).catch(() => null);
  const hinf = INF && !(hist && hist.serie) ? await dadosGz(`dados/estruturados/fiinfra_h/${cnpj}.json.gz`).catch(() => null) : null;
  const H = (hist && hist.serie) || (hinf && hinf.serie);
  const [RF, BM] = await Promise.all([dados("dados/indices_rf.json").catch(() => null), dados("dados/benchmarks.json").catch(() => null)]);
  // benchmark do fundo: o do cadastro, quando o painel tem a série; senão CDI (Ibovespa para fundos de ações)
  const BMR = INF ? (((await dados("config/fiinfra_benchmark.json").catch(() => null)) || {}).fundos || {})[cnpj] : null;
  const bench = () => {
    const mapa0 = (serie, meses) => Object.fromEntries((meses || []).map((m, i) => [m, serie ? serie[i] : null]));
    if (INF) return { nome: "IDA-IPCA Infraestrutura", r: mapa0(RF && RF.retornos["IDA-IPCA Infra"], RF && RF.meses), fonte: "ANBIMA" };
    const bi = String(cl.Indicador_Desempenho || ""), mapa = (serie, meses) => Object.fromEntries((meses || []).map((m, i) => [m, serie ? serie[i] : null]));
    const anb = (k, nome) => ({ nome, r: mapa(RF && RF.retornos[k], RF && RF.meses), fonte: k === "CDI" || k === "IPCA" ? "Banco Central" : "ANBIMA", cdi: k === "CDI" });
    const b3 = (k, nome) => ({ nome, r: mapa(BM && BM.retornos[k], BM && BM.meses), fonte: "B3" });
    if (/Ibovespa/i.test(bi)) return b3("IBOV", "Ibovespa");
    if (/NTN-B até 5/i.test(bi)) return anb("IMA-B 5", "IMA-B 5");
    if (/NTN-B mais de 5/i.test(bi)) return anb("IMA-B 5+", "IMA-B 5+");
    if (/todas NTN-B/i.test(bi)) return anb("IMA-B", "IMA-B");
    if (/IPCA/i.test(bi)) return anb("IPCA", "IPCA");
    if (/DI de um dia|Selic/i.test(bi)) return anb("CDI", "CDI");
    const obs = "referência do painel; o fundo não informa benchmark com série disponível";
    return cl.Classificacao === "Ações" ? { ...b3("IBOV", "Ibovespa"), obs } : { ...anb("CDI", "CDI"), obs };
  };
  // retornos mensais do fundo (meses completos): histórico completo se monitorado, senão os últimos 36 meses
  const serieMensal = () => {
    const s = H || f.serie, ms = H ? H.meses : M.meses, hoje = new Date().toISOString().slice(0, 7), meses = [], r = [];
    if (!s) return { meses, r };
    // FI-Infra: a cota cai quando o fundo distribui; o rendimento pago (B3, por data-com) volta ao retorno do mês
    const prov = {};
    if (INF) (INF.proventos || []).forEach((p) => { const k = String(p[0]).slice(0, 7); prov[k] = (prov[k] || 0) + (+p[2] || 0); });
    ms.forEach((m, i) => { if (i && m < hoje && s.c[i] != null && s.c[i - 1]) { meses.push(m); r.push((s.c[i] + (prov[m] || 0)) / s.c[i - 1] - 1); } });
    return { meses, r };
  };
  const rent = (n) => {
    const S = serieMensal(), B = bench();
    if (S.meses.length < n) return null;
    const ms = S.meses.slice(-n), rf = S.r.slice(-n), rb = ms.map((m) => B.r[m]);
    const f0 = rf.reduce((a, v) => a * (1 + v), 1) - 1;
    return { f: f0, b: rb.some((v) => v == null) ? null : rb.reduce((a, v) => a * (1 + v), 1) - 1 };
  };
  const CTI = INF ? (await cotacoesFundos()).fundos[cnpj] || null : null;
  let abasF = INF ? [["informacoes", "Informações"], ["patrimonio", "Patrimônio"], ["retornos", "Retornos"], ["carteiraNova", "Carteira"], ["documentos", "Documentos"]] : ABAS_FUNDO;
  // fundo já analisado pela skill IAgo (.claude/skills/iago): aba Acompanhamento logo depois de Informações
  const ACP = await dados(`acompanhamento/${cnpj}.json`).catch(() => null);
  if (ACP) abasF = [abasF[0], ["acompanhamento", "Acompanhamento"], ...abasF.slice(1)];
  app.innerHTML = `<div class="cabecalho"><div><div class="sub"><a href="#/produtos">Produtos</a> › ${INF ? '<a href="#/produtos/estruturados/fiinfra">FI-Infra</a>' : "Fundos líquidos"}</div>
      <h1>${esc(cl.Denominacao_Social)}</h1>
      ${hist ? '<span class="etiqueta etiqueta-cadastro">Fundo monitorado · histórico completo</span>' : ""}
      <div class="sub">${cnpjBR(cnpj)} · ${esc(cl.Classificacao_Anbima || cl.Classificacao || "")} · gestor ${esc(fu.Gestor || (H && H.anual.length && (H.anual[H.anual.length - 1].complemento || {}).Nome_Gestor) || "—")} ·
        administrador ${esc(fu.Administrador || "—")} · ${esc(cl.Situacao || "")}</div></div>
      <div class="seletor"><a class="botao" href="${URL_CVMWEB}" target="_blank" rel="noopener">CVMWeb</a>
        <a class="botao" href="${URL_SGF}" target="_blank" rel="noopener">SGF (regulamento)</a></div></div>
    <div class="abas" id="abas-fundo">${abasF.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_FUNDO ? "ativo" : ""}">${n}</button>`).join("")}</div>
    <div id="aba-fundo"></div>`;
  const area = () => (INF && ABA_FUNDO === "retornos" && document.getElementById("ret-inf")) || document.getElementById("aba-fundo");
  const desenhar = {
    // ---------- novo padrão (Informações, Rentabilidade, Carteira, Documentos), sem cartões ----------
    informacoes: () => {
      const L = (f.lamina && f.lamina.dados) || {}, X = f.extrato || {}, p = f.perfil || {};
      const sec = (t) => [null, t];
      const n = (v) => (v == null || v === "" ? null : Number(v));
      const TXA = f.anbima || {}, txa = TXA["Taxa global"] || TXA["Taxa administração"] || TXA["Taxa administracao"];
      const taxaAdm = L.TAXA_ADM ? `${num(n(L.TAXA_ADM), 2)}% a.a. (lâmina)` : txa ? `${txa.valor} (cadastro ANBIMA)` : X.TAXA_ADM ? `${num(n(X.TAXA_ADM), 2)}% a.a. (extrato; pode ser a taxa máxima)` : null;
      const perf = L.TAXA_PERFM ? L.TAXA_PERFM : X.EXISTE_TAXA_PERFM === "N" ? "Não há" : X.EXISTE_TAXA_PERFM === "S" ? "Sim (ver regulamento)" : null;
      const aplic = L.INVEST_INICIAL_MIN ? reais(n(L.INVEST_INICIAL_MIN), 0) : X.APLIC_MIN ? reais(n(X.APLIC_MIN), 0) : null;
      const dmais = (v) => (v != null && v !== "" ? `D+${num(n(v), 0)}` : null);
      const TIPO_COTISTA = { PF_PB: "Pessoa física (private)", PF_VAREJO: "Pessoa física (varejo)", PJ_NAO_FINANC_PB: "Empresa (private)", PJ_NAO_FINANC_VAREJO: "Empresa (varejo)",
        PJ_FINANC: "Instituição financeira", BANCO: "Banco", CORRETORA_DISTRIB: "Corretora ou distribuidora", DISTRIB: "Distribuidores (conta e ordem)",
        FI_CLUBE: "Fundos de investimento e clubes", EFPC: "Previdência fechada (EFPC)", EAPC: "Previdência aberta (EAPC)", RPPS: "Previdência de servidores (RPPS)",
        SEGUR: "Seguradora", CAPITALIZ: "Capitalização", INVNR: "Investidor não residente", OUTRO: "Outros" };
      const cot = Object.keys(p).filter((k) => k.startsWith("PR_PL_COTST_")).map((k) => { const t = k.replace("PR_PL_COTST_", ""); return [TIPO_COTISTA[t] || t, Number(p[k] || 0)]; }).sort((a, b) => b[1] - a[1])[0];
      const B = bench(), r12 = rent(12);
      const linhas = [
        sec("Identificação"), ["Nome", cl.Denominacao_Social], ["CNPJ", cnpjBR(cnpj)], ...(INF ? [["Ticker (B3)", `${INF.ticker} · ${INF.pregao || ""}`]] : []),
        ["Classe CVM", cl.Classificacao], ["Classe ANBIMA", cl.Classificacao_Anbima],
        ...(INF ? [["Rendimentos em 12 meses", INF.rend_12m != null ? `R$ ${num(+INF.rend_12m, 2)} por cota (${(INF.proventos || []).length} distribuições)${I.cota ? ` · ${pct(+INF.rend_12m / I.cota, 2)} da cota patrimonial` : ""}` : null],
          ["Cotas emitidas (B3)", INF.cotas != null ? num(+INF.cotas, 0) : null]] : []),
        ["Benchmark", BMR && BMR.benchmark && BMR.simples !== "—" ? { html: `${esc(BMR.benchmark)} <span class="sub">(${esc(BMR.documento || "regulamento")}${BMR.pagina ? `, p. ${BMR.pagina}` : ""}${BMR.url ? ` · <a href="${esc(BMR.url)}" target="_blank" rel="noopener">abrir</a>` : ""})</span>` }
          : BMR ? `${BMR.benchmark === "—" ? "Regulamento não localizado" : "Não definido no regulamento"} (cadastro CVM: ${cl.Indicador_Desempenho || "—"})` : cl.Indicador_Desempenho], ["Público-alvo", cl.Publico_Alvo], ["Condomínio", cl.Forma_Condominio], ["Situação", cl.Situacao],
        ["Início", dataBR(fu.Data_Constituicao || cl.Data_Inicio)],
        sec("Prestadores de serviço"), ["Gestor", fu.Gestor], ["Administrador", fu.Administrador], ["Custodiante", cl.Custodiante], ["Auditor", cl.Auditor],
        sec("Condições"), ["Taxa de administração", taxaAdm || { html: `não informada · <a href="${URL_SGF}" target="_blank" rel="noopener">regulamento (SGF)</a>` }],
        ["Taxa de performance", perf], ["Aplicação inicial mínima", aplic], ["Cotização do resgate", dmais(L.QT_DIA_CONVERSAO_COTA_RESGATE)],
        ["Pagamento do resgate", dmais(L.QT_DIA_PAGTO_RESGATE)],
        sec("Números"), ["Patrimônio", `${reais(I.pl)}${I.data ? ` (em ${dataBR(I.data)})` : ""}`], ["Cotistas", num(I.cotst, 0)],
        ...(INF ? [] : [["Captação líquida em 12 meses", { html: `<span class="${classeSinal(I.capt12)}">${reais(I.capt12)}</span>` }],
        ["Rentabilidade em 12 meses", r12 ? `${pct(r12.f, 2)}${r12.b != null ? ` · ${B.nome} ${pct(r12.b, 2)}${B.cdi && r12.b ? ` · ${num((r12.f / r12.b) * 100, 0)}% do CDI` : ""}` : ""}` : pct(I.m12, 2)],
        sec("Risco"), ["Volatilidade em 12 meses", I.vol12 != null ? `${pct(I.vol12, 2)} (anualizada)` : null], ["Maior queda", pct(I.queda, 2)],
        ["VaR da carteira", p.PR_VAR_CARTEIRA ? `${num(n(p.PR_VAR_CARTEIRA), 2)}% do PL` : null],
        ["Prazo médio dos títulos", n(p.PRAZO_CARTEIRA_TITULO) >= 1 ? `${num(n(p.PRAZO_CARTEIRA_TITULO), 0)} dias úteis` : null],
        ["Crédito privado", p.PR_ATIVO_CRED_PRIV ? `${num(n(p.PR_ATIVO_CRED_PRIV), 2)}% do PL` : null],
        ["Principal tipo de cotista", cot && cot[1] ? `${cot[0]} (${num(cot[1], 1)}% do PL)` : null]]),
      ];
      const th = `style="text-align:center;background:${COR.ambar};color:#fff;font-size:14px;padding:10px 12px;border-radius:10px 10px 0 0"`;
      area().innerHTML = `<div class="painel"><table class="tabela tabela-info" style="border-collapse:separate;border-spacing:0"><thead><tr><th colspan="2" ${th}>Informações</th></tr></thead><tbody>
        ${linhas.map(([k, v]) => (k === null ? `<tr><td colspan="2" style="text-align:center;font-weight:700;background:${COR.azul};color:#fff;padding:8px 12px">${esc(v)}</td></tr>`
          : `<tr><td style="text-align:left" class="sub">${k}</td><td style="text-align:left">${v && v.html !== undefined ? v.html : esc(v ?? "—")}</td></tr>`)).join("")}</tbody></table>
        <div class="nota">Fontes: cadastro de fundos, informe diário, perfil mensal (${mesCvm(M.perfil_mes)}), lâmina (${mesCvm(M.lamina_mes)}) e extrato de informações da CVM.
          Taxas pela lâmina; sem lâmina, pelo extrato (documento anual, pode trazer a taxa máxima).</div></div>`;
      contatoNaPagina(area(), fu.CPF_CNPJ_Gestor);
    },
    patrimonio: () => {
      const s = H || f.serie, ms = H ? H.meses : M.meses;
      if (!s || !s.p) { area().innerHTML = '<div class="painel"><p class="sub">Sem informe diário para o patrimônio.</p></div>'; return; }
      const nT = ms.length, ano = ms[nT - 1].slice(0, 4);
      const opc = [["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ...(H ? [["tudo", `Desde o início (${mesAno(ms[0] + "-01")})`]] : [])];
      if (!opc.some(([k]) => k === JANELA_FUNDO)) JANELA_FUNDO = "36";
      const ini = JANELA_FUNDO === "ytd" ? ms.findIndex((x) => x.startsWith(ano)) : JANELA_FUNDO === "tudo" ? 0 : Math.max(0, nT - +JANELA_FUNDO);
      const fat = (k) => (s[k] || []).slice(ini), rot = ms.slice(ini).map((x) => mesAno(`${x}-01`));
      if (INF) {   // FI-Infra: patrimônio líquido, P/VP histórico e volume médio diário negociado na B3
        const posC = CTI ? Object.fromEntries(COTACOES_FUNDOS.meses.map((x, i) => [x, i])) : {}, cotas = fat("c"), pg = COTACOES_FUNDOS.pregoes || [];
        const pvpL = ms.slice(ini).map((x, j) => { const pr = x in posC ? CTI.fech[posC[x]] : null; return pr != null && cotas[j] ? +(pr / cotas[j]).toFixed(3) : null; });
        const volL = ms.slice(ini).map((x) => { const i = posC[x]; const v = i != null && CTI && CTI.vol ? CTI.vol[i] : null; return v != null && pg[i] ? Math.round(v / pg[i]) : null; });
        area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Patrimônio líquido</h2>
            <select class="filtro" id="pat-janela" style="width:auto;min-width:0">${opc.map(([k, t]) => `<option value="${k}" ${k === JANELA_FUNDO ? "selected" : ""}>${t}</option>`).join("")}</select></div>
            <div id="g-pat" class="grafico" style="height:360px"></div>
            <div class="nota">Informe diário da CVM: patrimônio no último dia de cada mês.</div></div>
          <div class="painel" style="margin-top:14px"><h2>P/VP</h2><div id="g-pvp" class="grafico" style="height:320px"></div>
            <div class="nota">Fechamento do último pregão do mês na B3 ÷ cota patrimonial do último dia do mês (informe diário da CVM). Linha tracejada: 1,00 (preço igual ao patrimonial).</div></div>
          <div class="painel" style="margin-top:14px"><h2>Volume negociado (média diária)</h2><div id="g-fluxo" class="grafico" style="height:320px"></div>
            <div class="nota">Volume financeiro negociado na B3 (mercado à vista) no mês ÷ pregões do mês; fonte: COTAHIST da B3. O mês corrente aparece quando a B3 publica o arquivo do mês.</div></div>`;
        document.getElementById("pat-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); desenhar.patrimonio(); });
        grafico(document.getElementById("g-pat"), { rotulos: rot, eixoEsq: "reais", janela: 1000, series: [{ nome: "Patrimônio líquido", tipo: "bar", cor: COR.ambar, valores: fat("p") }] });
        grafico(document.getElementById("g-pvp"), { rotulos: rot, eixoEsq: "numero", janela: 1000, series: [{ nome: "P/VP", tipo: "line", cor: COR.azul, valores: pvpL },
          { nome: "1,00", tipo: "line", cor: COR.cinza, tracejado: true, valores: rot.map(() => 1) }] });
        grafico(document.getElementById("g-fluxo"), { rotulos: rot, eixoEsq: "reais", janela: 1000, series: [{ nome: "Volume médio diário", tipo: "line", cor: COR.ambar, valores: volL }] });
        return;
      }
      const temAR = s.a && s.r;
      const visoes = [["pl", "Patrimônio líquido"], ["cotistas", "Cotistas"], ...(CTI ? [["pvp", "P/VP"]] : [])];
      if (!visoes.some(([k]) => k === MODO_PAT)) MODO_PAT = "pl";
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${visoes.find(([k]) => k === MODO_PAT)[1]}</h2>
          <div style="display:flex;gap:8px;align-items:center"><select class="filtro" id="pat-janela" style="width:auto;min-width:0">${opc.map(([k, t]) => `<option value="${k}" ${k === JANELA_FUNDO ? "selected" : ""}>${t}</option>`).join("")}</select>
          <div class="seletor" id="pat-modo">${visoes.map(([k, t]) => `<button data-k="${k}" class="${k === MODO_PAT ? "ativo" : ""}">${t}</button>`).join("")}</div></div></div>
          <div id="g-pat" class="grafico" style="height:400px"></div>
          ${MODO_PAT === "pvp" ? '<div class="nota">P/VP: fechamento do último pregão do mês (B3) ÷ cota patrimonial do último dia do mês (informe diário da CVM).</div>' : ""}</div>
        ${CTI ? `<div class="painel" style="margin-top:14px"><h2>Volume negociado no mês</h2><div id="g-fluxo" class="grafico" style="height:380px"></div>
          <div class="nota">Volume financeiro negociado na B3 (mercado à vista) em cada mês, fonte: COTAHIST da B3. O mês corrente é parcial.</div></div>` : `
        <div class="painel" style="margin-top:14px"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${MODO_FLUXO === "liquida" ? "Captação líquida no mês" : "Captações e resgates no mês"}</h2>
          <div class="seletor" id="fluxo-modo">${[["liquida", "Captação líquida"], ["bruta", "Captações e resgates"]].map(([k, t]) => `<button data-k="${k}" class="${k === MODO_FLUXO ? "ativo" : ""}">${t}</button>`).join("")}</div></div>
          <div id="g-fluxo" class="grafico" style="height:380px"></div>
          <div class="nota">Informe diário da CVM: patrimônio e cotistas no último dia do mês; captações e resgates somados no mês. Mês sem movimentação fica em branco. O mês corrente é parcial.</div></div>`}`;
      document.getElementById("pat-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); desenhar.patrimonio(); });
      document.getElementById("fluxo-modo")?.addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_FLUXO = b.dataset.k; limparGraficos(); desenhar.patrimonio(); });
      document.getElementById("pat-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_PAT = b.dataset.k; limparGraficos(); desenhar.patrimonio(); });
      const posC = CTI ? Object.fromEntries(COTACOES_FUNDOS.meses.map((x, i) => [x, i])) : {}, cotas = fat("c");
      const pvpL = ms.slice(ini).map((x, j) => { const p = x in posC ? CTI.fech[posC[x]] : null; return p != null && cotas[j] ? +(p / cotas[j]).toFixed(3) : null; });
      grafico(document.getElementById("g-pat"), MODO_PAT === "pvp"
        ? { rotulos: rot, eixoEsq: "numero", janela: 1000, series: [{ nome: "P/VP", tipo: "line", cor: COR.ambar, valores: pvpL }] }
        : { rotulos: rot, eixoEsq: MODO_PAT === "pl" ? "reais" : "qtd", janela: 1000,
          series: [MODO_PAT === "pl" ? { nome: "Patrimônio líquido", tipo: "bar", cor: COR.ambar, valores: fat("p") } : { nome: "Cotistas", tipo: "bar", cor: COR.ambar, valores: fat("n") }] });
      if (CTI) {   // FI-Infra listado: volume negociado na B3 no lugar da captação
        const volL = ms.slice(ini).map((x) => (x in posC && CTI.vol ? CTI.vol[posC[x]] ?? null : null));
        grafico(document.getElementById("g-fluxo"), { rotulos: rot, eixoEsq: "reais", janela: 1000, series: [{ nome: "Volume negociado", tipo: "bar", cor: COR.ambar, valores: volL }] });
        return;
      }
      grafico(document.getElementById("g-fluxo"), { rotulos: rot, eixoEsq: "reais", janela: 1000,
        // sem captação e resgate no mês (ou sem o dado), a barra fica em branco
        series: MODO_FLUXO === "bruta"
          ? [{ nome: "Captações", tipo: "bar", cor: COR.ambar, valores: temAR ? fat("a").map((v) => (v ? v : null)) : rot.map(() => null) },
             { nome: "Resgates", tipo: "bar", cor: COR.azul, valores: temAR ? fat("r").map((v) => (v ? -v : null)) : rot.map(() => null) }]
          : [{ nome: "Captação líquida", tipo: "bar", cor: COR.ambar, valores: fat("l").map((v) => (v ? v : null)) }] });
    },
    rentabilidade: () => {
      const S = serieMensal(), B = bench();
      if (!S.meses.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem informe diário suficiente para a rentabilidade.</p></div>'; return; }
      const nT = S.meses.length, ano = S.meses[nT - 1].slice(0, 4);
      const opc = [["ytd", "YTD (no ano)"], ["12", "12 meses"], ["24", "24 meses"], ["36", "36 meses"], ...(H ? [["tudo", "Desde o início"]] : [])];
      if (!opc.some(([k]) => k === JANELA_FUNDO)) JANELA_FUNDO = "36";
      const ini = JANELA_FUNDO === "ytd" ? S.meses.findIndex((m) => m.startsWith(ano)) : JANELA_FUNDO === "tudo" ? 0 : Math.max(0, nT - +JANELA_FUNDO);
      const meses = S.meses.slice(ini), rf = S.r.slice(ini), rb = meses.map((m) => B.r[m] ?? null);
      const acum = (rs) => { let a = 1; return rs.map((r) => (r == null ? null : (a *= 1 + r) - 1)); };
      const dif = rf.map((v, i) => (v != null && rb[i] != null ? +((v - rb[i]) * 100).toFixed(3) : null));
      const acumulada = MODO_RENT_FUNDO === "acumulada";
      area().innerHTML = `<div class="painel"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">${acumulada ? `Rentabilidade acumulada: fundo × ${esc(B.nome)}` : `Retorno mensal: fundo × ${esc(B.nome)}`}</h2>
          <div style="display:flex;gap:8px;align-items:center"><select class="filtro" id="fundo-janela" style="width:auto;min-width:0">${opc.map(([k, t]) => `<option value="${k}" ${k === JANELA_FUNDO ? "selected" : ""}>${t}</option>`).join("")}</select>
          <div class="seletor" id="fundo-modo">${[["mensal", "Mensal"], ["acumulada", "Acumulada"]].map(([k, t]) => `<button data-k="${k}" class="${k === MODO_RENT_FUNDO ? "ativo" : ""}">${t}</button>`).join("")}</div></div></div>
        <div id="g-fundo-rent" class="grafico" style="height:max(460px, calc(100vh - 300px))"></div>
        <div class="nota">Rentabilidade pela cota (já líquida de taxas), meses completos${INF ? "; somados os rendimentos distribuídos (B3, disponíveis para os últimos 12 meses: antes disso a distribuição aparece como queda da cota)" : ""}. Benchmark: ${esc(B.nome)}${B.obs ? ` (${esc(B.obs)})` : ""}; fonte ${esc(B.fonte)}.
          ${acumulada ? "" : "Linha cinza (eixo da direita): diferença mensal fundo − benchmark, em pontos percentuais."}</div></div>`;
      document.getElementById("fundo-janela").addEventListener("change", (ev) => { JANELA_FUNDO = ev.target.value; limparGraficos(); desenhar.rentabilidade(); });
      document.getElementById("fundo-modo").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; MODO_RENT_FUNDO = b.dataset.k; limparGraficos(); desenhar.rentabilidade(); });
      const rot = meses.map((m) => mesAno(`${m}-01`)), tem = rb.some((v) => v != null);
      if (acumulada) grafico(document.getElementById("g-fundo-rent"), { rotulos: rot, eixoEsq: "pct", janela: 1000,
        series: [{ nome: "Fundo", tipo: "line", cor: COR.ambar, valores: acum(rf) }, ...(tem ? [{ nome: B.nome, tipo: "line", cor: COR.azul, valores: acum(rb) }] : [])] });
      else {
        const md = Math.max(0.05, ...dif.filter((v) => v != null).map(Math.abs)), lim = Math.ceil(md * 10) / 10;
        const m = Math.ceil(Math.max(...[...rf, ...rb].filter((v) => v != null).map(Math.abs)) * 100) / 100 || 0.01;
        grafico(document.getElementById("g-fundo-rent"), { rotulos: rot, eixoEsq: "pct", eixoDir: tem ? "pp" : null, limitesEsq: tem ? [-m, m, m / 2] : null,
          limitesDir: [-lim, lim, lim / 2], janela: 1000,
          series: [{ nome: "Fundo", tipo: "bar", cor: COR.ambar, valores: rf }, ...(tem ? [{ nome: B.nome, tipo: "bar", cor: COR.azul, valores: rb },
            { nome: `Diferença mensal (fundo − ${B.nome})`, tipo: "line", cor: COR.roxo, eixo: "dir", valores: dif }] : [])] });
      }
    },
    carteiraNova: async () => {
      // FI-Infra: subseções Composição (CVM) e Carrego (tabela de carteira dos relatórios do gestor)
      const seletorInf = () => { if (!INF) return;
        area().insertAdjacentHTML("afterbegin", `<div class="seletor" id="sub-cart-inf" style="margin-bottom:12px">${[["carrego", "Carrego"], ["alertas", "Alertas"], ["composicao", "Composição"]].map(([k, t]) =>
          `<button data-k="${k}" class="${k === SUB_CART_INF ? "ativo" : ""}">${t}</button>`).join("")}</div>`);
        document.getElementById("sub-cart-inf").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return; SUB_CART_INF = b.dataset.k; limparGraficos(); desenhar.carteiraNova(); }); };
      if (INF && (SUB_CART_INF === "carrego" || SUB_CART_INF === "alertas")) {
        area().innerHTML = '<div id="cart-inf"></div>';
        await (SUB_CART_INF === "alertas" ? desenharAlertasFundo : desenharCarregoFundo)(document.getElementById("cart-inf"), cnpj);
        seletorInf();
        return;
      }
      const ct = f.carteira || {}, tipos = (ct.tipos || []).filter((t) => t[1] > 0 && !/a pagar/i.test(t[0]));  // valores a pagar são passivo, não entram na pizza
      desenhar.carteira();
      // a pizza substitui a tabela de composição por tipo; "fundos que investem nele" não entra no padrão
      [...area().querySelectorAll(".painel")].filter((el) => /^(Composição por tipo|Fundos que investem nele)/.test(el.querySelector("h2")?.textContent || "")).forEach((el) => el.remove());
      // só a carteira aberta: sem ativos abertos, o quadro some e fica um aviso curto
      [...area().querySelectorAll(".painel")].filter((el) => /^Maiores ativos abertos/.test(el.querySelector("h2")?.textContent || "") && !el.querySelector("table")).forEach((el) => el.remove());
      [...area().querySelectorAll(".painel h2")].forEach((h) => { if (/^Maiores ativos abertos/.test(h.textContent)) h.textContent = `Carteira aberta (${mesCvm(M.carteira_mes)})`; });
      if (!area().querySelector(".painel") ) area().insertAdjacentHTML("beforeend", `<div class="painel"><p class="sub">Sem carteira aberta em ${mesCvm(M.carteira_mes)}: os ativos estão sob sigilo ou o fundo investe só por meio de outro fundo.</p></div>`);
      if (!tipos.length) { seletorInf(); return; }
      const tot = tipos.reduce((a, t) => a + t[1], 0);
      area().insertAdjacentHTML("afterbegin", `<div class="painel" style="margin-bottom:14px"><h2>Carteira por tipo de ativo (${mesCvm(M.carteira_mes)})</h2>
        <div id="g-fundo-pizza" class="grafico" style="height:420px"></div>
        <div class="nota">Composição (CDA) da CVM, valor de mercado no fim do mês · total ${reais(tot)}${ct.sigilo_ate ? ` · parte sob sigilo até ${dataBR(ct.sigilo_ate)} (entra só no total do tipo)` : ""}.</div></div>`);
      const g = echarts.init(document.getElementById("g-fundo-pizza"), null, { renderer: "canvas" });
      graficos.push(g);
      g.setOption({ color: [...PALETA_DATAS, "#2E4A10", "#A8D46F", "#707070", "#D9EEC0", "#3A3A3A", "#7FA94A"], textStyle: { fontFamily: "Montserrat" },
        tooltip: { trigger: "item", formatter: (q) => `${esc(q.name)}<br><b>${reais(q.value)}</b> · ${num(q.percent, 2)}%` },
        series: [{ type: "pie", radius: ["35%", "70%"], data: tipos.map(([t, v]) => ({ name: t, value: v })), label: { formatter: (q) => `${q.name}\n${num(q.percent, 1)}%`, color: COR.texto, fontSize: 11 } }] });
      seletorInf();
    },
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
      // cotas de fundos na carteira aberta: nome com link para a página do fundo (antes ficavam no quadro "Fundos em que investe")
      const investidos = ct.investe_em || [];
      const ativoAberto = (t, d) => {
        const fi = /cota/i.test(t || "") && investidos.find(([c, n]) => n && d && (n === d || n.includes(d) || d.includes(n)));
        return fi ? `<a href="#/produtos/fundo/${fi[0]}">${esc(fi[1])}</a>` : esc(d || "—");
      };
      area().innerHTML = !f.carteira ? `<div class="painel"><p class="sub">Sem carteira (CDA) de ${mesCvm(M.carteira_mes)} para este fundo.</p></div>` : `<div class="grade">
        <div class="painel"><h2>Composição por tipo de aplicação (${mesCvm(M.carteira_mes)})</h2>
          ${ct.sigilo_ate ? `<div class="sub" style="margin-bottom:8px">Parte dos ativos está sob sigilo até ${dataBR(ct.sigilo_ate)}: entra só no total do tipo (marcado com 🔒).</div>` : ""}
          <table class="tabela"><tr><th style="text-align:left">Tipo</th><th>Valor</th><th>% dos ativos</th></tr>
          ${(ct.tipos || []).map(([t, v, s]) => `<tr><td style="text-align:left">${esc(t)}${s ? " 🔒" : ""}</td><td>${reais(v)}</td><td>${v > 0 && total ? pct(v / total) : "—"}</td></tr>`).join("")}</table></div>
        <div class="painel"><h2>Maiores ativos abertos</h2>${(ct.ativos || []).length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Ativo</th><th style="text-align:left">Tipo</th><th>Vencimento</th><th>Valor</th></tr>
          ${ct.ativos.map(([t, d, ve, v]) => `<tr><td style="text-align:left;white-space:normal;min-width:260px">${ativoAberto(t, d)}</td><td style="text-align:left" class="sub">${esc(t)}</td><td>${dataBR(ve)}</td><td>${reais(v)}</td></tr>`).join("")}</table></div>`
          : '<p class="sub">Nenhum ativo aberto (todos sob sigilo ou carteira vazia).</p>'}</div>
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
      // fundo monitorado: carteira de qualquer mês dos últimos 3 anos (seletor de período)
      const AM = CH && CH.ativos_mes;
      if (AM && Object.keys(AM).length) {
        const meses = Object.keys(AM).sort().reverse();
        if (!AM[MES_CARTEIRA]) MES_CARTEIRA = meses[0];
        const pintar = () => {
          const X = AM[MES_CARTEIRA];
          document.getElementById("cart-mes-tab").innerHTML = `<div class="sub" style="margin-bottom:8px">${num(X.n, 0)} posições · total ${reais(X.total)}${X.n > X.ativos.length ? ` · mostrando as ${X.ativos.length} maiores` : ""}</div>
            <div class="rolagem rolagem-y" style="max-height:560px"><table class="tabela"><tr><th style="text-align:left">Ativo</th><th style="text-align:left">Tipo</th><th>Vencimento</th><th>Valor</th><th>% da carteira</th></tr>
            ${X.ativos.map(([t, n, ve, v]) => `<tr><td style="text-align:left">${esc(n || "—")}</td><td style="text-align:left" class="sub">${esc(t || "")}</td><td>${ve ? dataBR(String(ve).slice(0, 10)) : "—"}</td>
              <td>${reais(v)}</td><td>${X.total ? pct(v / X.total, 2) : "—"}</td></tr>`).join("")}</table></div>`;
        };
        area().insertAdjacentHTML("afterbegin", `<div class="painel" style="margin-bottom:14px"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Carteira por mês</h2>
            <select class="filtro" id="cart-mes">${meses.map((m) => `<option value="${m}" ${m === MES_CARTEIRA ? "selected" : ""}>${mesAno(`${m}-01`)}</option>`).join("")}</select></div>
          <div id="cart-mes-tab"></div><div class="sub" style="margin-top:6px">Composição (CDA) entregue à CVM em cada mês. Ativos sob sigilo aparecem só com o tipo.</div></div>`);
        pintar();
        document.getElementById("cart-mes").addEventListener("change", (ev) => { MES_CARTEIRA = ev.target.value; pintar(); });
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
    rendimentos: () => {
      const pv = (INF && INF.proventos) || [];
      if (!pv.length) { area().innerHTML = '<div class="painel"><p class="sub">Sem rendimentos distribuídos nos últimos 12 meses (B3).</p></div>'; return; }
      area().innerHTML = `<div class="painel"><h2>Rendimento por cota (${esc(INF.ticker)})</h2><div id="g-inf-rend" class="grafico" style="height:340px"></div></div>
        <div class="painel" style="margin-top:14px"><h2>Distribuições</h2><div class="rolagem">${tabelaPares(pv.slice().reverse().map((p) => [dataBR(p[0]), `R$ ${num(p[2], 4)}`, p[3] ? dataBR(p[3]) : "—"]),
          ["Data-com", "Valor por cota", "Pagamento"])}</div><div class="nota">B3, fundos listados (últimos 12 meses).</div></div>`;
      const mx = Math.ceil(Math.max(...pv.map((p) => +p[2] || 0)) * 2) / 2 || 1;   // eixo a partir de zero: barras de R$ 1,00 não somem
      grafico(document.getElementById("g-inf-rend"), { rotulos: pv.map((p) => dataBR(p[0])), eixoEsq: "preco", limitesEsq: [0, mx, mx / 4], series: [{ nome: "Rendimento por cota", tipo: "bar", cor: COR.ambar, valores: pv.map((p) => p[2]) }] });
    },
    // ---------- FI-Infra › Retornos: rentabilidade, rendimentos e retorno efetivo ----------
    retornos: () => {
      const SUBS = [["rentabilidade", "Rentabilidade"], ["rendimentos", "Rendimentos"], ["efetivo", "Retorno efetivo"]];
      document.getElementById("aba-fundo").innerHTML = `<div class="seletor" id="sub-ret-inf" style="margin-bottom:12px">${SUBS.map(([k, t]) =>
        `<button data-k="${k}" class="${k === SUB_RET_INF ? "ativo" : ""}">${t}</button>`).join("")}</div><div id="ret-inf"></div>`;
      document.getElementById("sub-ret-inf").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-k]"); if (!b) return;
        SUB_RET_INF = b.dataset.k; limparGraficos(); desenhar.retornos(); });
      desenhar[SUB_RET_INF]();
    },
    efetivo: async () => {
      const CT = await cotacoesFundos(), c = CT.fundos[cnpj];
      const pv = ((INF && INF.proventos) || []).slice().sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      if (!c || !c.ult) { area().innerHTML = '<div class="painel"><p class="sub">Sem cotação na B3 para este fundo.</p></div>'; return; }
      const hoje = c.ult.data, pvIni = pv.length ? String(pv[0][0]) : null;
      // preço de fechamento do mês (COTAHIST, último pregão do mês): sugestão para o preço de compra
      const fechMes = (d) => { const i = (CT.meses || []).indexOf(String(d).slice(0, 7)); return i >= 0 ? c.fech[i] : null; };
      const E = RET_EFETIVO && RET_EFETIVO.cnpj === cnpj ? RET_EFETIVO
        : { cnpj, compra: pvIni || hoje, pc: null, venda: hoje, pvd: c.ult.preco, qt: "" };
      if (E.pc == null) E.pc = fechMes(E.compra) ?? c.ult.preco;
      area().innerHTML = `<div class="painel"><h2>Retorno efetivo (${esc(INF.ticker)})</h2>
        <div class="sub" style="margin-bottom:10px">Informe a data e o preço de compra; o retorno soma a variação do preço e os rendimentos com data-com no período.</div>
        <div id="ef-form">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px 16px">
            ${[["ef-compra", "Data de compra", `type="date" value="${E.compra}" max="${hoje}"`], ["ef-pc", "Preço de compra (R$/cota)", `type="number" step="0.01" min="0" value="${E.pc}"`],
              ["ef-venda", "Data final", `type="date" value="${E.venda}" max="${hoje}"`], ["ef-pv", "Preço final (R$/cota)", `type="number" step="0.01" min="0" value="${E.pvd}"`],
              ["ef-qt", "Quantidade de cotas (opcional)", `type="number" step="1" min="0" value="${E.qt}"`]].map(([id, t, at]) =>
              `<label for="${id}" style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600"><span>${t}</span><input id="${id}" class="filtro" ${at} style="width:100%;box-sizing:border-box"></label>`).join("")}
          </div>
          <div style="margin-top:12px"><div class="seletor" style="justify-content:flex-start"><button id="ef-usar-fech">Usar fechamento do mês da compra</button><button id="ef-usar-ult">Preço final = última cotação</button><button id="ef-baixar" title="Gráfico e tabela numa imagem PNG">⤓ Baixar imagem</button></div></div>
        </div><div id="ef-res" style="margin-top:14px"></div></div>`;
      const calc = () => {
        const g = (id) => document.getElementById(id).value;
        Object.assign(E, { compra: g("ef-compra"), pc: +g("ef-pc"), venda: g("ef-venda"), pvd: +g("ef-pv"), qt: g("ef-qt") });
        RET_EFETIVO = E;
        const res = document.getElementById("ef-res");
        if (!E.compra || !E.venda || !(E.pc > 0) || !(E.pvd > 0) || E.venda < E.compra) { res.innerHTML = '<p class="sub">Preencha datas (final depois da compra) e preços maiores que zero.</p>'; return; }
        // quem compra até a data-com recebe; quem vende na data-com não recebe (a posição precisa estar na carteira no fim do dia)
        const rec = pv.filter((p) => String(p[0]) >= E.compra && String(p[0]) < E.venda);
        const soma = rec.reduce((a, p) => a + (+p[2] || 0), 0);
        const rPreco = E.pvd / E.pc - 1, rRend = soma / E.pc, rTot = (E.pvd + soma) / E.pc - 1;
        const dias = Math.round((new Date(E.venda) - new Date(E.compra)) / 864e5);
        const anual = dias >= 30 ? Math.pow(1 + rTot, 365 / dias) - 1 : null;
        const q = +E.qt || 0, R = (v) => (q ? ` <span class="sub">(${reais(v * q)})</span>` : "");
        const falta = pvIni && E.compra < pvIni;
        res.innerHTML = `<div id="g-ef-cascata" class="grafico" style="height:360px;margin-bottom:12px"></div>
          <div class="rolagem"><table class="tabela" style="width:100%;font-size:14px"><colgroup><col style="width:50%"><col style="width:25%"><col style="width:25%"></colgroup><tr><th style="text-align:left">Componente</th><th>Por cota</th><th>Retorno</th></tr>
          <tr><td style="text-align:left">Variação do preço (R$ ${num(E.pc, 2)} → R$ ${num(E.pvd, 2)})</td><td>R$ ${num(E.pvd - E.pc, 2)}${R(E.pvd - E.pc)}</td><td class="${rPreco < 0 ? "neg" : "pos"}">${pct(rPreco, 2)}</td></tr>
          <tr><td style="text-align:left">Rendimentos recebidos (${rec.length})</td><td>R$ ${num(soma, 2)}${R(soma)}</td><td class="pos">${pct(rRend, 2)}</td></tr>
          <tr style="background:#EFEFEF"><td style="text-align:left"><b>Retorno efetivo</b></td><td><b>R$ ${num(E.pvd + soma - E.pc, 2)}</b>${R(E.pvd + soma - E.pc)}</td><td class="${rTot < 0 ? "neg" : "pos"}"><b>${pct(rTot, 2)}</b></td></tr>
          <tr><td style="text-align:left">Prazo · equivalente ao ano</td><td>${num(dias, 0)} dias</td><td>${anual != null ? pct(anual, 2) + " a.a." : "—"}</td></tr></table></div>
          ${rec.length ? `<details style="margin-top:8px"><summary class="sub" style="cursor:pointer">Rendimentos considerados</summary>${tabelaPares(rec.map((p) => [dataBR(p[0]), `R$ ${num(p[2], 4)}`, p[3] ? dataBR(p[3]) : "—"]), ["Data-com", "Valor por cota", "Pagamento"])}</details>` : ""}
          <div class="nota">Retorno efetivo = (preço final + rendimentos com data-com entre a compra e a data final) ÷ preço de compra − 1; rendimento isento de IR para pessoa física, sem custos de corretagem.
            ${falta ? `<b class="neg">Atenção:</b> a lista de rendimentos da B3 começa em ${dataBR(pvIni)}; os rendimentos antes dessa data não entram na conta, e o retorno fica subestimado. ` : ""}
            Sugestão de preço de compra = fechamento do mês (B3, COTAHIST); use o preço que você pagou. Última cotação: R$ ${num(c.ult.preco, 2)} em ${dataBR(hoje)}.</div>`;
        cascataEfetivo(document.getElementById("g-ef-cascata"), { pc: E.pc, soma, delta: E.pvd - E.pc, q });
        const tq = (v) => `R$ ${num(v, 2)}${q ? ` (${reais(v * q)})` : ""}`;
        EF_IMG = { titulo: `Retorno efetivo · ${INF.ticker}`, sub: `Compra em ${dataBR(E.compra)} a R$ ${num(E.pc, 2)} · até ${dataBR(E.venda)} a R$ ${num(E.pvd, 2)}${q ? ` · ${num(q, 0)} cotas` : ""}`,
          linhas: [[`Variação do preço (R$ ${num(E.pc, 2)} → R$ ${num(E.pvd, 2)})`, tq(E.pvd - E.pc), pct(rPreco, 2), rPreco < 0 ? -1 : 1, false],
            [`Rendimentos recebidos (${rec.length})`, tq(soma), pct(rRend, 2), 1, false],
            ["Retorno efetivo", tq(E.pvd + soma - E.pc), pct(rTot, 2), rTot < 0 ? -1 : 1, true],
            ["Prazo · equivalente ao ano", `${num(dias, 0)} dias`, anual != null ? pct(anual, 2) + " a.a." : "—", 0, false]],
          rodape: `Fonte: B3 (cotação e rendimentos com data-com no período). Gerado em ${dataBR(new Date().toISOString().slice(0, 10))}.` };
      };
      document.getElementById("ef-form").addEventListener("input", calc);
      document.getElementById("ef-usar-fech").addEventListener("click", () => { const v = fechMes(document.getElementById("ef-compra").value); if (v != null) document.getElementById("ef-pc").value = v; calc(); });
      document.getElementById("ef-baixar").addEventListener("click", () => baixarImagemEfetivo());
      document.getElementById("ef-usar-ult").addEventListener("click", () => { document.getElementById("ef-venda").value = hoje; document.getElementById("ef-pv").value = c.ult.preco; calc(); });
      calc();
    },
    documentos: () => {
      const docs = (hist && hist.documentos) || f.documentos || [], ent = f.entregas || { docs: [], reap_diario: 0 };
      if (INF) {   // FI-Infra: todos os documentos da B3 desde o início (pipeline/fiinfra.py), senão os dos últimos 12 meses
        dadosGz(`dados/estruturados/fiinfra_docs/${cnpj}.json.gz`).catch(() => null).then((T) =>
          desenharDocumentosInfra(area(), docs, T ? { ...INF, documentos: T.documentos, todos: true } : INF, ent));
        return;
      }
      area().innerHTML = `<div class="grade">
        <div class="painel"><h2>Documentos (${docs.length})</h2>${docs.length ? `<div class="rolagem rolagem-y" style="max-height:640px"><table class="tabela"><tr><th>Recebido</th><th>Competência</th><th style="text-align:left">Tipo</th><th></th></tr>
          ${docs.map(([r, c, t, l]) => `<tr><td>${dataBR(r)}</td><td>${dataBR(c)}</td><td style="text-align:left">${esc(t)}</td>
            <td>${l ? `<a href="${esc(l)}" target="_blank" rel="noopener">abrir</a>` : ""}</td></tr>`).join("")}</table></div>` : '<p class="sub">Nenhum documento eventual neste ano e no anterior.</p>'}
          <div class="sub" style="margin-top:8px">Regulamento, anexos, demonstrações, assembleias, fatos relevantes e outros (documentos eventuais da CVM,
            ${hist && hist.documentos ? "todos desde 2005: fundo monitorado" : "ano corrente e anterior"}).</div></div>
        <div class="painel"><h2>Entregas à CVM (últimos meses)</h2>
          ${ent.reap_diario ? `<div class="sub" style="margin-bottom:8px">Informe diário reapresentado ${num(ent.reap_diario, 0)} vez(es) no período.</div>` : ""}
          ${ent.docs.length ? `<div class="rolagem"><table class="tabela"><tr><th style="text-align:left">Documento</th><th>Competência</th><th>Entregue em</th><th>Apresentação</th></tr>
          ${ent.docs.map(([t, c, e, a]) => `<tr><td style="text-align:left">${/CDA/.test(t) && hist && hist.carteira_hist && hist.carteira_hist.ativos_mes && hist.carteira_hist.ativos_mes[String(c).slice(0, 7)]
            ? `<a href="#" class="ver-cda" data-mes="${String(c).slice(0, 7)}">${esc(t)} ↗</a>` : esc(t)}</td><td>${dataBR(c)}</td><td>${esc(e ? `${dataBR(e.slice(0, 10))} ${e.slice(11)}` : "—")}</td><td>${esc(a)}</td></tr>`).join("")}</table></div>`
          : '<p class="sub">Nenhuma entrega além do informe diário.</p>'}</div></div>
        ${INF ? `<div class="painel" style="margin-top:14px"><h2>Documentos na B3 (${esc(INF.ticker)} · últimos 12 meses)</h2><div class="rolagem"><table class="tabela"><tbody>${(INF.documentos || []).map((d) =>
          `<tr><td style="text-align:left">${esc(d.data.slice(0, 10))}</td><td style="text-align:left">${esc(d.categoria)}</td>
           <td style="text-align:left;white-space:normal">${esc(d.tipo)}${d.especie ? ` <span class="sub">(${esc(d.especie)})</span>` : ""}</td>
           <td><a href="${d.link}" target="_blank" rel="noopener">abrir</a></td></tr>`).join("") || '<tr><td class="sub">Sem documentos.</td></tr>'}</tbody></table></div>
          <div class="nota">B3 (fundos listados): ${num(INF.total_documentos, 0)} documentos no total.</div></div>` : ""}`;
      area().querySelectorAll(".ver-cda").forEach((l) => l.addEventListener("click", (ev) => {
        ev.preventDefault(); MES_CARTEIRA = l.dataset.mes; ABA_FUNDO = "carteiraNova";
        document.querySelectorAll("#abas-fundo button").forEach((x) => x.classList.toggle("ativo", x.dataset.k === "carteiraNova"));
        limparGraficos(); desenhar.carteiraNova();
      }));
    },
  };
  if (ACP) desenhar.acompanhamento = () => desenharAcompanhamento(area(), ACP);
  if (!desenhar[ABA_FUNDO] || !abasF.some(([k]) => k === ABA_FUNDO)) ABA_FUNDO = "informacoes";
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
  ARQUIVOS_PAGINA.clear();
  limparGraficos();
  fecharTelaCheia();
  fecharModal();
  abrirMenu(false);
  const partes = location.hash.replace(/^#\/?/, "").split("/");
  if (partes[0] === "status") { desenharNav(null, null); return executar(paginaStatus); }
  if (partes[0] === "produtos") {
    const [, secao = "", parametro] = partes;
    desenharNav("produtos", secao);
    if (secao === "fundo") return executar(paginaFundo, parametro);
    if (secao === "monitoramento") return executar(paginaMonitoramento);
    if (secao === "indices") return executar(paginaIndices);
    if (secao === "todos") return executar(paginaTodosFundos);
    if (secao === "etf") return parametro === "acompanhamento" ? executar(paginaAcompanhamentoClasse, "etf") : parametro ? executar(paginaEtf, parametro) : executar(paginaEtfs);
    if (CLASSES_PRODUTOS.some(([k]) => k === secao) && parametro === "acompanhamento") return executar(paginaAcompanhamentoClasse, secao);
    if (secao === "contatos") return executar(paginaContatos);
    if (secao === "off") return parametro === "indices" ? executar(paginaOffshorePendente, "indices") : executar(paginaMonitoramentoOffshore);
    if (secao === "estruturados" && NOME_TIPO_EST[parametro] && partes[3] === "acompanhamento") return executar(paginaAcompanhamentoClasse, parametro);
    if (secao === "estruturados" && parametro === "fiinfra" && partes[3] === "credito") return executar(paginaMonitorCredito);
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
// Painéis redesenhados depois (troca de aba, de visão etc.) também ganham os botões
new MutationObserver(() => { decorarPaineis(); ajustarGrades(); }).observe(app, { childList: true, subtree: true });

/* ============ Início ============ */
function ultimo(serie) {
  if (!serie) return { data: null, valor: null };
  const n = serie.valores.length;
  return { data: serie.datas[n - 1], valor: serie.valores[n - 1] };
}
// bolinha "i" de memória de cálculo: abre uma caixinha flutuante com a conta; fecha ao clicar fora ou de novo
const MEMORIA_CALC = {};
function botaoCalc(k, titulo, html) {
  MEMORIA_CALC[k] = { titulo, html };
  return `<button type="button" class="info-criterio info-calc" data-calc="${k}" title="Memória de cálculo" aria-label="Memória de cálculo">i</button>`;
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest(".info-calc");
  if (!b) {
    if (!ev.target.closest(".caixa-calc")) { document.querySelectorAll(".caixa-calc").forEach((x) => x.remove()); document.querySelectorAll(".info-calc.ativo").forEach((x) => x.classList.remove("ativo")); }
    return;
  }
  ev.stopPropagation(); ev.preventDefault();
  const aberta = b.classList.contains("ativo");
  document.querySelectorAll(".caixa-calc").forEach((x) => x.remove()); document.querySelectorAll(".info-calc.ativo").forEach((x) => x.classList.remove("ativo"));
  if (aberta) return;
  const m = MEMORIA_CALC[b.dataset.calc]; if (!m) return;
  const caixa = document.createElement("div");
  caixa.className = "caixa-criterio caixa-calc";
  caixa.innerHTML = `<div class="caixa-titulo">${m.titulo}</div>${m.html}`;
  document.body.appendChild(caixa);
  const q = b.getBoundingClientRect(), w = caixa.offsetWidth;
  caixa.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, q.left + window.scrollX - w / 2 + 6))}px`;
  caixa.style.top = `${q.bottom + window.scrollY + 6}px`;
  b.classList.add("ativo");
}, true);
function cartao(rotulo, valor, det = "") {
  return `<div class="cartao"><div class="rotulo">${rotulo}</div><div class="valor">${valor}</div><div class="det">${det}</div></div>`;
}

// ---------- Rating interno da empresa (aba Rating) ----------
// 8 critérios, 100 pontos, sobre os últimos 12 meses (LTM) de cada trimestre; dívida sem arrendamentos (IFRS 16).
// Recalculado a cada ITR/DFP novo, porque usa as séries LTM do próprio JSON da empresa.
const CRITERIOS_RATING = [
  { k: "alav", nome: "Alavancagem (ativo / PL)", max: 10, fmt: "vezes",
    faixas: "≤ 1,5x: 10 · até 2x: 8 · até 3x: 6 · até 5x: 4 · > 5x: 2",
    pontos: (x) => (x == null ? 2 : x <= 1.5 ? 10 : x <= 2 ? 8 : x <= 3 ? 6 : x <= 5 ? 4 : 2) },
  { k: "dl_ebitda", nome: "Dívida líquida / EBITDA", max: 20, fmt: "vezes",
    faixas: "≤ 0x: 20 · até 0,75x: 16 · até 1,5x: 12 · até 2,25x: 8 · acima: 4",
    pontos: (x) => (x == null ? 4 : x <= 0 ? 20 : x <= 0.75 ? 16 : x <= 1.5 ? 12 : x <= 2.25 ? 8 : 4) },
  { k: "roic", nome: "ROIC", max: 10, fmt: "pct",
    faixas: "≥ 15%: 10 · ≥ 12,5%: 8 · ≥ 10%: 6 · ≥ 7,5%: 4 · abaixo: 2",
    pontos: (x) => (x == null ? 2 : x >= 0.15 ? 10 : x >= 0.125 ? 8 : x >= 0.1 ? 6 : x >= 0.075 ? 4 : 2) },
  { k: "m_ebitda", nome: "Margem EBITDA", max: 20, fmt: "pct",
    faixas: "≥ 25%: 20 · ≥ 17,5%: 16 · ≥ 12,5%: 12 · ≥ 7,5%: 8 · abaixo: 4",
    pontos: (x) => (x == null ? 4 : x >= 0.25 ? 20 : x >= 0.175 ? 16 : x >= 0.125 ? 12 : x >= 0.075 ? 8 : 4) },
  { k: "cobertura", nome: "Cobertura de juros (EBITDA / resultado financeiro)", max: 15, fmt: "vezes",
    faixas: "≥ 2,75x: 15 · ≥ 2,5x: 12 · ≥ 2,25x: 9 · ≥ 2x: 6 · abaixo: 3 (resultado financeiro positivo: 15)",
    pontos: (x) => (x == null ? 3 : x >= 2.75 ? 15 : x >= 2.5 ? 12 : x >= 2.25 ? 9 : x >= 2 ? 6 : 3) },
  { k: "liq_imediata", nome: "Liquidez imediata", max: 5, fmt: "vezes",
    faixas: "≥ 1x: 5 · ≥ 0,8x: 4 · ≥ 0,6x: 3 · ≥ 0,4x: 2 · abaixo: 1",
    pontos: (x) => (x == null ? 1 : x >= 1 ? 5 : x >= 0.8 ? 4 : x >= 0.6 ? 3 : x >= 0.4 ? 2 : 1) },
  { k: "liq_corrente", nome: "Liquidez corrente", max: 5, fmt: "vezes",
    faixas: "≥ 3x: 5 · ≥ 2x: 4 · ≥ 1,5x: 3 · ≥ 1x: 2 · abaixo: 1",
    pontos: (x) => (x == null ? 1 : x >= 3 ? 5 : x >= 2 ? 4 : x >= 1.5 ? 3 : x >= 1 ? 2 : 1) },
  { k: "escala", nome: "Escala (receita líquida LTM, R$ milhões)", max: 15, fmt: "milhoes",
    faixas: "≥ 8.000: 15 · ≥ 4.000: 12 · ≥ 2.000: 9 · ≥ 1.000: 6 · abaixo: 3",
    pontos: (x) => (x == null ? 3 : x >= 8000 ? 15 : x >= 4000 ? 12 : x >= 2000 ? 9 : x >= 1000 ? 6 : 3) },
];
// Explicação de cada critério (bolinha "i" na tabela de critérios do rating)
const EXPLICA_RATING = {
  alav: "Ativo total ÷ patrimônio líquido, no balanço da data. Quanto do ativo é financiado por capital de terceiros.",
  dl_ebitda: "Dívida líquida (empréstimos, financiamentos e debêntures, sem arrendamentos, menos caixa e aplicações) ÷ EBITDA dos últimos 12 meses.",
  roic: "EBIT dos últimos 12 meses × (1 − alíquota) ÷ (dívida líquida + patrimônio líquido). Alíquota: a efetiva de IR dos últimos 12 meses, se entre 0% e 60%; senão, a efetiva dos últimos 3 anos; senão, 34%. Com EBIT negativo, 0%.",
  m_ebitda: "EBITDA ÷ receita líquida, nos últimos 12 meses.",
  cobertura: "EBITDA ÷ resultado financeiro líquido (despesas menos receitas financeiras), nos últimos 12 meses. Resultado financeiro positivo recebe a nota máxima.",
  liq_imediata: "Caixa e aplicações financeiras ÷ passivo circulante.",
  liq_corrente: "Ativo circulante ÷ passivo circulante.",
  escala: "Receita líquida dos últimos 12 meses, em R$ milhões.",
};
const classeRating = (p) => (p >= 80 ? "CORP.1" : p >= 70 ? "CORP.2" : p >= 60 ? "CORP.3" : p >= 50 ? "CORP.4" : "CORP.5");
const CORES_RATING = { "CORP.1": COR.verde, "CORP.2": COR.ambar, "CORP.3": COR.ciano, "CORP.4": COR.roxo, "CORP.5": COR.vermelho };

// Indicadores e pontuação de cada data com LTM completo
function calcularRating(emp) {
  const L = emp.ltm;
  if (!L || !L.periodos || !L.periodos.length) return [];
  const S = L.series, g = (k, i) => (S[k] ? S[k][i] : null);
  return L.periodos.map((p, i) => {
    const pl = g("pl", i), ebitda = g("ebitda", i), rf = g("res_fin", i), pc = g("passivo_circ", i), dl = g("divida_liquida", i);
    const caixa = (g("caixa", i) || 0) + (g("aplicacoes", i) || 0);
    const v = {
      alav: pl > 0 && g("ativo_total", i) != null ? g("ativo_total", i) / pl : null,
      dl_ebitda: dl != null && ebitda > 0 ? dl / ebitda : null,
      roic: g("roic", i),
      m_ebitda: ebitda != null && g("receita", i) > 0 ? ebitda / g("receita", i) : null,
      cobertura: ebitda == null || rf == null ? null : rf >= 0 ? Infinity : ebitda / -rf,
      liq_imediata: pc > 0 ? caixa / pc : null,
      liq_corrente: pc > 0 && g("ativo_circ", i) != null ? g("ativo_circ", i) / pc : null,
      escala: g("receita", i) != null ? g("receita", i) / 1e6 : null,
    };
    const pts = Object.fromEntries(CRITERIOS_RATING.map((c) => [c.k, c.pontos(v[c.k])]));
    const total = Object.values(pts).reduce((a, b) => a + b, 0);
    return { data: p, v, pts, total, classe: classeRating(total) };
  }).filter((r) => g("receita", L.periodos.indexOf(r.data)) != null);
}

// Previsibilidade da receita: marcada à mão por empresa. Com o servidor local, a marcação é salva em site/config/previsibilidade.json
// (commit na branch); no site publicado, só leitura do mesmo arquivo.
const ROTULO_PREVIS = { previsivel: "Receita previsível", nao_previsivel: "Receita não previsível" };
async function lerPrevisibilidade() {
  try {
    const r = await fetch("/api/previsibilidade", { cache: "no-store" });
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) return { marcas: (await r.json()).marcas || {}, editavel: true };
  } catch (e) { /* sem servidor local */ }
  try {
    const r = await fetch("config/previsibilidade.json", { cache: "no-cache" });
    if (r.ok) return { marcas: await r.json(), editavel: false };
  } catch (e) { /* sem arquivo */ }
  return { marcas: {}, editavel: false };
}

let SUBABA_RATING = "rating";
async function desenharRating(emp) {
  const previs = await lerPrevisibilidade();
  const el = document.getElementById("aba-empresa");
  const hist = calcularRating(emp);
  if (!hist.length) { el.innerHTML = '<div class="painel"><p class="sub">Sem dados de 12 meses para calcular o rating.</p></div>'; return; }
  const rot = (d) => `${MESES[+d.slice(5, 7) - 1]}/${d.slice(2, 4)}`;
  const fmtR = (c, x) => (x == null ? "—" : x === Infinity ? "resultado fin. positivo" : c.fmt === "pct" ? pct(x) : c.fmt === "milhoes" ? `R$ ${num(x, 0)} mi` : vezes(x));
  const sub = SUBABAS_RATING.some(([k]) => k === SUBABA_RATING) ? SUBABA_RATING : "rating";
  const abas = `<div class="seletor seletor-editoria" id="subabas-rating" style="margin-bottom:12px">${SUBABAS_RATING.map(([k, n]) =>
    `<button data-k="${k}" class="${k === sub ? "ativo" : ""}">${n}</button>`).join("")}</div>`;
  const notaCalculo = `Últimos 12 meses (soma dos 4 trimestres) para as contas de resultado e balanço na data. Alavancagem = ativo total / PL.
    Dívida sem arrendamentos (IFRS 16). ROIC com a alíquota efetiva de IR. Cobertura de juros = EBITDA / resultado financeiro líquido.
    Indicador sem leitura (PL ou EBITDA negativo) recebe a menor nota do critério. Rating: ≥ 80 CORP.1 · ≥ 70 CORP.2 · ≥ 60 CORP.3 · ≥ 50 CORP.4 · abaixo CORP.5.
    Atualiza a cada ITR/DFP entregue à CVM.`;

  if (sub === "historico") {
    el.innerHTML = `${abas}<div class="grade grade-empilhada">
      <div class="painel"><h2>Histórico da pontuação</h2><div class="grafico" id="rating-hist"></div>
        <div class="nota">Pontuação de cada trimestre com 12 meses completos. Linhas pretas: limites de CORP.1 (80), CORP.2 (70), CORP.3 (60) e CORP.4 (50); abaixo de 50, CORP.5.</div></div>
      <div class="painel"><h2>Histórico por critério</h2><div class="rolagem"><table class="tabela"><tr><th style="text-align:left">LTM</th>
        ${CRITERIOS_RATING.map((c) => `<th>${c.nome.split(" (")[0]}</th>`).join("")}<th>Total</th><th>Rating</th></tr>
        ${[...hist].reverse().slice(0, 16).map((r) => `<tr><td style="text-align:left">${rot(r.data)}</td>
          ${CRITERIOS_RATING.map((c) => `<td title="${esc(fmtR(c, r.v[c.k]))}">${r.pts[c.k]}</td>`).join("")}
          <td><b>${num(r.total, 0)}</b></td><td style="color:${CORES_RATING[r.classe]}"><b>${r.classe}</b></td></tr>`).join("")}</table></div>
        <div class="nota">Pontos de cada critério; passe o mouse sobre o número para ver o indicador. Últimos 16 trimestres. ${notaCalculo}</div></div>
    </div>`;
    // Pontuação em barras verdes; limites de cada rating em linhas pretas tracejadas, com o nome à direita (fora da área do gráfico)
    const g = grafico(document.getElementById("rating-hist"), { rotulos: hist.map((r) => rot(r.data)), eixoEsq: "qtd", limitesEsq: [0, 100, 10], janela: 60,
      series: [{ nome: "Pontuação", valores: hist.map((r) => r.total), cor: COR.ambar }] });
    g.setOption({ grid: { right: 76 }, series: [{ markLine: { symbol: "none", silent: true,
      lineStyle: { type: "dashed", color: "#1A1A1A", width: 1.5 },
      label: { position: "end", distance: 8, color: "#1A1A1A", fontWeight: 700, fontSize: 11,
        formatter: (p) => ({ 80: "CORP.1", 70: "CORP.2", 60: "CORP.3", 50: "CORP.4" })[p.value] },
      data: [80, 70, 60, 50].map((y) => ({ yAxis: y })) } }] });
  } else {
    el.innerHTML = `${abas}<div id="rating-cartoes"></div>
      <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">Critérios</h2>
          <select class="filtro" id="rating-periodo" style="width:auto">${[...hist].reverse().map((r, i) => `<option value="${hist.length - 1 - i}">LTM ${rot(r.data)}</option>`).join("")}</select></div>
        <div class="rolagem" id="rating-quadro"></div>
        <div class="nota">${notaCalculo}</div></div>`;
    const quadro = (i) => {
      const r = hist[i], ant = i >= 4 ? hist[i - 4] : null;
      document.getElementById("rating-cartoes").innerHTML = `<div class="grade-cartoes" style="margin-bottom:14px">
        ${cartao("Rating", `<span style="color:${CORES_RATING[r.classe]}">${r.classe}</span>`, `LTM ${rot(r.data)} · CORP.1 (melhor) a CORP.5`)}
        ${cartao("Pontuação", `${num(r.total, 0)} / 100`, ant ? `um ano antes: ${num(ant.total, 0)} (${ant.classe})` : "")}
        ${cartao("Previsibilidade", previs.editavel
          ? `<select id="rating-previs" class="filtro" style="width:auto;font-size:13px;padding:3px 6px"><option value="">— marcar —</option>
              ${Object.entries(ROTULO_PREVIS).map(([k, n]) => `<option value="${k}" ${previs.marcas[emp.id] === k ? "selected" : ""}>${n}</option>`).join("")}</select>`
          : esc(ROTULO_PREVIS[previs.marcas[emp.id]] || "—"), "marcada à mão · não soma pontos")}
      </div>`;
      const centro = 'style="text-align:center;padding:9px 14px"';
      document.getElementById("rating-quadro").innerHTML = `<table class="tabela tabela-criterios"><thead><tr><th ${centro}>Critério</th><th ${centro}>Indicador</th>
        <th ${centro}>Pontos</th><th ${centro}>Máximo</th></tr></thead><tbody>
        ${CRITERIOS_RATING.map((c) => `<tr><td class="nome-criterio" ${centro}>${c.nome.split(" (")[0]}
            <button type="button" class="info-criterio" data-k="${c.k}" title="Ver como é calculado" aria-label="Explicação do critério">i</button></td>
            <td ${centro}>${fmtR(c, r.v[c.k])}</td><td ${centro}><b>${r.pts[c.k]}</b></td><td class="sub" ${centro}>${c.max}</td></tr>
`).join("")}
        <tr class="total-rating"><td ${centro}>Total</td><td ${centro}>${r.classe}</td><td ${centro}>${num(r.total, 0)}</td>
          <td ${centro}>100</td></tr></tbody></table>`;
    };
    // a marcação vale para a empresa (todos os períodos); com o servidor local, salva e faz o commit
    document.getElementById("rating-cartoes").addEventListener("change", async (ev) => {
      if (ev.target.id !== "rating-previs") return;
      const valor = ev.target.value || null;
      try {
        const r = await fetch("/api/previsibilidade", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticker: emp.id, valor }) });
        if (r.ok) previs.marcas = (await r.json()).marcas;
      } catch (e) { alert("Não foi possível salvar a marcação (servidor local desligado?)."); }
    });
    // bolinha "i" ao lado do critério: abre uma caixinha flutuante com o cálculo e a tabela de faixas; fecha ao clicar fora ou de novo
    const fecharCaixa = () => { document.querySelectorAll(".caixa-criterio").forEach((x) => x.remove()); document.querySelectorAll(".info-criterio.ativo").forEach((x) => x.classList.remove("ativo")); };
    document.getElementById("rating-quadro").addEventListener("click", (ev) => {
      const b = ev.target.closest(".info-criterio"); if (!b) return;
      ev.stopPropagation();
      const aberta = b.classList.contains("ativo");
      fecharCaixa();
      if (aberta) return;
      const c = CRITERIOS_RATING.find((x) => x.k === b.dataset.k);
      const faixas = c.faixas.split(" · ").map((f) => { const i = f.lastIndexOf(":"); return [f.slice(0, i), f.slice(i + 1).trim()]; });
      const caixa = document.createElement("div");
      caixa.className = "caixa-criterio";
      caixa.innerHTML = `<div class="caixa-titulo">${c.nome.split(" (")[0]}</div><p>${EXPLICA_RATING[c.k]}</p>
        <table class="tabela"><tr><th>Faixa</th><th>Pontos</th></tr>${faixas.map(([f, p]) => `<tr><td>${esc(f)}</td><td>${esc(p)}</td></tr>`).join("")}</table>`;
      document.body.appendChild(caixa);
      const r = b.getBoundingClientRect(), w = caixa.offsetWidth;
      caixa.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + window.scrollX - w / 2 + 6))}px`;
      caixa.style.top = `${r.bottom + window.scrollY + 6}px`;
      b.classList.add("ativo");
    });
    document.addEventListener("click", (ev) => { if (!ev.target.closest(".caixa-criterio")) fecharCaixa(); });
    const sel = document.getElementById("rating-periodo");
    sel.addEventListener("change", () => quadro(+sel.value));
    quadro(hist.length - 1);
  }
  document.getElementById("subabas-rating").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    SUBABA_RATING = b.dataset.k;
    graficos.splice(0).forEach((g) => g.dispose());
    desenharRating(emp);
  });
}
const SUBABAS_RATING = [["rating", "Rating"], ["historico", "Histórico"]];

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
// "Informações" (calendário de resultados, últimas divulgações e proventos) saiu das abas; notícias e fatos relevantes ficam em abas separadas
const ABAS_EMPRESAS = [["noticias", "Notícias"], ["fatos", "Fatos relevantes"], ["tabela", "Empresas não financeiras"], ["financeiras", "Instituições financeiras"]];

async function paginaEmpresas(aba) {
  if (!ABAS_EMPRESAS.some(([k]) => k === aba) && aba !== "informacoes") aba = "noticias";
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
  if (aba === "noticias") {
    app.innerHTML = `${cab}${abas}
    <div class="painel"><h2>Notícias das empresas</h2>${listaNoticias(citadas, 400)}
      <div class="nota">Manchetes de jornais e fontes oficiais que citam o ticker ou o nome de pregão de uma empresa da lista (etiqueta = empresa),
        da mais recente para a mais antiga, guardadas por até ${(noticias && noticias.dias) || 7} dias. Mesmas fontes da seção Notícias e agenda.</div></div>`;
    return;
  }
  if (aba === "fatos") {
    // documentos das empresas entregues à CVM: fatos relevantes, comunicados, avisos e resultados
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
  if (aba === "informacoes") {  // fora das abas (pedido de 11/11/2026); o endereço #/on/empresas/informacoes ainda abre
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
      <thead><tr><th style="text-align:center">Papel</th><th style="text-align:center">Empresa</th><th style="text-align:center">Setor</th></tr></thead><tbody></tbody></table></div></div>`;
  const corpo = app.querySelector("tbody");
  function desenhar(f = "") {
    const q = f.trim().toUpperCase();
    corpo.innerHTML = linhas.filter((e) => !q || e.nome.toUpperCase().includes(q) || e.tickers.some((t) => t.includes(q)) || (e.setor || "").toUpperCase().includes(q))
      .map((e) => `<tr class="clicavel" onclick="location.hash='#/on/empresa/${esc(e.id)}'">
        <td style="text-align:center">${esc(e.tickers.join(" / "))}</td><td style="text-align:center;white-space:normal">${esc(e.nome)}</td>
        <td class="sub" style="text-align:center;white-space:normal">${esc(e.setor || "—")}</td></tr>`).join("");
  }
  desenhar();
  document.getElementById("filtro").addEventListener("input", (ev) => desenhar(ev.target.value));
}

/* ============ Empresa ============ */
let VISAO = "trimestral";
let FC_SEL = new Set(["fco", "fci", "fcfin"]);  // fluxo de caixa: séries marcadas (dá para escolher mais de uma)
let RET_SEL = "roe";  // gráfico de retorno: ROE ou ROIC
let DIV_IFRS16 = false;
let ABA_EMPRESA = "negocio";
let NOTICIAS_CACHE = null;
const ABAS_EMPRESA = [["negocio", "Negócio"], ["rating", "Rating"], ["eventos", "Eventos e notícias"], ["cotacao", "Cotação"], ["resultados", "Resultados"], ["graficos", "Gráficos"], ["dividendos", "Dividendos"], ["ajustes", "Histórico de ajustes"]];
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
      ${cartao("ROIC", pct(L("roic")), `LTM · ${L("aliquota_roic") == null ? "alíquota —" : ({ 1: "alíquota efetiva 12m", 2: "alíquota efetiva 3 anos", 3: "alíquota nominal", 0: "EBIT negativo: alíquota" })[L("aliquota_regra")] || "alíquota"} ${L("aliquota_roic") != null ? pct(L("aliquota_roic"), 0) : ""}`)}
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
      // DRE e balanço resumidos com análise vertical (o painel de indicadores saiu; os indicadores ficam em Gráficos › Indicadores)
      document.getElementById("aba-empresa").innerHTML = `<div class="grade grade-empilhada">
        <div class="painel" data-info="dre_resumida"><h2>DRE · R$ milhões e análise vertical (% da receita)</h2><div class="rolagem" id="tab-dre"></div></div>
        <div class="painel" data-info="balanco_resumido"><h2>Balanço patrimonial · R$ milhões e análise vertical (% do ativo total)</h2><div class="rolagem" id="tab-bp"></div></div></div>`;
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
    rating: () => desenharRating(emp),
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

// Gráficos da empresa: sub-abas Resultado, Endividamento e Indicadores; um gráfico por linha, cada um com o seu botão
// Trimestral / Semestral / Anual. Nas barras em reais, a dica mostra o crescimento a/a e contra o período anterior (t/t ou s/s).
let SUBABA_GRAFICOS = "resultado";
const VISAO_GRAF = {};  // periodicidade escolhida em cada gráfico (fica enquanto a página está aberta)
const VISOES_GRAF = [["trimestral", "Trimestral"], ["semestral", "Semestral"], ["anual", "Anual"]];
const SUBABAS_GRAFICOS = [["resultado", "Resultado"], ["endividamento", "Endividamento"], ["indicadores", "Indicadores"]];
// Modelo Fleuriet: tipo de estrutura financeira pelo sinal de CG, NCG e ST
function tipoFleuriet(cg, ncg, st) {
  if ([cg, ncg, st].some((x) => x == null)) return ["—", ""];
  const s = `${cg >= 0 ? "+" : "-"}${ncg >= 0 ? "+" : "-"}${st >= 0 ? "+" : "-"}`;
  return { "+-+": ["I · Excelente", "positivo"], "+++": ["II · Sólida", "positivo"], "++-": ["III · Insatisfatória", "negativo"],
    "-+-": ["IV · Péssima", "negativo"], "---": ["V · Muito ruim", "negativo"], "--+": ["VI · Alto risco", "negativo"] }[s] || ["—", ""];
}

function desenharGraficosEmpresa(emp) {
  const area = document.getElementById("graficos-empresa");
  const global = document.getElementById("visao");  // botão geral antigo (página das empresas do exterior): agora cada gráfico tem o seu
  if (global) global.remove();
  graficos.splice(0).forEach((g) => g.dispose());
  const mesFim = emp.mes_fim_exercicio || 12;
  const vazio = (n) => Array(n).fill(null);
  const serieDe = (S, k, n) => S[k] || vazio(n);
  const soma = (a, b) => a.map((x, i) => (x == null && b[i] == null ? null : (x || 0) + (b[i] || 0)));
  // Margens em escala fixa de 0 a 100% (abaixo de 0 só quando há margem negativa; acima de 100% só se passar disso)
  const escalaMargem = (...ss) => {
    const v = ss.flat().filter((x) => x != null && isFinite(x));
    return [Math.min(0, Math.floor(Math.min(...v, 0) * 10) / 10), Math.max(1, Math.ceil(Math.max(...v, 0) * 10) / 10), 0.1];  // linhas de 10 em 10%
  };

  // Cada gráfico: [id, título, info, monta(S, n, visao) -> opções do grafico(), extra?]
  const G = {
    resultado: [
      ["receita", "Receita líquida", (S, n) => ({ series: [{ nome: "Receita", valores: serieDe(S, "receita", n), cor: COR.azul }] })],
      ["bruto", "Lucro bruto e margem bruta", (S, n) => ({ eixoDir: "pct", limitesDir: escalaMargem(serieDe(S, "m_bruta", n)), series: [{ nome: "Lucro bruto", valores: serieDe(S, "lucro_bruto", n), cor: COR.azul },
        { nome: "Margem bruta", valores: serieDe(S, "m_bruta", n), tipo: "line", eixo: "dir", cor: COR.ambar }] })],
      ["ebitda", "EBITDA e margem EBITDA", (S, n) => ({ eixoDir: "pct", limitesDir: escalaMargem(serieDe(S, "m_ebitda", n)), series: [{ nome: "EBITDA", valores: serieDe(S, "ebitda", n), cor: COR.azul },
        { nome: "Margem EBITDA", valores: serieDe(S, "m_ebitda", n), tipo: "line", eixo: "dir", cor: COR.ambar }] })],
      ["ebit", "EBIT e margem EBIT", (S, n) => ({ eixoDir: "pct", limitesDir: escalaMargem(serieDe(S, "m_ebit", n)), series: [{ nome: "EBIT", valores: serieDe(S, "ebit", n), cor: COR.azul },
        { nome: "Margem EBIT", valores: serieDe(S, "m_ebit", n), tipo: "line", eixo: "dir", cor: COR.ambar }] })],
      ["lucro", "Lucro líquido e margem líquida", (S, n) => ({ eixoDir: "pct", limitesDir: escalaMargem(serieDe(S, "m_liquida", n)), series: [{ nome: "Lucro líquido", valores: serieDe(S, "lucro_liquido", n), cor: COR.verde },
        { nome: "Margem líquida", valores: serieDe(S, "m_liquida", n), tipo: "line", eixo: "dir", cor: COR.ambar }] })],
      ["fin", "Resultado financeiro", (S, n) => ({ series: [{ nome: "Receitas financeiras", valores: serieDe(S, "rec_fin", n), cor: COR.verde, pilha: "fin" },
        { nome: "Despesas financeiras", valores: serieDe(S, "desp_fin", n), cor: COR.vermelho, pilha: "fin" },
        { nome: "Resultado financeiro", valores: serieDe(S, "res_fin", n), tipo: "line", cor: COR.ambar }] })],
      ["retorno", "Retorno (LTM)", (S, n, visao, v) => {
        // fluxos dos últimos 12 meses na data de cada período (o LTM da mesma data); saldos do próprio período
        const L = emp.ltm || { periodos: [], series: {} }, pos = Object.fromEntries(L.periodos.map((p, i) => [p, i]));
        const ltm = (k) => v.periodos.map((p) => (pos[p] != null && L.series[k] ? L.series[k][pos[p]] : null));
        if (RET_SEL === "roic") {
          const ebit = ltm("ebit"), aliq = serieDe(S, "aliquota_roic", n);
          const nopat = ebit.map((x, i) => (x == null || aliq[i] == null ? null : x * (1 - aliq[i])));
          const capital = soma(serieDe(S, "divida_liquida", n), serieDe(S, "pl", n));
          return { eixoDir: "pct", series: [{ nome: "NOPAT (LTM)", valores: nopat, cor: COR.ambar }, { nome: "Capital investido", valores: capital, cor: COR.roxo },
            { nome: "ROIC", valores: serieDe(S, "roic", n), tipo: "line", eixo: "dir", cor: COR.azul }] };
        }
        return { eixoDir: "pct", series: [{ nome: "Lucro líquido (LTM)", valores: ltm("lucro_liquido"), cor: COR.ambar }, { nome: "Patrimônio líquido", valores: serieDe(S, "pl", n), cor: COR.roxo },
          { nome: "ROE", valores: serieDe(S, "roe", n), tipo: "line", eixo: "dir", cor: COR.azul }] };
      }, { seletor: () => `<div class="seletor" data-extra="retorno">${[["roe", "ROE"], ["roic", "ROIC"]].map(([k, r]) => `<button data-k="${k}" class="${k === RET_SEL ? "ativo" : ""}">${r}</button>`).join("")}</div>`,
        aoEscolher: (k) => { RET_SEL = k; },
        nota: "ROE = lucro líquido dos últimos 12 meses ÷ patrimônio líquido. ROIC = NOPAT ÷ capital investido, com NOPAT = EBIT dos últimos 12 meses × (1 − alíquota de IR) e capital investido = dívida líquida + patrimônio líquido. Barras no eixo da esquerda (R$), retorno em linha no eixo da direita (%).",
        semCresc: true }],
      ["fc", "Fluxo de caixa (DFC)", (S, n) => {
        const fco = serieDe(S, "fco", n), fci = serieDe(S, "fci", n), fcfin = serieDe(S, "fcfin", n);
        const somaFc = fco.map((x, i) => (x == null && fci[i] == null && fcfin[i] == null ? null : (x || 0) + (fci[i] || 0) + (fcfin[i] || 0)));
        const s = { fco: { nome: "FCO", valores: fco, cor: COR.azul }, fci: { nome: "FCI", valores: fci, cor: COR.vermelho },
          fcfin: { nome: "FCFi", valores: fcfin, cor: COR.roxo }, soma: { nome: "Soma (FCO+FCI+FCFi)", valores: somaFc, cor: COR.verde } };
        return { series: ["fco", "fci", "fcfin", "soma"].filter((k) => FC_SEL.has(k)).map((k) => s[k]) };
      }, { seletor: () => `<div class="seletor" data-extra="fc">${OPCOES_FC.map(([k, r]) => `<button data-k="${k}" class="${(k === "todos" ? ["fco", "fci", "fcfin"].every((x) => FC_SEL.has(x)) && FC_SEL.size === 3 : FC_SEL.has(k)) ? "ativo" : ""}">${r}</button>`).join("")}</div>`,
        // cada botão liga ou desliga a sua série (fica pelo menos uma); "Todos" volta para FCO + FCI + FCFi
        aoEscolher: (k) => {
          if (k === "todos") FC_SEL = new Set(["fco", "fci", "fcfin"]);
          else if (FC_SEL.has(k)) { if (FC_SEL.size > 1) FC_SEL.delete(k); }
          else FC_SEL.add(k);
        },
        ativos: (k) => (k === "todos" ? ["fco", "fci", "fcfin"].every((x) => FC_SEL.has(x)) && FC_SEL.size === 3 : FC_SEL.has(k)),
        nota: "FCO = operacional · FCI = investimento · FCFi = financiamento · Soma = FCO + FCI + FCFi (variação do caixa, antes da variação cambial)." }],
      ["fcoaberto", "FCO: geração das operações x capital de giro", (S, n) => ({ series: [
        { nome: "Caixa gerado nas operações", valores: serieDe(S, "fco_oper", n), cor: COR.verde, pilha: "fco" },
        { nome: "Variações de ativos e passivos", valores: serieDe(S, "fco_var", n), cor: COR.vermelho, pilha: "fco" },
        { nome: "Outros", valores: serieDe(S, "fco_outros", n), cor: COR.roxo, pilha: "fco" },
        { nome: "FCO", valores: serieDe(S, "fco", n), tipo: "line", cor: COR.azul }] }),
        { nota: "DFC pelo método indireto. Caixa gerado nas operações = lucro líquido + itens sem efeito caixa (depreciação, provisões, juros apropriados, equivalência etc.). Variações de ativos e passivos = capital de giro (clientes, estoques, fornecedores, impostos etc.): negativo = o giro consumiu caixa. Outros = linhas que a empresa lança à parte no FCO (em geral IR e juros pagos; em locadoras, a compra de carros e máquinas para alugar). FCO = soma das três." }],
    ],
    endividamento: [
      ["div", "Endividamento", (S, n) => {
        const com = DIV_IFRS16 && S.divida_bruta_ifrs16;
        return { eixoDir: "vezes", series: [
          { nome: "Dívida bruta (empréstimos)", valores: serieDe(S, "divida_bruta", n), cor: COR.vermelho, pilha: "divida" },
          ...(com ? [{ nome: "Arrendamentos (IFRS 16)", valores: serieDe(S, "arrendamentos", n), cor: COR.roxo, pilha: "divida" }] : []),
          { nome: "Caixa + aplicações", valores: soma(serieDe(S, "caixa", n), serieDe(S, "aplicacoes", n)), cor: COR.verde },
          { nome: com ? "Dívida líquida c/ arrend." : "Dívida líquida", valores: serieDe(S, com ? "divida_liquida_ifrs16" : "divida_liquida", n), cor: COR.azul },
          { nome: com ? "Dív. líq./EBITDA c/ arrend." : "Dív. líq./EBITDA", valores: serieDe(S, com ? "dl_ebitda_ifrs16" : "dl_ebitda", n), tipo: "line", eixo: "dir", cor: COR.ambar }] };
      }, { seletor: () => `<div class="seletor" data-extra="div"><button data-k="sem" class="${DIV_IFRS16 ? "" : "ativo"}">Sem IFRS 16</button>
          <button data-k="com" class="${DIV_IFRS16 ? "ativo" : ""}">+ Arrendamentos (IFRS 16)</button></div>`,
        aoEscolher: (k) => { DIV_IFRS16 = k === "com"; },
        nota: "Sem IFRS 16: empréstimos, financiamentos e debêntures. Com IFRS 16: soma os passivos de arrendamento (aluguéis, frota, aeronaves) identificados no balanço. Dív. líq./EBITDA usa o EBITDA dos últimos 12 meses." }],
      ["prazo", "Dívida bruta por prazo (curto e longo prazo)", (S, n) => ({ series: [
        { nome: "Longo prazo", valores: serieDe(S, "emprest_lp", n), cor: COR.azul, pilha: "p" },  // embaixo
        { nome: "Curto prazo", valores: serieDe(S, "emprest_cp", n), cor: COR.vermelho, pilha: "p" }] }),  // em cima
        { nota: "Empréstimos, financiamentos e debêntures do passivo circulante (vence em até 12 meses) e não circulante, como no balanço (inclui arrendamentos quando a empresa os classifica nessa conta)." }],
      ["alav", "Alavancagem: dívida líquida / EBITDA e EBIT", (S, n) => {
        const c = DIV_IFRS16 && S.divida_liquida_ifrs16 ? "_ifrs16" : "", r = c ? " c/ arrend." : "";
        return { eixoEsq: "vezes", limitesEsq: [-5, 5, 1], series: [  // eixo fixo de -5x a 5x, de 1 em 1
          { nome: `Dív. líq./EBITDA${r}`, valores: serieDe(S, `dl_ebitda${c}`, n), tipo: "line", cor: COR.ambar },
          { nome: `Dív. líq./EBIT${r}`, valores: serieDe(S, `dl_ebit${c}`, n), tipo: "line", cor: COR.vermelho }] };
      }, { seletor: () => `<div class="seletor" data-extra="alav"><button data-k="sem" class="${DIV_IFRS16 ? "" : "ativo"}">Sem IFRS 16</button>
          <button data-k="com" class="${DIV_IFRS16 ? "ativo" : ""}">+ Arrendamentos (IFRS 16)</button></div>`,
        aoEscolher: (k) => { DIV_IFRS16 = k === "com"; },
        nota: "Sem IFRS 16: dívida de empréstimos, financiamentos e debêntures; com IFRS 16: soma os arrendamentos. EBITDA e EBIT dos últimos 12 meses. Valor negativo = caixa líquido; sem valor quando o denominador é negativo. Eixo fixo de −5x a 5x (o valor exato aparece ao passar o mouse).", semCresc: true }],
      ["alavpl", "Alavancagem: dívida líquida / PL e capital total", (S, n) => {
        const c = DIV_IFRS16 && S.divida_liquida_ifrs16 ? "_ifrs16" : "", r = c ? " c/ arrend." : "";
        return { eixoEsq: "vezes", eixoDir: "pct", series: [
          { nome: `Dív. líq./PL${r}`, valores: serieDe(S, `dl_pl${c}`, n), tipo: "line", cor: COR.azul },
          { nome: `Dív. líq./capital total${r} (eixo dir.)`, valores: serieDe(S, `dl_capital${c}`, n), tipo: "line", eixo: "dir", cor: COR.roxo }] };
      }, { seletor: () => `<div class="seletor" data-extra="alavpl"><button data-k="sem" class="${DIV_IFRS16 ? "" : "ativo"}">Sem IFRS 16</button>
          <button data-k="com" class="${DIV_IFRS16 ? "ativo" : ""}">+ Arrendamentos (IFRS 16)</button></div>`,
        aoEscolher: (k) => { DIV_IFRS16 = k === "com"; },
        nota: "Capital total = dívida líquida + patrimônio líquido. Valor negativo = caixa líquido; sem valor quando o PL é negativo.", semCresc: true }],
      ["cobertura", "Índice de cobertura de juros", (S, n) => ({ eixoEsq: "vezes", series: [
        { nome: "EBITDA / despesa financeira", valores: serieDe(S, "cobertura_juros_ebitda", n), tipo: "line", cor: COR.azul },
        { nome: "EBIT / despesa financeira", valores: serieDe(S, "cobertura_juros", n), tipo: "line", cor: COR.ambar }] }),
        { nota: "Quantas vezes o resultado operacional dos últimos 12 meses cobre a despesa financeira do mesmo período (quanto maior, mais folga).", semCresc: true }],
    ],
    indicadores: [
      ["liquidez", "Liquidez", (S, n) => ({ eixoEsq: "vezes", series: [
        { nome: "Imediata", valores: serieDe(S, "liquidez_imediata", n), tipo: "line", cor: COR.verde },
        { nome: "Seca", valores: serieDe(S, "liquidez_seca", n), tipo: "line", cor: COR.azul },
        { nome: "Corrente", valores: serieDe(S, "liquidez_corrente", n), tipo: "line", cor: COR.ambar }] }),
        { nota: "Imediata = (caixa + aplicações) / passivo circulante · Seca = (ativo circulante − estoques) / passivo circulante · Corrente = ativo circulante / passivo circulante.", semCresc: true }],
      ["margens", "Margens", (S, n) => ({ eixoEsq: "pct", limitesEsq: escalaMargem(serieDe(S, "m_bruta", n), serieDe(S, "m_ebitda", n), serieDe(S, "m_ebit", n), serieDe(S, "m_liquida", n)), series: [
        { nome: "Margem bruta", valores: serieDe(S, "m_bruta", n), tipo: "line", cor: COR.azul },
        { nome: "Margem EBITDA", valores: serieDe(S, "m_ebitda", n), tipo: "line", cor: COR.roxo },
        { nome: "Margem operacional (EBIT)", valores: serieDe(S, "m_ebit", n), tipo: "line", cor: COR.ambar },
        { nome: "Margem líquida", valores: serieDe(S, "m_liquida", n), tipo: "line", cor: COR.verde }] }), { semCresc: true }],
      ["conversao", "Conversão de caixa", (S, n) => ({ eixoEsq: "pct", series: [
        { nome: "FCO / EBITDA", valores: serieDe(S, "conv_caixa", n), tipo: "line", cor: COR.azul },
        { nome: "FCF / lucro líquido", valores: serieDe(S, "conv_lucro", n), tipo: "line", cor: COR.verde }] }),
        { nota: "Últimos 12 meses. FCO / EBITDA = quanto do EBITDA virou caixa operacional · FCF / lucro líquido = fluxo de caixa livre (FCO − capex) sobre o lucro. Sem valor quando o denominador é negativo.", semCresc: true }],
      ["capex", "Capex", (S, n) => ({ eixoEsq: "vezes", eixoDir: "pct", series: [
        { nome: "Capex / D&A", valores: serieDe(S, "capex_da", n), tipo: "line", cor: COR.azul },
        { nome: "Capex / receita (eixo dir.)", valores: serieDe(S, "capex_receita", n), tipo: "line", eixo: "dir", cor: COR.ambar }] }),
        { nota: "Capex / D&A acima de 1x = a empresa investe mais do que a depreciação (expansão); abaixo = só repõe ou encolhe a base de ativos. Do próprio período.", semCresc: true }],
      ["giro", "Capital de giro: prazos médios e ciclo financeiro (dias)", (S, n) => ({ eixoEsq: "dias", series: [
        { nome: "PME (estoques)", valores: serieDe(S, "pme", n), cor: COR.azul },
        { nome: "PMR (recebimento)", valores: serieDe(S, "pmr", n), cor: COR.verde },
        { nome: "PMP (pagamento)", valores: serieDe(S, "pmp", n), cor: COR.vermelho },
        { nome: "Ciclo financeiro", valores: serieDe(S, "ciclo_fin", n), tipo: "line", cor: COR.ambar }] }),
        { nota: "PME = estoques / custo dos produtos vendidos × dias · PMR = contas a receber / receita × dias · PMP = fornecedores / custo × dias, com os dias do período (91 no trimestre, 182 no semestre, 365 no ano). Ciclo financeiro = PME + PMR − PMP.", semCresc: true }],
      ["ncg", "NCG, CG e saldo de tesouraria (ST)", (S, n) => ({ series: [
        { nome: "NCG", valores: serieDe(S, "ncg", n), cor: COR.vermelho },
        { nome: "CG", valores: serieDe(S, "cg", n), cor: COR.azul },
        { nome: "ST", valores: serieDe(S, "st", n), cor: COR.verde }] }),
        { nota: "Modelo Fleuriet. NCG (necessidade de capital de giro) = ativo circulante operacional (sem caixa e aplicações) − passivo circulante operacional (sem empréstimos). CG (capital de giro) = ativo circulante − passivo circulante. ST = CG − NCG." }],
      ["tesoura", "Efeito tesoura (Fleuriet)", (S, n) => ({ series: [
        { nome: "Saldo de tesouraria (ST)", valores: serieDe(S, "st", n), cor: COR.verde },
        { nome: "NCG", valores: serieDe(S, "ncg", n), tipo: "line", cor: COR.vermelho },
        { nome: "CG", valores: serieDe(S, "cg", n), tipo: "line", cor: COR.azul }] }),
        { tabela: true, nota: "Efeito tesoura: a NCG cresce mais rápido que o CG e o saldo de tesouraria fica cada vez mais negativo, ou seja, a empresa financia o giro com dívida de curto prazo. Tipos de estrutura (sinal de CG, NCG e ST): I Excelente (+ − +), II Sólida (+ + +), III Insatisfatória (+ + −), IV Péssima (− + −), V Muito ruim (− − −), VI Alto risco (− − +)." }],
    ],
  };

  const aba = G[SUBABA_GRAFICOS] ? SUBABA_GRAFICOS : "resultado";
  const lista = G[aba];
  area.className = "grade grade-empilhada";
  area.innerHTML = `<div class="seletor seletor-editoria" id="subabas-graf" style="margin-bottom:4px">${SUBABAS_GRAFICOS.map(([k, n]) =>
      `<button data-k="${k}" class="${k === aba ? "ativo" : ""}">${n}</button>`).join("")}</div>`
    + lista.map(([id, titulo, , extra = {}]) => `<div class="painel" data-info="${INFO_EMPRESA[titulo] || (id === "fc" ? "fluxo_caixa" : id === "div" ? "endividamento" : "")}">
      <div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">${titulo}</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${extra.seletor ? extra.seletor() : ""}
        <div class="seletor" data-visao="${id}">${VISOES_GRAF.map(([v, r]) => `<button data-v="${v}" class="${v === (VISAO_GRAF[id] || "trimestral") ? "ativo" : ""}">${r}</button>`).join("")}</div></div></div>
      <div class="grafico" id="ge-${id}"></div>${extra.tabela ? `<div class="rolagem" id="ge-${id}-tab" style="margin-top:10px"></div>` : ""}
      ${extra.nota ? `<div class="nota">${extra.nota}</div>` : ""}</div>`).join("");

  // Visão anual: anos fechados + o LTM (soma dos últimos 4 trimestres das contas da DRE e do fluxo de caixa; balanço na data) como último ponto,
  // quando o último trimestre é posterior ao último ano fechado. O a/a do LTM compara com o LTM de um ano antes (guardado no próprio array).
  const anualComLtm = () => {
    const a = emp.anual, l = emp.ltm;
    if (!a || !l || !l.periodos || !l.periodos.length) return a;
    const nl = l.periodos.length - 1, ult = l.periodos[nl];
    if (a.periodos.length && ult <= a.periodos[a.periodos.length - 1]) return a;
    const umAnoAntes = l.periodos.indexOf(`${+ult.slice(0, 4) - 1}${ult.slice(4, 7)}`) >= 0 ? l.periodos.indexOf(`${+ult.slice(0, 4) - 1}${ult.slice(4, 7)}`)
      : l.periodos.findIndex((p) => p.slice(0, 7) === `${+ult.slice(0, 4) - 1}${ult.slice(4, 7)}`);
    const series = {};
    Object.keys(l.series).forEach((k) => {
      const arr = [...(a.series[k] || a.periodos.map(() => null)), l.series[k][nl]];
      arr.ltmAnoAnterior = umAnoAntes >= 0 ? l.series[k][umAnoAntes] : null;
      series[k] = arr;
    });
    return { periodos: [...a.periodos, ult], series, ltm: true };
  };
  const inst = {};
  const desenhar = (id) => {
    const [, , monta, extra = {}] = lista.find((d) => d[0] === id);
    const visao = VISAO_GRAF[id] || "trimestral", v = visao === "anual" ? anualComLtm() : emp[visao];
    if (inst[id]) { inst[id].dispose(); graficos.splice(graficos.indexOf(inst[id]), 1); }
    const el = document.getElementById(`ge-${id}`);
    if (!v || !v.periodos || !v.periodos.length) { el.innerHTML = '<p class="sub">Sem dados nesta periodicidade.</p>'; inst[id] = null; return; }
    const n = v.periodos.length, rot = v.periodos.map((p, i) => (v.ltm && i === n - 1 ? `LTM ${MESES[+p.slice(5, 7) - 1]}/${p.slice(2, 4)}` : rotuloPeriodo(p, visao, mesFim)));
    const op = monta(v.series, n, visao, v);
    inst[id] = grafico(el, { rotulos: rot, janela: { trimestral: 16, semestral: 12, anual: 10 }[visao], ...op,
      crescimento: extra.semCresc ? null : { trimestral: 4, semestral: 2, anual: 1 }[visao] });
    if (extra.tabela) {
      const S = v.series, cg = serieDe(S, "cg", n), ncg = serieDe(S, "ncg", n), st = serieDe(S, "st", n), rec = serieDe(S, "receita", n);
      const idx = rot.map((_, i) => i).filter((i) => cg[i] != null || ncg[i] != null).slice(-12).reverse();
      document.getElementById(`ge-${id}-tab`).innerHTML = idx.length ? `<table class="tabela"><tr><th style="text-align:left">Período</th><th>CG</th><th>NCG</th>
        <th>ST</th><th>ST / NCG</th><th>NCG / receita</th><th style="text-align:left">Estrutura (Fleuriet)</th></tr>
        ${idx.map((i) => { const [t, c] = tipoFleuriet(cg[i], ncg[i], st[i]);
          return `<tr><td style="text-align:left">${rot[i]}</td><td>${reais(cg[i])}</td><td>${reais(ncg[i])}</td><td class="${classeSinal(st[i])}">${reais(st[i])}</td>
            <td>${ncg[i] > 0 && st[i] != null ? pct(st[i] / ncg[i], 0) : "—"}</td>
            <td>${rec[i] > 0 && ncg[i] != null ? pct(ncg[i] / (rec[i] * ({ trimestral: 4, semestral: 2 }[visao] || 1)), 0) : "—"}</td>
            <td style="text-align:left" class="${c}">${t}</td></tr>`; }).join("")}</table>
        <div class="sub" style="margin-top:4px">NCG / receita usa a receita anualizada do período. ST / NCG negativo e caindo ao longo do tempo é o sinal do efeito tesoura.</div>`
        : '<p class="sub">Sem dados de balanço para o modelo Fleuriet.</p>';
    }
  };
  lista.forEach(([id]) => desenhar(id));

  area.querySelectorAll("[data-visao]").forEach((sel) => sel.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    VISAO_GRAF[sel.dataset.visao] = b.dataset.v;
    sel.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", x === b));
    desenhar(sel.dataset.visao);
  }));
  area.querySelectorAll("[data-extra]").forEach((sel) => sel.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    const id = sel.dataset.extra, extra = lista.find((d) => d[0] === id)[3];
    extra.aoEscolher(b.dataset.k);
    // Sem/com IFRS 16 vale para todos os gráficos de dívida da página (Endividamento e Alavancagem)
    const alvos = ["sem", "com"].includes(b.dataset.k) ? [...area.querySelectorAll("[data-extra]")].filter((s) => s.querySelector('[data-k="com"]')) : [sel];
    alvos.forEach((s) => { s.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", extra.ativos ? extra.ativos(x.dataset.k) : x.dataset.k === b.dataset.k)); desenhar(s.dataset.extra); });
  }));
  document.getElementById("subabas-graf").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    SUBABA_GRAFICOS = b.dataset.k;
    desenharGraficosEmpresa(emp);
  });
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
let JANELA_MACRO = 10;
const SUBS_MACRO = [["atividade", "Atividade"], ["inflacao", "Inflação"], ["expectativas", "Expectativas (Focus)"], ["monetaria", "Política monetária"], ["fiscal", "Política fiscal"], ["credito", "Crédito"], ["cambio", "Câmbio"], ["externo", "Setor externo"]];
const SUBS_CREDITO = [["total", "Total"], ["pj", "Pessoa jurídica"], ["pf", "Pessoa física"]];
let ABA_CREDITO = "total";
const SUBS_FISCAL = [["arrecadacao", "Arrecadação"], ["despesas", "Despesas"], ["endividamento", "Endividamento"]];
let ABA_FISCAL = "arrecadacao";
const SUBS_JUROS_OFF = [["mundo", "Mundo"], ["eua", "EUA"], ["euro", "Zona do Euro"], ["china", "China"]];
let ABA_JUROS_OFF = "mundo";
const GRUPOS_ATIVOS = { desenvolvidos: true, emergentes: true, mundo: true };  // Macro > Global
const GRUPOS_JUROS = { desenvolvidos: true, emergentes: true };  // Juros > Mundo  // botões liga/desliga Desenvolvidos / Em desenvolvimento
const NOMES_FOCUS = { selic: "Selic fim de ano (% a.a.)", ipca: "IPCA (%)", pib: "PIB (%)", cambio: "Câmbio fim de ano (R$/US$)" };
const ESCOLHA_GRAFICO = {};  // opção escolhida em cada gráfico com botões (fica ao trocar de janela)
const NUCLEOS = [["nucleo_ex0", "EX0", COR.azul], ["nucleo_ex2", "EX2", COR.cinza], ["nucleo_ex3", "EX3", COR.roxo],
  ["nucleo_ms", "MS", COR.ciano], ["nucleo_dp", "DP", COR.verde], ["nucleo_p55", "P55", "#C3E29B"]];

async function paginaMacro(sub) {
  if (!SUBS_MACRO.some(([k]) => k === sub)) sub = SUBS_MACRO[0][0];
  const [macro, cred, ext, fis] = await Promise.all([dados("dados/macro.json"), sub === "credito" ? dados("dados/credito.json").catch(() => null) : null,
    sub === "externo" ? dados("dados/setor_externo.json").catch(() => null) : null,
    sub === "fiscal" ? dados("dados/fiscal.json").catch(() => null) : null]);
  // Setor externo: séries do BC e do Comex Stat entram no mesmo dicionário (prefixo cx_ para o Comex); valores em US$
  const S = { ...macro.series, ...((cred && cred.series) || {}), ...((fis && fis.series) || {}), ...((ext && ext.bc) || {}),
    ...(ext && ext.comex ? { cx_exportacoes: ext.comex.exportacoes, cx_importacoes: ext.comex.importacoes } : {}) }, F = macro.focus;
  if (sub === "externo") MOEDA = "US$";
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
    // Política fiscal: cartões da aba interna; no Endividamento, NFSP com sinal invertido (resultado: superávit positivo)
    fiscal: ABA_FISCAL !== "endividamento" ? cartoesFiscal(S, u, mes) : [cartao("Dívida bruta (DBGG)", pctPronto(u("dbgg").valor, 1), `% do PIB · ${mes("dbgg")}`),
      cartao("Dívida líquida (DLSP)", pctPronto(u("dlsp").valor, 1), `% do PIB · ${mes("dlsp")}`),
      cartao("Resultado primário 12m", pctPronto(u("nfsp_primario").valor == null ? null : -u("nfsp_primario").valor, 2), `% do PIB · setor público consolidado`),
      cartao("Juros nominais 12m", pctPronto(u("nfsp_juros").valor, 2), "% do PIB"),
      cartao("Resultado nominal 12m", pctPronto(u("nfsp_nominal").valor == null ? null : -u("nfsp_nominal").valor, 2), "% do PIB"),
      cartao("Dívida federal pós-fixada (Selic)", pctPronto(u("dmf_selic").valor, 1), `do estoque · ${mes("dmf_selic")}`),
      cartao("Dívida Pública Federal em mercado", u("dpf_total").valor != null ? reais(u("dpf_total").valor * 1e6) : "—", `Tesouro · ${mes("dpf_total")}`),
      cartao("DPF que vence em 12 meses", pctPronto(u("dpf_vence_12m").valor, 1), `do estoque · ${mes("dpf_vence_12m")}`)],
    credito: cred ? cartoesCredito(S, u, mes) : [],
    externo: ext ? cartoesExterno(S, u, mes) : [],
    expectativas: [cartao(`IPCA ${new Date().getFullYear()}`, pctPronto(focusAno("ipca")), "mediana Focus"), cartao(`Selic fim de ${new Date().getFullYear()}`, pctPronto(focusAno("selic")), "mediana Focus"),
      cartao(`Câmbio fim de ${new Date().getFullYear()}`, focusAno("cambio") ? `R$ ${num(focusAno("cambio"), 2)}` : "—", "mediana Focus"), cartao(`PIB ${new Date().getFullYear()}`, pctPronto(focusAno("pib")), "mediana Focus")],
  }[sub];
  app.innerHTML = `
    <div class="cabecalho"><div><h1>Macro</h1><div class="sub">Banco Central (SGS, Estatísticas Fiscais, de Crédito e do Setor Externo), Tesouro Nacional (RTN, Dívida Pública, SICONFI), Receita Federal, IBGE, FGV, Comex Stat e boletim Focus · atualizado em ${dataBR(macro.gerado_em)} · botões = janela inicial; use a roda do mouse ou a barra para ver mais</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${sub === "expectativas" ? "" : `<div class="seletor" id="janela">${[[1, "1A"], [5, "5A"], [10, "10A"], [99, "Máx"]].map(([a, r]) => `<button data-a="${a}" class="${a === JANELA_MACRO ? "ativo" : ""}">${r}</button>`).join("")}</div>`}
        <a class="botao" href="downloads/macro.xlsx" download>Baixar planilha de Macro</a></div></div>
    <div class="abas">${SUBS_MACRO.map(([k, n]) => `<a href="#/on/macro/${k}" class="${k === sub ? "ativo" : ""}">${n}</a>`).join("")}</div>
    ${sub === "credito" ? `<div class="seletor seletor-editoria" id="sub-credito" style="margin:-4px 0 12px">${SUBS_CREDITO.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_CREDITO ? "ativo" : ""}">${n}</button>`).join("")}</div>
      ${cred ? "" : `<p class="sub">Estatísticas de crédito indisponíveis no momento.</p>`}` : ""}
    ${sub === "fiscal" ? `<div class="seletor seletor-editoria" id="sub-fiscal" style="margin:-4px 0 12px">${SUBS_FISCAL.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_FISCAL ? "ativo" : ""}">${n}</button>`).join("")}</div>
      ${fis || ABA_FISCAL === "endividamento" ? "" : `<p class="sub">Dados de arrecadação e despesas indisponíveis no momento.</p>`}` : ""}
    <div class="grade-cartoes">${cartoes.join("")}</div>
    <div class="grade" id="graficos-macro"></div>`;
  const subCred = document.getElementById("sub-credito");
  if (subCred) subCred.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_CREDITO = b.dataset.k;
    paginaMacro("credito");
  });
  const subFiscal = document.getElementById("sub-fiscal");
  if (subFiscal) subFiscal.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_FISCAL = b.dataset.k;
    paginaMacro("fiscal");
  });
  const janela = document.getElementById("janela");
  if (janela) janela.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    JANELA_MACRO = Number(b.dataset.a);
    document.querySelectorAll("#janela button").forEach((x) => x.classList.toggle("ativo", x === b));
    desenharMacro(S, F, sub, cred, ext, fis);
  });
  desenharMacro(S, F, sub, cred, ext, fis);
}

function desenharMacro(S, F, sub, cred = null, ext = null, fis = null) {
  limparGraficos();
  // Histórico completo em todos os gráficos; os botões de janela só escolhem o início (dá para dar zoom para trás)
  const inicio = (anos) => { if (anos >= 99) return null; const d = new Date(); d.setFullYear(d.getFullYear() - anos); return d.toISOString().slice(0, 10); };
  const corte = inicio(JANELA_MACRO);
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
      lista.push({ t: "Endividamento das famílias (% da renda de 12 meses)", info: "credito_familias", op: { eixoEsq: "pctPronto", series: [
        { nome: "Endividamento total", valores: P(S.endiv), tipo: "line", cor: COR.ambar },
        { nome: "Sem crédito habitacional", valores: P(S.endiv_sem_hab), tipo: "line", cor: COR.azul }] } });
      lista.push({ t: "Comprometimento de renda com dívidas (% da renda mensal, dessaz.)", info: "credito_familias", op: { eixoEsq: "pctPronto", series: [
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
  const GRUPOS_DESPESA = [["rtn_previdencia", "Benefícios previdenciários"], ["rtn_pessoal", "Pessoal e encargos"],
    ["rtn_outras_obrig", "Outras obrigatórias"], ["rtn_controle_fluxo", "Obrigatórias com controle de fluxo"],
    ["rtn_discricionarias", "Discricionárias do Executivo"]];
  const defsFiscal = (aba) => {
    if (aba === "arrecadacao") return [
      // linha 1: arrecadação por tributo (um seletor: 12 meses, 12 meses a preços de hoje, mensal) | receita do Governo Central
      { t: "Arrecadação federal por tributo", info: "fiscal_arrecadacao", alt: {
        "12 meses": { eixoEsq: "reais", series: pilhaR("arr_total_12m", TRIBUTOS_GR, "arr", "_12m") },
        "12 meses a preços de hoje": { eixoEsq: "reais", series: pilhaR("arr_total_12m_real", TRIBUTOS_GR, "arr", "_12m_real") },
        "Mensal": { eixoEsq: "reais", inicio: inicio(Math.min(JANELA_MACRO, 3)), series: pilhaR("arr_total", TRIBUTOS_GR, "arrm") } } },
      { t: "Receita do Governo Central e transferências — 12 meses", info: "fiscal_receitas_rtn", alt: {
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_receita_total_12m", [["rtn_receita_liquida", "Receita líquida do Governo Central"],
          ["rtn_transferencias", "Transferências a estados e municípios"]], "rec", "_12m") },
        "% do PIB": { eixoEsq: "pctPronto", series: [
          { nome: "Receita total", valores: P(S.rtn_receita_total_12m_pib), tipo: "line", cor: COR.ambar },
          { nome: "Receita líquida", valores: P(S.rtn_receita_liquida_12m_pib), tipo: "line", cor: COR.azul },
          { nome: "Transferências a estados e municípios", valores: P(S.rtn_transferencias_12m_pib), tipo: "line", cor: COR.roxo }] } } },
      // linha 2: receitas não administradas | dividendos de estatais
      { t: "Receitas não administradas — 12 meses", info: "fiscal_nao_administradas", op: { eixoEsq: "reais",
        series: pilhaR("rtn_receita_nao_adm_12m", [["rtn_concessoes", "Concessões e permissões"], ["rtn_dividendos", "Dividendos de estatais"],
          ["rtn_recursos_naturais", "Royalties e participações (recursos naturais)"], ["rtn_nao_adm_demais", "Demais"]], "na", "_12m") } },
      { t: "Dividendos de estatais pagos à União — 12 meses", info: "fiscal_dividendos", op: { eixoEsq: "reais",
        series: pilhaR("rtn_dividendos_12m", [["rtn_div_petrobras", "Petrobras"], ["rtn_div_bndes", "BNDES"], ["rtn_div_bb", "Banco do Brasil"],
          ["rtn_div_caixa", "Caixa"], ["rtn_div_eletrobras", "Eletrobras"], ["rtn_div_demais", "Demais empresas"]], "div", "_12m") } },
      { t: "Arrecadação federal: % do PIB e crescimento real (12 meses)", info: "fiscal_arrecadacao_pib", largo: true, op: { eixoEsq: "pctPronto", eixoDir: "pctPronto", series: [
        { nome: "% do PIB", valores: P(S.arr_total_12m_pib), tipo: "line", cor: COR.ambar },
        { nome: "Crescimento real em 12 meses (eixo direito)", valores: P(S.arr_total_cresc_real), tipo: "line", eixo: "dir", cor: COR.verde }] } },
    ];
    return [  // despesas
      { t: "Despesa total do Governo Central por grupo — 12 meses", info: "fiscal_despesa_grupos", largo: true, alt: {
        "R$": { eixoEsq: "reais", series: pilhaR("rtn_despesa_total_12m", GRUPOS_DESPESA, "desp", "_12m") },
        "% do PIB": { eixoEsq: "pctPronto", series: pilhaPct("rtn_despesa_total_12m_pib", GRUPOS_DESPESA, "desp", "_12m_pib") } } },
      { t: "Receita líquida, despesa e resultado primário do Governo Central — 12 meses (% do PIB)", info: "fiscal_resultado_central", op: {
        eixoEsq: "pctPronto", eixoDir: "pctPronto", series: [
          { nome: "Receita líquida", valores: P(S.rtn_receita_liquida_12m_pib), tipo: "line", cor: COR.azul },
          { nome: "Despesa total", valores: P(S.rtn_despesa_total_12m_pib), tipo: "line", cor: COR.vermelho },
          { nome: "Resultado primário (eixo direito)", valores: P(S.rtn_resultado_central_12m_pib), eixo: "dir", cor: COR.verde }] } },
      { t: "Resultado primário do Governo Central por órgão — 12 meses", info: "fiscal_resultado_orgaos", op: { eixoEsq: "reais", series: [
        ...pilhaR("rtn_resultado_central_12m", [["rtn_resultado_tesouro", "Tesouro Nacional"], ["rtn_resultado_previdencia", "Previdência Social"],
          ["rtn_resultado_bcb", "Banco Central"]], "res", "_12m"),
        { nome: "Total do Governo Central", valores: M(S.rtn_resultado_central_12m), tipo: "line", cor: COR.ambar }] } },
      { t: "Despesas discricionárias do Poder Executivo por área — 12 meses", info: "fiscal_discricionarias", op: { eixoEsq: "reais",
        series: pilhaR("rtn_discricionarias_12m", [["rtn_disc_saude", "Saúde"], ["rtn_disc_educacao", "Educação"], ["rtn_disc_defesa", "Defesa"],
          ["rtn_disc_transporte", "Transporte"], ["rtn_disc_administracao", "Administração"], ["rtn_disc_ciencia", "Ciência e tecnologia"],
          ["rtn_disc_seguranca", "Segurança pública"], ["rtn_disc_assistencia", "Assistência social"], ["rtn_disc_demais", "Demais"]], "disc", "_12m") } },
      { t: "Outras despesas obrigatórias — 12 meses", info: "fiscal_obrigatorias", op: { eixoEsq: "reais",
        series: pilhaR("rtn_outras_obrig_12m", [["rtn_obr_bpc", "BPC (LOAS/RMV)"], ["rtn_obr_abono", "Abono e seguro-desemprego"],
          ["rtn_obr_sentencas", "Sentenças judiciais e precatórios"], ["rtn_obr_fundeb", "Fundeb"], ["rtn_obr_subsidios", "Subsídios e subvenções"],
          ["rtn_obr_creditos", "Créditos extraordinários"], ["rtn_obr_compensacao", "Compensação da desoneração da folha"],
          ["rtn_obr_demais", "Demais"]], "obr", "_12m") } },
      { t: "Obrigatórias com controle de fluxo — 12 meses", info: "fiscal_controle_fluxo", op: { eixoEsq: "reais",
        series: pilhaR("rtn_controle_fluxo_12m", [["rtn_cf_bolsa", "Bolsa Família"], ["rtn_cf_saude", "Saúde"], ["rtn_cf_educacao", "Educação"],
          ["rtn_cf_demais", "Demais"]], "cf", "_12m") } },
      { t: "Investimento do governo federal — 12 meses", info: "fiscal_investimento", op: { eixoEsq: "reais", eixoDir: "pctPronto", series: [
        { nome: "Investimento (12 meses)", valores: M(S.rtn_investimento_12m), cor: COR.azul },
        { nome: "% do PIB (eixo direito)", valores: P(S.rtn_investimento_12m_pib), tipo: "line", eixo: "dir", cor: COR.ambar }] } },
    ];
  };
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
    fiscal: ABA_FISCAL === "endividamento" ? defsEndividamento([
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
    ]) : defsFiscal(ABA_FISCAL),
    cambio: [
      { t: "Câmbio PTAX", info: "cambio", largo: true, op: { series: [{ nome: "Dólar", valores: P(S.usd), tipo: "line", cor: COR.verde }, { nome: "Euro", valores: P(S.eur), tipo: "line", cor: COR.roxo }], eixoEsq: "preco" } },
    ],
    expectativas: Object.keys(NOMES_FOCUS).map((k) => ({ t: NOMES_FOCUS[k], info: "focus", focus: k })),
  }[sub];
  const area = document.getElementById("graficos-macro");
  area.innerHTML = defs.map((d, i) => {
    const titulo = d.alt
      ? `<div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">${d.t}</h2><div class="seletor" data-alt="${i}">
          ${Object.keys(d.alt).map((k) => `<button data-k="${k}" class="${k === (ESCOLHA_GRAFICO[d.t] || Object.keys(d.alt)[0]) ? "ativo" : ""}">${k}</button>`).join("")}</div></div>`
      : `<h2>${d.t}</h2>`;
    return `<div class="painel${d.largo ? " largo" : ""}" data-info="${d.info}">${titulo}<div class="grafico" id="gm-${i}"></div></div>`;
  }).join("");
  const desenhar = (i) => {
    const d = defs[i], el = document.getElementById(`gm-${i}`);
    const antigo = echarts.getInstanceByDom(el);
    if (antigo) { graficos.splice(graficos.indexOf(antigo), 1); antigo.dispose(); }
    if (d.focus) {
      const anosF = Object.keys(F[d.focus] || {}).sort();
      grafico(el, { xTempo: true, eixoEsq: d.focus === "cambio" ? "preco" : "pctPronto",
        series: anosF.map((a, j) => ({ nome: a, valores: F[d.focus][a].datas.map((x, n) => [x, F[d.focus][a].valores[n]]), tipo: "line", cor: PALETA_DATAS[j % PALETA_DATAS.length] })) });
      return;
    }
    const opcoes = d.alt ? d.alt[ESCOLHA_GRAFICO[d.t] || Object.keys(d.alt)[0]] : d.op;
    const { inicio: ini, xTempo = true, ...resto } = opcoes;
    grafico(el, xTempo ? { xTempo: true, inicioTempo: (ini !== undefined ? ini : corte) || "1990-01-01", deslizante: true, ...resto } : resto);
  };
  defs.forEach((_, i) => desenhar(i));
  if (sub === "fiscal" && fis) {  // tabelas da Política fiscal no fim da aba
    if (ABA_FISCAL === "arrecadacao") area.insertAdjacentHTML("beforeend", tabelaTributos(S));
    if (ABA_FISCAL === "endividamento") area.insertAdjacentHTML("beforeend",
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

// Política fiscal: cartões de Arrecadação e Despesas (valores do RTN e da Receita em R$ milhões)
function cartoesFiscal(S, u, mes) {
  const r = (k) => (u(k).valor != null ? reais(u(k).valor * 1e6) : "—");
  const parte = (a, b) => (u(a).valor != null && u(b).valor ? pct(u(a).valor / u(b).valor) : "—");
  if (ABA_FISCAL === "arrecadacao") return [
    cartao("Arrecadação federal 12m", r("arr_total_12m"), `Receita Federal · até ${mes("arr_total_12m")}`),
    cartao("Arrecadação em % do PIB", pctPronto(u("arr_total_12m_pib").valor, 1), `12 meses · ${mes("arr_total_12m_pib")}`),
    cartao("Crescimento real 12m", pctPronto(u("arr_total_cresc_real").valor, 1), "acima do IPCA, contra 12 meses antes"),
    cartao("Arrecadação no mês", r("arr_total"), mes("arr_total")),
    cartao("Imposto de Renda", parte("arr_ir_12m", "arr_total_12m"), "da arrecadação de 12 meses"),
    cartao("Dividendos de estatais 12m", r("rtn_dividendos_12m"), `pagos à União · ${mes("rtn_dividendos_12m")}`)];
  return [
    cartao("Despesa do Governo Central 12m", r("rtn_despesa_total_12m"), `Tesouro (RTN) · até ${mes("rtn_despesa_total_12m")}`),
    cartao("Despesa em % do PIB", pctPronto(u("rtn_despesa_total_12m_pib").valor, 1), `12 meses · ${mes("rtn_despesa_total_12m_pib")}`),
    cartao("Previdência", parte("rtn_previdencia_12m", "rtn_despesa_total_12m"), "da despesa de 12 meses"),
    cartao("Discricionárias 12m", r("rtn_discricionarias_12m"), "do Poder Executivo"),
    cartao("Resultado primário 12m", pctPronto(u("rtn_resultado_central_12m_pib").valor, 2), "% do PIB · Governo Central"),
    cartao("Investimento federal 12m", r("rtn_investimento_12m"), `${pctPronto(u("rtn_investimento_12m_pib").valor, 2)} do PIB`)];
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

// Produtos › Offshore › Monitoramento e Índices: estrutura criada, conteúdo a definir (sem fonte escolhida ainda)
// ---------- Produtos › Offshore › Monitoramento: agenda de verificação dos ativos offshore ----------
// Não há dados automáticos desses ativos: a página só controla quando cada um deve ser verificado.
// Lista: site/config/monitoramento_offshore.json (versionada); edição pelo servidor local do projeto.
const TIPOS_OFFSHORE = ["ETF", "Fundo", "Fundo de liquidez", "Private credit", "Private equity / VC"];
let ESTADO_OFF = { editando: false, resultado: "" };
async function paginaMonitoramentoOffshore() {
  let lista = [], servidor = false;
  try {
    const r = await fetch("/api/monitoramento_offshore", { cache: "no-store" });
    // servidor antigo (sem a rota offshore) responde com a lista onshore: só vale se os itens tiverem "id"
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) { const j = (await r.json()).lista || []; if (!j.length || j[0].id) { lista = j; servidor = true; } }
  } catch (e) { /* sem servidor local */ }
  if (!servidor) lista = ((await dados("config/monitoramento_offshore.json").catch(() => null)) || {}).lista || [];
  const post = async (corpo) => {
    const r = await fetch("/api/monitoramento_offshore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    return r.json();
  };
  const ed = ESTADO_OFF.editando && servidor;
  app.innerHTML = `<div class="cabecalho"><div><h1>Monitoramento · Offshore</h1><div class="sub">Produtos › Offshore · agenda de verificação dos ativos no exterior (sem dados automáticos)</div></div></div>
    ${servidor ? `<div class="painel" style="margin-bottom:14px"><div class="cabecalho" style="margin-bottom:8px"><h2 style="margin:0">Adicionar ativo</h2>
        <div class="seletor">${ed ? '<button id="off-remover">Remover selecionados</button><button id="off-cancelar">Cancelar</button>' : '<button id="off-editar">✎ Editar</button>'}</div></div>
      <div class="filtros-fundos" style="justify-content:flex-start">
        <input id="off-nome" class="filtro" placeholder="Nome do ativo" style="min-width:320px">
        <select id="off-tipo" class="filtro">${TIPOS_OFFSHORE.map((t) => `<option>${t}</option>`).join("")}</select>
        <input id="off-id" class="filtro" placeholder="Ticker ou ISIN (opcional)" style="min-width:180px">
        <button id="off-adicionar" class="botao">Adicionar</button></div>
      <div id="off-resultado" style="margin-top:8px">${ESTADO_OFF.resultado || ""}</div></div>` : ""}
    <div class="painel"><div class="cabecalho" style="margin-bottom:8px"><div><h2 style="margin:0">Ativos sob monitoramento (${lista.length})</h2>
        <div class="sub">${servidor ? "Lista do projeto (site/config/monitoramento_offshore.json); cada mudança é salva sozinha na branch." : "Lista do projeto, só para leitura no site publicado."}</div>
        <div class="sub" id="off-estado"></div></div></div>
      <div class="rolagem"><table class="tabela tabela-compacta" id="tab-off"><tr>${ed ? "<th></th>" : ""}<th style="text-align:left">Ativo</th><th>Tipo</th><th>Ticker / ISIN</th>
          <th>Início do monitoramento</th><th>Última atualização</th><th>Dias até a revisão</th><th>Prazo</th><th style="text-align:left">Objetivo</th></tr>
        ${lista.map((a) => `<tr data-id="${esc(a.id)}">${ed ? '<td><input type="checkbox" class="off-sel"></td>' : ""}
          <td style="text-align:left;font-weight:600">${esc(a.nome)}</td><td>${esc(a.tipo || "—")}</td><td>${esc(a.identificador || "—")}</td>
          <td>${dataBR(a.desde)}</td>
          <td>${servidor ? `<input type="date" class="filtro ativos-campo compacto" data-campo="atualizacao" value="${esc(a.atualizacao || "")}" style="width:132px">` : dataBR(a.atualizacao) || "—"}</td>
          <td class="ativos-dias">${diasRevisao(a.atualizacao, a.prazo)}</td>
          <td>${servidor ? selecaoMonit("ativos-campo compacto", PRAZOS_MONIT, a.prazo, "width:150px", "prazo") : esc(a.prazo || "—")}</td>
          <td style="text-align:left">${servidor ? selecaoMonit("ativos-campo compacto", OBJETIVOS_MONIT, a.objetivo, "width:100%;min-width:220px;max-width:340px", "objetivo") : esc(a.objetivo || "—")}</td></tr>`).join("")}
      </table></div>
      <div class="nota">Ativos no exterior acompanhados pelo time. Sem dados automáticos: a tabela controla a periodicidade e a última verificação de cada um.</div></div>
    <h2 style="margin:22px 0 10px">Cadastro de contatos · offshore</h2><div id="off-contatos"></div>`;
  const redesContatos = () => painelContatos(document.getElementById("off-contatos"), "offshore", redesContatos);
  redesContatos();
  ESTADO_OFF.resultado = "";
  ordenavel(document.getElementById("tab-off"));
  if (!servidor) return;
  document.getElementById("tab-off").addEventListener("change", async (ev) => {
    const el = ev.target.closest(".ativos-campo"), tr = ev.target.closest("tr[data-id]");
    if (!el || !tr) return;
    { const v = (c) => (tr.querySelector(`[data-campo="${c}"]`) || {}).value || ""; tr.querySelector(".ativos-dias").innerHTML = diasRevisao(v("atualizacao"), v("prazo")); }
    el.disabled = true;
    await post({ editar: { [tr.dataset.id]: { [el.dataset.campo]: el.value.trim() } } });
    el.disabled = false;
    document.getElementById("off-estado").textContent = `Salvo: ${tr.children[ed ? 1 : 0].textContent}`;
  });
  document.getElementById("off-adicionar").addEventListener("click", async () => {
    const nome = document.getElementById("off-nome").value.trim();
    if (!nome) { document.getElementById("off-resultado").innerHTML = '<p class="neg">Digite o nome do ativo.</p>'; return; }
    const r = await post({ adicionar: [{ nome, tipo: document.getElementById("off-tipo").value, identificador: document.getElementById("off-id").value.trim() }] });
    ESTADO_OFF.resultado = (r.novos || []).length ? `<p class="pos">Adicionado: ${esc(nome)}</p>` : `<p class="sub">Já estava na lista: ${esc(nome)}</p>`;
    paginaMonitoramentoOffshore();
  });
  if (!ed) { document.getElementById("off-editar").addEventListener("click", () => { ESTADO_OFF.editando = true; paginaMonitoramentoOffshore(); }); return; }
  document.getElementById("off-cancelar").addEventListener("click", () => { ESTADO_OFF.editando = false; paginaMonitoramentoOffshore(); });
  document.getElementById("off-remover").addEventListener("click", async () => {
    const sel = [...document.querySelectorAll("#tab-off tr[data-id]")].filter((tr) => tr.querySelector(".off-sel").checked).map((tr) => tr.dataset.id);
    if (!sel.length) { document.getElementById("off-resultado").innerHTML = '<p class="neg">Marque os ativos a remover.</p>'; return; }
    if (!confirm(`Remover ${sel.length} ativo(s) do monitoramento offshore?`)) return;
    await post({ remover: sel });
    ESTADO_OFF.editando = false; ESTADO_OFF.resultado = `<p class="pos">Removidos: ${sel.length}.</p>`;
    paginaMonitoramentoOffshore();
  });
}

async function paginaOffshorePendente(qual) {
  const t = qual === "indices" ? "Índices · Offshore" : "Monitoramento · Offshore";
  app.innerHTML = `<div class="cabecalho"><div><h1>${t}</h1><div class="sub">Produtos › Offshore</div></div></div>
    <div class="painel"><p class="sub">Seção criada. O conteúdo ainda não foi definido: falta escolher os ativos e as fontes de dados.</p></div>`;
}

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

async function paginaJuros() {
  const [di, tes] = await Promise.all([dados("dados/curva_di.json").catch(() => null), dados("dados/tesouro.json")]);
  app.innerHTML = `
    <div class="cabecalho"><div><h1>Juros</h1><div class="sub">Curvas DI (B3, fim do dia) e Tesouro Direto · taxas em % a.a. ·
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
    <div class="nota secao">A curva DI vem do arquivo "Taxas de Mercado para Swaps" da B3 (fim de dia). As curvas do Tesouro usam a taxa de compra
      do Tesouro Direto: título sem cupom e, nos prazos onde ele não existe, o título com juros semestrais. A inflação implícita é calculada nos
      vencimentos do IPCA+ e dos prefixados onde as duas curvas existem, interpolando a outra curva, sem extrapolar.</div>`;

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

function listaNoticias(itens, maximo = 300) {
  if (!itens.length) return `<p class="sub">Nenhuma manchete no período.</p>`;
  return `<div class="rolagem rolagem-y"><table class="tabela">
    ${itens.slice(0, maximo).map((n) => `<tr><td class="sub">${dataHoraBR(n.data)}</td>
      <td style="text-align:left;white-space:normal"><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.titulo)}</a>
        ${(n.empresas || []).map((id) => `<a class="etiqueta" href="#/on/empresa/${esc(id)}">${esc(id)}</a>`).join("")}</td>
      <td class="sub">${esc(n.fonte)}${n.tipo === "mercado" ? "" : ' <span class="etiqueta">oficial</span>'}</td></tr>`).join("")}</table></div>`;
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
        <div class="nota">Mercado: últimos 7 dias. Oficiais: últimas semanas. Sempre da mais recente para a mais antiga. O texto completo fica no site de cada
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
  const desenharNoticias = () => (document.getElementById("lista-noticias").innerHTML = listaNoticias(itens.filter(passa)));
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
// Abas internas de cada país (mesma organização da seção Brasil)
const ABAS_PAIS_OFF = [["atividade", "Atividade"], ["inflacao", "Inflação"], ["emprego", "Emprego"], ["monetaria", "Política monetária"]];
let ABA_PAIS_OFF = "atividade";

function desenharPaisOff(pais, off, cab, abas, mundo = null) {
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
  if (!D[ABA_PAIS_OFF]) ABA_PAIS_OFF = "atividade";
  const a = D[ABA_PAIS_OFF];
  const nomePais = { eua: "Estados Unidos", euro: "Europa (Zona do Euro)", china: "China" }[pais];
  const abasPais = ABAS_PAIS_OFF.filter(([k]) => D[k]);
  app.innerHTML = `${cab("Mundo · Macro", `${nomePais}: ${a.fonte} (APIs oficiais)`)}${abas}
    <div class="seletor seletor-editoria" id="sub-pais" style="margin:-4px 0 12px">${abasPais.map(([k, n]) => `<button data-k="${k}" class="${k === ABA_PAIS_OFF ? "ativo" : ""}">${n}</button>`).join("")}</div>

    ${semFred && ["atividade", "inflacao"].includes(ABA_PAIS_OFF) ? `<div class="aviso">Aguardando a primeira coleta do FRED (chave cadastrada; os dados entram na próxima atualização).</div>` : ""}
    <div class="grade-cartoes">${a.cartoes.join("")}</div>
    <div class="grade">${a.graficos.map((g, i) => painelG(`gp-${i}`, g.t, g.info, g.aviso ? `<div class="aviso" style="margin-top:8px">Sem continuidade: esta série vem do espelho
      gratuito dos dados oficiais da China (NBS, via DBnomics), que guarda só 13 meses e não é atualizado desde fev/2026. Não há outra fonte oficial
      gratuita em dia; os valores servem como referência histórica.</div>` : "", g.largo ? "largo" : "")).join("")}</div>`;
  a.graficos.forEach((g, i) => grafico(document.getElementById(`gp-${i}`), g.op));
  document.getElementById("sub-pais").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_PAIS_OFF = b.dataset.k;
    limparGraficos();
    desenharPaisOff(pais, off, cab, abas, mundo);
  });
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
  app.innerHTML = `${cab("Mundo · Macro", "Global: FMI — World Economic Outlook (projeções revistas em abril e outubro)")}${abas}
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
  app.innerHTML = `${cab("Mundo · Macro", "Mercados: FRED (diário) e Banco Mundial (mensal)")}${abas}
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
const ABAS_EMPRESAS_MUNDO = [["sp500", "S&P 500"], ["valuation", "Valuation S&P 500"], ["smallcaps", "Small caps"], ["empresas", "Empresas"]];
let ABA_EMPRESAS_MUNDO = "sp500";
const PERIODO_SP = {};  // botão Anual / Trimestral de cada gráfico do S&P 500

async function paginaEmpresasMundo() {
  MOEDA = "US$";
  const [idx, sp, val] = await Promise.all([dados("dados/mundo_empresas.json").catch(() => null), dados("dados/sp500.json").catch(() => null),
    ["valuation", "smallcaps"].includes(ABA_EMPRESAS_MUNDO) ? dados("dados/valuation_eua.json").catch(() => null) : null]);
  const abas = `<div class="seletor seletor-editoria" id="sub-sp" style="margin:0 0 12px">${ABAS_EMPRESAS_MUNDO.map(([k, n]) =>
    `<button data-k="${k}" class="${k === ABA_EMPRESAS_MUNDO ? "ativo" : ""}">${n}</button>`).join("")}</div>`;
  const ligarAbas = () => document.getElementById("sub-sp").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    ABA_EMPRESAS_MUNDO = b.dataset.k; limparGraficos(); paginaEmpresasMundo();
  });
  if (["valuation", "smallcaps"].includes(ABA_EMPRESAS_MUNDO)) { desenharValuationEUA(val, abas, ABA_EMPRESAS_MUNDO); ligarAbas(); return; }
  if (!idx || !idx.empresas || !idx.empresas.length) {
    app.innerHTML = `<div class="cabecalho"><div><h1>Mundo · Empresas</h1></div></div>${abas}<p class="sub">As empresas do S&P 500 entram na próxima atualização.</p>`;
    ligarAbas(); return;
  }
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

// ---------- Mundo → Empresas → Valuation do S&P 500 e Small caps (pipeline/valuation_eua.py) ----------
// Cada série de um provedor só, com fonte e data; o que não tem fonte aberta aparece como pendente (sem estimar).
const VISAO_TRAILING = { v: "anual" };
function desenharValuationEUA(V, abas, aba) {
  const cab = (t, s) => `<div class="cabecalho"><div><h1>Mundo · Empresas</h1><div class="sub">${s}</div></div></div>${abas}`;
  if (!V) { app.innerHTML = `${cab("", "")}<p class="sub">Os dados de valuation entram na próxima atualização.</p>`; return; }
  const T = V.trailing_sp500 || {}, F = V.forward_sp500 || {}, I = V.ishares || {}, S6 = V.sp600_forward || {};
  const fmtPE = (v) => (v == null ? "—" : `${num(v, 1)}x`);
  const mesAnoISO = (d) => (d ? `${MESES[Number(d.slice(5, 7)) - 1]}/${d.slice(2, 4)}` : "—");
  const pendente = (txt) => `<div class="painel"><p class="sub" style="margin:0"><b>Pendente:</b> ${esc(txt)}</p></div>`;
  const erro = (o, nome) => (o && o.erro ? pendente(`${nome} fora do ar na última atualização (${o.erro}).`) : "");
  const notas = `<div class="nota" style="margin-top:12px">
      <b>Notas metodológicas.</b> <b>Trailing (GAAP / as reported)</b>: lucro contábil dos últimos 12 meses, com baixas contábeis e itens não recorrentes;
      <b>forward (operating)</b>: lucro operacional estimado pelos analistas para os próximos 12 meses, sem esses itens — por isso o forward fica sistematicamente abaixo do trailing.
      Em recessões o lucro GAAP despenca e o P/E trailing explode sem que o preço tenha subido: 2001–02, 2008–09 e 2020 (veja os picos do gráfico de trailing). O Russell 2000 tem perto de 40% das empresas sem lucro: o P/E muda muito conforme a fonte inclui ou exclui essas empresas, por isso
      a série usada aqui (iShares) declara que as exclui, e não é misturada com outras fontes.</div>`;

  if (aba === "valuation") {
    const U = F.ultimo || {}, ultT = T.anual && T.anual.datas ? T.anual.datas.length - 1 : -1, triT = T.trimestral || {};
    const ultTri = triT.datas ? triT.datas.length - 1 : -1;
    const cartoes = [
      cartao("P/E forward S&P 500", fmtPE(U.pe_fwd), `FactSet · ${dataBR(U.data)}`),
      cartao("Média de 5 / 10 anos", `${fmtPE(U.media_5a)} / ${fmtPE(U.media_10a)}`, `FactSet · ${dataBR(U.data)}`),
      cartao("EPS forward 12 meses", U.eps_fwd_calc ? `US$ ${num(U.eps_fwd_calc, 2)}` : "—", `calculado: preço ${num(U.preco, 2)} ÷ P/E · FactSet ${dataBR(U.data)}`),
      cartao("P/E trailing (GAAP)", ultTri >= 0 ? fmtPE(triT.pe[ultTri]) : "—", ultTri >= 0 ? `Shiller · ${mesAnoISO(triT.datas[ultTri] + "-01")} (último EPS da série)` : ""),
      cartao("P/E trailing FactSet", fmtPE(U.pe_trailing_factset), `FactSet · ${dataBR(U.data)} · lucro operacional, não GAAP`),
    ];
    const vis = VISAO_TRAILING.v, Sx = T[vis] || {};
    app.innerHTML = `${cab("", `S&P 500 · P/E trailing (Shiller) e forward (FactSet Earnings Insight) · atualizado em ${dataHoraBR(V.gerado_em)}`)}
      <div class="grade-cartoes">${cartoes.join("")}</div>
      <div class="grade grade-empilhada">
        <div class="painel"><div class="cabecalho" style="margin-bottom:6px"><h2 style="margin:0">P/E trailing do S&P 500 (GAAP)</h2>
            <div class="seletor" id="vis-trailing">${[["anual", "Anual"], ["trimestral", "Trimestral"]].map(([k, r]) => `<button data-k="${k}" class="${k === vis ? "ativo" : ""}">${r}</button>`).join("")}</div></div>
          <div class="grafico" id="g-trailing-pe" style="height:300px"></div>
          <div class="sub" style="margin:4px 0 0 8px">EPS de 12 meses (US$)</div>
          <div class="grafico" id="g-trailing-eps" style="height:200px"></div>
          <div class="nota">Fonte: ${esc(T.fonte || "—")}. ${esc(T.metodo || "")} ${vis === "anual" ? "Anual: dezembro de cada ano." : "Trimestral: março, junho, setembro e dezembro."}
            Série do Shiller até ${esc(T.shiller_ate || "—")}. Emenda com a S&P DJI: EPS de dez/2022 no Shiller = ${num((T.emenda || {}).eps_dez22_shiller, 2)} (esperado 172,75 — ${(T.emenda || {}).ok ? "confere" : "não confere"}).</div></div>
        ${T.pendente ? pendente(T.pendente) : ""}${erro(T, "Shiller")}
        <div class="painel"><h2>P/E forward 12 meses do S&P 500</h2><div class="grafico" id="g-forward" style="height:340px"></div>
          <div class="nota">Fonte: ${esc(F.fonte || "—")}. ${esc(F.metodo || "")} As médias de 5 e 10 anos são as que a FactSet publica em cada relatório
            (tracejadas). ${esc(F.historico_obs || "")} Último relatório: <a href="${esc(U.url || "#")}" target="_blank" rel="noopener">${dataBR(U.data)}</a>.</div></div>
        ${erro(F, "FactSet")}
      </div>${notas}`;
    decorarPaineis();
    if (Sx.datas) {
      const rot = Sx.datas.map((d) => (vis === "anual" ? d : mesAnoISO(d + "-01")));
      grafico(document.getElementById("g-trailing-pe"), { rotulos: rot, eixoEsq: "vezes", janela: 200,
        series: [{ nome: "P/E trailing", valores: Sx.pe, tipo: "line", cor: COR.azul }] });
      grafico(document.getElementById("g-trailing-eps"), { rotulos: rot, eixoEsq: "preco", janela: 200, crescimento: vis === "anual" ? 1 : 4,
        series: [{ nome: "EPS 12 meses (US$)", valores: Sx.eps, cor: COR.ambar }] });
      echarts.connect(graficos.slice(-2));
    }
    if (F.datas) {
      const rot = F.datas.map((d) => mesAnoISO(d));
      grafico(document.getElementById("g-forward"), { rotulos: rot, eixoEsq: "vezes", janela: 200,
        series: [{ nome: "P/E forward", valores: F.pe_fwd, tipo: "line", cor: COR.azul },
          { nome: "Média de 5 anos", valores: F.media_5a, tipo: "line", cor: COR.ambar, tracejado: true },
          { nome: "Média de 10 anos", valores: F.media_10a, tipo: "line", cor: COR.roxo, tracejado: true }] });
    }
    document.getElementById("vis-trailing").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return; VISAO_TRAILING.v = b.dataset.k; limparGraficos(); paginaEmpresasMundo();
    });
    return;
  }

  // ---- Small caps ----
  const A = I.atual || {}, ivv = A.IVV || {}, ijr = A.IJR || {}, iwm = A.IWM || {}, U = F.ultimo || {};
  const premio = ivv.pe && ijr.pe ? ivv.pe / ijr.pe - 1 : null;
  const cartoes = [
    cartao("P/E forward S&P 500", fmtPE(U.pe_fwd), `FactSet · ${dataBR(U.data)}`),
    cartao("P/E forward S&P 600", S6.pe_fwd ? fmtPE(S6.pe_fwd[S6.pe_fwd.length - 1]) : "pendente", S6.pe_fwd ? `${esc(S6.fonte)} · ${dataBR(S6.datas[S6.datas.length - 1])}` : "sem fonte aberta: falta o arquivo"),
    cartao("P/E trailing S&P 600 (IJR)", fmtPE(ijr.pe), `iShares · ${dataBR(ijr.data)}`),
    cartao("P/E trailing Russell 2000 (IWM)", fmtPE(iwm.pe), `iShares · ${dataBR(iwm.data)} · exclui prejuízo`),
    cartao("P/E trailing S&P 500 (IVV)", fmtPE(ivv.pe), `iShares · ${dataBR(ivv.data)}`),
    cartao("Prêmio large vs small", premio == null ? "—" : `<span class="${premio >= 0 ? "pos" : "neg"}">${premio >= 0 ? "+" : ""}${num(premio * 100, 1)}%</span>`, `trailing iShares: IVV ÷ IJR − 1 · ${dataBR(ivv.data)}`),
  ];
  const H = I.historico || {}, datasH = [...new Set(Object.values(H).flatMap((h) => h.datas))].sort();
  const valorEm = (etf) => datasH.map((d) => { const h = H[etf]; const i = h ? h.datas.indexOf(d) : -1; return i >= 0 ? h.pe[i] : null; });
  app.innerHTML = `${cab("", `Small caps · S&P SmallCap 600 (principal) e Russell 2000 (secundário) · atualizado em ${dataHoraBR(V.gerado_em)}`)}
    <div class="grade-cartoes">${cartoes.join("")}</div>
    <div class="grade grade-empilhada">
      ${S6.pendente ? pendente(`Gráfico de P/E forward S&P 500 vs S&P 600 e prêmio do large cap: ${S6.pendente}`) : `
      <div class="painel"><h2>P/E forward: S&P 500 vs S&P 600</h2><div class="grafico" id="g-fwd-600" style="height:300px"></div>
        <div class="sub" style="margin:4px 0 0 8px">Prêmio do large cap (%)</div><div class="grafico" id="g-premio-600" style="height:180px"></div>
        <div class="nota">S&P 500: FactSet. S&P 600: ${esc(S6.fonte || "")}. Provedores diferentes: comparar o nível com cautela.</div></div>`}
      <div class="painel"><h2>P/E trailing iShares: S&P 500, S&P 600 e Russell 2000</h2><div class="grafico" id="g-ishares" style="height:300px"></div>
        <div class="sub" style="margin:4px 0 0 8px">Prêmio do S&P 500 sobre o S&P 600 (%)</div><div class="grafico" id="g-premio-ish" style="height:180px"></div>
        <div class="nota">Fonte: ${esc(I.fonte || "—")}. ${esc(I.metodo || "")}. ${esc(I.historico_obs || "")}
          Primeira leitura: ${dataBR(datasH[0])}; ${datasH.length} ${datasH.length === 1 ? "ponto" : "pontos"} até agora.</div></div>
      ${erro(I, "iShares")}
    </div>${notas}`;
  decorarPaineis();
  const rotH = datasH.map(dataBR);
  grafico(document.getElementById("g-ishares"), { rotulos: rotH, eixoEsq: "vezes", janela: 400,
    series: [["IVV", "S&P 500 (IVV)", COR.azul], ["IJR", "S&P 600 (IJR)", COR.ambar], ["IWM", "Russell 2000 (IWM)", COR.roxo]]
      .map(([k, n, c]) => ({ nome: n, valores: valorEm(k), tipo: datasH.length > 1 ? "line" : "bar", cor: c })) });
  const pv = valorEm("IVV"), pj = valorEm("IJR");
  grafico(document.getElementById("g-premio-ish"), { rotulos: rotH, eixoEsq: "pctPronto", janela: 400,
    series: [{ nome: "Prêmio S&P 500 / S&P 600", valores: pv.map((v, i) => (v && pj[i] ? Math.round((v / pj[i] - 1) * 1000) / 10 : null)), tipo: datasH.length > 1 ? "line" : "bar", cor: COR.verde }] });
  echarts.connect(graficos.slice(-2));
  if (!S6.pendente && S6.datas && F.datas) {
    const datas = [...new Set([...F.datas, ...S6.datas])].sort();
    const v5 = datas.map((d) => { const i = F.datas.indexOf(d); return i >= 0 ? F.pe_fwd[i] : null; });
    const v6 = datas.map((d) => { const i = S6.datas.indexOf(d); return i >= 0 ? S6.pe_fwd[i] : null; });
    grafico(document.getElementById("g-fwd-600"), { rotulos: datas.map(dataBR), eixoEsq: "vezes", janela: 400,
      series: [{ nome: "S&P 500", valores: v5, tipo: "line", cor: COR.azul }, { nome: "S&P 600", valores: v6, tipo: "line", cor: COR.ambar }] });
    grafico(document.getElementById("g-premio-600"), { rotulos: datas.map(dataBR), eixoEsq: "pctPronto", janela: 400,
      series: [{ nome: "Prêmio", valores: v5.map((a, i) => (a && v6[i] ? Math.round((a / v6[i] - 1) * 1000) / 10 : null)), tipo: "line", cor: COR.verde }] });
    echarts.connect(graficos.slice(-2));
  }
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

async function paginaOffshore(secao, parametro) {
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
    const abas = `<div class="abas">${SUBS_MACRO_OFF.map(([k, n]) => `<a href="#/off/macro/${k}" class="${k === sub ? "ativo" : ""}">${n}</a>`).join("")}</div>`;
    const mundo = ["china", "global", "mercados"].includes(sub) ? await dados("dados/mundo.json").catch(() => null) : null;
    if (["china", "global", "mercados"].includes(sub) && !mundo) { app.innerHTML = `${cab("Mundo · Macro", "")}${abas}<p class="sub">Dados indisponíveis no momento.</p>`; return; }
    if (sub === "global") { desenharGlobal(mundo, cab, abas); return; }
    if (sub === "mercados") { desenharMercados(mundo, cab, abas); return; }
    desenharPaisOff(sub, off, cab, abas, mundo);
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
      cartoes = [["US", "Fed (EUA)"], ["XM", "BCE"], ["CN", "China"], ["JP", "Japão"], ["BR", "Brasil (Copom)"]]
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
    app.innerHTML = `${cab("Mundo · Juros", `${fontes} · taxas em % a.a.`, `<a class="botao" href="downloads/offshore.xlsx" download>Baixar planilha do Mundo</a>`)}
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

/* ============ Consolidado: Brasil, EUA e Zona do Euro nos mesmos gráficos ============ */
const PAISES = { br: ["Brasil", COR.verde], eua: ["EUA", COR.azul], euro: ["Zona do Euro", COR.roxo] };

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

let PIB_CONS = "total";  // botão Total | Per capita do PIB no Consolidado
async function paginaConsolidado() {
  const [macro, off, mundo] = await Promise.all([dados("dados/macro.json"), dados("dados/offshore.json").catch(() => null), dados("dados/mundo.json").catch(() => null)]);
  const S = macro.series, F = (off && off.fed) || {}, B = (off && off.bls) || {}, E = (off && off.bce) || {}, Z = (off && off.eurostat) || {};
  const CH = (mundo && mundo.china) || {}, BC = ((off && off.juros_mundo) || {}).bancos_centrais || {};
  const G = (mundo && mundo.global) || {}, PIB = ((G.indicadores || {}).NGDPD) || null, PIB_PC = ((G.indicadores || {}).NGDPDPC) || null, paises = G.paises || {};
  const u = (s) => ultimo(s);
  const mes = (s) => (u(s).data ? `${MESES[Number(u(s).data.slice(5, 7)) - 1]}/${u(s).data.slice(2, 4)}` : "");
  const linha = (pais, nome, valores, extra = {}) => ({ nome, valores, tipo: "line", cor: PAISES[pais] ? PAISES[pais][1] : COR.vermelho, ...extra });
  const tempo = (anos = 10) => ({ xTempo: true, inicioTempo: desde(anos), deslizante: true, eixoEsq: "pctPronto" });
  const china = (s, nome) => (s && s.datas ? [linha("china", nome, Pares(s), { cor: COR.vermelho, tracejado: true })] : []);
  app.innerHTML = `<div class="cabecalho"><div><h1>Consolidado · Gráficos</h1>
      <div class="sub">Brasil e o mundo nos mesmos gráficos · mesmas fontes oficiais das seções Brasil e Mundo</div></div></div>
    <div class="grade-cartoes">
      ${cartao("Selic meta", pctPronto(u(S.selic_meta).valor), dataBR(u(S.selic_meta).data))}
      ${cartao("Fed Funds (teto)", pctPronto(u(F.meta_max).valor), dataBR(u(F.meta_max).data))}
      ${cartao("BCE (depósito)", pctPronto(u(E.deposito).valor), dataBR(u(E.deposito).data))}
      ${cartao("IPCA 12m", pctPronto(u(S.ipca_12m).valor, 1), mes(S.ipca_12m))}
      ${cartao("CPI EUA 12m", pctPronto(u(B.cpi_12m).valor, 1), mes(B.cpi_12m))}
      ${cartao("HICP 12m", pctPronto(u(Z.hicp_12m).valor, 1), mes(Z.hicp_12m))}
    </div>
    <div class="grade">
      ${PIB ? `<div class="painel largo" data-info="pib_nominal_mundo"><div class="cabecalho" style="margin-bottom:6px">
        <h2 style="margin:0">PIB nominal em US$ (FMI)</h2>${PIB_PC ? `<div class="seletor" id="pib-modo">${[["total", "Total"], ["pc", "Per capita"]].map(([k, n]) =>
          `<button data-k="${k}" class="${PIB_CONS === k ? "ativo" : ""}">${n}</button>`).join("")}</div>` : ""}</div>
        <div class="grafico alto" id="gc-pib"></div>
        <div class="nota">Anual, em dólares correntes; a partir de ${G.ano_corrente || new Date().getFullYear()} (inclusive), projeções do FMI.</div></div>` : ""}
      ${painelG("gc-inf", "Inflação em 12 meses", "inflacao_mundo", "", "largo")}
      ${painelG("gc-juros", "Juros básicos dos bancos centrais", "juros_bancos_centrais", "", "largo")}
      ${painelG("gc-des", "Desemprego", "desemprego_mundo", "", "largo")}
    </div>`;
  // botão Total | Per capita: mesmos países; o total vem em US$ bilhões, o per capita em US$ por habitante
  const desenharPib = () => {
    const ind = PIB_CONS === "pc" && PIB_PC ? PIB_PC : PIB, escala = ind === PIB ? 1e9 : 1;
    const CODIGOS = ["USA", "CHN", "EURO", "JPN", "DEU", "IND", "GBR", "FRA", "BRA", "ITA", "CAN", "MEX", "KOR"].filter((c) => ind.valores[c]);
    const anos = [...new Set(CODIGOS.flatMap((c) => Object.keys(ind.valores[c])))].sort();
    MOEDA = "US$";  // eixo e caixa de valores em dólares (a navegação seguinte volta para R$)
    grafico(document.getElementById("gc-pib"), { rotulos: anos, eixoEsq: "reais", janela: 40, series: CODIGOS.map((c, j) => ({
      nome: paises[c], valores: anos.map((a) => (ind.valores[c][a] != null ? ind.valores[c][a] * escala : null)), tipo: "line",
      cor: c === "BRA" ? PAISES.br[1] : PALETA_GRAF[j % PALETA_GRAF.length] })) });
  };
  if (PIB) {
    desenharPib();
    const sel = document.getElementById("pib-modo");
    if (sel) sel.addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      PIB_CONS = b.dataset.k;
      sel.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", x === b));
      desenharPib();
    });
  }
  grafico(document.getElementById("gc-inf"), { ...tempo(), series: [
    linha("br", "IPCA (Brasil)", Pares(S.ipca_12m)), linha("eua", "CPI (EUA)", Pares(B.cpi_12m)), linha("euro", "HICP (Zona do Euro)", Pares(Z.hicp_12m)),
    ...china(CH.cpi_12m, "CPI (China, OCDE)")] });
  // Turquia fica de fora: o juro dela (dezenas de %) achataria as outras linhas
  grafico(document.getElementById("gc-juros"), { ...tempo(), degrau: true, series: Object.entries(BC).filter(([k]) => k !== "TR")
    .map(([k, s], j) => ({ nome: s.nome, valores: ateHoje(s), tipo: "line", cor: k === "BR" ? PAISES.br[1] : PALETA_GRAF[j % PALETA_GRAF.length] })) });
  grafico(document.getElementById("gc-des"), { ...tempo(), series: [
    linha("br", "Brasil (PNAD Contínua)", Pares(S.desemprego)), linha("eua", "EUA", Pares(B.desemprego)), linha("euro", "Zona do Euro", Pares(Z.desemprego)),
    ...china(CH.desemprego, "China (urbano; série descontinuada)")] });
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
const PALETA_GRAF = ["#1A1A1A", "#8CC63F", "#5E9021", "#9D9D9D", "#4D4D4D", "#C0392B", "#BDBDBD", "#C3E29B", "#74AF2D", "#6E6E6E", "#A6D468", "#E08E7F"];

/* ============ Status dos dados ============ */
const NOMES_ETAPAS = {
  macro: "Macro (Banco Central, IBGE, FGV)", credito: "Crédito (Banco Central)", setor_externo: "Setor externo (Banco Central e Comex Stat)", mundo: "Mundo — mercados, commodities, China e Global (FRED, Banco Mundial, OCDE, FMI)", empresas_mundo: "Mundo — empresas do S&P 500 (SEC EDGAR)", agenda: "Agenda (Banco Central, IBGE, FGV)", tesouro: "Tesouro Direto", curva_di: "Curva DI (B3)",
  mercado: "Cotações e proventos (B3)", noticias: "Notícias", planilhas: "Planilhas de Macro e Juros", eventos: "Eventos (CVM)",
  ficha: "Ficha da empresa (FRE/FCA)", fre_textos: "Trechos do Formulário de Referência", resumos: "Resumos aprofundados",
  cvm_base: "Base de demonstrações (CVM)", empresas: "Empresas (JSON e Excel)", indice: "Índice de empresas",
  valuation_eua: "Mundo — valuation do S&P 500 e small caps (Shiller, FactSet, iShares)",
  etfs: "Produtos — ETFs listados na B3 (base do Monitoramento)",
  etf_fichas: "Produtos — ficha de cada ETF (Fundos.NET)",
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
