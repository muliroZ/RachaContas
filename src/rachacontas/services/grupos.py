from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from rachacontas.core.valor import ErroDominio
from rachacontas.models import Grupo, Participante
from rachacontas.schemas.grupos import GrupoIn, GrupoOut, ParticipanteIn, ParticipanteOut


class GrupoNaoEncontrado(ErroDominio):
    pass


def _buscar_grupo(db: Session, grupo_id: int) -> Grupo:
    grupo = db.scalar(
        select(Grupo).options(selectinload(Grupo.participantes)).where(Grupo.id == grupo_id)
    )
    if grupo is None:
        raise GrupoNaoEncontrado(f"Grupo {grupo_id} não encontrado.")
    return grupo


def _serializar_grupo(grupo: Grupo) -> GrupoOut:
    return GrupoOut(
        id=grupo.id,
        nome=grupo.nome,
        limite_alerta=grupo.limite_alerta,
        participantes=[
            ParticipanteOut.model_validate(pessoa)
            for pessoa in sorted(grupo.participantes, key=lambda pessoa: pessoa.id)
        ],
    )


def obter_grupo(db: Session, grupo_id: int) -> GrupoOut:
    return _serializar_grupo(_buscar_grupo(db, grupo_id))


def listar_grupos(db: Session) -> list[GrupoOut]:
    consulta = select(Grupo).options(selectinload(Grupo.participantes)).order_by(Grupo.id)
    return [_serializar_grupo(grupo) for grupo in db.scalars(consulta)]


def criar_grupo(db: Session, dados: GrupoIn) -> GrupoOut:
    with db.begin():
        grupo = Grupo(
            nome=dados.nome,
            limite_alerta=dados.limite_alerta,
            participantes=[Participante(nome=nome) for nome in dados.participantes],
        )
        db.add(grupo)
        db.flush()
        return GrupoOut.model_validate(grupo)


def adicionar_participante(db: Session, grupo_id: int, dados: ParticipanteIn) -> ParticipanteOut:
    with db.begin():
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
        grupo = _buscar_grupo(db, grupo_id)
        if any(pessoa.nome.casefold() == dados.nome.casefold() for pessoa in grupo.participantes):
            raise ErroDominio("Já existe uma pessoa com esse nome no grupo.")
        participante = Participante(grupo=grupo, nome=dados.nome)
        db.add(participante)
        db.flush()
        return ParticipanteOut.model_validate(participante)
