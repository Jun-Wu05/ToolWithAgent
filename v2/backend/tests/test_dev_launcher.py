"""v2/dev.py 启动器纯函数单测：环境组装、端口探测与 bootstrap 判定，不启动真实子进程。"""
import importlib.util
import os
import socket
from pathlib import Path

# 按路径导入 v2/dev.py（它不属于 toolwithagent_v2 包，不能用普通 import）。
DEV_PATH = Path(__file__).resolve().parents[2] / "dev.py"
_spec = importlib.util.spec_from_file_location("v2_dev_launcher", DEV_PATH)
dev = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dev)


def os_pathsep() -> str:
    return os.pathsep


def test_build_environment_fills_defaults_and_merges_pythonpath(tmp_path, monkeypatch):
    for name in ("V2_DATA_DIR", "V2_MODE", "V2_WORKER_CONCURRENCY", "PYTHONPATH"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("PYTHONPATH", "outside" + os_pathsep() + str(tmp_path))
    env = dev.build_environment(tmp_path)
    assert env["V2_DATA_DIR"] == str(tmp_path / "tmp" / "v2-data")
    assert env["V2_MODE"] == "development"
    assert env["V2_WORKER_CONCURRENCY"] == "1"
    entries = env["PYTHONPATH"].split(os_pathsep())
    # 用户已有 PYTHONPATH 保留在前，仓库根与 v2/backend 追加且不重复。
    assert entries[:2] == ["outside", str(tmp_path)]
    assert entries.count(str(tmp_path)) == 1
    assert str(tmp_path / "v2" / "backend") in entries


def test_build_environment_respects_explicit_user_values(tmp_path, monkeypatch):
    monkeypatch.setenv("V2_DATA_DIR", r"D:\elsewhere")
    monkeypatch.setenv("V2_MODE", "production")
    env = dev.build_environment(tmp_path)
    assert env["V2_DATA_DIR"] == r"D:\elsewhere"
    assert env["V2_MODE"] == "production"


def test_port_available_reports_bound_port_as_busy():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as holder:
        holder.bind((dev.HOST, 0))
        holder.listen(1)
        port = holder.getsockname()[1]
        assert not dev.port_available(dev.HOST, port)
    assert dev.port_available(dev.HOST, port)


def test_pip_marker_tracks_pyproject_digest(tmp_path):
    backend = tmp_path / "v2" / "backend"
    backend.mkdir(parents=True)
    pyproject = backend / "pyproject.toml"
    pyproject.write_text("dependencies = []\n", encoding="utf-8")
    first = dev.pip_marker_content(tmp_path)
    assert first == dev.pip_marker_content(tmp_path)
    pyproject.write_text('dependencies = ["uvicorn"]\n', encoding="utf-8")
    assert dev.pip_marker_content(tmp_path) != first


def test_venv_python_follows_platform_layout(tmp_path, monkeypatch):
    monkeypatch.delenv("V2_VENV_DIR", raising=False)
    monkeypatch.setattr(dev.os, "name", "nt", raising=False)
    assert dev.venv_python(tmp_path).as_posix().endswith("tmp/venv/Scripts/python.exe")
    monkeypatch.setattr(dev.os, "name", "posix", raising=False)
    assert dev.venv_python(tmp_path).as_posix().endswith("tmp/venv/bin/python")


def test_venv_python_respects_shared_v2_venv_dir(tmp_path, monkeypatch):
    shared = tmp_path / "shared-venv"
    monkeypatch.setattr(dev.os, "name", "nt", raising=False)
    assert dev.venv_python(tmp_path, {"V2_VENV_DIR": str(shared)}) == shared / "Scripts/python.exe"
    assert dev.venv_python(tmp_path, {"V2_VENV_DIR": "custom/venv"}) == tmp_path / "custom/venv/Scripts/python.exe"


def test_bootstrap_lock_serializes_and_recovers_from_stale(tmp_path):
    first = dev.acquire_bootstrap_lock(tmp_path, timeout_seconds=0.1)
    assert first is not None and first.exists()
    # 持锁期间第二个启动器拿不到锁（超时返回 None），不并发写坏共享环境。
    assert dev.acquire_bootstrap_lock(tmp_path, timeout_seconds=0.1) is None
    dev.release_bootstrap_lock(first)
    assert not first.exists()
    # 进程崩溃残留的锁按 mtime 判过期，可自动回收。
    stale = tmp_path / dev.BOOTSTRAP_LOCK
    stale.write_text("999 0", encoding="utf-8")
    os.utime(stale, (0, 0))
    recovered = dev.acquire_bootstrap_lock(tmp_path, timeout_seconds=1)
    assert recovered is not None
    dev.release_bootstrap_lock(recovered)
