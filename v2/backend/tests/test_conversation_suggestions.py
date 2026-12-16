"""#435：助手消息携带下一步建议（对话式引导芯片的数据源与占位回填）。

#476（W0）：无附件双通路、可直发完整句（无占位符）、导出后事实驱动分支。
"""
from io import BytesIO

from openpyxl import Workbook

from test_log_parse_slice import setup as parse_setup, upload
from test_postprocessing import upload as upload_raw
from test_field_mapping_slice import setup as mapping_setup, enqueue, mappings


def _assistant_messages(client, conversation):
    detail = client.get(f"/api/v2/conversations/{conversation}").json()
    return [m for m in detail["messages"] if m["actor"] == "assistant"]


def _enum_attachment(sheet="事件结果", value="允许"):
    workbook = Workbook()
    sheet_obj = workbook.active
    sheet_obj.title = sheet
    sheet_obj.append(["mappingType", "orgValue", "mappingValue"])
    sheet_obj.append(["EQUAL", "allow", value])
    out = BytesIO()
    workbook.save(out)
    workbook.close()
    return out.getvalue()


def test_upload_validated_without_attachment_offers_dual_path(tmp_path):
    """#476 J4：无枚举附件时给「上传映射附件 / 载入示例字典」双通路，不推荐不可用的提取动作。"""
    client, store, conversation, worker = parse_setup(tmp_path)
    file_id = upload(client, conversation, worker)
    suggestions = next(m["payload"]["suggestions"] for m in _assistant_messages(client, conversation)
                       if m["payload"].get("suggestions"))
    ids = [item["id"] for item in suggestions]
    assert ids == ["upload_enum_attachment", "load_sample_enum", "log_parse"]
    assert not any(item["id"] == "enum_extract" for item in suggestions)
    assert not any(item["id"] == "field_mapping" for item in suggestions)
    log_parse = next(item for item in suggestions if item["id"] == "log_parse")
    assert log_parse["type"] == "action" and log_parse["file_id"] == file_id
    assert len(suggestions) <= 4


def test_upload_validated_with_attachment_offers_sendable_extract(tmp_path):
    """#496 A1：提取话术锚定当前附件真实 sheet 字段，不再硬编码 threat_type。"""
    client, store, conversation, worker = parse_setup(tmp_path)
    upload_raw(client, conversation, "enum.xlsx", _enum_attachment(sheet="事件结果"), "enum_mapping")
    assert worker.once()
    upload(client, conversation, worker)
    suggestions = next(m["payload"]["suggestions"] for m in _assistant_messages(client, conversation)
                       if m["payload"].get("suggestions")
                       and any(item["id"] == "enum_extract" for item in m["payload"]["suggestions"]))
    prompt = next(item for item in suggestions if item["id"] == "enum_extract")
    assert prompt["type"] == "prompt" and prompt["text"] == "提取 事件结果 的枚举值"


def test_upload_validated_anchors_first_sheet_of_multi_field_attachment(tmp_path):
    """#496 A1：多附件按最新优先合并字段，取最新附件首个 sheet 锚定，多 sheet 也不打空。"""
    client, store, conversation, worker = parse_setup(tmp_path)
    workbook_bytes = _enum_attachment(sheet="威胁类型")
    upload_raw(client, conversation, "enum.xlsx", workbook_bytes, "enum_mapping")
    assert worker.once()
    upload_raw(client, conversation, "enum2.xlsx", _enum_attachment(sheet="事件结果"), "enum_mapping")
    assert worker.once()
    upload(client, conversation, worker)
    # 定位主数据校验消息（含 log_parse chip）；附件完成消息的字段锚定由 A3 测试单独覆盖。
    suggestions = next(m["payload"]["suggestions"] for m in _assistant_messages(client, conversation)
                       if m["payload"].get("suggestions")
                       and any(item["id"] == "log_parse" for item in m["payload"]["suggestions"]))
    prompt = next(item for item in suggestions if item["id"] == "enum_extract")
    assert prompt["text"] == "提取 事件结果 的枚举值"


