from test_answers_api import BODY, ask


def test_fixed_pipeline_emits_retrieval_and_citations_without_agent_routing(client, token):
    response = ask(client, token())

    assert response.status_code == 200
    assert '"kind": "rag"' in response.text
    assert '"documentId": "d1"' in response.text
    assert '"agents"' not in response.text
    assert "event: chart" not in response.text


def test_no_matching_evidence_returns_clear_answer(client, token):
    response = ask(client, token(), BODY | {"question": "unmatched-unique-term"})

    assert response.status_code == 200
    assert "No supporting source was found" in response.text
    assert '"citations": []' in response.text
    assert "event: done" in response.text
