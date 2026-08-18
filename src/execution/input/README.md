# Input Layer

## Responsibility

Gather raw application data and normalize it into a canonical `ExecutionContext`.

## API

| Export | Purpose |
|--------|---------|
| `buildExecutionContext(input)` | Assemble and normalize all input sources |

## Input sources

| Field | Description |
|-------|-------------|
| `tasks` | Firestore / app task documents |
| `projects` | Project groupings with execution mode |
| `commitments` | Pre-normalized commitments |
| `recurringAnchors` | Weekly recurring obligations |
| `oneOffEvents` | Single-date events |
| `timetableBlocks` | User timetable blocks |
| `googleCalendarEvents` | Imported Google Calendar events |
| `now` | Reference clock (default: current time) |
| `timezone` | IANA timezone |
| `settings` | Scheduling settings |
| `preferences` | Locale and energy preferences |
| `planFromDate` | Planning horizon start |
| `stableBlocks` | Prior allocations to preserve |

## Notes

- Calls `enrichTasksWithBlocking()` for sequential project blocking at input time.
- Does **not** run validation — call `validateExecutionContext()` after building.
- Does **not** invoke the legacy scheduler.
