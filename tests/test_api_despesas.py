import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from rachacontas import app
from rachacontas.models import Base, Grupo, Participante


@pytest.fixture
def cliente(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'contas.db'}")

    @event.listens_for(engine, "connect")
    def ativar_fks(conn, _):
        conn.execute("PRAGMA foreign_keys=on")

    Base.metadata.create_all(engine)
    sessoes = sessionmaker(bind=engine, autoflush=False)
    with sessoes.begin() as db:
        viagem = Grupo(nome="Viagem")
        casa = Grupo(nome="Casa")
        ana = Participante(grupo=viagem, nome="Ana")
        bia = Participante(grupo=viagem, nome="Bia")
        caio = Participante(grupo=casa, nome="Caio")
        db.add_all([ana, bia, caio])
        db.flush()
        ids = viagem.id, casa.id, ana.id, bia.id, caio.id

    monkeypatch.setitem(app.config, "SESSION_LOCAL", sessoes)
    monkeypatch.setitem(app.config, "TESTING", True)
    yield app.test_client(), ids
    engine.dispose()


def test_comandos_persistem_entre_requisicoes_e_notificam_participantes(cliente):
    client, (grupo_id, _, ana, bia, caio) = cliente
    grupo = f"/grupos/{grupo_id}"
    dados = {
        "pagador_id": ana,
        "descricao": "Almoço",
        "tipo_divisao": "por_consumo",
        "itens": [
            {
                "nome": "Combo",
                "filhos": [
                    {"nome": "Prato", "valor": 4000, "consumidores": [ana]},
                    {"nome": "Suco", "valor": 1000, "consumidores": [bia]},
                ],
            }
        ],
        "ajustes": [{"tipo": "taxa_servico", "valor": 1000}],
    }
    resposta = client.post(f"{grupo}/despesas", json=dados)
    assert resposta.status_code == 201
    original = resposta.get_json()
    despesa_id = original["id"]
    despesa = f"/despesas/{despesa_id}"
    assert client.get(f"{grupo}/despesas").get_json() == [original]
    assert client.get(f"{despesa}/valor").get_json()["total"] == 5500

    avisos_ana = client.get(f"/participantes/{ana}/notificacoes").get_json()
    avisos_bia = client.get(f"/participantes/{bia}/notificacoes").get_json()
    assert "R$ 44,00" in avisos_ana[0]["mensagem"]
    assert "R$ 11,00" in avisos_bia[0]["mensagem"]
    assert client.get(f"/participantes/{caio}/notificacoes").get_json() == []
    aviso = avisos_bia[0]
    assert aviso["lida"] is False
    marcado = client.patch(f"/notificacoes/{aviso['id']}", json={"lida": True})
    assert marcado.get_json()["lida"] is True
    assert client.get(f"/participantes/{bia}/notificacoes").get_json()[0]["lida"] is True

    edicao = client.put(
        despesa,
        json={"pagador_id": bia, "descricao": "Mercado", "itens": [{"nome": "Pão", "valor": 800}]},
    )
    assert edicao.status_code == 200
    assert client.delete(despesa).status_code == 204
    assert client.get(f"{grupo}/despesas").get_json() == []
    assert client.get(f"{despesa}/valor").status_code == 404

    assert client.post(f"{grupo}/desfazer").get_json()["tipo"] == "despesa_restaurada"
    assert client.get(f"{grupo}/despesas").get_json() == [edicao.get_json()]
    assert client.post(f"{grupo}/desfazer").get_json()["tipo"] == "despesa_editada"
    assert client.get(f"{grupo}/despesas").get_json() == [original]
    assert client.post(f"{grupo}/desfazer").get_json()["tipo"] == "despesa_excluida"
    assert client.post(f"{grupo}/desfazer").status_code == 409

    restauracao = client.post(f"{grupo}/refazer").get_json()
    assert restauracao == {
        "tipo": "despesa_restaurada",
        "grupo_id": grupo_id,
        "despesa_id": despesa_id,
    }
    assert client.post(f"{grupo}/refazer").get_json()["tipo"] == "despesa_editada"
    assert client.post(f"{grupo}/refazer").get_json()["tipo"] == "despesa_excluida"
    historico = client.get(f"{grupo}/historico").get_json()
    assert [registro["tipo"] for registro in historico] == [
        "excluir_despesa",
        "editar_despesa",
        "criar_despesa",
    ]
    assert all(not registro["desfeito"] for registro in historico)
    assert historico[1]["estado_antes"] == original
    assert historico[1]["estado_depois"] == edicao.get_json()
    assert len(client.get(f"/participantes/{bia}/notificacoes").get_json()) == 9


def test_erro_de_divisao_preserva_despesas_historico_e_notificacoes(cliente):
    client, (grupo_id, _, ana, _, _) = cliente
    grupo = f"/grupos/{grupo_id}"
    dados = {"pagador_id": ana, "descricao": "Almoço", "itens": [{"nome": "Prato", "valor": 5000}]}
    assert client.post(f"{grupo}/despesas", json=dados).status_code == 201
    assert client.post(f"{grupo}/desfazer").status_code == 200
    historico_antes = client.get(f"{grupo}/historico").get_json()
    avisos_antes = client.get(f"/participantes/{ana}/notificacoes").get_json()

    invalida = {**dados, "tipo_divisao": "percentual", "params_divisao": {"percentuais_bps": {}}}
    assert client.post(f"{grupo}/despesas", json=invalida).status_code == 400

    assert client.get(f"{grupo}/despesas").get_json() == []
    assert client.get(f"{grupo}/historico").get_json() == historico_antes
    assert client.get(f"/participantes/{ana}/notificacoes").get_json() == avisos_antes
    assert client.post(f"{grupo}/refazer").status_code == 200


def test_validacao_e_historico_isolado_por_grupo(cliente):
    client, (viagem, casa, ana, _, caio) = cliente
    dados = {"pagador_id": ana, "descricao": "Almoço"}
    assert (
        client.post(f"/grupos/{viagem}/despesas", json={**dados, "pagador_id": caio}).status_code
        == 400
    )
    item = {"nome": "Lanche", "valor": 100, "consumidores": [caio]}
    assert (
        client.post(f"/grupos/{viagem}/despesas", json={**dados, "itens": [item]}).status_code
        == 400
    )
    assert (
        client.post(
            f"/grupos/{viagem}/despesas", data="{", content_type="application/json"
        ).status_code
        == 400
    )
    assert client.get("/grupos/9999/historico").status_code == 404
    assert client.patch("/notificacoes/9999", json={"lida": "true"}).status_code == 400
    assert client.patch("/notificacoes/9999", json={"lida": True}).status_code == 404

    for grupo_id, pagador in [(viagem, ana), (casa, caio)]:
        assert (
            client.post(
                f"/grupos/{grupo_id}/despesas", json={**dados, "pagador_id": pagador}
            ).status_code
            == 201
        )
        assert client.post(f"/grupos/{grupo_id}/desfazer").status_code == 200

    assert client.post(f"/grupos/{viagem}/despesas", json=dados).status_code == 201
    assert client.post(f"/grupos/{viagem}/refazer").status_code == 409
    assert client.post(f"/grupos/{casa}/refazer").status_code == 200
