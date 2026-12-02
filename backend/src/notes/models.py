"""Strict wire models: content is plaintext and editor labels are fictional."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .db import MAX_REVISION

Revision = Annotated[int, Field(strict=True, ge=1, le=MAX_REVISION)]
Editor = Literal["Demo Indigo", "Demo Cedar", "Demo Coral"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    @field_validator("*", mode="before")
    @classmethod
    def no_nul(cls, value):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("Text cannot contain NUL characters")
            try:
                value.encode("utf-8")
            except UnicodeEncodeError as exc:
                raise ValueError("Text must contain valid Unicode characters") from exc
        return value


class WorkspaceInput(Model):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(max_length=240)

    @field_validator("name", mode="before")
    @classmethod
    def trim_name(cls, value):
        return value.strip() if isinstance(value, str) else value


class Workspace(WorkspaceInput):
    id: str
    revision: int
    created_at: str


class NoteInput(Model):
    title: str = Field(min_length=1, max_length=160)
    content: str = Field(max_length=20000)
    editor_label: Editor

    @field_validator("title", mode="before")
    @classmethod
    def trim_title(cls, value):
        return value.strip() if isinstance(value, str) else value


class ExpectedRevision(Model):
    expected_revision: Revision


class NoteUpdate(NoteInput, ExpectedRevision):
    pass


class Note(NoteInput):
    id: str
    workspace_id: str
    revision: int
    created_at: str
    updated_at: str


class SavedNote(Model):
    workspace_revision: int
    note: Note


class DeletedNote(Model):
    workspace_revision: int
    deleted_id: str


class Sync(Model):
    workspace: Workspace
    changed: bool
    notes: list[Note] | None


class Health(Model):
    status: Literal["ok"]
    application: Literal["project100-notes"]
    schema_version: Literal[1]
