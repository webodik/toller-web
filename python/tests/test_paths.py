"""How a path is read, and which paths a part holds."""

import json
import re
import unittest

from site_paths import plain
from site_paths._paths import decoded_once, read
from site_paths._wall import Part

from . import VECTORS



class Reading(unittest.TestCase):
    def test_every_spelling_in_the_list_every_implementation_is_held_to_reads_as_the_list_says(self):
        listed = json.loads((VECTORS / "plain.json").read_text("utf-8"))
        held = 0
        for group in listed["groups"]:
            for spelled, as_read in group["cases"]:
                self.assertEqual(plain(spelled), as_read, f"{spelled}: {group['why']}")
                held += 1
        self.assertGreaterEqual(held, 45)

    def test_a_wall_keeps_every_path_in_the_list_and_leaves_the_rest(self):
        listed = json.loads((VECTORS / "wall.json").read_text("utf-8"))
        for one in listed["parts"]:
            part = Part(under=one["under"])
            for path in one["kept"]:
                self.assertTrue(part.covers([read(path, whole=False)]), f"{one['under']} keeps {path}")
            for path in one["left"]:
                self.assertFalse(part.covers([read(path, whole=False)]), f"{one['under']} leaves {path}")
        # A path with more segments than a path is read to is kept by
        # every wall, wherever it leads.
        staff = Part(under="/admin")
        self.assertFalse(staff.covers([read("/x" * listed["deepest"], whole=False)]))
        self.assertTrue(staff.covers([read("/x" * (listed["deepest"] + 1), whole=False)]))

    def test_a_pattern_is_tried_on_every_place_a_path_stands_at(self):
        maps = Part(match=re.compile(r"\.js\.map$"))
        self.assertTrue(maps.covers([read("/assets/app.js.map")]))
        self.assertTrue(maps.covers([read("/assets/app.js.map/../x")]))
        self.assertFalse(maps.covers([read("/assets/app.js")]))
        # A pattern may be given as its text.
        self.assertTrue(Part(match=r"^/internal/").covers([read("/Internal/ops")]))

    def test_a_part_is_under_a_path_or_fits_a_pattern_and_not_both(self):
        for wrong in ({}, {"under": "/admin", "match": "x"}):
            with self.assertRaises(TypeError):
                Part(**wrong)
        # A start or a pattern that names nothing, as a setting does
        # that was read from nowhere, would keep the whole of a site.
        for names_nothing in ({"under": ""}, {"under": " "}, {"match": ""}, {"match": re.compile("")}):
            with self.assertRaises(ValueError, msg=names_nothing):
                Part(**names_nothing)
        self.assertTrue(Part(under="/").covers([read("/about")]))

    def test_a_path_a_server_has_decoded_is_not_decoded_again(self):
        # Asked for as /%2561dmin, a server passes on /%61dmin, and finds
        # no route of /admin by it.
        self.assertEqual(plain(decoded_once("/%61dmin/users")), "/%61dmin/users")
        self.assertEqual(plain("/%61dmin/users"), "/admin/users")


if __name__ == "__main__":
    unittest.main()
