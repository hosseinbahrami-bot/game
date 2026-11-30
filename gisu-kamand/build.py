#!/usr/bin/env python3
"""Bundle Gisu Kamand (گیسو کمند) into one self-contained HTML file."""
import base64, pathlib, sys

ROOT = pathlib.Path(__file__).parent
SRC, DIST, FONTS = ROOT / "src", ROOT / "dist", ROOT / "assets" / "fonts"

def face(weight, name):
    b64 = base64.b64encode((FONTS / name).read_bytes()).decode()
    return ("@font-face{font-family:'Vazirmatn';font-style:normal;font-weight:%d;"
            "font-display:block;src:url(data:font/woff2;base64,%s) format('woff2');}" % (weight, b64))

def main():
    html = (SRC / "index.html").read_text(encoding="utf-8")
    fonts = "\n".join([face(400, "Vazirmatn-Regular.woff2"),
                       face(500, "Vazirmatn-Medium.woff2"),
                       face(700, "Vazirmatn-Bold.woff2")])
    parts = {
        "/*__FONTS__*/": fonts,
        "/*__STYLE__*/": (SRC / "style.css").read_text(encoding="utf-8"),
        "/*__LEVELS__*/": (SRC / "levels.js").read_text(encoding="utf-8"),
        "/*__I18N__*/": (SRC / "i18n.js").read_text(encoding="utf-8"),
        "/*__ENGINE__*/": (SRC / "engine.js").read_text(encoding="utf-8"),
    }
    out = html
    for k, v in parts.items():
        if k not in out:
            sys.exit("build error: missing placeholder " + k)
        out = out.replace(k, v)
    DIST.mkdir(exist_ok=True)
    t = DIST / "index.html"
    t.write_text(out, encoding="utf-8")
    print(f"built {t} ({t.stat().st_size/1024:.1f} KB)")

if __name__ == "__main__":
    main()
