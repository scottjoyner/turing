# GEO-001 — Uptown Charlotte road graph and mesh
Date: 2027-01-01. Independent research branch based on main 4599ca1; no production integration.
Source: OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
One small API extract: https://api.openstreetmap.org/api/0.6/map?bbox=-80.847,35.225,-80.839,35.231
Source SHA-256: 48b3587cb04734f2ce9297fe19c67ce4546875331cd12bbda9c23ee6bf18d19f
Raw and derived geographic data are not checked into this source branch. Do not use the editing API for bulk acquisition; use regional PBF extracts for statewide ingestion.
Run:
    python3 -m unittest discover -s research/geoworld -v
    python3 research/geoworld/import_roads.py /path/uptown.osm /path/output --bbox -80.847 35.225 -80.839 35.231
Measured: 1253 nodes, 1294 segments, 12.760 km full intersecting-segment centerlines (may extend outside bbox), 2588 planar triangles, 0 missing refs, 0 degenerate pairs, 9/9 synthetic tests, 2/2 exact replay outputs, 3/3 existing web tests.
Road graph SHA-256: 6b0c76e59939ea8a4c1fd993a524b1fcfdbf08c196a4fe46d1be5ef161d1bb0f
OBJ SHA-256: 32a937baf81569fddb662ec2e4e2514d0be00c6a4784057e52d33506d3ac64ea
The local right-handed y-up approximation is for small regions only. Widths are estimates, no grade, clipping, collision, turn restrictions or junction stitching. Access/oneway tags are evidence, not a qualified routing system. OBJ is a debug mesh, not a game. Never infer private access rights from road class.
Next: ellipsoidal georeference and tile-local coordinates; deterministic edge clipping/ownership and hash-linked Turing WorldPackage adapter; DEM and bridge/tunnel grade separation; driving physics; dashcam alignment and privacy redaction; dynamic light/weather.
