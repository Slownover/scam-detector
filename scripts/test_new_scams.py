"""Tests de new_scams.py : python -m unittest discover -s scripts"""

import hashlib
import tempfile
import unittest
from pathlib import Path

from new_scams import copy_new, hashes_in, pick_new

A = "a" * 64
B = "b" * 64


class PickNew(unittest.TestCase):
    def test_rien_au_premier_tri(self):
        # Toute la base est nouvelle au premier tri : rien n'est mis de côté
        self.assertEqual(pick_new(True, [f"{A}.png"], set()), [])

    def test_les_nouvelles_images_gardees_vont_aux_tests(self):
        self.assertEqual(pick_new(False, [f"{B}.jpg", f"{A}.png"], set()), [f"{A}.png", f"{B}.jpg"])

    def test_une_image_deja_dans_data_est_sautee(self):
        self.assertEqual(pick_new(False, [f"{A}.png", f"{B}.jpg"], {A}), [f"{B}.jpg"])

    def test_majuscules_dans_le_nom(self):
        self.assertEqual(pick_new(False, [f"{A.upper()}.png"], {A}), [])


class Files(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__("shutil").rmtree(self.root))

    def test_hashes_in_lit_le_contenu_de_tous_les_sous_dossiers(self):
        (self.root / "test" / "new" / "scam").mkdir(parents=True)
        (self.root / "scam").mkdir()
        (self.root / "scam" / "x.png").write_bytes(b"un")
        (self.root / "test" / "new" / "scam" / "y.webp").write_bytes(b"deux")
        (self.root / "scam" / "notes.txt").write_bytes(b"pas une image")
        found = hashes_in([self.root / "scam", self.root / "test", self.root / "absent"])
        self.assertEqual(found, {hashlib.sha256(b"un").hexdigest(), hashlib.sha256(b"deux").hexdigest()})

    def test_copy_new_copie_sans_toucher_a_la_base(self):
        images = self.root / "images"
        images.mkdir()
        (images / f"{A}.png").write_bytes(b"scam")
        destination = self.root / "test" / "new" / "scam"
        self.assertEqual(copy_new([f"{A}.png"], images, destination), 1)
        self.assertEqual((destination / f"{A}.png").read_bytes(), b"scam")
        self.assertTrue((images / f"{A}.png").exists())


if __name__ == "__main__":
    unittest.main()
