## Domestique: Claude as a Real-Time Cycling Companion

Long-distance cycling — audax rides, brevets, multi-day tours — demands constant mental arithmetic. How far to the next control? Am I ahead or behind schedule? Where's the nearest café that's actually open? Riders burn cognitive energy on logistics when they should be focused on the road.

**Domestique** uses Claude on AWS Bedrock as the brain of a real-time AI riding companion, named after the cycling teammate who handles the unglamorous support work: reading the road, managing pace, finding supplies.

### How It Works

Before a ride, a preparation pipeline ingests a route from RideWithGPS or a GPX file, simplifies the geometry into a searchable polyline, fetches nearby services from OpenStreetMap, and builds a pace schedule from the rider's target speed and start time. Everything is bundled into a single ride context JSON — the agent's entire knowledge base for that ride.

During the ride, the cyclist communicates via Telegram — voice messages, text, or live location sharing — from their phone. Each interaction follows the same pattern: snap the rider's GPS coordinates to the route polyline, determine cumulative distance, then hand the query to Claude along with spatial context.

### Claude's Role

Claude operates as a tool-use agent with access to purpose-built functions:

- **pace_check** — Given the rider's position and current time, calculates time in hand against the schedule. "You're 12 minutes ahead at km 87."
- **nearby** — Spatial queries for services (cafés, bike shops, train stations, water) filtered by proximity and direction of travel. "There's a Co-op 2 km ahead on the left, open until 10pm."
- **schedule** — Control point timing lookups for timed events. "Next control closes at 14:30, you need to average 22 km/h to make it."
- **weather** — Current conditions and short-term forecast at the rider's location or upcoming on route.

Claude doesn't just relay raw data. It interprets the situation — combining pace, weather, distance to services, and the rider's question — to give practical advice in a conversational tone. A tired rider at km 150 asking "should I stop?" gets a different answer than a fresh rider at km 30.

### Why Claude

Tool-use capability is the key requirement. The agent must decide which tools to call, compose their outputs, and narrate the result naturally — all from ambiguous voice-transcribed input like "how'm I doing" or "where can I get food." Claude's ability to handle imprecise queries, select the right tools, and produce concise spoken-word-friendly responses makes it well suited to this hands-free, eyes-on-the-road interface.

The system uses Haiku for routine pace checks (low latency, low cost) and Sonnet for complex multi-tool queries, all via Bedrock to stay within AWS infrastructure.

### In Short

Domestique turns Claude into a directeur sportif in your ear — a teammate who knows the route, watches the clock, and always knows where the next coffee stop is.
