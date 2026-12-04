import asyncio
import os

import pytest

from codepath.runner import execute

pytestmark = pytest.mark.skipif(
    os.environ.get("CODEPATH_TEST_DOCKER") != "1",
    reason="Docker integration tests are opt-in",
)


@pytest.mark.parametrize(
    ("code", "stdin", "status", "output"),
    [
        ("print(int(input())*2)", "21", "ok", "42"),
        ("print(1/0)", "", "error", "ZeroDivisionError"),
        ("while True: pass", "", "timeout", ""),
        ("print('x'*90000)", "", "output_limit", "x"),
        ("print(len(bytearray(320 * 1024 * 1024)))", "", "error", ""),
        (
            "import os; print(os.getuid()); print(os.path.exists('/var/run/docker.sock'))",
            "",
            "ok",
            "65534\nFalse",
        ),
        ("open('/codepath-test','w')", "", "error", "Read-only file system"),
        (
            "import socket; s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(('192.0.2.1', 9))",
            "",
            "error",
            "Network is unreachable",
        ),
    ],
)
def test_docker_runner(code, stdin, status, output):
    result = asyncio.run(execute(code, stdin))
    assert result["status"] == status
    assert output in result["output"]
    assert len(result["output"].encode()) <= 65536
