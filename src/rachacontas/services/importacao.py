from collections.abc import Iterator

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from rachacontas.core.adaptadores import AdaptadorCsvBanco, AdaptadorPlanilhaGenerica
from rachacontas.core.importacao import ErroImportacao, FonteGastos, GastoImportado
from rachacontas.enums import FormatoImportacao
from rachacontas.models import Grupo
from rachacontas.schemas.despesas import DespesaIn
from rachacontas.schemas.importacao import GastoImportadoOut, ImportacaoOut
from rachacontas.schemas.valor import ItemIn
from rachacontas.services.despesas import ServicoDespesas

ADAPTADORES_POR_FORMATO: dict[FormatoImportacao, type[FonteGastos]] = {
    FormatoImportacao.CSV_BANCO: AdaptadorCsvBanco,
    FormatoImportacao.PLANILHA_GENERICA: AdaptadorPlanilhaGenerica,
}


def _resolver_pagador_id(
    gasto: GastoImportado,
    participantes_por_nome: dict[str, int],
    pagador_padrao_id: int | None,
) -> int:
    if gasto.pagador is not None:
        chave = gasto.pagador.strip().casefold()
        if chave in participantes_por_nome:
            return participantes_por_nome[chave]
        raise ErroImportacao(
            [f"Linha {gasto.linha}: pagador '{gasto.pagador}' não encontrado no grupo."]
        )

    if pagador_padrao_id is not None:
        return pagador_padrao_id

    raise ErroImportacao(
        [f"Linha {gasto.linha}: informe 'pagador_id' quando o arquivo não trouxer pagador."]
    )


def importar_gastos_grupo(
    db: Session,
    grupo_id: int,
    formato: FormatoImportacao,
    arquivo: bytes,
    pagador_padrao_id: int | None = None,
) -> ImportacaoOut:
    """Adapta um arquivo de gastos e persiste as despesas no grupo informado."""
    adaptador = ADAPTADORES_POR_FORMATO[formato]()
    gastos = adaptador.ler(arquivo)

    def despesas() -> Iterator[DespesaIn]:
        stmt = select(Grupo).options(selectinload(Grupo.participantes)).where(Grupo.id == grupo_id)
        grupo = db.scalars(stmt).one()
        participantes = {p.nome.strip().casefold(): p.id for p in grupo.participantes}
        if pagador_padrao_id is not None and pagador_padrao_id not in {
            p.id for p in grupo.participantes
        }:
            raise ValueError(f"Pagador {pagador_padrao_id} não pertence ao grupo {grupo_id}.")

        for gasto in gastos:
            if gasto.valor < 0 or len(gasto.descricao) > 200:
                raise ErroImportacao(
                    [f"Linha {gasto.linha}: informe um valor não negativo e até 200 caracteres."]
                )
            pagador_id = _resolver_pagador_id(gasto, participantes, pagador_padrao_id)
            yield DespesaIn(
                pagador_id=pagador_id,
                descricao=gasto.descricao,
                itens=[ItemIn(nome=gasto.descricao, valor=gasto.valor)],
            )

    ServicoDespesas(db).criar_em_lote(grupo_id, despesas())

    return ImportacaoOut(
        grupo_id=grupo_id,
        formato=formato,
        total_importados=len(gastos),
        gastos=[
            GastoImportadoOut(
                descricao=g.descricao,
                valor=g.valor,
                linha=g.linha,
                pagador=g.pagador,
            )
            for g in gastos
        ],
    )
