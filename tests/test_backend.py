import os
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(REPO_ROOT, "backend"))

import local_server as srv  # noqa: E402


class BackendReferenceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmpdir.name, "quota_test.db")
        self.store = srv.AtomicQuotaAndCacheStore(self.db_path, monthly_limit=200)
        self.rate = srv.SlidingWindowRateLimiter(max_requests=500, window_seconds=60)

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def _service(self, **kwargs):
        return srv.CatalogProxyService(
            store=self.store,
            rate_limiter=kwargs.pop("rate_limiter", self.rate),
            allowed_origins=kwargs.pop("allowed_origins", ["https://example.github.io"]),
            api_key=kwargs.pop("api_key", "super-secret-test-key-12345"),
            mock_mode=kwargs.pop("mock_mode", True),
            upstream_fetcher=kwargs.pop("upstream_fetcher", None),
        )

    def test_valid_mock_search_and_cache_reuses_without_extra_quota(self):
        calls = {"n": 0}

        def fetcher(params, _key):
            calls["n"] += 1
            return srv.mock_upstream_fetcher(params, _key)

        svc = self._service(upstream_fetcher=fetcher)
        status1, body1, cors1 = svc.handle_search(
            {"q": ["prensa francesa"], "gl": ["mx"], "hl": ["es"], "currency": ["MXN"]},
            "10.0.0.1",
            "https://example.github.io",
        )
        self.assertEqual(status1, 200)
        self.assertFalse(body1["from_cache"])
        self.assertEqual(body1["quota"]["used"], 1)
        self.assertEqual(cors1["Access-Control-Allow-Origin"], "https://example.github.io")
        self.assertEqual(calls["n"], 1)

        # Second identical search hits cache: 0 additional upstream calls, 0 additional quota
        status2, body2, _ = svc.handle_search(
            {"q": ["prensa francesa"], "gl": ["mx"], "hl": ["es"], "currency": ["MXN"]},
            "10.0.0.2",
            "https://example.github.io",
        )
        self.assertEqual(status2, 200)
        self.assertTrue(body2["from_cache"])
        self.assertEqual(body2["quota"]["used"], 1)
        self.assertEqual(calls["n"], 1)

    def test_cors_blocks_unlisted_origin(self):
        svc = self._service()
        status, body, cors = svc.handle_search(
            {"q": ["cafe"]},
            "10.0.0.1",
            "https://evil.example",
        )
        self.assertEqual(status, 403)
        self.assertEqual(body["error"], "ORIGIN_NOT_ALLOWED")
        self.assertEqual(cors, {})

    def test_parameter_validation(self):
        svc = self._service()
        for bad_qs in [
            {},
            {"q": ["   "]},
            {"q": ["regalo<script>alert(1)</script>"]},
            {"q": ["cafe"], "gl": ["us"]},
            {"q": ["cafe"], "min_price": ["abc"]},
            {"q": ["cafe"], "min_price": ["900"], "max_price": ["100"]},
        ]:
            status, body, _ = svc.handle_search(bad_qs, "10.0.0.1", None)
            self.assertEqual(status, 400, f"Expected 400 for {bad_qs}, got {status} {body}")
        self.assertEqual(self.store.get_quota_used(), 0)

    def test_upstream_error_counts_quota_no_retries_and_redacts_secret(self):
        calls = {"n": 0}
        secret = "MY_REAL_LOOKING_SECRET_9876"

        def failing_fetcher(_params, key):
            calls["n"] += 1
            raise RuntimeError(f"HTTP 500 calling upstream with api_key={key}")

        svc = self._service(api_key=secret, upstream_fetcher=failing_fetcher)
        status, body, _ = svc.handle_search({"q": ["termo"]}, "10.0.0.1", None)
        self.assertEqual(status, 502)
        self.assertEqual(calls["n"], 1)  # Zero retries
        self.assertEqual(body["quota"]["used"], 1)  # Attempt counted even on error
        self.assertNotIn(secret, str(body))
        self.assertIn("[REDACTED]", body["detail"])

    def test_rate_limit_blocks_burst_per_ip(self):
        limiter = srv.SlidingWindowRateLimiter(max_requests=2, window_seconds=60)
        svc = self._service(rate_limiter=limiter)
        s1, _, _ = svc.handle_search({"q": ["uno"]}, "10.0.0.5", None)
        s2, _, _ = svc.handle_search({"q": ["dos"]}, "10.0.0.5", None)
        s3, b3, _ = svc.handle_search({"q": ["tres"]}, "10.0.0.5", None)
        self.assertEqual((s1, s2, s3), (200, 200, 429))
        self.assertEqual(b3["error"], "RATE_LIMITED")

    def test_global_quota_atomic_under_concurrency_at_200(self):
        lock = threading.Lock()
        upstream_calls = {"n": 0}

        def counted_fetcher(params, key):
            with lock:
                upstream_calls["n"] += 1
            return srv.mock_upstream_fetcher(params, key)

        svc = self._service(upstream_fetcher=counted_fetcher)

        def call_one(i: int):
            return svc.handle_search({"q": [f"regalo unico {i}"]}, f"10.0.1.{i % 250}", None)[0]

        with ThreadPoolExecutor(max_workers=12) as pool:
            statuses = list(pool.map(call_one, range(240)))

        self.assertEqual(statuses.count(200), 200)
        self.assertEqual(statuses.count(429), 40)
        self.assertEqual(upstream_calls["n"], 200)
        self.assertEqual(self.store.get_quota_used(), 200)


if __name__ == "__main__":
    unittest.main()
