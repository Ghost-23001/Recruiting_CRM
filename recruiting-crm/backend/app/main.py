from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import get_current_user, hash_password, issue_token, require_roles, verify_password
from .database import Base, engine, get_db
from .models import AuditEvent, Candidate, CRMUser, Reminder
from .schemas import (
    AuditOut,
    CandidateCreate,
    CandidateOut,
    CandidateUpdate,
    Credentials,
    ReminderCreate,
    ReminderOut,
    ReminderUpdate,
    TokenOut,
    UserCreate,
    UserOut,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="Recruiting CRM API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def audit(
    db: Session,
    actor: CRMUser,
    action: str,
    entity_type: str,
    entity_id: int,
    details: dict | None = None,
) -> None:
    db.add(
        AuditEvent(
            actor_id=actor.id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details or {},
        )
    )


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/auth/status")
def auth_status(db: Session = Depends(get_db)):
    return {"initialized": db.scalar(select(CRMUser.id).limit(1)) is not None}


@app.post("/api/auth/bootstrap", response_model=TokenOut, status_code=201)
def bootstrap(data: Credentials, db: Session = Depends(get_db)):
    if db.scalar(select(CRMUser.id).limit(1)) is not None:
        raise HTTPException(status_code=409, detail="Initial administrator is already configured")
    user = CRMUser(username=data.username, password_hash=hash_password(data.password), role="admin")
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Initial administrator is already configured")
    db.refresh(user)
    return TokenOut(access_token=issue_token(user.id), user=user)


@app.post("/api/auth/login", response_model=TokenOut)
def login(data: Credentials, db: Session = Depends(get_db)):
    user = db.scalar(select(CRMUser).where(CRMUser.username == data.username))
    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect username or password")
    return TokenOut(access_token=issue_token(user.id), user=user)


@app.get("/api/auth/me", response_model=UserOut)
def me(user: CRMUser = Depends(get_current_user)):
    return user


@app.get("/api/users", response_model=list[UserOut])
def list_users(_: CRMUser = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    return db.scalars(select(CRMUser).order_by(CRMUser.username)).all()


@app.post("/api/users", response_model=UserOut, status_code=201)
def create_user(
    data: UserCreate,
    actor: CRMUser = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    user = CRMUser(username=data.username, password_hash=hash_password(data.password), role=data.role)
    db.add(user)
    try:
        db.flush()
        audit(db, actor, "user.created", "user", user.id, {"username": user.username, "role": user.role})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username is already in use")
    db.refresh(user)
    return user


@app.get("/api/candidates", response_model=list[CandidateOut])
def list_candidates(
    q: str = Query(default="", max_length=200),
    stage: str | None = Query(default=None),
    _: CRMUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    statement = select(Candidate)
    if q.strip():
        term = f"%{q.strip()}%"
        statement = statement.where(
            or_(
                Candidate.first_name.ilike(term),
                Candidate.last_name.ilike(term),
                Candidate.email.ilike(term),
                Candidate.job_title.ilike(term),
                Candidate.company.ilike(term),
                Candidate.location.ilike(term),
            )
        )
    if stage:
        allowed = {"applied", "screening", "interview", "offer", "hired", "rejected"}
        if stage not in allowed:
            raise HTTPException(status_code=422, detail="Unknown pipeline stage")
        statement = statement.where(Candidate.stage == stage)
    return db.scalars(statement.order_by(Candidate.updated_at.desc(), Candidate.id.desc())).all()


@app.post("/api/candidates", response_model=CandidateOut, status_code=201)
def create_candidate(
    data: CandidateCreate,
    actor: CRMUser = Depends(require_roles("admin", "recruiter")),
    db: Session = Depends(get_db),
):
    candidate = Candidate(**data.model_dump())
    db.add(candidate)
    try:
        db.flush()
        audit(
            db,
            actor,
            "candidate.created",
            "candidate",
            candidate.id,
            {"name": f"{candidate.first_name} {candidate.last_name}", "stage": candidate.stage},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A candidate with this email already exists")
    db.refresh(candidate)
    return candidate


@app.get("/api/candidates/{candidate_id}", response_model=CandidateOut)
def get_candidate(
    candidate_id: int,
    _: CRMUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    candidate = db.get(Candidate, candidate_id)
    if candidate is None:
        raise HTTPException(status_code=404, detail="Candidate not found")
    return candidate


@app.patch("/api/candidates/{candidate_id}", response_model=CandidateOut)
def update_candidate(
    candidate_id: int,
    data: CandidateUpdate,
    actor: CRMUser = Depends(require_roles("admin", "recruiter")),
    db: Session = Depends(get_db),
):
    candidate = db.get(Candidate, candidate_id)
    if candidate is None:
        raise HTTPException(status_code=404, detail="Candidate not found")
    changes = data.model_dump(exclude_unset=True)
    if any(value is None for value in changes.values()):
        raise HTTPException(status_code=422, detail="Candidate fields cannot be null")
    old_stage = candidate.stage
    for key, value in changes.items():
        setattr(candidate, key, value)
    action = (
        "candidate.stage_changed"
        if "stage" in changes and changes["stage"] != old_stage
        else "candidate.updated"
    )
    details = (
        {"from": old_stage, "to": candidate.stage}
        if action == "candidate.stage_changed"
        else {"fields": sorted(changes)}
    )
    audit(db, actor, action, "candidate", candidate.id, details)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A candidate with this email already exists")
    db.refresh(candidate)
    return candidate


@app.get("/api/reminders", response_model=list[ReminderOut])
def list_reminders(
    include_completed: bool = False,
    _: CRMUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    statement = select(Reminder)
    if not include_completed:
        statement = statement.where(Reminder.completed.is_(False))
    return db.scalars(statement.order_by(Reminder.due_at, Reminder.id)).all()


@app.post("/api/reminders", response_model=ReminderOut, status_code=201)
def create_reminder(
    data: ReminderCreate,
    actor: CRMUser = Depends(require_roles("admin", "recruiter")),
    db: Session = Depends(get_db),
):
    if db.get(Candidate, data.candidate_id) is None:
        raise HTTPException(status_code=404, detail="Candidate not found")
    reminder = Reminder(**data.model_dump(), created_by=actor.id)
    db.add(reminder)
    db.flush()
    audit(
        db,
        actor,
        "reminder.created",
        "reminder",
        reminder.id,
        {"candidate_id": reminder.candidate_id, "due_at": reminder.due_at.isoformat()},
    )
    db.commit()
    db.refresh(reminder)
    return reminder


@app.patch("/api/reminders/{reminder_id}", response_model=ReminderOut)
def update_reminder(
    reminder_id: int,
    data: ReminderUpdate,
    actor: CRMUser = Depends(require_roles("admin", "recruiter")),
    db: Session = Depends(get_db),
):
    reminder = db.get(Reminder, reminder_id)
    if reminder is None:
        raise HTTPException(status_code=404, detail="Reminder not found")
    reminder.completed = data.completed
    audit(
        db,
        actor,
        "reminder.completed" if data.completed else "reminder.reopened",
        "reminder",
        reminder.id,
        {"candidate_id": reminder.candidate_id},
    )
    db.commit()
    db.refresh(reminder)
    return reminder


@app.get("/api/audit", response_model=list[AuditOut])
def list_audit(
    limit: int = Query(default=100, ge=1, le=500),
    _: CRMUser = Depends(require_roles("admin", "recruiter")),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(AuditEvent).order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc()).limit(limit)
    ).all()
