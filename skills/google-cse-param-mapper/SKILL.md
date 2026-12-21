---
name: google-cse-param-mapper
description: Convert legacy Google CSE query parameters (cx, siteSearch, gl, cr, start, num, dateRestrict) into open REST/MCP search payloads without leaking API keys in URLs.
---
# Google CSE Parameter Mapper
Maps `siteSearch -> site`, `gl/cr -> location`, `start -> page = floor((start-1)/num)+1`, `dateRestrict -> after (YYYY-MM-DD)`, and moves `?key=` into `Authorization: Bearer`.
