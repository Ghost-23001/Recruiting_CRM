def candidate_payload(**overrides):
    payload = {
        "first_name": "Maya",
        "last_name": "Chen",
        "email": "maya@example.com",
        "job_title": "Engineer",
        "company": "Northstar",
        "location": "Toronto",
        "notes": "Python background",
    }
    payload.update(overrides)
    return payload


def test_first_admin_bootstrap_is_one_time_and_login_works(client):
    first = client.post(
        "/api/auth/bootstrap",
        json={"username": "owner", "password": "long-password-123"},
    )
    assert first.status_code == 201
    assert first.json()["user"]["role"] == "admin"
    second = client.post(
        "/api/auth/bootstrap",
        json={"username": "other", "password": "long-password-456"},
    )
    assert second.status_code == 409
    logged_in = client.post(
        "/api/auth/login",
        json={"username": "owner", "password": "long-password-123"},
    )
    assert logged_in.status_code == 200
    incorrect = client.post(
        "/api/auth/login",
        json={"username": "owner", "password": "incorrect-password"},
    )
    assert incorrect.status_code == 401


def test_candidates_search_stages_and_audit(admin):
    created = admin.post("/api/candidates", json=candidate_payload())
    assert created.status_code == 201
    candidate_id = created.json()["id"]
    assert len(admin.get("/api/candidates", params={"q": "Northstar"}).json()) == 1
    assert admin.get("/api/candidates", params={"stage": "interview"}).json() == []
    moved = admin.patch(f"/api/candidates/{candidate_id}", json={"stage": "interview"})
    assert moved.status_code == 200
    assert moved.json()["stage"] == "interview"
    events = admin.get("/api/audit").json()
    assert [event["action"] for event in events[:2]] == [
        "candidate.stage_changed",
        "candidate.created",
    ]


def test_viewer_permissions_and_reminders(client):
    admin_response = client.post(
        "/api/auth/bootstrap",
        json={"username": "owner", "password": "long-password-123"},
    )
    admin_headers = {"Authorization": "Bearer " + admin_response.json()["access_token"]}
    user = client.post(
        "/api/users",
        headers=admin_headers,
        json={"username": "read-only", "password": "long-password-456", "role": "viewer"},
    )
    assert user.status_code == 201
    candidate = client.post(
        "/api/candidates",
        headers=admin_headers,
        json=candidate_payload(),
    )
    candidate_id = candidate.json()["id"]
    reminder = client.post(
        "/api/reminders",
        headers=admin_headers,
        json={
            "candidate_id": candidate_id,
            "note": "Schedule phone screen",
            "due_at": "2030-01-03T15:00:00Z",
        },
    )
    assert reminder.status_code == 201
    reminder_id = reminder.json()["id"]
    viewer_token = client.post(
        "/api/auth/login",
        json={"username": "read-only", "password": "long-password-456"},
    ).json()["access_token"]
    viewer_headers = {"Authorization": "Bearer " + viewer_token}
    assert client.post(
        "/api/candidates",
        headers=viewer_headers,
        json=candidate_payload(email="another@example.com"),
    ).status_code == 403
    assert client.get("/api/audit", headers=viewer_headers).status_code == 403
    assert len(client.get("/api/reminders", headers=viewer_headers).json()) == 1
    completed = client.patch(
        f"/api/reminders/{reminder_id}",
        headers=admin_headers,
        json={"completed": True},
    )
    assert completed.json()["completed"] is True
    assert client.get("/api/reminders", headers=admin_headers).json() == []
    assert len(
        client.get(
            "/api/reminders",
            headers=admin_headers,
            params={"include_completed": "true"},
        ).json()
    ) == 1


def test_duplicate_candidate_email_conflicts(admin):
    assert admin.post("/api/candidates", json=candidate_payload()).status_code == 201
    duplicate = admin.post(
        "/api/candidates",
        json=candidate_payload(first_name="Another"),
    )
    assert duplicate.status_code == 409


def test_candidate_email_is_validated(admin):
    invalid = admin.post("/api/candidates", json=candidate_payload(email="not-an-email"))
    assert invalid.status_code == 422


def test_unauthenticated_and_invalid_stage_are_rejected(client):
    assert client.get("/api/candidates").status_code == 401
    response = client.post(
        "/api/auth/bootstrap",
        json={"username": "owner", "password": "long-password-123"},
    )
    client.headers.update({"Authorization": "Bearer " + response.json()["access_token"]})
    assert client.get("/api/candidates", params={"stage": "not-a-stage"}).status_code == 422
