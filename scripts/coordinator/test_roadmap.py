from http.client import IncompleteRead
import unittest
from unittest.mock import Mock
from roadmap import project, transfer


class Transfer(unittest.TestCase):
    def test_no_contact_in_any_column_reaches_sync(self):
        for column in range(6):
            row = self.payload["rows"][0].copy()
            row[column] = "someone@example.test"
            rpc = Mock(return_value=self.current)
            with self.assertRaises(ValueError):
                transfer(rpc, {**self.payload, "rows": [row, *self.payload["rows"][1:]]})
            rpc.assert_called_once_with("agents_roadmap_read")

    def test_functional_addresses_stay_out_of_registry(self):
        self.payload["rows"].append(["T078", "P1", "Assistente email AI PizzaOS (agent@pizzaos.app)",
                                     "Inoltro o escalation a info@pizzaos.app, deduplica.",
                                     "T016,T023", "Da avviare"])
        self.payload["total"] += 1
        self.payload["assignments"]["T078"] = ["tech", "security"]
        row = project(self.payload, self.current)[-1]
        self.assertEqual(row["title"], "Assistente email AI PizzaOS")
        self.assertEqual(row["criterion"], "Inoltro o escalation all’assistenza umana, deduplica.")
        for value in ["a info@pizzaos.app.invalid", "a info@pizzaos.app-alt", "a altro@example.test",
                      "Recapito +39 333 000 0000", "Telefono 333-000-0000", "02000000", "02/000000",
                      "02 / 000000", "02/ 000000", "333\u202f000\u202f0000", "333–000–0000"]:
            self.payload["rows"][-1][3] = value
            with self.assertRaises(ValueError):
                project(self.payload, self.current)
        self.payload["rows"].pop()
        self.payload["total"] -= 1
        del self.payload["assignments"]["T078"]
        self.payload["rows"][0][3] = "a info@pizzaos.app"
        with self.assertRaises(ValueError):
            project(self.payload, self.current)

    def setUp(self):
        rows = [[f"T{i:03}", "P0", "Verifica", "Provato", "—", "In corso"] for i in range(1, 78)]
        self.payload = dict(expected="v1", modifiedAt="2026-12-24T11:00:00.000Z",
                            rows=rows, total=77, assignments={r[0]: ["qa", "tech"] for r in rows[1:]})
        self.current = dict(version="v1", tasks=[dict(id="T001", owner="product", collaborators=[])])

    def test_lost_response(self):
        self.payload["rows"][51][3] = "Email 500 / 2.500 / 10.000, foto 5 / 20 / 50."
        def publish(name, **args):
            if name == "agents_roadmap_read":
                return self.current
            self.current.update(tasks=args["tasks"], version="v2", modifiedAt=args["modifiedAt"])
            raise IncompleteRead(b"")
        rpc = Mock(side_effect=publish)
        self.assertEqual(transfer(rpc, self.payload)["total"], 77)
        self.assertEqual(rpc.call_count, 3)
        self.assertEqual(self.current["tasks"][0]["owner"], "product")
        self.assertEqual(self.current["tasks"][1]["collaborators"], ["tech"])
        self.payload.update(expected="v2", assignments={})
        transfer(rpc, self.payload)
        self.assertEqual(rpc.call_count, 4)
        del self.current["modifiedAt"]
        with self.assertRaises(ValueError):
            transfer(rpc, {**self.payload, "modifiedAt": None})
        self.assertEqual(rpc.call_count, 5)

    def test_no_retry_or_rebase(self):
        for reply in [TimeoutError(), {"state": "conflict"}, {"state": "confirmed"}]:
            rpc = Mock(side_effect=[self.current, reply, self.current])
            with self.assertRaises(ValueError):
                transfer(rpc, self.payload)
            self.assertEqual(sum(call.args[0] == "agents_roadmap_sync" for call in rpc.call_args_list), 1)

    def test_reject_incomplete_or_stale(self):
        rows = self.payload["rows"]
        for changed in [dict(rows=rows[:-1]), dict(rows=rows[:-1] + [rows[0]]),
                        dict(rows=[[rows[0][0], "P0", "\ufeffProva", *rows[0][3:]], *rows[1:]]),
                        dict(assignments={**self.payload["assignments"], "T002": {"qa": None, "tech": False}}),
                        dict(assignments={**self.payload["assignments"], "T002": []}),
                        dict(expected="old"), dict(approval=True)]:
            rpc = Mock(return_value=self.current)
            with self.assertRaises(ValueError):
                transfer(rpc, {**self.payload, **changed})
            rpc.assert_called_once_with("agents_roadmap_read")
