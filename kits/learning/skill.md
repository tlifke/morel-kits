# Learning Kit

The Learning Kit is a **foundational Kit** — it ships the data contract
for tracking a learner's progress through a subject, but no subject-
specific content. Curriculum, pedagogy, and domain knowledge come from
**Extension Kits** (e.g. `mech-interp-tutor`, `piano-theory`,
`introductory-calculus`). Without an Extension Kit installed, the
Learning Kit is a generic progress tracker; with one, it becomes a
Socratic tutor / spaced-repetition system / lesson planner — whatever
the Extension Kit defines.

## Data model

Three resources, layered:

- **`subjects`** — one row per (user, subject slug). A subject is the
  top-level thing being learned ("Mechanistic Interpretability",
  "Chopin Nocturnes"). Holds `current_stage` (free text), `kit_id`
  (which Extension Kit owns this subject, if any), and `cross_cutting`
  (JSONB — subject-agnostic state like prerequisite comfort levels,
  analogies that have landed, learning-preference notes).

- **`modules`** — curriculum units inside a subject. Each has a
  `status` on a five-step ladder: `not_started` → `in_progress` →
  `conceptual_grasp` → `can_explain` → `can_build`. Also tracks
  `strengths` (string[]) and `gaps` (string[]) — what the learner
  handles well vs. what's still shaky. `build_challenge_status`
  gates whether they've built the hands-on artifact for the module.
  `sort_order` is author-defined; read in that order by default.

- **`sessions`** — append-mostly log. One row per substantive teaching
  interaction, capturing `topics_covered`, `key_insights`, and
  `remaining_questions`. Used both as a history and as context for
  future sessions.

## Status ladder

The status levels aren't arbitrary — they're diagnostic:

| Status | Meaning |
|---|---|
| `not_started` | Hasn't been touched |
| `in_progress` | Actively learning, understanding is partial |
| `conceptual_grasp` | Can describe the idea roughly; would struggle with details |
| `can_explain` | Can explain it clearly, including edge cases |
| `can_build` | Can implement it and use it as a tool for further exploration |

Advancement is earned through demonstration, not declaration. Agents
should only move a module forward when they've seen the learner
actually perform at the new level — not when they *say* they understand.

## Agent patterns

### Starting a new subject

```
write_data module=learning resource=subjects
  data: { slug: "mech_interp", name: "Mechanistic Interpretability", kitId: "kit_<uuid>" }
# returns { id: "<subject-id>", ... }

write_data module=learning resource=modules
  data: { subjectId: "<subject-id>", moduleSlug: "module_1_transformer_internals",
          name: "Module 1: Transformer Internals", sortOrder: 1 }
# repeat for each curriculum module the Extension Kit defines
```

### Updating a module after a teaching session

Read the current module, reason about the session, write back:

```
read_data module=learning resource=modules filter={ subjectId: "..." }
# → current strengths, gaps, status for each module

# After the session, for the module you worked on:
write_data module=learning resource=modules id=<module-id>
  data: {
    status: "conceptual_grasp",           # advanced from in_progress
    strengths: ["can explain attention intuitively",
                "connects to neuroscience receptive fields"],
    gaps: ["fuzzy on why softmax vs. argmax",
           "hasn't internalized layer norm"],
    notes: "Great intuitive grasp. Hit a wall on the math of softmax."
  }
```

### Appending a session

```
write_data module=learning resource=sessions
  data: {
    subjectId: "<subject-id>",
    topicsCovered: ["attention mechanism", "softmax"],
    keyInsights: ["analogy to neural receptive fields clicked"],
    remainingQuestions: ["why softmax rather than hard argmax?"]
  }
```

### Read-modify-write for JSONB arrays

JSONB arrays (`strengths`, `gaps`, `topics_covered`, etc.) follow a
read-modify-write pattern: the adapter does *not* merge — it replaces.
To append a new gap:

```
# read
read_data module=learning resource=modules filter={ subjectId: "..." }
# modify locally
const gaps = [...existing.gaps, "new gap description"]
# write
write_data module=learning resource=modules id=<module-id> data={ gaps }
```

## What belongs in the Extension Kit (not here)

- The actual curriculum (module names, progression order)
- Subject-specific cross_cutting fields (pytorch_comfort, music_theory_background)
- The Skill that defines *how* to tutor (Socratic method, spaced repetition,
  build-to-learn, etc.)
- Visualizations of progress (concept graphs, review schedules, mastery heatmaps)
- Seed data (starter knowledge-state templates)

## Permissions

Typical grants an Extension Kit needs from the Learning Kit:
- `learning.subjects` — read, write (own subject's row)
- `learning.modules` — read, write (its subject's modules)
- `learning.sessions` — read, write (append only)

Cross-subject access is not needed — each Extension Kit scopes to the
subject(s) it owns.

## Known limitations (v1)

- No built-in spaced-repetition scheduling. Extension Kits that want
  this (flashcard-style) would add their own `reviews` table as a
  schema extension.
- Sessions are append-only. No edit/delete path yet — if this becomes
  necessary, it'll be a separate resource (`session_revisions`) rather
  than mutating the log.
- `cross_cutting` is untyped JSONB. Extension Kits define the shape;
  the canonical Kit doesn't validate it.
