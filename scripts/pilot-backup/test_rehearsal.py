import json
import subprocess
import unittest

import archive
import rehearse


class Rehearsal(unittest.TestCase):
    def test_isolated_postgres_and_late_deletion(self):
        with rehearse.disposable() as cmd:
            names = sorted(archive.REQUIRED)
            tables = "".join(f"CREATE TABLE {name}(id serial PRIMARY KEY, store text, payload bytea);"
                             for name in names)
            rehearse.query(cmd, tables + """
                INSERT INTO ordering_menu_images(store,payload) VALUES('a','abc'),('b','xyz');
                INSERT INTO users(store,payload) VALUES('a','test');""")
            checks = [archive.CONSTRAINTS, archive.SEQUENCES, *map(archive.table_query, names)]
            lines = rehearse.query(cmd, "BEGIN; " + archive.SETTINGS + ";\n".join(checks) + "; COMMIT;")
            constraints, sequences, *values = map(json.loads, lines)
            manifest = dict(tables=dict(zip(names, values, strict=True)), constraints=sorted(constraints),
                            sequences=sorted(sequences))
            dump = archive.run(cmd + ["pg_dump", "-h", "/tmp", "-d", "postgres", "--format=custom",
                                      "--no-owner", "--no-acl", "--schema=public"])
            rehearse.query(cmd, "SELECT setval('users_id_seq',1,false);")
            with self.assertRaises(subprocess.CalledProcessError):
                rehearse.validate(cmd, manifest)
            rehearse.query(cmd, "DELETE FROM users;")
            self.assertEqual(rehearse.query(cmd, "SELECT count(*) FROM users;"), ["0"])
        self.assertEqual(manifest["tables"]["ordering_menu_images"][0], 2)
        rehearse.restore(dump, manifest)
        manifest["tables"]["users"][0] = 0
        with self.assertRaisesRegex(ValueError, "mismatch"):
            rehearse.restore(dump, manifest)
