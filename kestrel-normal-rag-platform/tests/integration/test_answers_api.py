BODY = {"run_id": "run-1", "question": "What is the rate limit?", "source_ids": ["open", "secret"]}


def ask(client, token, body=BODY):
    return client.post("/internal/v1/answers", json=body, headers={"X-Internal-Context": token})


def test_answer_streams_only_permitted_tenant_documents(client, token):
    response = ask(client, token())

    assert response.status_code == 200
    assert "event: chunk" in response.text and "event: done" in response.text
    assert "Open policy" in response.text
    assert "Secret policy" not in response.text
    assert "Other tenant" not in response.text


def test_missing_or_expired_context_is_rejected(client, token):
    assert client.post("/internal/v1/answers", json=BODY).status_code == 401
    assert ask(client, token(exp=1)).status_code == 401


def test_permission_and_run_are_checked(client, token):
    assert ask(client, token(permissions=[])).status_code == 403
    assert ask(client, token(run_id="another")).status_code == 403


def test_identity_cannot_be_sent_in_the_body(client, token):
    assert ask(client, token(), BODY | {"user_id": "someone"}).status_code == 422
