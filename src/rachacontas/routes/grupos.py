from flask import Blueprint, current_app, jsonify, request
from pydantic import ValidationError
from sqlalchemy.orm import Session

from rachacontas.core.valor import ErroDominio
from rachacontas.db import SessionLocal
from rachacontas.schemas.grupos import GrupoIn, ParticipanteIn
from rachacontas.services.grupos import (
    GrupoNaoEncontrado,
    adicionar_participante,
    criar_grupo,
    listar_grupos,
    obter_grupo,
)

grupos_bp = Blueprint("grupos", __name__)


def _sessao() -> Session:
    return current_app.config.get("SESSION_LOCAL", SessionLocal)()


@grupos_bp.errorhandler(ValidationError)
def _tratar_dados_invalidos(erro: ValidationError):
    detalhes = erro.errors(include_url=False, include_context=False, include_input=False)
    return jsonify({"erro": "Dados inválidos.", "detalhes": detalhes}), 400


@grupos_bp.errorhandler(GrupoNaoEncontrado)
def _tratar_grupo_nao_encontrado(erro: GrupoNaoEncontrado):
    return jsonify({"erro": str(erro)}), 404


@grupos_bp.errorhandler(ErroDominio)
def _tratar_erro_dominio(erro: ErroDominio):
    return jsonify({"erro": str(erro)}), 400


@grupos_bp.post("/grupos")
def registrar_grupo():
    dados = GrupoIn.model_validate(request.get_json(silent=True))
    with _sessao() as db:
        return jsonify(criar_grupo(db, dados).model_dump(mode="json")), 201


@grupos_bp.get("/grupos")
def consultar_grupos():
    with _sessao() as db:
        return jsonify([grupo.model_dump(mode="json") for grupo in listar_grupos(db)])


@grupos_bp.get("/grupos/<int:grupo_id>")
def consultar_grupo(grupo_id: int):
    with _sessao() as db:
        return jsonify(obter_grupo(db, grupo_id).model_dump(mode="json"))


@grupos_bp.post("/grupos/<int:grupo_id>/participantes")
def registrar_participante(grupo_id: int):
    dados = ParticipanteIn.model_validate(request.get_json(silent=True))
    with _sessao() as db:
        return jsonify(adicionar_participante(db, grupo_id, dados).model_dump(mode="json")), 201
