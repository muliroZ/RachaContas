from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Nome = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class ParticipanteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nome: Nome


class GrupoIn(ParticipanteIn):
    participantes: list[ParticipanteIn] = Field(default_factory=list)


class ParticipanteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nome: str


class GrupoOut(ParticipanteOut):
    participantes: list[ParticipanteOut]
