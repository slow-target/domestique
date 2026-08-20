# Changelog

## [0.6.0](https://github.com/slowtarget/domestique/compare/domestique-v0.5.0...domestique-v0.6.0) (2026-08-20)


### Features

* add RWGPS resources and one-shot prep CLIs ([4270068](https://github.com/slowtarget/domestique/commit/427006895cc02f8b58ff979059ab740fb15131c9))
* **kml:** add control waypoint KML generator ([235799f](https://github.com/slowtarget/domestique/commit/235799f3fdbadac25928b20faae35b8e683d9055))
* **kml:** add km distance labels to controls ([df9398c](https://github.com/slowtarget/domestique/commit/df9398c9535780b66d4b7d04181e6908ef79ae76))
* **kml:** add per-ride service KML generator ([1cd1fb0](https://github.com/slowtarget/domestique/commit/1cd1fb00216e576b1c26920f3e5e346bec375763))
* **kml:** add script to generate amenity KML files for Google Maps ([cd4bd91](https://github.com/slowtarget/domestique/commit/cd4bd919821094affd0acc5e36f3c0b3bad06436))
* **kml:** enhanced controls with gradient coloring and improved labeling ([33ecd7c](https://github.com/slowtarget/domestique/commit/33ecd7cea4f68aff0f0374fab8e00cc91d459f7c))
* **kml:** improve controls visualization with distinct colors and icon variety ([c5cf82c](https://github.com/slowtarget/domestique/commit/c5cf82c56996b0a0e7f80fcb8743bca33f0b2bec))
* **kml:** use Type2-based icons instead of gradient coloring ([b4615ce](https://github.com/slowtarget/domestique/commit/b4615cebb0b22d18e6e90e6e925d911207ca0494))
* **services:** populate rides with local OSM amenities ([4a94782](https://github.com/slowtarget/domestique/commit/4a947828b799895e319b10080d9065018d2ab6e7))

## [0.5.0](https://github.com/slowtarget/domestique/compare/domestique-v0.4.0...domestique-v0.5.0) (2026-06-04)


### Features

* **about:** surface voice mode and last known location ([39659c5](https://github.com/slowtarget/domestique/commit/39659c50e7f6f6cb8b49ea66241149f644627d98))
* **auth:** gate /ask and /rwgps/link/start behind Bearer session token ([afce6c3](https://github.com/slowtarget/domestique/commit/afce6c38c8eda998d1678066041d82b66c2ed91a))
* **auth:** validate Telegram webhook source IPs against CIDR allowlist ([bf51526](https://github.com/slowtarget/domestique/commit/bf51526095bcf7572d8c901e5aea644dbba86b73))
* **chat:** answer questions without location, show route info on activation ([bfd47e0](https://github.com/slowtarget/domestique/commit/bfd47e062b6b1baac03a179a70aa445cd286c5fe))
* persist ride context to DynamoDB via AppStateStore ([75e8426](https://github.com/slowtarget/domestique/commit/75e84267fb862607e85f11b8e1c561165b242aa1))
* **rwgps:** use Bearer auth for API calls and persist user profile ([8369567](https://github.com/slowtarget/domestique/commit/83695678147fcbc81dacab1a7d9f49c7f9540541))
* **security:** add AWS WAF script with rate limiting and managed rule sets ([fb885c1](https://github.com/slowtarget/domestique/commit/fb885c1eb6947e9cc8f4615b92f93c221d933b6a))
* **security:** telegram webhook secret verification and rate limiting ([9c271c6](https://github.com/slowtarget/domestique/commit/9c271c60c5af68172a742385e094fbf53658828f))
* **telegram:** add /voice command and TTS voice replies ([c3021d3](https://github.com/slowtarget/domestique/commit/c3021d3e09bdde6ba6bae3582351a6f0d7401e99))
* **telegram:** interactive /ride, /clear, /edit commands with inline keyboards ([15e183f](https://github.com/slowtarget/domestique/commit/15e183f4d223b754e2e9799e07336c81cd958f9b))
* **telegram:** interactive ride preparation flow with inline keyboards ([c213648](https://github.com/slowtarget/domestique/commit/c2136483cb0d039a1c79fa6dc5ea6483e2c97f91))


### Bug Fixes

* /ride loads context from DynamoDB, /about shows prepared rides ([56236fd](https://github.com/slowtarget/domestique/commit/56236fdb78d3f3b339b97f55f785e3b7f2a76cb5))
* **about:** read active ride from store instead of relying on passed param ([5b81e50](https://github.com/slowtarget/domestique/commit/5b81e50c03fe44ac0311f723c58874c350b995d7))
* **agent:** load ride context from DynamoDB, not just filesystem ([284d256](https://github.com/slowtarget/domestique/commit/284d2564227d8b30073ed950274fb0fa15216b2a))
* always send link confirmation and harden telegram command parsing ([fbebae0](https://github.com/slowtarget/domestique/commit/fbebae0d3e817e64d67a645452044dcabe36110b))
* **iam:** add GetFunctionConfiguration to bootstrap policy and widen resource scope ([321974f](https://github.com/slowtarget/domestique/commit/321974f0bc1278c4ed9e29ab1d195127a0ab7db3))
* resolve CI lint failure in rwgps callback test ([471218d](https://github.com/slowtarget/domestique/commit/471218db0813a940efca36b8d14b50f319cd8023))
* **rwgps:** make profile fetch fatal during OAuth link ([3a401e3](https://github.com/slowtarget/domestique/commit/3a401e3e7d9d9d2d1df3bf8a8dc5323cf99626e9))
* share appStateStore instance through oauth callback flow ([a1542e1](https://github.com/slowtarget/domestique/commit/a1542e1b6c360cbf84291552a83139ae878b60f9))
* **state:** persist activeRideName across DynamoDB reads and wire read-only agent ([183d202](https://github.com/slowtarget/domestique/commit/183d202c0f190959f61c1f7ad0bc24210419bf7d))
* surface rwgps verification failure in callback message ([3949935](https://github.com/slowtarget/domestique/commit/3949935e84b9a6591a01e90032438e8b71ebde9b))
* **telegram:** suppress replies to live location updates ([15f55fc](https://github.com/slowtarget/domestique/commit/15f55fc5b8c83aa9e745889a5523adf89d08b336))
* **types:** correct inline keyboard type assertions in tests ([6238975](https://github.com/slowtarget/domestique/commit/6238975f76282d75eda5def7abfd12a78cb5d361))
* **webhook:** expire lastKnownLocation after 5 minutes ([f8f8a09](https://github.com/slowtarget/domestique/commit/f8f8a09feb5e51db809f7a86a485a037175f4219))
* **webhook:** fall back to lastKnownLocation when text message has no position ([eaec1c3](https://github.com/slowtarget/domestique/commit/eaec1c3c9ad4b4a4fa4b49ffe78f5d4b1f56fb5c))

## [0.4.0](https://github.com/slowtarget/domestique/compare/domestique-v0.3.0...domestique-v0.4.0) (2026-06-02)


### Features

* **api:** add HTTP about endpoint ([617eb6e](https://github.com/slowtarget/domestique/commit/617eb6e6ba3548ebb4f3f055eaf166585313e016))
* **auth:** send telegram confirmation after rwgps link ([ef91957](https://github.com/slowtarget/domestique/commit/ef919579b88dffc8db41b1f6e3604378f15d40f6))
* **deploy:** configure telegram commands across chat scopes ([4e2f75f](https://github.com/slowtarget/domestique/commit/4e2f75f8806d7a4ca7ce5967766f468ac7e894e1))
* **telegram:** add modular commands and rwgps prepare flow ([4bd36e3](https://github.com/slowtarget/domestique/commit/4bd36e34c829ccd7018e2b248dd3651ba37b7fb5))
* validate rwgps token on callback and fetch recent routes for confirmation ([5559653](https://github.com/slowtarget/domestique/commit/5559653e96fe200aa64057b7dfedad0dd7853f53))


### Bug Fixes

* **auth:** remove invalid rwgps oauth scope ([7e76c02](https://github.com/slowtarget/domestique/commit/7e76c020405f62daf76be09884e2e65b5e39aa59))
* **prepare:** detect private routes and guide user to /link auth ([da8ae6e](https://github.com/slowtarget/domestique/commit/da8ae6ee2e31b0cda4d77043af59fad85d027c0d))
* **runtime:** resolve package metadata lookup in lambda ([2fe4e45](https://github.com/slowtarget/domestique/commit/2fe4e45f0a95e0dcc67a3a33071f09d779f0628c))

## [0.3.0](https://github.com/slowtarget/domestique/compare/domestique-v0.2.0...domestique-v0.3.0) (2026-06-02)


### Features

* add OpenAPI-driven runtime contract validation ([ef3fff0](https://github.com/slowtarget/domestique/commit/ef3fff0e2dac44159a7eacabf4a3e9e370841310))

## [0.2.0](https://github.com/slowtarget/domestique/compare/domestique-v0.1.0...domestique-v0.2.0) (2026-06-02)


### Features

* **agent:** add answer-by-ride-name helpers ([a5d5602](https://github.com/slowtarget/domestique/commit/a5d5602c1d91d01327b51bb749d4191c6b4df4b4))
* **agent:** add live tool-definition execution path ([444e455](https://github.com/slowtarget/domestique/commit/444e455693dabc72401767e97f93b560789f9520))
* **agent:** add OpenAI provider with configurable LLM runtime ([3f71aa4](https://github.com/slowtarget/domestique/commit/3f71aa4ca59d1b23172d459ae29560b813bbeb16))
* **agent:** add OpenAI responses tool-calling loop ([76ae4eb](https://github.com/slowtarget/domestique/commit/76ae4eb980293cfa0dc8cc24039e61c6c1c2f682))
* **agent:** add ride context loader with validation ([5bbbddd](https://github.com/slowtarget/domestique/commit/5bbbdddb728ca5c3e0f85e65264f37e2d05eaf90))
* **agent:** add ride context prompt and deterministic tool layer ([952307a](https://github.com/slowtarget/domestique/commit/952307abf264242adb9950450b8f3bc86dda09e9))
* **auth:** add RWGPS OAuth broker core ([30ab6c0](https://github.com/slowtarget/domestique/commit/30ab6c060017746ad9c50c670354a89eb84cbe44))
* **auth:** propagate API Gateway authorizer user claims ([f7b2a2f](https://github.com/slowtarget/domestique/commit/f7b2a2ffbf7b4facc8d0f062670b4d0d4a8eca2f))
* **channels:** add API Gateway Lambda adapter ([41c4d95](https://github.com/slowtarget/domestique/commit/41c4d9513bd1fc48ac6fa34579fe85a616b23ebc))
* **channels:** add CORS and OPTIONS preflight handling ([781aa1c](https://github.com/slowtarget/domestique/commit/781aa1c3324aeae5a869af22d2f46a917cd05bb2))
* **channels:** add deployable lambda entrypoint handler ([2a6f54d](https://github.com/slowtarget/domestique/commit/2a6f54dfba4e91c5c83d014248b4f036c77e990b))
* **channels:** add env-based Lambda handler factory ([2db89f5](https://github.com/slowtarget/domestique/commit/2db89f5fc9fe2ee36aab99b7a3f6ad495cd8bcb8))
* **channels:** add health endpoint for lambda router ([bbf663a](https://github.com/slowtarget/domestique/commit/bbf663aef2b7a6f126c5cf0250b7a47216046212))
* **channels:** add HTTP router for ask and auth flows ([001f528](https://github.com/slowtarget/domestique/commit/001f528c7c3754a931a034d58cae3f1206c68bba))
* **channels:** add interactive /ride setup prompts ([3f55924](https://github.com/slowtarget/domestique/commit/3f55924ff16dba19ed89061c3b51183f216c22c2))
* **channels:** add ride command sessions and expiry policy ([b0e1666](https://github.com/slowtarget/domestique/commit/b0e1666162fbd018e07cdfc7bfd2283dd89d1c05))
* **channels:** add RWGPS auth link/callback flow ([8d06180](https://github.com/slowtarget/domestique/commit/8d061806098b2ac7d619184a7da016c80bd5e863))
* **channels:** add telegram webhook and ask api handlers ([6414538](https://github.com/slowtarget/domestique/commit/641453885855b9f8f3815ba2f87d21fc6322989b))
* **channels:** persist inferred user preferences ([954941b](https://github.com/slowtarget/domestique/commit/954941b547496da1e854f4683914c16b40c35070))
* **channels:** return 405 for known routes with invalid methods ([85f2d75](https://github.com/slowtarget/domestique/commit/85f2d75596abe3aca2fe31e621f95128717a640f))
* **channels:** support API Gateway v1 event shape ([788aea9](https://github.com/slowtarget/domestique/commit/788aea9eb90e5fe55d4bc350fec07093aca91917))
* **channels:** support HEAD health probes ([4fe6882](https://github.com/slowtarget/domestique/commit/4fe6882a5fd07311c7cd149a11b2a3bcfc553c1b))
* **channels:** support multi-value query params in lambda adapter ([c4415a0](https://github.com/slowtarget/domestique/commit/c4415a00e7f9f1002191b4628710abcd529a1049))
* **core:** add user state and session tokens ([5479114](https://github.com/slowtarget/domestique/commit/54791146838a23b260b1e49a9e81d3c71cd49fec))
* create RWGPS route entirely via API (POST + PUT) ([75aa72a](https://github.com/slowtarget/domestique/commit/75aa72a2d24e6913c425e79d93a5776793a0bb95))
* **CSP-567:** RWGPS enriched GPX with controls, cue sheet API, and exploration scripts ([702bc1d](https://github.com/slowtarget/domestique/commit/702bc1d3081f38b1ce4cf4ecbae61282c1cb47d6))
* **CSP-567:** single-shot RWGPS route creation ([a6eef85](https://github.com/slowtarget/domestique/commit/a6eef85cca1277ca4f9e2d9889010f0c9bc1fc56))
* **docs:** add delivery docs and pace guardrails ([02ba0f7](https://github.com/slowtarget/domestique/commit/02ba0f773a0a3a58d42f3f0618af29a454562ceb))
* initial project scaffold with architecture docs and implementation plan ([34fe461](https://github.com/slowtarget/domestique/commit/34fe461f80ca3fb0f7d2c07e5b65b976143c87ee))
* **observability:** preserve correlation headers across API Gateway variants ([bd5a176](https://github.com/slowtarget/domestique/commit/bd5a17684cf98588e288d0422d1410c9c6e46aa5))
* **observability:** propagate request IDs into ask logs ([9fe1f56](https://github.com/slowtarget/domestique/commit/9fe1f566eb422633fda30a1aec380fd4508a34d9))
* **observability:** propagate request IDs into RWGPS API logs ([9c5a713](https://github.com/slowtarget/domestique/commit/9c5a713d87ec8b9ab5d9ee1937585029a32e3351))
* route sheet parser with abbreviation expansion and GPX enrichment ([3e1a80d](https://github.com/slowtarget/domestique/commit/3e1a80d42e1bf289ffd36a3dac39cd206b30f7d4))
* **security:** encrypt RWGPS secrets at rest ([b143190](https://github.com/slowtarget/domestique/commit/b143190d432da6eacd02f7f19a38d9d02f4e0518))
* stage 0 — project skeleton with TypeScript, Vitest, ESLint ([4394c65](https://github.com/slowtarget/domestique/commit/4394c65ca254e625c560d73e15eae408aed6337b))
* stage 1 — spatial core (haversine, snap-to-route, corridor) ([6d7607b](https://github.com/slowtarget/domestique/commit/6d7607b4c8387714e278297366dd1deb94b104f4))
* stage 2 — route ingestion (GPX parsing, RWGPS API, simplification) ([6f6a70d](https://github.com/slowtarget/domestique/commit/6f6a70df305bb989aad5c20439b361b8541dc2da))
* stage 4 — schedule builder (flat pace model with control validation) ([4d4afa9](https://github.com/slowtarget/domestique/commit/4d4afa9da8fa414f00724d34aeda0d4eb3207dac))
* stage 5 — context bundler and CLI prepare command ([626ce6d](https://github.com/slowtarget/domestique/commit/626ce6d37780996df3293b642c4ac3693d435c67))
* **telegram:** add shared app status and about command ([5f5f31f](https://github.com/slowtarget/domestique/commit/5f5f31fe0e9e4d0e79ddaacb0e56249dfd14dcab))
* **telegram:** show bot identity in about ([020b9e1](https://github.com/slowtarget/domestique/commit/020b9e1ecf08cc1852034007d8bbe7f033367ca8))


### Bug Fixes

* **http:** allow x-request-id in cors preflight ([7febba3](https://github.com/slowtarget/domestique/commit/7febba36e3dbf27815e7dcc5705f41b1240137cc))
* **http:** normalize request-id header lookup ([f462e74](https://github.com/slowtarget/domestique/commit/f462e74230c3c8210973c9743eb3d99d65f61c09))
* **lambda:** fall back to requestContext path ([a6427a0](https://github.com/slowtarget/domestique/commit/a6427a0e12b9879b18f86504471c73f48def01fe))
* **lambda:** support principalId authorizers ([7c2c4bc](https://github.com/slowtarget/domestique/commit/7c2c4bc38e870f16b67170786ff56567ad1f8e49))
