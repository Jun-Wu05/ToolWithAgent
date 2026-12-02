"""#435 对话式引导建议目录：按业务节点给出 ≤4 个可执行下一步。

建议是按状态过滤的「过滤器」，不是功能目录（设计定稿见 #435 评论）：
动作芯片由前端接既有 API；prompt 芯片只填入输入框，由用户确认后发送。
字段值为 None 表示占位——由 store 在产物发布后回填真实 ID。
#476（W0）：话术改可直发完整句（去【占位符】，ChatGPT/Manus 先例）；
无枚举附件时给「上传映射附件 / 载入示例字典」双通路（NN/g Loggly
先例：补数据 / 示例数据），不推荐当前不可用的动作；导出后的下一步
由本轮事实给相干分支，不再取固定阶段链（业界对照无固定链先例）。
"""

MAX_SUGGESTIONS = 4

# 示例话术里的字段名与内置示例映射附件（v2/frontend/public/samples/sample-enum-mapping.xlsx）
# 的 sheet 一致：零准备会话直发即可跑通；用户自带附件时由 #402 逐字段严格校验兜底纠正。
SAMPLE_ENUM_FIELD = "threat_type"


def upload_validated(file_id, has_enum_attachment=False):
    """主数据校验通过：意图气泡。无枚举附件时给填充双通路（#476 J4：通路不隐身）。"""
    if has_enum_attachment:
        return [
            {"type": "prompt", "id": "enum_extract", "label": "提取字段枚举值",
             "text": f"提取 {SAMPLE_ENUM_FIELD} 的枚举值"},
            {"type": "action", "id": "log_parse", "label": "日志类型提取", "file_id": file_id},
        ]
    return [
        {"type": "action", "id": "upload_enum_attachment", "label": "上传映射附件"},
        {"type": "action", "id": "load_sample_enum", "label": "载入示例字典"},
        {"type": "action", "id": "log_parse", "label": "日志类型提取", "file_id": file_id},
    ]


def classification_done():
    """日志类型提取完成：映射走分类产物入口（#432 后两入口同源）。"""
    return [
        {"type": "action", "id": "field_mapping", "label": "标准字段映射",
         "classification_artifact_id": None},
        {"type": "action", "id": "open_results", "label": "查看解析规则", "artifact_id": None},
        {"type": "prompt", "id": "enum_extract", "label": "提取字段枚举值",
         "text": f"提取 {SAMPLE_ENUM_FIELD} 的枚举值"},
    ]


def mapping_done():
    """字段映射完成（#465 三层分工）：查看/下载是卡片固有按钮，chips 只留下一轮 prompt。"""
    return [
        {"type": "prompt", "id": "mapping_edit", "label": "修改映射（多步可一句话）",
         "text": "给当前映射增加源端口，删除协议类型"},
    ]


def business_done(operations=None):
    """业务操作完成（#465 三层分工）：chips 只做锚定本轮的下一轮 prompt，不再重复卡片操作。

    #476：导出后的建议取自本轮事实（已导出 → 新一轮解析或修正后重导出；
    仅完成映射 → 导出），不再推荐固定阶段链的「继续标准字段映射」。
    """
    operations = operations or []
    if any(op in ("enum_fill", "threat_fill") for op in operations):
        return [
            {"type": "prompt", "id": "export_config", "label": "导出当前解析规则",
             "text": "导出当前解析规则"},
        ]
    if "export" in operations:
        return [
            {"type": "prompt", "id": "new_file_round", "label": "新日志再跑一轮",
             "text": "对新上传的日志再做一次日志类型提取和标准字段映射"},
            {"type": "prompt", "id": "revise_reexport", "label": "修正后重新导出",
             "text": "修正当前映射后重新导出入口规则"},
        ]
    if "field_mapping" in operations:
        return [
            {"type": "prompt", "id": "export_config", "label": "导出当前解析规则",
             "text": "导出当前解析规则"},
        ]
    return []


def failed():
    """失败引导：重试 + 查看轨迹（run_id 取自消息自身，不重复携带）。"""
    return [
        {"type": "action", "id": "retry", "label": "重试"},
        {"type": "action", "id": "open_trace", "label": "查看轨迹"},
    ]
