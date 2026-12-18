"""Tests de site_rules.py : python -m unittest discover -s scripts"""

import unittest

from site_rules import robots_refusal, tdm_header_refusal, tdmrep_refusal

PAGE = "https://example.test/docs/page"


class RobotsRefusal(unittest.TestCase):
    def test_fichier_vide_ou_permissif(self):
        self.assertIsNone(robots_refusal("", PAGE))
        self.assertIsNone(robots_refusal("User-agent: *\nDisallow:\n", PAGE))

    def test_tous_les_robots_refuses(self):
        reason = robots_refusal("User-agent: *\nDisallow: /\n", PAGE)
        self.assertIn("robots.txt", reason)

    def test_refus_limite_a_un_chemin(self):
        robots = "User-agent: *\nDisallow: /private\n"
        self.assertIsNone(robots_refusal(robots, PAGE))
        self.assertIsNotNone(robots_refusal(robots, "https://example.test/private/x"))

    def test_robot_d_entrainement_refuse_seul(self):
        robots = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow:\n"
        reason = robots_refusal(robots, PAGE)
        self.assertIn("GPTBot", reason)

    def test_chaque_robot_d_entrainement_connu_est_verifie(self):
        for agent in ("GPTBot", "CCBot", "Google-Extended", "ClaudeBot"):
            robots = f"User-agent: {agent}\nDisallow: /\n"
            self.assertIn(agent, robots_refusal(robots, PAGE), agent)

    def test_un_autre_robot_refuse_ne_compte_pas(self):
        robots = "User-agent: SomeOtherBot\nDisallow: /\n"
        self.assertIsNone(robots_refusal(robots, PAGE))

    def test_fin_de_ligne_windows(self):
        self.assertIsNotNone(robots_refusal("User-agent: *\r\nDisallow: /\r\n", PAGE))


class TdmrepRefusal(unittest.TestCase):
    def test_reservation_de_tout_le_site(self):
        rules = '[{"location": "/*", "tdm-reservation": 1}]'
        self.assertIn("tdmrep", tdmrep_refusal(rules, PAGE))

    def test_pas_de_reservation(self):
        self.assertIsNone(tdmrep_refusal('[{"location": "/*", "tdm-reservation": 0}]', PAGE))

    def test_reservation_limitee_a_un_chemin(self):
        rules = '[{"location": "/docs/*", "tdm-reservation": 1}]'
        self.assertIsNotNone(tdmrep_refusal(rules, PAGE))
        self.assertIsNone(tdmrep_refusal(rules, "https://example.test/blog/post"))

    def test_une_regle_exacte_ne_couvre_pas_les_autres_pages(self):
        rules = '[{"location": "/docs/page", "tdm-reservation": 1}]'
        self.assertIsNotNone(tdmrep_refusal(rules, PAGE))
        self.assertIsNone(tdmrep_refusal(rules, "https://example.test/docs/other"))

    def test_la_regle_la_plus_precise_l_emporte(self):
        rules = (
            '[{"location": "/*", "tdm-reservation": 1},'
            ' {"location": "/public/*", "tdm-reservation": 0}]'
        )
        self.assertIsNotNone(tdmrep_refusal(rules, PAGE))
        self.assertIsNone(tdmrep_refusal(rules, "https://example.test/public/page"))

    def test_fichier_absent_ou_illisible(self):
        self.assertIsNone(tdmrep_refusal(None, PAGE))
        self.assertIsNone(tdmrep_refusal("pas du json", PAGE))
        self.assertIsNone(tdmrep_refusal('{"location": "/*"}', PAGE))
        self.assertIsNone(tdmrep_refusal('["texte", 3, null]', PAGE))


class TdmHeaderRefusal(unittest.TestCase):
    def test_reserve(self):
        self.assertIn("tdm-reservation", tdm_header_refusal(" 1 ", None))
        self.assertIn("tdm-reservation", tdm_header_refusal(None, "1"))

    def test_non_reserve_ou_absent(self):
        self.assertIsNone(tdm_header_refusal("0", None))
        self.assertIsNone(tdm_header_refusal(None, None))
        self.assertIsNone(tdm_header_refusal("", ""))


if __name__ == "__main__":
    unittest.main()
