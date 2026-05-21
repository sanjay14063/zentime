# Google Calendar Setup

This app now supports a first-pass Google Calendar import flow for the timetable.

What works now:
- Connect Google Calendar from the Timetable view
- Import timed events from the user's primary Google Calendar
- Store imported events in Firestore
- Show imported events as read-only green blocks in the timetable
- Manually resync at any time

What does not exist yet:
- Background auto-refresh without user interaction
- Full two-way sync
- Editing imported Google events inside ZenTime
- Importing all-day events

## 1. Enable Google sign-in in Firebase

In Firebase Console:
- Open `Authentication`
- Open `Sign-in method`
- Enable `Google`
- Add a project support email if Firebase asks for one

## 2. Add your local domain if needed

In Firebase Console:
- Open `Authentication`
- Open `Settings`
- Under `Authorized domains`, make sure your local dev host is present

Typical dev hosts:
- `localhost`
- `127.0.0.1`

## 3. Enable the Google Calendar API

In Google Cloud Console for the same Firebase project:
- Open `APIs & Services`
- Open `Library`
- Enable `Google Calendar API`

## 4. Configure the OAuth consent screen

In Google Cloud Console:
- Open `APIs & Services`
- Open `OAuth consent screen`
- Fill in the app name, support email, and developer contact email
- Add yourself as a test user if the app is still in testing mode

The app requests this scope:
- `https://www.googleapis.com/auth/calendar.readonly`

## 5. Make sure Firestore is enabled

The feature writes to these collections:
- `calendar_connections`
- `google_calendar_events`

If Firestore security rules are strict, users need read/write access to their own documents in those collections.

## 6. Test the flow

1. Sign into ZenTime
2. Open `Timetable`
3. Click `Connect Google Calendar`
4. Approve calendar access in the popup
5. Confirm that imported events appear as green read-only blocks

## Notes

- The current implementation syncs the primary calendar only.
- The current sync window imports events from 7 days ago through 28 days ahead.
- Because this version uses popup-based access tokens from the client, the user needs to click sync when they want fresh data.

## For a stronger v2 later

If you want true background sync, add a backend with:
- OAuth refresh token storage
- Scheduled sync jobs or Cloud Functions
- Conflict-safe export of ZenTime focus blocks back to Google Calendar
