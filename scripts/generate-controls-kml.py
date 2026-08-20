#!/usr/bin/env python3
"""Generate KML for route controls with closing times from RWGPS and Excel data."""

import json
import sys
import os
from pathlib import Path
from datetime import datetime, timedelta
import openpyxl

# Define styling for different control types
STYLES = {
    "start": {
        "icon": "http://maps.google.com/mapfiles/kml/paddle/grn-circle.png",
        "color": "ff00ff00",  # Green
        "name": "Start/Finish"
    },
    "short": {
        "icon": "http://maps.google.com/mapfiles/kml/paddle/ylw-circle.png",
        "color": "ff00ffff",  # Yellow
        "name": "Short Control"
    },
    "medium": {
        "icon": "http://maps.google.com/mapfiles/kml/paddle/blu-circle.png",
        "color": "ffff0000",  # Blue
        "name": "Medium Control"
    },
    "long": {
        "icon": "http://maps.google.com/mapfiles/kml/paddle/red-circle.png",
        "color": "ff0000ff",  # Red
        "name": "Long Control"
    },
    "finish": {
        "icon": "http://maps.google.com/mapfiles/kml/paddle/grn-square.png",
        "color": "ff00ff00",  # Green square
        "name": "Finish"
    },
}


def escape_xml(text):
    """Escape XML special characters."""
    if not text:
        return ""
    return (str(text)
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace('"', "&quot;")
            .replace("'", "&apos;"))


def fuzzy_match_control(rwgps_name, excel_names):
    """Find best matching Excel control name for RWGPS name."""
    if rwgps_name in excel_names:
        return rwgps_name
    
    # Normalize names for matching (lowercase, remove punctuation)
    def normalize(name):
        return name.lower().replace(",", "").replace("/", " ").replace("-", " ").strip()
    
    normalized_rwgps = normalize(rwgps_name)
    normalized_excel = {normalize(n): n for n in excel_names}
    
    # Check for exact normalized match
    if normalized_rwgps in normalized_excel:
        return normalized_excel[normalized_rwgps]
    
    # Check for partial matches (split by spaces and check overlap)
    rwgps_words = set(normalized_rwgps.split())
    best_match = None
    best_score = 0
    
    for excel_name in excel_names:
        excel_words = set(normalize(excel_name).split())
        overlap = len(rwgps_words & excel_words)
        if overlap > best_score:
            best_score = overlap
            best_match = excel_name
    
    return best_match if best_score > 0 else None


def get_closing_times_from_excel(xlsx_path):
    """Extract closing times from Excel file."""
    controls_times = {}
    
    try:
        wb = openpyxl.load_workbook(xlsx_path)
        ws = wb.active
        
        # Get all rows with data
        for row in ws.iter_rows(min_row=2, values_only=False):
            control_name_cell = row[1]  # Column B
            control_type_cell = row[2]  # Column C
            cum_km_cell = row[5]  # Column F
            closes_cell = row[7]  # Column H
            
            if control_name_cell and control_name_cell.value:
                control_name = str(control_name_cell.value).strip()
                control_type = str(control_type_cell.value) if control_type_cell.value else "medium"
                cum_km = cum_km_cell.value
                
                # Get the formula or calculated value
                closes_value = closes_cell.value
                
                # Store basic info for matching
                controls_times[control_name] = {
                    "type": control_type,
                    "cum_km": cum_km,
                    "closes_formula": closes_value
                }
    except Exception as e:
        print(f"Warning: Could not read Excel file: {e}", file=sys.stderr)
    
    return controls_times


def build_description(control_name, cum_km, control_info=None, poi_type="control"):
    """Build HTML description for a control."""
    html = f'<div style="font-family: Arial, sans-serif; font-size: 12px;">'
    html += f'<h3 style="margin: 0 0 8px 0;">{escape_xml(control_name)}</h3>'
    
    # Distance info
    if cum_km and cum_km > 0:
        html += f'<p style="margin: 4px 0; color: #666;"><b>📍 {cum_km:.1f} km</b></p>'
    
    # Closing time info
    if control_info and "closes_formula" in control_info:
        closes = control_info["closes_formula"]
        if closes:
            # Try to format as time
            try:
                if isinstance(closes, (int, float)):
                    # Excel time format: fraction of a day
                    total_seconds = int(closes * 86400)
                    hours = total_seconds // 3600
                    minutes = (total_seconds % 3600) // 60
                    closes_time = f"{hours:02d}:{minutes:02d}"
                    html += f'<p style="margin: 4px 0;"><b>🕐 Closes: {closes_time}</b></p>'
            except:
                pass
    
    # Type info
    html += f'<p style="margin: 4px 0; color: #999; font-size: 11px;">{poi_type.title()}</p>'
    
    html += '</div>'
    return html


