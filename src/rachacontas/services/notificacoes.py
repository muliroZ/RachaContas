from sqlalchemy import select
from sqlalchemy.orm import Session

from rachacontas.core.comandos import Evento, Observador
from rachacontas.core.valor import ErroDominio
from rachacontas.enums import TipoEvento
from rachacontas.models import Despesa, Notificacao, Participante
from rachacontas.schemas.notificacoes import NotificacaoOut
from rachacontas.services.divisao import calcular_parcelas


class NotificacaoNaoEncontrada(ErroDominio):
    pass


_ACOES = {
    TipoEvento.DESPESA_CRIADA: "criada",
    TipoEvento.DESPESA_EDITADA: "editada",
    TipoEvento.DESPESA_EXCLUIDA: "excluída",
    TipoEvento.DESPESA_RESTAURADA: "restaurada",
}


class NotificadorParticipantes(Observador):
    def __init__(self, db: Session) -> None:
        self.db = db

    def atualizar(self, evento: Evento) -> None:
        despesa = self.db.get(Despesa, evento.despesa_id)
        if despesa is None or despesa.grupo_id != evento.grupo_id:
            raise ErroDominio("A despesa do evento não pertence ao grupo.")

        participantes = sorted(pessoa.id for pessoa in despesa.grupo.participantes)
        parcelas = {}
        if evento.tipo != TipoEvento.DESPESA_EXCLUIDA:
            parcelas = calcular_parcelas(despesa, participantes)
        mensagem = f'Despesa "{despesa.descricao}" {_ACOES[evento.tipo]}.'
        for participante_id in participantes:
            reais, centavos = divmod(parcelas.get(participante_id, 0), 100)
            self.db.add(
                Notificacao(
                    participante_id=participante_id,
                    mensagem=f"{mensagem} Sua parte: R$ {reais},{centavos:02d}.",
                )
            )


def listar_notificacoes(db: Session, participante_id: int) -> list[NotificacaoOut]:
    if db.get(Participante, participante_id) is None:
        raise NotificacaoNaoEncontrada(f"Participante {participante_id} não encontrado.")

    consulta = (
        select(Notificacao)
        .where(Notificacao.participante_id == participante_id)
        .order_by(Notificacao.id.desc())
    )
    return [NotificacaoOut.model_validate(notificacao) for notificacao in db.scalars(consulta)]


def atualizar_notificacao(db: Session, notificacao_id: int, lida: bool) -> NotificacaoOut:
    with db.begin():
        notificacao = db.get(Notificacao, notificacao_id)
        if notificacao is None:
            raise NotificacaoNaoEncontrada(f"Notificação {notificacao_id} não encontrada.")
        notificacao.lida = lida
        return NotificacaoOut.model_validate(notificacao)
