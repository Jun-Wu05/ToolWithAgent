"""#498 界面删除会话：DELETE /api/v2/conversations/{id} 的硬删、守卫与级联验证。

硬删语义：会话及全部从属行（以 schema 实际外键/引用清单核对）与内容寻址 Blob 一并删除；
活跃 Run（queued/running/waiting_confirmation/cancelling）拒绝删除并返回 409；
仅 owner 可删，Developer/Admin 写操作 403，非本人与重复删除 404。
"""
from fastapi.testclient import TestClient

from toolwithagent_v2.api.app import create_app
from toolwithagent_v2.infrastructure.db import connect
from toolwithagent_v2.runtime.worker import Worker
from toolwithagent_v2.settings import Settings

SEED_TIMESTAMP = "2026-12-07T00:00:00+00:00"


def setup(tmp_path):
    settings = Settings(data_dir=tmp_path / "data")
    app = create_app(settings)
    return TestClient(app), app.state.store


def fake(client, conversation_id, scenario="success"):
    response = client.post(
        f"/api/v2/dev/conversations/{conversation_id}/fake-runs",
        json={"scenario": scenario, "session_facts": {}},
    )
    assert response.status_code == 201, response.text
    return response.json()["run"]["id"]


def cascade_counts(store, conversation_id):
    """会话及全部从属表的残留行数——硬删后必须全部归零。"""
    checks = {
        "conversations": "SELECT COUNT(*) FROM conversations WHERE id=?",
        "messages": "SELECT COUNT(*) FROM messages WHERE conversation_id=?",
        "files": "SELECT COUNT(*) FROM files WHERE conversation_id=?",
        "tasks": "SELECT COUNT(*) FROM tasks WHERE conversation_id=?",
        "runs": "SELECT COUNT(*) FROM runs AS r JOIN tasks AS t ON t.id=r.task_id WHERE t.conversation_id=?",
        "run_events": "SELECT COUNT(*) FROM run_events AS re JOIN runs AS r ON r.id=re.run_id JOIN tasks AS t ON t.id=r.task_id WHERE t.conversation_id=?",
        "run_logs": "SELECT COUNT(*) FROM run_logs AS rl JOIN runs AS r ON r.id=rl.run_id JOIN tasks AS t ON t.id=r.task_id WHERE t.conversation_id=?",
        "model_calls": "SELECT COUNT(*) FROM model_calls AS mc JOIN runs AS r ON r.id=mc.run_id JOIN tasks AS t ON t.id=r.task_id WHERE t.conversation_id=?",
        "execution_checkpoints": "SELECT COUNT(*) FROM execution_checkpoints AS ec JOIN runs AS r ON r.id=ec.run_id JOIN tasks AS t ON t.id=r.task_id WHERE t.conversation_id=?",
        "confirmations": "SELECT COUNT(*) FROM confirmations AS c JOIN tasks AS t ON t.id=c.task_id WHERE t.conversation_id=?",
        "conversation_events": "SELECT COUNT(*) FROM conversation_events WHERE conversation_id=?",
        "artifacts": "SELECT COUNT(*) FROM artifacts WHERE conversation_id=?",
        "artifact_edges_source": "SELECT COUNT(*) FROM artifact_edges AS e JOIN artifacts AS a ON a.id=e.source_artifact_id WHERE a.conversation_id=?",
        "artifact_edges_derived": "SELECT COUNT(*) FROM artifact_edges AS e JOIN artifacts AS a ON a.id=e.derived_artifact_id WHERE a.conversation_id=?",
        "drafts": "SELECT COUNT(*) FROM drafts WHERE conversation_id=?",
        "draft_operations": "SELECT COUNT(*) FROM draft_operations AS dpo JOIN drafts AS d ON d.id=dpo.draft_id WHERE d.conversation_id=?",
        "field_change_previews": "SELECT COUNT(*) FROM field_change_previews WHERE conversation_id=?",
    }
    with connect(store.path) as db:
        return {name: db.execute(sql, (conversation_id,)).fetchone()[0] for name, sql in checks.items()}


