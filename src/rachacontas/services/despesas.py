from collections.abc import Generator, Iterable
from contextlib import contextmanager
from typing import cast

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from rachacontas.core.comandos import (
    AlteracaoDespesa,
    Comando,
    CriarDespesa,
    EditarDespesa,
    EstadoDespesa,
    Evento,
    ExcluirDespesa,
    GerenciadorComandos,
)
from rachacontas.core.valor import ErroDominio
from rachacontas.enums import TipoComando
from rachacontas.models import Despesa, Grupo, HistoricoComando, Item, Participante
from rachacontas.schemas.despesas import (
    DespesaComTotalOut,
    DespesaIn,
    DespesaOut,
    EventoOut,
    HistoricoComandoOut,
)
from rachacontas.services.grupos import GrupoNaoEncontrado
from rachacontas.services.notificacoes import NotificadorParticipantes
from rachacontas.services.repositorio_despesas import RepositorioDespesasSQLAlchemy
from rachacontas.services.valor import DespesaNaoEncontrada, compor_despesa


class OperacaoIndisponivel(ErroDominio):
    pass


class ServicoDespesas:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = RepositorioDespesasSQLAlchemy(db)
        self.gerenciador = GerenciadorComandos()
        self.gerenciador.inscrever(NotificadorParticipantes(db))

    def listar(self, grupo_id: int, *, com_totais: bool = False) -> list[DespesaOut]:
        self._verificar_grupo(grupo_id)
        consulta = (
            select(Despesa)
            .where(Despesa.grupo_id == grupo_id, Despesa.excluida.is_(False))
            .options(selectinload(Despesa.itens).selectinload(Item.consumidores))
            .options(selectinload(Despesa.ajustes))
            .order_by(Despesa.id)
        )
        resultado: list[DespesaOut] = []
        for despesa in self.db.scalars(consulta):
            estado = self.repo.estado(despesa)
            if not com_totais:
                resultado.append(DespesaOut.model_validate(estado))
                continue
            try:
                total = compor_despesa(despesa).total()
            except ErroDominio:
                # Um lançamento inválido continua acessível para correção no extrato.
                total = None
            resultado.append(DespesaComTotalOut.model_validate({**estado, "total": total}))
        return resultado

    def criar(self, grupo_id: int, dados: DespesaIn) -> DespesaOut:
        with self._transacao():
            self._verificar_grupo(grupo_id)
            return DespesaOut.model_validate(self._criar(grupo_id, dados))

    def criar_em_lote(self, grupo_id: int, despesas: Iterable[DespesaIn]) -> None:
        with self._transacao():
            self._verificar_grupo(grupo_id)
            for dados in despesas:
                self._criar(grupo_id, dados)

    def _criar(self, grupo_id: int, dados: DespesaIn) -> EstadoDespesa:
        estado = self._estado_entrada(grupo_id, dados)
        return self._executar(grupo_id, TipoComando.CRIAR_DESPESA, CriarDespesa(self.repo, estado))

    def editar(self, despesa_id: int, dados: DespesaIn) -> DespesaOut:
        with self._transacao():
            antes, grupo_id = self._buscar_ativa(despesa_id)
            estado = self._estado_entrada(grupo_id, dados)
            comando = EditarDespesa(self.repo, despesa_id, estado)
            depois = self._executar(grupo_id, TipoComando.EDITAR_DESPESA, comando, antes)
            return DespesaOut.model_validate(depois)

    def excluir(self, despesa_id: int) -> None:
        with self._transacao():
            antes, grupo_id = self._buscar_ativa(despesa_id)
            comando = ExcluirDespesa(self.repo, despesa_id)
            self._executar(grupo_id, TipoComando.EXCLUIR_DESPESA, comando, antes)

    def historico(self, grupo_id: int) -> list[HistoricoComandoOut]:
        self._verificar_grupo(grupo_id)
        consulta = (
            select(HistoricoComando)
            .where(HistoricoComando.grupo_id == grupo_id)
            .order_by(HistoricoComando.id.desc())
        )
        registros = self.db.scalars(consulta)
        return [HistoricoComandoOut.model_validate(registro) for registro in registros]

    def desfazer(self, grupo_id: int) -> EventoOut:
        return self._reaplicar(grupo_id, desfazer=True)

    def refazer(self, grupo_id: int) -> EventoOut:
        return self._reaplicar(grupo_id, desfazer=False)

    @contextmanager
    def _transacao(self) -> Generator[None, None, None]:
        with self.db.begin():
            # Serializa as gravações no SQLite antes de consultar o histórico.
            self.db.connection().exec_driver_sql("BEGIN IMMEDIATE")
            yield

    def _verificar_grupo(self, grupo_id: int) -> None:
        if self.db.get(Grupo, grupo_id) is None:
            raise GrupoNaoEncontrado(f"Grupo {grupo_id} não encontrado.")

    def _buscar_ativa(self, despesa_id: int) -> tuple[EstadoDespesa, int]:
        estado = self.repo.buscar(despesa_id)
        if estado is None or estado["excluida"]:
            raise DespesaNaoEncontrada(f"Despesa {despesa_id} não encontrada.")
        return estado, cast(int, estado["grupo_id"])

    def _estado_entrada(self, grupo_id: int, dados: DespesaIn) -> EstadoDespesa:
        pagador = self.db.get(Participante, dados.pagador_id)
        if pagador is None or pagador.grupo_id != grupo_id:
            raise ErroDominio("O pagador deve pertencer ao grupo.")
        return {**dados.model_dump(mode="json"), "grupo_id": grupo_id, "excluida": False}

    def _executar(
        self,
        grupo_id: int,
        tipo: TipoComando,
        comando: Comando,
        antes: EstadoDespesa | None = None,
    ) -> EstadoDespesa:
        alteracao = comando.executar()
        if alteracao is None:
            raise OperacaoIndisponivel("O comando não pode ser aplicado.")

        depois = self.repo.buscar(alteracao.despesa_id)
        if depois is None:
            raise DespesaNaoEncontrada(f"Despesa {alteracao.despesa_id} não encontrada.")
        self.db.execute(
            delete(HistoricoComando).where(
                HistoricoComando.grupo_id == grupo_id, HistoricoComando.desfeito.is_(True)
            )
        )
        self.db.add(
            HistoricoComando(grupo_id=grupo_id, tipo=tipo, estado_antes=antes, estado_depois=depois)
        )
        self._notificar(grupo_id, alteracao)
        return depois

    def _reaplicar(self, grupo_id: int, *, desfazer: bool) -> EventoOut:
        with self._transacao():
            self._verificar_grupo(grupo_id)
            ordem = HistoricoComando.id.desc() if desfazer else HistoricoComando.id.asc()
            registro = self.db.scalar(
                select(HistoricoComando)
                .where(
                    HistoricoComando.grupo_id == grupo_id,
                    HistoricoComando.desfeito.is_(not desfazer),
                )
                .order_by(ordem)
                .limit(1)
            )
            if registro is None:
                acao = "desfazer" if desfazer else "refazer"
                raise OperacaoIndisponivel(f"Nenhum comando para {acao}.")

            alteracao = self._reconstruir(registro, desfazer=desfazer)
            if alteracao is None:
                raise OperacaoIndisponivel("O estado da despesa não permite reaplicar o comando.")
            registro.desfeito = desfazer
            return EventoOut.model_validate(self._notificar(grupo_id, alteracao))

    def _reconstruir(
        self, registro: HistoricoComando, *, desfazer: bool
    ) -> AlteracaoDespesa | None:
        antes, depois = registro.estado_antes, registro.estado_depois
        if depois is None:
            return None
        despesa_id = depois["id"]

        if registro.tipo == TipoComando.EDITAR_DESPESA:
            estado = antes if desfazer else depois
            return EditarDespesa(self.repo, despesa_id, estado).executar() if estado else None

        if registro.tipo == TipoComando.CRIAR_DESPESA:
            if desfazer:
                return ExcluirDespesa(self.repo, despesa_id).executar()
            return ExcluirDespesa(self.repo, despesa_id, backup=depois).desfazer()

        if desfazer:
            return ExcluirDespesa(self.repo, despesa_id, backup=antes).desfazer()
        return ExcluirDespesa(self.repo, despesa_id).executar()

    def _notificar(self, grupo_id: int, alteracao: AlteracaoDespesa) -> Evento:
        evento = Evento(alteracao.tipo, grupo_id, alteracao.despesa_id)
        self.gerenciador.notificar(evento)
        return evento
