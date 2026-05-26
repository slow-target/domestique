#!/usr/bin/env python3
"""Generate a CSV comparing RWGPS auto-cues and route sheet cues side by side.

Matched pairs (from overlay-cues.py matching logic) share a row.
Unmatched cues from either source get their own row with blanks.
All rows sorted by km.
"""
import importlib.util
import json
import csv
from pathlib import Path

RIDE_DIR = Path(__file__).parent.parent / 'rides' / 'vor200'

# Load overlay matching logic
overlay_spec = importlib.util.spec_from_file_location('overlay_cues', Path(__file__).parent / 'overlay-cues.py')
overlay = importlib.util.module_from_spec(overlay_spec)
overlay_spec.loader.exec_module(overlay)

# Load route sheet parser
spec = importlib.util.spec_from_file_location('import_route', Path(__file__).parent / 'import-route.py')
import_route = importlib.util.module_from_spec(spec)
spec.loader.exec_module(import_route)

# Parse both sources
cues = import_route.parse_routesheet((RIDE_DIR / 'routesheet.txt').read_text())
data = json.loads((RIDE_DIR / 'rwgps-route-54614936.json').read_text())
route = data.get('route', data)
auto_cps = route['course_points']

# Run the matching
matches, unmatched_parsed = overlay.match_cues_sequential(cues, auto_cps)

matched_auto = {ai: pi for pi, ai, gap in matches}
matched_parsed = {pi: ai for pi, ai, gap in matches}

# Build rows preserving source order via sequence numbers.
# Each row gets (auto_idx, parsed_idx) so we can sort by whichever is present,
# keeping the original ordering intact when distances tie.
rows = []  # (auto_idx, parsed_idx, rwgps_km, sheet_km, rwgps_type, sheet_type, sheet_cue, rwgps_cue)

# Matched pairs
for pi, ai, gap in matches:
    ac = auto_cps[ai]
    pc = cues[pi]
    rows.append((ai, pi, f"{ac['d']/1000:.2f}", f"{pc['distance_km']:.2f}",
                 ac['t'], pc['cue_type'], pc['instruction'], ac['n']))

# Unmatched auto-cues
for ai, ac in enumerate(auto_cps):
    if ai not in matched_auto:
        rows.append((ai, -1, f"{ac['d']/1000:.2f}", '', ac['t'], '', '', ac['n']))

# Unmatched parsed cues — place them relative to their neighbours using
# the auto_idx of the previous matched cue (so they sort into the right spot)
prev_auto_idx = -1
match_by_pi = {pi: ai for pi, ai, gap in matches}
for pi in range(len(cues)):
    if pi in match_by_pi:
        prev_auto_idx = match_by_pi[pi]
    elif pi in set(unmatched_parsed):
        pc = cues[pi]
        # Use prev_auto_idx + 0.5 so unmatched parsed cues sort just after
        # the last matched auto-cue that preceded them
        rows.append((prev_auto_idx + 0.5, pi, '', f"{pc['distance_km']:.2f}",
                     '', pc['cue_type'], pc['instruction'], ''))

# Sort by auto_idx (preserves route order), then by parsed_idx for ties
rows.sort(key=lambda r: (r[0], r[1]))

out = RIDE_DIR / 'cue-comparison.csv'
with open(out, 'w', newline='') as f:
    w = csv.writer(f)
    w.writerow(['rwgps_seq', 'sheet_seq', 'rwgps_km', 'sheet_km', 'rwgps_type', 'sheet_type', 'sheet_cue', 'rwgps_cue'])
    for auto_idx, parsed_idx, *cols in rows:
        rwgps_seq = int(auto_idx) + 1 if auto_idx >= 0 and auto_idx == int(auto_idx) else ''
        sheet_seq = parsed_idx + 1 if parsed_idx >= 0 else ''
        w.writerow([rwgps_seq, sheet_seq] + cols)

n_matched = len(matches)
n_auto_only = len(auto_cps) - len(matched_auto)
n_sheet_only = len(unmatched_parsed)
print(f'Written {out}')
print(f'{len(rows)} rows: {n_matched} matched, {n_auto_only} rwgps-only, {n_sheet_only} sheet-only')
