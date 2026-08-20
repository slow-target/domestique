#!/usr/bin/env python3
"""Generate KML for route controls with closing times from RWGPS and Excel data."""

import json
import sys
import os
from pathlib import Path
from datetime import datetime, timedelta
import openpyxl

def get_icon_for_type2(type2, is_start=False, is_finish=False):
    """Get marker icon based on Type2 category."""
    if is_start:
        return "http://maps.google.com/mapfiles/kml/paddle/grn-blank.png"
    elif is_finish:
        return "http://maps.google.com/mapfiles/kml/paddle/red-blank.png"
    
    # Map Type2 to icons
    icons = {
        "Start/Finish": "http://maps.google.com/mapfiles/kml/paddle/grn-blank.png",
        "Free": "http://maps.google.com/mapfiles/kml/paddle/red-circle.png",
        "Info": "http://maps.google.com/mapfiles/kml/shapes/info-i.png",
        "Special": "http://maps.google.com/mapfiles/kml/shapes/star.png",
    }
    return icons.get(type2, "http://maps.google.com/mapfiles/kml/paddle/red-circle.png")

# Define base styling (colors will be determined by gradient)
STYLES = {
    "start": {"name": "Start"},
    "short": {"name": "Short Control"},
    "medium": {"name": "Medium Control"},
    "long": {"name": "Long Control"},
    "finish": {"name": "Finish"},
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
    """Extract closing times and Type2 from Excel file."""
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
            type2_cell = row[13]  # Column N (Type2)
            
            if control_name_cell and control_name_cell.value:
                control_name = str(control_name_cell.value).strip()
                control_type = str(control_type_cell.value) if control_type_cell.value else "medium"
                cum_km = cum_km_cell.value
                type2 = str(type2_cell.value).strip() if type2_cell.value else "Free"
                
                # Get the formula or calculated value
                closes_value = closes_cell.value
                
                # Store basic info for matching
                controls_times[control_name] = {
                    "type": control_type,
                    "cum_km": cum_km,
                    "closes_formula": closes_value,
                    "type2": type2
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


def create_kml(controls, ride_name):
    """Create KML document with controls using Type2-based icons."""
    kml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    kml += '<kml xmlns="http://www.opengis.net/kml/2.2">\n'
    kml += '  <Document>\n'
    kml += f'    <name>{escape_xml(ride_name)} - Controls</name>\n'
    kml += '    <description>Route controls: Green/Red placemarks (start/finish), Star (special), Info icon, Red circle (free)</description>\n'
    
    # Create unique styles for each control based on Type2
    for i, control in enumerate(controls):
        type2 = control.get("type2", "Free")
        is_start = control.get("is_start", False)
        is_finish = control.get("is_finish", False)
        icon_url = get_icon_for_type2(type2, is_start, is_finish)
        
        style_id = f"control-style-{i}"
        kml += f'''    <Style id="{style_id}">
      <IconStyle>
        <scale>1.4</scale>
        <Icon>
          <href>{icon_url}</href>
        </Icon>
        <hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/>
      </IconStyle>
      <LabelStyle>
        <scale>0.0</scale>
      </LabelStyle>
      <BalloonStyle>
        <text>$[description]</text>
      </BalloonStyle>
    </Style>
'''
    
    # Add placemarks with labels and coordinates
    for i, control in enumerate(controls):
        control_name = control.get("name", "Unknown")
        cum_km = control.get("cum_km", 0)
        
        # Create visible label with format: "(km) Name"
        if cum_km and cum_km > 0:
            map_label = f"({int(cum_km)}) {control_name}"
        else:
            map_label = control_name
        
        style_id = f"control-style-{i}"
        lng = control["lng"]
        lat = control["lat"]
        description = control.get("description", "")
        
        kml += f'''    <Placemark>
      <name>{escape_xml(map_label)}</name>
      <description><![CDATA[{description}]]></description>
      <styleUrl>#{style_id}</styleUrl>
      <Point>
        <coordinates>{lng},{lat},0</coordinates>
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
    
    # Get all controls from Excel (source of truth for order and metadata)
    controls_times = get_closing_times_from_excel(xlsx_path)
    excel_names = list(controls_times.keys())
    
    # Build controls list from Excel (maintains order by km)
    controls = []
    
    for excel_name in excel_names:
        excel_info = controls_times[excel_name]
        control_type = excel_info.get("type", "medium")
        cum_km = excel_info.get("cum_km", 0)
        type2 = excel_info.get("type2", "Free")
        
        # Find matching GPS data
        matched_gps_name = fuzzy_match_control(excel_name, list(controls_gps.keys()))
        
        if matched_gps_name:
            # Use RWGPS GPS data if available
            gps_data = controls_gps[matched_gps_name]
            lat = gps_data["lat"]
            lng = gps_data["lng"]
            poi_type = gps_data["poi_type_name"]
        elif control_type == "start":
            # For start control not in RWGPS POIs, use route start coordinates
            lat = rwgps_data.get("first_lat")
            lng = rwgps_data.get("first_lng")
            poi_type = "start"
            if not (lat and lng):
                print(f"⚠️  Skipping {excel_name} - no GPS coordinates available", file=sys.stderr)
                continue
        else:
            # If not in RWGPS and not start, skip
            print(f"⚠️  Warning: {excel_name} not found in RWGPS POIs", file=sys.stderr)
            continue
        
        # Determine if start or finish
        is_start = control_type == "start"
        is_finish = poi_type == "finish" or control_type == "finish"
        
        # Build control object
        control = {
            "name": excel_name,
            "lat": lat,
            "lng": lng,
            "cum_km": cum_km,
            "type2": type2,
            "is_start": is_start,
            "is_finish": is_finish,
            "description": build_description(excel_name, cum_km, excel_info, poi_type)
        }
        controls.append(control)
    
    # Sort by cumulative km to get proper order
    controls.sort(key=lambda x: x.get("cum_km", 0))
    
    # Create KML
    kml = create_kml(controls, ride_name)
    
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
    print(f"     Icons: 🟢 Green (Start) | 🌟 Star (Special) | ℹ️ Info | 🔴 Red circle (Free) | 🔴 Red (Finish)")
    print()
    print(f"✅ Generated {len(controls)} control placemarks with Type2 icons!")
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
