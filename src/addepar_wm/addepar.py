"""Cliente compartilhado para a API da Addepar.

As rotas abaixo foram mapeadas a partir da documentacao oficial em
https://developers.addepar.com/docs/welcome.md em 2026-07-15.
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import quote

import pandas as pd
import requests
from requests.auth import HTTPBasicAuth

try:  # pacote instalado/importado como `shared`
    from shared.cache import CacheAddepar
    from shared.rate_limit import ControleTaxaAddepar, controle_padrao
except ImportError:  # modulo carregado pelo caminho relativo
    from .cache import CacheAddepar
    from .rate_limit import ControleTaxaAddepar, controle_padrao


@dataclass(frozen=True)
class AddeparEndpoint:
    name: str
    method: str
    path: str
    category: str
    description: str
    docs_url: str


@dataclass(frozen=True)
class Periodo:
    inicio: date
    fim: date


class AddeparAPIError(requests.HTTPError):
    """Erro HTTP retornado pela API da Addepar."""

    def __init__(self, response: requests.Response):
        self.response = response
        body = response.text[:1000] if response.text else ""
        message = f"Addepar API {response.status_code} {response.reason}: {body}"
        super().__init__(message, response=response)


DOCS_BASE = "https://developers.addepar.com/docs"


def _env_externo_str() -> list[str]:
    """Locais de segredo fora do repositorio, em ordem de prioridade."""
    caminhos: list[str] = []
    definido = os.environ.get("OPERACIONAL_ENV_FILE", "").strip()
    if definido:
        caminhos.append(definido)
    caminhos.append(
        os.path.join(os.path.expanduser("~"), ".config", "operacional", "key.env")
    )
    return caminhos


def carregar_env_addepar(
    paths: list[str] | tuple[str, ...] | None = None,
    *,
    override: bool = False,
) -> list[str]:
    """Carrega variaveis de `.env`/`key.env` locais sem sobrescrever o ambiente."""
    project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    candidates = list(paths or ())
    if not candidates:
        candidates = [
            *_env_externo_str(),
            os.path.join(os.getcwd(), ".env"),
            os.path.join(os.getcwd(), "key.env"),
            os.path.join(project_root, ".env"),
            os.path.join(project_root, "key.env"),
            os.path.join(os.path.dirname(__file__), ".env"),
            os.path.join(os.path.dirname(__file__), "key.env"),
        ]

    loaded: list[str] = []
    seen: set[str] = set()
    for path in candidates:
        abs_path = os.path.abspath(path)
        if abs_path in seen or not os.path.isfile(abs_path):
            continue
        seen.add(abs_path)
        with open(abs_path, "r", encoding="utf-8") as env_file:
            for line in env_file:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip().strip('"').strip("'")
                if override or not os.environ.get(key):
                    os.environ[key] = value
        loaded.append(abs_path)
    return loaded


def _env(*names: str) -> str | None:
    for name in names:
        value = os.getenv(name)
        if value is not None and str(value).strip():
            return str(value).strip()
    return None


def _docs(slug: str) -> str:
    return f"{DOCS_BASE}/{slug}.md"


def _endpoint(
    name: str,
    method: str,
    path: str,
    category: str,
    description: str,
    docs_slug: str,
) -> AddeparEndpoint:
    return AddeparEndpoint(
        name=name,
        method=method.upper(),
        path=path,
        category=category,
        description=description,
        docs_url=_docs(docs_slug),
    )


ENDPOINTS: tuple[AddeparEndpoint, ...] = (
    _endpoint("list_arguments", "GET", "/v1/arguments", "Arguments", "Lista argumentos disponiveis para atributos.", "arguments"),
    _endpoint("get_argument", "GET", "/v1/arguments/:id", "Arguments", "Busca um argumento pelo ID.", "arguments"),
    _endpoint("list_attributes", "GET", "/v1/attributes", "Attributes", "Lista atributos disponiveis para a firma.", "attributes"),
    _endpoint("get_attribute", "GET", "/v1/attributes/:id", "Attributes", "Busca um atributo pelo ID.", "attributes"),
    _endpoint("query_attributes", "POST", "/v1/attributes/query", "Attributes", "Busca atributos por multiplas chaves.", "attributes"),
    _endpoint("get_attribute_argument_relationships", "GET", "/v1/attributes/:id/relationships/arguments", "Attributes", "Lista IDs de argumentos relacionados a um atributo.", "attributes"),
    _endpoint("get_attribute_arguments", "GET", "/v1/attributes/:id/arguments", "Attributes", "Lista objetos de argumentos relacionados a um atributo.", "attributes"),
    _endpoint("list_benchmarks", "GET", "/v1/benchmarks", "Benchmarks", "Lista benchmarks.", "benchmarks"),
    _endpoint("get_benchmark", "GET", "/v1/benchmarks/:id", "Benchmarks", "Busca um benchmark pelo ID.", "benchmarks"),
    _endpoint("create_benchmark", "POST", "/v1/benchmarks", "Benchmarks", "Cria um benchmark.", "benchmarks"),
    _endpoint("update_benchmark", "PATCH", "/v1/benchmarks/:id", "Benchmarks", "Atualiza um benchmark.", "benchmarks"),
    _endpoint("delete_benchmark", "DELETE", "/v1/benchmarks/:id", "Benchmarks", "Remove um benchmark.", "benchmarks"),
    _endpoint("list_benchmark_compositions", "GET", "/v1/benchmark_compositions", "Benchmark Compositions", "Lista composicoes de benchmark.", "benchmark-compositions"),
    _endpoint("get_benchmark_composition", "GET", "/v1/benchmark_compositions/:id", "Benchmark Compositions", "Busca uma composicao de benchmark.", "benchmark-compositions"),
    _endpoint("update_benchmark_composition", "PATCH", "/v1/benchmark_compositions/:id", "Benchmark Compositions", "Atualiza uma composicao de benchmark.", "benchmark-compositions"),
    _endpoint("get_imported_benchmark_data", "GET", "/v1/imported_benchmark_data/:id", "Imported Benchmark Data", "Busca dados importados de benchmark.", "imported-benchmark-data"),
    _endpoint("update_imported_benchmark_data", "PATCH", "/v1/imported_benchmark_data/:id", "Imported Benchmark Data", "Atualiza dados importados de benchmark.", "imported-benchmark-data"),
    _endpoint("list_benchmark_association_strategies", "GET", "/v1/benchmark_associations_strategies", "Benchmark Association Strategies", "Lista estrategias de associacao de benchmark.", "benchmark-associations-strategies"),
    _endpoint("get_benchmark_association_strategy", "GET", "/v1/benchmark_associations_strategies/:id", "Benchmark Association Strategies", "Busca uma estrategia de associacao de benchmark.", "benchmark-associations-strategies"),
    _endpoint("create_benchmark_association_strategy", "POST", "/v1/benchmark_associations_strategies", "Benchmark Association Strategies", "Cria estrategia de associacao de benchmark.", "benchmark-associations-strategies"),
    _endpoint("update_benchmark_association_strategy", "PATCH", "/v1/benchmark_associations_strategies/:id", "Benchmark Association Strategies", "Atualiza estrategia de associacao de benchmark.", "benchmark-associations-strategies"),
    _endpoint("delete_benchmark_association_strategy", "DELETE", "/v1/benchmark_associations_strategies/:id", "Benchmark Association Strategies", "Remove estrategia de associacao de benchmark.", "benchmark-associations-strategies"),
    _endpoint("get_composite_security_constituent", "GET", "/v1/composite_securities/:id/:constituent_id", "Composite Securities", "Busca constituinte de um composite security.", "composite-securities-limited-access"),
    _endpoint("import_composite_security", "POST", "/v1/composite_securities/import", "Composite Securities", "Importa constituents de composite securities.", "composite-securities-limited-access"),
    _endpoint("delete_composite_security_date", "DELETE", "/v1/composite_securities/:id/:date", "Composite Securities", "Remove composite security em uma data.", "composite-securities-limited-access"),
    _endpoint("get_constituent_attribute", "GET", "/v1/constituent_attributes/:id", "Constituent Attributes", "Busca atributo especifico de constituent.", "constituent-attributes"),
    _endpoint("list_constituent_attributes", "GET", "/v1/constituent_attributes", "Constituent Attributes", "Lista atributos de constituents.", "constituent-attributes"),
    _endpoint("create_constituent_attribute", "POST", "/v1/constituent_attributes", "Constituent Attributes", "Adiciona atributo a um constituent.", "constituent-attributes"),
    _endpoint("create_constituent_attributes", "POST", "/v1/constituent_attributes", "Constituent Attributes", "Adiciona atributos em lote a constituents.", "constituent-attributes"),
    _endpoint("update_constituent_attribute", "PATCH", "/v1/constituent_attributes/:id", "Constituent Attributes", "Atualiza atributo de um constituent.", "constituent-attributes"),
    _endpoint("update_constituent_attributes", "PATCH", "/v1/constituent_attributes", "Constituent Attributes", "Atualiza atributos de constituents em lote.", "constituent-attributes"),
    _endpoint("delete_constituent_attribute", "DELETE", "/v1/constituent_attributes/:id", "Constituent Attributes", "Remove atributo de um constituent.", "constituent-attributes"),
    _endpoint("delete_constituent_attributes", "DELETE", "/v1/constituent_attributes", "Constituent Attributes", "Remove atributos de constituents em lote ou por filtros.", "constituent-attributes"),
    _endpoint("list_estimated_returns", "GET", "/v1/estimated_returns", "Estimated Returns", "Lista retornos estimados.", "estimated-returns"),
    _endpoint("get_estimated_return", "GET", "/v1/estimated_returns/:id", "Estimated Returns", "Busca retorno estimado pelo ID.", "estimated-returns"),
    _endpoint("create_estimated_return", "POST", "/v1/estimated_returns", "Estimated Returns", "Cria retorno estimado.", "estimated-returns"),
    _endpoint("update_estimated_return", "PATCH", "/v1/estimated_returns/:id", "Estimated Returns", "Atualiza retorno estimado.", "estimated-returns"),
    _endpoint("delete_estimated_return", "DELETE", "/v1/estimated_returns/:id", "Estimated Returns", "Remove retorno estimado.", "estimated-returns"),
    _endpoint("delete_estimated_returns_for_entity", "DELETE", "/v1/estimated_returns/entity/:entity_id", "Estimated Returns", "Remove retornos estimados de uma entidade.", "estimated-returns"),
    _endpoint("list_historical_prices", "GET", "/v1/entities/:id/prices", "Historical Prices", "Lista precos historicos de uma entidade.", "historical-prices"),
    _endpoint("create_historical_price", "POST", "/v1/entities/:id/prices", "Historical Prices", "Cria preco historico para uma entidade.", "historical-prices"),
    _endpoint("delete_historical_price", "DELETE", "/v1/entities/:id/prices/:date", "Historical Prices", "Remove preco historico de uma data.", "historical-prices"),
    _endpoint("create_portfolio_view_job", "POST", "/v1/jobs", "Jobs", "Cria job assincrono para extrair uma view de portfolio.", "jobs"),
    _endpoint("create_portfolio_query_job", "POST", "/v1/jobs", "Jobs", "Cria job assincrono para extrair portfolio por query.", "jobs"),
    _endpoint("list_jobs", "GET", "/v1/jobs", "Jobs", "Lista jobs de portfolio.", "jobs"),
    _endpoint("get_job", "GET", "/v1/jobs/:id", "Jobs", "Consulta status e parametros de um job.", "jobs"),
    _endpoint("download_job", "GET", "/v1/jobs/:id/download", "Jobs", "Baixa resultado de um job de portfolio.", "jobs"),
    _endpoint("delete_job", "DELETE", "/v1/jobs/:id", "Jobs", "Cancela ou remove job de portfolio.", "jobs"),
    _endpoint("list_portfolio_views", "GET", "/v1/portfolio/views", "Portfolio", "Lista views de portfolio.", "portfolio-2"),
    _endpoint("get_portfolio_view", "GET", "/v1/portfolio/views/:id", "Portfolio", "Busca uma view de portfolio.", "portfolio-2"),
    _endpoint("get_portfolio_view_results", "GET", "/v1/portfolio/views/:id/results", "Portfolio", "Extrai resultados de uma view de portfolio.", "portfolio-views"),
    _endpoint("query_portfolio", "POST", "/v1/portfolio/query", "Portfolio", "Consulta dados de portfolio por payload.", "portfolio-query"),
    _endpoint("get_snapshot", "GET", "/v1/snapshots/:id", "Snapshots", "Busca snapshot ou valuation.", "snapshots"),
    _endpoint("get_snapshot_owner", "GET", "/v1/snapshots/:id/owner", "Snapshots", "Busca entidade dona do snapshot.", "snapshots"),
    _endpoint("get_snapshot_owner_relationship", "GET", "/v1/snapshots/:id/relationships/owner", "Snapshots", "Busca relacionamento do owner do snapshot.", "snapshots"),
    _endpoint("get_snapshot_owned", "GET", "/v1/snapshots/:id/owned", "Snapshots", "Busca entidade owned do snapshot.", "snapshots"),
    _endpoint("get_snapshot_owned_relationship", "GET", "/v1/snapshots/:id/relationships/owned", "Snapshots", "Busca relacionamento do owned do snapshot.", "snapshots"),
    _endpoint("get_snapshot_position", "GET", "/v1/snapshots/:id/position", "Snapshots", "Busca posicao do snapshot.", "snapshots"),
    _endpoint("get_snapshot_position_relationship", "GET", "/v1/snapshots/:id/relationships/position", "Snapshots", "Busca relacionamento da posicao do snapshot.", "snapshots"),
    _endpoint("create_snapshot", "POST", "/v1/snapshots", "Snapshots", "Cria snapshots ou valuations.", "snapshots"),
    _endpoint("update_snapshot", "PATCH", "/v1/snapshots/:id", "Snapshots", "Atualiza snapshot ou valuation.", "snapshots"),
    _endpoint("update_snapshots", "PATCH", "/v1/snapshots", "Snapshots", "Atualiza snapshots ou valuations em lote.", "snapshots"),
    _endpoint("delete_snapshot", "DELETE", "/v1/snapshots/:id", "Snapshots", "Remove snapshot ou valuation.", "snapshots"),
    _endpoint("delete_snapshots", "DELETE", "/v1/snapshots", "Snapshots", "Remove snapshots ou valuations em lote.", "snapshots"),
    _endpoint("create_transaction", "POST", "/v1/transactions", "Transactions", "Cria uma transacao.", "transactions"),
    _endpoint("create_transactions", "POST", "/v1/transactions", "Transactions", "Cria transacoes em lote.", "transactions"),
    _endpoint("update_transaction", "PATCH", "/v1/transactions/:id", "Transactions", "Atualiza uma transacao.", "transactions"),
    _endpoint("update_transactions", "PATCH", "/v1/transactions", "Transactions", "Atualiza transacoes em lote.", "transactions"),
    _endpoint("get_transaction", "GET", "/v1/transactions/:id", "Transactions", "Busca uma transacao.", "transactions"),
    _endpoint("get_transaction_owner", "GET", "/v1/transactions/:id/owner", "Transactions", "Busca owner direto de uma transacao.", "transactions"),
    _endpoint("get_transaction_owner_relationship", "GET", "/v1/transactions/:id/relationships/owner", "Transactions", "Busca relacionamento de owner da transacao.", "transactions"),
    _endpoint("get_transaction_owned", "GET", "/v1/transactions/:id/owned", "Transactions", "Busca entidade owned da transacao.", "transactions"),
    _endpoint("get_transaction_owned_relationship", "GET", "/v1/transactions/:id/relationships/owned", "Transactions", "Busca relacionamento de owned da transacao.", "transactions"),
    _endpoint("get_transaction_cash_position", "GET", "/v1/transactions/:id/cash_position", "Transactions", "Busca cash position da transacao.", "transactions"),
    _endpoint("get_transaction_cash_account_relationship", "GET", "/v1/transactions/:id/relationships/cash_account", "Transactions", "Busca relacionamento do cash account da transacao.", "transactions"),
    _endpoint("delete_transaction", "DELETE", "/v1/transactions/:id", "Transactions", "Remove uma transacao.", "transactions"),
    _endpoint("delete_transactions", "DELETE", "/v1/transactions", "Transactions", "Remove transacoes em lote.", "transactions"),
    _endpoint("get_transaction_view_results", "GET", "/v1/transactions/views/:id/results", "Transactions", "Extrai resultados de view de transacoes.", "transactions-view"),
    _endpoint("query_transactions", "POST", "/v1/transactions/query", "Transactions", "Consulta transacoes por payload.", "transactions-query"),
    _endpoint("create_transaction_view_job", "POST", "/v1/transaction_jobs", "Transaction Jobs", "Cria job assincrono para view de transacoes.", "transaction-jobs"),
    _endpoint("create_transaction_query_job", "POST", "/v1/transaction_jobs", "Transaction Jobs", "Cria job assincrono para query de transacoes.", "transaction-jobs"),
    _endpoint("list_transaction_jobs", "GET", "/v1/transaction_jobs", "Transaction Jobs", "Lista jobs de transacoes.", "transaction-jobs"),
    _endpoint("get_transaction_job", "GET", "/v1/transaction_jobs/:id", "Transaction Jobs", "Consulta status de job de transacoes.", "transaction-jobs"),
    _endpoint("download_transaction_job", "GET", "/v1/transaction_jobs/:id/download", "Transaction Jobs", "Baixa resultado de job de transacoes.", "transaction-jobs"),
    _endpoint("get_transaction_job_creator", "GET", "/v1/transaction_jobs/:id/creator", "Transaction Jobs", "Busca usuario criador do job de transacoes.", "transaction-jobs"),
    _endpoint("get_transaction_job_creator_relationship", "GET", "/v1/transaction_jobs/:id/relationships/creator", "Transaction Jobs", "Busca relacionamento do criador do job.", "transaction-jobs"),
    _endpoint("delete_transaction_job", "DELETE", "/v1/transaction_jobs/:id", "Transaction Jobs", "Cancela ou remove job de transacoes.", "transaction-jobs"),
    _endpoint("get_entity", "GET", "/v1/entities/:id", "Entities", "Busca uma entidade.", "entities"),
    _endpoint("list_entities", "GET", "/v1/entities", "Entities", "Lista entidades acessiveis.", "entities"),
    _endpoint("create_entity", "POST", "/v1/entities", "Entities", "Cria uma entidade.", "entities"),
    _endpoint("create_entities", "POST", "/v1/entities", "Entities", "Cria entidades em lote.", "entities"),
    _endpoint("update_entity", "PATCH", "/v1/entities/:id", "Entities", "Atualiza uma entidade.", "entities"),
    _endpoint("update_entities", "PATCH", "/v1/entities", "Entities", "Atualiza entidades em lote.", "entities"),
    _endpoint("delete_entity", "DELETE", "/v1/entities/:id", "Entities", "Remove uma entidade.", "entities"),
    _endpoint("delete_entities", "DELETE", "/v1/entities", "Entities", "Remove entidades em lote.", "entities"),
    _endpoint("list_entity_types", "GET", "/v1/entity_types", "Entity Types", "Lista model types.", "model-types"),
    _endpoint("get_entity_type", "GET", "/v1/entity_types/:id", "Entity Types", "Busca model type.", "model-types"),
    _endpoint("update_entity_types", "PATCH", "/v1/entity_types", "Entity Types", "Atualiza model type de entidades.", "model-types"),
    _endpoint("list_external_id_types", "GET", "/v1/external_id_types", "External ID Types", "Lista tipos de external ID.", "external-identifier-types"),
    _endpoint("get_external_id_type", "GET", "/v1/external_id_types/:id", "External ID Types", "Busca tipo de external ID.", "external-identifier-types"),
    _endpoint("create_external_id_type", "POST", "/v1/external_id_types", "External ID Types", "Cria tipo de external ID.", "external-identifier-types"),
    _endpoint("update_external_id_type", "PATCH", "/v1/external_id_types/:id", "External ID Types", "Atualiza tipo de external ID.", "external-identifier-types"),
    _endpoint("delete_external_id_type", "DELETE", "/v1/external_id_types/:id", "External ID Types", "Remove tipo de external ID.", "external-identifier-types"),
    _endpoint("list_groups", "GET", "/v1/groups", "Groups", "Lista grupos acessiveis.", "groups"),
    _endpoint("get_group", "GET", "/v1/groups/:id", "Groups", "Busca grupo pelo ID.", "groups"),
    _endpoint("get_group_member_relationships", "GET", "/v1/groups/:id/relationships/members", "Groups", "Lista relacionamentos de membros do grupo.", "groups"),
    _endpoint("get_group_members", "GET", "/v1/groups/:id/members", "Groups", "Lista detalhes dos membros do grupo.", "groups"),
    _endpoint("get_group_child_groups", "GET", "/v1/groups/:id/child_groups", "Groups", "Lista child groups de um grupo.", "groups"),
    _endpoint("create_group", "POST", "/v1/groups", "Groups", "Cria um grupo.", "groups"),
    _endpoint("create_groups", "POST", "/v1/groups", "Groups", "Cria grupos em lote.", "groups"),
    _endpoint("create_group_child_relationships", "POST", "/v1/groups/:id/relationships/child_groups", "Groups", "Adiciona child groups a um grupo.", "groups"),
    _endpoint("add_group_members", "POST", "/v1/groups/:id/relationships/members", "Groups", "Adiciona membros a um grupo.", "groups"),
    _endpoint("query_groups", "POST", "/v1/groups/query", "Groups", "Busca grupos por nome, tipo ou external ID.", "groups"),
    _endpoint("update_group", "PATCH", "/v1/groups/:id", "Groups", "Atualiza um grupo.", "groups"),
    _endpoint("update_groups", "PATCH", "/v1/groups", "Groups", "Atualiza grupos em lote.", "groups"),
    _endpoint("replace_group_members", "PATCH", "/v1/groups/:id/relationships/members", "Groups", "Substitui membros de um grupo.", "groups"),
    _endpoint("replace_group_child_groups", "PATCH", "/v1/groups/:id/relationships/child_groups", "Groups", "Substitui child groups de um grupo.", "groups"),
    _endpoint("delete_group", "DELETE", "/v1/groups/:id", "Groups", "Remove um grupo.", "groups"),
    _endpoint("delete_groups", "DELETE", "/v1/groups", "Groups", "Remove grupos em lote.", "groups"),
    _endpoint("remove_group_members", "DELETE", "/v1/groups/:id/relationships/members", "Groups", "Remove membros de um grupo.", "groups"),
    _endpoint("list_group_types", "GET", "/v1/group_types", "Group Types", "Lista tipos de grupo.", "group-types"),
    _endpoint("get_group_type", "GET", "/v1/group_types/:id", "Group Types", "Busca tipo de grupo.", "group-types"),
    _endpoint("create_group_type", "POST", "/v1/group_types", "Group Types", "Cria tipo de grupo.", "group-types"),
    _endpoint("update_group_type", "PATCH", "/v1/group_types/:id", "Group Types", "Atualiza tipo de grupo.", "group-types"),
    _endpoint("delete_group_type", "DELETE", "/v1/group_types/:id", "Group Types", "Remove tipo de grupo.", "group-types"),
    _endpoint("get_position", "GET", "/v1/positions/:id", "Positions", "Busca uma posicao.", "positions"),
    _endpoint("list_positions", "GET", "/v1/positions", "Positions", "Lista posicoes.", "positions"),
    _endpoint("get_position_owner", "GET", "/v1/positions/:id/owner", "Positions", "Busca owner de uma posicao.", "positions"),
    _endpoint("get_position_owned", "GET", "/v1/positions/:id/owned", "Positions", "Busca owned de uma posicao.", "positions"),
    _endpoint("get_position_owner_relationship", "GET", "/v1/positions/:id/relationships/owner", "Positions", "Busca relacionamento do owner da posicao.", "positions"),
    _endpoint("get_position_owned_relationship", "GET", "/v1/positions/:id/relationships/owned", "Positions", "Busca relacionamento do owned da posicao.", "positions"),
    _endpoint("create_position", "POST", "/v1/positions", "Positions", "Cria uma posicao aberta.", "positions"),
    _endpoint("create_positions", "POST", "/v1/positions", "Positions", "Cria posicoes abertas em lote.", "positions"),
    _endpoint("update_position", "PATCH", "/v1/positions/:id", "Positions", "Atualiza uma posicao.", "positions"),
    _endpoint("update_positions", "PATCH", "/v1/positions", "Positions", "Atualiza posicoes em lote.", "positions"),
    _endpoint("delete_position", "DELETE", "/v1/positions/:id", "Positions", "Remove uma posicao.", "positions"),
    _endpoint("delete_positions", "DELETE", "/v1/positions", "Positions", "Remove posicoes em lote.", "positions"),
    _endpoint("list_fees", "GET", "/v1/fees", "Fees", "Lista fees.", "fee-rules"),
    _endpoint("get_fee", "GET", "/v1/fees/:fee_id", "Fees", "Busca fee pelo ID.", "fee-rules"),
    _endpoint("get_fee_schedule_relationships_for_fee", "GET", "/v1/fees/:fee_id/relationships/fee_schedules", "Fees", "Lista relacionamentos de fee schedules de um fee.", "fee-rules"),
    _endpoint("get_fee_schedules_for_fee", "GET", "/v1/fees/:fee_id/fee_schedules", "Fees", "Lista fee schedules associados a um fee.", "fee-rules"),
    _endpoint("create_fees", "POST", "/v1/fees", "Fees", "Cria fees.", "fee-rules"),
    _endpoint("replace_fee", "PUT", "/v1/fees/:fee_id", "Fees", "Substitui um fee.", "fee-rules"),
    _endpoint("replace_fees", "PUT", "/v1/fees", "Fees", "Substitui fees em lote.", "fee-rules"),
    _endpoint("delete_fee", "DELETE", "/v1/fees/:fee_id", "Fees", "Remove um fee.", "fee-rules"),
    _endpoint("delete_fees", "DELETE", "/v1/fees", "Fees", "Remove fees em lote.", "fee-rules"),
    _endpoint("list_fee_schedules", "GET", "/v1/fee_schedules", "Fee Schedules", "Lista fee schedules.", "fee-schedules"),
    _endpoint("get_fee_schedule", "GET", "/v1/fee_schedules/:fee_schedule_id", "Fee Schedules", "Busca fee schedule pelo ID.", "fee-schedules"),
    _endpoint("get_fee_relationships_for_fee_schedule", "GET", "/v1/fee_schedules/:fee_schedule_id/relationships/fees", "Fee Schedules", "Lista relacionamentos de fees de um fee schedule.", "fee-schedules"),
    _endpoint("get_fees_for_fee_schedule", "GET", "/v1/fee_schedules/:fee_schedule_id/fees", "Fee Schedules", "Lista fees de um fee schedule.", "fee-schedules"),
    _endpoint("create_fee_schedules", "POST", "/v1/fee_schedules", "Fee Schedules", "Cria fee schedules.", "fee-schedules"),
    _endpoint("associate_fees_to_fee_schedule", "POST", "/v1/fee_schedules/:fee_schedule_id/relationships/fees", "Fee Schedules", "Associa fees a um fee schedule.", "fee-schedules"),
    _endpoint("replace_fee_schedule", "PUT", "/v1/fee_schedules/:fee_schedule_id", "Fee Schedules", "Substitui um fee schedule.", "fee-schedules"),
    _endpoint("replace_fee_schedules", "PUT", "/v1/fee_schedules", "Fee Schedules", "Substitui fee schedules em lote.", "fee-schedules"),
    _endpoint("replace_fees_for_fee_schedule", "PUT", "/v1/fee_schedules/:fee_schedule_id/relationships/fees", "Fee Schedules", "Substitui fees associados a um fee schedule.", "fee-schedules"),
    _endpoint("delete_fee_schedules", "DELETE", "/v1/fee_schedules", "Fee Schedules", "Remove fee schedules em lote.", "fee-schedules"),
    _endpoint("delete_fee_schedule", "DELETE", "/v1/fee_schedules/:fee_schedule_id", "Fee Schedules", "Remove um fee schedule.", "fee-schedules"),
    _endpoint("delete_fee_associations_for_fee_schedule", "DELETE", "/v1/fee_schedules/:fee_schedule_id/relationships/fees", "Fee Schedules", "Remove associacoes de fees do fee schedule.", "fee-schedules"),
    _endpoint("get_billable_portfolio", "GET", "/v1/billable_portfolios/:id", "Billable Portfolios", "Busca configuracao de billing de um portfolio.", "billing"),
    _endpoint("list_billable_portfolios", "GET", "/v1/billable_portfolios", "Billable Portfolios", "Lista configuracoes de billing.", "billing"),
    _endpoint("create_billable_portfolio", "POST", "/v1/billable_portfolios", "Billable Portfolios", "Configura entity ou group para billing.", "billing"),
    _endpoint("update_billable_portfolio_fee_schedule", "PATCH", "/v1/billable_portfolios/:id/relationships/fee_schedules", "Billable Portfolios", "Atualiza fee schedule ou restaura billable portfolio.", "billing"),
    _endpoint("bulk_update_billable_portfolio_fee_schedules", "PATCH", "/v1/billable_portfolios/relationships/fee_schedules", "Billable Portfolios", "Atualiza fee schedules de billable portfolios em lote.", "billing"),
    _endpoint("archive_billable_portfolio", "DELETE", "/v1/billable_portfolios/:id/relationships/fee_schedules", "Billable Portfolios", "Arquiva um billable portfolio.", "billing"),
    _endpoint("bulk_archive_billable_portfolios", "DELETE", "/v1/billable_portfolios/relationships/fee_schedules", "Billable Portfolios", "Arquiva billable portfolios em lote.", "billing"),
    _endpoint("get_audit_trail", "GET", "/v1/audit_trail/:id", "Audit", "Busca evento de audit trail.", "audit"),
    _endpoint("query_audit_trail", "POST", "/v1/audit_trail", "Audit", "Consulta audit trail.", "audit"),
    _endpoint("publish_portal_files", "POST", "/v1/portal/publish_files", "Client Portal", "Publica arquivos no Client Portal.", "client-portal"),
    _endpoint("get_contact", "GET", "/v1/contacts/:id", "Contacts", "Busca contato.", "contacts"),
    _endpoint("list_contacts", "GET", "/v1/contacts", "Contacts", "Lista contatos.", "contacts"),
    _endpoint("get_contact_entity_affiliations", "GET", "/v1/contacts/:contact_id/relationships/entity_affiliations", "Contacts", "Lista afiliacoes de entidades de um contato.", "contacts"),
    _endpoint("get_contact_group_affiliations", "GET", "/v1/contacts/:contact_id/relationships/group_affiliations", "Contacts", "Lista afiliacoes de grupos de um contato.", "contacts"),
    _endpoint("get_contact_default_view_set", "GET", "/v1/contacts/:contact_id/relationships/default_view_set", "Contacts", "Busca default view set de um contato.", "contacts"),
    _endpoint("get_contact_team", "GET", "/v1/contacts/:contact_id/relationships/team", "Contacts", "Busca team de um contato.", "contacts"),
    _endpoint("create_contact", "POST", "/v1/contacts", "Contacts", "Cria contato.", "contacts"),
    _endpoint("add_contact_entity_affiliations", "POST", "/v1/contacts/:contact_id/relationships/entity_affiliations", "Contacts", "Adiciona afiliacoes de entidades ao contato.", "contacts"),
    _endpoint("add_contact_group_affiliations", "POST", "/v1/contacts/:contact_id/relationships/group_affiliations", "Contacts", "Adiciona afiliacoes de grupos ao contato.", "contacts"),
    _endpoint("set_contact_default_view_set", "POST", "/v1/contacts/:contact_id/relationships/default_view_set", "Contacts", "Define default view set do contato.", "contacts"),
    _endpoint("invite_contact", "POST", "/v1/contacts/:contact_id/invite", "Contacts", "Envia convite do Client Portal para contato.", "contacts"),
    _endpoint("update_contact", "PATCH", "/v1/contacts/:contact_id", "Contacts", "Atualiza contato.", "contacts"),
    _endpoint("replace_contact_entity_affiliations", "PATCH", "/v1/contacts/:contact_id/relationships/entity_affiliations", "Contacts", "Substitui afiliacoes de entidades do contato.", "contacts"),
    _endpoint("replace_contact_group_affiliations", "PATCH", "/v1/contacts/:contact_id/relationships/group_affiliations", "Contacts", "Substitui afiliacoes de grupos do contato.", "contacts"),
    _endpoint("replace_contact_team", "PATCH", "/v1/contacts/:contact_id/relationships/team", "Contacts", "Substitui team do contato.", "contacts"),
    _endpoint("restore_contact", "PATCH", "/v1/contacts/:contact_id/restore", "Contacts", "Restaura acesso do contato ao Client Portal.", "contacts"),
    _endpoint("revoke_contact", "PATCH", "/v1/contacts/:contact_id/revoke", "Contacts", "Revoga acesso do contato ao Client Portal.", "contacts"),
    _endpoint("exempt_contact_two_factor", "PATCH", "/v1/contacts/:contact_id/exempt_two_factor_authentication", "Contacts", "Torna 2FA opcional para o contato.", "contacts"),
    _endpoint("require_contact_two_factor", "PATCH", "/v1/contacts/:contact_id/require_two_factor_authentication", "Contacts", "Exige 2FA para o contato.", "contacts"),
    _endpoint("enable_contact_saml", "PATCH", "/v1/contacts/:contact_id/enable_saml", "Contacts", "Habilita SAML/SSO para o contato.", "contacts"),
    _endpoint("disable_contact_saml", "PATCH", "/v1/contacts/:contact_id/disable_saml", "Contacts", "Desabilita SAML/SSO para o contato.", "contacts"),
    _endpoint("delete_contact", "DELETE", "/v1/contacts/:contact_id", "Contacts", "Remove contato.", "contacts"),
    _endpoint("remove_contact_entity_affiliations", "DELETE", "/v1/contacts/:contact_id/relationships/entity_affiliations", "Contacts", "Remove afiliacoes de entidades do contato.", "contacts"),
    _endpoint("remove_contact_group_affiliations", "DELETE", "/v1/contacts/:contact_id/relationships/group_affiliations", "Contacts", "Remove afiliacoes de grupos do contato.", "contacts"),
    _endpoint("remove_contact_default_view_set", "DELETE", "/v1/contacts/:contact_id/relationships/default_view_set", "Contacts", "Remove default view set do contato.", "contacts"),
    _endpoint("remove_contact_team", "DELETE", "/v1/contacts/:contact_id/relationships/team", "Contacts", "Remove team do contato.", "contacts"),
    _endpoint("list_files", "GET", "/v1/files", "Files", "Lista arquivos e pastas.", "files"),
    _endpoint("get_file", "GET", "/v1/files/:id", "Files", "Busca arquivo ou pasta.", "files"),
    _endpoint("download_file", "GET", "/v1/files/:id/download", "Files", "Baixa conteudo bruto de arquivo.", "files"),
    _endpoint("list_archived_files", "GET", "/v1/archive/files", "Files", "Lista arquivos e pastas arquivados.", "files"),
    _endpoint("get_archived_file", "GET", "/v1/archive/files/:id", "Files", "Busca arquivo ou pasta arquivado.", "files"),
    _endpoint("download_archived_file", "GET", "/v1/archive/files/:id/download", "Files", "Baixa arquivo arquivado.", "files"),
    _endpoint("get_file_associated_groups", "GET", "/v1/files/:id/relationships/associated_groups", "Files", "Lista grupos associados ao arquivo.", "files"),
    _endpoint("get_file_associated_entities", "GET", "/v1/files/:id/relationships/associated_entities", "Files", "Lista entidades associadas ao arquivo.", "files"),
    _endpoint("create_file", "POST", "/v1/files", "Files", "Cria arquivo em Addepar.", "files"),
    _endpoint("associate_file_groups", "POST", "/v1/files/:id/relationships/associated_groups", "Files", "Associa grupos ao arquivo.", "files"),
    _endpoint("associate_file_entities", "POST", "/v1/files/:id/relationships/associated_entities", "Files", "Associa entidades ao arquivo.", "files"),
    _endpoint("update_file", "PATCH", "/v1/files/:id", "Files", "Atualiza ou move arquivo/pasta.", "files"),
    _endpoint("replace_file_associated_groups", "PATCH", "/v1/files/:id/relationships/associated_groups", "Files", "Substitui grupos associados ao arquivo.", "files"),
    _endpoint("replace_file_associated_entities", "PATCH", "/v1/files/:id/relationships/associated_entities", "Files", "Substitui entidades associadas ao arquivo.", "files"),
    _endpoint("delete_file", "DELETE", "/v1/files/:id", "Files", "Arquiva arquivo ou pasta.", "files"),
    _endpoint("remove_file_associated_groups", "DELETE", "/v1/files/:id/relationships/associated_groups", "Files", "Remove grupos associados ao arquivo.", "files"),
    _endpoint("remove_file_associated_entities", "DELETE", "/v1/files/:id/relationships/associated_entities", "Files", "Remove entidades associadas ao arquivo.", "files"),
    _endpoint("list_generated_reports", "GET", "/v1/generated_reports", "Generated Reports", "Lista reports gerados.", "generated-reports"),
    _endpoint("get_generated_report", "GET", "/v1/generated_reports/:id", "Generated Reports", "Busca report gerado por job ID.", "generated-reports"),
    _endpoint("get_generated_report_creator", "GET", "/v1/generated_reports/:id/creator", "Generated Reports", "Busca criador do report gerado.", "generated-reports"),
    _endpoint("get_generated_report_zipped_file", "GET", "/v1/generated_reports/:id/zipped_file", "Generated Reports", "Busca metadados do zip gerado.", "generated-reports"),
    _endpoint("download_generated_report_zipped_file", "GET", "/v1/generated_reports/:id/zipped_file/download", "Generated Reports", "Baixa zip de reports gerados.", "generated-reports"),
    _endpoint("create_import", "POST", "/v1/imports", "Import Tool", "Importa dados via Import Tool.", "import-tool"),
    _endpoint("delete_import_data", "DELETE", "/v1/imports", "Import Tool", "Remove dados via Import Tool.", "import-tool"),
    _endpoint("get_import_status", "GET", "/v1/imports/:id", "Import Tool", "Consulta status de import.", "import-tool"),
    _endpoint("get_import_results", "GET", "/v1/import_results/:id", "Import Tool", "Consulta resultados de import.", "import-tool"),
    _endpoint("create_report_generation_job", "POST", "/v1/report_generation_job", "Report Generation", "Cria job de geracao de report.", "report-generation"),
    _endpoint("list_reports", "GET", "/v1/reports", "Report List", "Lista reports disponiveis para geracao.", "report-list"),
    _endpoint("get_role", "GET", "/v1/roles/:id", "Roles", "Busca role.", "roles"),
    _endpoint("list_roles", "GET", "/v1/roles", "Roles", "Lista roles.", "roles"),
    _endpoint("get_role_assigned_user_relationships", "GET", "/v1/roles/:id/relationships/assigned_users", "Roles", "Lista relacionamentos de usuarios atribuidos a role.", "roles"),
    _endpoint("get_role_assigned_users", "GET", "/v1/roles/:id/assigned_users", "Roles", "Lista usuarios atribuidos a role.", "roles"),
    _endpoint("assign_role_users", "POST", "/v1/roles/:id/relationships/assigned_users", "Roles", "Atribui usuarios a role.", "roles"),
    _endpoint("replace_role_users", "PATCH", "/v1/roles/:id/relationships/assigned_users", "Roles", "Substitui usuarios atribuidos a role.", "roles"),
    _endpoint("remove_role_users", "DELETE", "/v1/roles/:id/relationships/assigned_users", "Roles", "Remove usuarios atribuidos a role.", "roles"),
    _endpoint("list_allocation_models", "GET", "/v1/allocation_models", "Target Allocations", "Lista allocation models.", "target-allocations"),
    _endpoint("get_allocation_model", "GET", "/v1/allocation_models/:id", "Target Allocations", "Busca allocation model.", "target-allocations"),
    _endpoint("create_allocation_model", "POST", "/v1/allocation_models", "Target Allocations", "Cria allocation model.", "target-allocations"),
    _endpoint("update_allocation_model", "PATCH", "/v1/allocation_models/:id", "Target Allocations", "Atualiza allocation model.", "target-allocations"),
    _endpoint("delete_allocation_model", "DELETE", "/v1/allocation_models/:id", "Target Allocations", "Remove allocation model.", "target-allocations"),
    _endpoint("list_allocation_templates", "GET", "/v1/allocation_templates", "Target Allocations", "Lista allocation templates.", "target-allocations"),
    _endpoint("get_allocation_template", "GET", "/v1/allocation_templates/:id", "Target Allocations", "Busca allocation template.", "target-allocations"),
    _endpoint("create_allocation_template", "POST", "/v1/allocation_templates", "Target Allocations", "Cria allocation template.", "target-allocations"),
    _endpoint("update_allocation_template", "PATCH", "/v1/allocation_templates/:id", "Target Allocations", "Atualiza allocation template.", "target-allocations"),
    _endpoint("replace_allocation_template", "PUT", "/v1/allocation_templates/:id", "Target Allocations", "Substitui allocation template.", "target-allocations"),
    _endpoint("delete_allocation_template", "DELETE", "/v1/allocation_templates/:id", "Target Allocations", "Remove allocation template.", "target-allocations"),
    _endpoint("list_teams", "GET", "/v1/teams", "Teams", "Lista teams.", "teams"),
    _endpoint("get_team", "GET", "/v1/teams/:id", "Teams", "Busca team.", "teams"),
    _endpoint("get_team_member_relationships", "GET", "/v1/teams/:id/relationships/members", "Teams", "Lista relacionamentos de membros do team.", "teams"),
    _endpoint("create_team", "POST", "/v1/teams", "Teams", "Cria team.", "teams"),
    _endpoint("add_team_members", "POST", "/v1/teams/:id/relationships/members", "Teams", "Adiciona usuarios ao team.", "teams"),
    _endpoint("update_team", "PATCH", "/v1/teams/:id", "Teams", "Atualiza team.", "teams"),
    _endpoint("replace_team_members", "PATCH", "/v1/teams/:id/relationships/members", "Teams", "Substitui usuarios do team.", "teams"),
    _endpoint("delete_team", "DELETE", "/v1/teams/:id", "Teams", "Remove team.", "teams"),
    _endpoint("remove_team_members", "DELETE", "/v1/teams/:id/relationships/members", "Teams", "Remove usuarios do team.", "teams"),
    _endpoint("get_user", "GET", "/v1/users/:id", "Users", "Busca usuario.", "users"),
    _endpoint("list_users", "GET", "/v1/users", "Users", "Lista usuarios.", "users"),
    _endpoint("get_current_user", "GET", "/v1/users/me", "Users", "Busca usuario autenticado.", "users"),
    _endpoint("get_user_assigned_role", "GET", "/v1/users/:user_id/relationships/assigned_role", "Users", "Busca role atribuido ao usuario.", "users"),
    _endpoint("get_user_permissioned_entities", "GET", "/v1/users/:user_id/relationships/permissioned_entities", "Users", "Lista entidades permissionadas do usuario.", "users"),
    _endpoint("get_user_permissioned_groups", "GET", "/v1/users/:user_id/relationships/permissioned_groups", "Users", "Lista grupos permissionados do usuario.", "users"),
    _endpoint("query_users_by_email", "POST", "/v1/users/email_query", "Users", "Busca usuarios por email.", "users"),
    _endpoint("query_users_by_external_id", "POST", "/v1/users/external_user_id_query", "Users", "Busca usuarios por external user ID.", "users"),
    _endpoint("create_user", "POST", "/v1/users", "Users", "Cria usuario.", "users"),
    _endpoint("add_user_permissioned_entities", "POST", "/v1/users/:id/relationships/permissioned_entities", "Users", "Concede acesso do usuario a entidades.", "users"),
    _endpoint("add_user_permissioned_groups", "POST", "/v1/users/:id/relationships/permissioned_groups", "Users", "Concede acesso do usuario a grupos.", "users"),
    _endpoint("update_user", "PATCH", "/v1/users/:id", "Users", "Atualiza usuario.", "users"),
    _endpoint("update_user_assigned_role", "PATCH", "/v1/users/:id/relationships/assigned_role", "Users", "Atualiza role do usuario.", "users"),
    _endpoint("delete_user", "DELETE", "/v1/users/:id", "Users", "Remove usuario.", "users"),
    _endpoint("remove_user_permissioned_entities", "DELETE", "/v1/users/:id/relationships/permissioned_entities", "Users", "Remove acesso do usuario a entidades.", "users"),
    _endpoint("remove_user_permissioned_groups", "DELETE", "/v1/users/:id/relationships/permissioned_groups", "Users", "Remove acesso do usuario a grupos.", "users"),
    _endpoint("get_view_set", "GET", "/v1/view_sets/:id", "View Sets", "Busca view set.", "view-sets"),
    _endpoint("list_view_sets", "GET", "/v1/view_sets", "View Sets", "Lista view sets.", "view-sets"),
)


ENDPOINTS_BY_NAME: dict[str, AddeparEndpoint] = {endpoint.name: endpoint for endpoint in ENDPOINTS}


class addepar:
    """Cliente POO para chamadas futuras da API Addepar.

    Variaveis de ambiente aceitas:
    - ADDEPAR_BASE_URL ou ADDEPAR_FIRM_DOMAIN
    - ADDEPAR_FIRM_ID, addepar_firm, ADDEPAR_FIRM ou ADDEPAR_FIRMID
    - ADDEPAR_API_KEY ou ADDEPAR_KEY
    - ADDEPAR_API_SECRET, ADDEPAR_API_TOKEN, ADDEPAR_SECRET ou ADDEPAR_TOKEN
    - ADDEPAR_BEARER_TOKEN, ADDEPAR_ACCESS_TOKEN ou ADDEPAR_OAUTH_TOKEN
    """

    endpoints = ENDPOINTS
    endpoints_by_name = ENDPOINTS_BY_NAME

    def __init__(
        self,
        *,
        base_url: str | None = None,
        firm_domain: str | None = None,
        firm_id: str | int | None = None,
        api_key: str | None = None,
        api_secret: str | None = None,
        bearer_token: str | None = None,
        timeout: int = 60,
        session: requests.Session | None = None,
        cache: CacheAddepar | bool | None = None,
        rate_limiter: ControleTaxaAddepar | bool | None = None,
        load_env: bool = True,
    ) -> None:
        if load_env:
            carregar_env_addepar()

        self.base_url = self._normalize_base_url(base_url or _env("ADDEPAR_BASE_URL"), firm_domain)
        self.firm_id = str(
            firm_id
            or _env(
                "ADDEPAR_FIRM_ID",
                "addepar_firm",
                "ADDEPAR_FIRM",
                "ADDEPAR_FIRMID",
                "ADDEPAR_FIRM_NUMBER",
            )
            or ""
        ).strip()
        self.api_key = api_key or _env("ADDEPAR_API_KEY", "ADDEPAR_KEY")
        self.api_secret = (
            api_secret
            or _env("ADDEPAR_API_SECRET", "ADDEPAR_SECRET", "ADDEPAR_API_TOKEN", "ADDEPAR_TOKEN")
        )
        self.bearer_token = (
            bearer_token
            or _env("ADDEPAR_BEARER_TOKEN", "ADDEPAR_ACCESS_TOKEN", "ADDEPAR_OAUTH_TOKEN")
        )
        self.timeout = timeout
        self.session = session or requests.Session()
        if cache is None:
            self.cache: CacheAddepar | None = CacheAddepar()
        elif cache is False:
            self.cache = None
        elif cache is True:
            self.cache = CacheAddepar(habilitado=True)
        else:
            self.cache = cache
        # O orcamento e da empresa, nao da credencial: os tres servicos rodam em
        # processos separados e disputam o mesmo teto, entao a contagem fica num
        # arquivo compartilhado. Ver shared/rate_limit.py.
        if rate_limiter is None:
            self.rate_limiter: ControleTaxaAddepar | None = controle_padrao()
        elif rate_limiter is False:
            self.rate_limiter = None
        elif rate_limiter is True:
            self.rate_limiter = ControleTaxaAddepar()
        else:
            self.rate_limiter = rate_limiter

    @staticmethod
    def _normalize_base_url(base_url: str | None, firm_domain: str | None = None) -> str:
        domain = firm_domain or os.getenv("ADDEPAR_FIRM_DOMAIN")
        if base_url:
            url = base_url.strip().rstrip("/")
        elif domain:
            domain = domain.strip()
            if domain.startswith("http://") or domain.startswith("https://"):
                url = domain.rstrip("/")
            else:
                url = f"https://{domain}.addepar.com/api"
        else:
            url = "https://api.addepar.com"

        if url.endswith("/v1"):
            url = url[:-3]
        return url.rstrip("/")

    def list_endpoints(self, category: str | None = None, method: str | None = None) -> list[dict[str, str]]:
        category_filter = category.casefold() if category else None
        method_filter = method.upper() if method else None
        rows = []
        for endpoint in self.endpoints:
            if category_filter and endpoint.category.casefold() != category_filter:
                continue
            if method_filter and endpoint.method != method_filter:
                continue
            rows.append(
                {
                    "name": endpoint.name,
                    "method": endpoint.method,
                    "path": endpoint.path,
                    "category": endpoint.category,
                    "description": endpoint.description,
                    "docs_url": endpoint.docs_url,
                }
            )
        return rows

    def endpoint(self, name: str) -> AddeparEndpoint:
        try:
            return self.endpoints_by_name[name]
        except KeyError as exc:
            raise KeyError(f"Endpoint Addepar nao mapeado: {name}") from exc

    def call(
        self,
        name: str,
        *,
        path_params: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        payload: Any | None = None,
        data: Any | None = None,
        files: Any | None = None,
        headers: dict[str, str] | None = None,
        raw: bool = False,
    ) -> Any:
        endpoint = self.endpoint(name)
        return self.request(
            endpoint.method,
            endpoint.path,
            path_params=path_params,
            params=params,
            payload=payload,
            data=data,
            files=files,
            headers=headers,
            raw=raw,
        )

    def get(self, path: str, **kwargs: Any) -> Any:
        return self.request("GET", path, **kwargs)

    def post(self, path: str, **kwargs: Any) -> Any:
        return self.request("POST", path, **kwargs)

    def patch(self, path: str, **kwargs: Any) -> Any:
        return self.request("PATCH", path, **kwargs)

    def put(self, path: str, **kwargs: Any) -> Any:
        return self.request("PUT", path, **kwargs)

    def delete(self, path: str, **kwargs: Any) -> Any:
        return self.request("DELETE", path, **kwargs)

    def request(
        self,
        method: str,
        path: str,
        *,
        path_params: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        payload: Any | None = None,
        data: Any | None = None,
        files: Any | None = None,
        headers: dict[str, str] | None = None,
        raw: bool = False,
    ) -> Any:
        if payload is not None and data is not None:
            raise ValueError("Use payload para JSON ou data/files para multipart/form, nao ambos.")

        method = method.upper()
        rendered_path = self._render_path(path, path_params or {})
        if rendered_path.startswith(("http://", "https://")):
            url = rendered_path
        else:
            url = f"{self.base_url}/{rendered_path.lstrip('/')}"
        request_headers = self._headers(headers, has_json=payload is not None, has_files=files is not None)
        auth = self._auth()

        response = None
        cacheavel = self.cache is not None and data is None and files is None
        if cacheavel:
            response = self.cache.resposta_cacheada(
                method,
                url,
                params=params,
                payload=payload,
                headers=request_headers,
            )

        if response is None:
            # A reserva fica aqui dentro de proposito: resposta servida do cache
            # nao encosta na rede e nao pode consumir orcamento.
            if self.rate_limiter is not None:
                self.rate_limiter.reservar(method, rendered_path)

            response = self.session.request(
                method,
                url,
                params=params,
                json=payload,
                data=data,
                files=files,
                headers=request_headers,
                auth=auth,
                timeout=self.timeout,
            )
            if self.rate_limiter is not None:
                # Registra antes de levantar erro: o 429 traz o tempo de bloqueio
                # que os outros processos precisam respeitar.
                self.rate_limiter.registrar_resposta(response)
            if cacheavel and response.status_code < 400:
                self.cache.armazenar(
                    method,
                    url,
                    response,
                    params=params,
                    payload=payload,
                    headers=request_headers,
                )
            # a escrita so invalida depois de a API aceitar; um POST que falhou
            # nao mudou nada do outro lado e o cache continua valendo
            if self.cache is not None and response.status_code < 400:
                self.cache.invalidar_escrita(method, url)

        if response.status_code >= 400:
            raise AddeparAPIError(response)
        if raw:
            return response
        if response.status_code == 204 or not response.content:
            return None
        content_type = response.headers.get("Content-Type", "")
        if "json" in content_type:
            return response.json()
        return response.text

    def _headers(
        self,
        extra_headers: dict[str, str] | None = None,
        *,
        has_json: bool,
        has_files: bool,
    ) -> dict[str, str]:
        if not self.firm_id:
            raise ValueError(
                "Defina ADDEPAR_FIRM_ID no ambiente/key.env, ou passe firm_id=... ao criar addepar(). "
                "Esse valor e o ID numerico da firma usado no header Addepar-Firm."
            )

        headers = {
            "Addepar-Firm": self.firm_id,
            "Accept": "application/vnd.api+json",
        }
        if has_json and not has_files:
            headers["Content-Type"] = "application/vnd.api+json"
        if self.bearer_token:
            headers["Authorization"] = f"Bearer {self.bearer_token}"
        if extra_headers:
            headers.update(extra_headers)
        return headers

    def _auth(self) -> HTTPBasicAuth | None:
        if self.bearer_token:
            return None
        if not self.api_key or not self.api_secret:
            raise ValueError(
                "Defina ADDEPAR_API_KEY e ADDEPAR_API_SECRET/ADDEPAR_TOKEN, "
                "ou ADDEPAR_BEARER_TOKEN para OAuth."
            )
        return HTTPBasicAuth(self.api_key, self.api_secret)

    @staticmethod
    def _render_path(path: str, path_params: dict[str, Any]) -> str:
        values = {str(key): value for key, value in path_params.items()}

        def replace(match: re.Match[str]) -> str:
            raw_key = match.group(1)
            candidates = (raw_key, raw_key.replace("-", "_"))
            for key in candidates:
                if key in values:
                    return quote(str(values[key]), safe="")
            raise ValueError(f"Parametro de path ausente para :{raw_key}")

        return re.sub(r":([A-Za-z][A-Za-z0-9_-]*)", replace, path)


DEFAULT_PORTFOLIO_TYPE = "FIRM_CLIENTS"
DEFAULT_PORTFOLIO_ID = 1
DEFAULT_CLIENT_GROUPINGS = ["client"]
DEFAULT_POSITION_GROUPINGS = ["client", "holding_account", "security"]
DEFAULT_ALLOCATION_GROUPINGS = ["client", "asset_class"]
DEFAULT_VENCIMENTOS_COLUMNS = ["maturity_date", "value"]
DEFAULT_CUPOM_COLUMNS = [
    "next_pay_date",
    "coupon_rate",
    "accrued_income",
    "projected_cashflow",
    "value",
]
DEFAULT_POSICAO_COLUMNS = ["value", "maturity_date"]


def _as_date(value: date | datetime | str | None) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return datetime.fromisoformat(str(value)[:10]).date()


def proxima_semana(data_base: date | datetime | str | None = None) -> Periodo:
    base = _as_date(data_base) or date.today()
    inicio = base + timedelta(days=(7 - base.weekday()))
    fim = inicio + timedelta(days=6)
    return Periodo(inicio=inicio, fim=fim)


def _normalizar_atributos(items: list[str | dict[str, Any]] | tuple[str | dict[str, Any], ...]) -> list[dict[str, Any]]:
    normalizados: list[dict[str, Any]] = []
    for item in items:
        if isinstance(item, dict):
            normalizados.append(dict(item))
        else:
            normalizados.append({"key": str(item)})
    return normalizados


def montar_portfolio_query_payload(
    *,
    columns: list[str | dict[str, Any]] | tuple[str | dict[str, Any], ...],
    groupings: list[str | dict[str, Any]] | tuple[str | dict[str, Any], ...],
    start_date: date | datetime | str,
    end_date: date | datetime | str,
    portfolio_type: str = DEFAULT_PORTFOLIO_TYPE,
    portfolio_id: int | list[int] = DEFAULT_PORTFOLIO_ID,
    filters: list[dict[str, Any]] | None = None,
    hide_previous_holdings: bool = True,
    **extra_attributes: Any,
) -> dict[str, Any]:
    attributes: dict[str, Any] = {
        "columns": _normalizar_atributos(columns),
        "groupings": _normalizar_atributos(groupings),
        "portfolio_type": portfolio_type,
        "portfolio_id": portfolio_id,
        "start_date": (_as_date(start_date) or date.today()).isoformat(),
        "end_date": (_as_date(end_date) or date.today()).isoformat(),
        "hide_previous_holdings": hide_previous_holdings,
    }
    if filters:
        attributes["filters"] = filters
    attributes.update({key: value for key, value in extra_attributes.items() if value is not None})
    return {"data": {"type": "portfolio_query", "attributes": attributes}}


def _client(client: addepar | None = None) -> addepar:
    return client or addepar()


def portfolio_total_from_response(response: dict[str, Any]) -> dict[str, Any]:
    data = response.get("data") or {}
    attributes = data.get("attributes") or {}
    total = attributes.get("total")
    if isinstance(total, dict):
        return total
    return attributes if isinstance(attributes, dict) else {}


def portfolio_response_to_dataframe(
    response: dict[str, Any],
    *,
    include_total: bool = False,
) -> pd.DataFrame:
    total = portfolio_total_from_response(response)
    if not total:
        return pd.DataFrame()

    rows: list[dict[str, Any]] = []

    def walk(
        node: dict[str, Any],
        context: dict[str, Any] | None = None,
        path: list[str] | None = None,
        level: int = 0,
    ) -> None:
        context = dict(context or {})
        path = list(path or [])
        grouping = node.get("grouping")
        name = node.get("name")
        entity_id = node.get("entity_id")
        next_context = dict(context)
        next_path = path + ([str(name)] if name else [])

        if grouping:
            next_context[grouping] = name
            if entity_id is not None:
                next_context[f"{grouping}_entity_id"] = entity_id

        row = {
            **next_context,
            "level": level,
            "grouping": grouping,
            "name": name,
            "entity_id": entity_id,
            "path": " / ".join(next_path),
        }
        row.update(node.get("columns") or {})
        if include_total or grouping:
            rows.append(row)

        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child, next_context, next_path, level + 1)

    walk(total, {}, [], 0)
    return pd.DataFrame(rows)


def query_portfolio_dataframe(
    client: addepar | None = None,
    *,
    payload: dict[str, Any] | None = None,
    include_total: bool = False,
    **query_kwargs: Any,
) -> pd.DataFrame:
    api = _client(client)
    request_payload = payload or montar_portfolio_query_payload(**query_kwargs)
    response = api.query_portfolio(payload=request_payload)
    return portfolio_response_to_dataframe(response, include_total=include_total)


def _paginar_jsonapi(
    client: addepar,
    endpoint_name: str,
    *,
    params: dict[str, Any] | None = None,
    max_pages: int | None = None,
) -> list[dict[str, Any]]:
    data: list[dict[str, Any]] = []
    page_count = 0
    response = client.call(endpoint_name, params=params)

    while True:
        page_count += 1
        page_data = response.get("data") if isinstance(response, dict) else None
        if isinstance(page_data, list):
            data.extend(item for item in page_data if isinstance(item, dict))
        elif isinstance(page_data, dict):
            data.append(page_data)

        if max_pages is not None and page_count >= max_pages:
            break

        next_url = ((response.get("links") or {}).get("next") if isinstance(response, dict) else None)
        if not next_url:
            break
        response = client.get(str(next_url))

    return data


def jsonapi_items_to_dataframe(items: list[dict[str, Any]]) -> pd.DataFrame:
    rows: list[dict[str, Any]] = []
    for item in items:
        row: dict[str, Any] = {
            "id": item.get("id"),
            "type": item.get("type"),
        }
        attrs = item.get("attributes") or {}
        if isinstance(attrs, dict):
            row.update(attrs)

        relationships = item.get("relationships") or {}
        if isinstance(relationships, dict):
            for rel_name, rel in relationships.items():
                rel_data = rel.get("data") if isinstance(rel, dict) else None
                if isinstance(rel_data, list):
                    row[f"{rel_name}_ids"] = [
                        child.get("id") for child in rel_data if isinstance(child, dict)
                    ]
                elif isinstance(rel_data, dict):
                    row[f"{rel_name}_id"] = rel_data.get("id")
                    row[f"{rel_name}_type"] = rel_data.get("type")

        links = item.get("links") or {}
        if isinstance(links, dict) and links.get("self"):
            row["self_link"] = links.get("self")
        rows.append(row)
    return pd.DataFrame(rows)


def normalizar_daily_returns(retornos: Any) -> list[dict[str, Any]]:
    """Normaliza retornos diarios para o formato aceito pelo Imported Benchmark Data."""
    if isinstance(retornos, pd.DataFrame):
        date_col = next(
            (col for col in ("date", "data", "Data", "data_retorno", "Data Retorno") if col in retornos.columns),
            None,
        )
        value_col = next(
            (
                col
                for col in (
                    "value",
                    "valor",
                    "Valor",
                    "retorno",
                    "Retorno",
                    "daily_return",
                    "return",
                )
                if col in retornos.columns
            ),
            None,
        )
        if not date_col or not value_col:
            raise ValueError("DataFrame de retornos precisa ter colunas de data e valor.")
        items = [
            {"date": row[date_col], "value": row[value_col]}
            for row in retornos[[date_col, value_col]].to_dict("records")
        ]
    elif isinstance(retornos, dict):
        items = [{"date": key, "value": value} for key, value in retornos.items()]
    else:
        items = list(retornos or [])

    por_data: dict[str, float] = {}
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Cada retorno deve ser dict com date/value, ou use DataFrame/dict data->valor.")
        raw_date = item.get("date", item.get("data"))
        raw_value = item.get("value", item.get("valor", item.get("retorno", item.get("return"))))
        parsed_date = _as_date(raw_date)
        if parsed_date is None:
            raise ValueError(f"Data invalida no retorno de benchmark: {raw_date!r}")
        if raw_value is None or pd.isna(raw_value):
            raise ValueError(f"Valor invalido no retorno de benchmark para {parsed_date.isoformat()}.")
        por_data[parsed_date.isoformat()] = float(raw_value)

    return [{"date": data, "value": por_data[data]} for data in sorted(por_data)]


def imported_benchmark_data_payload(
    benchmark_id: str | int,
    retornos: Any,
) -> dict[str, Any]:
    """Monta o payload JSON:API para PATCH /v1/imported_benchmark_data/:id."""
    return {
        "data": {
            "id": str(benchmark_id),
            "type": "imported_benchmark_data",
            "attributes": {
                "daily_returns": normalizar_daily_returns(retornos),
            },
        }
    }


def _daily_returns_response_to_dataframe(response: Any) -> pd.DataFrame:
    data = response.get("data") if isinstance(response, dict) else None
    attributes = data.get("attributes") if isinstance(data, dict) else None
    daily_returns = attributes.get("daily_returns") if isinstance(attributes, dict) else []
    records = normalizar_daily_returns(daily_returns)
    return pd.DataFrame(records, columns=["date", "value"])


def buscar_retornos_benchmark_importado(
    client: addepar | None = None,
    *,
    benchmark_id: str | int,
) -> pd.DataFrame:
    """Busca os retornos diarios ja existentes de um benchmark importado."""
    api = _client(client)
    response = api.get_imported_benchmark_data(id=benchmark_id)
    return _daily_returns_response_to_dataframe(response)


def listar_benchmarks(
    client: addepar | None = None,
    *,
    params: dict[str, Any] | None = None,
    page_limit: int = 500,
    max_pages: int | None = None,
) -> pd.DataFrame:
    """Lista benchmarks em DataFrame para localizar o ID pelo nome."""
    api = _client(client)
    request_params = {"page[limit]": page_limit}
    if params:
        request_params.update(params)
    items = _paginar_jsonapi(api, "list_benchmarks", params=request_params, max_pages=max_pages)
    return jsonapi_items_to_dataframe(items)


def buscar_benchmark_por_nome(
    client: addepar | None = None,
    *,
    nome: str,
    exato: bool = True,
    case_sensitive: bool = False,
    params: dict[str, Any] | None = None,
    page_limit: int = 500,
    max_pages: int | None = None,
) -> pd.DataFrame:
    """Busca benchmarks pelo nome usando GET /v1/benchmarks."""
    df = listar_benchmarks(
        client=client,
        params=params,
        page_limit=page_limit,
        max_pages=max_pages,
    )
    if df.empty or "name" not in df.columns:
        return df

    nomes = df["name"].astype(str)
    alvo = str(nome)
    if not case_sensitive:
        nomes = nomes.str.casefold()
        alvo = alvo.casefold()

    if exato:
        mask = nomes.eq(alvo)
    else:
        mask = nomes.str.contains(re.escape(alvo), na=False)
    return df[mask].reset_index(drop=True)


def comparar_retornos_benchmark_importado(
    client: addepar | None = None,
    *,
    benchmark_id: str | int,
    retornos: Any,
    tolerancia: float = 0.0,
) -> dict[str, pd.DataFrame]:
    """Compara retornos novos com os retornos existentes no Addepar."""
    atuais = buscar_retornos_benchmark_importado(client=client, benchmark_id=benchmark_id)
    entrada = pd.DataFrame(normalizar_daily_returns(retornos), columns=["date", "value"])

    atual_por_data = (
        atuais.set_index("date")["value"].to_dict()
        if not atuais.empty
        else {}
    )
    novos: list[dict[str, Any]] = []
    alterados: list[dict[str, Any]] = []
    iguais: list[dict[str, Any]] = []

    for row in entrada.to_dict("records"):
        data = row["date"]
        valor_novo = float(row["value"])
        if data not in atual_por_data:
            novos.append({"date": data, "value": valor_novo})
            continue

        valor_atual = float(atual_por_data[data])
        if abs(valor_atual - valor_novo) <= tolerancia:
            iguais.append({"date": data, "value": valor_novo})
        else:
            alterados.append(
                {
                    "date": data,
                    "value_atual": valor_atual,
                    "value_novo": valor_novo,
                    "diferenca": valor_novo - valor_atual,
                }
            )

    return {
        "atuais": atuais,
        "entrada": entrada,
        "novos": pd.DataFrame(novos, columns=["date", "value"]),
        "alterados": pd.DataFrame(
            alterados,
            columns=["date", "value_atual", "value_novo", "diferenca"],
        ),
        "iguais": pd.DataFrame(iguais, columns=["date", "value"]),
    }


def imputar_retornos_benchmark_importado(
    client: addepar | None = None,
    *,
    benchmark_id: str | int,
    retornos: Any,
    sobrescrever: bool = False,
    dry_run: bool = True,
    tolerancia: float = 0.0,
    batch_size: int = 500,
) -> dict[str, Any]:
    """Verifica retornos existentes e imputa retornos novos em benchmark importado.

    Por seguranca, `sobrescrever=False` envia apenas datas que ainda nao existem.
    Use `dry_run=True` para revisar o payload antes do PATCH.
    """
    api = _client(client)
    if batch_size <= 0 or batch_size > 500:
        raise ValueError("batch_size deve ficar entre 1 e 500 para imported benchmark data.")

    comparacao = comparar_retornos_benchmark_importado(
        client=api,
        benchmark_id=benchmark_id,
        retornos=retornos,
        tolerancia=tolerancia,
    )

    enviar = comparacao["novos"].copy()
    if sobrescrever and not comparacao["alterados"].empty:
        alterados = comparacao["alterados"][["date", "value_novo"]].rename(
            columns={"value_novo": "value"}
        )
        if enviar.empty:
            enviar = alterados.copy()
        else:
            enviar = pd.concat([enviar, alterados], ignore_index=True)
        enviar = enviar.sort_values("date", kind="mergesort").reset_index(drop=True)

    payload = imported_benchmark_data_payload(benchmark_id, enviar) if not enviar.empty else None
    responses: list[Any] = []
    if payload is not None and not dry_run:
        for start in range(0, len(enviar), batch_size):
            chunk = enviar.iloc[start : start + batch_size].reset_index(drop=True)
            chunk_payload = imported_benchmark_data_payload(benchmark_id, chunk)
            responses.append(
                api.update_imported_benchmark_data(
                    id=benchmark_id,
                    payload=chunk_payload,
                )
            )

    return {
        "benchmark_id": str(benchmark_id),
        "dry_run": dry_run,
        "sobrescrever": sobrescrever,
        "batch_size": batch_size,
        "batches": 0 if enviar.empty else (len(enviar) + batch_size - 1) // batch_size,
        "payload": payload,
        "response": responses[-1] if responses else None,
        "responses": responses,
        "enviar": enviar,
        **comparacao,
    }


def listar_atributos(
    client: addepar | None = None,
    *,
    params: dict[str, Any] | None = None,
    page_limit: int = 2000,
    max_pages: int | None = None,
) -> pd.DataFrame:
    api = _client(client)
    request_params = {"page[limit]": page_limit}
    if params:
        request_params.update(params)
    items = _paginar_jsonapi(api, "list_attributes", params=request_params, max_pages=max_pages)
    return jsonapi_items_to_dataframe(items)


def listar_entidades(
    client: addepar | None = None,
    *,
    params: dict[str, Any] | None = None,
    page_limit: int = 2000,
    max_pages: int | None = None,
) -> pd.DataFrame:
    api = _client(client)
    request_params = {"page[limit]": page_limit}
    if params:
        request_params.update(params)
    items = _paginar_jsonapi(api, "list_entities", params=request_params, max_pages=max_pages)
    return jsonapi_items_to_dataframe(items)


def listar_clientes(
    client: addepar | None = None,
    *,
    source: str = "portfolio",
    data_base: date | datetime | str | None = None,
    portfolio_type: str = DEFAULT_PORTFOLIO_TYPE,
    portfolio_id: int | list[int] = DEFAULT_PORTFOLIO_ID,
    value_key: str = "value",
    model_types: tuple[str, ...] | list[str] | None = ("PERSON_NODE",),
    params: dict[str, Any] | None = None,
    page_limit: int = 500,
    max_pages: int | None = None,
    **query_options: Any,
) -> pd.DataFrame:
    if source not in {"portfolio", "entities"}:
        raise ValueError('source deve ser "portfolio" ou "entities".')

    if source == "portfolio":
        base = _as_date(data_base) or date.today()
        df = query_portfolio_dataframe(
            client=client,
            columns=[value_key],
            groupings=DEFAULT_CLIENT_GROUPINGS,
            start_date=base,
            end_date=base,
            portfolio_type=portfolio_type,
            portfolio_id=portfolio_id,
            include_total=False,
            **query_options,
        )
        if df.empty:
            return df
        df = df[df["grouping"].eq("client")].copy()
        if df.empty:
            return df.reset_index(drop=True)
        df["id"] = df.get("client_entity_id", df.get("entity_id"))
        df["cliente"] = df.get("client", df.get("name"))
        preferred = [col for col in ("id", "cliente", value_key, "path", "entity_id") if col in df.columns]
        remaining = [col for col in df.columns if col not in preferred]
        return df[preferred + remaining].sort_values("cliente").reset_index(drop=True)

    df = listar_entidades(
        client=client,
        params=params,
        page_limit=page_limit,
        max_pages=max_pages,
    )
    if df.empty:
        return df
    if model_types and "model_type" in df.columns:
        allowed = {str(model_type).upper() for model_type in model_types}
        df = df[df["model_type"].astype(str).str.upper().isin(allowed)].copy()
    nome_cols = [col for col in ("display_name", "original_name", "name") if col in df.columns]
    if nome_cols:
        df["cliente"] = df[nome_cols].bfill(axis=1).iloc[:, 0]
    return df.sort_values("cliente" if "cliente" in df.columns else "id").reset_index(drop=True)


def buscar_posicao_clientes(
    client: addepar | None = None,
    *,
    data_base: date | datetime | str | None = None,
    portfolio_type: str = DEFAULT_PORTFOLIO_TYPE,
    portfolio_id: int | list[int] = DEFAULT_PORTFOLIO_ID,
    columns: list[str | dict[str, Any]] | None = None,
    groupings: list[str | dict[str, Any]] | None = None,
    filters: list[dict[str, Any]] | None = None,
    include_total: bool = False,
    **query_options: Any,
) -> pd.DataFrame:
    base = _as_date(data_base) or date.today()
    return query_portfolio_dataframe(
        client=client,
        columns=columns or DEFAULT_POSICAO_COLUMNS,
        groupings=groupings or DEFAULT_POSITION_GROUPINGS,
        start_date=base,
        end_date=base,
        portfolio_type=portfolio_type,
        portfolio_id=portfolio_id,
        filters=filters,
        include_total=include_total,
        **query_options,
    )


def buscar_alocacao_clientes(
    client: addepar | None = None,
    *,
    data_base: date | datetime | str | None = None,
    portfolio_type: str = DEFAULT_PORTFOLIO_TYPE,
    portfolio_id: int | list[int] = DEFAULT_PORTFOLIO_ID,
    value_key: str = "value",
    filters: list[dict[str, Any]] | None = None,
    include_total: bool = False,
    **query_options: Any,
) -> pd.DataFrame:
    base = _as_date(data_base) or date.today()
    return query_portfolio_dataframe(
        client=client,
        columns=[value_key],
        groupings=DEFAULT_ALLOCATION_GROUPINGS,
        start_date=base,
        end_date=base,
        portfolio_type=portfolio_type,
        portfolio_id=portfolio_id,
        filters=filters,
        include_total=include_total,
        **query_options,
    )


def buscar_rentabilidade_clientes(
    client: addepar | None = None,
    *,
    inicio: date | datetime | str,
    fim: date | datetime | str,
    portfolio_type: str = DEFAULT_PORTFOLIO_TYPE,
    portfolio_id: int | list[int] = DEFAULT_PORTFOLIO_ID,
    return_key: str = "time_weighted_return",
    value_key: str | None = "value",
    period: str | None = None,
    groupings: list[str | dict[str, Any]] | None = None,
    filters: list[dict[str, Any]] | None = None,
    include_total: bool = False,
    **query_options: Any,
) -> pd.DataFrame:
    return_column: dict[str, Any] = {"key": return_key}
    if period:
        return_column["arguments"] = {"period": period}
    columns: list[str | dict[str, Any]] = [return_column]
    if value_key:
        columns.append(value_key)
    return query_portfolio_dataframe(
        client=client,
        columns=columns,
        groupings=groupings or DEFAULT_CLIENT_GROUPINGS,
        start_date=inicio,
        end_date=fim,
        portfolio_type=portfolio_type,
        portfolio_id=portfolio_id,
        filters=filters,
        include_total=include_total,
        **query_options,
    )


def buscar_vencimentos_periodo(
    client: addepar | None = None,
    *,
    inicio: date | datetime | str,
    fim: date | datetime | str,
    portfolio_type: str = DEFAULT_PORTFOLIO_TYPE,
    portfolio_id: int | list[int] = DEFAULT_PORTFOLIO_ID,
    maturity_key: str = "maturity_date",
    value_key: str = "value",
    columns: list[str | dict[str, Any]] | None = None,
    groupings: list[str | dict[str, Any]] | None = None,
    filters: list[dict[str, Any]] | None = None,
    include_total: bool = False,
    **query_options: Any,
) -> pd.DataFrame:
    inicio_date = _as_date(inicio)
    fim_date = _as_date(fim)
    if inicio_date is None or fim_date is None:
        raise ValueError("Informe inicio e fim para buscar vencimentos.")
    if inicio_date > fim_date:
        raise ValueError("inicio nao pode ser maior que fim.")

    query_columns: list[str | dict[str, Any]] = list(columns or DEFAULT_VENCIMENTOS_COLUMNS)
    column_keys = {
        item.get("key") if isinstance(item, dict) else str(item)
        for item in query_columns
    }
    for key in (maturity_key, value_key):
        if key and key not in column_keys:
            query_columns.append(key)

    df = query_portfolio_dataframe(
        client=client,
        columns=query_columns,
        groupings=groupings or DEFAULT_POSITION_GROUPINGS,
        start_date=inicio_date,
        end_date=fim_date,
        portfolio_type=portfolio_type,
        portfolio_id=portfolio_id,
        filters=filters,
        include_total=include_total,
        **query_options,
    )
    if df.empty:
        return df
    if maturity_key not in df.columns:
        raise KeyError(f"Coluna de vencimento nao encontrada no retorno: {maturity_key}")

    df = df.copy()
    df["data_vencimento"] = pd.to_datetime(df[maturity_key], errors="coerce").dt.date
    df = df[
        (df["data_vencimento"] >= inicio_date)
        & (df["data_vencimento"] <= fim_date)
    ].copy()
    if df.empty:
        return df.reset_index(drop=True)

    aliases = {
        "client": "Cliente",
        "holding_account": "Carteira",
        "security": "Ativo",
        maturity_key: "Data Vencimento",
        value_key: "Valor",
    }
    for source, target in aliases.items():
        if source in df.columns and target not in df.columns:
            df[target] = df[source]
    sort_cols = [col for col in ("data_vencimento", "Cliente", "Carteira", "Ativo") if col in df.columns]
    if sort_cols:
        df = df.sort_values(sort_cols, kind="mergesort")
    return df.reset_index(drop=True)


def buscar_vencimentos_proxima_semana(
    client: addepar | None = None,
    *,
    data_base: date | datetime | str | None = None,
    **kwargs: Any,
) -> pd.DataFrame:
    periodo = proxima_semana(data_base)
    return buscar_vencimentos_periodo(
        client=client,
        inicio=periodo.inicio,
        fim=periodo.fim,
        **kwargs,
    )


def buscar_pagamentos_cupom_periodo(
    client: addepar | None = None,
    *,
    inicio: date | datetime | str,
    fim: date | datetime | str,
    portfolio_type: str = DEFAULT_PORTFOLIO_TYPE,
    portfolio_id: int | list[int] = DEFAULT_PORTFOLIO_ID,
    payment_date_key: str = "next_pay_date",
    coupon_rate_key: str = "coupon_rate",
    projected_cashflow_key: str = "projected_cashflow",
    accrued_income_key: str = "accrued_income",
    value_key: str = "value",
    columns: list[str | dict[str, Any]] | None = None,
    groupings: list[str | dict[str, Any]] | None = None,
    filters: list[dict[str, Any]] | None = None,
    include_total: bool = False,
    retry_minimal_columns: bool = True,
    **query_options: Any,
) -> pd.DataFrame:
    inicio_date = _as_date(inicio)
    fim_date = _as_date(fim)
    if inicio_date is None or fim_date is None:
        raise ValueError("Informe inicio e fim para buscar pagamentos de cupom.")
    if inicio_date > fim_date:
        raise ValueError("inicio nao pode ser maior que fim.")

    query_columns: list[str | dict[str, Any]] = list(columns or DEFAULT_CUPOM_COLUMNS)
    column_keys = {
        item.get("key") if isinstance(item, dict) else str(item)
        for item in query_columns
    }
    for key in (
        payment_date_key,
        coupon_rate_key,
        projected_cashflow_key,
        accrued_income_key,
        value_key,
    ):
        if key and key not in column_keys:
            query_columns.append(key)

    try:
        df = query_portfolio_dataframe(
            client=client,
            columns=query_columns,
            groupings=groupings or DEFAULT_POSITION_GROUPINGS,
            start_date=inicio_date,
            end_date=fim_date,
            portfolio_type=portfolio_type,
            portfolio_id=portfolio_id,
            filters=filters,
            include_total=include_total,
            **query_options,
        )
    except AddeparAPIError:
        if not retry_minimal_columns or columns is not None:
            raise
        minimal_columns = [payment_date_key, coupon_rate_key, value_key]
        df = query_portfolio_dataframe(
            client=client,
            columns=minimal_columns,
            groupings=groupings or DEFAULT_POSITION_GROUPINGS,
            start_date=inicio_date,
            end_date=fim_date,
            portfolio_type=portfolio_type,
            portfolio_id=portfolio_id,
            filters=filters,
            include_total=include_total,
            **query_options,
        )

    if df.empty:
        return df
    if payment_date_key not in df.columns:
        raise KeyError(f"Coluna de pagamento de cupom nao encontrada no retorno: {payment_date_key}")

    df = df.copy()
    df["data_pagamento_cupom"] = pd.to_datetime(df[payment_date_key], errors="coerce").dt.date
    df = df[
        (df["data_pagamento_cupom"] >= inicio_date)
        & (df["data_pagamento_cupom"] <= fim_date)
    ].copy()
    if df.empty:
        return df.reset_index(drop=True)

    aliases = {
        "client": "Cliente",
        "holding_account": "Carteira",
        "security": "Ativo",
        payment_date_key: "Data Pagamento",
        coupon_rate_key: "Taxa Cupom",
        projected_cashflow_key: "Fluxo Projetado",
        accrued_income_key: "Juros Acumulados",
        value_key: "Valor",
    }
    for source, target in aliases.items():
        if source in df.columns and target not in df.columns:
            df[target] = df[source]
    sort_cols = [col for col in ("data_pagamento_cupom", "Cliente", "Carteira", "Ativo") if col in df.columns]
    if sort_cols:
        df = df.sort_values(sort_cols, kind="mergesort")
    return df.reset_index(drop=True)


def buscar_pagamentos_cupom_proxima_semana(
    client: addepar | None = None,
    *,
    data_base: date | datetime | str | None = None,
    **kwargs: Any,
) -> pd.DataFrame:
    periodo = proxima_semana(data_base)
    return buscar_pagamentos_cupom_periodo(
        client=client,
        inicio=periodo.inicio,
        fim=periodo.fim,
        **kwargs,
    )


def _make_endpoint_method(endpoint: AddeparEndpoint):
    def endpoint_method(
        self: addepar,
        *,
        path_params: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        payload: Any | None = None,
        data: Any | None = None,
        files: Any | None = None,
        headers: dict[str, str] | None = None,
        raw: bool = False,
        **path_kwargs: Any,
    ) -> Any:
        merged_path_params = dict(path_params or {})
        merged_path_params.update(path_kwargs)
        return self.call(
            endpoint.name,
            path_params=merged_path_params,
            params=params,
            payload=payload,
            data=data,
            files=files,
            headers=headers,
            raw=raw,
        )

    endpoint_method.__name__ = endpoint.name
    endpoint_method.__qualname__ = f"addepar.{endpoint.name}"
    endpoint_method.__doc__ = f"{endpoint.method} {endpoint.path} - {endpoint.description}"
    return endpoint_method


for _mapped_endpoint in ENDPOINTS:
    setattr(addepar, _mapped_endpoint.name, _make_endpoint_method(_mapped_endpoint))


def _make_business_method(function):
    def method(self: addepar, *args: Any, **kwargs: Any) -> Any:
        kwargs.pop("client", None)
        return function(client=self, *args, **kwargs)

    method.__name__ = function.__name__
    method.__qualname__ = f"addepar.{function.__name__}"
    method.__doc__ = function.__doc__
    return method


for _business_function in (
    query_portfolio_dataframe,
    listar_atributos,
    listar_entidades,
    listar_clientes,
    listar_benchmarks,
    buscar_benchmark_por_nome,
    buscar_retornos_benchmark_importado,
    comparar_retornos_benchmark_importado,
    imputar_retornos_benchmark_importado,
    buscar_posicao_clientes,
    buscar_alocacao_clientes,
    buscar_rentabilidade_clientes,
    buscar_vencimentos_periodo,
    buscar_vencimentos_proxima_semana,
    buscar_pagamentos_cupom_periodo,
    buscar_pagamentos_cupom_proxima_semana,
):
    setattr(addepar, _business_function.__name__, _make_business_method(_business_function))


addepar.proxima_semana = staticmethod(proxima_semana)
addepar.montar_portfolio_query_payload = staticmethod(montar_portfolio_query_payload)
addepar.portfolio_response_to_dataframe = staticmethod(portfolio_response_to_dataframe)


Addepar = addepar


__all__ = [
    "Addepar",
    "AddeparAPIError",
    "AddeparEndpoint",
    "CacheAddepar",
    "ControleTaxaAddepar",
    "ENDPOINTS",
    "ENDPOINTS_BY_NAME",
    "Periodo",
    "addepar",
    "buscar_alocacao_clientes",
    "buscar_benchmark_por_nome",
    "buscar_posicao_clientes",
    "buscar_pagamentos_cupom_periodo",
    "buscar_pagamentos_cupom_proxima_semana",
    "buscar_rentabilidade_clientes",
    "buscar_retornos_benchmark_importado",
    "buscar_vencimentos_periodo",
    "buscar_vencimentos_proxima_semana",
    "comparar_retornos_benchmark_importado",
    "imported_benchmark_data_payload",
    "imputar_retornos_benchmark_importado",
    "jsonapi_items_to_dataframe",
    "listar_atributos",
    "listar_benchmarks",
    "listar_clientes",
    "listar_entidades",
    "montar_portfolio_query_payload",
    "normalizar_daily_returns",
    "portfolio_response_to_dataframe",
    "portfolio_total_from_response",
    "proxima_semana",
    "query_portfolio_dataframe",
]
