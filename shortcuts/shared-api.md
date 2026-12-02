# Shared API shortcut

Create a shortcut called **Croissant API**. It accepts a dictionary as Shortcut Input and returns the full JSON response dictionary, including success, message and any preview fields. It never speaks or asks for confirmation; callers do that. Keep your configured shortcut private.

## Setup in Apple Shortcuts

1. Add two Text actions containing your own deployment URL and API token, and save their outputs in named variables Endpoint and Token.
2. Add Get Dictionary from Input, explicitly selecting Shortcut Input. Save as Request.
3. Add Set Dictionary Value: set key token to Token in Request. Save the resulting dictionary as Authenticated Request.
4. Add Get Contents of URL using Endpoint, method POST, request body JSON. Select Authenticated Request as the entire JSON body if your editor supports it; otherwise use the following alternative, which avoids losing optional fields:
   - Add Get Text from Input with Authenticated Request as input. Verify that the output is JSON (not a list of dictionary values).
   - Use Get Contents of URL with method POST, header Content-Type: application/json, and File request body set to that text.
5. Add Get Dictionary from Input using the URL response, then Stop and Output with that dictionary. Never return the token.
6. Test using a caller with action last_insulin. If your iOS version cannot serialize a dictionary to JSON using the steps above, retain your existing working shortcuts until the generated helper is tested.

## Caller migration

Replace the HTTP action in each caller with Dictionary and Run Shortcut (Croissant API, passing the Dictionary). Preserve the existing input prompts, insulin confirmations, error handling and Speak Text. Extract message from the returned dictionary. No token or endpoint is needed in callers.

| Action | Dictionary fields |
|---|---|
| am_preshot, pm_preshot, am_insulin, pm_insulin | action, numeric value |
| last_insulin, last_glucose, am_skip, pm_skip | action |
| remarks (requires remarks PR deployed) | action, text value |
| mid_cycle preview | action, stage=preview, numeric value |
| mid_cycle commit | action, stage=commit, numeric value, measured_at, confirmation |

For Mid Cycle, keep the complete preview response, check success, obtain explicit confirmation, and only then send commit with the exact preview fields. Do not reuse expired confirmation tokens.

## Security and verification

The configured helper contains a private token; anyone who can inspect it may be able to read or write your log. Do not share it, commit exports or screenshots containing credentials, or embed secrets in generated files. Keep the old shortcuts until the new callers are verified. Test read-only commands first and use a copy of the sheet for writes. No deployment or server changes are required for this refactor.
