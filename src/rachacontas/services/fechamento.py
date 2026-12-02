from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from rachacontas.core.fechamento import DespesaFechamento, FacadeFechamento
from rachacontas.models import Despesa, Grupo, Item
from rachacontas.schemas.fechamento import FechamentoOut, TransferenciaOut
from rachacontas.services.divisao import participantes_da_divisao
from rachacontas.services.grupos import GrupoNaoEncontrado
from rachacontas.services.valor import compor_despesa


def _buscar_grupo_completo(db: Session, grupo_id: int) -> Grupo:
    stmt = (
        select(Grupo)
        .options(
            selectinload(Grupo.participantes),
            selectinload(Grupo.despesas).selectinload(Despesa.itens).selectinload(Item.consumidores),
            selectinload(Grupo.despesas).selectinload(Despesa.ajustes),
        )
        .where(Grupo.id == grupo_id)
    )
    grupo = db.scalar(stmt)
    if grupo is None:
        raise GrupoNaoEncontrado(f"Grupo {grupo_id} não encontrado.")
    return grupo


def fechar_grupo(db: Session, grupo_id: int) -> FechamentoOut:
    """Calcula saldos e transferências mínimas para quitar as despesas de um grupo."""
    grupo = _buscar_grupo_completo(db, grupo_id)
    participantes_ids = sorted(participante.id for participante in grupo.participantes)

    despesas_fechamento = [
        DespesaFechamento(
            pagador_id=despesa.pagador_id,
            componente=compor_despesa(despesa),
            participantes=participantes_da_divisao(despesa, participantes_ids),
            itens=despesa.itens,
            params_divisao=despesa.params_divisao,
            excluida=despesa.excluida,
            tipo_divisao=despesa.tipo_divisao,
        )
        for despesa in grupo.despesas
        if not despesa.excluida
    ]

    resultado = FacadeFechamento().fechar(
        despesas=despesas_fechamento,
        participantes=participantes_ids,
    )

    return FechamentoOut(
        grupo_id=grupo_id,
        saldos=resultado.saldos,
        transferencias=[
            TransferenciaOut(de=t.de, para=t.para, valor=t.valor)
            for t in resultado.transferencias
        ],
    )