def test_enum_attachment_completion_refreshes_suggestions(tmp_path):
    """#496 A3：附件校验完成的助手消息携带按新字段生成的新目录，旧双通路 chips 不再残留。"""
    client, store, conversation, worker = parse_setup(tmp_path)
    upload_raw(client, conversation, "enum.xlsx", _enum_attachment(sheet="威胁类型"), "enum_mapping")
    assert worker.once()
    suggestions = next(m["payload"]["suggestions"] for m in _assistant_messages(client, conversation)
                       if m["payload"].get("suggestions"))
    assert not any(item["id"] in ("upload_enum_attachment", "load_sample_enum") for item in suggestions)
    prompt = next(item for item in suggestions if item["id"] == "enum_extract")
    assert prompt["type"] == "prompt" and prompt["text"] == "提取 威胁类型 的枚举值"


def test_catalog_texts_are_sendable_without_placeholders():
    """#476 J1：目录话术一律是可直发的完整句，不含【占位符】。
    #496 A5：逐项断言非空后再查占位符，空话术不再被 comprehension 过滤逃逸。"""
    from toolwithagent_v2.runtime import suggestions as catalog
    catalogs = [
        catalog.upload_validated("file-id"),
        catalog.upload_validated("file-id", ["威胁类型"]),
        catalog.enum_attachment_validated(["威胁类型"]),
        catalog.classification_done(["威胁类型"]),
        catalog.classification_done([]),
        catalog.mapping_done(),
        catalog.business_done(["export"]),
        catalog.business_done(["enum_fill"]),
        catalog.business_done(["threat_fill"]),
        catalog.business_done(["enum_fill", "export"]),
        catalog.business_done(["field_mapping"]),
        catalog.business_done([]),
    ]
    checked = 0
    for group in catalogs:
        for item in group:
            text = item.get("text")
            if text is None:
                continue
            assert text.strip(), f"{item['id']} 话术为空"
            assert "【" not in text and "】" not in text
            checked += 1
    assert checked >= 5


def test_export_suggestions_follow_conversation_facts():
    """#476 缺口 e：导出后建议为事实相干分支（新一轮/修正重导出），不再是固定链「继续标准字段映射」。
    #496 A4：export 分支先判，同轮含填充时已导出不重复提示导出。"""
    from toolwithagent_v2.runtime import suggestions as catalog
    exported = catalog.business_done(["export"])
    assert [item["id"] for item in exported] == ["new_file_round", "revise_reexport"]
    assert all(item["type"] == "prompt" for item in exported)
    assert [item["id"] for item in catalog.business_done(["enum_fill", "export"])] == ["new_file_round", "revise_reexport"]
    assert catalog.business_done(["field_mapping"])[0]["id"] == "export_config"
    assert catalog.business_done(["log_parse"]) == []
    assert catalog.business_done([]) == []


def test_mapping_without_classification_is_rejected_with_guidance(tmp_path):
    client, store, conversation, worker = parse_setup(tmp_path)
    file_id = upload(client, conversation, worker)
    response = client.post(f"/api/v2/conversations/{conversation}/field-mapping",
                           json={"file_id": file_id, "product": "p", "log_vendor": "v"})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "classification_required"


def test_classification_done_suggestions_use_artifact_entry(tmp_path):
    client, store, conversation, worker = parse_setup(tmp_path)
    file_id = upload(client, conversation, worker)
    client.post(f"/api/v2/conversations/{conversation}/log-parse", json={"file_id": file_id})
    assert worker.once()
    detail = client.get(f"/api/v2/conversations/{conversation}").json()
    classification = next(a for a in detail["artifacts"] if a["kind"] == "log_classification")
    suggestions = next(m["payload"]["suggestions"] for m in detail["messages"]
                       if m["actor"] == "assistant" and m["payload"].get("suggestions")
                       and any(s["id"] == "field_mapping" and s.get("classification_artifact_id")
                               for s in m["payload"]["suggestions"]))
    mapping = next(item for item in suggestions if item["id"] == "field_mapping")
    assert mapping["classification_artifact_id"] == classification["id"]
    open_results = next(item for item in suggestions if item["id"] == "open_results")
    assert open_results["artifact_id"] == classification["id"]
    # #496 A2：无枚举附件时省略提取 prompt，不引导死胡同。
    assert not any(item["id"] == "enum_extract" for item in suggestions)


