#!/usr/bin/env python3
"""
Generate KML files for services in a ride's corridor.
Reads context.json and creates separate KML per service type.
"""

import json
import sys
from pathlib import Path
from typing import Optional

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


def build_description(service: dict) -> str:
    """Build HTML description from service data."""
    name = service.get('name', 'Unknown')
    service_type = service.get('type', '')
    phone = service.get('phone', '')
    website = service.get('website', '')
    opening_hours = service.get('opening_hours', '')
    distance_m = service.get('distance_from_route_m', 0)
    km = service.get('km', 0)

    html = f'<![CDATA['
    html += f'<div style="font-family: Arial, sans-serif; font-size: 12px;">'
    html += f'<h3 style="margin: 0 0 8px 0;">{escape_xml(name)}</h3>'

    if km:
        html += f'<p style="margin: 4px 0; color: #666;"><b>🛣️ at {km:.1f} km</b></p>'

    if distance_m:
        html += f'<p style="margin: 4px 0; color: #666;"><b>📍 {distance_m:.0f}m from route</b></p>'

    if opening_hours:
        html += f'<p style="margin: 4px 0;"><b>🕐 Hours:</b> {escape_xml(opening_hours)}</p>'

    if phone:
        html += f'<p style="margin: 4px 0;"><b>📞 Phone:</b> <a href="tel:{escape_xml(phone)}">{escape_xml(phone)}</a></p>'

    if website:
        html += f'<p style="margin: 4px 0;"><b>🌐 Website:</b> <a href="{escape_xml(website)}" target="_blank">Visit</a></p>'

    html += f'</div>'
    html += f']]>'

    return html


def create_kml(services: list, style_info: dict, amenity_type: str, ride_name: str) -> str:
    """Create KML document from service list."""

    kml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    kml += '<kml xmlns="http://www.opengis.net/kml/2.2">\n'
    kml += '  <Document>\n'
    kml += f'    <name>{escape_xml(style_info["description"])} - {escape_xml(ride_name)}</name>\n'
    kml += f'    <description>Services in corridor for {escape_xml(ride_name)} ({len(services)} locations)</description>\n'

    # Add style
    kml += '    <Style id="service-style">\n'
    kml += '      <IconStyle>\n'
    kml += f'        <Icon>\n'
    kml += f'          <href>{style_info["icon"]}</href>\n'
    kml += f'        </Icon>\n'
    kml += f'        <scale>1.2</scale>\n'
    kml += '      </IconStyle>\n'
    kml += '      <LabelStyle>\n'
    kml += '        <scale>0.9</scale>\n'
    kml += '      </LabelStyle>\n'
    kml += '    </Style>\n'

    # Add placemarks
    for service in services:
        lat = service.get('lat')
        lon = service.get('lon')
        name = service.get('name', f'Unnamed {amenity_type}')

        if lat is None or lon is None:
            continue

        kml += '    <Placemark>\n'
        kml += f'      <name>{escape_xml(name)}</name>\n'
        kml += f'      <description>{build_description(service)}</description>\n'
        kml += '      <styleUrl>#service-style</styleUrl>\n'
        kml += '      <Point>\n'
        kml += f'        <coordinates>{lon},{lat},0</coordinates>\n'
        kml += '      </Point>\n'
        kml += '    </Placemark>\n'

    kml += '  </Document>\n'
    kml += '</kml>\n'

    return kml


def main():
    if len(sys.argv) < 2:
        print('Usage: python3 generate-ride-kml.py <ride_name>')
        print()
        print('Example:')
        print('  python3 scripts/generate-ride-kml.py borders-and-flatlands')
        print()
        sys.exit(1)

    ride_name = sys.argv[1]
    context_file = Path('rides') / ride_name / 'context.json'
    output_dir = Path('rides') / ride_name / 'kml'

    if not context_file.exists():
        print(f'❌ Error: {context_file} not found')
        print()
        print('Make sure you have prepared the ride:')
        print(f'  npm run prepare:ride -- --gpx <route.gpx> --name {ride_name}')
        print()
        sys.exit(1)

    try:
        with open(context_file, 'r') as f:
            context = json.load(f)
    except json.JSONDecodeError:
        print(f'❌ Error: Invalid JSON in {context_file}')
        sys.exit(1)

    services = context.get('services', {})
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f'🗺️  Generating KML files for ride: {ride_name}')
    print(f'   Output: {output_dir}/')
    print()

    total_services = 0

    for amenity_type in sorted(STYLES.keys()):
        amenity_services = services.get(amenity_type, [])

        if not amenity_services:
            print(f'  ⊘ {amenity_type}: no services in corridor')
            continue

        kml_content = create_kml(amenity_services, STYLES[amenity_type], amenity_type, ride_name)
        output_file = output_dir / f'{amenity_type}.kml'

        with open(output_file, 'w') as f:
            f.write(kml_content)

        file_size_kb = output_file.stat().st_size / 1024
        total_services += len(amenity_services)

        print(f'  ✅ {amenity_type}: {len(amenity_services):,} services ({file_size_kb:.1f} KB)')

    print()
    print(f'✅ Generated {total_services:,} placemarks across {len([s for s in STYLES.keys() if services.get(s)])} KML files!')
    print()
    print('📍 Load in Google My Maps:')
    print(f'   1. Go to https://mymaps.google.com/')
    print(f'   2. Create a new map')
    print(f'   3. Import layers > Select files from:')
    for amenity_type in sorted(STYLES.keys()):
        if services.get(amenity_type):
            output_file = output_dir / f'{amenity_type}.kml'
            print(f'      {output_file}')


if __name__ == '__main__':
    main()
