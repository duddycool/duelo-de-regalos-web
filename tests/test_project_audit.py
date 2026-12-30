import json
import os
import re
import unittest

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

SKIP_DIRS = {".git", "__pycache__", "node_modules"}
TEXT_EXTS = {".html", ".css", ".js", ".mjs", ".py", ".json", ".webmanifest", ".md", ".svg", ".toml", ".example"}

LEAK_PATTERNS = [
    ("local macOS user path", re.compile(r"/Users/[A-Za-z0-9._-]+")),
    ("email address", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    ("private key header", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("likely Google API key", re.compile(r"AIza[0-9A-Za-z\-_]{35}")),
    ("likely OpenAI/Stripe key", re.compile(r"\bsk-[A-Za-z0-9]{20,}")),
    ("affiliate param in code", re.compile(r"[?&]tag=[A-Za-z0-9\-_]+-20\b")),
]


class ProjectAuditTests(unittest.TestCase):
    def test_manifest_uses_relative_scope_and_existing_icons(self):
        path = os.path.join(REPO_ROOT, "manifest.webmanifest")
        with open(path, encoding="utf-8") as f:
            manifest = json.load(f)
        self.assertEqual(manifest["lang"], "es-MX")
        self.assertEqual(manifest["start_url"], "./")
        self.assertEqual(manifest["scope"], "./")
        self.assertEqual(manifest["display"], "standalone")
        self.assertGreaterEqual(len(manifest["icons"]), 3)
        for icon in manifest["icons"]:
            self.assertTrue(icon["src"].startswith("./"))
            icon_path = os.path.join(REPO_ROOT, icon["src"][2:])
            self.assertTrue(os.path.isfile(icon_path), f"Missing icon: {icon_path}")

    def test_service_worker_caches_only_relative_public_assets(self):
        sw_path = os.path.join(REPO_ROOT, "sw.js")
        with open(sw_path, encoding="utf-8") as f:
            sw = f.read()
        self.assertIn("PUBLIC_STATIC_ASSETS", sw)
        self.assertIn("/shopping/", sw)
        self.assertIn("/api/", sw)
        self.assertNotIn("serpapi.com", sw.lower())
        # Ensure all listed assets exist
        block = re.search(r"PUBLIC_STATIC_ASSETS\s*=\s*\[(.*?)\];", sw, re.S)
        self.assertIsNotNone(block)
        entries = re.findall(r'"([^"]+)"', block.group(1))
        for entry in entries:
            self.assertTrue(entry.startswith("./"), f"Non-relative SW asset: {entry}")
            if entry != "./":
                self.assertTrue(os.path.isfile(os.path.join(REPO_ROOT, entry[2:])), f"Missing SW asset: {entry}")

    def test_index_has_csp_and_no_external_runtime_dependencies(self):
        with open(os.path.join(REPO_ROOT, "index.html"), encoding="utf-8") as f:
            html = f.read()
        self.assertIn('lang="es-MX"', html)
        self.assertIn("Content-Security-Policy", html)
        self.assertNotIn("fonts.googleapis.com", html)
        self.assertNotIn("cdn.jsdelivr.net", html)
        self.assertNotIn("unpkg.com", html)
        self.assertNotIn("googletagmanager", html)
        self.assertNotIn("analytics", html.lower().replace("sin analytics", ""))
        self.assertNotRegex(html, r'<script[^>]+src="https?://')
        self.assertNotRegex(html, r'<link[^>]+href="https?://')
        with open(os.path.join(REPO_ROOT, "js", "app.js"), encoding="utf-8") as f:
            app_js = f.read()
        self.assertNotIn('style: "', app_js)

    def test_backend_adapter_is_disabled_by_default_and_has_no_endpoint_or_key(self):
        with open(os.path.join(REPO_ROOT, "js", "backend_adapter.js"), encoding="utf-8") as f:
            js = f.read()
        self.assertIn("enabled: false", js)
        self.assertNotIn("https://serpapi.com", js)
        self.assertNotIn("api_key=", js)

    def test_no_secrets_personal_data_or_local_paths_in_repo(self):
        findings = []
        for root, dirs, files in os.walk(REPO_ROOT):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            for name in files:
                if name == "test_project_audit.py":
                    continue
                ext = os.path.splitext(name)[1].lower()
                if ext not in TEXT_EXTS and name != ".gitignore":
                    continue
                full = os.path.join(root, name)
                with open(full, encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                for label, pattern in LEAK_PATTERNS:
                    m = pattern.search(content)
                    if m:
                        rel = os.path.relpath(full, REPO_ROOT)
                        findings.append(f"{rel}: {label} ({m.group(0)[:40]})")
        self.assertEqual(findings, [], "Potential leaks found:\n" + "\n".join(findings))


if __name__ == "__main__":
    unittest.main()
