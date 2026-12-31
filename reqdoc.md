# NeuroTrace — Requirements Document

**Project Type:** Portfolio / Demo Application
**Version:** 1.0
**Status:** Draft for Development
**Stack:** MongoDB, Express.js, React, Node.js (MERN) + PostgreSQL/Sequelize (hybrid data layer) + LLM API integration

---

## 1. Overview

### 1.1 Purpose
NeuroTrace is a full-stack web application that allows a user (patient or caregiver persona) to log neurological/behavioral symptoms over time and receive an AI-assisted, **explainable** risk-pattern summary. The system is explicitly a demo/educational tool — it is not a diagnostic medical device and makes no clinical claims.

### 1.2 Problem Statement
Most "AI health" demo projects output a single black-box score ("Risk: High") with no justification. Clinicians and patients alike distrust predictions they can't interrogate. NeuroTrace demonstrates a design pattern for **interpretable, longitudinal** AI output: instead of one-shot predictions, the system tracks trends over time and explains *which inputs drove a flag*, in plain language.

### 1.3 Goals
- Demonstrate a hybrid MongoDB + PostgreSQL architecture used intentionally (not arbitrarily).
- Demonstrate LLM integration beyond prompt→response: structured extraction, grounded explanation, non-hallucinated reasoning.
- Demonstrate longitudinal/time-series UX, not a single form submission.
- Demonstrate responsible AI framing (explainability, non-diagnostic disclaimers) appropriate to a health-AI audience.

### 1.4 Non-Goals
- This is **not** a real diagnostic tool and will not be trained/validated on real patient data.
- No real PHI (Protected Health Information) will be collected, stored, or processed.
- No claim of clinical accuracy, sensitivity, or specificity is made anywhere in the product or docs.

### 1.5 Target Audience (for the demo)
- Primary: recruiters/engineers evaluating this as a portfolio project.
- Simulated end user within the app: a patient/caregiver tracking symptoms, and a "clinician view" for reviewing trends.

---

## 2. System Personas

| Persona | Description | Key Needs |
|---|---|---|
| **Self-Tracker (Patient/Caregiver)** | Logs daily/weekly symptom entries | Fast entry, clear history, understandable feedback |
| **Reviewer (Clinician-style view)** | Reviews a tracker's history and AI summary | Trend visibility, explainability, exportable summary |
| **Admin/Demo Owner** | You, presenting the project | Seed data, demo reset, model/version visibility |

---

## 3. Functional Requirements

### 3.1 Authentication & Accounts
- FR-1.1: Users can register/login via email+password (JWT-based auth).
- FR-1.2: Passwords stored with bcrypt hashing; never in plain text.
- FR-1.3: Each user has a role: `self_tracker` or `reviewer` (role determines dashboard view).
- FR-1.4: Session/token expiry with refresh token flow.

### 3.2 Symptom Logging
- FR-2.1: User can create a symptom entry with:
  - Date/time
  - Category (tremor, memory, speech, sleep, mood, motor coordination, other — extensible list)
  - Severity (1–5 scale, slider UI)
  - Free-text note (optional, natural language — e.g., "hands shook more than usual after coffee")
- FR-2.2: User can edit or delete an entry within 24 hours of creation (data integrity/audit trail after that).
- FR-2.3: System supports multiple entries per day.
- FR-2.4: Free-text notes are parsed by the LLM into structured tags (see Section 3.4) and stored alongside the raw text — raw text is never discarded.

### 3.3 Timeline & Trend Visualization
- FR-3.1: Dashboard displays a scrollable/scrubbable timeline of all entries, grouped by week.
- FR-3.2: Per-category trend line chart showing severity over time (animated transitions on data update).
- FR-3.3: Timeline scrubber lets the user "play back" how a risk assessment evolved over the available history.
- FR-3.4: Empty/sparse-data states are handled gracefully (no chart shown until minimum data threshold, e.g., 5 entries).

