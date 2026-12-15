"""NiloGuard dashboard in Streamlit.

The page is one HTML component loaded once. It takes its live data straight from the
gateway's WebSocket feed, so Streamlit never reruns while values change every second.

    streamlit run dashboard/app.py
    NG_WS_PORT=8770 NG_DASH_TOKEN=... streamlit run dashboard/app.py   (optional)
"""

import json
import os
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

st.set_page_config(page_title="Dasbor NiloGuard", layout="wide", initial_sidebar_state="collapsed")

# Hand the whole page to the component: no Streamlit chrome, no padding, same background.
st.markdown("""<style>
header[data-testid="stHeader"], [data-testid="stToolbar"], [data-testid="stDecoration"], footer {display:none}
.stApp {background:#F2F2F7}
.block-container, [data-testid="stMainBlockContainer"] {padding:0 !important; max-width:100% !important}
iframe {display:block; border:0; height:100vh !important}
.stApp, [data-testid="stAppViewContainer"], [data-testid="stMain"] {overflow:hidden}
</style>""", unsafe_allow_html=True)

# The browser connects to the gateway on the same host it reached Streamlit on, so the
# page also works from a phone on the hotspot.
host = os.environ.get("NG_WS_HOST") or (st.context.headers.get("host") or "localhost").split(":")[0]
config = {
    "ws": f"ws://{host}:{os.environ.get('NG_WS_PORT', '8770')}",
    "token": os.environ.get("NG_DASH_TOKEN", ""),
    "ruang": st.query_params.get("ruang"),
}

html = (Path(__file__).parent / "index.html").read_text(encoding="utf-8")
html = html.replace("<script>\n(function", f"<script>window.NG_CONFIG = {json.dumps(config)};</script>\n<script>\n(function", 1)
components.html(html, height=900, scrolling=True)  # stretched to 100vh by the CSS above
