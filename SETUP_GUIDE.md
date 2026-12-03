# Wedding Vendor Procurement Agent — Setup Guide

## Overview
This is a Gmail-based AI agent that analyzes wedding vendor quotes. Users forward vendor PDFs to a dedicated Gmail address, and the agent replies with a detailed analysis personalized to their budget.

**Architecture:** Google Apps Script + Gmail API + Claude API + Google Sheets (as database)

**Cost:** ~$0.05-0.30 per vendor quote analyzed (Claude API only). Everything else is free.

---

## Step 1: Create the Agent's Gmail Account (~2 min)

1. Create a new Google account (e.g., `weddingvendoragent@gmail.com`)
2. Sign into this account in your browser

---

## Step 2: Create the Google Form (~5 min)

1. Go to [Google Forms](https://forms.google.com) (signed in as the agent account)
2. Create a new form titled **"Wedding Vendor Agent — Setup"**
3. Add these fields:

| Field | Type | Required |
|-------|------|----------|
| Your email address | Short text | Yes |
| Your name (and partner's name) | Short text | Yes |
| Wedding date | Date | Yes |
| Venue / Location | Short text | Yes |
| Estimated guest count | Short text | Yes |
| Total wedding budget | Short text | Yes |
| Preferred currency (EUR/USD/GBP) | Dropdown | No |
| What's most important to you? (e.g., photography, food, flowers) | Long text | No |
| Anything else I should know? | Long text | No |
| Upload your budget spreadsheet (optional) | File upload | No |

4. Copy the form URL — you'll need it for `config.gs`

---

## Step 3: Set Up Google Apps Script (~10 min)

1. Go to [script.google.com](https://script.google.com) (signed in as the agent account)
2. Click **New Project**
3. Rename it to "Wedding Vendor Agent"
4. Delete the default `Code.gs` file
5. Create these files and paste the code from each `.gs` file in the project folder:

   - `config.gs` — Update `CLAUDE_API_KEY` and `ONBOARDING_FORM_URL`
   - `system_prompt.gs`
   - `main.gs`
   - `onboarding.gs`
   - `analyze.gs`
   - `budget.gs`

6. In `config.gs`, set:
   - `CLAUDE_API_KEY` = your Anthropic API key
   - `ONBOARDING_FORM_URL` = the Google Form URL from Step 2

---

## Step 4: Enable Required APIs (~3 min)

1. In the Apps Script editor, click **Services** (+ icon in the left sidebar)
2. Add **Gmail API** (should already be available via GmailApp)
3. Add **Google Drive API** (needed for budget file parsing)
4. Add **Google Sheets API** (needed for budget database)

---

## Step 5: Set Up Triggers (~3 min)

You need two triggers:

### Trigger 1: Check Inbox (time-based)
1. In Apps Script, click the clock icon (Triggers) in the left sidebar
2. Click **+ Add Trigger**
3. Settings:
   - Function: `checkInbox`
   - Event source: Time-driven
   - Type: Minutes timer
   - Interval: Every 5 minutes
4. Click Save
5. Authorize the permissions when prompted (Gmail, Drive, Sheets access)

### Trigger 2: Form Submission
1. Click **+ Add Trigger** again
2. Settings:
   - Function: `onFormSubmit`
   - Event source: From form
   - Form: Select your onboarding form
   - Event type: On form submit
3. Click Save

---

## Step 6: Test It! (~5 min)

### Test 1: Onboarding
1. From your personal email, send any email to `weddingvendoragent@gmail.com`
2. Wait up to 5 minutes (or run `checkInbox` manually from the Apps Script editor)
3. You should receive the onboarding email with the Google Form link
4. Fill out the form
5. You should receive a confirmation email with your profile details

### Test 2: Vendor Quote Analysis
1. Forward a vendor PDF (like the Stiatti or Alchimia quotes) to the agent
2. Wait for the analysis reply — it should reference your budget and guest count

### Test 3: Vendor Decision
1. Reply to the agent: "Let's go with Alchimia at €3,410"
2. Agent should confirm and update your budget tracker
3. Check the Google Sheet to verify the budget row was updated

### Test 4: Budget Status
1. Email the agent: "What's my budget status?"
2. Agent should reply with a summary across all categories

---

## Troubleshooting

**Agent not responding:**
- Check the Apps Script execution log (click Executions in left sidebar)
- Make sure the `checkInbox` trigger is running (check Triggers)
- Verify the email isn't being caught by spam

**Claude API errors:**
- Verify your API key in `config.gs`
- Check that your API account has credits
- Look at the execution log for specific error messages

**Form submission not creating profile:**
- Make sure the `onFormSubmit` trigger is connected to the correct form
- Check that form field titles match what `onboarding.gs` expects

**Large PDFs failing:**
- PDFs over 20MB will be skipped (configurable in `config.gs`)
- Google Apps Script has a 6-minute execution timeout — very large PDFs may hit this

---

## Cost Estimates

| Action | Cost |
|--------|------|
| Gmail polling (every 5 min) | Free (Gmail API quota) |
| Google Sheets database | Free |
| Google Form | Free |
| Claude API — small PDF (<3MB) | ~$0.05-0.10 |
| Claude API — large PDF (10-20MB) | ~$0.15-0.30 |
| Claude API — budget status query | ~$0.01 |
| **Typical monthly cost (20 quotes analyzed)** | **~$2-5** |

---

## Files in This Project

| File | Purpose |
|------|---------|
| `config.gs` | API keys, form URL, settings |
| `system_prompt.gs` | Claude system prompt with user context injection |
| `main.gs` | Gmail trigger, email routing, orchestration |
| `onboarding.gs` | Google Form processing, budget file parsing |
| `analyze.gs` | Claude API integration |
| `budget.gs` | Google Sheets database for profiles + budget tracking |
