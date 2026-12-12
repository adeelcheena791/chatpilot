"""Tests run against an in-memory stand-in for Supabase: no network, no keys."""
import hashlib
import sys
import types
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


class Query:
    def __init__(self, rows):
        self.rows, self.filters, self.op, self.payload, self.cols = rows, [], "select", None, "*"

    def select(self, cols):
        self.cols = cols
        return self

    def insert(self, row):
        self.op, self.payload = "insert", row
        return self

    def update(self, values):
        self.op, self.payload = "update", values
        return self

    def delete(self):
        self.op = "delete"
        return self

    def eq(self, key, value):
        self.filters.append((key, value))
        return self

    def execute(self):
        hits = [r for r in self.rows if all(r.get(k) == v for k, v in self.filters)]
        if self.op == "insert":
            self.rows.append(dict(self.payload))
        elif self.op == "update":
            for row in hits:
                row.update(self.payload)
        elif self.op == "delete":
            for row in hits:
                self.rows.remove(row)
        if self.op == "select" and self.cols != "*":
            cols = [c.strip() for c in self.cols.split(",")]
            hits = [{c: r.get(c) for c in cols} for r in hits]
        return types.SimpleNamespace(data=hits)


class FakeDB:
    def __init__(self):
        self.tables = {"users": [], "friends": [], "friend_requests": []}

    def table(self, name):
        return Query(self.tables[name])


sys.modules["supabase"] = types.SimpleNamespace(create_client=lambda url, key: FakeDB())
import app as chatpilot  # noqa: E402


@pytest.fixture
def db(monkeypatch):
    fake = FakeDB()
    monkeypatch.setattr(chatpilot, "db", fake)
    return fake


def register(name):
    client = chatpilot.app.test_client()
    reply = client.post("/register", json={
        "name": name.title(), "username": name, "email": f"{name}@example.com", "password": "correct-horse"})
    assert reply.get_json()["success"]
    return client


def user(db, name):
    return next(u for u in db.tables["users"] if u["username"] == name)


def befriend(db, client_a, client_b, a, b):
    client_a.post("/send_friend_request", json={"profile_id": user(db, b)["profile_id"]})
    assert client_b.post("/accept_friend", json={"email": f"{a}@example.com"}).get_json()["success"]


def test_passwords_are_salted_and_checked(db):
    register("alice")
    register("bob")
    assert user(db, "alice")["password"] != user(db, "bob")["password"]
    login = lambda pw: chatpilot.app.test_client().post(
        "/login", json={"email": "alice@example.com", "password": pw}).get_json()["success"]
    assert login("correct-horse") and not login("wrong")


def test_old_sha256_account_can_log_in_and_is_upgraded(db):
    old = hashlib.sha256(b"old-password").hexdigest()
    db.tables["users"].append({"email": "old@example.com", "name": "Old", "username": "old", "password": old})
    attempt = {"email": "old@example.com", "password": "old-password"}
    for _ in range(2):
        assert chatpilot.app.test_client().post("/login", json=attempt).get_json()["success"]
    assert user(db, "old")["password"] != old


def test_cannot_accept_a_request_that_was_never_sent(db):
    mallory = register("mallory")
    register("alice")
    assert mallory.post("/accept_friend", json={"email": "alice@example.com"}).status_code == 403
    assert db.tables["friends"] == []


def test_search_hides_self_and_emails(db):
    alice = register("alice")
    register("alicia")
    users = alice.get("/search_user?q=ali").get_json()["users"]
    assert [u["username"] for u in users] == ["alicia"]
    assert "email" not in users[0]


def test_suggestions_need_login(db):
    assert chatpilot.app.test_client().post("/get_suggestions", json={"messages": []}).status_code == 401


def test_messages_only_reach_friends(db):
    alice, bob, eve = register("alice"), register("bob"), register("eve")
    befriend(db, alice, bob, "alice", "bob")
    connect = lambda c: chatpilot.socketio.test_client(chatpilot.app, flask_test_client=c)
    a, b, e = connect(alice), connect(bob), connect(eve)
    e.emit("message", {"room": "bob@example.com", "text": "spam"})
    a.emit("message", {"room": "bob@example.com", "text": "hi"})
    received = [m["args"] for m in b.get_received() if m["name"] == "message"]
    assert received == [{"text": "hi", "sender": "Alice", "sender_email": "alice@example.com"}]


@pytest.mark.parametrize("raw", ['["a", "b", "c"]', '```json\n["a", "b", "c"]\n```', 'Sure! ["a", "b", "c", "d"]'])
def test_parse_suggestions(raw):
    assert chatpilot.parse_suggestions(raw) == ["a", "b", "c"]


@pytest.mark.parametrize("raw", ["no json", "[]", "[1, 2]"])
def test_parse_suggestions_rejects_bad_output(raw):
    with pytest.raises(ValueError):
        chatpilot.parse_suggestions(raw)
