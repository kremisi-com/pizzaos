"""Build the two public notices from local sources, without network or system fonts."""

import argparse
from html import escape
from io import BytesIO
from pathlib import Path

from pypdf import PdfWriter
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph

SOURCE = Path(__file__).resolve().parent
PUBLIC = SOURCE.parent / "public"
DOCUMENTS = {
    "pizzaos": ("PizzaOS", "PizzaOS - Privacy Policy per i clienti finali"),
    "la-pizza-speciale": ("La Pizza Speciale", "La Pizza Speciale - Informativa privacy specifica della pizzeria"),
}
LINKS = {
    "privacy@pizzaos.app": "mailto:privacy@pizzaos.app",
    "info@pizzaos.app": "mailto:info@pizzaos.app",
    "lapizzaspeciale@gmail.com": "mailto:lapizzaspeciale@gmail.com",
    "www.garanteprivacy.it": "https://www.garanteprivacy.it/",
    "Privacy Policy PizzaOS per i clienti finali": "https://client.pizzaos.app/privacy/pizzaos.pdf",
}
WIDTH, HEIGHT = A4
MARGIN = 46
BLUE = HexColor("#162D51")
INK = HexColor("#1B2B40")
ACCENT = HexColor("#A34115")


def rich_text(text):
    text = escape(text)
    for label, url in LINKS.items():
        text = text.replace(label, f'<link href="{url}" color="#094A85"><u>{label}</u></link>')
    return text


def build(stem):
    owner, title = DOCUMENTS[stem]
    for weight in (400, 600):
        pdfmetrics.registerFont(TTFont(f"Poppins{weight}", str(PUBLIC / f"fonts/poppins-{weight}.ttf")))

    body = ParagraphStyle("body", fontName="Poppins400", fontSize=11, leading=16, textColor=INK)
    heading = ParagraphStyle("heading", fontName="Poppins600", fontSize=13, leading=18, textColor=BLUE)
    title_style = ParagraphStyle("title", fontName="Poppins600", fontSize=19, leading=25, textColor=BLUE)
    source = (SOURCE / f"{stem}.md").read_text(encoding="utf-8").strip()
    pages = source.removeprefix("# ").split("\n\n# ")
    stream = BytesIO()
    canvas = Canvas(stream, pagesize=A4, invariant=True, lang="it", pageCompression=1)
    for number, page in enumerate(pages, 1):
        canvas.setFillColor(ACCENT)
        canvas.setFont("Poppins600", 9)
        canvas.drawString(MARGIN, HEIGHT - 44, "PizzaOS     /     Informativa ai sensi degli artt. 13 e 14 del GDPR")
        canvas.setFillColor(BLUE)
        canvas.drawString(MARGIN, 32, owner)
        canvas.drawRightString(WIDTH - MARGIN, 32, f"{number} / {len(pages)}")
        canvas.setStrokeColor(HexColor("#DFE3EA"))
        canvas.line(MARGIN, 52, WIDTH - MARGIN, 52)

        y = HEIGHT - 65
        for index, block in enumerate(page.split("\n\n")):
            if index == 0:
                paragraph = Paragraph(escape(block), title_style)
                canvas.bookmarkPage(str(number))
                canvas.addOutlineEntry(block, str(number))
            elif block.startswith("## "):
                y -= 4
                paragraph = Paragraph(escape(block[3:]), heading)
            else:
                paragraph = Paragraph(rich_text(block), body)
            _, height = paragraph.wrap(WIDTH - 2 * MARGIN, HEIGHT)
            y -= height
            if y < 65:
                raise ValueError(f"{stem} p. {number}: testo oltre il margine di {65 - y:.1f} pt")
            paragraph.drawOn(canvas, MARGIN, y)
            y -= 8
        canvas.showPage()
    canvas.save()

    # Strip ReportLab's synthetic invariant timestamp. It is not a publication date.
    writer = PdfWriter(clone_from=stream)
    writer.metadata = {"/Title": title}
    result = BytesIO()
    writer.write(result)
    return result.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Compare without writing.")
    args = parser.parse_args()
    outputs = {PUBLIC / "privacy" / f"{stem}.pdf": build(stem) for stem in DOCUMENTS}
    for path, data in outputs.items():
        if args.check:
            if path.read_bytes() != data:
                raise SystemExit(f"Rigenerare {path.name}")
        else:
            path.write_bytes(data)
