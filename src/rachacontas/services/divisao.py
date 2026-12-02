from rachacontas.core.fabrica_divisao import criar_estrategia
from rachacontas.core.valor import ErroDominio
from rachacontas.enums import TipoDivisao
from rachacontas.models import Despesa
from rachacontas.services.valor import compor_despesa


def participantes_da_divisao(despesa: Despesa, participantes: list[int]) -> list[int]:
    percentuais = despesa.params_divisao.get("percentuais_bps")
    if despesa.tipo_divisao == TipoDivisao.PERCENTUAL and isinstance(percentuais, dict):
        # Novos participantes entram com saldo zero nas despesas percentuais anteriores.
        return [pid for pid in participantes if str(pid) in percentuais]
    return participantes


def calcular_parcelas(despesa: Despesa, participantes: list[int]) -> dict[int, int]:
    total = compor_despesa(despesa).total()
    estrategia = criar_estrategia(despesa.tipo_divisao)
    participantes = participantes_da_divisao(despesa, participantes)
    try:
        return estrategia.dividir(total, participantes, despesa.itens, despesa.params_divisao)
    except ValueError as erro:
        raise ErroDominio(str(erro)) from erro
