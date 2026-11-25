import unittest
from unittest import mock

from pebble_bench import build


class Build(unittest.TestCase):
    def test_a_name_that_is_no_source_is_refused_before_anything_runs(self):
        made = mock.Mock(return_value=[])
        with mock.patch.dict(build.SOURCES, {"cows": made}), mock.patch.object(build, "_write") as write:
            with self.assertRaises(SystemExit) as e:
                build.build(["cows-es"])
        self.assertIn("cows-es", str(e.exception))
        made.assert_not_called()
        write.assert_not_called()


if __name__ == "__main__":
    unittest.main()