def test_classification_done_anchors_extract_at_attachment_field(tmp_path):
    """#496 A1/A2：有枚举附件时提取话术按真实 sheet 字段锚定。"""
    client, store, conversation, worker = parse_setup(tmp_path)
    upload_raw(client, conversation, "enum.xlsx", _enum_attachment(sheet="威胁类型"), "enum_mapping")
    assert worker.once()
    file_id = upload(client, conversation, worker)
    client.post(f"/api/v2/conversations/{conversation}/log-parse", json={"file_id": file_id})
    assert worker.once()
    suggestions = next(m["payload"]["suggestions"] for m in _assistant_messages(client, conversation)
                       if m["payload"].get("suggestions")
                       and any(item["id"] == "enum_extract" for item in m["payload"]["suggestions"]))
    extract = next(item for item in suggestions if item["id"] == "enum_extract")
    assert extract["text"] == "提取 威胁类型 的枚举值"


def test_mapping_done_and_failed_suggestions(tmp_path):
    client, store, conversation, worker, business, file_id = mapping_setup(tmp_path)
    assert enqueue(client, conversation, file_id, key="suggest-ok").status_code == 201
    assert worker.once()
    detail = client.get(f"/api/v2/conversations/{conversation}").json()
    done = next(m["payload"]["suggestions"] for m in detail["messages"]
                if m["actor"] == "assistant" and m["payload"].get("suggestions")
                and any(s["id"] == "mapping_edit" for s in m["payload"]["suggestions"]))
    # #465 三层分工：映射完成的查看/下载由产物卡承载，chips 只留下一轮 prompt。
    assert [item["id"] for item in done] == ["mapping_edit"]
    assert all(item["type"] == "prompt" for item in done)
    edit = done[0]
    assert "【" not in edit["text"] and edit["text"]

    business.fail = True
    failed_run = enqueue(client, conversation, file_id, key="suggest-fail").json()["run"]["id"]
    assert worker.once()
    detail = client.get(f"/api/v2/conversations/{conversation}").json()
    failed_message = next(m for m in detail["messages"]
                          if m["actor"] == "assistant" and m.get("run_id") == failed_run
                          and m["payload"].get("suggestions"))
    assert {item["id"] for item in failed_message["payload"]["suggestions"]} == {"retry", "open_trace"}
    assert client.get(f"/api/v2/runs/{failed_run}").json()["status"] == "failed"


def test_upload_with_text_finishes_silently_without_guidance(tmp_path):
    """#529：与文本同发（with_text=true）的校验运行完成后不发引导语与建议 chips，文件照常标记已完成。"""
    client, store, conversation, worker = parse_setup(tmp_path)
    response = client.post(f"/api/v2/conversations/{conversation}/files",
                           files={"file": ("log.txt", b"kind=attack SECRET\n")}, data={"with_text": "true"})
    assert response.status_code == 201, response.text
    assert worker.once()
    assert _assistant_messages(client, conversation) == []
    assert client.get(f"/api/v2/conversations/{conversation}").json()["files"][0]["parse_status"] == "succeeded"


def test_upload_without_text_keeps_validation_guidance(tmp_path):
    """#529：仅发文件保持现状——校验完成后仍有引导语与建议 chips。"""
    client, store, conversation, worker = parse_setup(tmp_path)
    response = client.post(f"/api/v2/conversations/{conversation}/files",
                           files={"file": ("log.txt", b"kind=attack SECRET\n")})
    assert response.status_code == 201, response.text
    assert worker.once()
    guidance = _assistant_messages(client, conversation)
    assert len(guidance) == 1
    assert guidance[0]["payload"]["suggestions"]
    assert client.get(f"/api/v2/conversations/{conversation}").json()["files"][0]["parse_status"] == "succeeded"
