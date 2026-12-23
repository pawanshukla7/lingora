"""Pydantic request/response models."""
from typing import List, Optional

from pydantic import BaseModel, Field


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: Optional[str] = None
    phone: Optional[str] = None
    password: str = Field(min_length=6, max_length=128)


class LoginIn(BaseModel):
    email: Optional[str] = None
    phone: Optional[str] = None
    password: str


class GoogleAuthIn(BaseModel):
    id_token: str = Field(min_length=10)


class OtpRequestIn(BaseModel):
    phone: str = Field(min_length=8, max_length=20)


class OtpVerifyIn(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    code: str = Field(min_length=4, max_length=8)
    name: Optional[str] = None


class ProfileUpdateIn(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    level: Optional[int] = Field(default=None, ge=1, le=5)
    teacher: Optional[str] = None
    accent: Optional[str] = None
    voice_speed: Optional[float] = Field(default=None, ge=0.5, le=2.0)
    hindi_explanations: Optional[bool] = None
    daily_target_minutes: Optional[int] = Field(default=None, ge=10, le=180)
    reminder_enabled: Optional[bool] = None
    reminder_time: Optional[str] = None
    theme: Optional[str] = None


class AssessmentSubmitIn(BaseModel):
    session_id: Optional[str] = None
    answers: List[Optional[int]] = Field(min_length=1, max_length=10)


class ConversationStartIn(BaseModel):
    module_id: Optional[str] = None


class ConversationMessageIn(BaseModel):
    conversation_id: Optional[int] = None
    text: str = Field(min_length=1, max_length=2000)
    is_voice: bool = False
    seconds: Optional[float] = Field(default=None, ge=0, le=120)
    confidence: Optional[float] = None


class ConversationEndIn(BaseModel):
    conversation_id: int
    reason: Optional[str] = Field(default=None, max_length=40)


class CorrectionAnalyzeIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class PronunciationAnalyzeIn(BaseModel):
    target: str = Field(min_length=1, max_length=600)
    spoken: str = Field(min_length=0, max_length=1200)
    seconds: Optional[float] = Field(default=None, ge=0, le=600)


class ProgressAddIn(BaseModel):
    bucket: str
    minutes: float = Field(gt=0, le=180)
    day: Optional[str] = None


class VocabStatusIn(BaseModel):
    status: str


class SubscriptionVerifyIn(BaseModel):
    provider: str = "play"
    purchase_token: str = Field(min_length=4, max_length=4096)
    product_id: str = Field(min_length=3, max_length=120)


class TutorIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    level: int = Field(default=3, ge=1, le=5)
    teacher: str = "alex"
    module: Optional[str] = None
    last_prompt: Optional[str] = None
    corrected: Optional[str] = None
    after_correction: bool = False
    after_repeat: bool = False
    repeated_well: bool = True


class AdminUserPatchIn(BaseModel):
    role: Optional[str] = None
    is_active: Optional[bool] = None


class AccountDeleteIn(BaseModel):
    password: str = ""
    confirm: str = Field(min_length=1, max_length=10)
