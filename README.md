# Altar Ego

**An email-based wedding vendor procurement agent.** Couples forward vendor quote PDFs to the agent's inbox and get back a branded email with a cost breakdown, a side-by-side comparison, and budget tracking. Built with Google Apps Script and the Claude API as my HBS MBA final project.

[Case study](https://katiewood.netlify.app/altar-ego)

## How it works

1. **A new user emails in** and gets a link to a Google Form for onboarding (names, venue, budget, priorities, and an optional budget spreadsheet).
2. **The form submission** creates a profile and parses the budget spreadsheet into a tracker in Google Sheets.
3. **Forward one quote** to get a full analysis. **Forward several** to get each one extracted, then a tradeoff-based recommendation. Google Drive links to PDFs work too.
4. **Email "budget status"** to get an over/under summary by category.
5. **Email "let's go with [vendor]"** to confirm a decision and update the budget tracker.

A time-based trigger polls the inbox every 5 minutes. Threads are labeled as soon as they're picked up, and a script-level lock prevents duplicate processing.

## Evals

`eval_runner.gs` runs scripted scenarios against the agent, and `eval-fixtures/` builds synthetic budget spreadsheets with known expected values to test the budget parser, including edge cases like grand-total rows and categories without subtotals.

## Stack

- Google Apps Script (serverless, free tier)
- Claude API (Sonnet) for PDF analysis, comparison, and responses
- Google Sheets as the database, Google Forms for onboarding, Gmail for I/O

## Files

| File | Purpose |
|------|---------|
| `config.gs` | API key, form URL, and settings (placeholders in this repo) |
| `main.gs` | Inbox trigger, email routing, and orchestration |
| `system_prompt.gs` | Claude persona and formatting, with user context injected |
| `analyze.gs` | Claude API calls |
| `onboarding.gs` | Form processing and budget spreadsheet parsing |
| `budget.gs` | Profiles and budget tracking in Google Sheets |
| `eval_runner.gs` | Scenario-based evals |
| `eval-fixtures/` | Synthetic budget fixtures and expected outputs |

## Setup

See [SETUP_GUIDE.md](SETUP_GUIDE.md). Add your Claude API key in Apps Script, never in the repo. Script Properties is a good place for it.
