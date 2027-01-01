"""Expose a private Docker bridge endpoint only on the Linux host's loopback."""

import asyncio
import ipaddress
import sys


async def relay(reader, writer):
    while data := await reader.read(65536):
        writer.write(data)
        await writer.drain()
    writer.write_eof()


async def serve(container, address, port):
    async def connect(reader, writer):
        try:
            upstream, remote = await asyncio.open_connection(address, port)
            try:
                await asyncio.gather(relay(reader, remote), relay(upstream, writer))
            finally:
                remote.close()
        except ConnectionError:
            # Includes probes before the model is ready and disconnected clients.
            pass
        finally:
            writer.close()

    async with await asyncio.start_server(connect, '127.0.0.1', port) as server:
        print(f'Forwarding 127.0.0.1:{port}. Wait for the engine to finish loading.')
        logs = await asyncio.create_subprocess_exec('docker', 'logs', '--follow', container)
        try:
            return await logs.wait()
        finally:
            if logs.returncode is None:
                logs.terminate()


if __name__ == '__main__':
    try:
        sys.exit(asyncio.run(serve(sys.argv[1], str(ipaddress.IPv4Address(sys.argv[2])), int(sys.argv[3]))))
    except KeyboardInterrupt:
        sys.exit(130)
