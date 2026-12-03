---
id: subscriber-signup-overhaul
base_app: devtools-times
expected_guides:
  - autofill-sign-up-form
  - validate-input-after-interaction
  - required-field-feedback
  - accessible-error-announcement
baseline_target: widely
origin: "v0 prototype (agent-drafted; telemetry sourcing TBD)"
---
Update the Sign Up page (`SignUpForm.tsx`) for our new subscriber registration flow. Add Full Name and Email fields alongside Username and Password, with clean inline validation and accessibility. Keep the existing registration submit behavior working.