### 3.4 AI-Assisted Structuring (LLM — Extraction Layer)
- FR-4.1: On submission of a free-text note, the system sends it to an LLM with a structured-output prompt to extract:
  - Mentioned symptom categories
  - Inferred severity modifiers (e.g., "worse than usual" → +1 relative severity)
  - Mentioned triggers/context (e.g., "after coffee," "no sleep last night")
- FR-4.2: LLM output is returned as strict JSON; a schema validator rejects/retries malformed responses (max 2 retries, then fallback to raw-text-only storage with a flag).
- FR-4.3: Extraction results are shown to the user for confirmation before being saved as structured data (human-in-the-loop — important trust signal).

### 3.5 Risk Scoring Layer (Deterministic, Non-LLM)
- FR-5.1: A rules-based/statistical scoring function computes a **transparent** risk indicator per category based on:
  - Rate of change in severity over trailing N entries
  - Frequency of entries in a category over time
  - Simple weighted sum (explicitly documented formula, not a black box)
- FR-5.2: This layer is implemented in plain code (not an LLM) so its logic is fully inspectable and explainable — this is the "ground truth" the LLM explains, not something the LLM invents.
- FR-5.3: Score output: `{ category, score (0–100), trend: "rising"|"stable"|"falling", contributing_entries: [entry_ids] }`.

### 3.6 Explainability Layer (LLM — Explanation Generation)
- FR-6.1: Given the deterministic score + contributing entries, the LLM generates a **plain-language explanation**: what changed, over what period, referencing which logged entries (by date, not ID) support the flag.
- FR-6.2: The LLM is **not** permitted to introduce new risk claims beyond what the deterministic layer calculated — prompt explicitly constrains it to explain given data, not diagnose.
- FR-6.3: Every AI-generated explanation is displayed with a visible disclaimer: *"Generated explanation — not a medical diagnosis. Consult a healthcare professional."*
- FR-6.4: Explanation panel includes a breakdown of "contributing factors" as a weighted visual (see UI section).

### 3.7 Reviewer Dashboard
- FR-7.1: A reviewer-role user can view a read-only summary of a tracker's data: trend charts, current risk flags, and AI explanations.
- FR-7.2: Reviewer can export a summary as PDF or shareable link (stretch goal).
- FR-7.3: Reviewer view includes a model/version footer: which LLM model + scoring version produced the current output (traceability).

### 3.8 Admin / Demo Utilities
- FR-8.1: Seed script to populate realistic synthetic demo data (multiple fake trackers, multi-week histories).
- FR-8.2: Reset-demo endpoint (admin-only) to restore clean seed state for live demos.

---

## 4. Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-1 | **No real PHI**: only synthetic/self-entered demo data is used. App must display a persistent banner: "Demo project — do not enter real personal health information." |
| NFR-2 | **Explainability over accuracy**: the project prioritizes transparent reasoning over predictive performance. |
| NFR-3 | **Latency**: LLM calls (extraction + explanation) must complete within 5s typical; UI shows loading/streaming state, never a frozen screen. |
| NFR-4 | **Resilience**: LLM API failures must degrade gracefully — app remains usable with raw data/charts even if AI layer is down. |
| NFR-5 | **Security**: JWT auth, input sanitization (especially free-text going into LLM prompts — prevent prompt injection from stored user notes being re-used in later prompts), rate limiting on AI endpoints. |
| NFR-6 | **Auditability**: every AI output (extraction + explanation) is stored with the model name/version and timestamp used to produce it. |
| NFR-7 | **Accessibility**: charts have text-equivalent summaries; color is never the sole indicator of risk level (use icons/labels too). |
| NFR-8 | **Responsiveness**: UI usable on mobile and desktop breakpoints. |

---

## 5. System Architecture

### 5.1 High-Level Diagram (textual)
```
React (Frontend)
   │  REST/JSON
   ▼
Express/Node API Layer
   │
   ├── MongoDB  ──> raw entries, free-text notes, LLM extraction payloads, session/auth
   │
   ├── PostgreSQL (Sequelize) ──> structured risk scores, trend snapshots, model audit log
   │
   └── LLM API (external) ──> extraction + explanation calls (stateless, prompt-constrained)
```

