"""The host launches Docker CLI only. Student code runs inside a disposable container."""

import asyncio
import contextlib
import os
import time
from uuid import uuid4

IMAGE = os.getenv(
    "CODEPATH_IMAGE",
    "python@sha256:78387bc3881b8273120a12ebe6c1ab22b018ccc2c9adf565ae1ac9b536e184ea",
)
LIMIT = 65_536
CAPACITY = asyncio.Semaphore(2)


class RunnerUnavailable(Exception):
    pass


class OutputLimit(Exception):
    pass


async def docker(*args, timeout=12):
    proc = await asyncio.create_subprocess_exec(
        "docker",
        *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    try:
        output, _ = await asyncio.wait_for(proc.communicate(), timeout)
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    return proc.returncode, output


async def execute(code, stdin):
    async with CAPACITY:
        return await _execute(code, stdin)


async def _execute(code, stdin):
    name = "codepath-run-" + uuid4().hex
    proc = None
    started = time.monotonic()
    data = bytearray()
    status = "ok"
    try:
        rc, _ = await docker(
            "create",
            "--name",
            name,
            "--pull=never",
            "-i",
            "--network=none",
            "--read-only",
            "--tmpfs",
            "/tmp:rw,noexec,nosuid,nodev,size=16m",
            "--workdir",
            "/tmp",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges=true",
            "--user",
            "65534:65534",
            "--pids-limit=32",
            "--memory=256m",
            "--memory-swap=256m",
            "--cpus=1",
            "--ulimit",
            "nofile=64:64",
            "--log-driver=none",
            IMAGE,
            "python",
            "-I",
            "-B",
            "-u",
            "-c",
            code,
        )
        if rc:
            raise RunnerUnavailable
        started = time.monotonic()
        proc = await asyncio.create_subprocess_exec(
            "docker",
            "start",
            "-ai",
            name,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )

        async def feed():
            try:
                proc.stdin.write(stdin.encode())
                await proc.stdin.drain()
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                proc.stdin.close()

        async def read():
            while chunk := await proc.stdout.read(8192):
                remaining = LIMIT - len(data)
                data.extend(chunk[:remaining])
                if len(chunk) > remaining:
                    raise OutputLimit
            return await proc.wait()

        writer = asyncio.create_task(feed())
        try:
            rc = await asyncio.wait_for(read(), 3)
            if rc:
                status = "error"
        except TimeoutError:
            status = "timeout"
        except OutputLimit:
            status = "output_limit"
        finally:
            writer.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await writer
        elapsed = round((time.monotonic() - started) * 1000)
        return {
            "status": status,
            "output": data.decode(errors="replace"),
            "elapsed_ms": elapsed,
        }
    except (OSError, TimeoutError, ValueError) as exc:
        raise RunnerUnavailable from exc
    finally:
        if proc and proc.returncode is None:
            proc.kill()
        with contextlib.suppress(OSError, TimeoutError):
            await docker("rm", "-f", name)
        if proc and proc.returncode is None:
            # Drain the closed attach pipe so asyncio can reap the CLI process.
            await proc.communicate()
