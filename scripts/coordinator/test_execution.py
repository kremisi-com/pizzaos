from unittest import TestCase
from unittest.mock import Mock
from execution import execute, select


def job(index, priority, stage="authorized", waiting=None):
    return dict(task=dict(id=index, priority=priority), scope=index, revision=3, eligible=True,
                waiting=waiting or [], current=dict(stage=stage))


class Execution(TestCase):
    def setUp(self):
        self.state = dict(paused=False, today=0, policy=2, open=True, tasks=[
            job("T001", "P1"), job("T002", "P0", waiting=["T003"]), job("T003", "P0")])

    def test_only_one_ready_assignment(self):
        self.assertEqual(select(self.state)["task"]["id"], "T003")
        self.state["open"] = False
        self.assertEqual(select(self.state)["state"], "idle")
        self.state["tasks"].append(job("T004", "P1", "running"))
        self.assertEqual(select(self.state)["task"]["id"], "T004")
        self.state["paused"] = True
        self.assertEqual(select(self.state), {"state": "paused"})

    def test_no_rebase(self):
        guard = select(self.state)["guard"]
        self.state["policy"] += 1
        rpc = Mock(return_value=self.state)
        with self.assertRaises(ValueError):
            execute(rpc, dict(guard=guard, change=dict(action="start")))
        self.assertEqual(rpc.call_count, 1)

    def test_lost_response(self):
        writes = []

        def rpc(name, change=None):
            self.assertEqual(name, "agents_execution")
            if change:
                writes.append(change)
                row = self.state["tasks"][2]
                row.update(revision=4, current=dict(stage="blocked"))
                self.state["history"] = [dict(operation=change["operation"], revision=4, value=row["current"])]
                raise TimeoutError()
            return self.state

        response = execute(rpc, dict(guard=select(self.state)["guard"], change=dict(action="block")))
        self.assertEqual(response["confirmed"]["stage"], "blocked")
        self.assertEqual(len(writes), 1)


    def test_planner_and_budget(self):
        plan = dict(visionRevision=0, vision={}, limits={}, proposals=[], reviews=[], version=2,
                    catalog="sheet", interventionOpen=False, reviewOpen=True)
        self.state["planning"] = plan
        self.assertEqual(select(self.state)["state"], "plan")
        plan["reviewOpen"] = False
        self.assertEqual(select(self.state)["state"], "idle")
        plan["proposals"] = [dict(id="T0000000001", decision="auto", vision=0, revision=3)]
        plan["visionRevision"] = 4
        self.assertEqual(select(self.state)["state"], "reassess")
        plan["interventionOpen"] = True
        self.state["tasks"].append(job("T0000000001", "P1", "revoked"))
        self.state["tasks"][-1]["revision"] = 5
        self.assertEqual(select(self.state)["task"]["id"], "T003")