def create_kml(controls, style_info, ride_name):
    """Create KML document with controls."""
    kml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    kml += '<kml xmlns="http://www.opengis.net/kml/2.2">\n'
    kml += '  <Document>\n'
    kml += f'    <name>{escape_xml(ride_name)} - Controls</name>\n'
    kml += '    <description>Route controls with closing times and cumulative distance labels</description>\n'
    
    # Add styles with label styles for distance display
    for control_type, style in style_info.items():
        kml += f'''    <Style id="control-style-{control_type}">
      <IconStyle>
        <scale>1.2</scale>
        <Icon>
          <href>{style["icon"]}</href>
        </Icon>
      </IconStyle>
      <LabelStyle>
        <color>{style["color"]}</color>
        <scale>1.1</scale>
      </LabelStyle>
      <BalloonStyle>
        <text>$[description]</text>
      </BalloonStyle>
    </Style>
'''
    
    # Add placemarks with km in the name for map display
    for control in controls:
        style_type = control.get("style_type", "medium")
        name = control.get("name", "Unknown")
        cum_km = control.get("cum_km", 0)
        
        # Create name with km value for map display
        if cum_km and cum_km > 0:
            map_label = f"{int(cum_km)}km"
        else:
            map_label = name.split()[0] if name else "C"
        
        description = escape_xml(control.get("description", ""))
        
        kml += f'''    <Placemark>
      <name>{map_label}</name>
      <description><![CDATA[{control.get("description", "")}]]></description>
      <styleUrl>#control-style-{style_type}</styleUrl>
      <Point>
        <coordinates>{control["lng"]},{control["lat"]},0</coordinates>
      </Point>
    </Placemark>
'''
    
    kml += '  </Document>\n'
    kml += '</kml>\n'
    return kml


def generate_controls_kml(ride_name, rwgps_path=None, xlsx_path=None):
    """Generate controls KML for a ride."""
    # Default paths
    if not rwgps_path:
        rwgps_path = Path(f"../borders-and-flatlands/resources/rwgps-route-49634295.json")
    if not xlsx_path:
        xlsx_path = Path(f"../borders-and-flatlands/resources/Borders and Flatlands Controls.xlsx")
    
    # Read RWGPS data
    try:
        with open(rwgps_path, 'r') as f:
            rwgps_data = json.load(f)
    except FileNotFoundError:
        print(f"❌ RWGPS file not found: {rwgps_path}", file=sys.stderr)
        sys.exit(1)
    except json.JSONDecodeError as e:
        print(f"❌ Invalid JSON in RWGPS file: {e}", file=sys.stderr)
        sys.exit(1)
    
    # Get controls from POIs
    controls_gps = {}
    for poi in rwgps_data.get("points_of_interest", []):
        if poi.get("poi_type_name") in ["control", "start", "finish"]:
            name = poi.get("name", "").strip()
            controls_gps[name] = {
                "lat": poi.get("lat"),
                "lng": poi.get("lng"),
                "poi_type_name": poi.get("poi_type_name", "control")
            }
    
    # Get closing times from Excel
    controls_times = get_closing_times_from_excel(xlsx_path)
    excel_names = list(controls_times.keys())
    
    # Merge data
    controls = []
    for name, gps_data in sorted(controls_gps.items()):
        # Try to find matching Excel control for metadata
        matched_excel_name = fuzzy_match_control(name, excel_names)
        time_info = controls_times.get(matched_excel_name, {}) if matched_excel_name else {}
        control_type = time_info.get("type", "medium")
        cum_km = time_info.get("cum_km", 0)
        
        # Determine style type
        if gps_data["poi_type_name"] == "start":
            style_type = "start"
        elif gps_data["poi_type_name"] == "finish":
            style_type = "finish"
        else:
            style_type = control_type
        
        # Build control object
        control = {
            "name": name,
            "lat": gps_data["lat"],
            "lng": gps_data["lng"],
            "poi_type_name": gps_data["poi_type_name"],
            "cum_km": cum_km,
            "style_type": style_type,
            "description": build_description(name, cum_km, time_info, gps_data["poi_type_name"])
        }
        controls.append(control)
    
    # Create KML
    kml = create_kml(controls, STYLES, ride_name)
    
    # Create output directory
    output_dir = Path("rides") / ride_name / "kml"
    output_dir.mkdir(parents=True, exist_ok=True)
    
    # Write KML file
    output_file = output_dir / "controls.kml"
    with open(output_file, 'w') as f:
        f.write(kml)
    
    file_size_kb = output_file.stat().st_size / 1024
    
    print(f"🗺️  Generating KML for route controls: {ride_name}")
    print(f"   Output: rides/{ride_name}/kml/")
    print()
    print(f"  ✅ controls: {len(controls)} waypoints ({file_size_kb:.1f} KB)")
    print()
    print(f"✅ Generated {len(controls)} control placemarks!")
    print()
    print(f"📍 Load in Google My Maps:")
    print(f"   1. Go to https://mymaps.google.com/")
    print(f"   2. Create a new map")
    print(f"   3. Import layers > Select file from:")
    print(f"      rides/{ride_name}/kml/controls.kml")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python3 generate-controls-kml.py <ride_name> [rwgps_path] [xlsx_path]")
        print("Example: python3 generate-controls-kml.py borders-and-flatlands")
        sys.exit(1)
    
    ride_name = sys.argv[1]
    rwgps_path = sys.argv[2] if len(sys.argv) > 2 else None
    xlsx_path = sys.argv[3] if len(sys.argv) > 3 else None
    
    generate_controls_kml(ride_name, rwgps_path, xlsx_path)
