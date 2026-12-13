"""逐字段核对模拟器时刻表和本地 .pyetgr，并检查模拟车底接续。"""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT.parent / "市域机场线运行图" / "市域机场线_现状运行图.pyetgr"
EXPORT_SERVICES = """
const fs = require("node:fs");
const source = fs.readFileSync(process.argv[1], "utf8");
const data = new Function(source + ";return {list: buildServices().list, STATIONS, CFG};")();
console.log(JSON.stringify(data));
"""


def seconds(value):
    hour, minute, second = map(int, value.split(":"))
    return hour * 3600 + minute * 60 + second


def verify(reference, model):
    stations, config = model["STATIONS"], model["CFG"]
    trains = reference["trains"]
    reference_by_id = {train["checi"][0]: train["timetable"] for train in trains}
    services = model["list"]
    model_ids = {svc["id"] for svc in services}
    errors = []
    if len(reference_by_id) != len(trains) or len(model_ids) != len(services):
        errors.append("运行图或模拟时刻表含重复车次")
    if len(services) != config["N_EACH"] * 2:
        errors.append("模拟时刻表车次数与配置不一致")
    for train_id in sorted(model_ids.symmetric_difference(reference_by_id)):
        side = "运行图" if train_id in reference_by_id else "模拟时刻表"
        errors.append(f"{train_id} 仅出现在{side}")

    families = defaultdict(list)
    for svc in services:
        train_id = svc["id"]
        families[svc["set"]].append(svc)
        if train_id not in reference_by_id:
            continue
        expected = [(row["zhanming"], seconds(row["ddsj"]), seconds(row["cfsj"]))
                    for row in reference_by_id[train_id]]
        actual = [(stations[row["si"]]["name"], row["arr"] % 86400, row["dep"] % 86400)
                  for row in svc["ev"]]
        if len(actual) != len(expected):
            errors.append(f"{train_id} 停站数 模拟 {len(actual)} / 运行图 {len(expected)}")
        for position, (got, want) in enumerate(zip(actual, expected), 1):
            if got != want:
                errors.append(f"{train_id} 第 {position} 站 模拟 {got} / 运行图 {want}")

    gaps = defaultdict(set)
    if set(families) != set(range(1, config["N_SETS"] + 1)):
        errors.append("模拟车底编号与配置不一致")
    for family in families.values():
        family.sort(key=lambda svc: svc["depAbs"])
        for sequence, svc in enumerate(family):
            if svc["setSeq"] != sequence:
                errors.append(f"{svc['id']} 车底趟序应为 {sequence + 1}")
        for earlier, later in zip(family, family[1:]):
            origin = later["ev"][0]["si"]
            gap = later["depAbs"] - earlier["endAbs"]
            if earlier["ev"][-1]["si"] != origin or origin not in (0, len(stations) - 1):
                errors.append(f"{earlier['id']} → {later['id']} 折返站不一致")
                continue
            minimum = config["TURN_HQ"] if origin == 0 else config["TURN_PV"]
            if gap < minimum:
                errors.append(f"{earlier['id']} → {later['id']} 折返 {gap} 秒，要求至少 {minimum} 秒")
            gaps[origin].add(gap)
    print(f"时刻表逐站核对　模拟 {len(services)} 趟 · 运行图 {len(trains)} 趟")
    print(f"交路　模拟 {len(families)} 组 · 运行图文件 {len(reference.get('circuits', []))} 组")
    for origin in sorted(gaps):
        values = "、".join(str(gap) for gap in sorted(gaps[origin]))
        print(f"{stations[origin]['name']}图定折返　{values} 秒")
    for error in errors:
        print(f"[不符] {error}", file=sys.stderr)
    return not errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", nargs="?", type=Path, default=REFERENCE)
    args = parser.parse_args()
    try:
        result = subprocess.run(
            ["node", "-e", EXPORT_SERVICES, str(ROOT / "src" / "data.js")],
            check=True, capture_output=True, encoding="utf-8",
        )
        model = json.loads(result.stdout)
        reference = json.loads(args.reference.read_text(encoding="utf-8-sig"))
        return 0 if verify(reference, model) else 1
    except subprocess.CalledProcessError as exc:
        print(f"读取模拟时刻表失败\n{exc.stderr.strip()}", file=sys.stderr)
    except (OSError, ValueError, KeyError, TypeError, IndexError) as exc:
        print(f"校验失败　{exc}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
