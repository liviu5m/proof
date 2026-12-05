"""Load test for GET /api/runs against a live server. Not run in CI.

Usage:
    python scripts/load_test.py --email you@example.com --password secret

Exits 0 when p95 < threshold, 1 on a slow run, 2 when login fails.
"""

import argparse
import asyncio
import time

import httpx

PAGE_SHAPE = {"items", "total", "limit", "offset"}


async def measure(args: argparse.Namespace) -> int:
    async with httpx.AsyncClient(base_url=args.base_url, timeout=30.0) as client:
        login = await client.post(
            "/api/auth/login",
            json={"email": args.email, "password": args.password},
        )
        if login.status_code != 200:
            print(f"login failed: {login.status_code} {login.text[:200]}")
            return 2

        # warm-up: connection setup and query planning must not land in the sample
        await client.get("/api/runs/", params={"limit": args.page_size})

        latencies: list[float] = []
        failures: list[int] = []

        async def one() -> None:
            start = time.perf_counter()
            resp = await client.get("/api/runs/", params={"limit": args.page_size})
            latencies.append(time.perf_counter() - start)
            if resp.status_code != 200:
                failures.append(resp.status_code)
            elif set(resp.json()) != PAGE_SHAPE:
                failures.append(-1)

        await asyncio.gather(*(one() for _ in range(args.requests)))

    latencies.sort()
    p50 = latencies[len(latencies) // 2]
    p95 = latencies[max(0, int(len(latencies) * 0.95) - 1)]
    slowest = latencies[-1]

    print(f"requests: {len(latencies)}  failures: {len(failures)}")
    print(f"p50: {p50:.3f}s  p95: {p95:.3f}s  max: {slowest:.3f}s")
    if failures:
        print(f"failure codes: {sorted(set(failures))}")

    if failures or p95 >= args.threshold:
        print(f"FAIL: p95 {p95:.3f}s >= {args.threshold}s or errors present")
        return 1
    print(f"OK: p95 {p95:.3f}s < {args.threshold}s")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument("--email", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--requests", type=int, default=50)
    parser.add_argument("--page-size", type=int, default=20)
    parser.add_argument("--threshold", type=float, default=2.0, help="p95 limit, secs")
    args = parser.parse_args()
    raise SystemExit(asyncio.run(measure(args)))


if __name__ == "__main__":
    main()
