# Expectations for Passkey Conditional Create

*   The implementation MUST load a webauthn-polyfills library. 
*   The application feature-detects capability support checking PublicKeyCredential.getClientCapabilities before starting enrollment.
*   The client triggers background passkey creation method passing mediation="conditional".
*   Common WebAuthn exceptions like NotAllowedError are caught and swallowed silently without displaying error messages to the user.
*   If the server verification endpoint explicitly rejects the credential (such as HTTP 400 or 422), `PublicKeyCredential.signalUnknownCredential` is invoked with the server-provided `rpId` and Base64URL credential ID, and is not invoked on network errors or 5xx responses.
