from http.client import IncompleteRead
import unittest
from unittest.mock import Mock
from roadmap import transfer


class Transfer(unittest.TestCase):
    def setUp(self):
        rows = [[f"T{i:03}", "P0", "Verifica", "Provato", "—", "In corso"] for i in range(1, 78)]
        self.payload = dict(expected="v1", modifiedAt="2026-12-24T11:00:00.000Z",
                            rows=rows, total=77, assignments={r[0]: ["qa", "tech"] for r in rows[1:]})
        self.current = dict(version="v1", tasks=[dict(id="T001", owner="product", collaborators=[])])

    def test_lost_response(self):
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
