# Croissant Siri Logger

Hands-free feline diabetes record keeping with Siri, Apple Shortcuts and Google Apps Script. No separate database or paid automation service is required.

**Record keeping only.** This tool does not recommend doses or verify that an injection actually occurred. Check the spreadsheet and your own administration records before making treatment decisions. Test on a copy of your sheet first.

## Supported spreadsheet

Annual tabs named by year (for example, 2026), headers in row 6, dates starting in row 7. Columns A–AE: Date, AMPS, Units, Time, +1 through +11, PMPS, Units, Time, +1 through +11, Weight (lbs), Remarks. Glucose is in mg/dL. Dates must already exist; the script does not create rows. Use the US-style AM/PM time format.

## Install

1. Create a standalone project at https://script.google.com/ using your own Google account with editor access to the sheet.
2. Copy Code.gs into the editor. In Project Settings, add script properties SPREADSHEET_ID (the ID between /d/ and /edit in your sheet URL) and TIMEZONE (an IANA timezone, e.g. America/Los_Angeles). The default timezone is Pacific; set the sheet and project timezone to match.
3. Run setup from the editor, authorize access, and copy the generated API token from the execution log. Keep it private. Existing tokens are preserved.
4. Deploy > New deployment > Web app. Execute as Me; access Anyone. The endpoint is publicly reachable, but every API action requires the private token. Do not publish the token or deployment URL.
5. Copy the /exec URL. Keep the spreadsheet private or restricted to your intended collaborators.

## Shortcuts

Create a shortcut with Get Contents of URL (POST, JSON body), Get Dictionary Value (key message, from Contents of URL), and Speak Text (Dictionary Value). Include token and action as text fields. For commands requiring a value, prepend Ask for Input (Number), and set the JSON value field to that input. Allow decimal numbers for insulin. Use a distinct shortcut name and invoke it with Siri.

| Shortcut | action | value |
|---|---|---|
| AM Pre-shot | am_preshot | glucose |
| PM Pre-shot | pm_preshot | glucose |
| Morning Insulin | am_insulin | units |
| Evening Insulin | pm_insulin | units |
| Last Insulin | last_insulin | none |
| Last Glucose | last_glucose | none |
| Skip AM Insulin | am_skip | none |
| Skip PM Insulin | pm_skip | none |

For insulin, save the numeric input as a Dose variable, ask for verbal confirmation of that exact dose, and only send the request if the answer is Yes. Log immediately AFTER administration; current time is recorded, not the actual injection time if entered later. Do not use fake doses in a live sheet. Read-only commands need no value field.

### Mid Cycle

Ask for the glucose number, then POST token, action=mid_cycle, stage=preview and value. If success is true, speak the returned message and ask for explicit verbal confirmation. On Yes, POST the same token, action and value, stage=commit, and the measured_at and confirmation fields from the preview response. Speak the returned message. Otherwise cancel without a write. Confirmations expire after five minutes. The closest +1 through +11 bucket is selected from the last recorded shot, including overnight cycles; the exact logging timestamp is stored in a note.

## API and limitations

Responses are JSON containing success and message; duplicate requests may also contain already_recorded. The script rejects occupied cells and inconsistent shot records. Read-back times for historical glucose entries are estimates, or unknown when no valid time is available. Manual edits and separate script deployments are not protected by this project's lock. A missing or stale record is not proof that a shot was skipped. Check the sheet if a network request fails.

## Updating an existing installation

Set SPREADSHEET_ID and TIMEZONE in your existing project's script properties before replacing the code. Keep API_TOKEN unchanged. Save, then Deploy > Manage deployments > Edit > New version > Deploy. This preserves the URL and shortcut payloads. GitHub changes do not deploy automatically.

## Development

Run `npm test` with Node.js 22+. Tests use local mocks and do not contact Google. Keep real data, deployment identifiers and secrets out of Git. See the repository license.

## Local deployment with clasp (optional)

Use Node.js 22+ and enable the Apps Script API at https://script.google.com/home/usersettings.

```sh
git clone https://github.com/magshi/croissant-siri-logger.git
cd croissant-siri-logger
npm install
cp .clasp.example.json .clasp.json
npm run clasp:login
```

In your existing standalone Apps Script project, open Project Settings and copy the Script ID into .clasp.json (not the spreadsheet or deployment ID). Back up the remote code and manifest before pushing: clasp push replaces project files. Set SPREADSHEET_ID and TIMEZONE in Script Properties and preserve API_TOKEN. Compare the manifest with your existing manifest and preserve project-specific settings, including timezone and OAuth scopes.

```sh
npm run clasp:status
npm run clasp:deployments
npm run clasp:push
npm run clasp:deploy -- EXISTING_DEPLOYMENT_ID
```

Before pushing, check that only Code.gs and appsscript.json are listed. Before deploying, verify that the deployment ID belongs to your existing web app. Both push and redeploy run unit tests first. Push updates the project source; redeploy creates a version and updates the existing deployment, preserving its URL. Do not run the deploy command until push succeeds. Verify Last Insulin or Last Glucose after deployment. No automatic production deployment is configured.

Keep .clasp.json and Google credentials out of Git. See [clasp documentation](https://github.com/google/clasp) for authentication troubleshooting. To roll back, select the prior version in Apps Script's Manage deployments screen.
