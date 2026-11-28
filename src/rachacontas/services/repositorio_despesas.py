from collections import defaultdict
from copy import deepcopy
from typing import Any, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from rachacontas.core.comandos import EstadoDespesa, RepositorioDespesas
from rachacontas.core.valor import ErroDominio
from rachacontas.enums import TipoDivisao
from rachacontas.models import Ajuste, Despesa, Item, Participante


class RepositorioDespesasSQLAlchemy(RepositorioDespesas):
    def __init__(self, db: Session) -> None:
        self.db = db

    def criar(self, estado: EstadoDespesa) -> int:
        despesa = Despesa(grupo_id=cast(int, estado["grupo_id"]))
        self._aplicar(despesa, estado)
        self.db.add(despesa)
        self.db.flush()
        return despesa.id

    def buscar(self, despesa_id: int) -> EstadoDespesa | None:
        despesa = self.db.get(Despesa, despesa_id)
        return self.estado(despesa) if despesa is not None else None

    def salvar(self, despesa_id: int, estado: EstadoDespesa) -> None:
        despesa = self.db.get(Despesa, despesa_id)
        if despesa is None:
            raise KeyError(despesa_id)

        self._aplicar(despesa, estado)
        self.db.flush()

    def estado(self, despesa: Despesa) -> EstadoDespesa:
        return {
            "id": despesa.id,
            "grupo_id": despesa.grupo_id,
            "pagador_id": despesa.pagador_id,
            "descricao": despesa.descricao,
            "tipo_divisao": despesa.tipo_divisao.value,
            "params_divisao": deepcopy(despesa.params_divisao),
            "excluida": despesa.excluida,
            "criado_em": despesa.criado_em.isoformat(),
            "itens": self._estado_itens(despesa),
            "ajustes": self._estado_ajustes(despesa),
        }

    def _aplicar(self, despesa: Despesa, estado: EstadoDespesa) -> None:
        despesa.pagador_id = cast(int, estado["pagador_id"])
        despesa.descricao = cast(str, estado["descricao"])
        despesa.tipo_divisao = TipoDivisao(str(estado["tipo_divisao"]))
        despesa.params_divisao = cast(dict, estado["params_divisao"])
        despesa.excluida = cast(bool, estado["excluida"])

        itens = cast(list[dict[str, Any]], estado["itens"])
        if itens != self._estado_itens(despesa):
            despesa.itens = self._montar_itens(despesa.grupo_id, itens)

        ajustes = cast(list[dict[str, Any]], estado["ajustes"])
        if ajustes != self._estado_ajustes(despesa):
            despesa.ajustes = [Ajuste(**ajuste) for ajuste in ajustes]

    def _montar_itens(self, grupo_id: int, itens: list[dict[str, Any]]) -> list[Item]:
        consulta = select(Participante).where(Participante.grupo_id == grupo_id)
        participantes = {pessoa.id: pessoa for pessoa in self.db.scalars(consulta)}
        linhas: list[Item] = []

        def adicionar(dados: dict[str, Any], pai: Item | None = None) -> None:
            ids = list(dict.fromkeys(dados["consumidores"]))
            if not participantes.keys() >= set(ids):
                raise ErroDominio("Os consumidores dos itens devem pertencer ao grupo.")

            item = Item(
                pai=pai,
                nome=dados["nome"],
                valor=dados["valor"],
                consumidores=[participantes[pid] for pid in ids],
            )
            linhas.append(item)
            for filho in dados["filhos"]:
                adicionar(filho, item)

        for item in itens:
            adicionar(item)
        return linhas

    @staticmethod
    def _estado_itens(despesa: Despesa) -> list[dict[str, Any]]:
        filhos: defaultdict[int | None, list[Item]] = defaultdict(list)
        for item in sorted(despesa.itens, key=lambda item: item.id):
            filhos[item.parent_id].append(item)

        def serializar(item: Item) -> dict[str, Any]:
            return {
                "nome": item.nome,
                "valor": item.valor,
                "consumidores": sorted(pessoa.id for pessoa in item.consumidores),
                "filhos": [serializar(filho) for filho in filhos[item.id]],
            }

        return [serializar(item) for item in filhos[None]]

    @staticmethod
    def _estado_ajustes(despesa: Despesa) -> list[dict[str, Any]]:
        return [
            {"tipo": str(ajuste.tipo), "valor": ajuste.valor, "ordem": ajuste.ordem}
            for ajuste in sorted(despesa.ajustes, key=lambda ajuste: (ajuste.ordem, ajuste.id))
        ]
