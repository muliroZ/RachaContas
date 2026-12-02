from flask import Blueprint, current_app, jsonify, request
from pydantic import ValidationError
from sqlalchemy.orm import Session

from rachacontas.core.valor import ErroDominio
from rachacontas.db import SessionLocal
from rachacontas.schemas.despesas import DespesaIn
from rachacontas.schemas.notificacoes import NotificacaoIn
from rachacontas.services.despesas import GrupoNaoEncontrado, OperacaoIndisponivel, ServicoDespesas
from rachacontas.services.notificacoes import (
    NotificacaoNaoEncontrada,
    atualizar_notificacao,
    listar_notificacoes,
)
from rachacontas.services.valor import DespesaNaoEncontrada

despesas_bp = Blueprint("despesas", __name__)


def _sessao() -> Session:
    return current_app.config.get("SESSION_LOCAL", SessionLocal)()


@despesas_bp.errorhandler(ValidationError)
def _tratar_schema_invalido(erro: ValidationError):
    detalhes = erro.errors(include_url=False, include_context=False, include_input=False)
    return jsonify({"erro": "Dados inválidos.", "detalhes": detalhes}), 400


@despesas_bp.errorhandler(ErroDominio)
def _tratar_erro_dominio(erro: ErroDominio):
    return jsonify({"erro": str(erro)}), 400


@despesas_bp.errorhandler(GrupoNaoEncontrado)
@despesas_bp.errorhandler(DespesaNaoEncontrada)
@despesas_bp.errorhandler(NotificacaoNaoEncontrada)
def _tratar_nao_encontrado(erro: ErroDominio):
    return jsonify({"erro": str(erro)}), 404


@despesas_bp.errorhandler(OperacaoIndisponivel)
def _tratar_operacao_indisponivel(erro: OperacaoIndisponivel):
    return jsonify({"erro": str(erro)}), 409


@despesas_bp.get("/grupos/<int:grupo_id>/despesas")
def listar_despesas(grupo_id: int):
    with _sessao() as db:
        despesas = ServicoDespesas(db).listar(
            grupo_id, com_totais=request.args.get("com_totais") == "1"
        )
        return jsonify([despesa.model_dump(mode="json") for despesa in despesas])


@despesas_bp.post("/grupos/<int:grupo_id>/despesas")
def criar_despesa(grupo_id: int):
    dados = DespesaIn.model_validate(request.get_json(silent=True))
    with _sessao() as db:
        despesa = ServicoDespesas(db).criar(grupo_id, dados)
        return jsonify(despesa.model_dump(mode="json")), 201


@despesas_bp.put("/despesas/<int:despesa_id>")
def editar_despesa(despesa_id: int):
    dados = DespesaIn.model_validate(request.get_json(silent=True))
    with _sessao() as db:
        despesa = ServicoDespesas(db).editar(despesa_id, dados)
        return jsonify(despesa.model_dump(mode="json"))


@despesas_bp.delete("/despesas/<int:despesa_id>")
def excluir_despesa(despesa_id: int):
    with _sessao() as db:
        ServicoDespesas(db).excluir(despesa_id)
    return "", 204


@despesas_bp.post("/grupos/<int:grupo_id>/desfazer")
def desfazer(grupo_id: int):
    with _sessao() as db:
        evento = ServicoDespesas(db).desfazer(grupo_id)
        return jsonify(evento.model_dump(mode="json"))


@despesas_bp.post("/grupos/<int:grupo_id>/refazer")
def refazer(grupo_id: int):
    with _sessao() as db:
        evento = ServicoDespesas(db).refazer(grupo_id)
        return jsonify(evento.model_dump(mode="json"))


@despesas_bp.get("/grupos/<int:grupo_id>/historico")
def listar_historico(grupo_id: int):
    with _sessao() as db:
        historico = ServicoDespesas(db).historico(grupo_id)
        return jsonify([registro.model_dump(mode="json") for registro in historico])


@despesas_bp.get("/participantes/<int:participante_id>/notificacoes")
def obter_notificacoes(participante_id: int):
    with _sessao() as db:
        notificacoes = listar_notificacoes(db, participante_id)
        return jsonify([notificacao.model_dump(mode="json") for notificacao in notificacoes])


@despesas_bp.patch("/notificacoes/<int:notificacao_id>")
def marcar_notificacao(notificacao_id: int):
    dados = NotificacaoIn.model_validate(request.get_json(silent=True))
    with _sessao() as db:
        notificacao = atualizar_notificacao(db, notificacao_id, dados.lida)
        return jsonify(notificacao.model_dump(mode="json"))