### 5.2 Why Two Databases (explicit design rationale)
- **MongoDB**: naturally fits unstructured/variable-shape data — free-text notes, raw LLM JSON responses, flexible symptom categories that may expand without migrations.
- **PostgreSQL + Sequelize**: fits structured, relational, query-heavy data — time-series risk scores, audit trail of which model version produced which score, data that benefits from strong schema + joins for reporting (e.g., "all high-risk flags across all users in the last 30 days").
- This mirrors a realistic pattern in health-tech systems: unstructured clinical notes in a document store, structured derived metrics in a relational store for reporting/compliance.

### 5.3 Data Flow (per symptom entry)
1. User submits entry (structured fields + free text) → stored in MongoDB immediately (source of truth, never lost).
2. Backend calls LLM extraction → structured tags returned → user confirms → confirmed structured data written to MongoDB entry + triggers scoring job.
3. Scoring function (deterministic) reads recent entries from MongoDB → computes score → writes score record to PostgreSQL.
4. Backend calls LLM explanation layer with the score + contributing entries → explanation text returned → cached in PostgreSQL alongside the score record (avoid re-generating on every page view).
5. Frontend fetches: timeline/raw entries from MongoDB endpoint, scores+explanations from PostgreSQL endpoint, merges for display.

---

## 6. Data Models

### 6.1 MongoDB Collections

**users**
```json
{
  "_id": "ObjectId",
  "email": "string",
  "passwordHash": "string",
  "role": "self_tracker | reviewer | admin",
  "createdAt": "datetime"
}
```

**symptom_entries**
```json
{
  "_id": "ObjectId",
  "userId": "ObjectId",
  "category": "tremor | memory | speech | sleep | mood | motor | other",
  "severity": 1,
  "rawNote": "string",
  "extractedTags": {
    "categoriesMentioned": ["string"],
    "severityModifier": -1,
    "triggers": ["string"],
    "llmModel": "string",
    "extractedAt": "datetime",
    "userConfirmed": true
  },
  "createdAt": "datetime",
  "editableUntil": "datetime"
}
```

### 6.2 PostgreSQL Tables (Sequelize Models)

**RiskScores**
| Column | Type | Notes |
|---|---|---|
| id | UUID (PK) | |
| userId | STRING (indexed) | references Mongo user _id |
| category | STRING | |
| score | INTEGER (0–100) | |
| trend | ENUM(rising, stable, falling) | |
| contributingEntryIds | ARRAY(STRING) | Mongo entry _ids |
| scoringVersion | STRING | e.g. "v1.2-rules" |
| computedAt | TIMESTAMP | |

**Explanations**
| Column | Type | Notes |
|---|---|---|
| id | UUID (PK) | |
| riskScoreId | UUID (FK → RiskScores) | |
| explanationText | TEXT | |
| llmModel | STRING | |
| generatedAt | TIMESTAMP | |

**AuditLog**
| Column | Type | Notes |
|---|---|---|
| id | UUID (PK) | |
| userId | STRING | |
| action | STRING | e.g. "score_computed", "explanation_generated" |
| metadata | JSONB | |
| createdAt | TIMESTAMP | |

---

## 7. API Endpoints (REST)

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Create account |
| POST | `/api/auth/login` | Login, returns JWT |
| POST | `/api/entries` | Create symptom entry |
| GET | `/api/entries?userId=` | List entries (paginated, filterable by category/date) |
| PATCH | `/api/entries/:id` | Edit entry (within edit window) |
| DELETE | `/api/entries/:id` | Delete entry |
| POST | `/api/entries/:id/extract` | Trigger LLM extraction on a note |
| POST | `/api/entries/:id/confirm-extraction` | User confirms/edits extracted tags |
| GET | `/api/scores?userId=&category=` | Fetch current risk scores + trend |
| POST | `/api/scores/compute` | Trigger scoring job (internal/cron-triggerable) |
| GET | `/api/explanations/:riskScoreId` | Fetch (or generate if missing) explanation |
| GET | `/api/reviewer/:userId/summary` | Reviewer-only aggregate view |
| POST | `/api/admin/seed` | Seed demo data (admin only) |
| POST | `/api/admin/reset` | Reset demo data (admin only) |

