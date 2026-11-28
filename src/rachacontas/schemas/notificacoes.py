from datetime import datetime

from pydantic import BaseModel, ConfigDict, StrictBool


class NotificacaoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lida: StrictBool


class NotificacaoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    participante_id: int
    mensagem: str
    lida: bool
    criado_em: datetime
