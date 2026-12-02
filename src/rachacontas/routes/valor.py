from flask import Blueprint, current_app, g, jsonify
from sqlalchemy.orm import Session

from rachacontas.core.valor import ErroDominio
from rachacontas.db import SessionLocal
from rachacontas.services.divisao import calcular_parcelas
from rachacontas.services.valor import (
    DespesaNaoEncontrada,
    buscar_despesa_ativa,
    calcular_valor_despesa,
)

valor_bp = Blueprint("valor", __name__)


@valor_bp.errorhandler(DespesaNaoEncontrada)
def _tratar_despesa_nao_encontrada(erro: DespesaNaoEncontrada):
    return jsonify({"erro": str(erro)}), 404


@valor_bp.errorhandler(ErroDominio)
def _tratar_erro_dominio(erro: ErroDominio):
    return jsonify({"erro": str(erro)}), 422


@valor_bp.get("/despesas/<int:despesa_id>/valor")
def obter_valor_despesa(despesa_id: int):
    sessao_g: Session | None = g.get("db")
    if sessao_g is not None:
        resultado = calcular_valor_despesa(sessao_g, despesa_id)
        return jsonify(resultado.model_dump(mode="json")), 200

    session_factory = current_app.config.get("SESSION_LOCAL", SessionLocal)
    with session_factory() as db:
        resultado = calcular_valor_despesa(db, despesa_id)
        return jsonify(resultado.model_dump(mode="json")), 200


@valor_bp.get("/despesas/<int:despesa_id>/divisao")
def obter_divisao_despesa(despesa_id: int):
    def calcular(db: Session):
        despesa = buscar_despesa_ativa(db, despesa_id)
        participantes = sorted(pessoa.id for pessoa in despesa.grupo.participantes)
        parcelas = calcular_parcelas(despesa, participantes)
        return jsonify({"despesa_id": despesa_id, "parcelas": parcelas})

    sessao_g: Session | None = g.get("db")
    if sessao_g is not None:
        return calcular(sessao_g)
    with current_app.config.get("SESSION_LOCAL", SessionLocal)() as db:
        return calcular(db)
