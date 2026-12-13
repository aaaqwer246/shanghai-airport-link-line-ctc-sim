"""把 src 下的模板、样式与脚本打包为可离线打开的 index.html。"""
import argparse
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
OUT = ROOT / "index.html"


def read(name):
    return (SRC / name).read_text(encoding="utf-8")


def render():
    template = read("index.template.html")
    parts = {
        "__CSS__": read("app.css"),
        "__DATA__": read("data.js"),
        "__ENGINE__": read("engine.js"),
        "__RENDER__": read("render.js"),
        "__YARD__": read("yard.js") + "\n" + read("yard_hmi.js"),
        "__APP__": read("app.js"),
    }
    placeholders = re.compile(r"__[A-Z]+__")
    tokens = placeholders.findall(template)
    if sorted(tokens) != sorted(parts):
        raise ValueError("模板占位符须与源码清单一一对应")
    return placeholders.sub(lambda match: parts[match.group()], template)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="检查正式页面是否与源码一致")
    args = parser.parse_args()
    try:
        page = render()
        if args.check:
            if not OUT.is_file() or OUT.read_text(encoding="utf-8") != page:
                print("index.html 与源码不同步，请运行 python _tools/build.py", file=sys.stderr)
                return 1
            print("index.html 与源码一致")
        else:
            OUT.write_text(page, encoding="utf-8", newline="\r\n")
            print(f"已生成 {OUT} ({OUT.stat().st_size} bytes)")
    except (OSError, ValueError) as exc:
        print(f"构建失败　{exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