def seed_dependents(store, conversation_id):
    """API 造数覆盖不到的从属行：草稿链、字段变更预览、幂等回执与审计事件。

    幂等回执覆盖两种形态——会话域（operation_scope 内嵌 conversation_id）与
    实体域（run/draft/artifact id 内嵌）；审计事件覆盖指向会话实体的 target 行。
    """
    with connect(store.path) as db:
        owner = db.execute("SELECT owner_id FROM conversations WHERE id=?", (conversation_id,)).fetchone()[0]
        db.execute(
            "INSERT INTO tasks(id,conversation_id,owner_id,type,status,current_run_id,created_at,updated_at) VALUES('seed-task',?,?,'user_request','succeeded','seed-run',?,?)",
            (conversation_id, owner, SEED_TIMESTAMP, SEED_TIMESTAMP),
        )
        db.execute(
            "INSERT INTO runs(id,task_id,attempt,status,input_snapshot_json,queued_at,created_at,updated_at) VALUES('seed-run','seed-task',1,'succeeded','{}',?,?,?)",
            (SEED_TIMESTAMP, SEED_TIMESTAMP, SEED_TIMESTAMP),
        )
        db.execute(
            "INSERT INTO drafts(id,owner_id,conversation_id,kind,status,revision,created_at,updated_at) VALUES('seed-draft',?,?,'field_mapping','active',1,?,?)",
            (owner, conversation_id, SEED_TIMESTAMP, SEED_TIMESTAMP),
        )
        db.execute(
            "INSERT INTO draft_operations(id,draft_id,operation_key,scope_json,before_json,after_json,validation_json,created_at) VALUES('seed-op','seed-draft','k','{}','{}','{}','{}',?)",
            (SEED_TIMESTAMP,),
        )
        db.execute(
            "INSERT INTO field_change_previews(run_id,owner_id,conversation_id,revision,status,prepared_json,selected_json,created_at,updated_at) VALUES('seed-run',?,?,'1','prepared','{}','{}',?,?)",
            (owner, conversation_id, SEED_TIMESTAMP, SEED_TIMESTAMP),
        )
        scopes = (
            "message:" + conversation_id,
            "upload:" + conversation_id,
            "field-mapping:" + conversation_id,
            "operation:" + conversation_id,
            "retry:seed-run",
            "confirmation:seed-run",
            "field-selection:seed-run",
            "field-cancel:seed-run",
            "field-apply:seed-run",
            "field-confirmation:seed-task",
            "mapping-replacement:seed-draft",
            "mapping-apply:seed-draft",
        )
        for scope in scopes:
            db.execute(
                "INSERT INTO idempotency_receipts(id,principal_id,operation_scope,key,request_sha256,status,result_json,created_at) VALUES(?,?,?,?,'0','completed','{}',?)",
                ("seed-receipt-" + scope, owner, scope, "k-" + scope, SEED_TIMESTAMP),
            )
        db.execute(
            "INSERT INTO audit_events(id,actor_id,action,target_type,target_id,created_at,reason) VALUES('seed-audit-run',?,'artifact_download','run','seed-run',?,'')",
            (owner, SEED_TIMESTAMP),
        )
        db.execute(
            "INSERT INTO audit_events(id,actor_id,action,target_type,target_id,created_at,reason) VALUES('seed-audit-keep',?,'role_change','user',?,?,'')",
            (owner, owner, SEED_TIMESTAMP),
        )


def receipt_scopes_remaining(store):
    with connect(store.path) as db:
        return [row[0] for row in db.execute("SELECT operation_scope FROM idempotency_receipts")]


def test_delete_cascades_dependents_blobs_receipts_and_audit(tmp_path):
    client, store = setup(tmp_path)
    conversation_id = client.post("/api/v2/conversations", json={}).json()["id"]
    uploaded = client.post(
        f"/api/v2/conversations/{conversation_id}/files", files={"file": ("sample.csv", b"a,b\n1,2\n")}
    ).json()
    assert Worker(store, "worker-a").once()
    fake(client, conversation_id)
    assert Worker(store, "worker-a").once()
    with connect(store.path) as db:
        artifact = db.execute(
            "SELECT id,storage_key FROM artifacts WHERE conversation_id=? AND status='published'", (conversation_id,)
        ).fetchone()
        file_key = db.execute("SELECT storage_key FROM files WHERE id=?", (uploaded["file"]["id"],)).fetchone()[0]
    assert artifact is not None and artifact["storage_key"]
    with connect(store.path) as db:
        db.execute(
            "INSERT INTO idempotency_receipts(id,principal_id,operation_scope,key,request_sha256,status,result_json,created_at) VALUES('seed-receipt-undo','dev-user',?,'k-undo','0','completed','{}',?)",
            ("field-undo:" + artifact["id"], SEED_TIMESTAMP),
        )
        db.execute(
            "INSERT INTO audit_events(id,actor_id,action,target_type,target_id,created_at,reason) VALUES('seed-audit-artifact','dev-user','artifact_download','artifact',?,?,'')",
            (artifact["id"], SEED_TIMESTAMP),
        )
    seed_dependents(store, conversation_id)
    file_blob = store.root / file_key
    artifact_blob = store.root / artifact["storage_key"]
    assert file_blob.is_file() and artifact_blob.is_file()

    response = client.delete(f"/api/v2/conversations/{conversation_id}")
    assert response.status_code == 200, response.text
    assert response.json() == {"id": conversation_id, "deleted": True}

    counts = cascade_counts(store, conversation_id)
    assert all(value == 0 for value in counts.values()), counts
    with connect(store.path) as db:
        assert db.execute("SELECT COUNT(*) FROM artifact_edges").fetchone()[0] == 0
        assert db.execute("SELECT COUNT(*) FROM idempotency_receipts").fetchone()[0] == 0
        assert db.execute("SELECT COUNT(*) FROM audit_events").fetchone()[0] == 1  # 仅剩 role_change 保留行
    assert receipt_scopes_remaining(store) == []
    assert not file_blob.exists() and not artifact_blob.exists()

    assert client.get(f"/api/v2/conversations/{conversation_id}").status_code == 404
    events = client.get(f"/api/v2/conversations/{conversation_id}/events?after=0")
    assert events.status_code == 404
    assert events.json()["error"]["code"] == "conversation_not_found"
    assert client.get("/api/v2/conversations").json()["items"] == []