---

## 8. UI/UX Requirements

### 8.1 Design Direction
- Aesthetic: clean, clinical-but-warm — closer to Linear/Notion than a neon "hacker AI" look. Calm color palette (soft blues/greens), generous whitespace, legible typography.
- No color-only risk indication (pair with icons/text labels — accessibility requirement NFR-7).

### 8.2 Key Screens
1. **Login/Register**
2. **Entry Logging Screen** — quick-add form, category selector, severity slider, free-text box with character hint ("Describe what you noticed — as much or as little detail as you like").
3. **Extraction Confirmation Modal** — shows what the AI parsed from the note, lets user accept/edit before saving (builds trust, prevents silent AI errors).
4. **Timeline Dashboard** — animated trend charts per category, scrubbable history, entry list below chart.
5. **Explainability Panel** — expandable card per category showing: current score, trend arrow, plain-language explanation, list of contributing entries (clickable to jump to that entry in the timeline).
6. **Reviewer View** — read-only aggregate dashboard, exportable summary.

### 8.3 Animation Requirements (Framer Motion)
- Trend lines animate/interpolate smoothly when new data is added (not a hard redraw).
- Explainability panel expands with a smooth height/opacity transition; contributing factors appear as staggered weighted bars.
- Timeline scrubber has a smooth drag-to-scrub interaction with debounced re-render.
- Loading states for AI calls use a subtle pulse/skeleton, never a blocking spinner with no context ("Analyzing your entry..." microcopy).

---

## 9. AI Integration Details

### 9.1 Extraction Prompt (constraints)
- Input: raw free-text note + fixed category list.
- Output: strict JSON only, schema-validated.
- System prompt explicitly instructs: *"Extract only what is stated or clearly implied. Do not infer medical conditions. Do not diagnose."*

### 9.2 Explanation Prompt (constraints)
- Input: deterministic score object + the raw text of contributing entries (date-referenced, not just IDs).
- System prompt explicitly instructs: *"Explain the provided score and trend using only the given data. Do not introduce new risk claims, probabilities, or diagnoses. Write in plain, calm, non-alarming language suitable for a general audience."*
- Output is treated as **untrusted display text** (sanitized before rendering, no HTML injection).

### 9.3 Failure Handling
- If LLM call fails or returns invalid JSON after retries: entry is still saved with raw text only; UI shows "AI analysis unavailable — your entry was saved" (non-blocking).

---

## 10. Milestones / Build Plan

| Phase | Deliverable | Est. Time |
|---|---|---|
| 1 | Auth + entry CRUD (Mongo), basic timeline UI | 2–3 days |
| 2 | LLM extraction layer + confirmation UI | 2 days |
| 3 | Deterministic scoring engine + Postgres/Sequelize setup | 2 days |
| 4 | LLM explanation layer + explainability UI | 2 days |
| 5 | Animations (Framer Motion) + polish | 2 days |
| 6 | Reviewer dashboard + admin seed/reset tools | 1–2 days |
| 7 | Demo data, README, deployment | 1 day |

**Total estimate: ~12–14 working days** for a solo build at portfolio quality.

---

## 11. Ethical & Disclaimer Requirements (must-have, not optional)

- Persistent, non-dismissible banner on every page: *"NeuroTrace is a student/portfolio demo project. It is not a medical device and does not provide medical advice or diagnosis. Do not enter real personal health information."*
- README must state the same, prominently, along with the project's purpose as a UX/architecture demonstration for explainable AI — not a clinical tool.
- No claims of accuracy/validation against real clinical outcomes anywhere in code, UI, or docs.

---

## 12. Success Criteria (for this as a portfolio artifact)

- A recruiter can clone/run the project (or view a hosted demo) in under 2 minutes.
- The explainability panel is immediately understandable without reading docs.
- The hybrid Mongo/Postgres rationale is stated clearly in the README (this is a talking point, make it visible).
- The project runs end-to-end without requiring real patient data of any kind.

---

*Document owner: [Your Name] — prepared as a technical design reference prior to implementation.*
