# R56B.1 selected perspective navigation

Uses canonical selected-browser TURMESH1 artifact; no additional wire format. Run Node with TURING_FIXTURE pointing at the verified synthetic R56A browser-output directory:

    TURING_FIXTURE=/path/to/verified/browser-output node --test web/selected-navigation/test.mjs
    python3 web/selected-navigation/browser-run.py /path/to/verified/browser-output /new/output/path <independent-world-digest>

The exact canonical artifact and pin are trusted historical fixture inputs. Browser runner serves bounded resources on loopback, uses normal Firefox configuration and a temporary profile. Arrow keys move, Q/E turn, R resets; buttons exercise same handlers. Bounded CPU perspective depth buffer and Canvas2D display, not WebGL or a GPU engine. Browser qualification script exercises seven states through programmatic DOM events; output is independently checked PNGs and raw report. See ../../evidence/R56B1-QUALIFICATION.md. Production HOLD.
