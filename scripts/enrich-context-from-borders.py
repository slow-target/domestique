#!/usr/bin/env python3
"""Enrich a Domestique context.json with controls and resources.

Data sources:
- RWGPS route JSON (points_of_interest) for controls
- Optional route-resources JSON for services (from borders-and-flatlands generator)
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Dict, Iterable, List, Tuple


def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_m = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return earth_radius_m * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def nearest_route_km(route_points: List[Dict], lat: float, lon: float) -> Tuple[float, float]:
    best_distance = float("inf")
    best_km = 0.0

    step = max(1, len(route_points) // 1000)
    for idx in range(0, len(route_points), step):
        rp = route_points[idx]
        d = haversine(rp["lat"], rp["lon"], lat, lon)
        if d < best_distance:
            best_distance = d
            best_km = float(rp["km"])

    for rp in route_points:
        d = haversine(rp["lat"], rp["lon"], lat, lon)
        if d < best_distance:
            best_distance = d
            best_km = float(rp["km"])

    return round(best_km, 1), round(best_distance)


def normalize_control_type(poi_type_name: str, name: str) -> str:
    poi_type = (poi_type_name or "").strip().lower()
    lower_name = (name or "").strip().lower()

    if poi_type in {"finish", "start"}:
        return poi_type
    if "finish" in lower_name:
        return "finish"
    if "start" in lower_name:
        return "start"
    if lower_name.startswith("info"):
        return "short"
    return "control"


def build_controls(route_points: List[Dict], rwgps_route: Dict) -> List[Dict]:
    controls: List[Dict] = []
    for poi in rwgps_route.get("points_of_interest", []):
        lat = poi.get("lat")
        lon = poi.get("lng")
        if lat is None or lon is None:
            continue
        name = str(poi.get("name", "Unnamed"))
        control_type = normalize_control_type(str(poi.get("poi_type_name", "")), name)
        km, _ = nearest_route_km(route_points, float(lat), float(lon))
        controls.append(
            {
                "name": name,
                "km": km,
                "type": control_type,
            }
        )

    # Ensure a start control exists at km 0.
    has_start = any(c["type"] == "start" for c in controls)
    if not has_start:
        controls.append({"name": "Start", "km": 0.0, "type": "start"})

    # Deduplicate by type/name/km bucket.
    deduped: List[Dict] = []
    seen = set()
    for c in sorted(controls, key=lambda x: x["km"]):
        key = (c["type"], c["name"].strip().lower(), round(float(c["km"]), 1))
        if key in seen:
            continue
        seen.add(key)
        deduped.append(c)
    return deduped


def to_service_point(item: Dict) -> Dict:
    return {
        "name": item.get("name", "Unnamed"),
        "type": item.get("type", "unknown"),
        "lat": float(item["lat"]),
        "lon": float(item["lon"]),
        "km": float(item.get("cumulative_km", 0.0)),
        "distance_from_route_m": float(item.get("distance_from_route_m", 0.0)),
        "opening_hours": item.get("opening_hours", ""),
        "phone": item.get("phone", ""),
        "website": item.get("website", ""),
        "notes": item.get("group", ""),
    }


def split_services(resources: Iterable[Dict]) -> Dict[str, List[Dict]]:
    buckets = {
        "food": [],
        "bike_shops": [],
        "stations": [],
        "water": [],
        "toilets": [],
    }

    bike_types = {"bicycle", "bicycle_repair_station"}
    station_types = {"station", "train_station", "railway_station"}

    for item in resources:
        rtype = str(item.get("type", "")).strip().lower()
        group = str(item.get("group", "")).strip().lower()
        mapped = to_service_point(item)

        if rtype in {"drinking_water"}:
            buckets["water"].append(mapped)
            continue
        if rtype in {"toilets"}:
            buckets["toilets"].append(mapped)
            continue
        if rtype in bike_types:
            buckets["bike_shops"].append(mapped)
            continue
        if rtype in station_types:
            buckets["stations"].append(mapped)
            continue
        if group == "food-drink" or rtype in {"cafe", "restaurant", "fast_food", "pub", "bakery"}:
            buckets["food"].append(mapped)

    for key in buckets:
        buckets[key] = sorted(buckets[key], key=lambda x: x["km"])

    return buckets


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Enrich a Domestique context with controls and services.")
    parser.add_argument("--context", required=True, help="Path to rides/<ride>/context.json")
    parser.add_argument("--route-json", required=True, help="Path to RWGPS route JSON with points_of_interest")
    parser.add_argument(
        "--resources-json",
        default="",
        help="Optional route resources JSON generated by borders-and-flatlands/scripts/build-resource-kmls.py",
    )
    parser.add_argument("--write", action="store_true", help="Write changes back to the context file")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    context_path = Path(args.context)
    route_json_path = Path(args.route_json)

    context = json.loads(context_path.read_text())
    rwgps_route = json.loads(route_json_path.read_text())

    route_points = context.get("route", {}).get("points", [])
    if not route_points:
        raise ValueError("Context has no route points")

    controls = build_controls(route_points, rwgps_route)
    context["controls"] = controls

    services = {
        "food": [],
        "bike_shops": [],
        "stations": [],
        "water": [],
        "toilets": [],
    }

    if args.resources_json:
        resources_path = Path(args.resources_json)
        if resources_path.exists():
            payload = json.loads(resources_path.read_text())
            resources = payload.get("resources", payload if isinstance(payload, list) else [])
            if isinstance(resources, list):
                services = split_services(resources)

    context["services"] = services

    print(f"Controls: {len(context['controls'])}")
    print(
        "Services: "
        f"food={len(services['food'])}, "
        f"bike_shops={len(services['bike_shops'])}, "
        f"stations={len(services['stations'])}, "
        f"water={len(services['water'])}, "
        f"toilets={len(services['toilets'])}"
    )

    if args.write:
        context_path.write_text(json.dumps(context, indent=2) + "\n")
        print(f"Wrote: {context_path}")
    else:
        print("Dry run only. Use --write to persist changes.")


if __name__ == "__main__":
    main()
