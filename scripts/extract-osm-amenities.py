#!/usr/bin/env python3
"""
Extract amenities from OSM PBF file and save as JSON.
Reads great-britain-latest.osm.pbf and extracts food, shops, stations, water, toilets.

Streams output to avoid memory exhaustion.
"""

import json
import sys
import time
from pathlib import Path
from collections import defaultdict

try:
    import osmium
except ImportError:
    print("Error: osmium-tool Python bindings not found.")
    print("Install with: pip install osmium")
    sys.exit(1)

# Amenity type mappings
AMENITIES = {
    'food': [
        ('amenity', 'restaurant'),
        ('amenity', 'cafe'),
        ('amenity', 'fast_food'),
        ('amenity', 'bakery'),
        ('amenity', 'pub'),
        ('amenity', 'bar'),
    ],
    'bike_shops': [
        ('shop', 'bicycle'),
    ],
    'stations': [
        ('railway', 'station'),
        ('railway', 'halt'),
    ],
    'water': [
        ('amenity', 'drinking_water'),
        ('man_made', 'water_tap'),
    ],
    'toilets': [
        ('amenity', 'toilets'),
    ],
}

# Output directory
OUTPUT_DIR = Path('data/osm-amenities')
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

# Open output files in write mode (will append items one-by-one)
output_files = {
    name: open(OUTPUT_DIR / f'{name}.json', 'w') for name in AMENITIES.keys()
}

# Track if we've started writing to each file (for JSON array formatting)
started = {name: False for name in AMENITIES.keys()}

class AmenityExtractor(osmium.SimpleHandler):
    def __init__(self, pbf_file_size):
        super().__init__()
        self.counts = defaultdict(int)
        self.start_time = time.time()
        self.last_report_time = self.start_time
        self.last_report_total = 0
        self.pbf_file_size = pbf_file_size
        self.bytes_read = 0
    
    def node(self, n):
        """Process OSM nodes."""
        self._process_tags(n.id, n.lat, n.lon, n.tags)
    
    def way(self, w):
        """Process OSM ways (use centroid)."""
        # For ways, use center_lat/center_lon if available
        if hasattr(w, 'center_lat') and w.center_lat != 0:
            self._process_tags(w.id, w.center_lat, w.center_lon, w.tags)
    
    def _process_tags(self, obj_id, lat, lon, tags):
        """Check tags and write to output files if match found."""
        for amenity_type, criteria in AMENITIES.items():
            for key, value in criteria:
                if tags.get(key) == value:
                    obj = {
                        'id': obj_id,
                        'lat': lat,
                        'lon': lon,
                        'tags': dict(tags),
                    }
                    
                    # Write to file with proper JSON formatting
                    f = output_files[amenity_type]
                    if started[amenity_type]:
                        f.write(',\n')
                    else:
                        f.write('[\n')
                        started[amenity_type] = True
                    
                    json.dump(obj, f)
                    self.counts[amenity_type] += 1
                    
                    # Progress indicator every 5k items
                    total = sum(self.counts.values())
                    if total % 5000 == 0:
                        self._report_progress(total)
                    
                    break  # Only match first amenity type per object
    
    def _report_progress(self, total):
        """Report progress with rate and time estimate."""
        now = time.time()
        elapsed = now - self.start_time
        
        # Calculate rate
        items_since_last = total - self.last_report_total
        time_since_last = now - self.last_report_time
        rate = items_since_last / time_since_last if time_since_last > 0 else 0
        
        # Format elapsed time
        elapsed_str = self._format_time(elapsed)
        
        # Show breakdown by type
        breakdown = ', '.join([f'{k}={v}' for k, v in sorted(self.counts.items())])
        
        # Estimate progress by file size (we're streaming through the PBF)
        # Note: We can't track exact bytes, but we can estimate based on time
        # Assume ~2000 bytes per amenity as rough average
        bytes_per_amenity = 2000
        estimated_bytes_read = total * bytes_per_amenity
        progress_pct = min(100, (estimated_bytes_read / self.pbf_file_size) * 100) if self.pbf_file_size > 0 else 0
        
        # Calculate ETA
        if rate > 0:
            total_time_estimate = total / rate if progress_pct > 0 else 0
            time_remaining = total_time_estimate - elapsed
            time_remaining_str = self._format_time(max(0, time_remaining))
        else:
            time_remaining_str = "??:??:??"
        
        print(f"\r📍 {total:,} amenities ({breakdown})")
        print(f"   ⏱️  Elapsed: {elapsed_str} | Rate: {rate:.0f} items/sec | ETA: {time_remaining_str}")
        print(f"   📊 Progress: ~{progress_pct:.1f}% (estimated)")
        
        self.last_report_time = now
        self.last_report_total = total
    
    def _format_time(self, seconds):
        """Format seconds to HH:MM:SS."""
        h = int(seconds // 3600)
        m = int((seconds % 3600) // 60)
        s = int(seconds % 60)
        return f"{h:02d}:{m:02d}:{s:02d}"

def main():
    pbf_file = 'data/great-britain-latest.osm.pbf'
    
    if not Path(pbf_file).exists():
        print(f"❌ Error: {pbf_file} not found")
        print()
        print("📥 Download the UK OSM data:")
        print()
        print("   mkdir -p data")
        print("   cd data")
        print("   curl -L -o great-britain-latest.osm.pbf \\")
        print("     https://download.geofabrik.de/europe/great-britain-latest.osm.pbf")
        print()
        print("   cd ..")
        print()
        print("   Then run this script again:")
        print("   python3 scripts/extract-osm-amenities.py")
        print()
        sys.exit(1)
    
    # Get file size for progress estimation
    pbf_size = Path(pbf_file).stat().st_size
    pbf_size_gb = pbf_size / (1024**3)
    
    print(f"🚀 Extracting amenities from {pbf_file}...")
    print(f"   File size: {pbf_size_gb:.2f} GB")
    print(f"   Output: {OUTPUT_DIR}/")
    print()
    
    handler = AmenityExtractor(pbf_size)
    handler.apply_file(pbf_file, locations=True)
    
    # Close all files with proper JSON array closing
    for name, f in output_files.items():
        if started[name]:
            f.write('\n]')
        else:
            f.write('[]')
        f.close()
    
    elapsed = time.time() - handler.start_time
    elapsed_str = handler._format_time(elapsed)
    
    print()
    print(f"✅ Extraction complete in {elapsed_str}!")
    for amenity_type in sorted(AMENITIES.keys()):
        count = handler.counts[amenity_type]
        output_file = OUTPUT_DIR / f'{amenity_type}.json'
        size_kb = output_file.stat().st_size / 1024
        print(f"   {amenity_type}: {count:,} items ({size_kb:.1f} KB)")

if __name__ == '__main__':
    main()
