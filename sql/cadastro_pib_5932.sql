-- Cadastro das taxas reais do PIB por subsetor (IBGE, SIDRA tabela 5932, classificação 11255)
-- Banco 4UM_MERCADO, tabela sidra.indices_detalhes_sidra. Mesmo padrão de TX_TRIM_INDUSTRIA e TX_ANO_ANTERIOR_PIB.
--   variável 6564 = trimestre contra o trimestre anterior, com ajuste sazonal  -> TX_TRIM_*        (revisao_dias 730)
--   variável 6561 = trimestre contra o mesmo trimestre do ano anterior          -> TX_ANO_ANTERIOR_* (revisao_dias 365)
-- Não entram: TX_TRIM_PIB, TX_TRIM_<agregados> e TX_ANO_ANTERIOR_PIB (já cadastrados) e TX_TRIM_IMPOSTOS
-- (já cadastrado; o IBGE não publica taxa dessazonalizada para impostos, vem "-").
-- Conferido em 02/12/2026 no SIDRA: 3º tri/2026, extrativas 2,0% (tri) e 11,6% (ano); comércio -1,3% e -1,7%.

BEGIN TRAN;

INSERT INTO sidra.indices_detalhes_sidra
    (nome, codigo_tabela, variaveis, codigo_classificacao, codigo_categoria, frequencia, unidade, fonte,
     data_inicio, calc_diario, revisao_dias, coletar, publicar_catalogo)
SELECT v.nome, '5932', v.variavel, '11255', v.categoria, 'trimestral', 'percentual', 'SIDRA',
       '1996-01-01', 0, v.revisao, 1, 1
FROM (VALUES
    -- Trimestre contra o anterior, com ajuste sazonal (12)
    ('TX_TRIM_EXTRATIVAS',                         '6564', '90692', 730),
    ('TX_TRIM_TRANSFORMACAO',                      '6564', '90693', 730),
    ('TX_TRIM_CONSTRUCAO',                         '6564', '90694', 730),
    ('TX_TRIM_ELETRICIDADE_AGUA_RESIDUOS',         '6564', '90695', 730),
    ('TX_TRIM_COMERCIO',                           '6564', '90697', 730),
    ('TX_TRIM_TRANSPORTE',                         '6564', '90698', 730),
    ('TX_TRIM_INFORMACAO_COMUNICACAO',             '6564', '90699', 730),
    ('TX_TRIM_FINANCEIRAS_SEGUROS',                '6564', '90700', 730),
    ('TX_TRIM_OUTRAS_ATIVIDADES_SERVICOS',         '6564', '90701', 730),
    ('TX_TRIM_ATIVIDADES_IMOBILIARIAS',            '6564', '90702', 730),
    ('TX_TRIM_ADMINISTRACAO_PUBLICA',              '6564', '90703', 730),
    ('TX_TRIM_VALOR_ADICIONADO',                   '6564', '90705', 730),
    -- Contra o mesmo trimestre do ano anterior (21)
    ('TX_ANO_ANTERIOR_AGROPECUARIA',               '6561', '90687', 365),
    ('TX_ANO_ANTERIOR_INDUSTRIA',                  '6561', '90691', 365),
    ('TX_ANO_ANTERIOR_EXTRATIVAS',                 '6561', '90692', 365),
    ('TX_ANO_ANTERIOR_TRANSFORMACAO',              '6561', '90693', 365),
    ('TX_ANO_ANTERIOR_CONSTRUCAO',                 '6561', '90694', 365),
    ('TX_ANO_ANTERIOR_ELETRICIDADE_AGUA_RESIDUOS', '6561', '90695', 365),
    ('TX_ANO_ANTERIOR_SERVICOS',                   '6561', '90696', 365),
    ('TX_ANO_ANTERIOR_COMERCIO',                   '6561', '90697', 365),
    ('TX_ANO_ANTERIOR_TRANSPORTE',                 '6561', '90698', 365),
    ('TX_ANO_ANTERIOR_INFORMACAO_COMUNICACAO',     '6561', '90699', 365),
    ('TX_ANO_ANTERIOR_FINANCEIRAS_SEGUROS',        '6561', '90700', 365),
    ('TX_ANO_ANTERIOR_OUTRAS_ATIVIDADES_SERVICOS', '6561', '90701', 365),
    ('TX_ANO_ANTERIOR_ATIVIDADES_IMOBILIARIAS',    '6561', '90702', 365),
    ('TX_ANO_ANTERIOR_ADMINISTRACAO_PUBLICA',      '6561', '90703', 365),
    ('TX_ANO_ANTERIOR_VALOR_ADICIONADO',           '6561', '90705', 365),
    ('TX_ANO_ANTERIOR_IMPOSTOS',                   '6561', '90706', 365),
    ('TX_ANO_ANTERIOR_CONSUMO_PRIVADO',            '6561', '93404', 365),
    ('TX_ANO_ANTERIOR_CONSUMO_PUBLICO',            '6561', '93405', 365),
    ('TX_ANO_ANTERIOR_FBCF',                       '6561', '93406', 365),
    ('TX_ANO_ANTERIOR_EXPORTACOES',                '6561', '93407', 365),
    ('TX_ANO_ANTERIOR_IMPORTACOES',                '6561', '93408', 365)
) AS v(nome, variavel, categoria, revisao)
WHERE NOT EXISTS (SELECT 1 FROM sidra.indices_detalhes_sidra d WHERE d.nome = v.nome);

-- Deve listar 33 linhas novas; se estiver certo, COMMIT; se não, ROLLBACK.
SELECT nome, variaveis, codigo_categoria, revisao_dias FROM sidra.indices_detalhes_sidra
WHERE codigo_tabela = '5932' ORDER BY variaveis, codigo_categoria;

-- COMMIT;
-- ROLLBACK;

-- Depois da próxima coleta do banco, conferir:
-- SELECT indice, COUNT(*) n, MAX(data) fim FROM sidra.raw_indices_sidra
-- WHERE indice LIKE 'TX_TRIM_%' OR indice LIKE 'TX_ANO_ANTERIOR_%' GROUP BY indice ORDER BY indice;
