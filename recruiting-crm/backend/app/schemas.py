from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Stage = Literal["applied", "screening", "interview", "offer", "hired", "rejected"]
Role = Literal["admin", "recruiter", "viewer"]


class Credentials(BaseModel):
    username: str = Field(min_length=2, max_length=80)
    password: str = Field(min_length=10, max_length=256)


class UserCreate(Credentials):
    role: Role = "viewer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    role: Role
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class CandidateFields(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: str = Field(
        min_length=3,
        max_length=254,
        pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$",
    )
    phone: str | None = Field(default=None, max_length=40)
    job_title: str = Field(default="", max_length=160)
    company: str = Field(default="", max_length=160)
    location: str = Field(default="", max_length=160)
    notes: str = Field(default="", max_length=10000)
    stage: Stage = "applied"


class CandidateCreate(CandidateFields):
    pass


class CandidateUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(
        default=None,
        min_length=3,
        max_length=254,
        pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$",
    )
    phone: str | None = Field(default=None, max_length=40)
    job_title: str | None = Field(default=None, max_length=160)
    company: str | None = Field(default=None, max_length=160)
    location: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=10000)
    stage: Stage | None = None


class CandidateOut(CandidateFields):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


class ReminderCreate(BaseModel):
    candidate_id: int
    note: str = Field(min_length=1, max_length=500)
    due_at: datetime


class ReminderUpdate(BaseModel):
    completed: bool


class ReminderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    candidate_id: int
    note: str
    due_at: datetime
    completed: bool
    created_by: int
    created_at: datetime


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    actor_id: int
    action: str
    entity_type: str
    entity_id: int
    details: dict
    created_at: datetime
