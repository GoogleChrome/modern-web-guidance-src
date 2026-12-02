---
id: subscriber-signup-overhaul
base_app: devtools-times
expected_guides:
  - autofill-sign-up-form
  - validate-input-after-interaction
  - required-field-feedback
  - accessible-error-announcement
should_activate: true
baseline_target: widely
origin: "Telemetry cluster: signup form autofill + post-interaction validation + accessible error announcements in React/Tailwind apps"
---
Update the Sign Up page (`SignUpForm.tsx`) for our new subscriber registration flow. Add Full Name and Email fields alongside Username and Password, configure the fields so browser autofill and password managers work properly, validate required fields and email/password format inline only after the user has interacted with a field (never showing errors on initial page load), and make sure validation errors are clearly communicated to screen readers. Keep the existing registration submit behavior working.
