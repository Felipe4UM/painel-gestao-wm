# Painel de Gestão WM

Painel da 4UM com resultados das empresas da B3, bancos, macroeconomia do Brasil e do mundo, juros e notícias, no padrão visual Design by 4UM.

Site publicado: https://felipe4um.github.io/painel-gestao-wm/

## Como funciona

- `pipeline/` baixa e trata os dados de fontes públicas (CVM, B3, Banco Central, IBGE, Tesouro, FRED, BLS, Eurostat, BCE, FMI, Banco Mundial, OCDE, BIS e SEC) e grava os arquivos em `site/dados/`.
- `site/` é o site estático (HTML, CSS e JavaScript com ECharts), publicado no GitHub Pages.
- `.github/workflows/` roda a atualização todo dia às 06h30 (horário de Brasília) e publica o site.
- `app.py` e `main.py` são a Central de Downloads em Streamlit e a linha de comando para gerar o Excel de uma empresa. Veja `COMO_RODAR.md`.

## Chaves de acesso (opcionais)

Cadastre em Settings → Secrets and variables → Actions. Sem elas, a fonte correspondente fica desligada:

- `FRED_API_KEY` (FRED)
- `BLS_API_KEY` (BLS)
- `SEC_USER_AGENT` (SEC EDGAR, no formato "Nome email@dominio")

## Origem

Baseado no projeto [fredperin/screeening-cvm](https://github.com/fredperin/screeening-cvm). O histórico de commits original foi mantido.

Conteúdo informativo, não é recomendação de investimento.
