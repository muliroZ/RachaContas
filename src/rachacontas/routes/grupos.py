from typing import Annotated

from flask import Blueprint, current_app, jsonify, request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from rachacontas.db import SessionLocal
from rachacontas.models import Grupo, Participante


grupos_bp = Blueprint("grupos", __name__)

Nome = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class GrupoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nome: Nome
    participantes: list[Nome] = Field(min_length=1)
    limite_alerta: int | None = Field(default=None, ge=0, strict=True)


def _sessao() -> Session:
    return current_app.config.get("SESSION_LOCAL", SessionLocal)()


def _serializar_grupo(grupo: Grupo) -> dict[str, object]:
    return {
        "id": grupo.id,
        "nome": grupo.nome,
        "limite_alerta": grupo.limite_alerta,
        "participantes": [
            {"id": pessoa.id, "nome": pessoa.nome}
            for pessoa in sorted(grupo.participantes, key=lambda pessoa: pessoa.id)
        ],
    }


@grupos_bp.errorhandler(ValidationError)
def _tratar_dados_invalidos(erro: ValidationError):
    detalhes = erro.errors(include_url=False, include_context=False, include_input=False)
    return jsonify({"erro": "Dados inválidos.", "detalhes": detalhes}), 400


@grupos_bp.post("/grupos")
def criar_grupo():
    dados = GrupoIn.model_validate(request.get_json(silent=True))

    with _sessao() as db, db.begin():
        grupo = Grupo(
            nome=dados.nome,
            limite_alerta=dados.limite_alerta,
            participantes=[Participante(nome=nome) for nome in dados.participantes],
        )
        db.add(grupo)
        db.flush()
        resposta = _serializar_grupo(grupo)

    return jsonify(resposta), 201


@grupos_bp.get("/grupos")
def listar_grupos():
    consulta = select(Grupo).options(selectinload(Grupo.participantes)).order_by(Grupo.id)

    with _sessao() as db:
        return jsonify([_serializar_grupo(grupo) for grupo in db.scalars(consulta)])


@grupos_bp.get("/grupos/<int:grupo_id>")
def obter_grupo(grupo_id: int):
    with _sessao() as db:
        grupo = db.get(Grupo, grupo_id)
        if grupo is None:
            return jsonify({"erro": f"Grupo {grupo_id} não encontrado."}), 404

        return jsonify(_serializar_grupo(grupo))