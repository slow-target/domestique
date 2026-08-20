#!/usr/bin/env python3
"""
Generate KML files for each OSM amenity type from extracted JSON data.
Creates Google Maps-compatible KML files with styling and opening hours.
"""

import json
import sys
from pathlib import Path
from typing import Any

# KML styling per amenity type
STYLES = {
    'food': {
        'color': 'FF00FF00',  # Green
        'icon': 'http://maps.google.com/mapfiles/kml/shapes/restaurants.png',
        'description': '🍽️ Food',
    },
    'bike_shops': {
        'color': 'FF0000FF',  # Red
        'icon': 'http://maps.google.com/mapfiles/kml/shapes/cycling.png',
        'description': '🚴 Bike Shops',
    },
    'stations': {
        'color': 'FFFF0000',  # Blue
        'icon': 'http://maps.google.com/mapfiles/kml/shapes/rail.png',
        'description': '🚂 Stations',
    },
    'water': {
        'color': 'FFFFFF00',  # Cyan
        'icon': 'http://maps.google.com/mapfiles/kml/shapes/water.png',
        'description': '💧 Water',
    },
    'toilets': {
        'color': 'FFFF00FF',  # Magenta
        'icon': 'http://maps.google.com/mapfiles/kml/shapes/restrooms.png',
        'description': '🚻 Toilets',
    },
}


def escape_xml(text: str) -> str:
    """Escape special XML characters."""
    if not text:
        return ''
    return (
        text.replace('&', '&amp;')
        .replace('<', '&lt;')
        .replace('>', '&gt;')
        .replace('"', '&quot;')
        .replace("'", '&apos;')
    )


def build_description(amenity: dict) -> str:
    """Build HTML description from amenity data."""
    tags = amenity.get('tags', {})
    name = tags.get('name', 'Unknown')
    phone = tags.get('phone', '')
    website = tags.get('website', '')
    opening_hours = tags.get('opening_hours', '')

    html = f'<![CDATA['
    html += f'<div style="font-family: Arial, sans-serif; font-size: 12px;">'
    html += f'<h3 style="margin: 0 0 8px 0;">{escape_xml(name)}</h3>'

    if opening_hours:
        html += f'<p style="margin: 4px 0;"><b>Hours:</b> {escape_xml(opening_hours)}</p>'

    if phone:
        html += f'<p style="margin: 4px 0;"><b>Phone:</b> <a href="tel:{escape_xml(phone)}">{escape_xml(phone)}</a></p>'

    if website:
        html += f'<p style="margin: 4px 0;"><b>Website:</b> <a href="{escape_xml(website)}" target="_blank">Visit</a></p>'

    html += f'</div>'
    html += f']]>'

    return html


def create_kml(amenities: list, style_info: dict, amenity_type: str) -> str:
    """Create KML document from amenity list."""

    kml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    kml += '<kml xmlns="http://www.opengis.net/kml/2.2">\n'
    kml += '  <Document>\n'
    kml += f'    <name>{escape_xml(style_info["description"])} - UK OSM Data</name>\n'
    kml += f'    <description>OpenStreetMap {amenity_type} data ({len(amenities)} locations)</description>\n'

    # Add style
    kml += '    <Style id="amenity-style">\n'
    kml += '      <IconStyle>\n'
    kml += f'        <Icon>\n'
    kml += f'          <href>{style_info["icon"]}</href>\n'
    kml += f'        </Icon>\n'
    kml += f'        <scale>1.0</scale>\n'
    kml += '      </IconStyle>\n'
    kml += '      <LabelStyle>\n'
    kml += '        <scale>0.8</scale>\n'
    kml += '      </LabelStyle>\n'
    kml += '    </Style>\n'

    # Add placemarks
    for amenity in amenities:
        lat = amenity.get('lat')
        lon = amenity.get('lon')
        tags = amenity.get('tags', {})
        name = tags.get('name', f'Unnamed {amenity_type}')

        if lat is None or lon is None:
            continue

        kml += '    <Placemark>\n'
        kml += f'      <name>{escape_xml(name)}</name>\n'
        kml += f'      <description>{build_description(amenity)}</description>\n'
        kml += '      <styleUrl>#amenity-style</styleUrl>\n'
        kml += '      <Point>\n'
        kml += f'        <coordinates>{lon},{lat},0</coordinates>\n'
        kml += '      </Point>\n'
        kml += '    </Placemark>\n'

    kml += '  </Document>\n'
    kml += '</kml>\n'

    return kml


def main():
    input_dir = Path('data/osm-amenities')
    output_dir = Path('data/kml')

    if not input_dir.exists():
        print(f'❌ Error: {input_dir} not found')
        print()
        print('Run extraction first:')
        print('   python3 scripts/extract-osm-amenities.py')
        print()
        sys.exit(1)

    output_dir.mkdir(parents=True, exist_ok=True)

    print(f'🗺️  Generating KML files from {input_dir}...')
    print(f'   Output: {output_dir}/')
    print()

    total_amenities = 0

    for amenity_type in sorted(STYLES.keys()):
        input_file = input_dir / f'{amenity_type}.json'

        if not input_file.exists():
            print(f'  ⊘ {amenity_type}: file not found')
            continue

        try:
            with open(input_file, 'r') as f:
                amenities = json.load(f)
        except json.JSONDecodeError:
            print(f'  ❌ {amenity_type}: invalid JSON')
            continue

        if not amenities:
            print(f'  ⊘ {amenity_type}: no data')
            continue

        kml_content = create_kml(amenities, STYLES[amenity_type], amenity_type)
        output_file = output_dir / f'{amenity_type}.kml'

        with open(output_file, 'w') as f:
            f.write(kml_content)

        file_size_kb = output_file.stat().st_size / 1024
        total_amenities += len(amenities)

        print(f'  ✅ {amenity_type}: {len(amenities):,} locations ({file_size_kb:.1f} KB)')

    print()
    print(f'✅ Generated {total_amenities:,} placemarks across {len(STYLES)} KML files!')
    print()
    print('📍 Load in Google My Maps:')
    print(f'   1. Go to https://mymaps.google.com/')
    print(f'   2. Create a new map')
    print(f'   3. Import layers > Select files from:')
    for amenity_type in sorted(STYLES.keys()):
        output_file = output_dir / f'{amenity_type}.kml'
        if output_file.exists():
            print(f'      {output_file}')


if __name__ == '__main__':
    main()
