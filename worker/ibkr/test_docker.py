import ast
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def copied_files() -> set[str]:
    """Files the Dockerfile copies into the image (COPY lines other than requirements.txt)."""
    out: set[str] = set()
    for line in open(os.path.join(HERE, "Dockerfile")):
        parts = line.split()
        if parts[:1] == ["COPY"]:
            out.update(p for p in parts[1:-1] if p.endswith(".py"))
    return out


def local_imports(path: str) -> set[str]:
    """The worker's own modules a file imports (a module counts when <name>.py sits next to it)."""
    tree = ast.parse(open(path).read())
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(a.name.split(".")[0] for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.add(node.module.split(".")[0])
    return {f"{n}.py" for n in names if os.path.exists(os.path.join(HERE, f"{n}.py"))}


def needed(start: str = "worker.py") -> set[str]:
    seen, todo = set(), [start]
    while todo:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        todo.extend(local_imports(os.path.join(HERE, f)) - seen)
    return seen


class DockerfileTests(unittest.TestCase):
    def test_the_image_has_every_module_the_worker_imports(self):
        missing = needed() - copied_files()
        self.assertEqual(missing, set(), f"add to the Dockerfile COPY line: {sorted(missing)}")

    def test_the_ib_gateway_image_is_pinned_to_a_digest(self):
        text = open(os.path.join(HERE, "docker-compose.yml")).read()
        image = re.search(r"image:\s*(\S*ib-gateway\S*)", text).group(1)
        self.assertRegex(image, r"@sha256:[0-9a-f]{64}$", "pin ib-gateway to a verified digest (README: updating it)")


if __name__ == "__main__":
    unittest.main()
