#!/usr/bin/env python3
import gzip
import json
import math
import copy
import sys
import tempfile
from pathlib import Path

from lottie.importers.svg import import_svg


def gzip_size(payload):
    return len(gzip.compress(json.dumps(payload, separators=(",", ":")).encode("utf-8"), compresslevel=9))


def walk(value):
    if isinstance(value, dict):
        yield value
        for nested in value.values():
            yield from walk(nested)
    elif isinstance(value, list):
        for nested in value:
            yield from walk(nested)


def set_duration(payload, duration):
    payload["tgs"] = 1
    payload["fr"] = 60
    payload["ip"] = 0
    payload["op"] = duration
    payload["w"] = 512
    payload["h"] = 512
    payload["ddd"] = 0

    for node in walk(payload):
        if "ty" in node and ("ip" in node or "op" in node or "st" in node):
            node["ip"] = 0
            node["op"] = duration
            node["st"] = 0
            node["ddd"] = 0


def shape_bbox(value):
    min_x = math.inf
    min_y = math.inf
    max_x = -math.inf
    max_y = -math.inf

    def add_point(point):
        nonlocal min_x, min_y, max_x, max_y
        if not isinstance(point, list) or len(point) < 2:
            return
        x = point[0]
        y = point[1]
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            return
        min_x = min(min_x, float(x))
        min_y = min(min_y, float(y))
        max_x = max(max_x, float(x))
        max_y = max(max_y, float(y))

    for node in walk(value):
        if not isinstance(node, dict) or node.get("ty") != "sh":
            continue
        key_data = node.get("ks", {}).get("k")
        if isinstance(key_data, dict):
            for point in key_data.get("v", []):
                add_point(point)
        elif isinstance(key_data, list):
            for frame in key_data:
                for frame_value in (frame.get("s"), frame.get("e")):
                    if isinstance(frame_value, list) and frame_value and isinstance(frame_value[0], dict):
                        for point in frame_value[0].get("v", []):
                            add_point(point)

    if min_x is math.inf:
        return None
    return (min_x, min_y, max_x, max_y)


def bbox_area(bbox):
    if not bbox:
        return 0.0
    return max(0.0, bbox[2] - bbox[0]) * max(0.0, bbox[3] - bbox[1])


def fill_alpha(group):
    alpha = 1.0
    for node in walk(group):
        if isinstance(node, dict) and node.get("ty") in {"fl", "gf"}:
            opacity = node.get("o", {}).get("k")
            if isinstance(opacity, (int, float)):
                alpha = max(alpha, float(opacity) / 100.0)
    return alpha


def find_shape_lists(payload):
    lists = []
    for node in walk(payload):
        shapes = node.get("shapes") if isinstance(node, dict) else None
        if isinstance(shapes, list):
            lists.append(shapes)
    return lists


def prune_to_budget(payload, max_bytes):
    shape_lists = find_shape_lists(payload)
    groups = []

    for shape_list in shape_lists:
        for index, group in enumerate(shape_list):
            if not isinstance(group, dict) or group.get("ty") != "gr":
                continue
            bbox = shape_bbox(group)
            area = bbox_area(bbox)
            if area <= 0:
                continue
            alpha = fill_alpha(group)
            groups.append({
                "id": id(group),
                "group": group,
                "area": area,
                "alpha": alpha,
                "importance": area * (0.65 + 0.35 * min(1.0, max(0.05, alpha))),
            })

    source_count = len(groups)
    if source_count == 0:
        return {
            "sourceShapeGroups": 0,
            "retainedShapeGroups": 0,
            "pruned": False,
            "staticSizeBytes": gzip_size(payload),
        }

    initial_size = gzip_size(payload)
    if initial_size <= max_bytes:
        return {
            "sourceShapeGroups": source_count,
            "retainedShapeGroups": source_count,
            "pruned": False,
            "staticSizeBytes": initial_size,
        }

    ordered = sorted(groups, key=lambda item: item["importance"], reverse=True)
    best_payload = None
    best_size = None
    best_keep = 0
    min_keep = max(18, min(60, math.floor(source_count * 0.035)))

    # Try generous budgets first so we only simplify as much as needed.
    keep_counts = []
    for ratio in [0.9, 0.8, 0.7, 0.62, 0.55, 0.48, 0.42, 0.36, 0.31, 0.26, 0.22, 0.18, 0.14]:
        keep_counts.append(max(min_keep, min(source_count, math.floor(source_count * ratio))))
    keep_counts.extend([140, 120, 100, 90, 80, 70, 60, 50, 42, 35, 28, min_keep])
    keep_counts = sorted(set([count for count in keep_counts if min_keep <= count <= source_count]), reverse=True)

    for keep_count in keep_counts:
        candidate = copy.deepcopy(payload)
        ranked = []
        for shape_list in find_shape_lists(candidate):
            for group in shape_list:
                if not isinstance(group, dict) or group.get("ty") != "gr":
                    continue
                area = bbox_area(shape_bbox(group))
                alpha = fill_alpha(group)
                ranked.append((area * (0.65 + 0.35 * min(1.0, max(0.05, alpha))), group))

        keep_ids = {id(group) for _, group in sorted(ranked, key=lambda item: item[0], reverse=True)[:keep_count]}
        for shape_list in find_shape_lists(candidate):
            shape_list[:] = [
                group for group in shape_list
                if not (isinstance(group, dict) and group.get("ty") == "gr")
                or id(group) in keep_ids
            ]

        size = gzip_size(candidate)
        if best_payload is None or size < best_size:
            best_payload = candidate
            best_size = size
            best_keep = keep_count
        if size <= max_bytes:
            return {
                "payload": candidate,
                "sourceShapeGroups": source_count,
                "retainedShapeGroups": keep_count,
                "pruned": True,
                "staticSizeBytes": size,
            }

    return {
        "payload": best_payload or payload,
        "sourceShapeGroups": source_count,
        "retainedShapeGroups": best_keep or source_count,
        "pruned": True,
        "staticSizeBytes": best_size or initial_size,
    }


def main():
    request = json.load(sys.stdin)
    svg = str(request.get("svg") or "")
    duration = int(request.get("durationFrames") or 120)
    duration = max(60, min(180, duration))
    max_bytes = int(request.get("staticBudgetBytes") or 61000)
    max_bytes = max(24000, min(65536, max_bytes))

    if not svg.lstrip().startswith("<svg"):
        raise ValueError("Input is not SVG")

    with tempfile.TemporaryDirectory() as tmpdir:
        svg_path = Path(tmpdir) / "source.svg"
        svg_path.write_text(svg, encoding="utf-8")
        animation = import_svg(str(svg_path))

    animation.scale(512, 512, force=True)
    animation.frame_rate = 60
    animation.in_point = 0
    animation.out_point = duration

    payload = animation.to_dict()
    set_duration(payload, duration)

    prune_meta = prune_to_budget(payload, max_bytes)
    if isinstance(prune_meta.get("payload"), dict):
        payload = prune_meta.pop("payload")
        set_duration(payload, duration)

    result = {
        "lottie": payload,
        "metadata": {
            **prune_meta,
            "converter": "python-lottie",
            "durationFrames": duration,
            "staticBudgetBytes": max_bytes,
        },
    }
    json.dump(result, sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        sys.exit(1)