def test_delete_requires_owner_and_user_role(tmp_path):
    client, store = setup(tmp_path)
    conversation_id = client.post("/api/v2/conversations", json={}).json()["id"]

    client.post("/api/v2/dev/session", json={"user_id": "dev-other"})
    response = client.delete(f"/api/v2/conversations/{conversation_id}")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "insufficient_capability"
    client.post("/api/v2/dev/session", json={"user_id": "dev-admin"})
    assert client.delete(f"/api/v2/conversations/{conversation_id}").status_code == 403

    client.post("/api/v2/dev/session", json={"user_id": "dev-user"})
    missing = client.delete("/api/v2/conversations/nonexistent")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "conversation_not_found"
    assert client.delete(f"/api/v2/conversations/{conversation_id}").status_code == 200
    again = client.delete(f"/api/v2/conversations/{conversation_id}")
    assert again.status_code == 404
    assert again.json()["error"]["code"] == "conversation_not_found"
    assert client.get(f"/api/v2/conversations/{conversation_id}").status_code == 404


def test_delete_blocked_while_run_active(tmp_path):
    client, store = setup(tmp_path)
    conversation_id = client.post("/api/v2/conversations", json={}).json()["id"]
    uploaded = client.post(
        f"/api/v2/conversations/{conversation_id}/files", files={"file": ("sample.csv", b"a,b\n1,2\n")}
    ).json()
    ingest_run = uploaded["run"]["id"]

    blocked = client.delete(f"/api/v2/conversations/{conversation_id}")
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "conversation_active_run"
    assert client.get(f"/api/v2/conversations/{conversation_id}").status_code == 200
    assert client.get(f"/api/v2/runs/{ingest_run}").json()["status"] == "queued"

    assert Worker(store, "worker-a").once()
    waiting_run = fake(client, conversation_id, "confirm")
    assert Worker(store, "worker-a").once()
    assert client.get(f"/api/v2/runs/{waiting_run}").json()["status"] == "waiting_confirmation"
    assert client.delete(f"/api/v2/conversations/{conversation_id}").status_code == 409

    with connect(store.path) as db:
        db.execute("UPDATE runs SET status='cancelling' WHERE id=?", (ingest_run,))
    assert client.delete(f"/api/v2/conversations/{conversation_id}").status_code == 409

    with connect(store.path) as db:
        db.execute("UPDATE runs SET status='cancelled' WHERE id IN (?,?)", (ingest_run, waiting_run))
    assert client.delete(f"/api/v2/conversations/{conversation_id}").status_code == 200
    counts = cascade_counts(store, conversation_id)
    assert all(value == 0 for value in counts.values()), counts


def test_delete_keeps_blob_still_referenced_by_other_conversation(tmp_path):
    client, store = setup(tmp_path)
    first = client.post("/api/v2/conversations", json={}).json()["id"]
    second = client.post("/api/v2/conversations", json={}).json()["id"]
    payload = b"a,b\n1,2\n"
    client.post(f"/api/v2/conversations/{first}/files", files={"file": ("same.csv", payload)})
    client.post(f"/api/v2/conversations/{second}/files", files={"file": ("same.csv", payload)})
    with connect(store.path) as db:
        keys = {row[0] for row in db.execute("SELECT storage_key FROM files")}
    assert len(keys) == 1  # 内容寻址去重：两会话共享同一 Blob
    blob = store.root / keys.pop()
    assert blob.is_file()

    assert Worker(store, "worker-a").once()  # 仅消化 FIFO 头部（first 的摄入运行）
    assert client.delete(f"/api/v2/conversations/{first}").status_code == 200
    assert blob.is_file()  # second 仍引用同一 Blob，不得误删
    assert client.get(f"/api/v2/conversations/{second}").status_code == 200

    assert Worker(store, "worker-a").once()  # 消化 second 的摄入运行后再删
    assert client.delete(f"/api/v2/conversations/{second}").status_code == 200
    assert not blob.exists()
