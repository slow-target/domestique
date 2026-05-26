#!/usr/bin/env python3
"""Quick check: does the source GPX have elevation data?"""
import xml.etree.ElementTree as ET
from pathlib import Path

ns = {'gpx': 'http://www.topografix.com/GPX/1/1'}
tree = ET.parse(Path(__file__).parent.parent / 'rides/vor200/vor200.gpx')
root = tree.getroot()

count = 0
has_ele = 0
for trkpt in root.findall('.//gpx:trkpt', ns):
    ele = trkpt.find('gpx:ele', ns)
    count += 1
    if ele is not None:
        has_ele += 1
        if count <= 3:
            print(f'  trkpt {count}: ele={ele.text}')

print(f'Total: {count} trkpts, {has_ele} with elevation')
