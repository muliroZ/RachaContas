from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, JsonValue

from rachacontas.enums import TipoComando, TipoDivisao, TipoEvento
from rachacontas.schemas.valor import AjusteIn, ItemIn


class DespesaIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    pagador_id: int = Field(gt=0, strict=True)
    descricao: str = Field(min_length=1, max_length=200)
    tipo_divisao: TipoDivisao = TipoDivisao.IGUAL
    params_divisao: dict[str, JsonValue] = Field(default_factory=dict)
    itens: list[ItemIn] = Field(default_factory=list)
    ajustes: list[AjusteIn] = Field(default_factory=list)


class ItemOut(BaseModel):
    nome: str
    valor: int | None
    consumidores: list[int]
    filhos: list[ItemOut]


class DespesaOut(BaseModel):
    id: int
    grupo_id: int
    pagador_id: int
    descricao: str
    tipo_divisao: TipoDivisao
    params_divisao: dict[str, JsonValue]
    excluida: bool
    criado_em: datetime
    itens: list[ItemOut]
    ajustes: list[AjusteIn]


class DespesaComTotalOut(DespesaOut):
    total: int | None


class HistoricoComandoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    grupo_id: int
    tipo: TipoComando
    estado_antes: dict[str, JsonValue] | None
    estado_depois: dict[str, JsonValue] | None
    desfeito: bool
    criado_em: datetime


class EventoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    tipo: TipoEvento
    grupo_id: int
    despesa_id: int
