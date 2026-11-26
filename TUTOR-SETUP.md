# Studde tutor booking

The private deployment starts with sample listings. Students can reserve a demo session or use eSewa's test checkout. Demo sessions never create a real meeting or charge.

## Tutor applications

Open **Tutors → Become a tutor** to submit a profile. A Studde reviewer can approve or decline applications. Approved profiles appear in Browse tutors immediately. Tutors can then add online meeting times in Nepal time. Studde releases meeting links after payment verification.

The Admin can remove a profile under **Tutors → Become a tutor → Approved tutors**. Removal hides the profile, withdraws its availability, and ends Tutor access. Existing bookings stay accessible. A removed tutor can apply again and add new times after approval.

`STUDDE_ADMIN_EMAIL` identifies the Studde admin. Set it as a Sites runtime secret. The Admin can assign Student, Manager, and Tutor roles from **Account**. Admins and Managers can review tutor applications. An approved student becomes a Tutor. A stored Student assignment made after approval removes availability access until the Admin restores it. Existing `TUTOR_REVIEWER_EMAIL` configurations continue to identify a Manager when the account has no explicit assignment.

Accounts use the verified email from Sites sign-in. Site sharing controls who can sign in. Account roles control what authorized people can do inside Studde.

Planner entries are saved on the device under the signed-in account. The Admin's first visit migrates existing device-only planner data from earlier versions.

## Configure payments

Use the Sites runtime environment settings for the following values. Keep merchant keys and tutor account emails out of source code and chat.

- `KHALTI_MODE` accepts `sandbox` with a Khalti sandbox merchant account, or `live` with a production merchant account.
- `KHALTI_SECRET_KEY` is the secret from the merchant dashboard matching that environment.
- `ESEWA_MODE` accepts `sandbox` or `live` for eSewa ePay. Set `ESEWA_PRODUCT_CODE` and `ESEWA_SIGNING_KEY` to the matching merchant values. Live checkout requires an approved production merchant code and real available tutors.

Studde sets the total from the tutor's saved per-session rate, signs the eSewa checkout request, and checks the returned amount server-side. The primary action opens the checkout in the student's browser. **Open on another device** shows a link QR for the phone camera. Payment apps such as eSewa and Global Smart Plus expect a supported merchant payment QR. A fixed-price code for those scanners requires a dynamic merchant QR connection from the payment provider.

## Optional managed tutor directory

`TUTOR_CATALOG_JSON` can add managed tutor profiles to the approved in-app profiles. Set it only when you have real tutor listings.

Each tutor record accepts these fields:

```json
{
  "id": "replace-with-a-stable-id",
  "name": "Approved tutor display name",
  "subject": "Mathematics",
  "amount": 80000,
  "minutes": 60,
  "bio": "Topics and grade levels",
  "tone": "lavender",
  "accountEmail": "tutor@example.com",
  "slots": [
    {"startsAt": "2030-01-20T16:00:00+05:45", "meetingLabel": "Online tutoring session", "meetingUrl": "https://example.com/approved-meeting"}
  ]
}
```

Set the environment value to a JSON array of records. `amount` is in paisa. Use explicit timezone offsets in `startsAt`. Replace the sample date and meeting URL with actual availability and meeting details for an online session or an approved public venue. Tutor account emails match the sign-in identities used for the teaching schedule. Meeting details are shown to the student and matching tutor after payment confirmation.

The configured merchant receives payments. Arrange settlements with tutors separately. Keep the deployment private while testing, then grant access to approved students and tutors as appropriate. Build and package with `node build-tutors.mjs` and the Sites source workflow.

[Khalti Web Checkout documentation](https://docs.khalti.com/khalti-epayment/)

[eSewa ePay documentation](https://developer.esewa.com.np/pages/Epay)

## Vercel hosting

The Vercel app serves the planner and forwards account and tutor requests to
the existing private Sites Worker. This keeps account IDs, roles, bookings,
and tutor applications in the same database. The Vercel app uses demo and
sandbox checkout. Notes, classes, and study history are stored separately in
each browser origin, so data saved in the Sites address stays there.

Enable Vercel Authentication for **All Deployments**. Set the following
values in production runtime settings. Keep the key and service token out of Git.

| Environment variable | Sites | Vercel |
| --- | --- | --- |
| `STUDDE_BRIDGE_KEY` | Same 32-byte base64url secret | Same 32-byte base64url secret |
| `STUDDE_VERCEL_ORIGIN` | Canonical Vercel HTTPS origin | Same origin |
| `STUDDE_SITES_ORIGIN` | | Existing private Sites HTTPS origin |
| `STUDDE_SITES_SERVICE_TOKEN` | | The existing Site's service access token |

Build the Sites Worker with `node build-tutors.mjs`. Vercel runs
`node build-vercel.mjs` from `vercel.json`. Account sign-in is available at the
canonical production origin. Leave the Sites deployment online for sign-in,
bookings, and sandbox checkout returns.
