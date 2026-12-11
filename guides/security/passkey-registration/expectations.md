# Expectations for Passkey Registration

*   The implementation MUST load a webauthn-polyfills library. 
*   The "Create Passkey" button is gated on PublicKeyCredential.getClientCapabilities and hidden when conditional UI or passkey is unsupported.
*   The client invokes browser native passkey creation prompt upon clicking the button trigger.
*   The client decodes server creation options via parseCreationOptionsFromJSON before invoking the authenticator.
*   The client submits the resulting attestation to the verification endpoint as JSON-encoded credential data containing the credential id.
*   If the server verification endpoint explicitly rejects the credential (such as HTTP 400 or 422), `PublicKeyCredential.signalUnknownCredential` is invoked with the server-provided `rpId` and Base64URL credential ID, and is not invoked on network errors or 5xx responses.
