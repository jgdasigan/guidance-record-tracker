# Streamlit Community Cloud runs this file. The React app is the whole
# interface; this process only publishes the built page and fills the window
# with it. Counselor login and student records stay in the browser, under
# Supabase row-level security, so this file has no database password.
import filecmp
import hashlib
import shutil
from pathlib import Path
from urllib.parse import urlsplit

import streamlit as st

ROOT = Path(__file__).resolve().parent
BUILT_PAGE = ROOT / "frontend" / "dist" / "index.html"
PUBLISHED_PAGE = ROOT / "static" / "index.html"

st.set_page_config(page_title="Guidance Student Records", layout="wide", initial_sidebar_state="collapsed")

# The component iframe is a fixed-height box. These rules remove Streamlit's
# own header and stretch that one frame to the window.
st.markdown(
    """
    <style>
      [data-testid="stHeader"],
      [data-testid="stToolbar"],
      [data-testid="stDecoration"],
      footer,
      #MainMenu,
      [data-testid="stSidebar"] {
        display: none !important;
        height: 0 !important;
      }
      html, body {
        height: 100%;
        margin: 0;
        overflow: hidden;
      }
      .stApp,
      [data-testid="stAppViewContainer"] {
        height: 100dvh !important;
        overflow: hidden !important;
      }
      [data-testid="stMain"],
      [data-testid="stMainBlockContainer"],
      .block-container,
      [data-testid="stVerticalBlock"],
      [data-testid="stVerticalBlockBorderWrapper"],
      [data-testid="element-container"],
      [data-testid="stIFrame"] {
        height: 100% !important;
        min-height: 0 !important;
        overflow: hidden !important;
        padding: 0 !important;
        margin: 0 !important;
        max-width: 100% !important;
        gap: 0 !important;
      }
      [data-testid="stMain"] iframe {
        display: block;
        position: absolute;
        inset: 0;
        height: 100% !important;
        width: 100% !important;
        border: 0 !important;
      }
      [data-testid="stMain"] {
        position: relative;
      }
    </style>
    """,
    unsafe_allow_html=True,
)


def frontend_src() -> str:
    # Community Cloud only forwards app traffic under /~/+/. A request to
    # /app/static/index.html hits the hosting shell, which is another copy of
    # this page, so the frame never reaches the React build.
    page = st.context.url or ""
    host = (urlsplit(page).hostname or "").lower()
    base_url = "/~/+/app/static/index.html" if host.endswith(".streamlit.app") else "/app/static/index.html"
    # A content version prevents the browser from reusing an older single-file build.
    version = hashlib.sha256(PUBLISHED_PAGE.read_bytes()).hexdigest()[:12]
    return f"{base_url}?v={version}"


def publish_frontend() -> bool:
    if not BUILT_PAGE.is_file():
        return False
    PUBLISHED_PAGE.parent.mkdir(exist_ok=True)
    # Git does not preserve build timestamps, so compare the actual files to
    # prevent a redeploy from serving an older committed page.
    if not PUBLISHED_PAGE.is_file() or not filecmp.cmp(BUILT_PAGE, PUBLISHED_PAGE, shallow=False):
        shutil.copyfile(BUILT_PAGE, PUBLISHED_PAGE)
    return True


if not publish_frontend():
    st.error(
        "The React build is missing. From the frontend folder run `npm run build`, "
        "then refresh. The built file should be frontend/dist/index.html."
    )
    st.stop()

# A real page on this origin can keep the Supabase session. An inline HTML
# frame cannot, because that frame has no stable origin for storage.
# The static folder has to exist when the server starts. Creating it here is
# too late for that check, so static/index.html is committed with the repo.
# On Community Cloud the iframe must use /~/+/app/static/index.html.
st.iframe(frontend_src(), height="stretch")
