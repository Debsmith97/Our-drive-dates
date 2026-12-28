# Our Little Drives

A private, mobile-first shared driving-date website using Supabase.

## Included
- Anonymous guest sign-in (each device gets its own anonymous Supabase user)
- Create a room with a PIN and join using room code + PIN
- Realtime chat
- Synchronized playback state
- Private Supabase Storage bucket for shared driving videos and background music
- Room owner uploads media; room members can read it through short-lived signed URLs

## Supabase setup
1. Run the original database setup SQL and the security correction SQL from the project setup conversation.
2. Enable Anonymous Sign-Ins in Supabase Authentication.
3. Run `storage-setup.sql` in Supabase SQL Editor.
4. Confirm the project URL and publishable key in `app.js` are your project's values.

## Run/deploy
Serve this folder from a static HTTPS host such as Vercel. Do not open `index.html` as a local `file://` page for real two-device testing.

## Media notes
- The bucket is private. The app generates signed playback URLs after checking room membership.
- Current bucket upload limit is 50 MB per file to match the Supabase Free default. Compress longer videos or use a video hosting/CDN provider for large source footage.
- Supabase free storage allowance is limited, so monitor storage and bandwidth usage.
- The editor uploads new files and stores their object paths in the room's scene row. It does not delete older replaced files automatically; remove unused objects from Storage when appropriate.

## Security
The publishable key is intended for browser use. Never put a `service_role` or secret key in frontend code. Keep the room PIN private. For a production-grade public deployment, add stronger rate limits and server-side room-join protections before sharing widely.
\n\n## Chat reliability and leaving a room\nThe app listens for Supabase Realtime message inserts and also checks for new messages every 2.5 seconds as a fallback. The Leave room button clears this device's saved room session only; it does not delete the shared room or its messages.\n

## PIN-only room joining
Run `pin-only-join.sql` once in the Supabase SQL Editor. The app then lets Gabi join by entering only the room PIN; the room code remains an internal database field. Use a unique PIN of at least 6 characters.
