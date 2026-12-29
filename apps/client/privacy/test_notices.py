"""Independent checks on the PDFs that the client actually serves."""

import unittest
from pathlib import Path

from pypdf import PdfReader

SOURCE = Path(__file__).resolve().parent
PUBLIC = SOURCE.parent / "public" / "privacy"


class Notices(unittest.TestCase):
    def test_published_pages_match_sources_and_contacts(self):
        for stem, owner, vat in (
            ("pizzaos", "PizzaOS", "03894640121"),
            ("la-pizza-speciale", "La Pizza Speciale", "03264180120"),
        ):
            with self.subTest(notice=stem):
                pdf = PdfReader(PUBLIC / f"{stem}.pdf")
                source = (SOURCE / f"{stem}.md").read_text(encoding="utf-8").strip()
                pages = source.removeprefix("# ").split("\n\n# ")
                self.assertEqual(len(pdf.pages), len(pages))
                self.assertEqual(pdf.trailer["/Root"]["/Lang"], "it")
                self.assertIn(vat, pdf.pages[0].extract_text())
                self.assertEqual([entry.title for entry in pdf.outline], [p.splitlines()[0] for p in pages])
                links = set()
                for number, (page, expected) in enumerate(zip(pdf.pages, pages), 1):
                    _, label, counter, text = page.extract_text().split("\n", 3)
                    self.assertEqual((label, counter), (owner, f"{number} / {len(pages)}"))
                    self.assertEqual(text.split(), expected.replace("## ", "").split())
                    for ref in page.get("/Annots", []):
                        links.add(ref.get_object()["/A"]["/URI"])
                expected_links = {"mailto:privacy@pizzaos.app", "mailto:info@pizzaos.app", "https://www.garanteprivacy.it/"}
                if stem == "la-pizza-speciale":
                    expected_links.update({"mailto:lapizzaspeciale@gmail.com", "https://client.pizzaos.app/privacy/pizzaos.pdf"})
                self.assertEqual(links, expected_links)

    def test_paid_uses_and_authorization_scope_survive_regeneration(self):
        for stem in ("pizzaos", "la-pizza-speciale"):
            with self.subTest(notice=stem):
                pdf = PdfReader(PUBLIC / f"{stem}.pdf")
                text = " ".join(" ".join(page.extract_text() for page in pdf.pages).split())
                self.assertRegex(text, r"ChatGPT.{0,150}pagamento avvengono solo sul sito della sede")
                self.assertIn("tutti gli utilizzi residui fino a esaurimento o scadenza", text)
                self.assertIn("coupon promozionali inutilizzati", text)
                self.assertIn("primo ordine completato", text)
                self.assertIn("profilazione", text)
                self.assertIn("giorno e mese", text)
                self.assertIn("senza anno", text)
                self.assertIn("senza effetti", text)
                self.assertNotIn("portafoglio", text)
                if stem == "pizzaos":
                    self.assertIn("La rubrica di fatturazione è privata", text)
                    self.assertIn("non li invia alla pizzeria", text)


if __name__ == "__main__":
    unittest.main()
